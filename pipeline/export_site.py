"""Write what the website needs: every creator it may suggest, as known on the planning day.

The website turns a goal into a shortlist by fit alone (what each creator's past
year of titles is about), never by forecast. Names stay out, numbers are
rounded, rows are in random order, and what really happened later is left out.

Also writes test cases, so the browser's planner can be checked against ours.

Usage: python3 pipeline/export_site.py <work_dir> <today> <site_dir>
"""
import json
import multiprocessing as mp
import os
import sys

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

import auditor as a
import count_creators as cc
import held_money as h
import subjects as sb
import train_model as m
import trend_scout as t

MAX_SILENT, MIN_POSTS = 30, 4                              # still active: last post in 30 days, 4+ posts in 13 weeks
ENOUGH, SHOW, ROUGH, SPEAKS = .15, .10, .05, .20           # share of titles: to be suggested, to be listed, to be kept out if asked, to count as a language
VAGUE = {"file", "rooms", "games", "vines", "vicky", "मौका"}          # growing words that do not tell a creator what to make
GOOD_ODDS, OWN_SUBJECT = .55, .4                           # show a topic only if likely to be growing and tied to certain kinds of channel


def sig(x, n=3):
    return None if not np.isfinite(x) else int(float(f"{x:.{n}g}")) if abs(x) >= 10 else float(f"{x:.{n}g}")


def pool(work, today):
    """Active creators with their share of titles on each subject, over the year before today."""
    c = pd.read_parquet(os.path.join(work, f"creators_{today}.parquet"))
    c = c[(c.k_silent <= MAX_SILENT) & (10 ** c.k_posts91 - .5 >= MIN_POSTS - .01)]
    ids = pd.read_parquet(os.path.join(work, "panel_ids.parquet")).channel
    ch = pd.read_parquet(os.path.join(work, "indian_channels.parquet")).set_index("channel").reindex(ids.reindex(c.index))
    name = ch.name_cc.fillna("").str.lower()
    c = c[~(ch.category_cc.isin(cc.COMPANY_CATEGORIES) | name.str.contains(cc.COMPANY_NAMES, regex=True) | name.str.contains(sb.MORE_COMPANIES, regex=True)).to_numpy()]
    start = str(np.datetime64(today) - 365)
    v = pq.read_table(os.path.join(work, "indian_videos.parquet"), columns=["channel_id", "title"],
                      filters=pc.field("channel_id").isin(pa.array(ids.reindex(c.index))) & (pc.field("upload_date") > start) & (pc.field("upload_date") < str(np.datetime64(today) + 1)))
    low, d = pc.utf8_lower(v["title"]), pd.DataFrame({"cid": v["channel_id"].to_pandas().map({x: i for i, x in enumerate(ids)})})
    look = {**{k: r for k, (_, r) in sb.SUBJECTS.items()}, **sb.ROUGH, **sb.LANGUAGES, "devanagari": sb.DEVANAGARI}
    for k, r in look.items():
        d[k] = pc.fill_null(pc.match_substring_regex(low, r), False).to_numpy(zero_copy_only=False)
    d["Hindi"] |= d.devanagari & ~d.Marathi
    share = d.groupby("cid").mean().reindex(c.index).fillna(0)
    ok = share[list(sb.SUBJECTS)].max(axis=1) >= ENOUGH
    return c[ok].sample(frac=1, random_state=11), share


def topics(work, today, ids):
    """For each creator: their own topic most likely to be growing at go-live (Trend Scout)."""
    f = pd.read_parquet(os.path.join(work, f"trend_forecast_{today}_{today}.parquet")).set_index("i")
    d, o = t.Data(work), (t.day(today) - t.ANCHOR) // 7
    p = pd.read_parquet(os.path.join(work, "trend_posts.parquet"), columns=["cid"]).cid.to_numpy()
    past = (d.post_week > o - 52) & (d.post_week <= o) & np.isin(p, ids)
    n = pd.Series(p[past]).value_counts()
    m_ = past[d.post]
    k = pd.DataFrame({"cid": p[d.post[m_]], "i": d.term[m_]}).value_counts().rename("n").reset_index()
    k = k[k.i.isin(f.index) & (k.n >= 3)]
    k["share"] = k.n / n.reindex(k.cid).to_numpy()
    k = k[k.share >= .10].assign(p=lambda x: f.p.reindex(x.i).to_numpy(), topic=lambda x: d.terms[x.i], special=lambda x: d.character(o)[0][x.i])
    k = k[(k.p >= GOOD_ODDS) & (k.special >= OWN_SUBJECT) & ~k.topic.isin(VAGUE)]
    return k.sort_values("p", ascending=False).drop_duplicates("cid").set_index("cid")


def main():
    work, today, site = sys.argv[1:4]
    c, share = pool(work, today)
    e = a.add_peers(a.evidence(work, today))
    f = a.flags(e, a.set_limits(e)).set_index(e.cid).reindex(c.index).fillna(False)
    top = topics(work, today, c.index.to_numpy())
    load = lambda name: json.load(open(os.path.join("data", "results", name)))
    held, test, llm = load(f"held_{today}.json")["lesson"]["fair"], load(f"test_{today}.json"), load(f"llm_{today}_plain.json")
    names, rough, langs = list(sb.SUBJECTS), list(sb.ROUGH), list(sb.LANGUAGES)
    over = lambda r, keys, least: {str(i): round(float(r[k]), 2) for i, k in enumerate(keys) if r[k] >= least}
    rows = []
    for cid, r in c.iterrows():
        q = share.loc[cid]
        rows.append([over(q, names, SHOW), over(q, rough, ROUGH), [i for i, k in enumerate(langs) if q[k] >= SPEAKS], sig(r.subs, 2), int(m.price(np.array([r.subs]))[0]),
                     sig(r.model), sig(r.low), sig(r.high), sig(r.usual), [k for k in f if f.loc[cid, k]],
                     None if cid not in top.index else [top.topic[cid], round(float(top.p[cid]), 2)]])
    picks = test["picks"]["random shortlists of 60"]["model"]
    out = {"today": today, "budget": m.BUDGET, "subjects": [[k, l] for k, (l, _) in sb.SUBJECTS.items()], "rough": rough, "languages": langs,
           "rules": {"maxPosts": m.MAX_POSTS, "maxShare": m.MAX_SHARE, "minCreators": m.MIN_CREATORS, "trustWhenOdd": .5}, "checks": a.CHECKS,
           "lesson": {"post1": held["post1_vs_forecast"], "post2": held["post2_vs_forecast"]},
           "tested": {"posts": test["test_posts"], "creators": test["test_creators"], "held": test["range"]["inside_80"], "times": test["error"]["model"]["times"], "averageTimes": test["error"]["recent_average"]["times"],
                      "llmTimes": llm["error"]["llm"]["typical_miss_times"], "llmModelTimes": llm["error"]["model"]["typical_miss_times"], "picks": picks["views_vs_most_followed"], "wins": picks["beats_most_followed"]},
           "columns": ["about", "rough", "speaks", "followers", "price", "views", "low", "high", "usual", "check", "topic"], "creators": rows}
    path = os.path.join(site, "data", "creators.json")
    json.dump(out, open(path, "w"), separators=(",", ":"), ensure_ascii=False)
    print(len(rows), "creators,", os.path.getsize(path) // 1024, "KB;", {k: int((share.loc[c.index, k] >= ENOUGH).sum()) for k in names}, "| flagged", sum(bool(r[9]) for r in rows), "| with a topic", sum(r[10] is not None for r in rows))


def cases(work, today, site):
    """Our own answers on random shortlists and budgets, for the browser's planner to match."""
    held = json.load(open(os.path.join("data", "results", f"held_{today}.json")))["lesson"]["fair"]
    every, rng, out = pd.read_parquet(os.path.join(work, f"creators_{today}.parquet")), np.random.default_rng(3), []
    curve = (np.log10(held["post1_vs_forecast"]), np.log10(held["post2_vs_forecast"]))
    for i in range(120):
        s = every.iloc[rng.choice(len(every), int(rng.integers(6, 61)), replace=False)]
        m.BUDGET = int(rng.choice([200_000, 400_000, 600_000, 1_000_000, 1_400_000]))
        value, cost = np.round(s.model.to_numpy()), m.price(s.subs.to_numpy())
        n = m.best_plan(value, cost)
        marks = h.pass_marks(n, value, cost, curve) if n.sum() else np.full(len(n), np.nan)
        out.append({"budget": m.BUDGET, "value": value.tolist(), "cost": cost.tolist(), "views": float((n * value).sum()), "posts": n.tolist(),
                      "marks": [None if np.isnan(x) else "none" if x == -np.inf else "never" if x == np.inf else round(float(10 ** x), 4) for x in marks]})
    json.dump(out, open(os.path.join(site, "test", "cases.json"), "w"))
    print(len(out), "planner cases;", sum(x["views"] == 0 for x in out), "without a possible plan")


if __name__ == "__main__":
    other = mp.Process(target=cases, args=sys.argv[1:4])       # independent, so side by side
    other.start()
    main()
    other.join()
    sys.exit(other.exitcode)
