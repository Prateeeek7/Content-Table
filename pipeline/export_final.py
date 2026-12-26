"""Copy the headline of the final exam to the website (see data/results/final_exam_rules.md).

Usage: python3 pipeline/export_final.py <site_dir>
"""
import json
import os
import sys

R = os.path.join("data", "results")
e = json.load(open(os.path.join(R, "final_exam_2019-08-02.json")))
p, t = e["product"], e["test"]
out = {"posts": t["test_posts"], "held": t["range"]["inside_80"], "times": t["error"]["model"]["times"], "plans": p["plans"], "wins": round(p["plans"] * p["beats_most_followed_counted"]),
       "topicsGrew": e["scout"]["by"]["trend scout"]["grew_of_20"], "fastestGrew": e["scout"]["by"]["last month's fastest growers"]["grew_of_20"]}
json.dump(out, open(os.path.join(sys.argv[1], "data", "final.json"), "w"))
print(out)
