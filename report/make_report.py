"""Build the five-page report. Test figures are read from data/results, so they cannot drift from the files.
Only a few descriptive ones are typed: the data notes and the sunscreen example.

Usage, from the project folder: python3 report/make_report.py      (needs Google Chrome to print the PDF)
"""
import json
import math
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load = lambda n: json.load(open(os.path.join(ROOT, "data", "results", n + ".json")))
A, F = load("test_2019-03-15"), load("test_2019-08-02")
RA, RF = load("replay_2019-03-15"), load("replay_2019-08-02")
LLM, HELD, HELDF, PURGE = load("llm_2019-03-15_plain"), load("held_2019-03-15"), load("held_2019-08-02"), load("auditor_purge")
TR, T1, EXAM, N = load("trend_rolling_2019"), load("trend_2019-08-02"), load("final_exam_2019-08-02"), load("creator_count")
SITE = json.load(open(os.path.join(ROOT, "site", "data", "creators.json")))
ORDER = load("other_row_order")
pc = lambda x, d=0: f"{100 * x:.{d}f}%"
num = lambda x: f"{x:,}"
better = lambda t, k: t["error"][k]["model_better_by"][0]
wins = lambda r: round(r["all"]["plans"] * r["all"]["beats_most_followed_counted"])
pick = lambda t, k="views_vs_most_followed", m="model": t["picks"]["random shortlists of 60"][m][k]
pay = lambda h, p="fair | pass mark": h["policies"][p]["average_gain"]
sign = lambda x, d=1: f"{100 * x:+.{d}f}%".replace("-", "−")


def misses():
    """Typical miss of each guess, on both tests."""
    rows = [("followers_only", "Follower count only"), ("recent_average", "Creator’s recent average"), ("usual", "Creator’s usual (median)"), ("autumn_usual", "Usual, with hindsight*"), ("model", "Our model")]
    W, H, left, right = 330, 178, 148, 8
    x = lambda v: left + (math.log(v) - math.log(2)) / (math.log(6) - math.log(2)) * (W - left - right)
    out = []
    for t, title in ((A, "15 March test"), (F, "Final exam, 2 August")):
        s = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{title}: typical miss of each guess"><text class="t" x="0" y="13">{title}</text>']
        for v in (2, 3, 4, 5, 6):
            s.append(f'<path class="grid" d="M{x(v):.1f} 26V{H - 20}"/><text class="ax" x="{x(v):.1f}" y="{H - 6}" text-anchor="middle">{v}×</text>')
        for i, (k, label) in enumerate(rows):
            y, v, me = 42 + i * 25, t["error"][k]["times"], k == "model"
            s.append(f'<text class="{"me" if me else "la"}" x="0" y="{y + 4.5}">{label}</text><path class="stem{" on" if me else ""}" d="M{x(2):.1f} {y}H{x(v):.1f}"/><circle class="dot{" on" if me else ""}" cx="{x(v):.1f}" cy="{y}" r="5"/>'
                     f'<text class="{"me" if me else "va"}" x="{x(v) + 9:.1f}" y="{y + 4.5}">{v:.2f}×</text>')
        out.append("".join(s) + "</svg>")
    return "".join(out)


def strip():
    """22 plans at ten lakh, one per subject: views against the most followed creators, same money."""
    W, H, left = 690, 150, 128
    x = lambda v: left + (math.log(v) - math.log(.5)) / (math.log(20) - math.log(.5)) * (W - left - 14)
    s = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="Views of 22 plans against the most followed creators, on both tests">']
    for v in (.5, 1, 2, 5, 10, 20):
        s.append(f'<path class="{"one" if v == 1 else "grid"}" d="M{x(v):.1f} 8V{H - 22}"/><text class="ax" x="{x(v):.1f}" y="{H - 7}" text-anchor="middle">{v:g}×</text>')
    for r, y0, label in ((RA, 40, "15 March test"), (RF, 96, "Final exam")):
        placed = []
        s.append(f'<text class="la" x="0" y="{y0 + 5}">{label}</text>')
        for name, _, v in sorted(r["at_10_lakh"], key=lambda z: z[2]):
            k = 0
            while any(abs(x(v) - a) < 11 and b == k for a, b in placed):
                k = -k if k > 0 else -k + 1
            placed.append((x(v), k))
            s.append(f'<circle class="dot {"low" if v < 1 else "on"}" cx="{min(x(v), W - 8):.1f}" cy="{y0 + k * 11}" r="4.6"/>')
            if v < 1:
                s.append(f'<text class="va" x="{x(v) + 6:.1f}" y="{y0 + 21}" text-anchor="end">{name}</text>')
    return "".join(s) + "</svg>"


FAST = "last month's fastest growers"
exam = EXAM["second_reading"]["recorded"]
at = A["range"]
row = lambda *c: "<tr>" + "".join(f"<td>{x}</td>" for x in c) + "</tr>"
funnel = dict(N["funnel"])

HTML = f"""<!doctype html><html lang="en"><meta charset="utf-8"><title>On the Table: report</title><link rel="stylesheet" href="report.css"><body>

<section class="p1">
<header><p class="kick">EnCode 2027 · Live2.ai · Spend It Right</p><h1>On the Table</h1><p class="lead">A brand manager types one sentence. The budget becomes a table, every paid post becomes a slip of paper on it, and a slip’s area is its price.</p>
<p class="links"><span>Try it <a href="https://on-the-table.prateeeek7.workers.dev">on-the-table.prateeeek7.workers.dev</a></span><span>Code <a href="https://github.com/Prateeeek7/Content-Table">github.com/Prateeeek7/Content-Table</a></span></p></header>
<figure class="wide"><img src="pictures/desktop-plan.png" alt="The plan for a sunscreen goal with ten lakh rupees"><figcaption>“We are launching a sunscreen for college students and we have ₹ 10 lakh.” White slips are paid now. Pink slips are held until the creator’s first post is in. Yellow slips are what the plan gave up. The violet stamp shows an agent changed something.</figcaption></figure>
<div class="cols"><div>
<h2>What the manager does</h2>
<p>There is no form and no filter. The page asks one question at most, and only if the answer would move at least 15% of the money. The manager can drag the table’s edge, or say “cut the budget to ₹ 6,00,000”, “why not Beauty 25?” or “bade creators nahi chahiye”. The recommendation rewrites itself with the old figures struck out.</p>
<p>Planning day is 15 March 2019. On approval the plan goes into a sealed envelope. Opening it shows what those creators’ next posts really got, next to a table that spent the same money on the most followed creators.</p>
</div><div>
<h2>What we found</h2>
<ul>
<li>Our forecasts miss by less than the two required baselines on later posts: {pc(better(A, "recent_average"))} less than the creator’s recent average and {pc(LLM["error"]["llm"]["model_error_smaller_by"])} less than a language model given the same facts.</li>
<li>An 80% range held {pc(at["inside_80"], 1)} of posts in March and {pc(F["range"]["inside_80"], 1)} in a final exam on posts we had never used.</li>
<li>The website’s own plans beat the most followed creators in {wins(RA)} of {RA["all"]["plans"]} replays, then in {wins(RF)} of {RF["all"]["plans"]} in the final exam.</li>
<li>Three ideas did <b>not</b> bring extra views: holding money back, chasing growing topics, and marking down odd-looking creators. We kept each for another reason and say which on page 4.</li>
</ul></div></div>
</section>

<section>
<h2 class="big">1. Data</h2>
<div class="cols"><div>
<p><b>Source.</b> YouNiverse (EPFL, CC BY 4.0), the raw version from before its English-only filter. We scanned 85.4 million videos and kept channels whose titles use Indian languages, places or words. {num(funnel["follower count known"])} Indian creators pass our rules: at least 40 posts in two years, a year of history, still active, no news, politics, labels or TV. In a hand check of 100, about 2 were probably not based in India and about 12 were companies. The website removes companies by an automatic rule and offers {num(len(SITE["creators"]))} creators in 22 subjects.</p>
<p><b>Real and simulated.</b> Views, likes, dates, titles and weekly follower counts are real and public. <b>Prices are assumed</b> from followers alone: ₹12,000, ₹40,000, ₹1,20,000 or ₹3,00,000 a post. The brands are made up. The posts are the creators’ ordinary posts, not paid ones.</p>
<p><b>Names.</b> Creators appear as “Travel 06”. No name, channel id or title is in the website, the repository or anything sent to a language model. We contacted nobody.</p>
</div><div>
<h3>What was known on the day</h3>
<p>Views were counted once, between 29 October and 23 November 2019. By 15 March the middle channel had only 80% of the views later counted for posts it had already made. Using the autumn number would leak the future.</p>
<p>So we rebuild each post’s views as of the planning day, from the channel’s real weekly totals. Follower counts are the weekly readings of that date. Whether a creator qualifies is also decided as of that date. A test deletes everything after the planning day and checks that all clues stay identical.</p>
<p><b>Recorded later, as the brief asks us to say:</b> per-post views on past dates are rebuilt, not observed. Likes and titles are from autumn 2019. Channels deleted before then are missing.</p>
</div></div>
<table><thead><tr><th>Planning day</th><th>Used for</th><th>Training posts</th><th>Later posts</th><th>Creators</th></tr></thead><tbody>
{row("15 August and 15 December 2018", "Every design choice", "", "", "")}
{row("<b>15 March 2019</b>", "Test, run once after the code was fixed", num(A["training_posts"]), num(A["test_posts"]), num(A["test_creators"]))}
{row("<b>2 August 2019</b>", "Final exam, run once at the very end", num(F["training_posts"]), num(F["test_posts"]), num(F["test_creators"]))}
</tbody></table>
<h2 class="big">2. Model</h2>
<div class="cols"><div>
<p><b>Influencer Intel</b> predicts the views of a creator’s next posts, with a low and a high. It has two layers: a straight-line model on the log of recent results, fitted to the smallest absolute error, then small boosted trees on what is left, one each for the 10%, 50% and 90% points. Ranges are widened until they hold 80% of the newest training posts, separately for steady and jumpy creators.</p>
</div><div>
<p>The clues are the creator’s usual over 10, 30 and 100 posts, how those views arrived, follower growth, posting rhythm, and how their posts on each topic did against their own normal. It never sees a future title. Every creator counts equally, and 10% are never trained on. An exact solver then finds the mix of whole posts with the most expected views under the budget: at least 4 creators, at most 3 posts each, at most 35% on one.</p>
</div></div>
</section>

<section>
<h2 class="big">3. Do the predictions work?</h2>
<h3>Later posts, against simple guesses</h3>
<div class="pair">{misses()}</div>
<p class="note">Typical miss: how many times too high or too low, every creator counting equally. Lower is better. Each simple guess first gets its best single correction. *Allowed to see the autumn count of older posts, which no planner could.</p>
<table><thead><tr><th></th><th>15 March test</th><th>Final exam</th></tr></thead><tbody>
{row("Our error is smaller than the creator’s <b>recent average</b> by", pc(better(A, "recent_average")), pc(better(F, "recent_average")))}
{row("Our error is smaller than the creator’s <b>usual</b> by", pc(better(A, "usual")), pc(better(F, "usual")))}
{row("<b>80% range</b>: later posts inside", pc(at["inside_80"], 1), pc(F["range"]["inside_80"], 1))}
{row("Below the range / above it", f'{pc(at["below"], 1)} / {pc(at["above"], 1)}', f'{pc(F["range"]["below"], 1)} / {pc(F["range"]["above"], 1)}')}
{row("Creators never seen in training: inside the range", pc(at["new_creators"], 1), pc(F["range"]["new_creators"], 1))}
{row("<b>Picks</b>: views against the most followed, same budget and prices", f"{pick(A)}×", f"{pick(F)}×")}
{row("Picks beat the most followed in", pc(pick(A, "beats_most_followed"), 1), pc(pick(F, "beats_most_followed"), 1))}
</tbody></table>
<div class="cols"><div>
<h3>Against a language model</h3>
<p>We gave gpt-oss-120b every clue our model has, in plain units, for {LLM["creators"]} creators and {num(LLM["later_posts"])} later posts. Creators were “Creator A, B, C”.</p>
<table class="slim"><thead><tr><th></th><th>Ours</th><th>Language model</th></tr></thead><tbody>
{row("Typical miss", f'{LLM["error"]["model"]["typical_miss_times"]}×', f'{LLM["error"]["llm"]["typical_miss_times"]}×')}
{row("80% range held", pc(LLM["range"]["model"]["held"], 1), pc(LLM["range"]["llm"]["held"], 1))}
{row("Picks against the most followed", f'{LLM["picks"]["model"]["views_vs_most_followed"]}×', f'{LLM["picks"]["llm"]["views_vs_most_followed"]}×')}
</tbody></table>
<p>Our error is {pc(LLM["error"]["llm"]["model_error_smaller_by"])} smaller (95% range {pc(LLM["error"]["llm"]["range_95"][0])} to {pc(LLM["error"]["llm"]["range_95"][1])}). The lead is modest. The clear gap is confidence: its ranges are far too narrow.</p>
</div><div>
<h3>Where it falls short</h3>
<ul>
<li><b>The final exam’s range held {pc(F["range"]["inside_80"], 1)}, not 80%.</b> We had expected this: we forecast seven-month views, but these posts were {EXAM["second_reading"]["days_old_when_counted"][0]} to {EXAM["second_reading"]["days_old_when_counted"][2]} days old when counted. The middle creator got {exam["views_vs_forecast_middle"]}× the forecast.</li>
<li>We had planned a second reading that corrects for age. Our method cannot see past the day posts were counted, so it returned the same numbers. That check failed to add anything.</li>
<li><b>Most of the gain in picks comes from using views instead of followers.</b> Our solver with only the creator’s usual already reaches {pick(A, m="usual")}× in March and {pick(F, m="usual")}× in the exam.</li>
<li><b>Some of it is luck.</b> We rebuilt everything with the training rows in another order. Errors, ranges and wins stayed the same to within 0.2 points, but the exam’s picks moved from {pick(F)}× to {ORDER["2019-08-02"]["picks_vs_most_followed"]}×.</li>
<li><b>One post is very hard to call.</b> From low to high, a range spans about {at["width_times"][0]:.0f} times for steady creators and {at["width_times"][2]:.0f} times for jumpy ones.</li>
</ul></div></div>
</section>

<section>
<h2 class="big">4. Three agents, one answer</h2>
<p class="lead2">They do disagree. We settle it with one rule: <b>an agent gets as much power over the money as it has earned on later posts.</b> The manager sees one plan. A disagreement appears only where it changed something, with what it cost and a button to overrule it.</p>
<table class="agents"><thead><tr><th>Agent</th><th>What it proved</th><th>So what it may do</th></tr></thead><tbody>
{row("<b>Influencer Intel</b><br>next posts, with a range", f'Closer than any guess a planner could have made on the day, on both tests. Its error is {pc(better(A, "usual"))} and {pc(better(F, "usual"))} below the creator’s usual.', "Its forecast decides who is paid and how much.")}
{row("<b>Campaign Auditor</b><br>five checks against the creator’s own past and similar creators", f'YouTube removed spam subscribers on 13 and 14 December 2018. Using only earlier data, {pc(PURGE["by"]["auditor"]["lost_if_flagged"], 1)} of the creators we flagged then lost followers, against {pc(PURGE["by"]["auditor"]["lost_if_not"], 1)} of the rest (105 flagged). A simple jump rule showed nothing.', "Counts a doubted forecast at half, or keeps the creator out if they then lose their place. Always “check this first”, never an accusation. “I have seen their statistics” lifts it.")}
{row("<b>Trend Scout</b><br>which topics will grow in 3 to 6 weeks", f'{TR["by"]["trend scout"]["grew_of_20"]} of its 20 topics grew, over 7 dates; last month’s fastest growers: {TR["by"][FAST]["grew_of_20"]}. In the final exam {T1["by"]["trend scout"]["grew"]} against {T1["by"][FAST]["grew"]}. But a growing topic did not bring a creator more views.', "Says what to make, only to creators who already cover it. May bring in one creator below the line, for at most 1% of the plan’s views.")}
</tbody></table>
<div class="cols"><div>
<h3>In the sunscreen plan</h3>
<p>Intel ranked Sport 01 just below the line. The Scout wanted them because “IPL” had an 84% chance to keep growing. They went on the table with the Scout’s stamp, at a stated cost of about 21,600 views. In the envelope, their post got 3.1 lakh views against 14,100 expected. One lucky post proves nothing, which is why we replayed many plans.</p>
<h3>Was each agent worth it?</h3>
<p>We replayed {RA["all"]["plans"]} plans on each date, every subject at four budgets, and took each agent out. <b>Without the Auditor</b> the plans it changed would have got {sign(RA["all"]["views_without_auditor"] - 1)} views in March ({RA["all"]["auditor_changed"]} plans) and {sign(RF["all"]["views_without_auditor"] - 1)} in the exam ({RF["all"]["auditor_changed"]}). Few plans, so unsure: with training rows in another order it was {sign(ORDER["2019-03-15"]["views_without_auditor"] - 1)} and {sign(ORDER["2019-08-02"]["views_without_auditor"] - 1)}. It never paid for itself in views: it is insurance. <b>Without the Scout</b>: {sign(RA["all"]["views_without_scout"] - 1)} ({RA["all"]["scout_changed"]} plans) and {sign(RF["all"]["views_without_scout"] - 1)} ({RF["all"]["scout_changed"]}).</p>
</div><div>
<h3>Money that waits</h3>
<p>A creator with several posts is paid for the first. The rest is held until post 1 passes a stated mark: the point where their updated forecast falls below the best other use of that money. Against paying everything upfront this changed views by {sign(pay(HELD))} in March and {sign(pay(HELDF))} in the exam. So we never sell it as a booster. It gives control at no cost.</p>
<p>It also prevents a common mistake. Dropping everyone whose first post misses its forecast changes views by {sign(pay(HELD, "fair | drop under forecast"))} and {sign(pay(HELDF, "fair | drop under forecast"))}, because one weak post says little about the next.</p>
</div></div>
<h3>The whole product, replayed: 22 plans at ₹10,00,000</h3>
<div class="stripbox">{strip()}</div>
<p class="note">Views each plan really got, divided by the views of the most followed creators for the same money. One dot per subject; right of the dark line our plan won. Over all {RA["all"]["plans"]} plans the middle result is {RA["all"]["counted_views_vs_most_followed"]}× in March and {RF["all"]["counted_views_vs_most_followed"]}× in the exam.</p>
</section>

<section>
<h2 class="big">5. How it is built</h2>
<div class="cols"><div>
<p><b>On the page.</b> The solver, the three agents’ rules and the common requests run in the browser, so every change re-plans at once and an opened plan works without a connection. Plain HTML, CSS and JavaScript, no packages.</p>
<p><b>The language model</b> reads the goal and unusual requests. It cannot bring in a figure: amounts are copied from the manager’s words and worked out by our code, and most answers are written by our code from the plan. In open answers a sentence is dropped if its figure is not in the facts, belongs to another creator, or promises something. If the free service is down, the page says so and reads simple goals by itself, in English and Hindi.</p>
</div><div>
<p><b>The seals.</b> On approval the plan gets a SHA-256 fingerprint. The file of real results has one too, published with the website’s data before anyone plans. The page checks both when the envelope opens, so neither side can be improved afterwards.</p>
<p><b>Cost: ₹0.</b> Free tiers for hosting and the language model, training on a laptop.</p>
<p><b>Reproduce.</b> <code>python3 reproduce.py</code> downloads the data, rebuilds every number in this report and compares it with the published files. <code>python3 reproduce.py quick</code> runs the website’s tests in seconds. Fingerprints of the code, taken before each one-time test, are in the repository.</p>
</div></div>
<div class="shots"><figure><img src="pictures/phone-table.png" alt="The plan on a phone"></figure><figure><img src="pictures/phone-why.png" alt="Asking why not Beauty 25"></figure><figure><img src="pictures/phone-first.png" alt="First posts are in"></figure><figure class="land"><img src="pictures/desktop-final.png" alt="Plan against the most followed creators"><figcaption>The envelope opened: 28 lakh views against 3 lakh for the most followed creators. One of our better cases; the dots on page 4 show the spread. The three phone screens show the plan, “why not Beauty 25?” and the held money after post 1.</figcaption></figure></div>
<h2 class="big">6. Limits</h2>
<div class="cols"><div><ul>
<li><b>Old data.</b> 2017 to 2019, long videos, YouTube only. Short video and today’s prices are not in it. We would retrain on current data before real money is spent.</li>
<li><b>Ordinary posts.</b> Nobody paid for them. Paid posts may do better or worse, and none of this measures sales.</li>
<li><b>Assumed prices.</b> Picks depend on them. With a second, smoother price guess our picks still got {A["picks"]["random shortlists, smooth prices"]["model"]["views_vs_most_followed"]}× the most followed.</li>
<li><b>Simulated early reading.</b> We have one view count per post, so in the envelope post 1’s final count stands in for its first reading. In our tests we blurred it at three levels, with the same conclusion.</li>
</ul></div><div><ul>
<li><b>The Auditor misses quiet cheating:</b> followers bought slowly or long ago, and views bought together with likes. We designed the planted fakes ourselves, so the December 2018 event is the stronger evidence, with small numbers.</li>
<li><b>Overlap.</b> The replayed plans share creators, so {wins(RF)} of {RF["all"]["plans"]} is less certain than it looks. We also adjusted the Scout’s 1% rule after seeing March replays. The final exam came after that.</li>
<li><b>Coverage.</b> Channels with plain English titles are under-represented. Bengali, Kannada and Punjabi rarely have enough creators for a plan.</li>
<li><b>The harder language-model round,</b> with worked examples, has not been run. The first round used up the free daily allowance.</li>
</ul></div></div>
<p class="src">Data: Ribeiro and West, YouNiverse (ICWSM 2021), CC BY 4.0. Daily views used to judge early readings: Zenodo 14602718, CC BY 4.0. Purge of December 2018: 9to5Google and Tubefilter. Fonts: Khand, Mukta, Kalam (OFL).</p>
</section>
</body></html>"""

if __name__ == "__main__":
    here = os.path.join(ROOT, "report")
    open(os.path.join(here, "report.html"), "w").write(HTML)
    chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    pdf = os.path.join(here, "On the Table - report.pdf")
    subprocess.run([os.environ.get("CHROME", chrome), "--headless=new", "--no-pdf-header-footer", "--virtual-time-budget=4000", f"--print-to-pdf={pdf}", "file://" + os.path.join(here, "report.html").replace(" ", "%20")], check=True, stderr=subprocess.DEVNULL)
    print("written", pdf)
