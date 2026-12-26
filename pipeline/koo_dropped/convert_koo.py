"""Turn the Koo .json.gz files into compact Parquet, dropping names and handles.

Privacy: user and post IDs are replaced by the first 8 bytes of a keyed BLAKE2
hash. The key is random, made once, and kept in data/work/ (never committed), so
the published outputs cannot be matched back to accounts. Handles are not kept.

Usage: python3 pipeline/convert_koo.py posts|likes <in.json.gz> <out.parquet> <key_file>
Prints row counts and how many records could not be read.
"""
import gzip
import hashlib
import multiprocessing as mp
import os
import sys
import threading
import time

import numpy as np
import orjson
import pyarrow as pa
import pyarrow.parquet as pq

BLOCK = 24 * 1024 * 1024
IN_FLIGHT = 8  # blocks held in memory at once; Pool.imap alone would read the whole file ahead
SEP = b'}, {"id": "'
KEY = b""


def init(key):
    global KEY
    KEY = key


def h(s):
    if not s:
        return 0  # missing in the source; 0 means unknown and is counted, not guessed
    return int.from_bytes(hashlib.blake2b(s.encode(), digest_size=8, key=KEY).digest(), "little")


def parse(args):
    """args = (kind, bytes holding whole records separated by ', ')"""
    kind, raw = args
    try:
        rows, bad = orjson.loads(b"[" + raw + b"]"), 0
    except orjson.JSONDecodeError:
        rows, bad = [], 0
        for piece in raw.replace(SEP, b'}\n{"id": "').split(b"\n"):
            try:
                rows.append(orjson.loads(piece.rstrip(b", ")))
            except orjson.JSONDecodeError:
                bad += 1
    memo = {}

    def hm(s):
        v = memo.get(s)
        if v is None:
            v = memo[s] = h(s)
        return v

    ts = np.array([r["createdAt"] or 0 for r in rows], dtype=np.int64)
    cols = {
        "post": np.array([hm(r["id"]) for r in rows], dtype=np.uint64),
        "creator": np.array([hm(r["creatorId"]) for r in rows], dtype=np.uint64),
        "ts": ts,
    }
    if kind == "likes":
        cols["liker"] = np.array([hm(r["liker_id"]) for r in rows], dtype=np.uint64)
    else:
        cols["text"] = pa.array([r["title"] or "" for r in rows], pa.string())
    return pa.table(cols), bad


def blocks(path, kind):
    """Yield byte blocks cut on record boundaries."""
    with gzip.open(path, "rb") as f:
        carry = f.read(1)
        assert carry == b"[", "expected a JSON array"
        carry = b""
        while chunk := f.read(BLOCK):
            buf = carry + chunk
            cut = buf.rfind(SEP)
            if cut < 0:
                carry = buf
                continue
            yield kind, buf[:cut + 1]
            carry = buf[cut + 3:]
        yield kind, carry.rstrip().removesuffix(b"]")


def main():
    kind, src, dst, key_file = sys.argv[1:5]
    if not os.path.exists(key_file):
        with open(key_file, "wb") as f:
            f.write(os.urandom(32))
    key = open(key_file, "rb").read()
    t0, rows, bad, writer = time.time(), 0, 0, None
    missing = {"post": 0, "creator": 0, "ts": 0, **({"liker": 0} if kind == "likes" else {})}
    gate = threading.Semaphore(IN_FLIGHT)

    def gated():
        for block in blocks(src, kind):
            gate.acquire()
            yield block

    with mp.Pool(4, init, (key,)) as pool:
        for table, b in pool.imap(parse, gated()):
            gate.release()
            if writer is None:
                writer = pq.ParquetWriter(dst + ".tmp", table.schema, compression="zstd")
            writer.write_table(table)
            rows += table.num_rows
            for c in missing:
                missing[c] += int((table[c].to_numpy() == 0).sum())
            bad += b
    writer.close()
    print(f"{kind}: missing IDs {missing}")
    os.replace(dst + ".tmp", dst)
    print(f"{kind}: {rows:,} rows, {bad:,} unreadable, {time.time() - t0:.0f}s, "
          f"{os.path.getsize(dst) / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
