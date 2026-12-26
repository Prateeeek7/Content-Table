"""What was known on a past date?

View counts were recorded once, in autumn 2019. To plan "as of" an earlier
date we need the views a post had by then. For every channel we learn how its
views build up with age, as a mix of four shapes (a burst in the first days,
a month-long tail, a half-year tail, and steady evergreen views). The mix is
fitted so that the posts together explain the channel's real weekly gains.

That curve is then bent to the channel's real history: see Timeline.
"""
import multiprocessing as mp
import os
import sys

import numpy as np
import pandas as pd

LAG = 7            # weekly readings can blend in a reading a few days later
FIT_WEEKS = 78
SHAPES = [lambda a: 1 - np.exp(-(a + .5) / 3), lambda a: 1 - np.exp(-a / 30), lambda a: 1 - np.exp(-a / 150), lambda a: a / 365]
PRIOR = np.array([.45, .2, .2, .15])


def day(s):
    return float(np.datetime64(s, "D").astype(int))


def shapes(age):
    a = np.maximum(age, 0)
    return np.stack([f(a) * (age >= 0) for f in SHAPES])


def fit_mix(d, seen, final, wd, wv, cut):
    """Mix of shapes for one channel, from weekly gains up to `cut`."""
    from scipy.optimize import nnls
    m = (wd <= cut) & (wd >= cut - 7 * FIT_WEEKS)
    wd, wv = wd[m], wv[m]
    keep = d <= cut
    d, seen, final = d[keep], seen[keep], final[keep]
    if len(wd) < 12 or len(d) < 10:
        return PRIOR
    gain = np.diff(wv)
    ok = (gain > 0) & (np.diff(wd) <= 8)
    if ok.sum() < 10:
        return PRIOR
    B = shapes(wd[:, None] - d[None, :])                      # shape x reading x post
    dB = np.diff(B, axis=1)[:, ok]
    end = shapes(seen - d)
    g = gain[ok]
    w = 1 / np.maximum(g, np.median(g) * .3)                  # relative error, so big weeks do not dominate
    mix = PRIOR
    for _ in range(4):
        X = (dB * (final / np.maximum(mix @ end, 1e-6))).sum(axis=2).T
        r = 3.0
        beta, _res = nnls(np.vstack([X * w[:, None], r * np.eye(4)]), np.concatenate([g * w, r * PRIOR]))
        if beta.sum() <= 0:
            return PRIOR
        mix = beta / beta.sum()
    return mix


class Timeline:
    """Spreads each post's autumn views over the weeks in which they arrived.

    A post earns views in proportion to its age curve times how busy the whole
    channel was that week. "Busy" is solved so that all posts together match
    the channel's real gain in every week, before and after the planning date.
    Later weeks are used only to remove the views that came later.
    """

    def __init__(self, mix, d, seen, final, wd, wv, rounds=6):
        self.d, self.final = d, final
        start = np.arange(d.min() - 7, wd[0], 28.0) if len(wd) and d.min() - 7 < wd[0] else np.empty(0)
        grid = np.arange(wd[0], wd[-1] + 1, 7.0) if len(wd) else np.empty(0)
        tail = [max(seen.max(), (wd[-1] if len(wd) else d.max()) + 1) + 1]
        e = self.edges = np.concatenate([start, grid, tail])
        share = mix[:, None, None] * shapes(np.minimum(e[:, None], seen[None]) - d[None])
        dB = np.maximum(np.diff(share.sum(axis=0), axis=0), 0)
        busy = np.ones(len(e) - 1)
        if len(grid) > 8:
            lo, hi = len(start), len(start) + len(grid) - 1
            gain = np.maximum(np.diff(np.interp(grid, wd, wv)), 0)
            for _ in range(rounds):
                E = dB * busy[:, None]
                got = (E / np.maximum(E.sum(axis=0), 1e-9) * final).sum(axis=1)[lo:hi]
                r = pd.Series(np.where(got > 0, gain / np.maximum(got, 1), 1.0)).rolling(3, center=True, min_periods=1).median().to_numpy()
                busy[lo:hi] = np.clip(busy[lo:hi] * np.clip(r, .5, 2), .05, 20)
                busy[:lo], busy[hi:] = np.median(busy[lo:lo + 8]), np.median(busy[hi - 4:hi])
        E = dB * busy[:, None]
        self.busy, self.raw = busy, np.vstack([np.zeros(len(d)), np.cumsum(E, axis=0)])
        self.cum = np.vstack([np.zeros(len(d)), np.cumsum(E / np.maximum(E.sum(axis=0), 1e-9) * final, axis=0)])

    def busy_now(self, t, weeks=8):
        i = np.searchsorted(self.edges, t, side="right") - 1
        return float(np.median(self.busy[max(0, i - weeks):max(i, 1)]))

    def exposure(self, t):
        """How much age-and-busyness each post has had by day t."""
        return self._at(self.raw, t)

    def views(self, t):
        """Views of every post on day t (one day, or one day per post)."""
        return self._at(self.cum, t)

    def _at(self, table, t):
        t = np.broadcast_to(np.asarray(t, float), self.d.shape)
        i = np.clip(np.searchsorted(self.edges, t, side="right") - 1, 0, len(self.edges) - 2)
        f = np.clip((t - self.edges[i]) / (self.edges[i + 1] - self.edges[i]), 0, 1)
        q = np.arange(len(self.d))
        return (table[i, q] * (1 - f) + table[i + 1, q] * f) * (self.d <= t)


def reading(wd, wv, t):
    """Last weekly reading at or before t, or nan if older than 3 weeks."""
    i = np.searchsorted(wd, t, side="right") - 1
    return wv[i] if i >= 0 and t - wd[i] <= 21 else np.nan


def by_channel(work):
    p = pd.read_parquet(os.path.join(work, "panel_posts.parquet"), columns=["cid", "day", "seen", "views"])
    w = pd.read_parquet(os.path.join(work, "panel_weekly.parquet"))
    wk = {c: (g.day.to_numpy(), g.views.to_numpy(), g.subs.to_numpy()) for c, g in w.groupby("cid")}
    return [(c, g.day.to_numpy(), g.seen.to_numpy(), g.views.to_numpy(), *wk.get(c, (np.empty(0),) * 3)) for c, g in p.groupby("cid")]


def _check(a):
    c, d, seen, final, wd, wv, ws, t = a
    k = t - LAG
    if (d <= k).sum() < 40 or len(wd) < 12:
        return None
    line = Timeline(fit_mix(d, seen, final, wd, wv, wd[-1]), d, seen, final, wd, wv)
    out = [c]
    for a0 in (0, k - 28, k - 91):
        true = reading(wd, wv, k) - (reading(wd, wv, a0) if a0 else 0)
        got = line.views(k).sum() - (line.views(a0).sum() if a0 else 0)
        out.append(got / true if true > 0 else np.nan)
    tot = reading(wd, wv, k)
    return out + [(final * (d <= k)).sum() / tot if tot > 0 else np.nan]


if __name__ == "__main__":
    work, t = sys.argv[1], day(sys.argv[2])
    with mp.Pool(8) as pool:
        r = pd.DataFrame([x for x in pool.map(_check, [(*x, t) for x in by_channel(work)], chunksize=20) if x],
                         columns=["cid", "total", "gain28", "gain91", "naive"]).dropna()
    miss = lambda s: f"middle {s.median():.2f}, typical miss x{10 ** np.log10(s[s > 0]).abs().median():.2f}, within 25%: {((s > .8) & (s < 1.25)).mean():.0%}"
    print(len(r), "channels. Rebuilt / real, on the day:")
    for k, n in (("total", "channel total"), ("gain91", "gain in the last 91 days"), ("gain28", "gain in the last 28 days"), ("naive", "channel total if we just used autumn views")):
        print(f"  {n:44s}", miss(r[k]))
