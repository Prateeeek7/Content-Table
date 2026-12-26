import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Desk } from "../desk.js";
import { act, goalFrom, openGoal } from "../talk.js";
import { findMoney } from "../money.js";
import { marks, views, voices } from "../voices.js";
import { Later, fingerprint, lesson, letter } from "../later.js";
import { duel, finalPad, firstPad, firstTable, happened, orderText, sealedPad } from "../after.js";

const load = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const raw = readFileSync(new URL("../data/results.json", import.meta.url)), data = load("../data/creators.json"), results = JSON.parse(raw), saved = load("../data/readings.json");
const flat = say => say.map(s => s.map(x => x.v ?? x).join("")).join(" ");
/** Every subject at four budgets, plus the examples on the opening page. */
function* desks() {
  for (const x of saved) { const d = new Desk(data); openGoal(d, goalFrom(x.reading, x.words, data), findMoney(x.words)); yield [d, x.words]; }
  for (const [s] of data.subjects) for (const b of [400000, 600000, 1000000, 1500000]) { const d = new Desk(data); if (d.open({ title: s, groups: [{ subjects: [s] }], avoid: ["adult content"], languages: [], size: "any" }, b)) yield [d, `${s} ${b}`]; }
}
const all = [...desks()];

test("the results file is the one whose number was fixed beforehand, one row per creator", async () => {
  assert.equal(await fingerprint(raw), data.sealed.fingerprint);
  assert.equal(results.rows.length, data.creators.length);
  results.rows.forEach(([days, views]) => { assert.equal(days.length, views.length); assert.ok(days.every((d, k) => d > 0 && d <= 56 && (!k || d >= days[k - 1]))); });
});

test("real results never reach the planning data", () => {
  const text = JSON.stringify(data.creators);
  assert.ok(!data.columns.some(c => /real|result|later/.test(c)));
  let hits = 0;
  results.rows.forEach(([, v], i) => { if (v[0] > 1000 && JSON.stringify(data.creators[i]).includes(String(v[0]))) hits++; });
  assert.ok(hits < 15 && text.length > 1000, `${hits} creators carry a number equal to their own result`);   // rounded forecasts can match by chance
});

test("a seal holds for the same plan and breaks for any change", async () => {
  const [d] = all[0], a = await fingerprint(letter(d, "x", "y"));
  assert.match(a, /^[0-9a-f]{64}$/);
  const back = new Desk(data); back.resume(JSON.parse(JSON.stringify(d.save())));
  assert.equal(await fingerprint(letter(back, "x", "y")), a);          // survives a reload
  act(back, [{ action: "budget", names: [], kinds: [], languages: [], how: "to", amount: "9 lakh" }]);
  assert.notEqual(await fingerprint(letter(back, "x", "y")), a);
  assert.notEqual(await fingerprint(letter(d, "x", "z")), a);
});

test("a reload brings back the same names, plan and marks, and changes still work", () => {
  for (const [d, what] of all.slice(0, 40)) {
    act(d, [{ action: "keep_out", names: [], kinds: ["gaming"], languages: [], how: null, amount: null }]);
    const b = new Desk(data); assert.ok(b.resume(JSON.parse(JSON.stringify(d.save()))), what);
    assert.deepEqual(b.creators, d.creators); assert.deepEqual(b.plan, d.plan); assert.deepEqual(voices(b).map(v => v.title), voices(d).map(v => v.title));
    if (d.past.length) d.undo();
  }
});

test("Scout's pick costs at most 1% of the views, and never a doubted creator", () => {
  let picks = 0;
  for (const [d, what] of all) {
    const best = d.work({ ...d.state, scout: false }, null);
    assert.ok(d.plan.views >= .9899 * best.views, what);
    if (!d.plan.scout) { assert.deepEqual(d.plan.posts.filter(Boolean).length, best.posts.filter(Boolean).length, what); continue; }
    picks++;
    const c = d.creators[d.plan.scout.i]; assert.ok(c.topic && !c.check.length && d.posts(d.plan.scout.i) > 0 && !best.posts[d.plan.scout.i], what);
  }
  assert.ok(picks >= 5, `${picks} picks`);
});

test("each disagreement is true, ends with who had the last word, and can be overruled", () => {
  const seen = {};
  for (const [d, what] of all) for (const v of voices(d)) {
    seen[v.title] = (seen[v.title] ?? 0) + 1;
    const t = flat(v.say); assert.ok(!/undefined|NaN|Infinity|null|\[object/.test(t), `${what}: ${t}`);
    assert.ok(/I (count|counted|went|agreed|let)/.test(t), `${what}: nobody decided: ${t}`);
    if (v.act) { const r = act(d, v.act.todo); assert.ok(r.changed, `${what}: ${v.act.label} -> ${flat(r.say)}`); act(d, [{ action: "undo" }]); }
    (v.changed ?? []).forEach(i => assert.equal(marks(d)[i], v.agent));
  }
  assert.ok(Object.keys(seen).length >= 4, JSON.stringify(seen));
});

test("each agent has something to say about every creator", () => {
  const [d] = all[0];
  d.creators.forEach((c, i) => { const v = views(d, i); assert.deepEqual(v.map(x => x[0]), ["Scout", "Intel", "Auditor"]); v.forEach(([, t]) => assert.ok(t.length > 20 && !/undefined|NaN/.test(t))); });
});

test("held money follows the marks fixed beforehand and never exceeds what was held", () => {
  let moved = 0;
  for (const [d, what] of all) {
    const l = new Later(d, results), s = l.second(), r = d.rules();
    assert.ok(s.paid <= d.plan.held && s.saved >= 0, what);
    s.held.forEach(i => { const ok = l.real(i, 0) !== null && l.real(i, 0) >= l.mark(i); assert.equal(!s.fail.includes(i), ok, what); if (!ok) assert.equal(s.posts[i], 0, what); else assert.ok(s.posts[i] >= d.posts(i) - 1, what); });
    s.posts.forEach((n, i) => { const total = n + (d.posts(i) ? 1 : 0); assert.ok(total <= r.maxPosts && (!n || total * d.creators[i].price <= r.maxShare * d.plan.budget + 1e-6 || s.posts[i] === d.posts(i) - 1), what); });
    moved += s.moved.length > 0;
  }
  assert.ok(moved > 3, `${moved}`);
});

test("what a first post teaches: a weak one lowers the next forecast, a strong one raises it", () => {
  assert.ok(lesson(data, .05) < .7 && lesson(data, 20) > 1.2);
  let last = 0; for (let r = .01; r < 100; r *= 1.3) { const f = lesson(data, r); assert.ok(f >= last - 1e-9); last = f; }
});

test("the final sums are the real posts, and the rival table has the same money", () => {
  for (const [d, what] of all) {
    const l = new Later(d, results);
    for (const as of ["advised", "planned"]) {
      const t = l.tally(as), by = t.posts.reduce((a, p) => a + (results.rows[d.creators[p.i].row][1][p.k] ?? 0), 0);
      assert.equal(t.real, by, what); assert.ok(t.spent <= d.plan.budget, what); assert.equal(t.seen + t.missing, t.posts.length, what);
      if (as === "planned") assert.equal(t.spent, d.plan.spent, what);
    }
    const f = l.famous(); assert.ok(f.spent <= d.plan.budget && f.posts.length === new Set(f.posts.map(p => p.i)).size, what);
    const least = Math.min(...f.posts.map(p => d.creators[p.i].followers)), skipped = d.list(d.state).filter(i => !f.posts.some(p => p.i === i) && d.creators[i].followers > least);
    skipped.forEach(i => assert.ok(d.creators[i].price > Math.min(...f.posts.map(p => p.price)) || d.creators[i].price > .35 * d.plan.budget, what));   // passed over only for their price
  }
});

test("every page after approval reads cleanly", () => {
  const scale = () => "", seal = { print: "a".repeat(64) }, T = { x: 0, y: 0, w: 900, h: 600 };
  for (const [d, what] of all) {
    const l = new Later(d, results), parts = [sealedPad(d, seal), orderText(d, "A goal"), firstPad(d, l), firstTable(d, l, T, null, scale), ...["advised", "planned"].flatMap(as => [finalPad(d, l, as, { plan: true, results: true }, { plans: 88, wins: 80 }), duel(d, l, as, 900, 700, false), duel(d, l, as, 360, 0, true)]), happened(d, l, "advised", l.on[0], scale, "final")];
    parts.forEach(h => assert.ok(!/undefined|NaN|Infinity|\[object|>null| null /.test(h), `${what}: ${h.match(/.{60}(undefined|NaN|Infinity|\[object|null).{30}/)?.[0]}`));
    assert.equal(orderText(d, "A goal").split("\n").length, 1 + d.plan.posts.filter(Boolean).length);
  }
});
