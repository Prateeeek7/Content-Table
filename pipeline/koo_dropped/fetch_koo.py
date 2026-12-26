"""Fetch one language of the Koo Dataset without downloading the full 27 GB.

Source: Mekacher, Falkenberg, Baronchelli, "The Koo Dataset", CC BY 4.0
        https://zenodo.org/records/13382873

The dataset ships as large zip files. Zenodo supports range requests, so this
script reads each zip's index, downloads only the members it needs, and stores
each one as a normal .gz file. Every file is checked: zip members against the
CRC-32 and size in the zip index, plain files against Zenodo's MD5.

Usage: python3 -I pipeline/fetch_koo.py <output_dir> [language ...]
Standard library only. Safe to re-run: finished chunks are not fetched again.
"""
import concurrent.futures as cf
import hashlib
import json
import os
import struct
import subprocess
import sys
import time
import zlib

RECORD = "https://zenodo.org/api/records/13382873"
CHUNK = 32 * 1024 * 1024
WORKERS = 6
GZIP_HEADER = b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03"


def curl(url, start=None, end=None, timeout=300):
    cmd = ["curl", "-sS", "-f", "-L", "-m", str(timeout)]
    if start is not None:
        cmd += ["-r", f"{start}-{end}"]
    return subprocess.run(cmd + [url], capture_output=True)


def get_range(url, start, end):
    want = end - start + 1
    for attempt in range(8):
        r = curl(url, start, end)
        if r.returncode == 0 and len(r.stdout) == want:
            return r.stdout
        time.sleep(min(60, 4 * 2 ** attempt))
    raise RuntimeError(f"range {start}-{end} failed: {r.stderr.decode()[:200]}")


def zip_index(url, size):
    """Return {name: (method, crc, compressed, uncompressed, offset)}, with zip64."""
    tail = get_range(url, size - 70000, size - 1)
    i = tail.rfind(b"PK\x05\x06")
    cd_size, cd_off = struct.unpack("<II", tail[i + 12:i + 20])
    j = tail.rfind(b"PK\x06\x06")
    if j >= 0 and 0xFFFFFFFF in (cd_size, cd_off):
        cd_size, cd_off = struct.unpack("<QQ", tail[j + 40:j + 56])
    cd = get_range(url, cd_off, cd_off + cd_size - 1)
    out, p = {}, 0
    while cd[p:p + 4] == b"PK\x01\x02":
        method = struct.unpack("<H", cd[p + 10:p + 12])[0]
        crc, csize, usize = struct.unpack("<III", cd[p + 16:p + 28])
        nlen, elen, clen = struct.unpack("<HHH", cd[p + 28:p + 34])
        off = struct.unpack("<I", cd[p + 42:p + 46])[0]
        name = cd[p + 46:p + 46 + nlen].decode()
        extra, q = cd[p + 46 + nlen:p + 46 + nlen + elen], 0
        while q + 4 <= len(extra):
            tag, ln = struct.unpack("<HH", extra[q:q + 4])
            if tag == 1:
                vals = list(struct.unpack(f"<{ln // 8}Q", extra[q + 4:q + 4 + ln // 8 * 8]))
                if usize == 0xFFFFFFFF:
                    usize = vals.pop(0)
                if csize == 0xFFFFFFFF:
                    csize = vals.pop(0)
                if off == 0xFFFFFFFF:
                    off = vals.pop(0)
            q += 4 + ln
        out[name] = (method, crc, csize, usize, off)
        p += 46 + nlen + elen + clen
    return out


def download(url, src_off, length, path, head=b"", tail=b""):
    """Download [src_off, src_off+length) into path, resumably."""
    part, state = path + ".part", path + ".chunks"
    done = set(map(int, open(state).read().split())) if os.path.exists(state) and os.path.exists(part) else set()
    n = (length + CHUNK - 1) // CHUNK
    if not os.path.exists(part):
        with open(part, "wb") as f:
            f.write(head)
            f.truncate(len(head) + length + len(tail))
            f.seek(len(head) + length)
            f.write(tail)
    fd = os.open(part, os.O_WRONLY)

    def job(k):
        a = src_off + k * CHUNK
        b = min(src_off + length, a + CHUNK) - 1
        os.pwrite(fd, get_range(url, a, b), len(head) + k * CHUNK)
        return k

    t0, base = time.time(), len(done)
    with cf.ThreadPoolExecutor(WORKERS) as pool, open(state, "a") as log:
        for fut in cf.as_completed([pool.submit(job, k) for k in range(n) if k not in done]):
            k = fut.result()
            done.add(k)
            log.write(f"{k}\n")
            log.flush()
            rate = (len(done) - base) * CHUNK / 1e6 / (time.time() - t0)
            print(f"{os.path.basename(path)} {len(done)}/{n} chunks, {rate:.1f} MB/s", flush=True)
    os.close(fd)
    os.replace(part, path)
    os.remove(state)


def check_gzip(path, crc, usize):
    """Decompress fully and compare with the zip index."""
    d, c, total = zlib.decompressobj(31), 0, 0
    with open(path, "rb") as f:
        while block := f.read(1 << 24):
            out = d.decompress(block)
            c = zlib.crc32(out, c)
            total += len(out)
    return c == crc and total == usize and d.eof


def main():
    out_dir, langs = sys.argv[1], sys.argv[2:] or ["en"]
    os.makedirs(out_dir, exist_ok=True)
    files = {f["key"]: f for f in json.loads(curl(RECORD).stdout)["files"]}
    manifest = {"source": RECORD, "licence": "CC BY 4.0", "files": {}}

    def url(key):
        return f"{RECORD}/files/{key}/content"

    for kind in ("posts", "likes"):
        key = f"koo_{kind}.zip"
        index = zip_index(url(key), files[key]["size"])
        for lang in langs:
            name = next(n for n in index if n.split("/")[-1] == f"{lang}_{kind}.json")
            method, crc, csize, usize, off = index[name]
            assert method == 8, "expected a deflate member"
            path = os.path.join(out_dir, f"{lang}_{kind}.json.gz")
            if not os.path.exists(path):
                h = get_range(url(key), off, off + 29)
                nlen, elen = struct.unpack("<HH", h[26:30])
                download(url(key), off + 30 + nlen + elen, csize, path, GZIP_HEADER,
                         struct.pack("<II", crc, usize & 0xFFFFFFFF))
            manifest["files"][os.path.basename(path)] = {
                "from": f"{key}:{name}", "crc32": f"{crc:08x}", "uncompressed_bytes": usize}
            print("fetched", path, flush=True)

    path = os.path.join(out_dir, "koo_users.json")
    if not os.path.exists(path):
        download(url("koo_users.json"), 0, files["koo_users.json"]["size"], path)
    manifest["files"]["koo_users.json"] = {"checksum": files["koo_users.json"]["checksum"]}
    json.dump(manifest, open(os.path.join(out_dir, "manifest.json"), "w"), indent=2)
    print("ALL FETCHED", flush=True)


def verify(out_dir):
    m = json.load(open(os.path.join(out_dir, "manifest.json")))

    def one(item):
        name, info = item
        path = os.path.join(out_dir, name)
        if "crc32" in info:
            return name, check_gzip(path, int(info["crc32"], 16), info["uncompressed_bytes"])
        h = hashlib.md5()
        with open(path, "rb") as f:
            while block := f.read(1 << 24):
                h.update(block)
        return name, "md5:" + h.hexdigest() == info["checksum"]

    with cf.ThreadPoolExecutor(4) as pool:
        results = dict(pool.map(one, m["files"].items()))
    for name, ok in results.items():
        print("OK " if ok else "BAD", name)
    sys.exit(0 if all(results.values()) else 1)


if __name__ == "__main__":
    if sys.argv[1] == "--verify":
        verify(sys.argv[2])
    else:
        main()
