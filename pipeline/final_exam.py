"""The final exam: plan on 2 August 2019, score on posts that were never used before.

The rules were written first: data/results/final_exam_rules.md. This program only
starts the frozen steps in order, for a new date. It refuses to run a second time.
The website's own code is copied to a temporary folder and fed the August numbers,
so the site itself stays on 15 March.

Usage: python3 pipeline/final_exam.py [<temporary folder>]
"""
import json
import multiprocessing as mp
import os
import shutil
import subprocess
import sys
import tempfile

import joblib
import numpy as np
import pandas as pd

import train_model as m
import trend_scout as t

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TODAY, WORK, OUT = "2019-08-02", os.path.join(ROOT, "data", "work"), os.path.join(ROOT, "data", "results")
DONE = os.path.join(OUT, f"final_exam_{TODAY}.json")


def step(name, *more, cwd=ROOT):
    print(f"\n### {name}", flush=True)
    program = ["node"] if name.endswith(".mjs") else [sys.executable, "-W", "ignore"]
    base = cwd if name.endswith(".mjs") else ROOT                       # the website's code runs from its copy
    subprocess.run([*program, os.path.join(base, "pipeline", name), *more], cwd=cwd, check=True)


def scout():
    """trend_scout.roll for one date. That function refuses August, which was sealed until now."""
    week = (t.day(TODAY) - t.ANCHOR) // 7
    assert t.day(TODAY) % 7 == t.ANCHOR % 7
    path = os.path.join(WORK, f"trend_table_{os.getpid()}.parquet")
    try:
        t.tables(WORK, week, week).to_parquet(path)
        q, n = t.forecast(week, path)
    finally:
        if os.path.exists(path):
            os.remove(path)
    q[["origin", "i", "grow", "p", "month", "y"]].to_parquet(os.path.join(WORK, f"trend_forecast_{TODAY}_{TODAY}.parquet"))
    r = t.judge(t.Data(WORK), q, n, True)
    s = t.summary([r])
    r["chance"] = s["chance_said_vs_happened"]
    for v in r["by"].values():
        v.pop("ids")
    json.dump(r, open(os.path.join(OUT, f"trend_{TODAY}.json"), "w"), indent=1, ensure_ascii=False)
    t.show(s)
    return s


def second_reading():
    """The same scores against estimated seven-month views, and how far off the level was."""
    d = pd.read_parquet(os.path.join(WORK, f"table_{TODAY}.parquet"))
    d = d[d.y.notna() & d.core].copy()
    cats = sorted(d[d.set == "train"].category.unique())
    d["cat"] = d.category.map({c: i for i, c in enumerate(cats)}).astype(float)
    tr, te = d[(d.set == "train") & ~d.new_creator & (d.y > 0)], d[d.set == "test"]
    sys.modules["__main__"].Intel, sys.modules["__main__"].Line = m.Intel, m.Line          # the model was saved by train_model.py run as a program
    P, cid, log = joblib.load(os.path.join(WORK, f"model_{TODAY}.joblib")).predict(te), te.cid.to_numpy(), lambda x: np.log10(np.maximum(np.asarray(x, float), 1))
    shift = {k: m.wquantile(log(tr.y) - log(tr[k]), tr.weight.to_numpy(), .5) for k in ("seen_median10", "seen_mean10")}
    out = {"days_old_when_counted": [int(x) for x in np.percentile(te.age_recorded, [5, 50, 95])]}
    for name, y in (("recorded", log(te.y)), ("estimated_seven_months", log(te.y210))):
        err = {"model": np.abs(y - P[:, 1]), "usual": np.abs(y - log(te.seen_median10) - shift["seen_median10"]), "recent_average": np.abs(y - log(te.seen_mean10) - shift["seen_mean10"])}
        e = {k: float(m.per_creator(v, cid).mean()) for k, v in err.items()}
        share = lambda x: round(float(m.per_creator(x, cid).mean()), 3)
        out[name] = {"typical_miss_times": {k: round(10 ** v, 2) for k, v in e.items()}, "better_than_usual_by": round(1 - e["model"] / e["usual"], 3), "better_than_recent_average_by": round(1 - e["model"] / e["recent_average"], 3),
                     "inside_80": share((y >= P[:, 0]) & (y <= P[:, 2])), "below": share(y < P[:, 0]), "above": share(y > P[:, 2]), "views_vs_forecast_middle": round(float(10 ** np.median(m.per_creator(y - P[:, 1], cid))), 2)}
    return out


def main():
    if os.path.exists(DONE):
        sys.exit("The final exam has been run. It is run once: see " + DONE)
    step("make_table.py", WORK, TODAY)
    step("train_model.py", WORK, TODAY, os.path.join(OUT, f"test_{TODAY}.json"))
    result = {"today": TODAY, "second_reading": second_reading(), "scout": scout()}
    step("held_money.py", WORK, TODAY, os.path.join(OUT, f"held_{TODAY}.json"))

    copy = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
    for part in ("site", "pipeline"):
        shutil.copytree(os.path.join(ROOT, part), os.path.join(copy, part), dirs_exist_ok=True, ignore=shutil.ignore_patterns("__pycache__", "fonts"))
    os.makedirs(os.path.join(copy, "data", "results"), exist_ok=True)
    for name in ("test", "held"):
        shutil.copy(os.path.join(OUT, f"{name}_{TODAY}.json"), os.path.join(copy, "data", "results"))
    shutil.copy(os.path.join(OUT, "llm_2019-03-15_plain.json"), os.path.join(copy, "data", "results", f"llm_{TODAY}_plain.json"))     # only shown on the page, not used by a plan
    step("export_site.py", WORK, TODAY, "site", cwd=copy)
    step("export_results.py", WORK, TODAY, "site", cwd=copy)
    step("replay.mjs", os.path.join(copy, "site", "data", "results.json"), os.path.join(OUT, f"replay_{TODAY}.json"), cwd=copy)

    result["test"] = json.load(open(os.path.join(OUT, f"test_{TODAY}.json")))
    result["product"] = json.load(open(os.path.join(OUT, f"replay_{TODAY}.json")))["all"]
    json.dump(result, open(DONE, "w"), indent=1)
    print("\n### second reading", json.dumps(result["second_reading"], indent=1))


if __name__ == "__main__":
    mp.freeze_support()
    main()
