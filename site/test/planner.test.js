import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { solve, passMarks, whyNot, UNIT } from "../planner.js";
import { tile, cut, arrange, room } from "../layout.js";
import { Desk } from "../desk.js";

const load = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const cases = load("./cases.json"), site = load("../data/creators.json"), rules = site.rules, goals = load("../data/readings.json").map(r => r.reading);
const people = c => c.value.map((v, i) => ({ value: v, cost: c.cost[i] }));
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function check(posts, who, budget) {
  const money = posts.reduce((a, n, i) => a + n * who[i].cost, 0);
  assert.ok(money <= budget && posts.filter(Boolean).length >= rules.minCreators);
  posts.forEach((n, i) => assert.ok(n <= rules.maxPosts && (n * who[i].cost <= rules.maxShare * budget || (who[i].own && n <= who[i].min))));
}

test("same answers as the tested Python planner on 120 shortlists", () => {
  for (const c of cases) {
    const s = solve(people(c), c.budget, rules);
    check(s.posts, people(c), c.budget);
    assert.ok(Math.abs(s.views - c.views) < 1e-6 * c.views, `${s.views} against ${c.views}`);
  }
});

test("same pass marks for held money as the tested Python rule", () => {
  let n = 0;
  for (const c of cases) passMarks(c.posts, people(c), c.budget, rules, site.lesson).forEach((m, i) => {
    const want = c.marks[i];
    if (want === null) return assert.equal(m, null);
    n++;
    if (want === "none") assert.equal(m, 0);
    else if (want === "never") assert.equal(m, Infinity);
    else assert.ok(Math.abs(m - want) < .002 * want + 1e-4, `${m} against ${want}`);
  });
  assert.ok(n > 300, `only ${n} marks compared`);
});

test("with the manager's own calls and limits: matches trying every possible plan", () => {
  let none = 0, capped = 0;
  for (let t = 0; t < 240; t++) {
    const budget = [200000, 400000, 600000, 1000000][Math.floor(rnd() * 4)], r = { ...rules, needMain: rnd() < .5 };
    if (rnd() < .5) { r.minCreators = 1 + Math.floor(rnd() * 4); r.maxCreators = r.minCreators + Math.floor(rnd() * 2); capped++; }
    const who = Array.from({ length: 6 }, () => {
      const x = rnd(), own = x < .25, out = x > .9, n = own ? 1 + Math.floor(rnd() * 3) : 0;
      return { value: Math.round(1000 * 10 ** (rnd() * 2)), cost: [12000, 40000, 120000, 300000][Math.floor(rnd() * 4)], min: n, max: out ? 0 : own && rnd() < .5 ? n : 3, own, main: rnd() < .3 };
    });
    const keep = who.map(() => Math.floor(rnd() * 3)), stay = t % 2 ? 2000 : 0, worth = p => p.reduce((a, n, i) => a + n * who[i].value + (n === keep[i] ? stay : 0), 0);
    const fits = p => p.every((n, i) => n >= who[i].min && n <= who[i].max && (n * who[i].cost <= r.maxShare * budget || (who[i].own && n === who[i].min))) && p.filter(Boolean).length >= r.minCreators
      && p.filter(Boolean).length <= (r.maxCreators ?? 6) && p.reduce((a, n, i) => a + n * who[i].cost, 0) <= budget && (!r.needMain || p.some((n, i) => n && who[i].main));
    let top = -1;
    for (let c = 0; c < 4 ** 6; c++) { const p = who.map((_, i) => (c >> (2 * i)) & 3); if (fits(p)) top = Math.max(top, worth(p)); }
    const s = solve(who, budget, r, keep, stay);
    if (top < 0) { none++; assert.equal(s, null); continue; }
    assert.ok(s && fits(s.posts), JSON.stringify([s, who, r, budget]));
    assert.ok(Math.abs(worth(s.posts) - top) < 1e-6 * top, `${worth(s.posts)} against ${top}`);
  }
  assert.ok(none > 5 && none < 160 && capped > 60, `${none} impossible, ${capped} capped`);
});

const opened = (g, budget) => { const d = new Desk(site); assert.ok(d.open(g, budget)); return d; };

test("'why not' is right: just above the needed forecast they get in, just below they do not", () => {
  const d = opened(goals[0], 1000000), { who, people } = d.crew(), r = d.now(), base = solve(people, 1000000, r);
  let tried = 0;
  base.posts.forEach((n, i) => {
    if (n) return;
    const w = whyNot(i, people, 1000000, r, base.views);
    assert.ok(w.cost >= -1e-6 && w.posts[i] > 0);
    const at = f => solve(people.map((p, j) => (j === i ? { ...p, value: w.needed * f } : p)), 1000000, r).posts[i];
    assert.ok(at(1.001) > 0 && at(.999) === 0, d.creators[who[i]].id);
    tried++;
  });
  assert.ok(tried > 40);
});

test("slips tile the table exactly: area is price, nothing overlaps", () => {
  for (let t = 0; t < 200; t++) {
    const items = Array.from({ length: 1 + Math.floor(rnd() * 20) }, () => ({ size: [12000, 40000, 120000, 300000][Math.floor(rnd() * 4)] * (1 + Math.floor(rnd() * 3)) }));
    const box = { x: 3, y: 5, w: 200 + rnd() * 700, h: 200 + rnd() * 600 }, r = tile(items, box), sum = items.reduce((a, b) => a + b.size, 0);
    r.forEach((q, i) => {
      assert.ok(Math.abs(q.w * q.h - (items[i].size / sum) * box.w * box.h) < .01);
      assert.ok(q.x >= box.x - 1e-6 && q.y >= box.y - 1e-6 && q.x + q.w <= box.x + box.w + 1e-6 && q.y + q.h <= box.y + box.h + 1e-6);
      for (let j = 0; j < i; j++) assert.ok(Math.min(q.x + q.w, r[j].x + r[j].w) - Math.max(q.x, r[j].x) < 1e-6 || Math.min(q.y + q.h, r[j].y + r[j].h) - Math.max(q.y, r[j].y) < 1e-6);
    });
    const [a, b] = cut(r[0], .4);
    assert.ok(Math.abs(a.w * a.h - .4 * r[0].w * r[0].h) < .01 && Math.abs(a.w * a.h + b.w * b.h - r[0].w * r[0].h) < .01);
  }
});

test("slips stay readable: no thin strips at any budget, on desktop or phone", () => {
  const worst = { desktop: Infinity, phone: Infinity };
  for (const g of goals) for (let b = 300000; b <= 1200000; b += 60000) {
    const d = opened(g, b), items = d.plan.posts.map((n, i) => ({ size: n * d.creators[i].price, first: 1 / n })).filter(o => o.size).sort((x, y) => y.size - x.size), used = d.plan.spent / b;
    for (const [k, box] of [["desktop", { x: 0, y: 0, w: (820 / 1.2e6) * b * used, h: 740 }], ["phone", { x: 0, y: 0, w: 343, h: (.25 / 343) * b * used }]]) {
      const slips = arrange(items, box).slips.flat();
      assert.ok(Math.abs(slips.reduce((a, q) => a + q.w * q.h, 0) - box.w * box.h) < .01 * box.w);
      worst[k] = Math.min(worst[k], ...slips.map(room));
    }
  }
  console.log("tightest slip, 1 = name and price fit:", worst);
  assert.ok(worst.desktop >= .8 && worst.phone >= .8, JSON.stringify(worst));   // measured in a browser: from .8 up, no name or price is cut off
});

test("every price is in whole units", () => assert.ok(site.creators.every(r => r[site.columns.indexOf("price")] % UNIT === 0)));
