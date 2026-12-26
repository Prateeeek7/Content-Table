"""Tests the language-model comparison without a key and without the internet.

A stand-in for Groq runs on this computer only, answers in the same format, and
misbehaves on purpose. The key used here is made up; .env is never read.
Everything runs on the 15 December 2018 practice date, never on 15 March 2019.

Usage: python3 pipeline/test_llm_compare.py <work_dir>
"""
import contextlib
import io
import json
import os
import re
import stat
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np

import llm_compare as L

TODAY, KEY = "2018-12-15", "gsk_" + "madeUpForTests0123456789"
S = {"script": [], "seen": [], "answers": {}}


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, body, head=()):
        b = json.dumps(body).encode()
        self.send_response(code)
        for k, v in dict(head).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        q = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        S["seen"].append((self.path, self.headers["Authorization"], q))
        act = S["script"].pop(0) if S["script"] else "ok"
        user = q["messages"][1]["content"]
        blocks = re.split(r"\n*Creator ([A-Z])\n", user)[1:]
        f = [{"creator": k, **dict(zip(("low", "middle", "high"), S["answers"][b.strip()]))} for k, b in zip(blocks[::2], blocks[1::2])]
        head = {"x-ratelimit-remaining-tokens": "7999", "x-ratelimit-reset-tokens": "1.5s", "x-ratelimit-remaining-requests": "90"}
        if act == "busy":
            return self.reply(429, {"error": {"message": "slow down"}}, {"retry-after": "7"})
        if act == "daily":
            return self.reply(429, {"error": {"message": "daily limit"}}, {"retry-after": "5400", "x-ratelimit-remaining-requests": "0"})
        if act == "bad key":
            return self.reply(401, {"error": {"message": "invalid api key " + self.headers["Authorization"]}})
        if act == "down":
            return self.reply(503, {"error": {"message": "down"}})
        if act == "elsewhere":
            return self.reply(302, {}, {"Location": "http://127.0.0.1:9/stolen"})
        if act == "refused":
            return self.reply(413, {"error": {"message": "too large for " + self.headers["Authorization"]}})
        if act == "broken format":
            return self.reply(400, {"error": {"code": "json_validate_failed"}})
        if act == "missing one":
            f = f[1:]
        if act == "twice":
            f = f[:-1] + [f[0]]
        if act == "low tokens":
            head["x-ratelimit-remaining-tokens"] = "100"
        if act == "swapped":
            f = [{**x, "low": x["high"], "high": x["low"]} for x in f]
        text = "sorry, I cannot" if act == "chatter" else json.dumps({"forecasts": f})
        self.reply(200, {"choices": [{"message": {"content": text}}], "usage": {"prompt_tokens": 3000, "total_tokens": 4000}}, head)


def main():
    work = sys.argv[1]
    os.environ.pop("GROQ_API_KEY", None)
    server = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url, tmp = f"http://127.0.0.1:{server.server_port}", tempfile.mkdtemp()
    c, waits, said = L.creators(work, TODAY), [], io.StringIO()
    ids = L.sample(c, 240)
    learn = lambda k: S["answers"].update({L.facts(r): [float(r[x]) for x in k] for _, r in ids.iterrows()})

    def ask(name, script=(), n=16, arm="plain"):
        S["script"], S["seen"], waits[:] = list(script), [], []
        with contextlib.redirect_stdout(said):
            return L.ask(work, TODAY, arm, KEY, n, url, os.path.join(tmp, name), waits.append)

    def stops(name, script, words):
        try:
            ask(name, script)
        except L.Stop as e:
            assert re.search(words, str(e)) and KEY not in str(e), str(e)
            return True
        raise AssertionError(f"{script} should have stopped the run")

    # 1. The question holds nothing our model does not get, and nothing that says who the creator is
    clues = [k for k in c if k[:2] in ("k_", "r_")] + ["category"]
    hidden = c.copy()
    for k in hidden:
        if k not in clues:
            hidden[k] = "SECRET" if hidden[k].dtype == object else np.nan
    a, b = [[L.facts(r) for _, r in d.loc[ids.index].iterrows()] for d in (c, hidden)]
    assert a == b, "the question uses something outside the clues"
    model_cols = __import__("joblib").load(os.path.join(work, f"model_{TODAY}.joblib")).columns if setattr(sys.modules["__main__"], "Intel", L.m.Intel) is None and setattr(sys.modules["__main__"], "Line", L.m.Line) is None else 0
    # derived from two clues that are both in the question, or about a post's own topic, which is unknown to both sides
    derived = {"k_wobble": "k_peak k_floor", "r_spread30": "r_low30 r_high30", "r_trend": "r_usual10 r_usual100", "cat": "category"}
    first = ids.iloc[0]
    for k in model_cols:
        if k in derived or k.startswith(("t_", "k_topic", "r_topic")):
            continue
        changed = [first.copy() for _ in range(2)]
        changed[0][k], changed[1][k] = .4, 3.1
        assert L.facts(changed[0]) != L.facts(changed[1]), f"the question leaves out {k}"
    assert len(set(a)) == len(a), "two creators look the same"
    print(f"1. question: all {len(model_cols)} model clues covered, nothing else in it")

    # 2. Scoring: a stand-in that repeats our forecast must tie exactly; one that knows the results must win
    learn(("low", "model", "high"))
    path = ask("tie", n=240)
    assert len(S["seen"]) == 30 and all(p == "/chat/completions" for p, _, _ in S["seen"])
    r = L.score(work, TODAY, path, lists=40)
    assert r["creators"] == 240 and r["no_usable_answer"] == 0
    e, k = r["error"], r["range"]
    assert e["llm"]["typical_miss_times"] == e["model"]["typical_miss_times"] and abs(e["llm"]["model_error_smaller_by"]) < .001 and abs(k["llm"]["held"] - k["model"]["held"]) < .005
    assert abs(r["picks"]["llm"]["model_gain"]) < .005
    learn(("low", "hindsight", "high"))
    r2 = L.score(work, TODAY, ask("oracle", n=240), lists=40)
    assert r2["error"]["llm"]["model_error_smaller_by"] < -.05 and r2["picks"]["llm"]["model_gain"] < -.03
    ids["ten"] = ids.model * 10
    learn(("low", "ten", "high"))
    r3 = L.score(work, TODAY, ask("ten times too high", n=240), lists=0)
    assert .07 < r3["llm_multiplier_in_hindsight"] < .14 and r3["error"]["llm"]["model_error_smaller_by"] > .4
    assert abs(r3["error"]["llm, best single correction in hindsight"]["model_error_smaller_by"]) < .02
    print(f"2. scoring: same answers tie, true answers win (our error {-r2['error']['llm']['model_error_smaller_by']:.0%} larger), 10 times too high is found (x{r3['llm_multiplier_in_hindsight']})")

    # 3. Bad replies are asked again and counted; order of low and high is repaired
    learn(("low", "model", "high"))
    rows = [json.loads(x) for x in open(ask("bad", ["chatter", "missing one", "ok", "broken format", "twice", "swapped"]))]
    assert [len(x["unusable_replies"]) for x in rows] == [2, 2] and all(x["guess"] and all(g[0] <= g[1] <= g[2] for g in x["guess"]) for x in rows)
    rows = [json.loads(x) for x in open(ask("hopeless", ["chatter"] * 3))]
    assert rows[0]["guess"] is None and rows[1]["guess"]
    r = L.score(work, TODAY, os.path.join(tmp, "hopeless"), lists=0)
    assert r["no_usable_answer"] == 8 and r["creators"] == 8
    odd = json.dumps({"forecasts": [{"creator": "Creator A", "low": 50, "middle": 900, "high": 400}, {"creator": "b", "low": 9, "middle": 5, "high": 2}]})
    assert L.read(odd, 2) == {0: [50, 900, 900], 1: [2, 5, 9]}, "the middle value must stay as given"
    print("3. bad replies: asked again up to 3 times, counted, and left out openly if still bad")

    # 4. Limits: waits out short ones, stops at the daily one, and goes on where it stopped
    ask("busy", ["busy", "low tokens", "down"])
    assert 8 in waits and 1 in waits and len(S["seen"]) == 4, waits
    ask("slow", ["ok", "ok"])
    assert all(5 < w <= 6.2 for w in waits), "should stay under 10 questions a minute"
    stops("resume", ["ok", "daily"], "daily limit.*90 minutes")
    ask("resume")
    assert len(S["seen"]) == 1 and len(open(os.path.join(tmp, "resume")).readlines()) == 2
    stops("down", ["down"] * 6, "could not be reached")
    try:
        old = L.facts
        L.facts = lambda r: old(r) + " "
        S["answers"].update({k + " ": v for k, v in list(S["answers"].items())})
        stops("resume", [], "differently worded")
    finally:
        L.facts = old
    print("4. limits: waits, stops, resumes without asking twice, never mixes two wordings")

    # 5. The key: only in the request header, never printed, saved or sent on
    stops("bad key", ["bad key"], "did not accept the key")
    stops("refused", ["refused"], r"refused the question \(413\).*\[key\]")
    stops("elsewhere", ["elsewhere"], r"\(302\)")
    assert all(h == "Bearer " + KEY for _, h, _ in S["seen"]) and KEY not in json.dumps([q for _, _, q in S["seen"]])
    assert KEY not in said.getvalue() and not any(KEY in open(os.path.join(tmp, f)).read() for f in os.listdir(tmp))
    env = os.path.join(tmp, ".env")
    open(env, "w").write("OTHER=keep\nGROQ_API_KEY=old\n")
    L.store_key(f"  {KEY}\n", env)
    assert open(env).read() == f"OTHER=keep\nGROQ_API_KEY={KEY}\n" and stat.S_IMODE(os.stat(env).st_mode) == 0o600
    for wrong in ("", "sk-something", KEY + " extra", "gsk_short"):
        try:
            L.store_key(wrong, env)
            raise AssertionError("accepted a wrong key")
        except L.Stop as e:
            assert "Nothing was saved" in str(e)
    for paste in (f"\x1b[200~{KEY}\x1b[201~", f'export GROQ_API_KEY="{KEY}"', f" '{KEY}' "):
        assert L.store_key(paste, env) == KEY
    print("5. key: header only, never in output, files or error messages; not sent to another address; file readable only by you")

    # 6. The round with worked examples
    ex = L.past_examples(work, TODAY)
    test = set(c.index)
    t = L.pd.read_parquet(os.path.join(work, f"table_{TODAY}.parquet"), columns=["cid", "set", "origin", "post_day"])
    last = t[(t.set == "train")].origin.max()
    assert len(ex) == L.EXAMPLES and last + 56 <= L.pd.Timestamp(TODAY).toordinal() - 719163, "example results were not in yet"
    ask("examples", arm="examples")
    text = S["seen"][0][2]["messages"][1]["content"]
    assert text.count("Their next posts really got:") == L.EXAMPLES
    size = {arm: L.tokens(L.question([r for _, r in ids.head(8).iterrows()], TODAY, x)) for arm, x in (("plain", ()), ("examples", ex))}
    assert max(size.values()) + L.MAX_REPLY < 8000 and (max(size.values()) + 1500) * 30 < 200_000, size
    print(f"6. examples: results were known in time; about {size['plain']:,} and {size['examples']:,} tokens a question, inside the free limits")
    print("all passed")


if __name__ == "__main__":
    main()
