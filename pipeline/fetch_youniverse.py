"""Fetch the parts of YouNiverse we need, plus the daily view counts.

Sources (both CC BY 4.0):
  YouNiverse, Ribeiro & West, ICWSM 2021, https://zenodo.org/records/4650046
    read from the Parquet mirror https://huggingface.co/datasets/matcav/youniverse
    We use the "_raw_" files: the version before the English-only filter.
  YouTube Videos With View Count Time Series, https://zenodo.org/records/14602718

The raw video files are 24.8 GB, mostly descriptions. Parquet keeps columns
apart, so we request only the columns listed below. Each piece is saved on its
own; re-running skips finished pieces.

Usage: python3 pipeline/fetch_youniverse.py <output_dir> [max_video_pieces]
"""
import concurrent.futures as cf
import hashlib
import io
import json
import os
import sys
import threading
import time

import pyarrow as pa
import pyarrow.parquet as pq
import requests

REPO = "matcav/youniverse"
WANT = {
    "_raw_yt_metadata": ["categories", "channel_id", "crawl_date", "dislike_count", "duration",
                         "like_count", "title", "upload_date", "view_count"],
    "_raw_df_timeseries": ["channel", "datetime", "views", "subs", "videos"],
    "_raw_df_channels": None,
}
DAILY = "https://zenodo.org/api/records/14602718"
WORKERS = 8
local = threading.local()
stats = {"bytes": 0}
lock = threading.Lock()


def session():
    if not hasattr(local, "s"):
        local.s = requests.Session()
    return local.s


class RemoteFile(io.RawIOBase):
    """Just enough of a file for pyarrow, backed by HTTP range requests."""

    def __init__(self, url, size):
        self.url, self.size, self.pos = url, size, 0
        self.tail_start = max(0, size - 65536)
        self.tail = self._get(self.tail_start, size - 1)

    def _get(self, a, b):
        for attempt in range(7):
            try:
                r = session().get(self.url, headers={"Range": f"bytes={a}-{b}"}, timeout=60)
                if r.status_code == 206 and len(r.content) == b - a + 1:
                    with lock:
                        stats["bytes"] += len(r.content)
                    return r.content
                why = f"HTTP {r.status_code}, {len(r.content)} bytes"
            except requests.RequestException as e:
                why = type(e).__name__
            time.sleep(min(60, 3 * 2 ** attempt))
        raise RuntimeError(f"range {a}-{b} failed: {why}")

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off + (0, self.pos, self.size)[whence]
        return self.pos

    def read(self, n=-1):
        n = self.size - self.pos if n is None or n < 0 else min(n, self.size - self.pos)
        if n <= 0:
            return b""
        a = self.pos
        self.pos += n
        if a >= self.tail_start:
            return self.tail[a - self.tail_start:a - self.tail_start + n]
        return self._get(a, a + n - 1)


def piece(job):
    name, size, cols, out = job
    if os.path.exists(out):
        return pq.ParquetFile(out).metadata.num_rows
    url = f"https://huggingface.co/datasets/{REPO}/resolve/main/{name}"
    f = pq.ParquetFile(pa.PythonFile(RemoteFile(url, size), mode="r"), pre_buffer=True)
    t = f.read(columns=cols, use_threads=False)
    assert t.num_rows == f.metadata.num_rows
    pq.write_table(t, out + ".tmp", compression="zstd")
    os.replace(out + ".tmp", out)
    return t.num_rows


def daily_views(out_dir):
    f = next(x for x in requests.get(DAILY, timeout=60).json()["files"] if x["key"] == "videos_labeled.csv")
    path = os.path.join(out_dir, "daily_views.csv")
    if not os.path.exists(path):
        r = requests.get(f"{DAILY}/files/{f['key']}/content", timeout=300)
        assert "md5:" + hashlib.md5(r.content).hexdigest() == f["checksum"], "checksum mismatch"
        open(path, "wb").write(r.content)
    print(f"daily views: {f['size'] / 1e6:.0f} MB, checksum OK", flush=True)


def main():
    out_dir = sys.argv[1]
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else None
    tree = requests.get(f"https://huggingface.co/api/datasets/{REPO}?blobs=true", timeout=60).json()
    jobs = []
    for folder, cols in WANT.items():
        files = sorted((x["rfilename"], x["size"]) for x in tree["siblings"]
                       if x["rfilename"].startswith(folder + "/") and x["rfilename"].endswith(".parquet"))
        if folder == "_raw_yt_metadata" and limit:
            files = files[:: len(files) // limit][:limit]
        elif limit:
            files = files[:1]
        os.makedirs(os.path.join(out_dir, folder), exist_ok=True)
        jobs += [(n, s, cols, os.path.join(out_dir, n)) for n, s in files]
    daily_views(out_dir)
    t0, rows, done = time.time(), {}, 0
    with cf.ThreadPoolExecutor(WORKERS) as pool:
        futures = {pool.submit(piece, j): j for j in jobs}
        for fut in cf.as_completed(futures):
            name = futures[fut][0]
            rows[name] = fut.result()
            done += 1
            if done % 25 == 0 or done == len(jobs):
                mb, sec = stats["bytes"] / 1e6, time.time() - t0
                print(f"{done}/{len(jobs)} pieces, {mb:.0f} MB, {mb / sec:.1f} MB/s, "
                      f"about {(len(jobs) - done) * sec / done / 60:.0f} min left", flush=True)
    totals = {}
    for name, n in rows.items():
        totals[name.split("/")[0]] = totals.get(name.split("/")[0], 0) + n
    json.dump({"revision": tree["sha"], "columns": WANT, "rows": totals, "pieces": len(jobs)},
              open(os.path.join(out_dir, "manifest.json"), "w"), indent=2)
    print("ALL FETCHED", totals, flush=True)


if __name__ == "__main__":
    main()
