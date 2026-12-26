"""Required check: does our model beat a language model guessing from the same facts?

Both sides get the same clues about each creator and make one forecast for the
posts of the next 8 weeks: a middle value and a range meant to hold 80%.
Creators are sent as "Creator A, B, ..." with rounded numbers: no names, no
channel ids, no titles, no later results.

Two rounds:  plain      only the facts (what the brief asks for)
             examples   the same, plus 2 older creators with what really happened

Usage (from the project folder):
  python3 pipeline/groq_key.py                                  store your free Groq key (typed invisibly)
  python3 pipeline/llm_compare.py show <work> <today> [examples]    print one question, send nothing
  python3 pipeline/llm_compare.py ask <work> <today> [examples] [how many creators]
  python3 pipeline/llm_compare.py score <work> <today> [examples] [<out.json>]
Answers are saved as they arrive, so "ask" can stop at a free limit and go on later.
"""
import hashlib
import json
import multiprocessing as mp
import os
import re
import sys
import time

import numpy as np
import pandas as pd
import requests

import train_model as m
from groq_key import Stop, load_key, store_key  # noqa: F401  (store_key is used by the tests)

URL, MODEL, EFFORT = "https://api.groq.com/openai/v1", "openai/gpt-oss-120b", "medium"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAVED = os.path.join(ROOT, "data", "results", "llm")
PER_QUESTION, CREATORS, EXAMPLES, MAX_REPLY = 8, 240, 2, 3500
LONG_WAIT = 300                                              # a longer wait means the daily limit is used up
SCHEMA = {"type": "object", "additionalProperties": False, "required": ["forecasts"], "properties": {"forecasts": {"type": "array", "items": {
    "type": "object", "additionalProperties": False, "required": ["creator", "low", "middle", "high"],
    "properties": {"creator": {"type": "string"}, "low": {"type": "number"}, "middle": {"type": "number"}, "high": {"type": "number"}}}}}}


# ---------- the question ----------
def num(x):
    if x is None or not np.isfinite(x):
        return "not known"
    x = float(f"{x:.3g}")
    return f"{x:,.0f}" if abs(x) >= 10 else f"{x:g}"


def facts(r):
    """Every clue our model gets, in plain units. Clues about a post's own topic are empty for both sides."""
    v = lambda k: num(10 ** r[k])
    grew = lambda k: "not known" if not np.isfinite(r[k]) else f"{100 * (10 ** r[k] - 1):+.1f}%"
    four = lambda k, f=v: ", ".join(f"{f(k + q)} ({n})" for q, n in (("28", "last 4 weeks"), ("91", "13 weeks"), ("182", "26 weeks"), ("364", "52 weeks")))
    three = lambda k: ", ".join(f"{v(k + n)} (last {n})" for n in ("10", "30", "100"))
    return "\n".join([
        f"Channel: {r.category}; first post {num(10 ** r.k_age - 1)} days ago; last post {num(r.k_silent)} days ago; typical length {num(10 ** r.k_minutes - .1)} minutes; {100 * r.k_script:.0f}% of titles in an Indian script; {100 * r.k_repeat:.0f}% repeated titles; {100 * r.k_focus:.0f}% of posts on its main subject",
        f"Followers: {v('k_subs')}; growth {four('k_subgain', grew)}",
        f"Posts published: {four('k_posts', lambda k: num(round(10 ** r[k] - .5)))}",
        f"Views of the whole channel: {v('k_total')} in total; per week {four('k_gain')}",
        f"Channel views divided by posts published: {four('k_perpost')}",
        f"Channel views per week over 6 months: slow week {v('k_floor')}, middle week {v('k_midweek')}, busy week {v('k_peak')}" + (f"; weeks with a new post get {num(10 ** r.k_lift)} times the views of weeks without" if np.isfinite(r.k_lift) else ""),
        f"Typical views of recent posts so far: {three('r_seen')}",
        f"The same posts, estimated for 7 months after posting: {three('r_usual')}; average of the last 10: {v('r_mean10')}; of the last 30, 15% stay below {v('r_low30')} and 15% go above {v('r_high30')}",
        f"The same, if the channel keeps its present pace: {three('r_now')}"])


def question(rows, today, examples=()):
    system = (f"You forecast views of YouTube posts. Today is {pd.Timestamp(today):%-d %B %Y}. You are given facts about Indian creators, all known today. "
              "For each creator, forecast the views that the posts they publish in the next 8 weeks will have about 7 months after posting. "
              "middle: the typical (median) post, as likely to be beaten as missed. low and high: a range that should hold 80% of their posts, with 10% below low and 10% above high. "
              "Use all the facts and your own judgement. Give plain numbers for every creator.")
    text = ""
    if len(examples):
        text = "Earlier creators, described the same way on an earlier day, with the views their next posts really had:\n\n"
        text += "\n\n".join(f"Example {i + 1}\n{facts(r)}\nTheir next posts really got: {', '.join(num(x) for x in y)}" for i, (r, y) in enumerate(examples)) + "\n\nNow forecast these creators:\n\n"
    text += "\n\n".join(f"Creator {chr(65 + i)}\n{facts(r)}" for i, r in enumerate(rows))
    return [{"role": "system", "content": system}, {"role": "user", "content": text}]


def tokens(q):
    """Rough size: a token is up to 3 digits, a punctuation mark, or about 6 letters."""
    return sum(1 if not x.isalpha() else -(-len(x) // 8) for x in re.findall(r"\d{1,3}|[^\W\d_]+|[^\w\s]", q[0]["content"] + q[1]["content"]))


def creators(work, today):
    return pd.read_parquet(os.path.join(work, f"creators_{today}.parquet"))


def sample(c, n=CREATORS):
    return c.sample(min(n, len(c)), random_state=15)


def past_examples(work, today):
    """A few creators our model was trained on, small to large, with results already in by today."""
    t = pd.read_parquet(os.path.join(work, f"table_{today}.parquet"))
    t = t[(t.set == "train") & t.core & ~t.new_creator & (t.y > 0)]
    t = t[t.origin == t.origin.max()]
    t = t[t.groupby("cid").cid.transform("size") >= 8]
    one = t.drop_duplicates("cid").sort_values("subs")
    pick = [one.iloc[int(len(one) * q)] for q in np.arange(.5, EXAMPLES) / EXAMPLES]
    return [(r, t[t.cid == r.cid].y.tolist()) for r in pick]


def read(text, n):
    """Check one reply; returns {position: (low, middle, high)} or raises ValueError."""
    out = {}
    for f in json.loads(text)["forecasts"]:
        k = re.sub(r"(?i)creator|[^A-Z]", "", str(f["creator"]).upper())
        x = [float(f[j]) for j in ("low", "middle", "high")]
        if len(k) != 1 or not 0 <= ord(k) - 65 < n or ord(k) - 65 in out or not all(np.isfinite(x)) or min(x) < 0:
            raise ValueError("a forecast is not usable")
        x = [max(v, 1.0) for v in x]
        out[ord(k) - 65] = [min(x), x[1], max(x)]            # the middle value is never changed; a range that misses it is widened
    if len(out) != n:
        raise ValueError(f"{n - len(out)} creators missing")
    return out


# ---------- asking ----------
def seconds(s):
    """Groq writes waits as 7.66s, 2m59.56s or 120ms."""
    p = re.findall(r"([\d.]+)(ms|h|m|s)", s or "")
    return sum(float(a) * {"ms": .001, "s": 1, "m": 60, "h": 3600}[b] for a, b in p) if p else float(s or 0)


def send(messages, key, url=URL, model=MODEL, sleep=time.sleep):
    """One question. Waits out short limits, stops at the daily one. Returns (reply text, usage, headers)."""
    body = {"model": model, "messages": messages, "temperature": 0, "seed": 0, "reasoning_effort": EFFORT, "include_reasoning": False, "max_completion_tokens": MAX_REPLY,
            "response_format": {"type": "json_schema", "json_schema": {"name": "forecasts", "strict": True, "schema": SCHEMA}}}
    for attempt in range(6):
        try:
            r = requests.post(url + "/chat/completions", json=body, headers={"Authorization": "Bearer " + key}, timeout=120, allow_redirects=False)
        except requests.RequestException as e:
            problem = type(e).__name__                       # not str(e): never risk printing what was sent
        else:
            if r.status_code == 200:
                j = r.json()
                return j["choices"][0]["message"].get("content") or "", j.get("usage", {}), r.headers
            if r.status_code == 429:
                wait = seconds(r.headers.get("retry-after")) or 20
                if wait > LONG_WAIT or r.headers.get("x-ratelimit-remaining-requests") == "0":
                    raise Stop(f"The free daily limit is used up. Answers so far are saved; run the same command again in about {max(1, round(wait / 60))} minutes.")
                sleep(wait + 1)
                continue
            if r.status_code in (401, 403):
                raise Stop("Groq did not accept the key. Store it again: python3 pipeline/groq_key.py")
            if r.status_code == 400 and "json_validate_failed" in r.text:
                return "", {}, r.headers                     # the model broke the format: counts as an unusable reply
            if r.status_code < 500:
                raise Stop(f"Groq refused the question ({r.status_code}): " + r.text[:300].replace(key, "[key]"))
            problem = f"error {r.status_code}"
        sleep(2 ** attempt)
    raise Stop(f"Groq could not be reached ({problem}). Answers so far are saved; run the same command again.")


def file_for(today, arm, model=MODEL):
    return os.path.join(SAVED, f"{model.split('/')[-1]}_{today}_{arm}.jsonl")


def ask(work, today, arm, key, n=CREATORS, url=URL, path=None, sleep=time.sleep):
    path = path or file_for(today, arm)
    c, ex = sample(creators(work, today), n), past_examples(work, today) if arm == "examples" else ()
    done = [json.loads(x) for x in open(path)] if os.path.exists(path) else []
    have = {tuple(d["cid"]): d["mark"] for d in done}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    groups = [c.iloc[i:i + PER_QUESTION] for i in range(0, len(c), PER_QUESTION)]
    for k, g in enumerate(groups):
        ids = tuple(int(x) for x in g.index)
        q = question([r for _, r in g.iterrows()], today, ex)
        mark = hashlib.sha256(json.dumps(q).encode()).hexdigest()[:12]
        if ids in have:
            if have[ids] != mark:
                raise Stop(f"{path} holds answers to a differently worded question. Move that file away first; the two must not be mixed.")
            continue
        used, got, bad = 0, None, []
        for _ in range(3):
            began = time.time()
            text, usage, head = send(q, key, url, sleep=sleep)
            used += usage.get("total_tokens", 0)
            try:
                got = read(text, len(g))
            except (ValueError, KeyError, TypeError) as e:
                bad.append(str(e)[:80])
            left = head.get("x-ratelimit-remaining-tokens")        # stay under tokens a minute and 10 questions a minute
            pause = seconds(head.get("x-ratelimit-reset-tokens")) if left and int(left) < usage.get("prompt_tokens", 0) + MAX_REPLY else 0
            sleep(max(pause, 6.2 - (time.time() - began), 0))
            if got:
                break
        row = {"cid": ids, "mark": mark, "model": MODEL, "effort": EFFORT, "tokens": used, "unusable_replies": bad,
               "guess": [got[i] for i in range(len(g))] if got else None}
        with open(path, "a") as f:
            f.write(json.dumps(row) + "\n")
        print(f"  {k + 1} of {len(groups)}: {'saved' if got else 'no usable reply after 3 tries'}, {used:,} tokens", flush=True)
    return path


# ---------- scoring ----------
def _plan(a):
    value, cost, real = a
    return {k: float((m.best_plan(v, cost) * real).sum()) for k, v in value.items()}


def score(work, today, path, out=None, lists=200):
    rows = [json.loads(x) for x in open(path)]
    asked = sum(len(r["cid"]) for r in rows)
    g = pd.DataFrame([(c, *x) for r in rows if r["guess"] for c, x in zip(r["cid"], r["guess"])], columns=["cid", "llm_low", "llm", "llm_high"]).drop_duplicates("cid", keep="last").set_index("cid")
    c = creators(work, today).join(g, how="inner")
    t = pd.read_parquet(os.path.join(work, f"table_{today}.parquet"), columns=["cid", "set", "core", "y"])
    t = t[(t.set == "test") & t.core & t.y.notna() & t.cid.isin(c.index)]
    q, cid, y = c.reindex(t.cid), t.cid.to_numpy(), np.log10(t.y.clip(lower=1).to_numpy())
    L = {k: np.log10(q[k].clip(lower=1).to_numpy()) for k in ("model", "llm", "usual", "recent_average", "followers_only")}
    w = 1 / t.groupby("cid").y.transform("size").to_numpy()
    fix = m.wquantile(y - L["llm"], w, .5)
    L["llm, best single correction in hindsight"] = L["llm"] + fix
    L["model and llm averaged"] = (L["model"] + L["llm"]) / 2
    err = pd.DataFrame({k: m.per_creator(np.abs(y - v), cid) for k, v in L.items()})
    rng = np.random.default_rng(0)
    i = rng.integers(0, len(err), (4000, len(err)))
    res = {"today": today, "round": os.path.basename(path), "creators": len(err), "later_posts": len(t), "asked": asked, "no_usable_answer": asked - len(g),
           "unusable_replies": sum(len(r["unusable_replies"]) for r in rows), "tokens": sum(r["tokens"] for r in rows), "llm_multiplier_in_hindsight": round(10 ** fix, 2), "error": {}, "range": {}, "picks": {}}
    a = err["model"].to_numpy()
    for k in err:
        b = err[k].to_numpy()
        gain = 1 - a[i].mean(1) / b[i].mean(1)
        res["error"][k] = {"typical_miss_times": round(float(10 ** b.mean()), 2), "model_error_smaller_by": round(float(1 - a.mean() / b.mean()), 3),
                           "range_95": [round(float(x), 3) for x in np.percentile(gain, [2.5, 97.5])], "model_closer_for": round(float((a < b).mean()), 3)}
    for k, lo, hi in (("model", "low", "high"), ("llm", "llm_low", "llm_high")):
        inside = (t.y.to_numpy() >= q[lo].to_numpy()) & (t.y.to_numpy() <= q[hi].to_numpy())
        res["range"][k] = {"held": round(float(m.per_creator(inside, cid).mean()), 3), "typical_width_times": round(float((c[hi] / c[lo].clip(lower=1)).median()), 1)}
    p = c[c.later >= 3]
    if len(p) >= 120:
        jobs, base = [], []
        for _ in range(lists):
            s = p.iloc[np.sort(rng.choice(len(p), 60, replace=False))]
            cost, real = m.price(s.subs.to_numpy()), s.hindsight.to_numpy()
            jobs.append(({k: s[k].to_numpy() for k in ("model", "llm", "usual")}, cost, real))
            base.append(float((m.most_followed(s.subs.to_numpy(), cost) * real).sum()))
        with mp.Pool(6) as pool:
            r = pd.DataFrame(pool.map(_plan, jobs, chunksize=5))
        for k in r:
            res["picks"][k] = {"views_vs_most_followed": round(float((r[k] / base).median()), 2), "model_wins": round(float((r.model > r[k]).mean()), 3), "model_gain": round(float((r.model / r[k]).median() - 1), 3)}
    if out:
        json.dump(res, open(out, "w"), indent=1)
    return res


def show(res):
    print(f"\n{res['today']}: {res['creators']} creators, {res['later_posts']:,} later posts; {res['no_usable_answer']} without a usable answer; {res['tokens']:,} tokens")
    for part in ("error", "range", "picks"):
        for k, v in res[part].items():
            print(f"  {part:6s} {k:42s}", v)


def main():
    a = sys.argv[1:]
    if len(a) < 3 or a[0] not in ("show", "ask", "score"):
        raise Stop(__doc__)
    mode, work, today, rest = a[0], a[1], a[2], a[3:]
    arm = "examples" if "examples" in rest else "plain"
    rest = [x for x in rest if x != "examples"]
    if mode == "show":
        c = sample(creators(work, today))
        q = question([r for _, r in c.head(PER_QUESTION).iterrows()], today, past_examples(work, today) if arm == "examples" else ())
        print(q[0]["content"] + "\n\n" + q[1]["content"])
        n, k = tokens(q), -(-len(c) // PER_QUESTION)
        print(f"\n[about {n:,} tokens to send, up to {MAX_REPLY:,} back; {k} questions in all, about {k * n:,} tokens before replies; nothing was sent]")
    elif mode == "ask":
        ask(work, today, arm, load_key(), int(rest[0]) if rest else CREATORS)
        show(score(work, today, file_for(today, arm), lists=0) if rest else score(work, today, file_for(today, arm)))
    else:
        show(score(work, today, file_for(today, arm), rest[0] if rest else None))


if __name__ == "__main__":
    try:
        main()
    except Stop as e:
        sys.exit(str(e))
