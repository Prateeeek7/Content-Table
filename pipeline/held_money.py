"""Held money: pay for post 1, hold the rest until post 1 passes a mark.

Calendar for every plan: round 1 is days 1-21, readings are taken a week after
each post, round 2 is days 29-56. Upfront and held plans use the same real
posts: a creator's first post in round 1 and first two in round 2.

What post 1 teaches about post 2 is learned from pairs of older posts that
were known on the planning date. Our data has one view count per post, so the
early reading is the real result blurred by noise. Three noise levels:
  exact   the final result were known early (best case, not achievable)
  fair    typical miss about 1.6 times
  rough   typical miss about 2.8 times, the most that Indian lone posts suggest

Pass mark: post 1 passes if the creator's updated forecast still beats the
best other use of the held money, which is named in advance.

Usage: python3 pipeline/held_money.py <work_dir> <today> [<out.json> [<policy>]]
"""
import json
import multiprocessing as mp
import os
import sys

os.environ.setdefault("OMP_NUM_THREADS", "2")
import numpy as np
import pandas as pd

import train_model as m

NOISE = {"exact": 0.0, "fair": .30, "rough": .67}
UNIT = 4000
FIXED = {"drop under 25% of forecast": .25, "drop under 50% of forecast": .5, "drop under forecast": 1.0}
WIDE = {"try wide, 40% first": .4, "try wide, 55% first": .55, "try wide, 70% first": .7}
SHORTLISTS, SIZE = 1000, 60


def learn(t, pool):
    """Pairs of misses (post 1, post 2) from the newest posts known today."""
    tr = t[(t.set == "train") & ~t.new_creator & (t.y > 0)].copy()
    cols = [c for c in t if c[:2] in ("k_", "r_", "t_")] + ["cat"]
    newest = np.sort(tr.origin.unique())[-4:]
    model = m.Intel(cols).fit(tr[tr.origin < newest[0] - 28], pool)
    b = tr[tr.origin.isin(newest)]
    b = b.assign(miss=np.log10(np.maximum(b.y, 1)) - model.raw(b)[:, 1], when=b.post_day - b.origin).sort_values("when")
    one, two = b[b.when <= 21].groupby(["cid", "origin"]).miss.first(), b[b.when > 28].groupby(["cid", "origin"]).miss.first()
    return pd.concat([one.rename("a"), two.rename("b")], axis=1).dropna()


def lesson(pairs, noise, seed=0):
    """Curve: miss read on post 1 -> expected miss on post 2 (both log10)."""
    rng = np.random.default_rng(seed)
    a = np.concatenate([pairs.a + rng.normal(0, noise, len(pairs)) for _ in range(5 if noise else 1)])
    b = np.tile(pairs.b - pairs.b.median(), 5 if noise else 1)
    q = np.quantile(a, np.linspace(0, 1, 11))
    i = np.clip(np.searchsorted(q, a, side="right") - 1, 0, 9)
    x = np.array([np.median(a[i == k]) for k in range(10)])
    y = np.array([np.median(b[i == k]) for k in range(10)])
    up = np.maximum.accumulate(y)
    down = np.minimum.accumulate(y[::-1])[::-1]
    return x, (up + down) / 2                                 # never teaches that a better post 1 is bad news


def spend(value, cost, most, room, budget):
    """Best use of `budget` in round 2: at most most[i] posts and room[i] rupees per creator."""
    B = int(budget // UNIT)
    best, back = np.zeros(B + 1), []
    for v, c, k, r in zip(value, cost, most, room):
        new, how = best.copy(), np.zeros(B + 1, int)
        for n in range(1, int(k) + 1):
            u = int(n * c // UNIT)
            if n * c > r or u > B:
                break
            cand = np.full(B + 1, -1.0)
            cand[u:] = best[:B + 1 - u] + n * v
            w = cand > new
            new[w], how[w] = cand[w], n
        back.append(how)
        best = new
    posts, b = np.zeros(len(value), int), B
    for i in range(len(value) - 1, -1, -1):
        posts[i] = back[i][b]
        b -= int(posts[i] * cost[i] // UNIT)
    return posts


def limits(first, second, cost):
    """Posts and rupees still allowed per creator in round 2."""
    return np.minimum(2, m.MAX_POSTS - first - second), m.MAX_SHARE * m.BUDGET - (first + second) * cost


def wide_start(value, cost, share):
    full = m.BUDGET
    try:
        m.BUDGET, keep = int(full * share), (m.MAX_POSTS, m.MAX_SHARE)
        m.MAX_POSTS, m.MAX_SHARE = 1, keep[1] / share
        return m.best_plan(value, cost)
    finally:
        m.BUDGET = full
        m.MAX_POSTS, m.MAX_SHARE = keep


def pass_marks(plan, value, cost, curve):
    """For each creator with held posts: the miss (log10) post 1 may show before the money moves."""
    first = (plan > 0).astype(int)
    held = plan - first
    marks = np.full(len(plan), np.nan)
    for i in np.flatnonzero(held):
        most, room = limits(first, held, cost)
        most[i] = 0
        other = spend(value, cost, most, room, held[i] * cost[i])
        need = np.log10(max((other * value).sum(), 1e-9) / (held[i] * value[i]))
        x, y = curve
        marks[i] = -np.inf if need <= y[0] else np.inf if need > y[-1] else np.interp(need, y + np.arange(len(y)) * 1e-9, x)
    return marks


def run(a):
    seed, idx = a
    c, curves = G["c"].iloc[idx], G["curves"]
    value, real = c.model.to_numpy(), c[["p1", "p2", "p3"]].to_numpy()
    cost = m.price(c.subs.to_numpy())
    plan = m.best_plan(value, cost)
    if plan.sum() == 0:
        return []
    first = (plan > 0).astype(int)
    rows = []

    def add(noise, name, a1, a2, released=np.nan, holding=np.nan, mark=np.nan, free=np.nan):
        got = (a1 * real[:, 0]).sum() + ((a2 > 0) * real[:, 1]).sum() + ((a2 > 1) * real[:, 2]).sum()
        flop = lambda col, on: (on * cost * (real[:, col] < .5 * value)).sum()
        rows.append({"run": seed, "noise": noise, "policy": name, "views": got, "spent": ((a1 + a2) * cost).sum(),
                     "on_flops": flop(0, a1) + flop(1, a2 > 0) + flop(2, a2 > 1), "released": released, "held_share": holding, "mark": mark, "no_mark": free})

    add("-", "pay upfront", first, plan - first)
    most, room = limits(first, 0, cost)
    add("exact", "ceiling: knows posts 2 and 3", first, spend(real[:, 1:].mean(1), cost, most, room, m.BUDGET - (first * cost).sum()))
    rng = np.random.default_rng(seed)
    blur = rng.normal(0, 1, len(c))
    miss = np.log10(np.maximum(real[:, 0], 1)) - np.log10(value)
    held = plan - first
    holding = (held * cost).sum() / m.BUDGET
    for noise, sd in NOISE.items():
        read = miss + sd * blur
        curve = curves[noise]
        learned = lambda tried: value * 10 ** np.where(tried > 0, np.interp(read, *curve), 0)

        def move(passed, name, marks=None):
            """Release what passed; put the rest where it now looks best."""
            keep = np.where(passed, held, 0)
            left = m.BUDGET - (first * cost).sum() - (keep * cost).sum()
            most, room = limits(first, keep, cost)
            most = np.where(~passed & (first > 0) & (held > 0), 0, np.minimum(most, 2 - keep))
            extra = spend(learned(first), cost, most, room, left)
            n = (held > 0).sum()
            z = marks[held > 0] if marks is not None and n else np.array([np.nan])
            add(noise, name, first, keep + extra, (passed & (held > 0)).sum() / n if n else np.nan, holding,
                10 ** np.median(z[np.isfinite(z)]) if np.isfinite(z).any() else np.nan, np.mean(z == -np.inf))

        marks = pass_marks(plan, value, cost, curve)
        move(read >= marks, "pass mark", marks)
        for name, f in FIXED.items():
            move(read >= np.log10(f), name)
        most, room = limits(first, 0, cost)
        add(noise, "re-plan everything", first, spend(learned(first), cost, most, room, m.BUDGET - (first * cost).sum()), np.nan, holding)
        for name, f in WIDE.items():
            w = wide_start(value, cost, f)
            if w.sum() == 0:
                w = first
            most, room = limits(w, 0, cost)
            add(noise, name, w, spend(learned(w), cost, most, room, m.BUDGET - (w * cost).sum()), np.nan, 1 - (w * cost).sum() / m.BUDGET)
    return rows


def main():
    work, today = sys.argv[1:3]
    t = pd.read_parquet(os.path.join(work, f"table_{today}.parquet"))
    target = "y" if today == "2019-03-15" else "y210"          # practice posts are older when recorded, so use their day-210 views
    t = t[t[target].notna() & t.core].copy()
    cats = sorted(t[t.set == "train"].category.unique())
    t["cat"] = t.category.map({c: i for i, c in enumerate(cats)}).astype(float)
    te = t[t.set == "test"].assign(when=lambda d: d.post_day - d.origin).sort_values(["when", "cid"])
    one, two = te[te.when <= 21].groupby("cid")[target], te[te.when > 28].groupby("cid")[target]
    c = pd.read_parquet(os.path.join(work, f"creators_{today}.parquet"))[["subs", "model", "r_spread30"]]
    c = c.join(one.first().rename("p1")).join(two.nth(0).to_frame("p2").set_index(te.loc[two.nth(0).index, "cid"])).join(
        two.nth(1).to_frame("p3").set_index(te.loc[two.nth(1).index, "cid"])).dropna()
    with mp.Pool(3) as pool:
        pairs = learn(t, pool)
    G["c"], G["curves"] = c, {k: lesson(pairs, s) for k, s in NOISE.items()}
    rng = np.random.default_rng(11)
    jobs = [(i, np.sort(rng.choice(len(c), SIZE, replace=False))) for i in range(SHORTLISTS)]
    with mp.get_context("fork").Pool(8) as pool:
        r = pd.DataFrame([x for y in pool.imap_unordered(run, jobs, chunksize=10) for x in y])
    base = r[r.policy == "pay upfront"].set_index("run")
    print(f"\n===== {today}: {len(pairs):,} older pairs, {len(c):,} creators, {base.shape[0]} shortlists. "
          f"Upfront: money on posts under half their forecast {base.on_flops.sum() / base.spent.sum():.0%}")
    out = {"today": today, "pairs": len(pairs), "creators": len(c), "upfront_money_on_flops": round(float(base.on_flops.sum() / base.spent.sum()), 3),
           "lesson": {k: {"post1_vs_forecast": (10 ** x).round(2).tolist(), "post2_vs_forecast": (10 ** y).round(2).tolist()} for k, (x, y) in G["curves"].items()}, "policies": {}}
    only = sys.argv[4] if len(sys.argv) > 4 else None
    for (noise, name), d in r[r.noise != "-"].groupby(["noise", "policy"], sort=False):
        d = d.set_index("run")
        b = base.loc[d.index]
        ratio = d.views / b.views
        i = rng.integers(0, len(d), (1000, len(d)))
        boot = np.exp(np.log(ratio.to_numpy())[i].mean(1)) - 1
        v = {"average_gain": np.exp(np.log(ratio).mean()) - 1, "low": np.percentile(boot, 2.5), "high": np.percentile(boot, 97.5), "total_gain": d.views.sum() / b.views.sum() - 1,
             "better": (ratio > 1.0001).mean(), "worse": (ratio < .9999).mean(), "bad_case": np.percentile(d.views, 10) / np.percentile(b.views, 10) - 1,
             "flops": d.on_flops.sum() / d.spent.sum(), "released": d.released.mean(), "held": d.held_share.mean(),
             "typical_mark": d.mark.median(), "no_mark_needed": d.no_mark.mean()}
        out["policies"][f"{noise} | {name}"] = {k: round(float(x), 3) for k, x in v.items()}
        if only is None or only == name:
            print(f"  {noise:6s}{name:28s} gain {v['average_gain']:+.1%} ({v['low']:+.1%} to {v['high']:+.1%})  total {v['total_gain']:+.1%}  better/worse {v['better']:.0%}/{v['worse']:.0%}"
                  f"  bad case {v['bad_case']:+.1%}  flops {v['flops']:.0%}  released {v['released']:.0%}  held {v['held']:.0%}"
                  + (f"  middle mark {v['typical_mark']:.0%} of forecast; {v['no_mark_needed']:.0%} of held creators need none" if name == "pass mark" else ""))
    print("  lesson (exact):", out["lesson"]["exact"], "\n  lesson (rough):", out["lesson"]["rough"])
    if len(sys.argv) > 3:
        json.dump(out, open(sys.argv[3], "w"), indent=2)


G = {}
if __name__ == "__main__":
    main()
