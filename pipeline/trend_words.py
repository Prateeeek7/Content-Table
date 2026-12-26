"""Turn post titles into countable topics (single words and word pairs).

Nothing is hand-picked: we keep every word or pair used by enough different
channels. Only function words, filler every video uses, numbers and calendar
words (months, weekdays, years) are left out. Whether a topic is big enough on a given planning date
is decided later from earlier posts only.

Weeks end on Fridays, so that 15 March 2019 is the end of a week (week 0).
Usage: python3 pipeline/trend_words.py <work_dir>
"""
import multiprocessing as mp
import os
import re
import sys

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

ZERO = int(np.datetime64("2019-03-15", "D").astype(int))
FIRST = int(np.datetime64("2015-01-01", "D").astype(int))
MIN_CHANNELS = 25
TOKEN = re.compile(r"[a-z]+|[\u0900-\u0d7f]+")
STOP = set("""a an the and or of to in on at by for from with without is are was were be been am do does did done has have had it its this that these those i you he she we they
my your his her our their me him us them what why how when where who which whom if then than so as not no yes can could will would should may might must shall just only also very more
most much many some any all every each other another same such own too now here there up down out off over under again once about into through between before after during while because
video videos new latest full hd official channel subscribe like share comment watch part episode ep vs ft feat by le ke ki ka ko se me mein hai hain ho kya kaise ka aur ya bhi par pe
ne na nahi hi to tha thi the kar kare karne karo kiya wala wale wali ek do teen aap apna apne apni yeh ye woh wo koi kuch sab jo jab tab ab hum tum mera meri mere tera teri tere
best top first last good big old no nd rd th st pm am vol season series live today day days week month year years time hindi english in with and
jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december
monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun
के की का को से में है हैं हो और या भी पर ने ना नहीं ही तो था थी थे कर करें करने करो किया वाला वाले वाली एक दो आप अपना अपने अपनी यह ये वह वो कोई कुछ सब जो जब तब अब हम तुम मेरा मेरी मेरे
क्या कैसे कौन क्यों इस उस इसे लिए साथ बाद तक
जनवरी फरवरी मार्च अप्रैल मई जून जुलाई अगस्त सितंबर सितम्बर अक्टूबर नवंबर नवम्बर दिसंबर दिसम्बर सोमवार मंगलवार बुधवार गुरुवार शुक्रवार शनिवार रविवार""".split())


def words(title):
    t = [w for w in TOKEN.findall(title) if not re.fullmatch(r"[ivx]+", w)]
    keep = [w if w not in STOP and len(w) >= 3 else None for w in t]
    out = {w for w in keep if w}
    out.update(f"{a} {b}" for a, b in zip(keep, keep[1:]) if a and b and a != b)
    return out


def read(a):
    path, groups, ids = a
    t = pq.ParquetFile(path).read_row_groups(groups, columns=["channel_id", "title", "upload_date", "view_count"]).to_pandas()
    t["cid"] = t.channel_id.map(ids)
    t["day"] = pd.to_datetime(t.upload_date.str[:10], errors="coerce").values.astype("datetime64[D]").astype("float64")
    t = t[t.cid.notna() & (t.day > FIRST) & t.title.notna()]
    lists = [words(x) for x in t.title.str.lower()]
    n = np.fromiter(map(len, lists), int, len(lists))
    return pd.DataFrame({"cid": t.cid.to_numpy(np.int32), "day": t.day.to_numpy(np.int32), "views": t.view_count.to_numpy(float), "n": n}), [w for s in lists for w in s]


def main():
    work = sys.argv[1]
    path = os.path.join(work, "indian_videos.parquet")
    ids = {c: i for i, c in enumerate(pd.read_parquet(os.path.join(work, "panel_ids.parquet")).channel)}
    g = pq.ParquetFile(path).metadata.num_row_groups
    code, posts, terms, base = {}, [], [], 0
    with mp.Pool(8) as pool:
        for p, w in pool.imap(read, [(path, list(range(i, min(g, i + 10))), ids) for i in range(0, g, 10)]):
            posts.append(p)
            terms.append(np.fromiter((code.setdefault(x, len(code)) for x in w), np.int32, len(w)))
    p = pd.concat(posts, ignore_index=True)
    term, post = np.concatenate(terms), np.repeat(np.arange(len(p), dtype=np.int32), p.n)
    cid = p.cid.to_numpy()[post]
    big = np.flatnonzero(np.bincount(term, minlength=len(code)) >= MIN_CHANNELS)      # quick cut before counting channels
    keep = np.zeros(len(code), bool)
    keep[big] = True
    m = keep[term]
    term, post, cid = term[m], post[m], cid[m]
    pair = np.unique(term.astype(np.int64) << 20 | cid)
    chans = np.bincount(pair >> 20, minlength=len(code))
    ok = np.flatnonzero(chans >= MIN_CHANNELS)
    new = np.full(len(code), -1, np.int32)
    new[ok] = np.arange(len(ok))
    m = new[term] >= 0
    names = np.array(list(code), object)[ok]
    pd.DataFrame({"term": names, "channels": chans[ok]}).to_parquet(os.path.join(work, "trend_terms.parquet"))
    p[["cid", "day", "views"]].to_parquet(os.path.join(work, "trend_posts.parquet"))
    np.savez(os.path.join(work, "trend_pairs.npz"), term=new[term[m]], post=post[m])
    print(f"{len(p):,} posts since 2015, {len(code):,} different words and pairs, {len(ok):,} used by {MIN_CHANNELS}+ channels, {m.sum():,} uses")


if __name__ == "__main__":
    main()
