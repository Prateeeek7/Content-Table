// Carries out what the manager asked and answers in a few short sentences.
// Every figure here is worked out from the forecasts, the plan or the manager's own words.
import { SIZES, whole } from "./desk.js";
import { voices } from "./voices.js";
import { rupees, plural, many, topicName, famous, risk, release } from "./text.js";
import { readChange, readCount, readMoney, findMoney, amountsIn } from "./money.js";

const TOP = 10000000, NAMED = 4;
const share = x => (x < .01 ? "under 1%" : Math.round(x * 100) + "%");
const link = (desk, i) => ({ v: desk.creators[i].id, id: i });
export const join = (items, and = "and") => items.flatMap((x, k) => (k === 0 ? [x] : [k === items.length - 1 ? ` ${and} ` : ", ", x]));
const people = (desk, is) => (is.length > NAMED ? [...join(is.slice(0, NAMED - 1).map(i => link(desk, i))).map(x => (x === " and " ? ", " : x)), ` and ${is.length - NAMED + 1} more`] : join(is.map(i => link(desk, i))));
const plain = s => ordinary(s).toLowerCase().normalize("NFC").replace(/[\s,₹.]+/g, "");
const ordinary = s => s.replace(/[\u00a0\u2000-\u200b\u202f]/g, " ").replace(/[\u2010-\u2015]/g, "-");      // the model likes unusual spaces and dashes
const fold = s => ordinary(s).toLowerCase().replace(/[\s-]*0*(\d+)$/, " $1").trim();

/** Keeps only what we can stand behind: creators that exist, and amounts the manager really wrote. */
export function trustworthy(reading, sentence, desk) {
  const ids = new Map(desk.creators.map(c => [fold(c.id), c.id])), said = plain(sentence), money = findMoney(sentence);
  // an amount must be the manager's own words, or mean exactly the same money ("aath lakh" written back as 8,00,000)
  const sums = amountsIn(sentence), part = a => { const n = findMoney(a); return n && sums.length && !sums.includes(n); };       // "a half lakh" out of "seven and a half lakh"
  const amount = a => (!a ? null : part(a) ? (sums.length === 1 ? String(sums[0]) : null) : said.includes(plain(a)) ? a : money !== null && readChange(a)?.money === money ? String(money) : null);
  return (reading.do ?? []).slice(0, 4).map(d => ({ ...d, ...(d.action === "creators" && d.names?.length ? { action: "posts" } : {}),
    // "bring it down, 8 lakh" out of 10 means the new total, not a cut of 8
    how: d.how === "down" && ["budget", "what_if"].includes(d.action) && money !== null && money >= desk.state.budget / 2 ? "to" : d.how, names: (d.names ?? []).map(n => ids.get(fold(n)) ?? n), amount: amount(d.amount) }));
}

const CHANGES = new Set(["budget", "put_on", "take_off", "let_decide", "trust", "keep_out", "only", "add_kind", "language", "size", "creators", "posts", "max_each", "safer"]);
class No extends Error { constructor(...say) { super("no"); this.say = say; } }

function budgetFrom(d, now) {
  const c = d.amount && readChange(d.amount);
  if (!c) throw new No(["What should the budget be? For example: 6 lakh."]);
  const by = { up: 1, down: -1 }[d.how] ?? 0;
  const n = c.times ? now * c.times : c.money ? (by ? now + by * c.money : c.money) : now * (by ? 1 + by * c.share : c.share);
  if (n > TOP) throw new No([`This works up to ${rupees(TOP)}.`]);
  if (n < 20000) throw new No([`${rupees(Math.max(0, n))} is too little for a plan.`]);
  return whole(n);
}

/** One requested change to a state. Returns a sentence saying what was done. */
function change(desk, w, d, open) {
  const who = () => {
    const is = d.names.map(n => { const i = desk.creators.findIndex(c => c.id === n); if (i < 0) throw new No([`I do not see ${n} here. Use the name on a slip.`]); return i; });
    if (!is.length && open !== null) return [open];
    if (!is.length) throw new No(["Which creator do you mean? Use the name on a slip."]);
    return is;
  };
  const kinds = () => { if (!d.kinds.length) throw new No(["Which kind of creators do you mean? For example beauty, food or gaming."]); return d.kinds; };
  const on = desk.plan.posts.filter(Boolean).length, words = names => join(names).join("");
  switch (d.action) {
    case "budget": w.budget = budgetFrom(d, w.budget); return [`The budget is now ${rupees(w.budget)}.`];
    case "put_on": { const is = who(); is.forEach(i => { w.calls[i] = "in"; }); return [...people(desk, is), is.length > 1 ? " are on, as your call." : " is on, as your call."]; }
    case "take_off": { const is = who(); is.forEach(i => { w.calls[i] = "out"; }); return [...people(desk, is), is.length > 1 ? " are off, as your call." : " is off, as your call."]; }
    case "let_decide": { const is = who(); is.forEach(i => { delete w.calls[i]; }); return ["The plan decides about ", ...people(desk, is), " again."]; }
    case "trust": {
      const is = who(), odd = is.filter(i => desk.creators[i].check.length);
      if (!odd.length) throw new No(["Nothing about ", ...people(desk, is), " looks odd, so their forecast already counts in full."]);
      w.trust = [...new Set([...w.trust, ...odd])];
      return ["I now count the forecast of ", ...people(desk, odd), " in full, on your word."];
    }
    case "keep_out": {
      const ks = kinds(), k = ks.map(n => desk.subjects.indexOf(n)).filter(n => n >= 0);
      w.avoid = [...new Set([...w.avoid, ...ks])];
      w.groups = w.groups.map(g => g.filter(n => !ks.includes(n))).filter(g => g.length);
      if (!w.groups.length) throw new No(["That would leave nobody who fits your goal. Tell me who to look at instead, for example: only food creators."]);
      Object.keys(w.calls).forEach(i => { if (w.calls[i] !== "out" && k.some(n => desk.creators[i].about[n] >= .3)) delete w.calls[i]; });
      return [`I keep out ${words(ks)} from here on.`];
    }
    case "only": { const ks = kinds().filter(n => desk.subjects.includes(n)); if (!ks.length) throw new No(["I use that only to keep creators out."]); w.groups = [ks]; w.avoid = w.avoid.filter(n => !ks.includes(n)); return [`Only ${words(ks)} from here on.`]; }
    case "add_kind": {
      const ks = kinds().filter(n => desk.subjects.includes(n)), said = [];
      if (!ks.length) throw new No(["I use that only to keep creators out."]);
      w.avoid = w.avoid.filter(n => !ks.includes(n));
      ks.forEach(n => {
        const k = desk.subjects.indexOf(n), found = [...desk.list(w), ...desk.list({ ...w, groups: [], extra: [n] })].filter(i => desk.creators[i].about[k] >= .3 && !desk.posts(i) && !w.calls[i]).sort((a, b) => desk.value(b) / desk.creators[b].price - desk.value(a) / desk.creators[a].price).slice(0, 8);
        const best = found.map(i => [i, desk.work({ ...w, calls: { ...w.calls, [i]: "in" } }, desk.plan)?.views ?? -1]).filter(x => x[1] >= 0).sort((a, b) => b[1] - a[1])[0];
        if (!best) throw new No([`I found nobody else on ${n} who fits this budget.`]);
        w.calls[best[0]] = "in";
        said.push(said.length ? " " : "", link(desk, best[0]), ` is the best I have on ${n}, and is on as your call.`, w.groups.flat().includes(n) ? "" : " They are further from your goal, so read their views with care.");
      });
      return said;
    }
    case "language": w.languages = d.languages; return [d.languages.length ? `Only creators who use ${words(d.languages)}.` : "Any language is fine again."];
    case "size": {
      const n = d.amount && (findMoney(d.amount) ?? readMoney(d.amount)), small = ["small", "under", "not_big"].includes(d.how), big = ["big", "over", "not_small"].includes(d.how);
      if (d.how !== "any" && !small && !big) throw new No(["Bigger or smaller creators? For example: only small creators."]);
      [w.min, w.max] = d.how === "any" ? SIZES.any : n ? (small ? [null, n] : [n, null]) : (SIZES[d.how] ?? SIZES[small ? "small" : "big"]);
      return [w.max ? `Only creators under ${many(w.max)} followers.` : w.min ? `Only creators with ${many(w.min)} followers or more.` : "Any size is fine again."];
    }
    case "creators": {
      const n = d.amount && readCount(d.amount), base = desk.data.rules.minCreators, { minCreators, maxCreators, ...rest } = w.rules;
      if (!n && !["more", "fewer"].includes(d.how)) throw new No(["How many creators?"]);
      const goal = n ? (d.how === "more" ? on + n : d.how === "fewer" ? on - n : n) : d.how === "more" ? on + 2 : on - 2;
      if (goal < 1) throw new No(["That leaves nobody."]);
      if (goal > 25) throw new No(["I can plan for up to 25 creators."]);
      if (d.how === "more" || d.how === "at_least") { w.rules = { ...rest, minCreators: goal }; return [`At least ${plural(goal, "creator")}.`]; }
      w.rules = { ...rest, minCreators: d.how === "exactly" || d.how === "to" ? goal : Math.min(base, goal), maxCreators: goal };
      return [d.how === "exactly" ? `Exactly ${plural(goal, "creator")}.` : `At most ${plural(goal, "creator")}.`];
    }
    case "posts": {
      const n = d.amount && readCount(d.amount), most = desk.data.rules.maxPosts;
      if (["more", "fewer"].includes(d.how) && (d.names.length || open !== null)) {
        const by = (n ?? 1) * (d.how === "more" ? 1 : -1), is = who();
        return is.flatMap((i, q) => {
          const was = desk.posts(i), to = was + by;
          if (to > most) throw new No([link(desk, i), ` already has ${plural(was, "post")}. I plan at most ${most} for one creator.`]);
          w.calls[i] = to > 0 ? to : "out";
          return [q ? " " : "", link(desk, i), to > 0 ? `: ${plural(to, "post")} instead of ${was}, as your call.` : " is off, as your call."];
        });
      }
      if (!n) throw new No(["How many posts?"]);
      if (n > most) throw new No([`I plan at most ${most} posts for one creator, so I left it.`]);
      if (!d.names.length) { w.rules = { ...w.rules, maxPosts: n }; return [`At most ${plural(n, "post")} each.`]; }
      const is = who(); is.forEach(i => { w.calls[i] = n; });
      return [...people(desk, is), `: ${plural(n, "post")}${is.length > 1 ? " each" : ""}, as your call.`];
    }
    case "safer": {
      const share = Math.max(.1, Math.min(.2, desk.rules(w).maxShare * .6)), { maxCreators, maxEach, ...rest } = w.rules;
      w.rules = { ...rest, maxShare: share, minCreators: Math.min(25, on + 2) };
      return [`Safer means depending less on any one creator: at most ${Math.round(share * 100)}% of the budget each, and at least ${on + 2} creators.`];
    }
    case "max_each": {
      const n = d.amount && (findMoney(d.amount) ?? readMoney(d.amount));
      if (!n) throw new No(["How much at most for one creator?"]);
      w.rules = { ...w.rules, maxEach: n };
      return [`At most ${rupees(n)} for one creator.`];
    }
  }
}

/** What moved between two plans, in one or two sentences. */
function moved(desk, a, b) {
  const all = desk.creators.map((_, i) => i), p = (i, x) => desk.posts(i, x), out = [];
  const off = all.filter(i => p(i, a) && !p(i, b)), on = all.filter(i => !p(i, a) && p(i, b)), less = all.filter(i => p(i, b) && p(i, b) < p(i, a)), more = all.filter(i => p(i, a) && p(i, b) > p(i, a));
  if (!off.length && !on.length && !less.length && !more.length) return [];
  const d = b.views - a.views, big = Math.abs(d) >= .005 * a.views;
  out.push([big ? `That ${d < 0 ? "gives up" : "brings"} about ${many(Math.abs(d))}${d < 0 ? "" : " more"} views.` : "The expected views stay about the same."]);
  const bits = [["Off", off], ["New", on], ["Fewer posts", less], ["More posts", more]].filter(x => x[1].length);
  out.push(bits.flatMap(([w, is], k) => [`${k ? " " : ""}${w}: `, ...people(desk, is), "."]));
  return out;
}

const NEEDS = { "too few": n => `Only ${plural(n, "creator")} would be left, too few for a plan. I changed nothing.`, calls: () => "No plan fits with the creators you put on the table. Take one off, or raise the budget. I changed nothing.", money: () => "That is too little money for a plan under these rules. I changed nothing." };

/** Why a creator is on or off the table: the main sentence, then what backs it up. */
export function reasons(desk, i) {
  const c = desk.creators[i], n = desk.posts(i), call = desk.state.calls[i], plan = desk.plan, rate = j => (desk.value(j) / desk.creators[j].price) * 1000;
  if (n) {
    const lost = desk.losing(i), more = [];
    if (n > 1) more.push([`Pay ${rupees(c.price)} now and hold ${rupees((n - 1) * c.price)}. ${release(plan.marks[i], c, n - 1)}`]);
    return { lead: [`${call ? "Your call: " : ""}${plural(n, "post")} for ${rupees(n * c.price)}. `, plan.scout?.i === i ? `Scout brought them in for “${topicName(c.topic.name)}”, a growing topic. That costs about ${many(Math.max(1, plan.scout.cost))} views.` : lost === null ? "Without them, no plan fits the rules." : lost > 0 ? `Without them, the best plan loses about ${many(lost)} views.` : "The plan would do as well without them."], more, lift: [] };
  }
  const w = desk.adding(i), more = [];
  if (!w) return { lead: [`One post costs ${rupees(c.price)}. That leaves too little for the other creators the plan needs.`], more, lift: [], stuck: true };
  const hit = w.hit.map(([j, d, left]) => (left ? [`${plural(d, "post")} by `, link(desk, j)] : [link(desk, j)]));
  const off = hit.length ? [", and push off ", ...join(hit.length > NAMED ? [...hit.slice(0, NAMED - 1), [`${hit.length - NAMED + 1} more`]] : hit).flat()] : [];
  const share = c.price / plan.budget, limit = desk.rules().maxShare, heavy = share > limit + 1e-9;
  const effect = w.cost > plan.views * .0005 ? `cost about ${many(w.cost)} views` : w.cost < -plan.views * .0005 ? `bring about ${many(-w.cost)} more views` : "change almost nothing";
  const lead = [call === "out" ? "You took them off. " : "", ...(heavy ? [`One post costs ${rupees(c.price)}, ${Math.round(share * 100)}% of your budget. I put at most ${Math.round(limit * 100)}% on one creator, because one weak post could then sink the plan.`] : [`Adding them would ${effect}`, ...off, "."])];
  if (heavy) more.push([`Past that limit, adding them would ${effect}`, ...off, "."]);
  if (!plan.who.includes(i) && call !== "out") more.push(["They are not on my shortlist, because others fit your goal more closely."]);
  const worst = Math.min(...plan.who.filter(j => plan.posts[j]).map(rate));
  more.push([`They should bring ${many(rate(i))} views for every ₹1,000. The lowest on the table brings ${many(worst)}.`]);
  if (isFinite(w.needed) && w.needed > desk.value(i)) more.push([`They would earn a place at about ${many(Math.ceil(w.needed))} views a post.`]);
  return { lead, more, lift: w.hit.map(h => h[0]) };
}

function answer(desk, d, open) {
  const plan = desk.plan, on = plan.who.filter(i => plan.posts[i]), T = desk.data.tested, pc = x => Math.round(x * 100) + "%";
  const who = () => { const is = d.names.map(n => desk.creators.findIndex(c => c.id === n)); if (is.includes(-1)) throw new No([`I do not see ${d.names[is.indexOf(-1)]} here. Use the name on a slip.`]); if (is.length) return is; if (open !== null) return [open]; throw new No(["Which creator do you mean? Use the name on a slip."]); };
  switch (d.action) {
    case "why": {
      const is = who().slice(0, 2), r = is.map(i => reasons(desk, i));
      if (is.length > 1) return { say: is.map((i, k) => [link(desk, i), ": ", ...r[k].lead]) };
      const c = desk.creators[is[0]], say = [[link(desk, is[0]), ": ", ...r[0].lead], r[0].more[0]].filter(Boolean);
      if (c.check.length) say.push([desk.state.trust.includes(is[0]) ? "You vouched for their numbers." : `Something to check: ${desk.data.checks[c.check[0]].replace(/^./, x => x.toLowerCase())}. I count their forecast at half.`]);
      return { say, lift: r[0].lift, mark: is[0] };
    }
    case "check": {
      if (!d.names.length) {
        const odd = plan.who.filter(i => desk.creators[i].check.length), wide = on.reduce((a, i) => (desk.creators[i].high / desk.creators[i].low > desk.creators[a].high / desk.creators[a].low ? i : a), on[0]), c = desk.creators[wide];
        return { say: [odd.length ? [`Of the ${plan.who.length} creators I looked at, `, ...people(desk, odd), `${odd.length > 1 ? " have" : " has"} numbers worth checking. ${odd.some(i => desk.posts(i)) ? "" : "None of them is on the table."}`] : [`None of the ${plan.who.length} creators I looked at has numbers that stand out. My checks miss slow, careful fakes.`],
          ["The forecast I am least sure of on the table is ", link(desk, wide), `: a post could bring anywhere from ${many(c.low)} to ${many(c.high)} views.`]] };
      }
      const i = who()[0], c = desk.creators[i], all = Object.values(desk.data.checks);
      if (c.check.length) return { mark: i, say: [[link(desk, i), " is worth checking. ", c.check.map(k => desk.data.checks[k]).join(". ") + ". That is not proof of anything wrong."], [desk.state.trust.includes(i) ? "You vouched for them, so their forecast counts in full." : "Until you have seen their channel statistics, I count their forecast at half."]] };
      return { mark: i, say: [["Nothing about ", link(desk, i), ` stands out in my ${all.length} checks of followers, views and likes, so I count their forecast in full.`], ["My checks miss slow, careful fakes. If you still have doubts, ask for their channel statistics or take them off."]] };
    }
    case "compare": {
      const is = [...new Set([...who(), ...(open !== null && d.names.length === 1 ? [open] : [])])].slice(0, 3);
      if (is.length < 2) throw new No(["Who should I compare? Name two creators."]);
      const rate = i => (desk.value(i) / desk.creators[i].price) * 1000, best = is.reduce((a, i) => (rate(i) > rate(a) ? i : a));
      return { say: [...is.map(i => [link(desk, i), `: about ${many(desk.value(i))} views for ${rupees(desk.creators[i].price)}, ${many(rate(i))} for every ₹1,000${desk.posts(i) ? ". On the table" : ""}.`]), ["For the money, ", link(desk, best), " is stronger."]] };
    }
    case "what_if": {
      const b = budgetFrom(d, desk.state.budget), p = desk.work({ ...desk.state, budget: b }, plan);
      if (!p) throw new No([`No plan fits ${rupees(b)}.`]);
      if (b === desk.state.budget) throw new No([`That is the budget now: about ${many(plan.views)} views.`]);
      const diff = p.views - plan.views, per = Math.abs(diff / (b - desk.state.budget)) * 100000;
      return { say: [[`${rupees(b)} would bring about ${many(p.views)} views from ${plural(p.posts.filter(Boolean).length, "creator")}. That is ${many(Math.abs(diff))} ${diff < 0 ? "fewer" : "more"} than now, or about ${many(per)} for every ₹1,00,000.`]], offer: { label: `Use ${rupees(b)}`, todo: [{ action: "budget", names: [], kinds: [], languages: [], how: "to", amount: String(b) }] } };
    }
    case "why_plan": {
      const r = desk.rules(), near = desk.near()[0], cost = near !== undefined && desk.adding(near)?.cost;
      return { say: [[`It is the mix with the most expected views for ${rupees(plan.budget)} among the ${plan.who.length} creators who fit your goal best.`],
        [r.maxCreators ? `My limits: ${r.minCreators === r.maxCreators ? "exactly" : "at most"} ${plural(r.maxCreators, "creator")}, ` : `My limits: at least ${plural(r.minCreators, "creator")}, `, `at most ${plural(r.maxPosts, "post")} each, and at most ${pc(r.maxShare)} of the budget on one.`, ...(plan.main ? [` At least one must be about ${join(desk.state.groups[0], "or").join("")}, the heart of your goal.`] : [])],
        ...(plan.scout && desk.posts(plan.scout.i) ? [["One exception: Scout brought in ", link(desk, plan.scout.i), ` for a growing topic, at a cost of about ${many(Math.max(1, plan.scout.cost))} views.`]] : []),
        ...(cost ? [["The closest change, adding ", link(desk, near), `, would cost about ${many(cost)} views.`]] : [])] };
    }
    case "given_up": {
      const near = desk.near().slice(0, 2), f = famous(desk, plan), costs = i => desk.adding(i)?.cost;
      if (!near.length) throw new No(["Nobody who fits was left out."]);
      const say = [["Closest to a place: ", ...join(near.map(i => [link(desk, i), ` (adding them costs about ${many(costs(i) ?? 0)} views)`])).flat(), "."]];
      if (f !== undefined && !near.includes(f)) say.push(["The most followed is ", link(desk, f), ` with ${many(desk.creators[f].followers)} followers. ${costs(f) === undefined ? "No plan fits with them." : `Adding them would cost about ${many(costs(f))} views.`}`]);
      return { say };
    }
    case "risk": return { say: [risk(desk, plan), [`One post is hard to call. In our test ${(T.held * 100).toFixed(0)}% of posts landed inside the range I give, so about one in five did not.`]] };
    case "topics": {
      const by = new Map();
      on.forEach(i => { const t = desk.creators[i].topic; if (t) by.set(t.name, [...(by.get(t.name) ?? []), i]); });
      if (!by.size) return { say: [["No rising topic clearly belongs to anyone on the table, so let them stay on their usual subject. In our test, creators did worse on topics that were new to them."]] };
      return { say: [...[...by].slice(0, 3).map(([t, is]) => [`“${topicName(t)}” for `, ...people(desk, is), `: ${pc(desk.creators[is[0]].topic.chance)} chance it is still growing when the posts go live.`]), ["Everyone else should stay on their usual subject."]] };
    }
    case "sources": {
      const all = voices(desk), rule = ["Intel's forecast decides the money, because it came closest on later posts. The Auditor can halve a forecast or keep a creator out. Scout says what to make, and may bring in one creator for at most 1% of the views. You can overrule any of them."];
      return { say: all.length ? [[`${all.length === 1 ? "One point" : `${["", "", "Two", "Three"][all.length]} points`} on this plan: `, ...all.flatMap((v, k) => [k ? " " : "", ...v.say[0]])], rule] : [["On this plan the three agree."], rule], lift: all.flatMap(v => v.say[0].filter(p => p.id !== undefined).map(p => p.id)) };
    }
    case "held": {
      if (!plan.held) return { say: [["Nothing is held in this plan: everyone has one post."]] };
      const strict = on.filter(i => plan.marks[i] > 0 && isFinite(plan.marks[i]));
      return { say: [[`${rupees(plan.held)} waits until each first post is in. In our test that cost no views, and the money stays in your hands.`], strict.length ? [link(desk, strict[0]), ` has a mark to pass: about ${many(plan.marks[strict[0]] * desk.creators[strict[0]].views)} views on post 1.`] : ["For this plan, one weak first post would not change what I advise."]] };
    }
    case "proof": { const F = desk.data.final; return { say: [[`I tested the forecasts on ${T.posts.toLocaleString("en-IN")} later posts. ${(T.held * 100).toFixed(1)}% landed inside the 80% range.`], [`Plans picked this way got ${T.picks} times the views of simply taking the most followed.`], [`A single post is still hard to call: the typical miss is ${T.times} times too high or too low.`],
      ...(F ? [[`Then one final exam, on August and September posts I had never used: ${(F.held * 100).toFixed(0)}% landed inside the range, a little under the 80% I promise, and ${F.wins} of ${F.plans} plans beat the most followed creators.`]] : [])] }; }
    case "prices": { const p = [...new Set(desk.rows.map(r => r.price))].sort((a, b) => a - b); return { say: [[`They are assumed, from follower counts alone: ${rupees(p[0])} a post for the smallest creators up to ${rupees(p.at(-1))} for the largest. Real fees will differ.`]] }; }
    default: return { say: [UNKNOWN] };
  }
}
const UNKNOWN = ["I cannot answer that from what I have. I know what creators post about, their followers, what a post should bring, and assumed prices."];

/**
 * Do what was asked. todo comes from listen.js or, checked by trustworthy(), from the language model.
 * Returns { say: [sentence parts], changed, lift, mark, offer, goal }.
 */
export function act(desk, todo, { open = null, reply = null } = {}) {
  try {
    if (!todo.length) return { say: [UNKNOWN] };
    if (todo.some(d => d.action === "new_goal")) return { say: [], goal: true };
    if (todo[0].action === "undo") return desk.undo() ? { say: [["Taken back."]], changed: true } : { say: [["There is nothing to take back."]] };
    if (todo[0].action === "start_over") return desk.changed && desk.restart() ? { say: [["Back to the first plan."]], changed: true } : { say: [["This is the first plan."]] };
    const changes = todo.filter(d => CHANGES.has(d.action));
    if (changes.length) {
      const w = structuredClone(desk.state), was = desk.plan, done = changes.map(d => change(desk, w, d, open));
      if (JSON.stringify(w) === JSON.stringify(desk.state)) return { say: [["That is how it is already."]] };
      if (!desk.go(w)) { const t = desk.trouble(w); return { say: [[NEEDS[t](desk.crew(w).who.filter(i => w.calls[i] !== "out").length)]] }; }
      const diff = moved(desk, was, desk.plan), few = desk.plan.who.length, limit = desk.rules().maxShare, part = i => (desk.posts(i) * desk.creators[i].price) / w.budget;
      const heavy = Object.keys(w.calls).map(Number).find(i => part(i) > limit + 1e-9 && w.calls[i] !== desk.past.at(-1).state.calls[i]);
      // someone known by another subject can come in for a second one: say so, or it looks like a mistake
      const also = desk.plan.who.filter(i => desk.posts(i) && !desk.posts(i, was) && !w.calls[i] && !w.groups.flat().includes(desk.creators[i].subject)), second = also.length && w.groups.flat().find(n => desk.creators[also[0]].about[desk.subjects.indexOf(n)] >= .3);
      const wider = desk.plan.views > was.views * 1.005 && desk.plan.who.some(i => !was.who.includes(i) && !w.calls[i] && desk.posts(i)) && w.groups.flat().every(n => desk.first.groups.flat().includes(n));
      const looser = wider ? [["The new people were not on my first shortlist, because others fit your goal more closely."]] : [];
      const note = second ? [[link(desk, also[0]), ` is in because ${Math.round(desk.creators[also[0]].about[desk.subjects.indexOf(second)] * 100)}% of their posts are also about ${second}${also.length > 1 ? `, and ${plural(also.length - 1, "other")} for the same reason` : ""}.`]] : [];
      return { say: [...done, ...(heavy === undefined ? [] : [[`That puts ${Math.round(part(heavy) * 100)}% of the budget on `, link(desk, heavy), `, above my usual limit of ${Math.round(limit * 100)}%.`]]), ...(diff.length ? diff : [["The plan stays as it is."]]), ...note, ...looser, ...(few < 15 && few < was.who.length ? [[`Only ${few} creators fit that, so there is little to choose from.`]] : [])], changed: true };
    }
    if (todo[0].action === "answer") { const s = fill(desk, reply, open); return { say: [s ?? UNKNOWN] }; }
    return answer(desk, todo[0], open);
  } catch (e) {
    if (e instanceof No) return { say: e.say };
    throw e;
  }
}

/* ---------- open questions: the language model writes, our code checks every figure ---------- */
export function facts(desk, open = null) {
  const gaps = {}, plan = desk.plan;
  let n = 0, about = null;
const g = (v, k = String(++n), who = about) => { gaps[k] = { v, who }; return `{${k}}=${v}`; };       // about: whose figure it is, null for the whole plan
  const part = i => (desk.posts(i) * desk.value(i)) / plan.views, pct = i => share(part(i));
  const line = i => { const c = desk.creators[i], p = desk.posts(i); about = i; const s = `${c.id}: ${c.subject}; ${p ? `${g(plural(p, "post"))} for ${g(rupees(p * c.price))}; ` : `one post costs ${g(rupees(c.price))}; `}followers ${g(many(c.followers))}; ${p ? `carries ${g(pct(i))} of the expected views; ` : ""}views a post ${g(many(desk.value(i)))}, likely between ${g(many(c.low))} and ${g(many(c.high))}; views for every ₹1,000 spent ${g(many((desk.value(i) / c.price) * 1000))}${c.check.length ? "; numbers look odd, to be checked" : ""}${c.topic ? `; rising topic "${c.topic.name}"` : ""}`; about = null; return s; };
  const on = plan.who.filter(i => plan.posts[i]).sort((a, b) => plan.posts[b] * desk.value(b) - plan.posts[a] * desk.value(a)), f = famous(desk, plan);
  const kinds = [...new Set(on.map(i => desk.creators[i].subject))].map(k => { const is = on.filter(i => desk.creators[i].subject === k); return [k, is.reduce((a, i) => a + plan.posts[i] * desk.creators[i].price, 0), is.length]; }).sort((a, b) => b[1] - a[1]);
  const text = [`Goal: ${desk.reading.title}. Kinds of creators considered: ${desk.state.groups.flat().join(", ")}.`,
    `Whole plan: budget ${g(rupees(plan.budget), "budget")}; expected views ${g(many(plan.views), "views")}; creators ${g(String(on.length), "creators")}; paid now ${g(rupees(plan.now), "now")}; held until first posts are in ${g(rupees(plan.held), "held")}.`,
    `Money by kind of creator, largest first: ${kinds.map(([k, m, q]) => `${k} ${g(Math.round((m / plan.spent) * 100) + "%")} of the money, ${g(plural(q, "creator"))}`).join("; ")}.`,
    `Does it lean on one creator? ${part(on[0]) >= .4 ? "Yes, heavily" : part(on[0]) >= .25 ? "Yes, somewhat" : "No"}: ${desk.creators[on[0]].id} alone carries ${g(pct(on[0]), undefined, on[0])} of the expected views.`,
    "In the plan, biggest first:", ...on.slice(0, 14).map(line),
    `Left out, by kind: ${[...new Set(plan.who.map(i => desk.creators[i].subject))].map(k => [k, plan.who.filter(i => !plan.posts[i] && desk.creators[i].subject === k).length]).filter(x => x[1]).map(([k, q]) => `${k} ${g(plural(q, "creator"))}`).join("; ")}.`,
    ...(f === undefined ? [] : ["The most followed of those left out:", line(f)]),
    `The manager is looking at: ${open === null ? "nobody" : open === f || on.includes(open) ? desk.creators[open].id : line(open)}`].join("\n");
  return { text, gaps };
}

const FIGURE = /\d|[₹%]|\b(two|three|four|five|six|seven|eight|nine|ten|dozen|hundred|thousand|lakhs?|crores?|percent|half|double|twice|triple)\b/i;
const VOUCH = /\b(verified|guarante\w*|certified|definitely|certainly|proven|genuine|authentic|trustworthy|risk[- ]free|no risks?|all (?:the )?creators are|perfect)\b/i;   // nothing we know can back these up
/**
 * Puts figures into the gaps. A sentence is dropped when it has a figure that is not in the facts, a figure of a
 * creator it does not name, or a promise nothing we know can back up; so is all that follows. Null when nothing is left.
 */
export function fill(desk, reply, open = null) {
  const { gaps } = facts(desk, open), ids = desk.creators.map(c => c.id).sort((a, b) => b.length - a.length), cut = new RegExp(`(\\{\\w+\\}|${ids.join("|")})`);
  let before = [], out = [];
  for (const s of ordinary(reply ?? "").replace(/\}=\S+/g, "}").split(/(?<=[.!?])\s+/)) {
    const bits = s.split(cut), names = bits.filter(b => ids.includes(b)).map(b => desk.creators.findIndex(c => c.id === b)), mine = names.length ? names : before;
    const parts = bits.flatMap(b => (/^\{\w+\}$/.test(b) ? [gap(gaps, b.slice(1, -1), mine)] : ids.includes(b) ? [link(desk, desk.creators.findIndex(c => c.id === b))] : words(b, gaps, mine)));
    if (names.length) before = names;
    if (parts.includes(null)) break;                                 // what follows may lean on the sentence we dropped
    if (s) out = out.length ? [...out, " ", ...parts] : parts;
  }
  return out.length ? out : null;
}
const gap = (gaps, k, names) => { const g = gaps[k]; return g && (g.who === null || names.includes(g.who)) ? g.v : null; };
/** Plain words pass. A written figure passes only if it is, letter for letter, one we gave for the plan or for a creator named here. */
function words(text, gaps, names) {
  let rest = text;
  Object.values(gaps).filter(g => (g.v.length > 2 || g.v.endsWith("%")) && (g.who === null || names.includes(g.who))).map(g => ordinary(g.v)).sort((a, b) => b.length - a.length).forEach(v => { rest = rest.split(v).join(" "); });
  return FIGURE.test(rest) || VOUCH.test(rest) || /[{}]/.test(rest) ? [null] : [text];
}

/* ---------- the goal ---------- */
const SIZE = /\b(small|tiny|micro|nano|little|big|bigger|large|famous|celebrit\w*|stars?|popular|top|bad[ae]|badi|chh?ot[aei]|followers?|subscribers?)\b|छोट|बड़|मशहूर/i;
const NOT_BIG = /\b(?:no|not|without|avoid|skip)\b[^,.]*\b(?:big|large|famous|celebrit\w*|stars?)|\b(?:bad[ae]|badi)\b[^,.]*\b(?:nahi|nahin|mat)\b/i;   // ruling out big ones is not the same as asking for small ones
// states and cities whose language the model may forget to name
const PLACES = [[/maharashtra|\bpune\b|nagpur|nashik/i, "Marathi"], [/gujarat|ahmedabad|surat\b|vadodara|rajkot/i, "Gujarati"], [/tamil ?nadu|chennai|madurai|coimbatore/i, "Tamil"], [/telangana|andhra|hyderabad|vizag|vijayawada/i, "Telugu"], [/kerala|kochi|trivandrum|thiruvananthapuram/i, "Malayalam"], [/karnataka|mysuru|mysore|hubli/i, "Kannada"], [/west bengal|kolkata/i, "Bengali"], [/punjab|ludhiana|amritsar/i, "Punjabi"]];
/** The model's reading of a goal, checked against the sentence: known subjects once each, and a size only if the manager spoke of one. */
export function goalFrom(r, words, data) {
  const groups = tidyGroups(r.groups ?? [], data.subjects.map(s => s[0])), kinds = new Set(groups.flat());
  if (!r.is_goal || !groups.length) return null;
  return { title: r.title, groups: groups.map(subjects => ({ subjects })), avoid: (r.avoid ?? []).filter(n => !kinds.has(n)), languages: [...new Set([...(r.languages ?? []), ...PLACES.filter(([at]) => at.test(words)).map(x => x[1])])].filter(l => data.languages.includes(l)), size: !SIZE.test(words) ? "any" : r.size === "small" && NOT_BIG.test(words) ? "not_big" : r.size, doubt: r.doubt };
}

/** Opens a goal. When its language or size leaves too few creators, that limit is dropped and we say so. Returns what was dropped, or null when no plan fits. */
export function openGoal(desk, goal, budget) {
  const dropped = [];
  for (;;) {
    if (desk.open(goal, budget)) return dropped;
    if (desk.trouble(desk.state) !== "too few") return null;
    const n = plural(desk.list(desk.state).length, "creator");
    if (goal.languages.length) { dropped.push(`Only ${n} who fit your goal ${n === "1 creator" ? "uses" : "use"} ${join(goal.languages, "or").join("")}, too few for a plan, so I looked at every language.`); goal = { ...goal, languages: [] }; }
    else if (goal.size !== "any") { dropped.push(`Only ${n} of that size ${n === "1 creator" ? "fits" : "fit"} your goal, too few for a plan, so I looked at every size.`); goal = { ...goal, size: "any" }; }
    else return null;
  }
}

/* ---------- the one question ---------- */
const ASK_FROM = .15;                                       // ask only if at least this share of the money would move
/** Would the other answer change the plan? { ask, moved, other } with the plan already worked out both ways. */
export function openPoint(desk, doubt) {
  if (!doubt?.question || !doubt.groups?.length || !doubt.assumed || !doubt.other || FIGURE.test(doubt.question + doubt.assumed + doubt.other)) return null;
  const own = desk.state.groups[0], named = tidyGroups(doubt.groups, desk.subjects);
  // whatever the answer, creators on the product itself stay in play
  const other = { ...desk.state, groups: named.length && !named.flat().some(n => own.includes(n)) ? [...named.slice(0, 2), own] : named }, p = other.groups.length && desk.work(other, null);
  if (!p) return null;
  const money = desk.moved(desk.plan, p);
  return { question: doubt.question.replace(/[?.\s]*$/, "?"), assumed: doubt.assumed, other: doubt.other, moved: money, ask: money >= ASK_FROM * desk.plan.budget, state: other };
}
/** Each subject once, most important group first. */
export function tidyGroups(groups, subjects) {
  const used = new Set();
  return groups.map(g => (g.subjects ?? g).filter(s => subjects.includes(s) && !used.has(s) && used.add(s))).filter(g => g.length).slice(0, 3);
}
