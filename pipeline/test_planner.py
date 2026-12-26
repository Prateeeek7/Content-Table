"""Check the planner against trying every possible plan on small random cases."""
import itertools

import numpy as np

import train_model as m

rng = np.random.default_rng(5)
for case in range(150):
    n = int(rng.integers(4, 7))
    cost, value = rng.choice([12_000, 40_000, 120_000, 300_000], n), rng.lognormal(9, 1.2, n)
    m.BUDGET = int(rng.choice([300_000, 600_000, 1_000_000]))
    ok = lambda p: (p * cost).sum() <= m.BUDGET and (p * cost).max() <= m.MAX_SHARE * m.BUDGET and (p > 0).sum() >= m.MIN_CREATORS
    all_plans = [np.array(p) for p in itertools.product(range(m.MAX_POSTS + 1), repeat=n)]
    best = max(((p * value).sum() for p in all_plans if ok(p)), default=None)
    got = m.best_plan(value, cost)
    if best is None:
        assert got.sum() == 0, "returned a plan although none is allowed"
    else:
        assert ok(got) and abs((got * value).sum() - best) < 1e-6 * best, (case, got, best)
print("planner matches brute force on 150 random cases")
