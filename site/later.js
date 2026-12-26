// After the plan is approved: seal it, read the first posts, move the held money, then compare with what really happened.
// No page code here. Results are the creators' ordinary posts, as recorded in autumn 2019; no brand paid for them.
import { solve } from "./planner.js";

/** The approved plan as plain text in a fixed order, so the same plan always has the same fingerprint. */
export function letter(desk, goal, results) {
  const p = desk.plan;
  return JSON.stringify({ goal, date: desk.data.today, budget: p.budget, results, slips: p.who.filter(i => p.posts[i]).map(i => {
    const c = desk.creators[i];
    return { who: c.id, posts: p.posts[i], price: c.price, low: c.low, middle: c.views, high: c.high, counted: desk.value(i), mark: p.marks[i] === null ? null : Number.isFinite(p.marks[i]) ? Math.round(p.marks[i] * c.views) : "forecast" };
  }) });
}
/** SHA-256 as 64 letters and digits, or null where the browser does not offer it. */
export async function fingerprint(text) {
  if (!globalThis.crypto?.subtle) return null;
  const b = await crypto.subtle.digest("SHA-256", typeof text === "string" ? new TextEncoder().encode(text) : text);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

/** What a creator's first post teaches about their next: the forecast is multiplied by this. Learned from older pairs of posts. */
export function lesson(data, ratio) {
  const x = data.lesson.post1.map(Math.log10), y = data.lesson.post2.map(Math.log10), r = Math.log10(Math.max(ratio, 1e-6));
  if (r <= x[0]) return 10 ** y[0];
  for (let j = 1; j < x.length; j++) if (r <= x[j]) return 10 ** (y[j - 1] + ((r - x[j - 1]) / (x[j] - x[j - 1] || 1)) * (y[j] - y[j - 1]));
  return 10 ** y[y.length - 1];
}

export class Later {
  constructor(desk, results) { this.desk = desk; this.results = results; this.plan = desk.plan; this.on = this.plan.who.filter(i => this.plan.posts[i]); }

  /** Real views of post k (0, 1, 2), or null when there was no such post. */
  real(i, k) { return this.results.rows[this.desk.creators[i].row][1][k] ?? null; }
  day(i, k) { return this.results.rows[this.desk.creators[i].row][0][k] ?? null; }

  /** The mark that was fixed before the first post, in views. */
  mark(i) { const m = this.plan.marks[i], c = this.desk.creators[i]; return m === null || m === undefined ? null : Number.isFinite(m) ? m * c.views : c.views; }
  passed(i) { const v = this.real(i, 0), m = this.mark(i); return m === null ? null : v !== null && v >= m; }

  /** The forecast for the next post, once the first one is in. */
  updated(i) {
    const v = this.plan.posts[i] ? this.real(i, 0) : null;
    return this.desk.value(i) * (v === null ? 1 : lesson(this.desk.data, v / this.desk.creators[i].views));
  }

  /** Where the held money goes. By the marks: a creator under theirs is not paid again, and that money goes to its best other use. */
  second() {
    if (this.round2) return this.round2;
    const { desk, plan } = this, rules = desk.rules(), held = this.on.filter(i => plan.posts[i] > 1), fail = held.filter(i => !this.passed(i));
    const posts = new Array(desk.creators.length).fill(0);
    held.filter(i => !fail.includes(i)).forEach(i => { posts[i] = plan.posts[i] - 1; });
    const free = fail.reduce((a, i) => a + (plan.posts[i] - 1) * desk.creators[i].price, 0), moved = [];
    if (free) {
      const who = plan.who.filter(i => !fail.includes(i) && desk.state.calls[i] !== "out");
      const people = who.map(i => {
        const c = desk.creators[i], had = (plan.posts[i] ? 1 : 0) + posts[i], call = desk.state.calls[i], fixed = typeof call === "number";
        const room = Math.floor((rules.maxShare * plan.budget - had * c.price) / c.price + 1e-9);
        return { value: this.updated(i), cost: c.price, max: fixed ? 0 : Math.max(0, Math.min(2 - posts[i], rules.maxPosts - had, room)) };
      });
      const s = solve(people, free, { maxPosts: 2, maxShare: 1, minCreators: 0 });
      who.forEach((i, k) => { if (s?.posts[k]) { posts[i] += s.posts[k]; moved.push([i, s.posts[k]]); } });
    }
    const paid = posts.reduce((a, n, i) => a + n * desk.creators[i].price, 0);
    return (this.round2 = { posts, held, fail, moved, free, paid, saved: plan.held - paid });
  }

  /** Every post of the campaign with its forecast and its real result. as = "advised", or "planned" to pay the held slips whatever post 1 did. */
  tally(as = "advised") {
    const { desk, plan } = this, next = as === "advised" ? this.second().posts : plan.posts.map(n => Math.max(0, n - 1)), all = [];
    desk.creators.forEach((c, i) => {
      if (plan.posts[i]) all.push(this.one(i, 0));
      for (let k = 1; k <= (next[i] ?? 0); k++) all.push(this.one(i, k));
    });
    return this.sum(all);
  }
  one(i, k) { const c = this.desk.creators[i], real = this.real(i, k); return { i, k, real, expected: this.desk.value(i), low: c.low, high: c.high, price: c.price, inside: real === null ? null : real >= c.low && real <= c.high }; }
  sum(all) {
    const seen = all.filter(p => p.real !== null), add = f => seen.reduce((a, p) => a + f(p), 0);
    return { posts: all, seen: seen.length, missing: all.length - seen.length, real: add(p => p.real), expected: add(p => p.expected), inside: seen.filter(p => p.inside).length, spent: all.reduce((a, p) => a + p.price, 0) };
  }

  /** The same money on the most followed creators who fit the goal, one post each. */
  famous() {
    const { desk, plan } = this, rules = desk.data.rules, all = [];
    let left = plan.budget;
    [...desk.list(desk.state)].sort((a, b) => desk.creators[b].followers - desk.creators[a].followers || a - b).forEach(i => {
      const p = desk.creators[i].price;
      if (p <= Math.min(left, rules.maxShare * plan.budget)) { left -= p; all.push(this.one(i, 0)); }
    });
    return this.sum(all);
  }
}
