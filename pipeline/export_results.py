"""Write what really happened after the planning day, for the sealed envelope.

Kept in its own file, in the same order as creators.json. The page loads it only
after a plan is approved and its envelope opened. The file's fingerprint goes
into creators.json, so the page can show that the results were fixed before
anyone planned.

Which posts count is mechanical, never chosen by result:
  post 1       the creator's first post after the planning day
  posts 2, 3   their first two posts from day 29 on (after post 1 has been read);
               if there are fewer, their next posts after post 1
Views are as recorded between 29 October and 23 November 2019. These are the
creators' ordinary posts. No brand paid for them.

Usage: python3 pipeline/export_results.py <work_dir> <today> <site_dir>
"""
import hashlib
import json
import os
import sys

import numpy as np
import pandas as pd

import export_site as x
from rebuild_past import day

ROUND2, WINDOW = 29, 56


def main():
    work, today, site = sys.argv[1:4]
    c, _ = x.pool(work, today)
    t = pd.read_parquet(os.path.join(work, f"table_{today}.parquet"), columns=["cid", "set", "post_day", "y"])
    t = t[(t.set == "test") & t.y.notna() & t.cid.isin(c.index)].sort_values(["cid", "post_day"], kind="stable")
    o, rows, filled = day(today), [], 0
    by = {k: (g.post_day.to_numpy() - o, g.y.to_numpy()) for k, g in t.groupby("cid")}
    for cid in c.index:
        d, y = by.get(cid, (np.array([]), np.array([])))
        late = [i for i in range(1, len(d)) if d[i] >= ROUND2][:2]
        more = [i for i in range(1, len(d)) if i not in late][:2 - len(late)]
        filled += bool(more) and len(late) < 2
        use = ([0] if len(d) else []) + sorted(late + more)
        rows.append([[int(d[i]) for i in use], [int(y[i]) for i in use], int(len(d)), x.sig(float(np.median(y))) if len(d) else None])
    out = {"today": today, "opens": str(np.datetime64(today) + WINDOW), "recorded": ["2019-10-29", "2019-11-23"], "columns": ["days", "views", "posts", "typical"], "rows": rows}
    raw = json.dumps(out, separators=(",", ":")).encode()
    open(os.path.join(site, "data", "results.json"), "wb").write(raw)
    path = os.path.join(site, "data", "creators.json")
    data = json.load(open(path))
    assert len(data["creators"]) == len(rows) and all(a[3] == x.sig(b, 2) for a, b in zip(data["creators"], c.subs)), "not the same creators in the same order"
    data["sealed"] = {"fingerprint": hashlib.sha256(raw).hexdigest(), "opens": out["opens"], "recorded": out["recorded"]}
    json.dump(data, open(path, "w"), separators=(",", ":"), ensure_ascii=False)
    n = pd.Series([len(r[0]) for r in rows]).value_counts().sort_index()
    print(len(rows), "creators;", {int(k): int(v) for k, v in n.items()}, "by number of posts we can show;", filled, "needed an earlier post for round 2;", len(raw) // 1024, "KB")


if __name__ == "__main__":
    main()
