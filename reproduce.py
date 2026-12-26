"""Rebuild every number from the raw data, then compare with the published results.

  python3 reproduce.py quick     about 10 seconds: website tests and the planner check, no data needed
  python3 reproduce.py           everything: downloads about 3.2 GB once, then about 10 minutes on a laptop

Works in the folder reproduced/, so nothing published is overwritten. If it stops, start it
again and it goes on from there. No key is needed:
the language model's saved answers are scored again, not asked for again.
"""
import json
import os
import shutil
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
COPY, RAW = os.path.join(ROOT, "reproduced"), os.path.join(ROOT, "data", "raw", "youniverse")
W, R = os.path.join("data", "work"), os.path.join("data", "results")
P18A, P18B, M19 = "2018-08-15", "2018-12-15", "2019-03-15"
r = lambda name: os.path.join(R, name + ".json")

STEPS = [
    ("find_indian.py", RAW, W), ("count_creators.py", RAW, W, r("creator_count")), ("build_panel.py", RAW, W),
    ("make_table.py", W, P18A, P18B, M19),
    ("train_model.py", W, P18A, r("practice_" + P18A)), ("train_model.py", W, P18B, r("practice_" + P18B)), ("train_model.py", W, M19, r("test_" + M19)),
    ("held_money.py", W, P18A, r("held_practice_" + P18A)), ("held_money.py", W, P18B, r("held_practice_" + P18B)), ("held_money.py", W, M19, r("held_" + M19)),
    ("auditor.py", "likes", W), ("auditor.py", "planted", W, P18A, r("auditor_practice_" + P18A)), ("auditor.py", "planted", W, M19, r("auditor_" + M19)), ("auditor.py", "purge", W, r("auditor_purge")),
    ("test_auditor_plan.py", W, P18B, r("auditor_plan_practice")), ("test_auditor_plan.py", W, M19, r("auditor_plan_" + M19)),
    ("trend_words.py", W), ("trend_scout.py", "practice", W, r("trend_practice")), ("trend_scout.py", "test", W, M19, r("trend_" + M19)), ("trend_scout.py", "rolling", W, M19, "2019-06-07", r("trend_rolling_2019")),
    ("trend_views.py", W, "2018-02-02", "2019-02-01", r("trend_views_practice")), ("trend_views.py", W, M19, "2019-06-07", r("trend_views_2019")),
    ("llm_compare.py", "score", W, P18B, r("llm_practice_" + P18B)), ("llm_compare.py", "score", W, M19, r(f"llm_{M19}_plain")),
    ("export_site.py", W, M19, "site"), ("export_results.py", W, M19, "site"), ("replay.mjs", "site/data/results.json", r("replay_" + M19)),
    ("test_no_future.py", W, M19), ("test_planner.py",), ("test_held_money.py",), ("test_trend_no_future.py", W, "0"), ("test_llm_compare.py", W),
    ("final_exam.py", os.path.join(COPY, "data", "exam")), ("export_final.py", "site"),
]


def run(step):
    name, *more = step
    program = ["node"] if name.endswith(".mjs") else [sys.executable, "-W", "ignore"]
    t = time.time()
    done = subprocess.run([*program, os.path.join("pipeline", name), *more], cwd=COPY, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    label = " ".join([name, *[x for x in more if not x.startswith(("data", RAW, "site"))]])
    print(f"{'ok  ' if done.returncode == 0 else 'FAIL'} {time.time() - t:5.0f} s  {label}", flush=True)
    if done.returncode:
        sys.exit(done.stdout[-3000:])


def keep_order():
    """In the copy only: after these two programs, put the rows into the published order (see same_order.py)."""
    for name, call in (("make_table.py", "tables(sys.argv[1], sys.argv[2:])"), ("trend_words.py", "terms(sys.argv[1])")):
        path = os.path.join(COPY, "pipeline", name)
        with open(path, "a") as f:
            f.write(f"    import same_order\n    same_order.{call}\n")


DRAWN = {"low": .01, "high": .01, "chance_of_this_by_luck": .03}     # ends of ranges and chances found by random redraws, which Python orders differently each run


def differences(a, b, path=""):
    """Where two results differ by more than a rounding step, or, for randomly redrawn numbers, by more than they normally wobble."""
    if isinstance(a, dict) and isinstance(b, dict):
        return [x for k in sorted({*a, *b}) for x in differences(a.get(k), b.get(k), f"{path}/{k}")]
    if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        return [x for i, (p, q) in enumerate(zip(a, b)) for x in differences(p, q, f"{path}/{i}")]
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and (a != a and b != b or abs(a - b) <= max(.0011 + .001 * abs(a), DRAWN.get(path.rsplit("/", 1)[-1], 0))):
        return []
    return [] if a == b else [f"{path}: published {a}, rebuilt {b}"]


def compare():
    same, off = 0, 0
    pairs = [(os.path.join(R, f), f) for f in sorted(os.listdir(os.path.join(COPY, R))) if f.endswith(".json")] + [(os.path.join("site", "data", f), "site " + f) for f in ("creators.json", "results.json", "replay.json", "final.json")]
    for f, label in pairs:
        if not os.path.exists(os.path.join(ROOT, f)):
            continue
        d = differences(json.load(open(os.path.join(ROOT, f))), json.load(open(os.path.join(COPY, f))))
        same, off = same + (not d), off + bool(d)
        if d:
            print(f"differs: {label}, {len(d)} places, for example {d[0][:200]}")
    print(f"\n{same} results are the same as published, {off} differ. (The ends of randomly redrawn ranges may be off by up to 0.01, chances by 0.03.)")
    return off


def quick():
    subprocess.run(["node", "--test", "test/"], cwd=os.path.join(ROOT, "site"), check=True)
    subprocess.run([sys.executable, "-W", "ignore", os.path.join("pipeline", "test_planner.py")], cwd=ROOT, check=True)


def main():
    if sys.argv[1:] == ["quick"]:
        return quick()
    note = os.path.join(COPY, "finished.json")                       # steps already done, so an interrupted run can go on
    if os.path.exists(COPY) and not os.path.exists(note):
        sys.exit("There is already a folder reproduced/ that this program did not finish setting up. Move it away or delete it first.")
    if not os.path.exists(os.path.join(RAW, "manifest.json")):
        subprocess.run([sys.executable, os.path.join(ROOT, "pipeline", "fetch_youniverse.py"), RAW], check=True)
    if not os.path.exists(COPY):
        for d in (W, R):
            os.makedirs(os.path.join(COPY, d))
        skip = shutil.ignore_patterns("__pycache__", ".DS_Store")
        for d in ("pipeline", "site"):
            shutil.copytree(os.path.join(ROOT, d), os.path.join(COPY, d), ignore=skip)
        shutil.copytree(os.path.join(ROOT, R, "llm"), os.path.join(COPY, R, "llm"), ignore=skip)
        shutil.copy(os.path.join(ROOT, ".gitignore"), COPY)
        shutil.copy(os.path.join(ROOT, R, "order.npz"), os.path.join(COPY, R))
        keep_order()
        json.dump(0, open(note, "w"))
    for i, step in enumerate(STEPS):
        if i >= json.load(open(note)):
            run(step)
            json.dump(i + 1, open(note, "w"))
    sys.exit(1 if compare() else 0)


if __name__ == "__main__":
    main()
