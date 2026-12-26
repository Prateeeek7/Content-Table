"""Find Indian channels in the raw YouNiverse files.

YouNiverse has no country field, so this is an estimate from text. For every
channel we count three kinds of evidence in its video titles and its name:

  script  a writing system used mainly in India (Hindi, Tamil, Telugu, ...)
  strong  words that point to India specifically (Hindi, UPSC, IPL, Diwali, ...)
  other   words or scripts that point to a neighbouring country

Rule, fixed before looking at the results:
  Indian if script >= 20% of titles, or strong >= 15% of titles,
         or the name has a strong word and strong+script >= 5% of titles;
  and other < 10% of titles, and the name has no neighbouring-country word.

Changed after a first hand check of 100 (4 clearly wrong, about 5 unclear):
"goa" (a music genre), "karen", "kare" and "mein" (German) were dropped, and
Bengali script no longer counts, because most of it comes from Bangladesh.
Assamese letters do count. The new rule is judged on a fresh sample.

Usage: python3 pipeline/find_indian.py <youniverse_dir> <work_dir>
Writes <work_dir>/indian_videos.parquet and <work_dir>/indian_channels.parquet
"""
import glob
import multiprocessing as mp
import os
import sys
import time

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

SCRIPT = r"[\x{0900}-\x{097F}\x{0A00}-\x{0A7F}\x{0A80}-\x{0AFF}\x{0B00}-\x{0B7F}\x{0B80}-\x{0BFF}\x{0C00}-\x{0C7F}\x{0C80}-\x{0CFF}\x{0D00}-\x{0D7F}]{2}"
ASSAMESE = r"[\x{09F0}\x{09F1}]"       # letters used in Assamese, not in Bengali
STRONG = (r"\b(india|hindi|hindustani?|bharat|bollywood|tollywood|kollywood|tamil|telugu|kannada|malayalam|marathi|"
          r"gujarati|bhojpuri|haryanvi|rajasthani|punjabi|assamese|odia|desi|upsc|ssc|ias|neet|iit|jee|cbse|ncert|ibps|"
          r"ipl|kohli|dhoni|modi|bjp|diwali|holi|navratri|raksha bandhan|ganesh|krishna|shiva?|bhajan|aarti|"
          r"delhi|mumbai|bangalore|bengaluru|kolkata|chennai|hyderabad|pune|jaipur|lucknow|patna|kerala|punjab|bihar|"
          r"rajasthan|gujarat|jio|flipkart|paytm|aadhaar|aadhar|rupees|lakh|crore|"
          r"kaise|kya|hai|nahi|aur|ke liye|ghar|gana|gaana)\b|₹")
OTHER = (r"\b(pakistan|pakistani|lahore|karachi|islamabad|urdu|imran khan|ptv|geo news|bangla|bangladesh|bangladeshi|dhaka|natok|"
         r"nepal|nepali|kathmandu|sri lanka|sinhala|srilankan?|native american|american indian|indian motorcycle|cherokee|navajo)\b"
         r"|नेपाल|काठमाड|गर्ने|भएको|हुन्छ|छैन|गरेको|(^|[ |!?,])(छ|छन्|यो|भयो)($|[ |!?,।])"  # Nepali, same script as Hindi
         r"|[\x{0600}-\x{06FF}\x{0D80}-\x{0DFF}]{2}")


def match(arr, rx):
    return pc.match_substring_regex(arr, rx).to_numpy(zero_copy_only=False)


def scan(path):
    """Evidence counts per channel in one piece."""
    t = pq.read_table(path, columns=["channel_id", "title"])
    low = pc.utf8_lower(pc.fill_null(t["title"].combine_chunks(), ""))
    s, a, g, o = (match(low, rx) for rx in (SCRIPT, ASSAMESE, STRONG, OTHER))
    s = s | a
    d = pd.DataFrame({"channel": t["channel_id"].to_pandas(), "n": 1, "script": s.astype(int),
                      "strong": (g & ~s).astype(int), "other": o.astype(int)})
    return d.groupby("channel", as_index=False).sum()


def pick(args):
    path, keep = args
    t = pq.read_table(path)
    return t.filter(pc.is_in(t["channel_id"], value_set=pa.array(keep)))


def main():
    src, work = sys.argv[1], sys.argv[2]
    t0 = time.time()
    files = sorted(glob.glob(os.path.join(src, "_raw_yt_metadata", "*.parquet")))
    with mp.Pool(8) as pool:
        c = pd.concat(pool.imap_unordered(scan, files, chunksize=4)).groupby("channel").sum()
        ch = pq.read_table(glob.glob(os.path.join(src, "_raw_df_channels", "*.parquet"))[0]).to_pandas()
        ch = ch.drop_duplicates("channel").set_index("channel")
        name = pa.array(ch.name_cc.fillna("").str.lower())
        ch["name_in"] = match(name, STRONG) | match(name, SCRIPT) | match(name, r"\bindian\b")
        ch["name_out"] = match(name, OTHER)
        c = c.join(ch[["name_cc", "category_cc", "join_date", "subscribers_cc", "name_in", "name_out"]])
        for k in ("name_in", "name_out"):
            c[k] = c[k].eq(True)
        for k in ("script", "strong", "other"):
            c[k] /= c.n
        c["why"] = np.select([c.script >= .20, c.strong >= .15, c.name_in & (c.strong + c.script >= .05)],
                             ["script", "strong words", "name plus some titles"], "")
        c["indian"] = (c.why != "") & (c.other < .10) & ~c.name_out
        c.subscribers_cc = pd.to_numeric(c.subscribers_cc, errors="coerce")
        print(f"scanned {int(c.n.sum()):,} videos, {len(c):,} channels, {time.time() - t0:.0f}s")
        print(f"Indian by the rule: {int(c.indian.sum()):,} channels", c[c.indian].why.value_counts().to_dict())
        print(f"set aside as neighbouring country: {int(((c.why != '') & ~c.indian).sum()):,}")
        keep = c.index[c.indian].tolist()
        out, w = os.path.join(work, "indian_videos.parquet"), None
        for t in pool.imap(pick, [(f, keep) for f in files], chunksize=4):
            if t.num_rows:
                w = w or pq.ParquetWriter(out + ".tmp", t.schema, compression="zstd")
                w.write_table(t.cast(w.schema))
    w.close()
    os.replace(out + ".tmp", out)
    c.reset_index().to_parquet(os.path.join(work, "indian_channels.parquet"))
    print(f"kept {pq.ParquetFile(out).metadata.num_rows:,} videos, {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
