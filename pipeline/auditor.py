"""Campaign Auditor: point out creators whose numbers deserve a look.

A flag means "something to check", never an accusation. Each check compares a
creator with their own past or with creators of similar size, using weekly
follower and view readings up to a week before the planning date, plus likes.
(Likes were recorded in autumn 2019; we use only likes per view.)

Limits are not learned from fakes. They are set so that all checks together
flag a chosen share of untouched creators, 5% by default.

Usage: python3 pipeline/auditor.py likes <work_dir>
       python3 pipeline/auditor.py planted <work_dir> <today> [<out.json>]
       python3 pipeline/auditor.py purge <work_dir> [<out.json>]
"""
import json
import multiprocessing as mp
import os
import sys

import numpy as np
import pandas as pd

from rebuild_past import LAG, day
from train_model import Line

CHECKS = {
    "follower_jump": "Followers jumped within three weeks without the views to explain it",
    "follower_drift": "For months, followers have grown much faster than views explain",
    "quiet_audience": "Far fewer views than other creators with this many followers",
    "views_without_likes": "Some recent posts have many views but unusually few likes",
    "views_without_followers": "Views jumped but followers did not move",
}
SIMPLE = {"simple jump rule": "s_jump", "views per follower only": "s_quiet"}
FAKES = {  # kind: strengths
    "followers bought at once": (.10, .25, .50, 1.0),
    "followers bought slowly": (.10, .25, .50, 1.0),
    "followers bought long ago": (.50, 1.0, 3.0),
    "views bought": (3, 10, 30),
    "views and likes bought": (3, 10, 30),
}
FLAG_SHARE = .05


def build_likes(work):
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq
    ids = pd.read_parquet(os.path.join(work, "panel_ids.parquet")).channel
    t = pq.read_table(os.path.join(work, "indian_videos.parquet"), columns=["channel_id", "upload_date", "view_count", "like_count"])
    d = t.filter(pc.is_in(t["channel_id"], value_set=pa.array(ids))).to_pandas()
    d["cid"] = d.channel_id.map({c: i for i, c in enumerate(ids)}).astype("int32")
    d["day"] = pd.to_datetime(d.upload_date.str[:10], errors="coerce").values.astype("datetime64[D]").astype("float64")
    d = d.dropna(subset=["day", "view_count"]).sort_values(["cid", "day"])
    d[["cid", "day", "view_count", "like_count"]].rename(columns={"view_count": "views", "like_count": "likes"}).to_parquet(os.path.join(work, "panel_likes.parquet"))
    print(f"{len(d):,} posts with likes for {d.cid.nunique():,} channels")


def usable_weeks(g, s, subs):
    """Leave out recording glitches, so nobody is flagged for them.

    Views going down (videos deleted) and follower counts that stay frozen,
    with the catch-up jump afterwards, say nothing about the creator.
    """
    seen = g > 0
    ok = seen & (g > .05 * np.median(g[seen])) if seen.any() else seen
    frozen = (s == 0) & (subs > 2000)
    run = 0
    for i in range(len(s)):
        if frozen[i]:
            run += 1
            ok[i] = False
        else:
            if run >= 2:
                ok[i:i + 3] = False
            run = 0
    return ok


def windows(x, width):
    return np.convolve(x, np.ones(width), "valid")


def measure(wd, wv, ws, pv, pl, slope):
    """Raw evidence for one creator from readings and posts up to the cut."""
    if len(wd) < 27 or ws[-1] < 1:
        return None
    w = np.diff(wd) / 7
    g, s, before = (np.diff(wv) / w)[-52:], (np.diff(ws) / w)[-52:], ws[:-1][-52:]
    subs, recent = ws[-1], np.arange(len(g)) >= len(g) - 26
    ok = usable_weeks(g, s, before)
    f = {"subs": subs, "l_subs": np.log10(subs), "usable": int(ok.sum()), "s_jump": (s / np.maximum(before, 1))[recent].max()}
    f["l_g13"] = np.log10(np.maximum(g[-13:], 0).mean() + 1)
    for k in ("follower_jump", "follower_drift", "views_without_followers"):
        f[k] = np.nan
    g, s, before, recent = g[ok], s[ok], before[ok], recent[ok]
    if len(g) >= 24:
        # followers per view in each window, against the same creator's other windows
        for width, name in ((3, "follower_jump"), (13, "follower_drift")):
            S, V = windows(s, width), windows(g, width)
            c, B = np.log10(np.maximum(S, 1) / V), np.maximum(before[:len(S)], 1)
            best = 0.0
            for i in np.flatnonzero(recent[width - 1:]):
                far = np.abs(np.arange(len(S)) - i) >= width
                if far.sum() < 8:
                    continue
                beyond = c[i] - np.quantile(c[far], .9)
                extra = (S[i] - 10 ** np.median(c[far]) * V[i]) / B[i]      # followers the views do not explain, as a share of all
                if beyond > 0 and extra > .03:
                    best = max(best, beyond * np.log10(1 + 100 * extra) if width == 3 else beyond)
                if width == 3 and V[i] >= 2 * np.median(V[far]):
                    f["views_without_followers"] = np.fmax(f["views_without_followers"], (np.quantile(c[far], .1) - c[i]) * np.log10(V[i] / np.median(V[far])))
            f[name] = best
        f["views_without_followers"] = np.nan_to_num(f["views_without_followers"])
    ok = np.isfinite(pl) & (pv >= 100)
    lv, ll = np.log10(pv[ok][-100:]), np.log10(pl[ok][-100:] + 1)
    if len(lv) >= 20:
        r = ll - slope * lv
        r = r - np.median(r)
        spread = max(np.median(np.abs(r)) * 1.48, .08)
        last, big = r[-10:], lv[-10:] > np.median(lv)
        f["views_without_likes"] = -np.sort(np.where(big, last, 0))[:2].mean() / spread
    else:
        f["views_without_likes"] = np.nan
    return f


def plant(kind, x, wd, wv, ws, pv, pl, rng):
    """Turn an untouched creator into a fake, up to the cut."""
    wv, ws, pv, pl = wv.copy(), ws.copy(), pv.copy(), pl.copy()
    n = len(wd)
    if kind == "followers bought at once":
        a = n - int(rng.integers(3, 21))
        ws += ws[a] * x * np.clip((np.arange(n) - a + 1) / 2, 0, 1)
    elif kind == "followers bought slowly":
        a = n - int(rng.integers(14, 21))
        ws += ws[a] * x * np.clip((np.arange(n) - a) / 13, 0, 1)
    elif kind == "followers bought long ago":
        ws *= 1 + x
    else:
        last = np.arange(max(0, len(pv) - 10), len(pv))
        i = rng.choice(last, min(3, len(last)), replace=False)
        extra = pv[i] * (x - 1)
        pv[i] += extra
        if "likes" in kind:
            pl[i] *= x
        for e in extra:                                            # bought views arrive over two weeks
            a = n - int(rng.integers(2, 9))
            wv += e * np.clip((np.arange(n) - a + 1) / 2, 0, 1)
    return wv, ws, pv, pl


def _work(a):
    cid, wd, wv, ws, pv, pl, slope, plants, seed = a
    out = []
    f = measure(wd, wv, ws, pv, pl, slope)
    if f is None:
        return out
    out.append({"cid": cid, "kind": "untouched", "x": 0, **f})
    for j, (kind, x) in enumerate(plants):
        rng = np.random.default_rng([seed, cid, j])
        v = plant(kind, x, wd, wv, ws, pv, pl, rng)
        out.append({"cid": cid, "kind": kind, "x": x, **measure(wd, *v, slope)})
    return out


def evidence(work, today, fake_share=0.0, seed=1):
    """Evidence table for everyone who qualifies on that day, plus planted copies."""
    cut = day(today) - LAG
    cids = pd.read_parquet(os.path.join(work, f"table_{today}.parquet"), columns=["cid", "set", "core", "category"])
    cat = cids[(cids.set == "test") & cids.core].drop_duplicates("cid").set_index("cid").category
    w = pd.read_parquet(os.path.join(work, "panel_weekly.parquet"))
    w = w[(w.day <= cut) & (w.day > cut - 54 * 7 - 7) & w.cid.isin(cat.index)]
    p = pd.read_parquet(os.path.join(work, "panel_likes.parquet"))
    p = p[(p.day <= cut) & p.cid.isin(cat.index)]
    q = p[(p.views >= 100) & p.likes.notna()]
    lv, ll = np.log10(q.views), np.log10(q.likes + 1)
    dv, dl = lv - lv.groupby(q.cid).transform("mean"), ll - ll.groupby(q.cid).transform("mean")
    slope = float((dv * dl).sum() / (dv ** 2).sum())
    posts = {c: (g.views.to_numpy(float), g.likes.to_numpy(float)) for c, g in p.groupby("cid")}
    every = [(k, x) for k, xs in FAKES.items() for x in xs] if fake_share else []
    rng = np.random.default_rng(seed)
    jobs = [(c, g.day.to_numpy(), g.views.to_numpy(), g.subs.to_numpy(), *posts[c], slope, every if rng.random() < fake_share else [], seed) for c, g in w.groupby("cid") if c in posts]
    with mp.Pool(8) as pool:
        e = pd.DataFrame([r for rs in pool.imap_unordered(_work, jobs, chunksize=16) for r in rs])
    e["category"] = e.cid.map(cat)
    return e


def add_peers(e):
    """Compare with similar creators: lines fitted on untouched creators only."""
    base = e.kind == "untouched"
    D = pd.get_dummies(e.category).astype(float)
    D = D.loc[:, D[base].sum() >= 30].to_numpy()
    X2 = np.c_[e[["l_subs"]], D]
    one = np.ones(base.sum())
    e["quiet_audience"] = Line().fit(X2[base], e.l_g13[base].to_numpy(), one, ridge=1.0).predict(X2) - e.l_g13
    e["s_quiet"] = e.l_subs - e.l_g13
    return e


def set_limits(e, share=FLAG_SHARE, names=tuple(CHECKS)):
    """One common strictness for all checks, so together they flag `share` of untouched creators."""
    base = e[e.kind == "untouched"]
    lo, hi = 0.0, share
    for _ in range(40):
        q = (lo + hi) / 2
        lim = {k: base[k].quantile(1 - q) for k in names}
        flagged = np.logical_or.reduce([base[k] > v for k, v in lim.items()]).mean()
        lo, hi = (q, hi) if flagged < share else (lo, q)
    return lim


def flags(e, lim):
    return pd.DataFrame({k: e[k] > v for k, v in lim.items()})


def planted(work, today, out=None, fake_share=.5, seed=1):
    e = add_peers(evidence(work, today, fake_share, seed))
    lim = set_limits(e)
    hit = {"auditor": flags(e, lim).any(axis=1)}
    for n, k in SIMPLE.items():
        hit[n] = e[k] > e[e.kind == "untouched"][k].quantile(1 - FLAG_SHARE)
    base = e.kind == "untouched"
    # an honest creator who was already flagged proves nothing, so fakes are judged on creators not flagged before
    clean = {n: ~e.cid.isin(e.cid[base & h]) for n, h in hit.items()}
    res = {"today": today, "creators": int(base.sum()), "flagged_untouched": {n: round(float(h[base].mean()), 3) for n, h in hit.items()},
           "limits": {k: round(float(v), 4) for k, v in lim.items()}, "caught": {}}
    print(f"\n===== {today}: {base.sum():,} untouched creators, {e[~base].cid.nunique():,} of them copied into fakes; flagged untouched {res['flagged_untouched']}")
    F = flags(e, lim)
    for kind, xs in FAKES.items():
        for x in xs:
            m = (e.kind == kind) & (e.x == x)
            r = {n: round(float(h[m & clean[n]].mean()), 3) for n, h in hit.items()}
            why = F[m & clean["auditor"]].mean().sort_values(ascending=False)
            res["caught"][f"{kind} | {x}"] = r
            print(f"  {kind:27s}{('+%d%%' % (x * 100)) if 'followers' in kind else ('x%d' % x):>7s}  " + "  ".join(f"{n} {v:.0%}" for n, v in r.items()) + "    by: " + ", ".join(f"{k} {v:.0%}" for k, v in why.head(2).items()))
    u = F[base]
    print(f"  cannot check followers (too few usable weeks): {e[base].follower_jump.isna().mean():.1%}; likes: {e[base].views_without_likes.isna().mean():.1%}")
    print("  untouched flagged by check:", {k: round(float(v), 3) for k, v in u.mean().items()})
    if out:
        json.dump(res, open(out, "w"), indent=2)
    return e, lim


def purge(work, out=None):
    """A real event. On 13-14 December 2018 YouTube removed spam subscriptions.
    Flags use readings up to 8 December. Did flagged creators lose followers more often?

    Lost = lowest reading from 11 to 25 December at least 0.2% below the last one before.
    Slow growers show losses more easily, so we compare within groups of equal growth.
    """
    today = "2018-12-15"
    e = add_peers(evidence(work, today))
    lim = set_limits(e)
    w = pd.read_parquet(os.path.join(work, "panel_weekly.parquet"))
    w = {c: (g.day.to_numpy(), g.subs.to_numpy()) for c, g in w[w.cid.isin(e.cid)].groupby("cid")}

    def lost(c, start):
        d, s = w[c]
        a, b, m = (d <= start) & (d > start - 9), (d <= start - 28) & (d > start - 37), (d > start) & (d <= start + 15)
        if not (a.any() and b.any() and m.any()):
            return np.nan, np.nan
        return s[m].min() / s[a][-1] - 1 <= -.002, s[a][-1] / s[b][-1] - 1

    e[["lost", "growth"]] = [lost(c, day("2018-12-10")) for c in e.cid]
    e["lost_before"] = [lost(c, day("2018-11-12"))[0] for c in e.cid]
    e = e.dropna(subset=["lost", "growth"]).astype({"lost": float})
    e["group"] = pd.qcut(e.growth, 5, labels=False)
    e["auditor"] = flags(e, lim).any(axis=1)
    for n, k in SIMPLE.items():
        e[n] = e[k] > e[k].quantile(1 - FLAG_SHARE)
    res = {"creators": len(e), "lost_followers": round(e.lost.mean(), 4), "lost_in_a_normal_fortnight": round(float(e.lost_before.astype(float).mean()), 4), "by": {}}
    print(f"\n===== purge of 13-14 December 2018: {len(e):,} creators; {e.lost.mean():.1%} lost followers ({res['lost_in_a_normal_fortnight']:.1%} in a normal fortnight)")
    rng = np.random.default_rng(0)
    for n in ["auditor", *SIMPLE, *CHECKS]:
        f = e[n] if n in ("auditor", *SIMPLE) else e[n] > lim[n]
        expect = e.lost.groupby(e.group).mean().reindex(e.group[f]).mean()
        same = [e.lost.groupby(e.group).transform(lambda x: rng.permutation(x.to_numpy()))[f].mean() for _ in range(2000 if n in ("auditor", *SIMPLE) else 200)]
        r = {"flagged": int(f.sum()), "lost_if_flagged": round(float(e.lost[f].mean()), 3), "lost_if_not": round(float(e.lost[~f].mean()), 3),
             "expected_from_growth_alone": round(float(expect), 3), "chance_of_this_by_luck": round(float((np.array(same) >= e.lost[f].mean()).mean()), 4)}
        res["by"][n] = r
        print(f"  {n:26s}", r)
    if out:
        json.dump(res, open(out, "w"), indent=2)


if __name__ == "__main__":
    if sys.argv[1] == "likes":
        build_likes(sys.argv[2])
    elif sys.argv[1] == "planted":
        planted(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else None)
    elif sys.argv[1] == "purge":
        purge(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
