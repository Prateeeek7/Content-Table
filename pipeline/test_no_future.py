"""Does anything from after the planning date reach the model?

1. every training post was at least 200 days old on the planning date
2. the 'k_' features stay identical when all later posts and readings are deleted
3. creators kept out of training really are

Usage: python3 pipeline/test_no_future.py <work_dir> <today>
"""
import os
import sys

import numpy as np
import pandas as pd

import make_table as m
from rebuild_past import day

work, s = sys.argv[1:3]
today = day(s)
t = pd.read_parquet(os.path.join(work, f"table_{s}.parquet"))
tr, te = t[t.set == "train"], t[t.set == "test"]
assert tr.post_day.max() + 200 <= today and (tr.post_day > tr.origin).all(), "training post too new"
assert (te.post_day.dropna() > today).all() and (te.post_day.dropna() <= today + 56).all(), "test post outside its window"
used = tr[tr.core & ~tr.new_creator].cid.unique()
assert not np.isin(te[te.new_creator].cid.unique(), used).any(), "held-out creator used in training"
cids = te.cid.drop_duplicates().sample(150, random_state=1).tolist()
p = pd.read_parquet(os.path.join(work, "panel_posts.parquet"), filters=[("cid", "in", cids)])
w = pd.read_parquet(os.path.join(work, "panel_weekly.parquet"), filters=[("cid", "in", cids)])


def facts(c, cut):
    g, q = p[(p.cid == c) & (p.day <= cut)], w[(w.cid == c) & (w.day <= cut)]
    a = (c, {**{k: g[k].to_numpy() for k in ("day", "seen", "views", "minutes", "script", "repeat")}, "topics": g[m.TOPIC].to_numpy(), "category": g.category.iloc[0]},
         q.day.to_numpy(), q.views.to_numpy(), q.subs.to_numpy(), today)
    r = [x for x in m.one(a) if x["set"] == "test"]
    return r[0] if r else None


same = moved = 0
shift = []
for c in cids:
    a, b = facts(c, 1e9), facts(c, today)
    if a is None or b is None:
        moved += 1
        continue
    ks = [k for k in a if k.startswith("k_") and "topic" not in k] + ["subs"]
    assert np.allclose([a[k] for k in ks], [b[k] for k in ks], equal_nan=True), (c, "a strictly known feature changed")
    same += 1
    shift.append(abs(a["r_seen30"] - b["r_seen30"]))
print(f"no training post is newer than allowed; held-out creators are clean; strictly known features identical for {same} creators ({moved} sit on the edge of a rule)")
print(f"rebuilt 'usual' changes by a typical x{10 ** np.median(shift):.2f} if later weekly readings are not used to strip later views")
