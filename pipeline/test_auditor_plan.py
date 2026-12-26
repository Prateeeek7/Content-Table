"""Does the Auditor protect the budget, and what do false alarms cost?

In random shortlists of 60 creators we secretly turn 6 into fakes: every one
of their last 10 posts gets 5 times its views before the planning date (a kind
the checks were not designed around). Forecasts are recomputed from the faked
history. A fake's later posts still get their real, uninflated views.

Usage: python3 pipeline/test_auditor_plan.py <work_dir> <today> [<out.json>]
"""
import json
import multiprocessing as mp
import os
import sys

import joblib
import numpy as np
import pandas as pd

import auditor as a
import make_table as mt
import train_model as m
from rebuild_past import LAG, Timeline, day, fit_mix

BOOST, POSTS, FAKES_PER_LIST, LISTS = 5, 10, 6, 600
KINDS = ("views bought", "views and likes bought")
# what to do with a flagged creator: multiply their forecast by this (0 = remove)
RESPONSES = {"ignore the flag": 1.0, "trust 70%": .7, "trust half": .5, "trust 30%": .3, "remove": 0.0}
sys.modules["__main__"].Intel, sys.modules["__main__"].Line = m.Intel, m.Line      # the saved model expects these names


def fake_row(x):
    cid, p, likes, wd, wv, ws, today, slope, kind = x
    rng = np.random.default_rng([7, cid, KINDS.index(kind)])
    d, cut = p["day"], today - LAG
    i = np.flatnonzero(d <= cut)[-POSTS:]
    extra = np.zeros(len(d))
    extra[i] = p["views"][i] * (BOOST - 1)
    add = sum(e * np.clip((wd - max(t, cut - 120) - 7 * k) / 14, 0, 1) for e, t, k in zip(extra[i], d[i], rng.integers(0, 3, len(i))))
    p, wv = {**p, "views": p["views"] + extra}, wv + add
    who = mt.eligible(p, wd, wv, ws, today)
    if who is None:
        return None
    line = Timeline(fit_mix(d, p["seen"], p["views"], wd, wv, wd[-1]), d, p["seen"], p["views"], wd, wv)
    f = mt.features(cid, p, wd, wv, ws, fit_mix(d, p["seen"], p["views"], wd, wv, cut), line, today, who)
    lk = np.where(extra > 0, likes * BOOST, likes) if "likes" in kind else likes
    r, q = (wd <= cut) & (wd > cut - 54 * 7 - 7), d <= cut
    e = a.measure(wd[r], wv[r], ws[r], p["views"][q], lk[q], slope)
    return None if f is None or e is None else {**{k: v for k, v in f.items() if not k.startswith("_")}, "kind": kind, "evidence": e}


def one_list(x):
    seed, idx, bad = x
    c = G["c"].iloc[idx]
    value, cost, real, flag = c.model.to_numpy().copy(), m.price(c.subs.to_numpy()), c.real.to_numpy(), c.flag.to_numpy().copy()
    out = {"seed": seed}

    def go(name, v, f, trust):
        v, n = np.where(f, v * trust, v), np.zeros(len(v), int)
        ok = v > 0
        n[ok] = m.best_plan(v[ok], cost[ok])
        out[name] = (n * real).sum()
        return n

    for name, trust in RESPONSES.items():
        go(f"clean, {name}", value, flag, trust)
    for kind in KINDS:
        v, f = value.copy(), flag.copy()
        v[bad], f[bad] = c[f"model_{kind}"].to_numpy()[bad], c[f"flag_{kind}"].to_numpy()[bad]
        for name, trust in RESPONSES.items():
            n = go(f"{kind}, {name}", v, f, trust)
            out[f"{kind}, {name}, money"] = (n * cost)[bad].sum() / m.BUDGET
        n = go(f"{kind}, truth known", np.where(np.isin(np.arange(len(v)), bad), value, v), np.zeros(len(v), bool), 1.0)
    return out


def main():
    work, s = sys.argv[1:3]
    today = float(day(s))
    e = a.add_peers(a.evidence(work, s))
    lim = a.set_limits(e)
    e["flag"] = a.flags(e, lim).any(axis=1)
    c = pd.read_parquet(os.path.join(work, f"creators_{s}.parquet"))
    c = c[c.later >= 3].join(e.set_index("cid").flag, how="inner").rename(columns={"hindsight": "real"})
    p = pd.read_parquet(os.path.join(work, "panel_posts.parquet"))
    p = p[p.cid.isin(c.index)]
    lk = pd.read_parquet(os.path.join(work, "panel_likes.parquet"))
    lk = lk[lk.cid.isin(c.index) & (lk.views > 0)]
    rate = (lk.assign(r=(lk.likes / lk.views)).drop_duplicates(["cid", "day", "views"]).set_index(["cid", "day", "views"]).r)
    p["likes"] = p.views * rate.reindex(pd.MultiIndex.from_frame(p[["cid", "day", "views"]])).to_numpy()
    q = lk[(lk.day <= today - LAG) & (lk.views >= 100) & lk.likes.notna()]
    lv, ll = np.log10(q.views), np.log10(q.likes + 1)
    dv, dl = lv - lv.groupby(q.cid).transform("mean"), ll - ll.groupby(q.cid).transform("mean")
    slope = float((dv * dl).sum() / (dv ** 2).sum())
    w = pd.read_parquet(os.path.join(work, "panel_weekly.parquet"))
    w = {k: (g.day.to_numpy(), g.views.to_numpy(), g.subs.to_numpy()) for k, g in w[w.cid.isin(c.index)].groupby("cid")}
    chosen = set(c.sample(min(900, len(c)), random_state=2).index)
    jobs = [(cid, {**{k: g[k].to_numpy() for k in ("day", "seen", "views", "minutes", "script", "repeat")}, "topics": g[mt.TOPIC].to_numpy(), "category": g.category.iloc[0]},
             g.likes.to_numpy(), *w[cid], today, slope, kind) for cid, g in p.groupby("cid") if cid in chosen for kind in KINDS]
    model = joblib.load(os.path.join(work, f"model_{s}.joblib"))
    with mp.Pool(8) as pool:
        rows = pd.DataFrame([r for r in pool.imap_unordered(fake_row, jobs, chunksize=8) if r])
    rows["cat"] = rows.cid.map(c.cat)
    for col in model.columns:
        if col not in rows:
            rows[col] = False if col.startswith("t_") else np.nan
    rows["model"] = 10 ** model.predict(rows)[:, 1]
    ev = pd.concat([e.drop(columns="flag"), pd.DataFrame(rows.evidence.tolist()).assign(kind=rows.kind.to_numpy(), cid=rows.cid.to_numpy(), category=rows.category.to_numpy())], ignore_index=True)
    ev = a.add_peers(ev[[k for k in ev if k not in ("quiet_audience", "s_quiet")]])
    rows["flag"] = a.flags(ev.iloc[len(e):], lim).any(axis=1).to_numpy()
    for kind in KINDS:
        r = rows[rows.kind == kind].set_index("cid")
        c[f"model_{kind}"], c[f"flag_{kind}"] = r.model, r.flag
    can = c[[f"model_{k}" for k in KINDS]].notna().all(axis=1).to_numpy()
    lift = {k: round(float((c[f"model_{k}"] / c.model).median()), 2) for k in KINDS}
    caught = {k: round(float(c[f"flag_{k}"][can & ~c.flag].astype(float).mean()), 3) for k in KINDS}
    G["c"] = c
    rng, lists = np.random.default_rng(4), []
    for i in range(LISTS):
        idx = np.sort(rng.choice(len(c), m.SIZE if hasattr(m, "SIZE") else 60, replace=False))
        spot = np.flatnonzero(can[idx])
        if len(spot) >= FAKES_PER_LIST:
            lists.append((i, idx, rng.choice(spot, FAKES_PER_LIST, replace=False)))
    with mp.get_context("fork").Pool(8) as pool:
        r = pd.DataFrame(pool.map(one_list, lists, chunksize=10))
    G["r"] = r
    if os.environ.get("KEEP"):
        r.to_parquet(os.environ["KEEP"]); c.to_parquet(os.environ["KEEP"] + ".c")
    base = r["clean, ignore the flag"]
    gain = lambda k: round(float(np.exp(np.log(r[k].clip(lower=1) / base.clip(lower=1)).mean()) - 1), 3)
    res = {"today": s, "shortlists": len(r), "forecast_inflated_times": lift, "fakes_caught": caught,
           "no_fakes": {n: gain(f"clean, {n}") for n in RESPONSES},
           "kinds": {k: {"truth known": gain(f"{k}, truth known"), **{n: {"views": gain(f"{k}, {n}"), "money_to_fakes": round(float(r[f"{k}, {n}, money"].mean()), 3)} for n in RESPONSES}} for k in KINDS}}
    print(json.dumps(res))
    if len(sys.argv) > 3:
        json.dump(res, open(sys.argv[3], "w"), indent=2)


G = {}
if __name__ == "__main__":
    main()
