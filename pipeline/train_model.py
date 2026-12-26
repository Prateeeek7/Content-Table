"""Influencer Intel: predict the views of a creator's next posts, with a range.

Method, chosen on two practice dates (15 Aug and 15 Dec 2018) and then frozen:
  1. a straight-line model on the log of recent results (least absolute error)
  2. small boosted trees on what is left, for the low, middle and high value
  3. ranges widened until they held 80% of the newest training posts, which
     the range models had not seen; separately for steady and jumpy creators
Creators count equally, however often they post. 10% are never trained on.

Usage: python3 pipeline/train_model.py <work_dir> <today> [<out.json>]
"""
import json
import multiprocessing as mp
import os
import sys

os.environ.setdefault("OMP_NUM_THREADS", "3")
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

LINE = ["r_usual10", "r_usual30", "r_usual100", "r_now10", "r_now30", "r_now100", "r_seen10", "r_seen30", "r_seen100", "r_mean10",
        "k_gain28", "k_gain91", "k_gain364", "k_perpost91", "k_perpost182", "k_subs", "k_floor", "k_peak", "k_posts91"]
TREES = dict(max_iter=200, learning_rate=.03, max_leaf_nodes=8, min_samples_leaf=400, l2_regularization=10, max_features=.4, random_state=0)
QS = (.1, .5, .9)
BANDS = [(10_000, 12_000), (50_000, 40_000), (250_000, 120_000), (1_000_000, 300_000)]     # followers, assumed rupees per post
BUDGET, MAX_POSTS, MAX_SHARE, MIN_CREATORS = 1_000_000, 3, .35, 4


def wquantile(x, w, q):
    x, w = np.asarray(x), np.asarray(w)
    i = np.argsort(x)
    c = np.cumsum(w[i])
    return float(x[i][min(np.searchsorted(c, q * c[-1]), len(x) - 1)])


class Line:
    def fit(self, X, y, w, ridge=30.0):
        self.fill = np.nanmedian(X, axis=0)
        X = np.where(np.isnan(X), self.fill, X)
        self.mu, self.sd = X.mean(0), X.std(0)
        Z = np.c_[np.ones(len(X)), (X - self.mu) / self.sd]
        b, u = np.zeros(Z.shape[1]), w.copy()
        pen = np.r_[0, [ridge] * (len(b) - 1)]
        for _ in range(30):                                  # reweighting turns squared error into absolute error
            A = (Z * u[:, None]).T @ Z + np.diag(pen)
            b = np.linalg.solve(A, Z.T @ (u * y))
            u = w / np.maximum(np.abs(y - Z @ b), .05)
        self.b = b
        return self

    def predict(self, X):
        X = np.where(np.isnan(X), self.fill, X)
        return np.c_[np.ones(len(X)), (X - self.mu) / self.sd] @ self.b


def _tree(a):
    q, X, r, w = a
    return HistGradientBoostingRegressor(loss="quantile", quantile=q, **TREES).fit(X, r, sample_weight=w)


class Intel:
    def __init__(self, columns):
        self.columns = columns

    def _x(self, t):
        return t[self.columns].astype("float32")

    def fit(self, t, pool):
        y, w = np.log10(np.maximum(t.y, 1)).to_numpy(), t.weight.to_numpy()
        self.line = Line().fit(t[LINE].to_numpy(float), y, w)
        X = self._x(t)
        r = y - self.line.predict(t[LINE].to_numpy(float))
        self.trees = pool.map(_tree, [(q, X, r, w) for q in QS])
        return self

    def raw(self, t):
        X, base = self._x(t), self.line.predict(t[LINE].to_numpy(float))
        return np.sort(np.stack([base + m.predict(X) for m in self.trees], axis=1), axis=1)

    def group(self, t):
        return np.searchsorted(self.cuts, t.r_spread30.fillna(self.cuts[0]).to_numpy())

    def calibrate(self, t, pool):
        """Learn how much to widen the range from the newest training posts."""
        newest = np.sort(t.origin.unique())[-3:]
        a, b = t[t.origin < newest[0] - 28], t[t.origin.isin(newest)]
        early = Intel(self.columns).fit(a, pool)
        self.cuts = [wquantile(b.r_spread30.fillna(b.r_spread30.median()), b.weight, q) for q in (1 / 3, 2 / 3)]
        p, y, g = early.raw(b), np.log10(np.maximum(b.y, 1)).to_numpy(), self.group(b)
        self.low = [wquantile((p[:, 0] - y)[g == k], b.weight[g == k], .9) for k in range(3)]
        self.high = [wquantile((y - p[:, 2])[g == k], b.weight[g == k], .9) for k in range(3)]
        return self

    def predict(self, t):
        p, g = self.raw(t), self.group(t)
        lo, hi = p[:, 0] - np.take(self.low, g), p[:, 2] + np.take(self.high, g)
        return np.stack([np.minimum(lo, p[:, 1]), p[:, 1], np.maximum(hi, p[:, 1])], axis=1)


def per_creator(x, cid):
    return pd.Series(np.asarray(x, float)).groupby(np.asarray(cid)).mean()


def price(subs):
    return np.array([p for _, p in BANDS])[np.searchsorted([b for b, _ in BANDS], subs, side="right") - 1]


def smooth_price(subs):
    """A second price guess: rises with every follower instead of in steps."""
    p = 10 ** np.interp(np.log10(subs), np.log10([10_000, 25_000, 110_000, 500_000, 2_000_000, 20_000_000]), np.log10([7_000, 12_000, 40_000, 120_000, 300_000, 900_000]))
    return np.maximum(4000, np.round(p / 4000) * 4000)


def best_plan(value, cost):
    """Exact best plan: whole posts, budget, share, post and creator limits."""
    unit = 4000
    B, K = BUDGET // unit, MIN_CREATORS
    best = np.full((K + 1, B + 1), -np.inf)
    best[0] = 0
    back = []
    for v, c in zip(value, cost):
        new, how = best.copy(), np.zeros((K + 1, B + 1), int)
        for n in range(1, MAX_POSTS + 1):
            u = int(n * c // unit)
            if n * c > MAX_SHARE * BUDGET or u > B:
                break
            for k in range(K + 1):
                src = np.maximum(best[k - 1], best[k]) if k == K else best[k - 1] if k else None
                if src is None:
                    continue
                cand = np.full(B + 1, -np.inf)
                cand[u:] = src[:B + 1 - u] + n * v
                m = cand > new[k]
                new[k][m], how[k][m] = cand[m], n
        back.append((best, how))
        best = new
    posts, k, b = np.zeros(len(value), int), K, int(np.argmax(best[K]))
    for i in range(len(value) - 1, -1, -1):
        prev, how = back[i]
        n = how[k][b]
        if n:
            posts[i] = n
            b -= int(n * cost[i] // unit)
            k = k - 1 if k < K or prev[k - 1][b] >= prev[k][b] else k
    return posts


def most_followed(subs, cost):
    posts, left = np.zeros(len(subs), int), BUDGET
    for i in np.argsort(-subs, kind="stable"):
        if cost[i] <= min(left, MAX_SHARE * BUDGET):
            posts[i], left = 1, left - cost[i]
    return posts


def _pool(a):
    name, i, c, prices = a
    s = c.iloc[i]
    cost = (smooth_price if prices == "smooth" else price)(s.subs.to_numpy())
    plans = {"most_followed": most_followed(s.subs.to_numpy(), cost)}
    for k in ("followers_only", "recent_average", "usual", "autumn_usual", "model", "hindsight"):
        plans[k] = best_plan(s[k].to_numpy(), cost)
    return [{"pool": name, "prices": prices, "plan": k, "typical": (n * s.hindsight.to_numpy()).sum(), "average": (n * s.real_mean.to_numpy()).sum(),
             "spent": int((n * cost).sum()), "creators": int((n > 0).sum()), "posts": int(n.sum())} for k, n in plans.items()]


def main():
    work, today = sys.argv[1:3]
    t = pd.read_parquet(os.path.join(work, f"table_{today}.parquet"))
    t = t[t.y.notna() & t.core].copy()
    cats = sorted(t[t.set == "train"].category.unique())
    t["cat"] = t.category.map({c: i for i, c in enumerate(cats)}).astype(float)
    cols = [c for c in t if c[:2] in ("k_", "r_", "t_")] + ["cat"]
    tr, te = t[(t.set == "train") & ~t.new_creator & (t.y > 0)], t[t.set == "test"]
    out = {"today": today, "training_posts": len(tr), "training_creators": int(tr.cid.nunique()), "test_posts": len(te), "test_creators": int(te.cid.nunique())}
    with mp.Pool(4) as pool:
        model = Intel(cols).fit(tr, pool).calibrate(tr, pool)
        P = model.predict(te)
        y, w = np.log10(np.maximum(te.y, 1)).to_numpy(), tr.weight.to_numpy()
        ytr = np.log10(np.maximum(tr.y, 1)).to_numpy()
        guess = {}
        logv = lambda d, k: np.log10(np.maximum(d[k].to_numpy(float), 1))
        for name, k in (("recent_average", "seen_mean10"), ("usual", "seen_median10"), ("autumn_usual", "autumn_median10")):
            guess[name] = logv(te, k) + wquantile(ytr - logv(tr, k), w, .5)        # each guess gets the best single correction for age
        sl = np.polyfit(tr.k_subs, ytr, 1, w=np.sqrt(w))
        guess["followers_only"] = np.polyval(sl, te.k_subs)
        guess["model"] = P[:, 1]
        cid, new = te.cid.to_numpy(), te.new_creator.to_numpy()
        err = pd.DataFrame({k: per_creator(np.abs(y - g), cid) for k, g in guess.items()})
        rng, isnew = np.random.default_rng(0), per_creator(new, cid).astype(bool)
        draws = rng.integers(0, len(err), (2000, len(err)))
        E = err.to_numpy()
        out["error"] = {}
        print(f"\n===== today {today}: {len(tr):,} training posts, tested on {len(te):,} later posts by {te.cid.nunique():,} creators")
        for j, k in enumerate(err):
            gain = 1 - E[draws, err.columns.get_loc("model")].mean(1) / E[draws, j].mean(1)
            out["error"][k] = {"log10": round(E[:, j].mean(), 4), "times": round(10 ** E[:, j].mean(), 2), "new_creators_log10": round(E[isnew, j].mean(), 4),
                               "model_better_by": [round(x, 3) for x in (1 - E[:, -1].mean() / E[:, j].mean(), *np.percentile(gain, [2.5, 97.5]))],
                               "creators_where_model_closer": round(float((E[:, -1] < E[:, j]).mean()), 3)}
            print(f"  {k:16s}", {a: ([float(x) for x in b] if isinstance(b, list) else float(b)) for a, b in out["error"][k].items()})
        inside = (y >= P[:, 0]) & (y <= P[:, 2])
        cov = lambda m: round(float(per_creator(inside[m], cid[m]).mean()), 3)
        g, band, hist = model.group(te), price(te.subs.to_numpy()), te.n_hist.to_numpy()
        out["range"] = {"inside_80": cov(np.ones(len(te), bool)), "below": round(float(per_creator(y < P[:, 0], cid).mean()), 3), "above": round(float(per_creator(y > P[:, 2], cid).mean()), 3),
                        "steady_middling_jumpy": [cov(g == k) for k in range(3)], "by_price": {int(b): cov(band == b) for b in np.unique(band)},
                        "history_under_100_posts": cov(hist < 100), "history_100_plus": cov(hist >= 100), "new_creators": cov(new),
                        "width_times": [round(float(np.median(10 ** (P[:, 2] - P[:, 0])[g == k])), 1) for k in range(3)],
                        "without_widening": round(float(per_creator((y >= model.raw(te)[:, 0]) & (y <= model.raw(te)[:, 2]), cid).mean()), 3)}
        print("  80% range:", out["range"])
        # picks
        one = te.drop_duplicates("cid").set_index("cid").copy()
        for c in cols:
            if c.startswith("t_"):
                one[c] = False
        one[["k_topic_share", "k_topic_n", "r_topic_diff"]] = np.nan
        one["model"] = 10 ** model.predict(one)[:, 1]
        for k in ("followers_only", "recent_average", "usual", "autumn_usual"):
            one[k] = 10 ** pd.Series(guess[k], index=cid).groupby(level=0).first()
        gy = te.groupby("cid").y
        one["hindsight"], one["real_mean"], one["later"] = gy.median(), gy.mean(), gy.size()
        c = one[one.later >= 3]
        topics = {k[2:]: te.groupby("cid")[k].mean().reindex(c.index) >= .2 for k in cols if k.startswith("t_")}
        pools = [("topic: " + k, np.flatnonzero(m)) for k, m in topics.items() if m.sum() >= 15]
        pools += [("random", np.sort(rng.choice(len(c), 60, replace=False))) for _ in range(200)]
        res = pd.DataFrame([r for rs in pool.imap(_pool, [(n, i, c, z) for z in ("steps", "smooth") for n, i in pools], chunksize=8) for r in rs])
    res["run"] = np.repeat(np.arange(2 * len(pools)), 7)
    out["picks"] = {}
    for kind, sel in (("random shortlists of 60", (res.pool == "random") & (res.prices == "steps")), ("topic shortlists", (res.pool != "random") & (res.prices == "steps")),
                      ("random shortlists, smooth prices", (res.pool == "random") & (res.prices == "smooth"))):
        a = res[sel].pivot(index="run", columns="plan", values="typical")
        m = res[sel].pivot(index="run", columns="plan", values="average")
        out["picks"][kind] = {k: {"views_vs_most_followed": round(float((a[k] / a.most_followed).median()), 2), "same_counting_averages": round(float((m[k] / m.most_followed).median()), 2),
                                  "beats_most_followed": round(float((a[k] > a.most_followed).mean()), 3), "model_beats_it": round(float((a.model > a[k]).mean()), 3),
                                  "model_gain_over_it": round(float((a.model / a[k]).median() - 1), 3),
                                  "share_of_best_possible": round(float((a[k] / a.hindsight).median()), 3)} for k in a}
        print(f"  PICKS, {kind} ({int(sel.sum() / 7)}):")
        for k, v in out["picks"][kind].items():
            print(f"    {k:15s}", v)
    print("  plan size", res[res.plan == "model"][["creators", "posts", "spent"]].median().to_dict(), "most-followed", res[res.plan == "most_followed"][["creators", "posts", "spent"]].median().to_dict())
    if len(sys.argv) > 3:
        json.dump(out, open(sys.argv[3], "w"), indent=2)
        joblib.dump(model, os.path.join(work, f"model_{today}.joblib"))
        one.assign(low=10 ** model.predict(one)[:, 0], high=10 ** model.predict(one)[:, 2]).to_parquet(os.path.join(work, f"creators_{today}.parquet"))


if __name__ == "__main__":
    main()
