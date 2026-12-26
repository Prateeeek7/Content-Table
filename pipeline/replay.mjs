// Replays the website's own plans against what really happened: every subject, four budgets.
// Uses the same code as the page, so this tests the product and not only the model.
// Also takes each agent out in turn, to see what it was worth.
// Usage, from the project folder: node pipeline/replay.mjs <results.json> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { Desk } from "../site/desk.js";
import { Later } from "../site/later.js";

const [, , from, to] = process.argv, load = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const data = load("../site/data/creators.json"), results = JSON.parse(readFileSync(from));
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };
const round = (x, d = 3) => (x === null ? null : +x.toFixed(d)), budgets = [400000, 600000, 1000000, 1400000];
/** Typical views: every post counted at its creator's median later post, so that one lucky video cannot decide. */
const typical = (later, posts) => posts.reduce((a, p) => a + (results.rows[later.desk.creators[p.i].row][3] ?? 0), 0);

const runs = [];
for (const [subject] of data.subjects) for (const budget of budgets) {
  const desk = new Desk(data), goal = { title: subject, groups: [{ subjects: [subject] }], avoid: ["adult content"], languages: [], size: "any" };
  if (!desk.open(goal, budget)) continue;
  const later = new Later(desk, results), advised = later.tally(), planned = later.tally("planned"), famous = later.famous(), move = later.second();
  const other = change => { const d = new Desk(data); d.open(goal, budget); d.go({ ...d.state, ...change(d) }, { from: null }); const l = new Later(d, results); return { plan: d.plan, posts: l.tally("planned").posts, l }; };
  const noScout = other(() => ({ scout: false })), noAuditor = other(d => ({ trust: d.plan.who.filter(i => d.creators[i].check.length) }));
  const same = (a, b) => JSON.stringify(a.posts) === JSON.stringify(b.posts), mine = typical(later, planned.posts);
  runs.push({ subject, budget, vsFamous: mine / typical(later, famous.posts), sumVsFamous: planned.real / famous.real, advisedVsPlanned: advised.real / planned.real, moved: move.free > 0, saved: move.saved,
    realVsExpected: planned.real / planned.expected, seen: planned.seen, inside: planned.inside, posts: planned.posts.length,
    scoutChanged: !same(noScout.plan, desk.plan), withoutScout: typical(noScout.l, noScout.posts) / mine, auditorChanged: !same(noAuditor.plan, desk.plan), withoutAuditor: typical(noAuditor.l, noAuditor.posts) / mine });
}
const part = (a, f) => round(a.filter(f).length / a.length), of = (a, k) => a.map(r => r[k]).filter(Number.isFinite), sum = (a, k) => a.reduce((s, r) => s + r[k], 0);
const by = f => { const a = runs.filter(f), aud = a.filter(r => r.auditorChanged), sc = a.filter(r => r.scoutChanged), mv = a.filter(r => r.moved); return {
  plans: a.length, subjects: new Set(a.map(r => r.subject)).size,
  typical_views_vs_most_followed: round(median(of(a, "vsFamous")), 2), beats_most_followed: part(a, r => r.vsFamous > 1),
  counted_views_vs_most_followed: round(median(of(a, "sumVsFamous")), 2), beats_most_followed_counted: part(a, r => r.sumVsFamous > 1),
  counted_views_vs_forecast: round(median(of(a, "realVsExpected")), 2), posts_inside_range: round(sum(a, "inside") / sum(a, "seen")),
  held_money_moved_in: mv.length, moved_vs_paid_as_planned: round(median(of(mv, "advisedVsPlanned")), 3), moving_helped_in: mv.filter(r => r.advisedVsPlanned > 1).length,
  auditor_changed: aud.length, views_without_auditor: round(median(of(aud, "withoutAuditor")), 3), scout_changed: sc.length, views_without_scout: round(median(of(sc, "withoutScout")), 3) }; };
const out = { today: data.today, results: from.split("/").at(-1), all: by(() => true), by_budget: Object.fromEntries(budgets.map(b => [b, by(r => r.budget === b)])), at_10_lakh: runs.filter(r => r.budget === 1000000).map(r => [r.subject, round(r.vsFamous, 2), round(r.sumVsFamous, 2)]) };
writeFileSync(to, JSON.stringify(out, null, 1));
writeFileSync(new URL("../site/data/replay.json", import.meta.url), JSON.stringify({ plans: runs.length, wins: runs.filter(r => r.sumVsFamous > 1).length }));   // for the page
console.log(out.all, out.by_budget[1000000], out.at_10_lakh.map(r => r.join(" ")).join(" | "));
