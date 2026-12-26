// The planner: exact best plan over whole posts, inside the browser.
// Same method as best_plan in pipeline/train_model.py, plus the manager's own calls
// and a small preference for leaving the plan as it is.

export const UNIT = 4000; // every assumed price is a multiple of this

/**
 * people:  [{ value, cost, min, max, own, main }]
 *          own = the manager asked for these min posts, so the share limit is waived for them
 *          main = this creator is of the kind the goal is mainly about
 * rules:   { maxPosts, maxShare, minCreators, maxCreators?, needMain? }   needMain = at least one main creator
 * keep:    posts per person in the current plan, or null
 * stay:    views each unchanged person is worth keeping still for
 * Returns { posts, views } or null when no plan fits the rules.
 */
export function solve(people, budget, rules, keep = null, stay = 0) {
  const B = Math.floor(budget / UNIT), W = B + 1, capped = rules.maxCreators !== undefined, F = rules.needMain ? 2 : 1;
  const K = capped ? rules.maxCreators : rules.minCreators;   // counts creators up to K; without a cap, K means "K or more"
  const row = (k, f) => (k * F + f) * W;                      // f = 1 once a main creator is in
  let best = new Float64Array((K + 1) * F * W).fill(-Infinity);
  best.fill(0, 0, W);
  const steps = [];
  people.forEach((p, i) => {
    const next = new Float64Array(best.length).fill(-Infinity), how = new Int8Array(best.length).fill(-1);
    const top = p.max ?? rules.maxPosts;
    for (let n = p.min ?? 0; n <= top; n++) {
      const price = n * p.cost, u = Math.floor(price / UNIT);
      if (u > B || (price > rules.maxShare * budget && !(p.own && n <= (p.min ?? 0)))) break;
      const gain = n * p.value + (keep && keep[i] === n ? stay : 0);
      for (let k = 0; k <= K; k++) {
        // with n > 0 the count of creators goes up by one, but stops at the minimum we need
        const froms = n === 0 ? [k] : k === K && !capped ? [K - 1, K] : k ? [k - 1] : [];
        for (const from of froms) for (let f = 0; f < F; f++) {
          const g = F === 2 && n > 0 && p.main ? 1 : f, a = row(from, f), b = row(k, g), code = n * 4 + (from === k ? 2 : 0) + f;
          for (let x = u; x < W; x++) {
            const v = best[a + x - u] + gain;
            if (v > next[b + x]) { next[b + x] = v; how[b + x] = code; }
          }
        }
      }
    }
    steps.push(how);
    best = next;
  });
  let x = 0, k = K, f = F - 1;
  for (let q = rules.minCreators; q <= K; q++) for (let j = 0; j < W; j++) if (best[row(q, f) + j] > best[row(k, f) + x]) { k = q; x = j; }
  if (best[row(k, f) + x] === -Infinity) return null;
  const posts = new Array(people.length).fill(0);
  let views = 0;
  for (let i = people.length - 1; i >= 0; i--) {
    const h = steps[i][row(k, f) + x], n = h >> 2;
    posts[i] = n;
    views += n * people[i].value;
    x -= Math.floor((n * people[i].cost) / UNIT);
    if (!(h & 2)) k -= 1;
    f = h & 1;
  }
  return { posts, views };
}

/** Best use of some money in the second round, if a creator's held posts are not released. */
function otherUse(people, room, posts, money) {
  const B = Math.floor(money / UNIT);
  let best = new Float64Array(B + 1);
  people.forEach((p, i) => {
    const next = best.slice();
    for (let n = 1; n <= posts[i]; n++) {
      const u = (n * p.cost) / UNIT;
      if (n * p.cost > room[i] || u > B) break;
      for (let x = u; x <= B; x++) next[x] = Math.max(next[x], best[x - u] + n * p.value);
    }
    best = next;
  });
  return best[B];
}

/**
 * The mark post 1 must reach before a creator's held posts are paid, as a share of the forecast.
 * 0 = no first post is weak enough to change the plan. null = nothing is held.
 */
export function passMarks(posts, people, budget, rules, lesson) {
  const x = lesson.post1.map(Math.log10), y = lesson.post2.map(Math.log10);
  return posts.map((n, i) => {
    if (n < 2) return null;
    const most = posts.map((q, j) => (j === i ? 0 : Math.min(2, rules.maxPosts - q)));
    const room = posts.map((q, j) => rules.maxShare * budget - q * people[j].cost);
    const other = otherUse(people, room, most, (n - 1) * people[i].cost);
    const need = Math.log10(Math.max(other, 1e-9) / ((n - 1) * people[i].value));
    if (need <= y[0]) return 0;
    if (need > y[y.length - 1]) return Infinity;
    let j = 1;
    while (j < y.length - 1 && y[j] < need) j++;
    const t = y[j] === y[j - 1] ? 0 : (need - y[j - 1]) / (y[j] - y[j - 1]);
    return 10 ** (x[j - 1] + t * (x[j] - x[j - 1]));
  });
}

/** What it costs to put someone on the table, and the forecast at which they would earn a place. */
export function whyNot(i, people, budget, rules, base, most = rules.maxPosts) {
  let cheapest = null, needed = Infinity;
  for (let n = 1; n <= most; n++) {
    const forced = people.map((p, j) => (j === i ? { ...p, min: n, max: n, own: n === 1 } : p));
    const s = solve(forced, budget, rules);
    if (!s) break;
    if (!cheapest || s.views > cheapest.views) cheapest = s;
    // our own call may break the share limit once; earning a place may not
    if (n * people[i].cost <= rules.maxShare * budget) needed = Math.min(needed, (base - (s.views - n * people[i].value)) / n);
  }
  return cheapest && { cost: base - cheapest.views, posts: cheapest.posts, needed };
}
