"""Put rebuilt tables into the published row order, so that results come out identical.

make_table.py and trend_words.py write their rows in the order parallel workers and
Python's sets happen to give. The rows are the same every time, but trees trained on
them in another order differ slightly. We noticed after the one-time tests, so the
programs stay as they were and the order is published instead: plain numbers, no names.
reproduce.py applies it.

Usage: python3 pipeline/same_order.py save <work_dir> <order.npz>
"""
import glob
import os
import sys

import numpy as np
import pandas as pd

ORDER = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "results", "order.npz")


def save(work, path):
    out = {}
    for f in sorted(glob.glob(os.path.join(work, "table_*.parquet"))):
        out[os.path.basename(f)[6:-8]] = pd.read_parquet(f, columns=["cid"]).cid.drop_duplicates().to_numpy(np.int32)
    terms = pd.read_parquet(os.path.join(work, "trend_terms.parquet")).term.to_numpy()
    out["terms"] = np.argsort(np.argsort(terms, kind="stable"), kind="stable").astype(np.int32)       # place of each term in the alphabet, no words
    np.savez_compressed(path, **out)
    print({k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, "KB")


def tables(work, dates):
    order = np.load(ORDER)
    for s in dates:
        path = os.path.join(work, f"table_{s}.parquet")
        t, o = pd.read_parquet(path), order[s]
        place = pd.Series(np.arange(len(o)), o).reindex(t.cid).to_numpy()
        assert not np.isnan(place).any() and t.cid.nunique() == len(o), "not the same creators as published"
        t.iloc[np.argsort(place, kind="stable")].reset_index(drop=True).to_parquet(path)


def terms(work):
    path, pairs = os.path.join(work, "trend_terms.parquet"), os.path.join(work, "trend_pairs.npz")
    t, place = pd.read_parquet(path), np.load(ORDER)["terms"]
    assert len(t) == len(place), "not the same topics as published"
    alphabet = np.argsort(t.term.to_numpy(), kind="stable")                    # alphabet place -> row now
    row = alphabet[place]                                                      # published row -> row now
    new = np.empty(len(row), np.int32)
    new[row] = np.arange(len(row))
    t.iloc[row].reset_index(drop=True).to_parquet(path)
    z = np.load(pairs)
    term, post = new[z["term"]], z["post"]
    k = np.lexsort((term, post))
    np.savez(pairs, term=term[k], post=post[k])


if __name__ == "__main__":
    save(*sys.argv[2:4])
