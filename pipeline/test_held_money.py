"""Would the held-money test notice a gain if there were one?

1. round-2 spending matches brute force on small random cases
2. in a made-up world where post 1 strongly predicts post 2, holding must win
3. in a made-up world where post 1 says nothing, holding must not win
"""
import itertools

import numpy as np
import pandas as pd

import held_money as h

rng = np.random.default_rng(3)
for _ in range(200):
    n = int(rng.integers(2, 6))
    cost, value = rng.choice([12_000, 40_000, 120_000], n), rng.lognormal(9, 1, n)
    most, room, budget = rng.integers(0, 3, n), rng.choice([100_000, 350_000], n), int(rng.choice([100_000, 400_000]))
    best = max((np.array(p) * value).sum() for p in itertools.product(range(3), repeat=n)
               if (np.array(p) <= most).all() and (np.array(p) * cost <= room).all() and (np.array(p) * cost).sum() <= budget)
    got = h.spend(value, cost, most, room, budget)
    assert (got <= most).all() and (got * cost).sum() <= budget and abs((got * value).sum() - best) < 1e-6 * max(best, 1)
print("round-2 spending matches brute force on 200 random cases")

for name, link in (("strong link", .85), ("no link", 0.0)):
    n = 1500
    subs = 10 ** rng.uniform(4, 6.8, n)
    model = 10 ** (.7 * np.log10(subs) + rng.normal(0, .5, n))
    a = rng.normal(0, .5, n)
    p = {f"p{k}": model * 10 ** (link * a + rng.normal(0, .5 * np.sqrt(1 - link ** 2), n)) if k > 1 else model * 10 ** a for k in (1, 2, 3)}
    x = rng.normal(0, .5, 4000)
    pairs = pd.DataFrame({"a": x, "b": link * x + rng.normal(0, .5 * np.sqrt(1 - link ** 2), 4000)})
    h.G.update(c=pd.DataFrame({"subs": subs, "model": model, **p}), curves={k: h.lesson(pairs, s) for k, s in h.NOISE.items()})
    r = pd.DataFrame([x for i in range(150) for x in h.run((i, np.sort(rng.choice(n, 60, replace=False))))])
    base = r[r.policy == "pay upfront"].set_index("run").views
    gain = {pol: round(float(np.exp(np.log(d.set_index("run").views / base).mean()) - 1), 3) for pol, d in r[r.noise == "exact"].groupby("policy")}
    print(f"made-up world, {name}:", gain)
    d = np.log(r[(r.noise == "exact") & (r.policy == "pass mark")].set_index("run").views / base)
    low, high = d.mean() - 1.96 * d.std() / np.sqrt(len(d)), d.mean() + 1.96 * d.std() / np.sqrt(len(d))
    top = gain["ceiling: knows posts 2 and 3"]
    print(f"   pass mark {low:+.3f} to {high:+.3f}; ceiling {top:+.3f}")
    assert (low > 0 and gain["pass mark"] > .2 * top) if link else abs(gain["pass mark"]) < .01
