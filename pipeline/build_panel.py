"""One tidy table of posts and one of weekly channel totals, for every Indian
channel that is not a company, label, news desk or non-profit.

No other filter is applied here on purpose. Whether a creator qualifies is
decided later, separately for each planning date, from past data only.
Channel names and titles are dropped; topic flags are kept.

Usage: python3 pipeline/build_panel.py <youniverse_dir> <work_dir>
"""
import glob
import multiprocessing as mp
import os
import sys

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from count_creators import COMPANY_CATEGORIES, COMPANY_NAMES, NOT_CREATORS, TOPICS
from find_indian import SCRIPT

EPOCH = np.datetime64("1970-01-01")


def days(col):
    return pd.to_datetime(col.to_pandas().str[:10], errors="coerce").values.astype("datetime64[D]").astype("float64")


def read_groups(args):
    path, groups = args
    t = pq.ParquetFile(path).read_row_groups(groups)
    low = pc.utf8_trim_whitespace(pc.utf8_lower(pc.fill_null(t["title"].combine_chunks(), "")))
    d = pd.DataFrame({"channel": t["channel_id"].to_pandas(), "category": t["categories"].to_pandas(), "day": days(t["upload_date"]),
                      "seen": days(t["crawl_date"]), "views": t["view_count"].to_pandas().astype("float64"),
                      "minutes": t["duration"].to_pandas().astype("float64") / 60,
                      "title_id": pd.util.hash_array(low.to_numpy(zero_copy_only=False)),
                      "script": pc.match_substring_regex(low, SCRIPT).to_numpy(zero_copy_only=False)})
    for k, rx in TOPICS.items():
        d[k] = pc.match_substring_regex(low, rx).to_numpy(zero_copy_only=False)
    return d.dropna(subset=["day", "seen", "views"])


def read_weekly(args):
    path, keep = args
    t = pq.read_table(path)
    t = t.filter(pc.is_in(t["channel"], value_set=pa.array(keep))).to_pandas()
    t["day"] = pd.to_datetime(t.datetime).values.astype("datetime64[D]").astype("float64")
    for k in ("views", "subs", "videos"):
        t[k] = pd.to_numeric(t[k], errors="coerce")
    return t.drop(columns="datetime")


def main():
    src, work = sys.argv[1:3]
    path = os.path.join(work, "indian_videos.parquet")
    n = pq.ParquetFile(path).metadata.num_row_groups
    with mp.Pool(8) as pool:
        v = pd.concat(pool.imap_unordered(read_groups, [(path, list(range(i, min(n, i + 12)))) for i in range(0, n, 12)]), ignore_index=True)
        v = v.drop_duplicates(["channel", "title_id", "day", "minutes"])
        ch = pd.read_parquet(os.path.join(work, "indian_channels.parquet"))
        ch = ch[ch.indian].set_index("channel")
        main_cat = v.groupby(["channel", "category"]).size().rename("n").reset_index().sort_values("n").groupby("channel").category.last()
        name_hit = ch.name_cc.fillna("").str.lower().str.contains(COMPANY_NAMES, regex=True)
        size = v.groupby("channel").size()
        ok = ch.index[~name_hit & ~main_cat.reindex(ch.index).isin(COMPANY_CATEGORIES + NOT_CREATORS) & (size.reindex(ch.index) >= 40)]
        v = v[v.channel.isin(ok)]
        w = pd.concat(pool.imap_unordered(read_weekly, [(f, ok.tolist()) for f in glob.glob(os.path.join(src, "_raw_df_timeseries", "*.parquet"))]))
    v["category"] = v.channel.map(main_cat)
    ids = {k: i for i, k in enumerate(sorted(ok))}
    pd.DataFrame({"channel": sorted(ok)}).to_parquet(os.path.join(work, "panel_ids.parquet"))
    for d in (v, w):
        d["cid"] = d.pop("channel").map(ids).astype("int32")
    v = v.sort_values(["cid", "day"], ignore_index=True)
    v["repeat"] = v.duplicated(["cid", "title_id"])
    w = w.dropna(subset=["views", "subs"]).drop_duplicates(["cid", "day"]).sort_values(["cid", "day"], ignore_index=True)
    v.drop(columns="title_id").to_parquet(os.path.join(work, "panel_posts.parquet"))
    w.to_parquet(os.path.join(work, "panel_weekly.parquet"))
    print(f"{len(ok):,} channels, {len(v):,} posts, {len(w):,} weekly readings for {w.cid.nunique():,} channels")


if __name__ == "__main__":
    main()
