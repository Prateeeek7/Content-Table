"""Trend Scout: which topics will still be growing when the campaign goes live?

A topic is a word or word pair from post titles (see trend_words.py). Its level
is the share of active creators who post about it in a week. Post dates are
visible on the day, so no autumn-2019 numbers are used here.

Go-live   weeks 3 to 6 after the planning day (always a Friday).
Growth    level at go-live against the HIGHER of today's level (last 4 weeks)
          and the topic's own usual (last 26 weeks), so that a chance dip that
          recovers does not count as growth. Measured in doublings (log2).
Training  earlier planning days whose go-live was already over.

Usage:
  python3 pipeline/trend_scout.py practice <work>              rolling 2018 dates
  python3 pipeline/trend_scout.py test <work> <today> [<out>]  one date, details
  python3 pipeline/trend_scout.py rolling <work> <first> <last> [<out>]
"""
import json
import multiprocessing as mp
import os
import sys
from functools import partial

os.environ.setdefault("OMP_NUM_THREADS", "2")
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor

day = lambda s: int(np.datetime64(s, "D").astype(int))
date = lambda d: str(np.datetime64(int(d), "D"))
GO, PICKS, MIN_CHANNELS, SMOOTH = (3, 6), 20, 25, 2.0
FILLER = (.2, .3)                     # words spread evenly over all kinds of channel AND over the year are filler, not topics
STEP, BACK = 2, 65                    # a training day every 2 weeks; 65 weeks of history needed for last year's pattern
ANCHOR = day("2019-03-15")            # week 0 ends here; every planning day is a Friday
LEAP_MONTHS = [day("2015-07-01"), day("2018-05-30")]      # extra month in the Hindu calendar (published years ahead); festivals move by it


class Data:
    def __init__(self, work, until=None):
        """Weekly counts of different channels per topic; week 0 ends on the anchor day."""
        anchor = ANCHOR
        z = np.load(os.path.join(work, "trend_pairs.npz"))
        p = pd.read_parquet(os.path.join(work, "trend_posts.parquet"), columns=["cid", "day"])
        self.terms = pd.read_parquet(os.path.join(work, "trend_terms.parquet")).term.to_numpy()
        self.anchor, n = anchor, len(self.terms)
        w = np.floor_divide(p.day.to_numpy() - anchor + 6, 7)
        if until is not None:         # used by the no-future test: later posts are really gone
            keep = w <= until
            m = keep[z["post"]]
            z = {"post": (np.cumsum(keep) - 1)[z["post"][m]], "term": z["term"][m]}
            p, w = p[keep], w[keep]
        self.lo, self.hi = int(w.min()), int(w.max())
        self.post, self.term, wk, cid = z["post"], z["term"], w[z["post"]], p.cid.to_numpy()[z["post"]]
        self.post_week = w
        key = np.unique(self.term.astype(np.int64) << 34 | (wk - self.lo).astype(np.int64) << 20 | cid)
        self.t, self.w, self.c = (key >> 34).astype(np.int32), (key >> 20 & 0x3FFF).astype(np.int32) + self.lo, (key & 0xFFFFF).astype(np.int32)
        C = np.zeros((n, self.hi - self.lo + 1), np.float32)
        np.add.at(C, (self.t, self.w - self.lo), 1)
        self.cum = np.c_[np.zeros(n, np.float32), np.cumsum(C, 1, dtype=np.float64)]
        a = np.unique((w - self.lo).astype(np.int64) << 20 | p.cid.to_numpy()) >> 20
        self.acum = np.r_[0, np.cumsum(np.bincount(a, minlength=C.shape[1]))].astype(float)
        self.order = np.argsort(self.w, kind="stable")
        self.sorted_w = self.w[self.order]

        cat = pd.read_parquet(os.path.join(work, "panel_posts.parquet"), columns=["cid", "category"]).drop_duplicates("cid").set_index("cid").category
        self.kind = pd.Series(pd.factorize(cat)[0], cat.index).reindex(range(1 << 13), fill_value=-1).to_numpy()

    def count(self, a, b):
        """Channel-weeks per topic in weeks a..b, and the total of active channel-weeks."""
        a, b = max(a, self.lo) - self.lo, min(b, self.hi) - self.lo + 1
        return (self.cum[:, b] - self.cum[:, a], self.acum[b] - self.acum[a]) if b > a else (None, 0)

    def level(self, a, b, i, scale):
        """log2 share of active channels, smoothed by a little of the topic's usual size."""
        c, n = self.count(a, b)
        return np.full(len(i), np.nan) if c is None or n < 500 else np.log2((c[i] + SMOOTH * (b - a + 1) / 4) / n * scale)

    def channels(self, o, weeks):
        """Different channels per topic in the last weeks."""
        r = self.order[np.searchsorted(self.sorted_w, o - weeks + 1):np.searchsorted(self.sorted_w, o, side="right")]
        k = np.unique(self.t[r].astype(np.int64) << 20 | self.c[r])
        return np.bincount(k >> 20, minlength=len(self.terms))

    def character(self, o):
        """Special: how unevenly a word is spread over kinds of channel. Bursts: how unevenly over the year."""
        r = self.order[np.searchsorted(self.sorted_w, o - 25):np.searchsorted(self.sorted_w, o, side="right")]
        r = r[self.kind[self.c[r]] >= 0]
        k = np.unique(self.t[r].astype(np.int64) << 20 | self.c[r])
        kinds = self.kind.max() + 1
        N = np.zeros((len(self.terms), kinds))
        np.add.at(N, (k >> 20, self.kind[k & 0xFFFFF]), 1)
        n = np.maximum(N.sum(1), 1)
        base = np.bincount(self.kind[np.unique(k & 0xFFFFF)], minlength=kinds)
        P, base = N / n[:, None], np.maximum(base, 1) / base.sum()
        special = (P * np.log2(np.maximum(P, 1e-9) / base)).sum(1) - ((N > 0).sum(1) - 1) / (2 * np.log(2) * n)      # second part: what chance alone gives
        M = np.stack([self.count(o - j - 3, o - j)[0] for j in range(0, 52, 4)], 1)
        m = M.mean(1)
        return special, np.sqrt(np.maximum(M.var(1) - m, 0)) / np.maximum(m, .1)

    def table(self, o, label=True):
        """What was known at the end of week o, for each topic big enough by then."""
        ch = self.channels(o, 8)
        special, bursts = self.character(o)
        i = np.flatnonzero((ch >= MIN_CHANNELS) & (self.count(o - 3, o)[0] >= 15) & ((special >= FILLER[0]) | (bursts >= FILLER[1])))
        L = lambda a, b: self.level(o + a, o + b, i, 1000.0)
        now, usual = L(-3, 0), L(-25, 0)
        f = {"now": now, "usual": usual, "channels": np.log2(ch[i]), "special": special[i], "bursts": bursts[i], "w1": L(0, 0) - now, "w2": L(-1, 0) - L(-3, -2), "month": now - L(-7, -4), "before": L(-7, -4) - L(-11, -8),
             "vs_usual": now - usual, "vs_year": now - L(-51, 0), "usual_vs_year": usual - L(-51, 0)}
        c = np.stack([self.level(o + a, o + a + 3, i, 1000.0) for a in range(-51, -3, 4)], 1)
        f["from_peak"], f["from_low"], f["wobble"] = now - np.nanmax(c, 1), now - np.nanmin(c, 1), np.nanstd(np.diff(c, axis=1), axis=1)
        f["per_channel"] = np.log2(self.count(o - 7, o)[0][i] / ch[i])
        f["words"] = np.array([" " in x for x in self.terms[i]], float)
        t = self.anchor + 7 * (o + 4.5)
        lag = lambda d: 55 if any(d - 385 < x < d for x in LEAP_MONTHS) else 51
        lun = lag(t)
        for name, k in (("sun", 52), ("moon", lun), ("isl", 51), ("sun2", 104), ("moon2", lun + lag(t - 7 * lun))):       # the same season in earlier years
            then, base = L(GO[0] - k, GO[1] - k), np.fmax(L(-3 - k, -k), L(-25 - k, -k))
            f[f"{name}_grew"], f[f"{name}_level"] = then - base, then - np.fmax(now, usual)
            f[f"{name}_like_now"] = L(-3 - k, -k) - now
        q = pd.DataFrame(f).astype("float32")
        q.insert(0, "i", i)
        q["origin"], q["season"] = o, np.sin(2 * np.pi * t / 365.25)
        q["season2"] = np.cos(2 * np.pi * t / 365.25)
        if label:
            go = L(*GO)
            q["y"], q["y_now"] = go - np.fmax(now, usual), go - now
        return q

    def distinct(self, order, o, k):
        """First k topics in this order, skipping one that is mostly the same posts as an earlier pick."""
        if not hasattr(self, "by_term"):
            s = np.argsort(self.term, kind="stable")
            self.by_term = self.post[s], np.searchsorted(self.term[s], np.arange(len(self.terms) + 1))
        posts, cut = self.by_term
        out, sets = [], []
        for i in order:
            p = posts[cut[i]:cut[i + 1]]
            w = self.post_week[p]
            p = set(p[(w > o - 26) & (w <= o)].tolist())
            if all(len(p & s) <= .4 * min(len(p), len(s)) for s in sets):
                out.append(i)
                sets.append(p)
                if len(out) == k:
                    break
        return np.array(out)


SKIP = ("i", "origin", "y", "y_now")


class Scout:
    def fit(self, q, seed=0):
        self.cols = [c for c in q if c not in SKIP]
        kw = dict(learning_rate=.05, max_iter=300, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=20., max_features=.5, early_stopping=False)
        X = q[self.cols]
        self.size = [HistGradientBoostingRegressor(random_state=s, **kw).fit(X, q.y.clip(-4, 4)) for s in range(seed, seed + 2)]
        self.chance = [HistGradientBoostingClassifier(random_state=s, **kw).fit(X, q.y > 0) for s in range(seed, seed + 2)]
        return self

    def predict(self, q):
        X = q[self.cols]
        return np.mean([m.predict(X) for m in self.size], 0), np.mean([m.predict_proba(X)[:, 1] for m in self.chance], 0)


def methods(q, rng):
    """Every way of choosing topics; higher is better."""
    return {"trend scout": q.grow.to_numpy(), "last month's fastest growers": q.month.to_numpy(), "same season last year": np.nan_to_num(q.sun_grew.to_numpy(), nan=-9),
            "biggest topics now": q.now.to_numpy(), "any topic": rng.random(len(q))}


def build(work, origins):
    d = Data(work)
    return [d.table(o) for o in origins]


def tables(work, last, parity):
    """One table per training or planning week, built once and shared by all planning days."""
    d = pd.read_parquet(os.path.join(work, "trend_posts.parquet"), columns=["day"]).day.min()
    all_o = [o for o in range(int((d - ANCHOR + 6) // 7) + BACK, last + 1) if (o - parity) % STEP == 0]
    with mp.Pool(4) as pool:
        t = pool.map(partial(build, work), [all_o[k::4] for k in range(4)])
    return pd.concat([x for y in t for x in y], ignore_index=True).sort_values(["origin", "i"], kind="stable", ignore_index=True)


def forecast(today, path):
    """Train on go-lives already over by this planning week, then forecast it."""
    t = pd.read_parquet(path)
    train, q = t[t.origin <= today - GO[1]], t[t.origin == today].reset_index(drop=True)
    q["grow"], q["p"] = Scout().fit(train).predict(q)
    return q, len(train)


def judge(d, q, n, detail=False):
    o = int(q.origin[0])
    today, top = date(ANCHOR + 7 * o), q.y >= q.y.quantile(.9)
    res = {"today": today, "topics": len(q), "training_rows": n, "any_topic_grew": round(float((q.y > 0).mean()), 3), "by": {}}
    at = q.set_index("i")
    for name, s in methods(q, np.random.default_rng(o + 1000)).items():
        pick = at.loc[d.distinct(q.i.to_numpy()[np.argsort(-s, kind="stable")], o, PICKS)]
        res["by"][name] = {"grew": int((pick.y > 0).sum()), "above_today": int((pick.y_now > 0).sum()), "in_top_tenth": int(pick.y.isin(q.y[top]).sum()), "growth": float(pick.y.mean()), "growth_vs_today": float(pick.y_now.mean()), "ids": [int(x) for x in pick.index]}
        if detail:
            res["by"][name]["picks"] = [{"topic": d.terms[i], "expected_times": round(2 ** r.grow, 2), "chance": round(float(r.p), 2), "really_times": round(2 ** r.y, 2), "month_before_times": round(2 ** r.month, 2)} for i, r in pick.iterrows()]
    res["rank_link"] = {"trend scout": float(q.grow.corr(q.y, "spearman")), "last month's growth": float(q.month.corr(q.y, "spearman"))}
    res["chance"] = {"p": q.p.round(4).tolist(), "y": (q.y > 0).astype(int).tolist()}
    return res


def summary(rs):
    out = {"dates": [r["today"] for r in rs], "picks_each": PICKS, "any_topic_grew": round(float(np.mean([r["any_topic_grew"] for r in rs])), 3), "by": {}}
    for m in rs[0]["by"]:
        g = np.array([r["by"][m]["growth"] for r in rs])
        out["by"][m] = {"grew_of_20": round(float(np.mean([r["by"][m]["grew"] for r in rs])), 1), "above_today_of_20": round(float(np.mean([r["by"][m]["above_today"] for r in rs])), 1),
                        "in_top_tenth_of_20": round(float(np.mean([r["by"][m]["in_top_tenth"] for r in rs])), 1), "level_at_golive_times": round(float(2 ** g.mean()), 2),
                        "scout_better_on_dates": int(sum(r["by"]["trend scout"]["growth"] > x for r, x in zip(rs, g)))}
    p, y = np.concatenate([r["chance"]["p"] for r in rs]), np.concatenate([r["chance"]["y"] for r in rs])
    b = np.digitize(p, [.1, .2, .3, .4, .5, .6])
    out["chance_said_vs_happened"] = [[round(float(p[b == k].mean()), 2), round(float(y[b == k].mean()), 2), int((b == k).sum())] for k in np.unique(b)]
    out["rank_link"] = {k: round(float(np.mean([r["rank_link"][k] for r in rs])), 3) for k in rs[0]["rank_link"]}
    return out


def show(s):
    print(f"\n{len(s['dates'])} planning days, {s['dates'][0]} to {s['dates'][-1]}; any topic grew {s['any_topic_grew']:.0%}; link with real growth {s['rank_link']}")
    for m, r in s["by"].items():
        print(f"  {m:30s} grew {r['grew_of_20']:4.1f} of 20 | above today {r['above_today_of_20']:4.1f} | in top tenth {r['in_top_tenth_of_20']:4.1f} | level x{r['level_at_golive_times']:.2f} | scout better on {r['scout_better_on_dates']}")
    print("  chance said, happened, topics:", s["chance_said_vs_happened"])


def roll(work, first, last, step=4, detail=False):
    """Plan on every step-th Friday from first to last, each time knowing only the past."""
    a, b = (day(first) - ANCHOR) // 7, (day(last) - ANCHOR) // 7
    assert day(first) % 7 == ANCHOR % 7 and b + GO[1] <= 19, "planning days are Fridays; August 2019 and later stay sealed"
    path = os.path.join(work, f"trend_table_{os.getpid()}.parquet")
    try:
        tables(work, b, a).to_parquet(path)
        with mp.Pool(4) as pool:
            r = pool.map(partial(forecast, path=path), range(a, b + 1, step), chunksize=1)
    finally:
        if os.path.exists(path):
            os.remove(path)
    d = Data(work)
    pd.concat([q[["origin", "i", "grow", "p", "month", "y"]] for q, _ in r]).to_parquet(os.path.join(work, f"trend_forecast_{first}_{last}.parquet"))
    r = [judge(d, q, n, detail) for q, n in r]
    json.dump({x["today"]: {m: v.pop("ids") for m, v in x["by"].items()} for x in r}, open(os.path.join(work, f"trend_picks_{first}_{last}.json"), "w"))
    return r


if __name__ == "__main__":
    mode, work = sys.argv[1:3]
    if mode == "practice":           # every go-live here is over before 15 March 2019
        s = summary(roll(work, "2018-02-02", "2019-02-01"))
        show(s)
        if len(sys.argv) > 3:
            json.dump(s, open(sys.argv[3], "w"), indent=1)
    elif mode == "rolling":
        s = summary(roll(work, sys.argv[3], sys.argv[4], step=2))
        show(s)
        if len(sys.argv) > 5:
            json.dump(s, open(sys.argv[5], "w"), indent=1)
    else:
        r = roll(work, sys.argv[3], sys.argv[3], detail=True)[0]
        show(summary([r]))
        for m in ("trend scout", "last month's fastest growers"):
            print(f"  {m}: " + ", ".join(f"{x['topic']} (said x{x['expected_times']}, {x['chance']:.0%}; really x{x['really_times']})" for x in r["by"][m]["picks"]))
        r["chance"] = summary([r])["chance_said_vs_happened"]
        if len(sys.argv) > 4:
            json.dump(r, open(sys.argv[4], "w"), indent=1, ensure_ascii=False)
