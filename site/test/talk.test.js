import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Desk } from "../desk.js";
import { listen, readGoal } from "../listen.js";
import { act, facts, fill, goalFrom, openGoal, openPoint, trustworthy } from "../talk.js";
import { advice, risk } from "../text.js";
import { findMoney } from "../money.js";

const load = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const data = load("../data/creators.json"), saved = load("../data/readings.json");
const start = (k = 0, budget = findMoney(saved[k].words)) => { const d = new Desk(data); assert.ok(d.open(goalFrom(saved[k].reading, saved[k].words, data), budget)); return d; };
const flat = say => say.map(s => s.map(x => x.v ?? x).join("")).join(" ");
const tell = (d, s, open = null) => { const todo = listen(s, { ids: d.creators.map(c => c.id), open: open === null ? null : d.creators[open].id }); assert.ok(todo, `not understood at once: ${s}`); return act(d, todo, { open }); };
const on = d => d.plan.who.filter(i => d.posts(i)), id = (d, i) => d.creators[i].id;

/** What must hold for every plan, whatever was said. */
function sound(d, what) {
  const { state: w, plan: p } = d, r = d.rules(), spent = on(d).reduce((a, i) => a + d.posts(i) * d.creators[i].price, 0), n = on(d).length;
  assert.ok(spent <= w.budget && spent === p.spent && p.now + p.held === p.spent, what + ": money");
  assert.ok(n >= r.minCreators && n <= (r.maxCreators ?? 99), what + ": number of creators");
  on(d).forEach(i => { const c = w.calls[i], own = c === "in" ? 1 : typeof c === "number" ? c : 0; assert.ok(d.posts(i) * d.creators[i].price <= r.maxShare * w.budget + 1e-6 || d.posts(i) === own, what + ": too much on one"); assert.ok(d.posts(i) <= r.maxPosts || d.posts(i) === own, what + ": posts"); });
  Object.entries(w.calls).forEach(([i, c]) => assert.ok(c === "out" ? !d.posts(i) : c === "in" ? d.posts(i) > 0 : d.posts(i) === c, what + ": the manager's call was ignored"));
  const views = on(d).reduce((a, i) => a + d.posts(i) * d.value(i), 0);
  assert.ok(Math.abs(views - p.views) < 1e-6 * views, what + ": views do not add up");
}
const clean = (say, what) => { const t = flat(say); assert.ok(t.length > 5 && !/undefined|NaN|Infinity|null|\[object|\{|\}| ,| \.|\. \./.test(t), `${what} -> ${t}`); return t; };

test("the two requests in the brief", () => {
  const d = start(), views = d.plan.views;
  const out = d.plan.who.filter(i => !d.posts(i)).sort((a, b) => d.creators[b].followers - d.creators[a].followers)[0];
  const why = tell(d, `Why not ${id(d, out)}?`);
  assert.match(clean(why.say, "why not"), /would cost about .+ views/); assert.ok(why.lift.length && !why.changed && d.plan.views === views);
  const cut = tell(d, "Cut the budget to ₹ 6,00,000");
  assert.equal(d.state.budget, 600000); assert.ok(cut.changed && d.plan.views < views); sound(d, "cut");
  tell(d, "undo"); assert.equal(d.plan.views, views);
});

test("every kind of change does what it says", () => {
  const d = start(), k = n => d.subjects.indexOf(n), a = on(d)[0], b = d.plan.who.find(i => !d.posts(i) && d.creators[i].price <= 40000);
  const step = (s, holds) => { const r = tell(d, s); clean(r.say, s); assert.ok(r.changed, `${s} -> ${flat(r.say)}`); sound(d, s); assert.ok(holds(), `${s} -> ${flat(r.say)}`); tell(d, "undo"); assert.ok(!d.changed); };
  step(`remove ${id(d, a)}`, () => !d.posts(a));
  step(`add ${id(d, b)}`, () => d.posts(b) > 0);
  step(`2 posts for ${id(d, b)}`, () => d.posts(b) === 2);
  step("no beauty creators", () => on(d).every(i => !(d.creators[i].about[k("beauty and skin")] >= .3)));
  step("only food creators", () => on(d).every(i => d.is(i, ["food"])));
  step("add a food creator", () => on(d).some(i => d.creators[i].about[k("food")] >= .3));
  step("only small creators", () => on(d).every(i => d.creators[i].followers < 250000));
  step("no celebrities", () => on(d).every(i => d.creators[i].followers < 1000000));
  step("only Hindi channels", () => on(d).every(i => d.rows[[...d.at].find(x => x[1] === i)[0]].speaks.includes(data.languages.indexOf("Hindi"))));
  step("only 5 creators", () => on(d).length === 5);
  step("at least 14 creators", () => on(d).length >= 14);
  step("1 post each", () => on(d).every(i => d.posts(i) === 1));
  step("no more than 1 lakh on one creator", () => on(d).every(i => d.posts(i) * d.creators[i].price <= 100000));
  step("make the plan safer", () => on(d).every(i => d.posts(i) * d.creators[i].price <= .211 * d.state.budget));
  step("cut the budget by 20%", () => d.state.budget === 800000);
  step("cut to 6 lakh and remove " + id(d, a), () => d.state.budget === 600000 && !d.posts(a));
});

test("what cannot be done is explained, and nothing changes", () => {
  const d = start(), plan = d.plan, big = d.plan.who.filter(i => d.creators[i].price === 300000).slice(0, 4);
  for (const s of ["2 crore", "cut to 20k", "cut to 5000", "9 posts for " + id(d, on(d)[0]), "only 40 creators", `add ${big.map(i => id(d, i)).join(", ")}`]) {
    const r = tell(d, s); clean(r.say, s); assert.ok(!r.changed && d.plan === plan && !d.past.length, `${s} -> ${flat(r.say)}`);
  }
  assert.match(flat(act(d, [{ action: "why", names: [], kinds: [], languages: [], how: null, amount: null }]).say), /Which creator/);
  assert.match(flat(act(d, [{ action: "take_off", names: ["Beauty 999"], kinds: [], languages: [], how: null, amount: null }]).say), /do not see Beauty 999/);
});

test("the plan is the best mix: nobody on the shortlist can be added for a gain, unless a limit is waived", () => {
  for (const [k, b] of [[0, 1000000], [0, 750000], [1, 600000], [2, 1200000]]) {
    const d = start(k); d.go({ ...d.state, budget: b }); const best = d.best(), limit = d.rules().maxShare * b;
    assert.ok(d.plan.views > .985 * best, `${d.plan.views} against ${best}`);
    d.plan.who.filter(i => !d.posts(i) && d.creators[i].price <= limit).forEach(i => { const w = d.adding(i, undefined, best); assert.ok(!w || w.cost >= -1e-6 * best, id(d, i)); });
  }
});

test("what the manager types is kept to the rupee", () => {
  const d = start(); tell(d, "make it 7.5 lakh"); assert.equal(d.state.budget, 750000); sound(d, "7.5 lakh");
  tell(d, "cut to 6,33,333"); assert.equal(d.state.budget, 633333); sound(d, "633333");
});

test("same words, same plan; and the stated difference is the real one", () => {
  const a = start(), b = start();
  for (const s of ["cut to 7 lakh", "only small creators", "add a food creator"]) { tell(a, s); tell(b, s); assert.deepEqual(a.plan.posts, b.plan.posts); }
  const d = start(), was = d.plan.views, t = flat(tell(d, "cut to 5 lakh").say), said = findMoney(t.match(/gives up about (.+?) views/)[1]);
  assert.ok(Math.abs(said - (was - d.plan.views)) < .06 * said, t);
});

test("long random conversations never break a promise", () => {
  let seed = 11, impossible = 0, changed = 0;
  const rnd = n => (seed = (seed * 16807) % 2147483647) % n, kinds = ["beauty", "food", "gaming", "travel", "tech", "comedy", "fitness", "music", "college", "politics"];
  for (let g = 0; g < 9; g++) {
    const d = start(g % 3);
    for (let t = 0; t < 14; t++) {
      const who = () => id(d, rnd(d.creators.length)), kind = () => kinds[rnd(kinds.length)];
      const lines = [() => `why not ${who()}?`, () => `add ${who()}`, () => `remove ${who()}`, () => `${1 + rnd(3)} posts for ${who()}`, () => `no ${kind()} creators`, () => `add a ${kind()} creator`, () => `only ${kind()} creators`, () => `cut to ${2 + rnd(12)} lakh`, () => `what if we had ${3 + rnd(12)} lakh`, () => "make the plan safer",
        () => "only small creators", () => `only ${3 + rnd(9)} creators`, () => `${1 + rnd(3)} posts each`, () => "undo", () => "why this plan", () => "what could go wrong", () => "what did I give up", () => "who are you unsure about", () => "which topics are growing", () => "why hold money", () => `compare ${who()} and ${who()}`, () => `is ${who()} fake`, () => "start over", () => "more creators", () => "only Hindi channels"];
      const s = lines[rnd(lines.length)](), before = d.plan, r = tell(d, s);
      clean(r.say, s); sound(d, s); clean(advice(d, d.plan), "advice after " + s); clean([risk(d, d.plan)], "risk after " + s);
      if (!r.changed) { assert.equal(d.plan, before, s + " changed the plan without saying so"); impossible++; } else changed++;
    }
  }
  assert.ok(changed > 30 && impossible > 30, `${changed} changes, ${impossible} answers`);
});

test("the language model cannot slip in a figure, a creator or an amount of its own", () => {
  const d = start(), views = facts(d).gaps.views.v;
  assert.ok(flat([fill(d, "The plan should bring {views} views.")]).includes(views));
  for (const bad of ["It brings 5 lakh views.", "About half of it.", "Twice as good.", "₹ is fine.", "It is {nothing}.", "A ten percent rise.", "All creators are verified.", "This is guaranteed to work.", "See {views"]) assert.equal(fill(d, bad), null, bad);
  assert.equal(flat([fill(d, "We do not know that. It brings 5 lakh views.")]), "We do not know that.");
  const [a, b] = on(d), { gaps } = facts(d), of = i => Object.entries(gaps).find(([, g]) => g.who === i && /₹/.test(g.v));
  assert.ok(fill(d, `${id(d, a)} costs {${of(a)[0]}}.`), "own figure"); assert.equal(fill(d, `${id(d, b)} costs {${of(a)[0]}}.`), null, "someone else's figure");
  assert.ok(fill(d, `The plan should bring ${views} views.`), "a figure copied from the facts"); assert.equal(fill(d, `It costs {${of(a)[0]}}.`), null, "whose figure?");
  assert.ok(flat([fill(d, `${id(d, a)} is on the table. They cost {${of(a)[0]}}.`)]).includes(of(a)[1].v));
  const ask = (how, amount, words) => trustworthy({ do: [{ action: "budget", how, amount, names: [], kinds: [], languages: [] }] }, words, d)[0];
  assert.equal(ask("to", "7 lakh", "make it a bit less").amount, null);
  assert.equal(ask("to", "₹8,00,000", "aath lakh mein ho jayega?").amount, "800000");
  assert.equal(ask("to", "aath lakh", "aath lakh mein ho jayega?").amount, "aath lakh");
  assert.deepEqual([ask("down", "8 lakh", "bring it down, 8 lakh").how, ask("down", "2 lakh", "bring it down by 2 lakh").how], ["to", "down"]);
  const r = act(d, trustworthy({ do: [{ action: "budget", how: "to", amount: "7 lakh", names: [], kinds: [], languages: [] }] }, "make it cheaper", d));
  assert.ok(!r.changed && /What should the budget be/.test(flat(r.say)));
});

test("the one question is asked only when the money really moves", () => {
  const d = start(), g = d.state.groups, q = { question: "Is it for one thing or another?", assumed: "One", other: "Another" };
  const same = openPoint(d, { ...q, groups: g.map(subjects => ({ subjects })) });
  assert.ok(same && !same.ask && same.moved === 0);
  const far = openPoint(d, { ...q, groups: [{ subjects: ["gaming"] }, { subjects: ["tech"] }] });
  assert.ok(far.ask && far.moved >= .15 * d.plan.budget && far.moved <= d.plan.budget);
  assert.equal(openPoint(d, null), null);
  assert.equal(openPoint(d, { ...q, question: "Is it for 500 people?", groups: [{ subjects: ["gaming"] }] }), null);
});

test("a goal's reading is checked against the sentence", () => {
  const r = { is_goal: true, title: "x", groups: [{ subjects: ["food", "food", "nonsense"] }, { subjects: ["food"] }], avoid: ["food", "politics"], languages: [], size: "not_big", doubt: null };
  const g = goalFrom(r, "millet cookies, 4 lakh", data);
  assert.deepEqual([g.groups, g.size, g.avoid], [[{ subjects: ["food"] }], "any", ["politics"]]);
  assert.equal(goalFrom(r, "millet cookies, bade creators nahi", data).size, "not_big");
  assert.equal(goalFrom({ ...r, is_goal: false }, "hi", data), null);
});

test("a region with too few creators still gets a plan, and is told why", () => {
  const r = { is_goal: true, title: "x", groups: [{ subjects: ["beauty and skin"] }, { subjects: ["study and college"] }], avoid: [], languages: [], size: "small", doubt: null }, d = new Desk(data);
  const g = goalFrom(r, "face wash for students in Kolkata, 4 lakh", data);
  assert.deepEqual(g.languages, ["Bengali"]);
  const dropped = openGoal(d, g, 400000);
  assert.ok(dropped.length === 1 && /Bengali, too few/.test(dropped[0]) && d.plan && !d.state.languages.length); sound(d, "region");
  assert.deepEqual(openGoal(new Desk(data), { ...g, languages: ["Tamil"], size: "any", groups: [{ subjects: ["food"] }] }, 400000), []);
  assert.equal(openGoal(new Desk(data), { ...g, languages: [], size: "any" }, 20000), null);
});

test("goals in Devanagari work without the language model", () => {
  for (const [s, title, kind] of [["हम कॉलेज के छात्रों के लिए फोन ला रहे हैं, दस लाख", "Phone for college students", "tech"], ["किसानों के लिए खाद, 6 लाख", "Fertiliser for farmers", "farming and gardens"], ["शादी के मौसम में मेहंदी, आठ लाख", "Mehndi for weddings", "weddings and mehndi"]]) {
    const r = readGoal(s); assert.equal(r?.title, title, s); assert.equal(r.groups[0].subjects[0], kind, s);
    const d = new Desk(data); assert.ok(openGoal(d, goalFrom(r, s, data), findMoney(s)), s);
  }
});

test("simple goals are still understood without the language model", () => {
  for (const [s, first] of [["We are launching a sunscreen for college students and we have ₹ 10 lakh.", "beauty and skin"], ["new phone for gamers, 5 lakh", "tech"], ["chocolate for kids 3 lakh", "food"]]) {
    const r = readGoal(s); assert.ok(r?.is_goal, s); assert.equal(r.groups[0].subjects[0], first);
    const d = new Desk(data); assert.ok(d.open(goalFrom(r, s, data), findMoney(s)), s); sound(d, s);
  }
  assert.equal(readGoal("hello there"), null);
  const r = readGoal("New face wash for girls in Kolkata colleges");
  assert.equal(r.title, "Face wash for girls in Kolkata colleges"); assert.ok(r.groups.some(g => g.subjects.includes("study and college")));
  assert.equal(readGoal("We are launching a sunscreen for college students and we have ₹ 10 lakh.").title, "Sunscreen for college students");
});

test("who decides when the agents disagree is answered from the plan itself", () => {
  for (const k of saved.keys()) {
    const d = start(k);
    for (const s of ["who decides when your sources disagree?", "Did the Auditor object?", "where do they disagree", "What did Scout say?"]) assert.match(clean(tell(d, s).say, s), /Intel's forecast decides the money.*overrule/s);
  }
});

test("someone too big for the budget is refused for that reason first", () => {
  const d = start(3), i = d.plan.who.find(j => d.creators[j].price > d.rules().maxShare * d.state.budget);
  assert.match(clean(tell(d, `why not ${id(d, i)}?`).say, "too big"), /% of your budget\. I put at most 35%/);
});

test("the proof answer includes the final exam, also where it fell short", () => {
  const d = start(0); d.data.final = JSON.parse(readFileSync(new URL("../data/final.json", import.meta.url)));
  assert.match(clean(tell(d, "can I trust this?").say, "proof"), /77% landed inside the range, a little under the 80%.*84 of 88/);
  delete d.data.final;
});
