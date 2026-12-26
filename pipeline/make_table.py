"""Build the learning table for one "today".

For a chosen planning date ("today") this writes one row per post:
  set = "train"  posts from earlier planning dates, all at least 200 days old
                 today, with the views they had by day 210 (known today)
  set = "test"   posts from the 56 days after today, with the views really
                 recorded in autumn 2019
Every feature is computed as of the row's own planning date.

Who qualifies is also decided as of the planning date: 40+ posts in two years,
a year of history, a post in the last 8 weeks, at most 2 posts a day, at most
30% repeated titles, 10,000+ followers and a usual of 500+ views at that time.
Training may also learn from channels that only meet looser rules (core = False).

Features come in two groups. Names starting with "k_" were strictly known
then (weekly channel readings, posting dates, topics). Names starting with
"r_" use rebuilt per-post views: autumn numbers with the later views removed.

Usage: python3 pipeline/make_table.py <work_dir> <today> [<today> ...]
"""
import multiprocessing as mp
import os
import sys

import numpy as np
import pandas as pd

from count_creators import TOPICS
from rebuild_past import LAG, Timeline, day, fit_mix, reading, shapes

WINDOW, HORIZON, OLD_ENOUGH, ORIGINS, PER_GROUP = 56, 210, 200, 14, 10
TOPIC = list(TOPICS)


def lg(x):
    return np.log10(np.maximum(x, 1))


def eligible(p, wd, wv, ws, o):
    """Would this creator have been in our list on day o?

    core = meets every rule. Channels that only meet looser rules (20+ posts,
    half a year, 2,000+ followers, up to 4 posts a day) help training only.
    """
    d = p["day"]
    n = np.searchsorted(d, o, side="right")
    y2 = d[:n] > o - 730
    if y2.sum() < 20:
        return None
    dd = d[:n][y2]
    span = dd[-1] - dd[0]
    k = o - LAG
    subs, total = reading(wd, ws, k), reading(wd, wv, k)
    repeats = p["repeat"][:n][y2].mean()
    if span < 180 or dd[-1] <= o - 56 or y2.sum() / span > 4 or repeats > .5 or not (subs >= 2000 and total > 0):
        return None
    core = y2.sum() >= 40 and span >= 365 and y2.sum() / span <= 2 and repeats <= .3 and subs >= 10_000
    return n, k, subs, total, core


def features(c, p, wd, wv, ws, mix, line, o, who):
    """Everything about one creator as of day o, or None if views are too low."""
    d, (n, k, subs, total, core) = p["day"], who
    f = {"cid": c, "origin": o, "subs": subs}
    # strictly known on the day
    f["k_subs"], f["k_total"] = lg(subs), lg(total)
    for q in (28, 91, 182, 364):
        a, b = reading(wd, wv, k - q), reading(wd, ws, k - q)
        npost = ((d[:n] > k - q) & (d[:n] <= k)).sum()
        f[f"k_gain{q}"] = lg((total - a) / q * 7) if total > a else np.nan
        f[f"k_subgain{q}"] = np.log10(subs / b) if b and b > 0 else np.nan
        f[f"k_posts{q}"] = np.log10(npost + .5)
        f[f"k_perpost{q}"] = f[f"k_gain{q}"] - np.log10(max(npost, .5) / q * 7)
    m = (wd > k - 189) & (wd <= k)
    g = np.diff(wv[m])
    if len(g) >= 8:
        lo, mid, hi = np.percentile(g, [10, 50, 90])
        f["k_floor"], f["k_midweek"], f["k_peak"] = lg(lo), lg(mid), lg(hi)
        f["k_wobble"] = f["k_peak"] - f["k_floor"]
        npw = np.histogram(d[:n], bins=wd[m])[0]
        on, off = g[npw > 0], g[npw == 0]
        f["k_lift"] = lg(np.median(on)) - lg(np.median(off)) if len(on) > 2 and len(off) > 2 else np.nan
    f["k_silent"] = o - d[n - 1]
    f["k_age"] = np.log10(o - d[0] + 1)
    last = slice(max(0, n - 50), n)
    f["k_minutes"] = np.log10(np.median(p["minutes"][last]) + .1)
    f["k_script"] = p["script"][last].mean()
    f["k_repeat"] = p["repeat"][last].mean()
    top = p["topics"][:n]
    f["k_focus"] = top[last].mean(axis=0).max()
    f["category"] = p["category"]
    # rebuilt per-post views as of day o
    v = line.views(o)[:n]
    age = o - d[:n]
    grown = v * (mix @ shapes(np.array([float(HORIZON)]))) / np.maximum(mix @ shapes(age), 1e-6)   # what each should reach by day 210
    now = v * line.busy_now(k) * (mix @ shapes(np.array([float(HORIZON)]))) / np.maximum(line.exposure(o)[:n], 1e-6)     # same, at today's pace
    ok = np.flatnonzero(age >= 7)
    if len(ok) < 10:
        return None
    t10, t30 = ok[-10:], ok[-30:]
    f["seen_median10"], f["seen_mean10"] = np.median(v[t10]), v[t10].mean()
    f["autumn_median10"] = np.median(p["views"][:n][t10])
    usual = np.median(v[ok[-50:]])
    f["core"] = bool(core and usual >= 500)
    if usual < 100:
        return None
    lgv = lg(grown)
    f["r_usual10"], f["r_usual30"], f["r_usual100"] = np.median(lgv[t10]), np.median(lgv[t30]), np.median(lgv[ok[-100:]])
    lgn, lgs = lg(now), lg(v)
    f["r_now10"], f["r_now30"], f["r_now100"] = np.median(lgn[t10]), np.median(lgn[t30]), np.median(lgn[ok[-100:]])
    f["r_seen10"], f["r_seen30"], f["r_seen100"] = np.median(lgs[t10]), np.median(lgs[t30]), np.median(lgs[ok[-100:]])
    f["r_mean10"] = lg(grown[t10].mean())
    f["r_low30"], f["r_high30"] = np.percentile(lgv[t30], [15, 85])
    f["r_spread30"] = f["r_high30"] - f["r_low30"]
    f["r_trend"] = f["r_usual10"] - f["r_usual100"]
    f["n_hist"] = len(ok)
    year = ok[age[ok] <= 540]
    base = np.median(lgv[year]) if len(year) >= 5 else f["r_usual30"]
    f["_topic_n"] = top[year].sum(axis=0)
    f["_topic_d"] = np.array([np.median(lgv[year][top[year][:, j]]) - base if top[year][:, j].sum() >= 3 else np.nan for j in range(len(TOPIC))])
    f["_topic_share"] = top[year].mean(axis=0) if len(year) else np.zeros(len(TOPIC))
    return f


def one(a):
    c, p, wd, wv, ws, today = a
    d = p["day"]
    dates = [today] + [today - WINDOW - OLD_ENOUGH - 28 * j for j in range(ORIGINS)]
    who = [eligible(p, wd, wv, ws, o) for o in dates]
    if not any(who):
        return []
    mix = fit_mix(d, p["seen"], p["views"], wd, wv, today - LAG)
    rng = np.random.default_rng(int(c) * 1000 + int(today) % 1000)
    rows = []
    line = Timeline(fit_mix(d, p["seen"], p["views"], wd, wv, wd[-1]), d, p["seen"], p["views"], wd, wv)   # to strip later views
    at210 = line.views(np.minimum(d + HORIZON, today)), line.views(d + HORIZON)
    for j, o in enumerate(dates):
        if who[j] is None or (j == 0 and not who[j][4]):
            continue
        i = np.flatnonzero((d > o) & (d <= o + WINDOW))
        f = features(c, p, wd, wv, ws, mix, line, o, who[j])
        if f is None or (j == 0 and not f["core"]):
            continue
        tn, td, ts = f.pop("_topic_n"), f.pop("_topic_d"), f.pop("_topic_share")
        if j == 0 and len(i) == 0:
            rows.append({**f, "set": "test", "post_day": np.nan, "y": np.nan, "weight": 0})
        if j and len(i) > PER_GROUP:
            i = np.sort(rng.choice(i, PER_GROUP, replace=False))
        for q in i:
            t = p["topics"][q]
            r = {**f, "set": "test" if j == 0 else "train", "post_day": d[q], "weight": 1 / len(i), "minutes": p["minutes"][q]}
            for z, name in enumerate(TOPIC):
                r["t_" + name] = t[z]
            r["k_topic_share"] = ts[t].max() if t.any() else np.nan
            r["k_topic_n"] = tn[t].max() if t.any() else np.nan
            r["r_topic_diff"] = td[t][np.argmax(tn[t])] if t.any() else np.nan
            r["age_recorded"] = p["seen"][q] - d[q]
            if j == 0:
                r["y"], r["y210"] = p["views"][q], at210[1][q]
            else:
                r["y"] = r["y210"] = at210[0][q]
            rows.append(r)
    return rows


def main():
    work = sys.argv[1]
    p = pd.read_parquet(os.path.join(work, "panel_posts.parquet"))
    w = pd.read_parquet(os.path.join(work, "panel_weekly.parquet"))
    wk = {c: (g.day.to_numpy(), g.views.to_numpy(), g.subs.to_numpy()) for c, g in w.groupby("cid")}
    chans = []
    for c, g in p.groupby("cid"):
        if c in wk:
            chans.append((c, {**{k: g[k].to_numpy() for k in ("day", "seen", "views", "minutes", "script", "repeat")},
                              "topics": g[TOPIC].to_numpy(), "category": g.category.iloc[0]}, *wk[c]))
    with mp.Pool(8) as pool:
        for s in sys.argv[2:]:
            t = pd.DataFrame([r for rs in pool.imap_unordered(one, [(*x, day(s)) for x in chans], chunksize=16) for r in rs])
            t["new_creator"] = (t.cid * 2654435761 % 2 ** 32) % 10 == 0       # 10% never seen in training
            t.to_parquet(os.path.join(work, f"table_{s}.parquet"))
            q = t[t.set == "test"]
            print(f"today {s}: {q.cid.nunique():,} creators qualify, {q.y.notna().sum():,} later posts from {q[q.y.notna()].cid.nunique():,} of them; "
                  f"{(t.set == 'train').sum():,} training posts from {t[t.set == 'train'].cid.nunique():,} creators")


if __name__ == "__main__":
    main()
