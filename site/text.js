// Words and numbers. Every figure comes from the forecasts, the plan or the manager.
const IN = n => Math.round(n).toLocaleString("en-IN");
const trim = (n, d) => String(+n.toFixed(d));
export const rupees = n => "₹" + IN(n);
export const shortRupees = n => "₹" + (n >= 1e5 ? trim(n / 1e5, 1) + "L" : Math.round(n / 1000) + "k");
export const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** 2098510 -> "21 lakh", 461000 -> "4.6 lakh", 31700 -> "31,700" */
export function many(n) {
  if (n >= 1e7) return trim(n / 1e7, 1) + "\u00a0crore";
  if (n >= 1e5) return trim(n / 1e5, n < 1e6 ? 1 : 0) + "\u00a0lakh";
  const p = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(n, 1))) - 2);
  return IN(Math.round(n / p) * p);
}

const NUMBER = { half: .5, aadha: .5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, chhah: 6, chah: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, gyarah: 11, barah: 12, pandrah: 15, bees: 20, pachees: 25, tees: 30, chalis: 40, pachas: 50, pachaas: 50, dedh: 1.5, dhai: 2.5, adhai: 2.5,
  "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "छः": 6, "छे": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "बीस": 20, "पचास": 50 };
const UNITS = [[/^(crores?|cr|karod|करोड़)$/, 1e7], [/^(lakhs?|lacs?|lakhs|l|लाख)$/, 1e5], [/^(millions?|mn?)$/, 1e6], [/^(thousands?|k|hazaa?r|हज़ार|हजार)$/, 1e3]];
const unit = w => UNITS.find(([r]) => r.test(w))?.[1];
const pieces = s => String(s).toLowerCase().normalize("NFC").replace(/(\d),(?=\d)/g, "$1").match(/₹|\d+(?:\.\d+)?|%|[a-z]+|[\u0900-\u097f]+/g) ?? [];

/** Every amount in a sentence: "₹6,00,000", "6 lakh", "80k", "chhe lakh", "sadhe teen lakh". Returns [{ n, sure }]. */
function amounts(s) {
  const t = pieces(s), out = [];
  for (let i = 0; i < t.length; i++) {
    let n = /^\d/.test(t[i]) ? +t[i] : NUMBER[t[i]], k = i + 1;
    const add = { sadhe: .5, saadhe: .5, sava: .25, paune: -.25 }[t[i]];
    if (add !== undefined && t[k] !== undefined) { n = (/^\d/.test(t[k]) ? +t[k] : NUMBER[t[k]]) + add; k++; }
    if (n === undefined || Number.isNaN(n)) continue;
    if (t[k] === "a" && n === .5) k++;                                 // half a lakh
    const u = unit(t[k] ?? ""), money = ["₹", "rs", "inr", "rupees"].includes(t[i - 1]) || ["rupees", "rs"].includes(t[k]);
    out.push({ n: n * (u ?? 1), raw: n, unit: u, sure: Boolean(u || money || (/^\d/.test(t[i]) && n >= 5000)), word: !/^\d/.test(t[i]), percent: t[k] === "%" || /^(percent|per|pc|pratishat)$/.test(t[k] ?? "") });
    i = u ? k : k - 1;
  }
  return out;
}

/** The first amount of money in a sentence, or null. */
export const findMoney = s => { const a = amounts(s).find(x => x.sure && !x.percent); return a ? Math.round(a.n) : null; };

/** A budget typed on its own: like findMoney, but "6" also means 6 lakh. */
export function readMoney(s) {
  const t = String(s).trim();
  if (!t || /^-/.test(t)) return null;
  const all = amounts(t);
  if (all.length !== 1 || all[0].percent) return null;
  const known = pieces(t).every(w => /^[\d₹]/.test(w) || NUMBER[w] !== undefined || unit(w) || /^(rs|inr|rupees|only|a|sadhe|saadhe|sava|paune)$/.test(w));
  return !known ? null : Math.round(all[0].unit || all[0].n >= 100 ? all[0].n : all[0].n * 1e5);
}

/** A change said in words: "2 lakh" -> { money }, "20%" -> { share }, "half" -> { share: .5 }, "double" -> { times: 2 }. */
export function readChange(s) {
  const t = String(s).toLowerCase();
  if (/\b(double|dugna|twice)\b/.test(t)) return { times: 2 };
  const p = amounts(t).find(x => x.percent);
  if (p) return { share: p.raw / 100 };
  const money = findMoney(t);
  if (money) return { money };
  if (/\b(half|halve|aadha)\b/.test(t)) return { share: .5 };
  if (/\b(quarter)\b/.test(t)) return { share: .25 };
  if (/\b(third)\b/.test(t)) return { share: 1 / 3 };
  const typed = readMoney(t);
  return typed ? { money: typed } : null;
}

/** A small count: "5", "five", "paanch". */
export const readCount = s => { const a = amounts(s).find(x => !x.unit && !x.percent && x.raw >= 1 && x.raw <= 60 && x.raw % 1 === 0); return a ? a.raw : null; };

export const topicName = t => (t.length <= 3 ? t.toUpperCase() : t);

/**
 * The recommendation: three sentences at most. Values sit in { v } so that a change
 * can be shown as old figure struck out, new one beside it. { v, id } can be opened.
 */
export function advice(desk, plan) {
  const on = plan.posts.filter(Boolean).length, posts = plan.posts.reduce((a, b) => a + b, 0);
  const s = [
    ["Back ", { v: plural(on, "creator") }, " for ", { v: plural(posts, "post") }, ", which should bring about ", { v: many(plan.views) + " views" }, "."],
    plan.held
      ? ["Pay ", { v: rupees(plan.now) }, " now and hold ", { v: rupees(plan.held) }, " until each first post is in."]
      : ["Pay ", { v: rupees(plan.now) }, " now; nothing is held."],
  ];
  const i = famous(desk, plan), c = desk.creators[i];
  if (c) s.push(["I left out ", { v: c.id, id: i }, ", the most followed at ", { v: many(c.followers) }, ": one post costs ", { v: rupees(c.price) }, " and should bring about ", { v: many(c.views) + " views" }, "."]);
  return s;
}
/** The most followed creator who is not on the table. */
export const famous = (desk, plan) => plan.who.filter(i => !plan.posts[i]).sort((a, b) => desk.creators[b].followers - desk.creators[a].followers)[0];

/** The single biggest bet in the plan. */
export function risk(desk, plan) {
  const part = i => (plan.posts[i] ?? 0) * desk.value(i), top = plan.who.reduce((a, i) => (part(i) > part(a) ? i : a), plan.who[0]), c = desk.creators[top];
  return ["", { v: c.id, id: top }, " carries ", { v: Math.round((part(top) / plan.views) * 100) + "%" }, " of the expected views. Their posts could land anywhere from ", { v: many(c.low) }, " to ", { v: many(c.high) }, ", so watch their first post most closely."];
}

export function release(mark, c, held) {
  if (mark === 0) return `Release the ${held > 1 ? "held posts" : "held post"} once post 1 is up. One weak first post would not change this plan.`;
  if (!isFinite(mark)) return "Release only if you still want this creator after post 1. The money does about as well elsewhere.";
  return `Release if post 1 is heading for ${many(mark * c.views)} views or more. Below that, the money does better elsewhere.`;
}
