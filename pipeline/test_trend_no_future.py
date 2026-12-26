"""The Trend Scout must not see the future: delete every later post, rebuild, and compare.

Usage: python3 pipeline/test_trend_no_future.py <work_dir> <week> [<week> ...]   (0 = 15 March 2019)
"""
import sys

import numpy as np

import trend_scout as t


def main():
    work, full = sys.argv[1], t.Data(sys.argv[1])
    for o in map(int, sys.argv[2:]):
        a, cut = full.table(o), t.Data(work, until=o)
        assert cut.post_week.max() == o, "later posts are still there"
        b = cut.table(o, label=False)
        cols = [c for c in b if c not in ("y", "y_now")]
        assert len(a) == len(b) and np.array_equal(a.i, b.i), "different topics qualify"
        worst = max(float(np.nanmax(np.abs(a[c].to_numpy(float) - b[c].to_numpy(float)))) for c in cols if a[c].notna().any())
        assert worst < 1e-5 and all((a[c].isna() == b[c].isna()).all() for c in cols), f"clues differ by {worst}"
        order = a.sort_values("month", ascending=False).i.to_numpy()
        assert np.array_equal(full.distinct(order, o, 20), cut.distinct(order, o, 20)), "different picks"
        assert a.y.notna().all()
        print(f"{t.date(t.ANCHOR + 7 * o)}: {len(a):,} topics, {len(cols)} clues identical with and without the future (largest gap {worst:.1e})")


if __name__ == "__main__":
    main()
