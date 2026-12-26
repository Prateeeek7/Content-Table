"""How many Indian creators could we actually plan a campaign with?

Rules were written before looking at any counts. The script prints a funnel and
how the answer moves when each rule is looser or stricter.

Usage: python3 pipeline/count_creators.py <youniverse_dir> <work_dir> <out.json>
"""
import glob
import json
import os
import sys

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

END = pd.Timestamp("2019-09-30")       # 29+ days before the first view was recorded
START = END - pd.DateOffset(years=2)
RULES = {
    "min_posts": 40,             # in the two years to END
    "min_span_days": 365,        # between first and last post in that window
    "min_posts_last_8_weeks": 1, # still active, so there is something to test on
    "max_posts_per_day": 2.0,    # above this it is a TV channel, label or news desk
    "max_repeat_share": 0.30,    # titles used before
    "min_usual_views": 500,      # median views; below this the result is mostly noise
}
NOT_CREATORS = ["News & Politics", "Nonprofits & Activism"]
# Added after the first hand check: about 16 in 100 were labels, film uploaders or companies.
COMPANY_CATEGORIES = ["Music", "Film & Animation", "Movies", "Shows"]
COMPANY_NAMES = (r"\b(music|records?|audio|videos?|movies?|films?|cinemas?|cine|entertainments?|productions?|pictures|studios?|"
                 r"media|tv|television|news|network|songs?|bhajans?|bhakti|devotional|jukebox|hits|cassettes?|pvt|ltd|"
                 r"bollywood|tollywood|kollywood|hollywood|dubbed|trailers?|glitz|buzzfeed)\b")
BANDS = [(0, 5000), (10_000, 12_000), (50_000, 40_000), (250_000, 120_000), (1_000_000, 300_000)]
TOPICS = {
    "study and college": r"\b(college|students?|exams?|upsc|ssc|neet|jee|iit|study|class|campus|cbse|maths?)\b|परीक्षा",
    "beauty and skin": r"\b(skin|skincare|sunscreen|makeup|make up|beauty|fairness|glow|face pack|hair)\b|त्वचा|चेहरे",
    "fitness and health": r"\b(fitness|workout|yoga|gym|weight|health|diet|exercise)\b|योग",
    "travel and outdoors": r"\b(travel|trip|trek|beach|vlog|tour|ride)\b|यात्रा",
    "sport": r"\b(cricket|ipl|football|match|kohli|dhoni|kabaddi)\b|क्रिकेट",
    "tech": r"\b(mobile|phone|tech|laptop|unboxing|android|app|review|gadgets?)\b",
    "food": r"\b(recipe|cooking|food|kitchen|cake|biryani|paneer)\b|रेसिपी",
    "gaming": r"\b(gameplay|pubg|gaming|minecraft|gta|free fire)\b",
    "comedy": r"\b(comedy|funny|prank|roast|jokes?)\b|कॉमेडी",
    "music and dance": r"\b(song|songs|dance|dj|music|cover|bhajan)\b|गाना|गीत",
}


def main():
    src, work, out = sys.argv[1:4]
    t = pq.read_table(os.path.join(work, "indian_videos.parquet"))
    v = t.select(["channel_id", "categories", "view_count", "like_count", "duration"]).to_pandas()
    v["day"] = pd.to_datetime(t["upload_date"].to_pandas().str[:10], errors="coerce")
    v["seen"] = pd.to_datetime(t["crawl_date"].to_pandas().str[:10], errors="coerce")
    low = pc.utf8_trim_whitespace(pc.utf8_lower(pc.fill_null(t["title"].combine_chunks(), "")))
    v["title"] = low.dictionary_encode().indices.to_numpy()
    for k, rx in TOPICS.items():
        v[k] = pc.match_substring_regex(low, rx).to_numpy(zero_copy_only=False)
    n0 = len(v)
    v = v.dropna(subset=["day", "view_count"]).drop_duplicates(["channel_id", "title", "day", "duration"])
    print(f"{n0:,} videos, {n0 - len(v):,} removed as repeats or without date or views")
    print(f"dates {v.day.min().date()} to {v.day.max().date()}; views recorded {v.seen.min().date()} to {v.seen.max().date()}; "
          f"no like count: {v.like_count.isna().mean():.1%}; zero views: {(v.view_count == 0).mean():.2%}")

    ch = pd.read_parquet(os.path.join(work, "indian_channels.parquet"))
    ch = ch[ch.indian].set_index("channel")
    w = v[(v.day > START) & (v.day <= END)].sort_values("day")
    w = w.assign(rep=w.duplicated(["channel_id", "title"]), late=w.day > END - pd.Timedelta(weeks=8))
    g = w.groupby("channel_id")
    c = pd.DataFrame({"posts": g.size(), "span": (g.day.max() - g.day.min()).dt.days, "late": g.late.sum(), "rep": g.rep.mean(),
                      "usual": g.view_count.median(), "category": g.categories.agg(lambda s: s.mode().iat[0]),
                      **{k: g[k].mean() for k in TOPICS}}).reindex(ch.index)
    c["followers"] = ch.subscribers_cc
    c["company"] = c.category.isin(COMPANY_CATEGORIES) | ch.name_cc.fillna("").str.lower().str.contains(COMPANY_NAMES, regex=True)
    c["per_day"] = c.posts / c.span.clip(lower=1)

    def funnel(r):
        steps = [("Indian channels", np.ones(len(c), bool)),
                 (f"{r['min_posts']}+ posts in the two years to 30 Sep 2019", c.posts >= r["min_posts"]),
                 (f"{r['min_span_days']}+ days of history", c.span >= r["min_span_days"]),
                 ("still posting in the last 8 weeks", c.late >= r["min_posts_last_8_weeks"]),
                 ("not news, politics or a non-profit", ~c.category.isin(NOT_CREATORS)),
                 ("not a music label, film, TV or media company", ~c.company),
                 (f"at most {r['max_posts_per_day']:g} posts a day", c.per_day <= r["max_posts_per_day"]),
                 (f"at most {r['max_repeat_share']:.0%} repeated titles", c.rep <= r["max_repeat_share"]),
                 (f"typical post has {r['min_usual_views']}+ views", c.usual >= r["min_usual_views"]),
                 ("follower count known", c.followers.notna())]
        keep, res = np.ones(len(c), bool), []
        for name, m in steps:
            keep &= np.asarray(m)
            res.append((name, int(keep.sum())))
        return res, keep.copy()

    res, keep = funnel(RULES)
    print("\nFUNNEL")
    for name, n in res:
        print(f"  {n:>7,}  {name}")
    sens = {f"{k}={x}": funnel({**RULES, k: x})[0][-1][1] for k, xs in {
        "min_posts": (80,), "min_posts_last_8_weeks": (4, 8), "max_posts_per_day": (1.0, 4.0),
        "max_repeat_share": (.1,), "min_usual_views": (100, 2000)}.items() for x in xs}
    print("SENSITIVITY", sens)
    good = c[keep].copy()
    good["band"] = np.searchsorted([b for b, _ in BANDS], good.followers, side="right") - 1
    bands = {f"{BANDS[b][0]:,}+ followers (assumed Rs {BANDS[b][1]:,} a post)": int(n) for b, n in good.band.value_counts().sort_index().items()}
    topics = {k: int((good[k] >= .15).sum()) for k in TOPICS}
    print("BANDS", bands)
    print("TOPICS (15%+ of posts)", topics)
    print("CATEGORIES", good.category.value_counts().head(12).to_dict())
    r = np.log10(good.usual / good.followers)
    print("typical views as a share of followers, 10/50/90th percentile:", (10 ** r.quantile([.1, .5, .9])).round(3).tolist(),
          "| rank link between followers and typical views:", round(good.followers.corr(good.usual, method="spearman"), 2))

    parts = [x.filter(pc.is_in(x["channel"], value_set=pa.array(good.index.tolist())))
             for x in (pq.read_table(f) for f in sorted(glob.glob(os.path.join(src, "_raw_df_timeseries", "*.parquet"))))]
    ts = pa.concat_tables(parts).to_pandas()
    ts["week"] = pd.to_datetime(ts.datetime)
    for k in ("views", "subs", "videos"):
        ts[k] = pd.to_numeric(ts[k], errors="coerce")
    span = ts.groupby("channel").week.agg(["min", "max"]).reindex(good.index)
    hist = {d: round(float(((span["min"] <= d) & (span["max"] >= d)).mean()), 3) for d in ("2018-03-15", "2019-03-15", "2019-08-01")}
    print("share of these creators with a weekly follower reading around", hist)
    ts.drop(columns="datetime").to_parquet(os.path.join(work, "weekly.parquet"))
    good.reset_index(names="channel").to_parquet(os.path.join(work, "creators.parquet"))
    json.dump({"window": [str(START.date()), str(END.date())], "rules": RULES, "funnel": res, "sensitivity": sens, "bands": bands,
               "topics": topics, "follower_history": hist}, open(out, "w"), indent=2)


if __name__ == "__main__":
    main()
