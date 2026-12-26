"""Data check: how many Koo creators could we actually plan a campaign with?

Reads the Parquet files made by convert_koo.py and prints a funnel. The limits
below were written before looking at the counts; the script also prints how the
answer moves when each one is made looser or stricter.

Usage: python3 pipeline/count_creators.py <posts.parquet> <likes.parquet> <out.json>
"""
import json
import multiprocessing as mp
import sys
import time

import numpy as np
import pandas as pd
import pyarrow.compute as pc
import pyarrow.parquet as pq

DAY = 86400
RULES = {
    "min_posts": 40,          # quoted by three rival teams from the longer rulebook
    "min_span_days": 365,     # same source
    "max_posts_per_active_day": 15,   # above this it is a news desk or a bot
    "max_repeat_share": 0.30,         # share of posts whose text was posted before
    "max_politics_share": 0.20,
    "min_median_likes_7d": 3,         # below this there is nothing to predict
}
POLITICS = (r"\b(bjp|congress|modi|rahul gandhi|yogi|kejriwal|aap|election|elections|minister|"
            r"parliament|lok sabha|rajya sabha|mla|govt|government|opposition|"
            r"hindutva|rss|mamata|amit shah|voters)\b|भाजपा|कांग्रेस|मोदी|योगी|सरकार|मंत्री|चुनाव")
TOPICS = {
    "study and college": r"\b(college|student|students|exam|exams|upsc|neet|jee|study|university|campus)\b",
    "cricket and sport": r"\b(cricket|ipl|t20|odi|football|match|wicket|innings|kohli|dhoni|sports?)\b",
    "fitness and health": r"\b(fitness|workout|yoga|gym|health|healthy|diet)\b",
    "travel and outdoors": r"\b(travel|trip|trek|beach|mountains?|tourism)\b",
    "food": r"\b(food|recipe|cooking|tasty|delicious)\b",
    "beauty and skin": r"\b(skin|skincare|sunscreen|makeup|beauty|glow|haircare)\b",
    "film and music": r"\b(bollywood|movie|film|song|music|actor|actress)\b",
    "tech": r"\b(tech|technology|smartphone|gadget|laptop|ai|app)\b",
    "motivation and quotes": r"\b(motivation|success|quote|quotes|life|dream|dreams|happiness)\b",
}


def tag_group(args):
    """Tag one slice of posts by topic, then forget the text."""
    path, i = args
    t = pq.ParquetFile(path).read_row_group(i)
    low = pc.utf8_trim_whitespace(pc.utf8_lower(t["text"].combine_chunks()))
    d = pc.dictionary_encode(low)
    text_hash = pd.util.hash_array(d.dictionary.to_numpy(zero_copy_only=False).astype(object), categorize=False)
    out = {"post": t["post"].to_numpy(), "creator": t["creator"].to_numpy(), "ts": t["ts"].to_numpy(),
           "text_id": text_hash[d.indices.to_numpy()]}
    for name, rx in {"politics": POLITICS, **TOPICS}.items():
        out[name] = pc.match_substring_regex(low, rx).to_numpy(zero_copy_only=False)
    return pd.DataFrame(out)


def load(posts_path, likes_path):
    n = pq.ParquetFile(posts_path).num_row_groups
    with mp.Pool(4) as pool:
        posts = pd.concat(pool.imap(tag_group, [(posts_path, i) for i in range(n)]), ignore_index=True)
    known = (posts.post != 0) & (posts.creator != 0) & (posts.ts > 0)
    print(f"{(~known).sum():,} of {len(posts):,} post rows have no post ID, creator ID or time: left out")
    posts = posts[known]
    before = len(posts)
    posts = posts.drop_duplicates("post")
    likes = pq.read_table(likes_path, columns=["post", "ts", "liker"])
    return posts, likes, before - len(posts)


def main():
    t0 = time.time()
    posts, likes, dup = load(sys.argv[1], sys.argv[2])
    print(f"loaded {len(posts):,} posts ({dup:,} duplicate rows removed), {likes.num_rows:,} likes, {time.time()-t0:.0f}s")

    posts = posts.sort_values("post", ignore_index=True)
    ids = posts.post.to_numpy()
    lp, lt, lu = (likes[c].to_numpy() for c in ("post", "ts", "liker"))
    pos = np.minimum(np.searchsorted(ids, lp), len(ids) - 1)
    hit = ids[pos] == lp
    lag = lt[hit] - posts.ts.to_numpy()[pos[hit]]
    q = {"likes_matched_to_a_post": float(hit.mean()), "likes_before_the_post": float((lag < 0).mean())}
    for name, sec in (("1h", 3600), ("24h", DAY), ("72h", 3 * DAY), ("7d", 7 * DAY), ("30d", 30 * DAY)):
        q[f"likes_within_{name}"] = float(((lag >= 0) & (lag <= sec)).mean())
    same = np.unique(np.stack([pos[hit].astype(np.uint64), lu[hit]], 1)[:5_000_000], axis=0)
    q["repeat_like_rows_in_first_5m"] = 1 - len(same) / min(5_000_000, int(hit.sum()))
    print("like quality:", json.dumps(q, indent=1))
    ok7 = (lag >= 0) & (lag <= 7 * DAY)
    posts["likes7"] = np.bincount(pos[hit][ok7], minlength=len(posts))

    codes, creators = pd.factorize(posts.creator)
    posts["c"] = codes
    pair = np.unique(codes[pos[hit]].astype(np.uint64) * np.uint64(2**40) + (lu[hit] % np.uint64(2**40)))
    fans = np.bincount((pair // np.uint64(2**40)).astype(np.int64), minlength=len(creators))

    posts["day"] = posts.ts // DAY
    posts["repeat"] = posts.duplicated(["c", "text_id"])
    g = posts.groupby("c")
    c = pd.DataFrame({"posts": g.size(), "first": g.ts.min(), "last": g.ts.max(), "active_days": g.day.nunique(),
                      "repeat": g["repeat"].mean(), "politics": g.politics.mean(), "med7": g.likes7.median(),
                      **{k: g[k].mean() for k in TOPICS}})
    c["fans"] = fans[c.index]
    c["span"] = (c["last"] - c["first"]) / DAY
    c["rate"] = c.posts / c.active_days

    def funnel(r):
        steps = [("all creators", np.ones(len(c), bool)),
                 (f"{r['min_posts']}+ posts", c.posts >= r["min_posts"]),
                 (f"{r['min_span_days']}+ days of history", c.span >= r["min_span_days"]),
                 (f"at most {r['max_posts_per_active_day']} posts a day", c.rate <= r["max_posts_per_active_day"]),
                 (f"at most {r['max_repeat_share']:.0%} repeated text", c.repeat <= r["max_repeat_share"]),
                 (f"at most {r['max_politics_share']:.0%} politics", c.politics <= r["max_politics_share"]),
                 (f"{r['min_median_likes_7d']}+ likes on a typical post", c.med7 >= r["min_median_likes_7d"])]
        keep, out = np.ones(len(c), bool), []
        for name, m in steps:
            keep = keep & np.asarray(m)
            out.append((name, int(keep.sum())))
        return out, keep

    out, keep = funnel(RULES)
    print("\nFUNNEL")
    for name, n in out:
        print(f"  {n:>9,}  {name}")
    print("\nHOW SENSITIVE IS IT")
    sens = {}
    for k, vals in {"max_posts_per_active_day": (8, 30), "max_repeat_share": (.15, .5), "max_politics_share": (.1, .35),
                    "min_median_likes_7d": (1, 5, 10)}.items():
        for v in vals:
            sens[f"{k}={v}"] = funnel({**RULES, k: v})[0][-1][1]
    print("  " + "\n  ".join(f"{n:>7,}  {k}" for k, n in sens.items()))

    good = c[keep]
    when = lambda s: int(pd.Timestamp(s, tz="UTC").timestamp())
    active = {}
    for d in ("2022-04-01", "2022-10-01", "2023-03-15", "2023-07-15", "2023-08-15"):
        a = when(d)
        w = posts[(posts.ts >= a) & (posts.ts < a + 28 * DAY) & posts.c.isin(good.index)]
        active[d] = int(w.c.nunique())
    topics = {k: int((good[k] >= .15).sum()) for k in TOPICS}
    qs = good.fans.quantile([.1, .25, .5, .75, .9, .99]).round().astype(int).tolist()
    print("\nGOOD CREATORS ACTIVE IN THE 28 DAYS AFTER", active)
    print("GOOD CREATORS BY TOPIC (15%+ of their posts)", topics)
    print("DIFFERENT PEOPLE WHO EVER LIKED THEM, 10/25/50/75/90/99th percentile", qs)
    print("TYPICAL LIKES IN 7 DAYS, 10/50/90/99th", good.med7.quantile([.1, .5, .9, .99]).round(1).tolist())
    print("dates", pd.to_datetime(posts.ts.quantile([.001, .5, .999]), unit="s").dt.date.astype(str).tolist())
    json.dump({"rules": RULES, "funnel": out, "sensitivity": sens, "like_quality": q, "active": active,
               "topics": topics, "fans_percentiles": qs}, open(sys.argv[3], "w"), indent=2)
    good.assign(creator=creators[good.index].astype(str)).to_parquet(sys.argv[3].replace(".json", ".parquet"))
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
