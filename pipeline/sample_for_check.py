"""Draw random channels to judge by hand: is the Indian-channel rule right?

Two samples, fixed seed:
  kept    qualifying creators (is each one really Indian?)
  missed  channels the rule rejected although 3%+ of titles hint at India,
          with 40+ videos (how many real ones do we lose?)

Usage: python3 pipeline/sample_for_check.py <youniverse_dir> <work_dir> <n_kept> <n_missed> [seed]
Titles are printed for judging only. Channel names are never exported to the app.
"""
import glob
import multiprocessing as mp
import os
import sys

import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

SEED = int(sys.argv[5]) if len(sys.argv) > 5 else 7


def titles(args):
    path, ids = args
    t = pq.read_table(path, columns=["channel_id", "title"], filters=[("channel_id", "in", ids)])
    return t.to_pandas()


def show(tag, ids, meta, t):
    for i, k in enumerate(ids, 1):
        x = t[t.channel_id == k].title
        m = meta.loc[k]
        print(f"{tag}{i} [{str(m.name_cc)[:28]}] {m.category_cc} | script {m.script:.2f} strong {m.strong:.2f} other {m.other:.2f} | "
              + " || ".join(str(s)[:48] for s in x.sample(min(4, len(x)), random_state=SEED)))


def main():
    src, work, n_kept, n_missed = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
    meta = pd.read_parquet(os.path.join(work, "indian_channels.parquet")).set_index("channel")
    good = pd.read_parquet(os.path.join(work, "creators.parquet")).channel
    hints = meta[~meta.indian & (meta.n >= 40) & (meta.script + meta.strong >= .03)]
    kept = good.sample(min(n_kept, len(good)), random_state=SEED).tolist()
    missed = hints.sample(min(n_missed, len(hints)), random_state=SEED).index.tolist()
    print(f"{len(good):,} qualifying creators; {len(hints):,} rejected channels with some hint of India")
    a = pq.read_table(os.path.join(work, "indian_videos.parquet"), columns=["channel_id", "title"],
                      filters=[("channel_id", "in", kept)]).to_pandas()
    files = sorted(glob.glob(os.path.join(src, "_raw_yt_metadata", "*.parquet")))
    with mp.Pool(6) as pool:
        b = pd.concat(pool.imap(titles, [(f, missed) for f in files], chunksize=8)) if missed else a
    show("K", kept, meta, a)
    show("M", missed, meta, b)


if __name__ == "__main__":
    main()
