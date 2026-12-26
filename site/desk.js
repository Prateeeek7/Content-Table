// The desk: a goal becomes a shortlist, a shortlist becomes a plan, and every change keeps its history.
// No page code here, so all of it can be tested on its own.
import { solve, passMarks, whyNot } from "./planner.js";

const PLACES = { 1: [60], 2: [34, 26], 3: [28, 18, 14] };   // seats on the shortlist for each kind of creator, most important first
const EXTRA = 12;                                           // seats added when the manager asks for another kind
const FITS = .15, MAINLY = .3;                              // share of titles: enough to be suggested, enough to be that kind of creator
const SCOUT = .01;                                          // Trend Scout may bring in one creator whose own topic is growing, for at most 1% of the views
const STAY = .002;                                          // an unchanged creator is worth 0.2% of the plan's views, so plans do not reshuffle for nothing

export class Desk {
  constructor(data) {
    this.data = data;
    this.subjects = data.subjects.map(s => s[0]);
    this.rows = data.creators.map(r => Object.fromEntries(data.columns.map((k, j) => [k, r[j]])));
  }

  /** Start with a goal: { title, groups: [{ role, subjects }], avoid, languages, size }. Returns the plan, or null. */
  open(reading, budget) {
    this.reading = reading;
    this.creators = []; this.at = new Map(); this.count = {}; this.lists = new Map(); this.known = new Map(); this.past = [];
    this.before = null; this.plan = null; this.nearest = []; this.nearFor = null;
    const [min, max] = SIZES[reading.size] ?? SIZES.any;
    this.state = this.first = { budget, calls: {}, trust: [], groups: reading.groups.map(g => g.subjects), extra: [], avoid: reading.avoid, languages: reading.languages, min, max, rules: {} };
    this.plan = this.work(this.state, null);
    return this.plan;
  }

  /** Everything needed to put the desk back as it was after a reload, and putting it back. */
  save() {
    const p = this.plan, marks = Object.fromEntries(Object.entries(p.marks).map(([i, m]) => [i, m === Infinity ? "never" : m]));
    return { reading: this.reading, seats: this.creators.map(c => [c.row, this.subjects.indexOf(c.subject)]), first: this.first, state: this.state, plan: { ...p, marks } };
  }
  resume(s) {
    if (!this.open(s.reading, s.first.budget)) return null;
    this.creators = []; this.at.clear(); this.count = {}; this.lists.clear(); this.known.clear();
    s.seats.forEach(([row, k]) => this.add(row, k));                  // same order, so every name stays the same
    this.first = s.first; this.state = s.state;
    this.plan = { ...s.plan, marks: Object.fromEntries(Object.entries(s.plan.marks).map(([i, m]) => [i, m === "never" ? Infinity : m])) };
    this.known.set(JSON.stringify(this.state), this.plan);
    return this.plan;
  }

  /** Who is considered: the closest fits to each kind of creator asked for. Forecasts play no part. */
  list(w) {
    const key = JSON.stringify([w.groups, w.extra, w.avoid, w.languages, w.min, w.max]);
    if (this.lists.has(key)) return this.lists.get(key);
    const number = names => names.map(n => this.subjects.indexOf(n)), rough = w.avoid.map(n => this.data.rough.indexOf(n)).filter(k => k >= 0), not = number(w.avoid).filter(k => k >= 0);
    const speak = w.languages.map(n => this.data.languages.indexOf(n));
    const ok = r => !rough.some(k => k in r.rough) && !not.some(k => r.about[k] >= MAINLY || this.main(r) === k) && (!speak.length || speak.some(k => r.speaks.includes(k))) && (w.min === null || r.followers >= w.min) && (w.max === null || r.followers < w.max);
    const best = (r, kinds) => kinds.reduce((a, k) => ((r.about[k] ?? 0) > (r.about[a] ?? 0) ? k : a), kinds[0]);
    const free = this.rows.map((r, i) => i).filter(i => ok(this.rows[i])), taken = new Map();
    const seat = (kinds, n) => {
      const fit = free.filter(i => !taken.has(i)).map(i => [i, best(this.rows[i], kinds)]).filter(([i, k]) => { const s = this.rows[i].about[k] ?? 0; return s >= MAINLY || (s >= FITS && this.main(this.rows[i]) === k); }).sort((a, b) => this.rows[b[0]].about[b[1]] - this.rows[a[0]].about[a[1]]);
      fit.slice(0, n).forEach(([i, k]) => taken.set(i, k));
      return n - Math.min(n, fit.length);
    };
    const groups = w.groups.map(number), places = PLACES[Math.min(3, groups.length)] ?? [];
    let spare = 0;
    groups.slice(0, 3).forEach((g, j) => { spare += seat(g, places[j]); });
    groups.slice(0, 3).forEach(g => { if (spare) spare = seat(g, spare); });
    number(w.extra).forEach(k => seat([k], EXTRA));
    const found = [...taken].sort((a, b) => a[0] - b[0]).map(([row, k]) => this.add(row, k)).sort((a, b) => a - b);   // rows are in random order, so numbers carry no ranking
    this.lists.set(key, found);
    return found;
  }

  main(r) { return +Object.keys(r.about).reduce((a, k) => (r.about[k] > r.about[a] ? k : a)); }

  /** Is this creator one of these kinds, whatever name they go by? */
  is(i, kinds) { const c = this.creators[i]; return kinds.some(n => c.subject === n || c.about[this.subjects.indexOf(n)] >= MAINLY); }

  /** Give a creator a neutral label the first time they appear; they keep it for the whole goal. */
  add(row, k) {
    if (!this.at.has(row)) {
      const r = this.rows[row], label = this.data.subjects[k][1], n = (this.count[label] = (this.count[label] ?? 0) + 1);
      this.at.set(row, this.creators.length);
      this.creators.push({ row, id: `${label} ${String(n).padStart(2, "0")}`, subject: this.subjects[k], share: r.about[k], followers: r.followers, price: r.price, views: r.views, low: r.low, high: r.high, usual: r.usual, check: r.check, topic: r.topic && { name: r.topic[0], chance: r.topic[1] }, about: r.about });
    }
    return this.at.get(row);
  }

  value(i, w = this.state) { const c = this.creators[i]; return c.views * (c.check.length && !w.trust.includes(i) ? this.data.rules.trustWhenOdd : 1); }
  rules(w = this.state) { const { maxEach, ...r } = w.rules; return { ...this.data.rules, ...r, ...(maxEach ? { maxShare: Math.min(1, maxEach / w.budget) } : {}) }; }

  /** Everyone in play and what the manager has already decided about them. */
  crew(w = this.state) {
    const asked = Object.keys(w.calls).map(Number).filter(i => w.calls[i] !== "out"), who = [...new Set([...this.list(w), ...asked])].sort((a, b) => a - b);
    return { who, people: who.map(i => {
      const call = w.calls[i], p = { value: this.value(i, w), cost: this.creators[i].price, main: this.is(i, w.groups[0]) };
      return call === "in" ? { ...p, min: 1, own: true } : call === "out" ? { ...p, max: 0 } : call ? { ...p, min: call, max: call, own: true } : p;
    }) };
  }
  spread(who, posts) { const all = new Array(this.creators.length).fill(0); who.forEach((i, k) => { all[i] = posts[k]; }); return all; }

  /** The best plan for a state. The same state always gives the same plan. */
  work(w, from) {
    const key = JSON.stringify(w);
    if (this.known.has(key)) return this.known.get(key);
    const { who, people } = this.crew(w), rules = this.rules(w);
    const keep = from ? who.map(i => from.posts[i] ?? 0) : null, stay = from ? from.views * STAY : 0;
    // at least one creator of the kind the goal is mainly about, unless that cannot be paid for
    const s = solve(people, w.budget, { ...rules, needMain: true }, keep, stay), main = Boolean(s);
    let t = s ?? solve(people, w.budget, rules, keep, stay), plan = null;
    if (t) {
      const pick = w.scout === false ? null : this.scout(w, who, people, { ...rules, needMain: main }, keep, stay, t, from?.scout?.i);
      if (pick) t = pick.plan;
      const now = t.posts.reduce((a, n, k) => a + (n ? people[k].cost : 0), 0), spent = t.posts.reduce((a, n, k) => a + n * people[k].cost, 0);
      plan = { posts: this.spread(who, t.posts), views: t.views, main, now, spent, held: spent - now, budget: w.budget, marks: {}, who, scout: pick && { i: pick.i, cost: pick.cost } };
      passMarks(t.posts, people, w.budget, rules, this.data.lesson).forEach((m, k) => { plan.marks[who[k]] = m; });
    }
    this.known.set(key, plan);
    return plan;
  }

  /** Scout's one pick: the topic most likely to keep growing, whose owner is not in the best plan and costs little to add. */
  scout(w, who, people, rules, keep, stay, best, last) {
    const chance = i => this.creators[i].topic.chance + (i === last ? 1 : 0);          // last time's pick goes first, so plans do not flicker
    const free = who.map((i, k) => [i, k]).filter(([i, k]) => this.creators[i].topic && !best.posts[k] && !w.calls[i] && !this.creators[i].check.length).sort((a, b) => chance(b[0]) - chance(a[0]) || a[0] - b[0]);
    for (const [i, k] of free) {
      const plan = solve(people.map((p, j) => (j === k ? { ...p, min: 1 } : p)), w.budget, rules, keep, stay);
      if (plan && best.views - plan.views <= SCOUT * best.views) return { i, plan, cost: Math.max(0, best.views - plan.views) };
    }
    return null;
  }

  /** Move to a new state. Returns false, and changes nothing, when no plan fits. */
  go(next, { from = this.plan, remember = true } = {}) {
    const p = this.work(next, from);
    if (!p) return false;
    if (remember) this.past.push({ state: this.state, plan: this.plan });
    this.before = from; this.state = next; this.plan = p;
    return true;
  }
  undo() {
    const p = this.past.pop();
    if (!p) return false;
    this.before = null; this.state = p.state; this.plan = p.plan;
    return true;
  }
  restart() { return this.go(this.first, { from: null }); }
  get changed() { return JSON.stringify(this.state) !== JSON.stringify(this.first); }

  /** Why no plan fits, in one sentence. */
  trouble(w) {
    const { who } = this.crew(w), least = this.rules(w).minCreators, mine = Object.keys(w.calls).filter(i => w.calls[i] !== "out").map(i => this.creators[i].id);
    if (who.filter(i => w.calls[i] !== "out").length < least) return "too few";
    return mine.length ? "calls" : "money";
  }

  posts(i, plan = this.plan) { return plan?.posts[i] ?? 0; }
  /** What the best plan is worth in expected views, ignoring the small preference for staying put. */
  best() { const { people } = this.crew(); return solve(people, this.state.budget, this.now())?.views ?? 0; }
  now() { return { ...this.rules(), needMain: this.plan.main }; }

  /** What adding a creator would cost: { cost, needed, hit: [[index, posts lost, posts left]] } or null when nothing fits. */
  adding(i, most, base = this.best()) {
    const calls = { ...this.state.calls }; if (calls[i] === "out") delete calls[i];
    let { who, people } = this.crew({ ...this.state, calls });
    if (!who.includes(i)) { who = [...who, i]; people = [...people, { value: this.value(i), cost: this.creators[i].price, main: this.is(i, this.state.groups[0]) }]; }
    const w = whyNot(who.indexOf(i), people, this.state.budget, this.now(), base, most);
    if (!w) return null;
    const posts = this.spread(who, w.posts);
    return { ...w, posts, hit: this.plan.posts.map((n, j) => [j, n - posts[j], posts[j]]).filter(([j, d]) => j !== i && d > 0) };
  }
  /** Views lost if a creator on the table is taken off; null when no plan is left without them. */
  losing(i) {
    const { who, people } = this.crew(), s = solve(people.map((p, k) => (who[k] === i ? { ...p, min: 0, max: 0 } : p)), this.state.budget, this.now()) ?? solve(people.map((p, k) => (who[k] === i ? { ...p, min: 0, max: 0 } : p)), this.state.budget, this.rules());
    return s ? Math.max(0, this.best() - s.views) : null;
  }
  /** Those left out, closest to a place first, judged by one post each. Kept until the plan changes. */
  near() {
    if (this.nearFor !== this.plan) {
      const base = this.best();
      this.nearest = this.plan.who.filter(i => !this.posts(i)).map(i => [i, this.adding(i, 1, base)?.cost ?? Infinity]).sort((a, b) => a[1] - b[1]).map(a => a[0]);
      this.nearFor = this.plan;
    }
    return this.nearest;
  }
  /** Money that would be spent differently under another state. */
  moved(a, b) { return this.creators.reduce((sum, c, i) => sum + Math.max(0, this.posts(i, b) - this.posts(i, a)) * c.price, 0); }
}

export const SIZES = { any: [null, null], small: [null, 250000], big: [1000000, null], not_big: [null, 1000000], not_small: [250000, null] };
export const whole = n => Math.round(n);                    // the budget stays exactly what the manager said, to the rupee
