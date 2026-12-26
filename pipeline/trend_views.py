"""Do posts about a picked topic get more views, and from which creators?

For posts in the go-live weeks, compare each post about a topic with the same
creator's other posts in those weeks. Views are the autumn-2019 numbers; all
posts compared are about the same age, so that is fair within a creator.

1. The 20 picked topics, split by how much of the creator's past year was on
   that topic: "owner" over 10% of posts, "newcomer" none.
2. One topic per creator, chosen from the topics they already own: the one with
   the best forecast, against their fastest last month, any, and the worst.

Usage: python3 pipeline/trend_views.py <work_dir> <first> <last> [<out.json>]
"""
import json
import os
import sys

import numpy as np
import pandas as pd

import trend_scout as t

OWN, MIN_OWN = .10, 3


def effect(g, rng):
    """Average lift, one vote per creator and planning day; range from resampling whole creators."""
    v = g.groupby(["cid", "origin"]).lift.mean().groupby("cid").agg(["sum", "size"]).to_numpy()
    i = rng.integers(0, len(v), (2000, len(v)))
    b = v[i, 0].sum(1) / v[i, 1].sum(1)
    return {"creators": len(v), "posts": len(g), "views": round(float(2 ** (v[:, 0].sum() / v[:, 1].sum()) - 1), 3), "range_95": [round(float(2 ** x - 1), 3) for x in np.percentile(b, [2.5, 97.5])]}


def main():
    work, first, last = sys.argv[1:4]
    picks = json.load(open(os.path.join(work, f"trend_picks_{first}_{last}.json")))
    f = pd.read_parquet(os.path.join(work, f"trend_forecast_{first}_{last}.parquet"))
    d, rng = t.Data(work), np.random.default_rng(0)
    p = pd.read_parquet(os.path.join(work, "trend_posts.parquet"))
    cid, v, week = p.cid.to_numpy(), np.log2(p.views.to_numpy() + 1), d.post_week
    use_week = week[d.post]
    A, B = [], []
    for today, by in picks.items():
        o = (t.day(today) - t.ANCHOR) // 7
        q = f[f.origin == o].set_index("i")
        ok = np.zeros(len(d.terms), bool)
        ok[q.index] = True
        past = (use_week > o - 52) & (use_week <= o) & ok[d.term]
        key, n = np.unique(cid[d.post[past]].astype(np.int64) << 20 | d.term[past], return_counts=True)
        own = pd.DataFrame({"cid": key >> 20, "i": key & 0xFFFFF, "n": n})
        total = pd.Series(cid[(week > o - 52) & (week <= o)]).value_counts()
        own["share"] = own.n / total.reindex(own.cid).to_numpy()
        now = (use_week >= o + t.GO[0]) & (use_week <= o + t.GO[1]) & ok[d.term]
        u = pd.DataFrame({"cid": cid[d.post[now]], "i": d.term[now], "post": d.post[now]})
        in_go = np.flatnonzero((week >= o + t.GO[0]) & (week <= o + t.GO[1]))
        every = pd.DataFrame({"cid": cid[in_go], "post": in_go, "v": v[in_go]})

        def lifts(h, touched):
            """h: posts on topic. touched: posts left out of the creator's comparison."""
            c = every[~every.post.isin(touched)].groupby("cid").v.agg(["mean", "size"])
            c = c[c["size"] >= 3]["mean"]
            h = h[h.cid.isin(c.index)]
            return h.assign(lift=v[h.post] - c.reindex(h.cid).to_numpy(), origin=o)

        for name, ids in by.items():
            h = u[u.i.isin(ids)].merge(own, how="left", on=["cid", "i"]).fillna({"share": 0})
            h = h.sort_values("share", ascending=False).drop_duplicates("post")
            A.append(lifts(h, h.post).assign(method=name))
        o1 = own[(own.share >= OWN) & (own.n >= MIN_OWN)].merge(q[["grow", "month"]], left_on="i", right_index=True)
        o1 = o1[o1.groupby("cid").i.transform("size") >= 2].assign(dice=lambda x: rng.random(len(x)))
        for name, col, up in (("own topic with the best forecast", "grow", False), ("own topic, fastest last month", "month", False), ("any own topic", "dice", False), ("own topic with the worst forecast", "grow", True)):
            c = o1.sort_values(col, ascending=up).drop_duplicates("cid")[["cid", "i"]]
            h = u.merge(c, on=["cid", "i"])
            B.append(lifts(h, h.post).assign(method=name))
    A, B = pd.concat(A, ignore_index=True), pd.concat(B, ignore_index=True)
    res = {"picked_topics": {}, "one_own_topic_per_creator": {}}
    for name, g in A.groupby("method", sort=False):
        res["picked_topics"][name] = {k: effect(x, rng) for k, x in (("everyone", g), ("owner", g[g.share > OWN]), ("newcomer", g[g.share == 0])) if x.cid.nunique() >= 20}
    for name, g in B.groupby("method", sort=False):
        res["one_own_topic_per_creator"][name] = effect(g, rng)
    for part, r in res.items():
        print(part)
        for name, x in r.items():
            print(f"  {name:36s}", x if "views" in x else " | ".join(f"{k} {y['views']:+.1%} ({y['range_95'][0]:+.1%} to {y['range_95'][1]:+.1%}, {y['creators']})" for k, y in x.items()))
    if len(sys.argv) > 4:
        json.dump(res, open(sys.argv[4], "w"), indent=1)


if __name__ == "__main__":
    main()
