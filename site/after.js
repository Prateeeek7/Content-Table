// What the page shows once a plan is approved: the order list and seal, the first posts, then the whole result.
import { arrange } from "./layout.js";
import { rupees, plural, many, topicName } from "./text.js";
import { join } from "./talk.js";

export const DAYS = { sealed: "15 March 2019", first: "12 April 2019", final: "10 May 2019" };
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const who = (desk, i) => `<button type="button" class="name" data-open="${i}">${desk.creators[i].id}</button>`;
const names = (desk, is) => (is.length > 4 ? is.slice(0, 3).map(i => who(desk, i)).join(", ") + ` and ${is.length - 3} more` : join(is.map(i => who(desk, i))).join(""));
const button = (step, text, cls = "") => `<button type="button" class="${cls}" data-step="${step}">${text}</button>`;
const months = now => `<ol class="months">${[["sealed", "Approved"], ["first", "First posts"], ["final", "All posts"]].map(([k, t]) => `<li>${k === now ? `<b aria-current="step">${t}, ${DAYS[k].replace(/ \d+$/, "")}</b>` : t}</li>`).join("")}</ol>`;
const paid = plan => plan.who.filter(i => plan.posts[i]).sort((a, b) => plan.posts[b] - plan.posts[a] || a - b);
const groups = f => (f ? f.slice(0, 16).match(/.{4}/g).join(" ") : "not available in this browser");

/** What to ask of each creator, and when to pay. */
function order(desk, i) {
  const c = desk.creators[i], n = desk.posts(i), m = desk.plan.marks[i], ask = c.topic ? `Ask for “${topicName(c.topic.name)}”` : "Leave the subject to them";
  const later = n < 2 ? "" : ` Pay ${rupees((n - 1) * c.price)} more ${m > 0 && isFinite(m) ? `if post 1 reaches ${many(m * c.views)} views` : m === 0 ? "once post 1 is up" : `if post 1 reaches ${many(c.views)} views`}.`;
  return { head: c.id, money: rupees(c.price) + " now", text: `${plural(n, "post")}. ${ask}.${later}${c.check.length && !desk.state.trust.includes(i) ? " Ask for their channel statistics first." : ""}` };
}
export const orderText = (desk, title) => [`${title}. Approved ${DAYS.sealed}. Budget ${rupees(desk.plan.budget)}.`, ...paid(desk.plan).map(i => { const o = order(desk, i); return `${o.head}: ${o.money}. ${o.text}`; })].join("\n");

export function sealedPad(desk, seal) {
  const p = desk.plan, on = paid(p);
  return `${months("sealed")}<p class="lead">Approved. Pay ${rupees(p.now)} now to ${plural(on.length, "creator")}${p.held ? `, and keep ${rupees(p.held)} back` : ""}.</p>
    <p class="then">Your plan and my forecasts are sealed in the envelope, so neither of us can improve them later. Open it to see what these creators' posts really did.</p>
    <div class="buttons">${button("first", "Open it four weeks later", "main")}${button("reopen", "Change the plan")}</div>
    <h2>What to ask, and when to pay</h2><ul class="orders">${on.map(i => { const o = order(desk, i); return `<li><b><span>${o.head}</span><span>${o.money}</span></b>${esc(o.text)}</li>`; }).join("")}</ul>
    <div class="buttons">${button("copy", "Copy this list")}${button("print", "Print it")}</div>
    <div class="seal"><b>Seal number</b> <code>${groups(seal.print)}</code><p class="small">Worked out from every creator, price and forecast in this plan. Change one figure and the number changes. The file of real results has its own number, fixed before you planned: <code>${groups(desk.data.sealed.fingerprint)}</code></p></div>`;
}
export const cover = (title, seal) => `<div class="cover"><svg viewBox="0 0 680 420" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0h680L340 208z" fill="#dcb87c"/><path d="M0 0 340 208 680 0v7L340 220 0 7z" fill="#a57f42"/></svg><svg viewBox="0 0 680 420" aria-hidden="true"><path d="M345 158c22-4 38 4 45 17 9 4 12 18 7 28 4 18-10 34-26 36-13 10-34 9-45 0-18 0-29-15-26-30-7-14-1-31 12-36 6-10 18-16 33-15z" fill="#7d0f1c"/><path d="M341 152c22-4 38 4 45 17 9 4 12 18 7 28 4 18-10 34-26 36-13 10-34 9-45 0-18 0-29-15-26-30-7-14-1-31 12-36 6-10 18-16 33-15z" fill="#b8202f"/><circle cx="343" cy="193" r="27" fill="none" stroke="#7d0f1c" stroke-width="3"/><path d="M331 181h25M331 190h25M334 181q22 0 22 9t-22 9l19 13" fill="none" stroke="#7d0f1c" stroke-width="3.4" stroke-linecap="round"/></svg>
  <div><b>${esc(title)}</b><p>Sealed ${DAYS.sealed}<span>, to be opened when the posts are in</span></p><code>${groups(seal.print)}</code></div></div>`;

const compare = (real, expected) => { const d = real / expected - 1; return Math.abs(d) < .05 ? "about what I expected" : `${Math.round(Math.abs(d) * 100)}% ${d < 0 ? "less" : "more"} than I expected`; };

export function firstPad(desk, later) {
  const p = desk.plan, all = later.sum(later.on.map(i => later.one(i, 0))), s = later.second(), ok = s.held.filter(i => !s.fail.includes(i)), out = [months("first")];
  const under = all.posts.filter(x => x.real !== null && x.real < x.low);
  out.push(`<p class="lead">First posts are in from ${later.on.length === 1 ? "one creator" : `all ${later.on.length}`}: ${many(all.real)} views, ${compare(all.real, all.expected)}.</p>`);
  if (under.length) out.push(`<p class="then">${names(desk, under.map(x => x.i))} did worse than I thought likely.</p>`);
  if (!p.held) out.push(`<p class="then">Nothing was held in this plan, so there is nothing to decide.</p><div class="buttons">${button("final", "Go to the end, 10 May", "main")}</div>`);
  else if (!s.fail.length) out.push(`<p class="then">Everyone with a second slip did well enough to keep it. Pay the ${rupees(p.held)} you kept back.</p><div class="buttons">${button("final", `Release ${rupees(p.held)}`, "main")}</div>`);
  else {
    const i = s.fail[0], r = later.real(i, 0);
    out.push(`<p class="then">${names(desk, s.fail)} did not reach ${s.fail.length > 1 ? "their marks" : "the mark"} we fixed beforehand: ${r === null ? "no post" : `${many(r)} views`} against ${many(later.mark(i))}${s.fail.length > 1 ? ` for ${desk.creators[i].id}` : ""}. I would not pay them again.</p>`);
    out.push(`<p class="then">${s.moved.length ? `Their ${rupees(s.free)} does better with ${names(desk, s.moved.map(m => m[0]))}.` : `Keep their ${rupees(s.free)}: nobody else can use it well.`}${ok.length ? ` The other ${plural(ok.length, "creator")} passed.` : ""}</p>`);
    out.push(`<div class="buttons">${button("final", s.moved.length ? "Move the money as advised" : "Stop as advised", "main")}${button("final-planned", "Pay everyone as planned")}</div>`);
  }
  out.push(`<p class="small">These are the creators' ordinary posts from 2019, not paid ones. I use each post's final count as its first reading. A real first reading comes a week after the post and is rougher.</p>`);
  return out.join("");
}

export function finalPad(desk, later, as, checked, replay) {
  const a = later.tally(as), f = later.famous(), s = later.second(), out = [months("final")], miss = [...a.posts].filter(x => x.real !== null).sort((x, y) => x.real / x.expected - y.real / y.expected), worst = miss[0], best = miss.at(-1), nth = k => ["first", "second", "third"][k];
  out.push(`<p class="lead">${a.real >= f.real ? `The plan brought ${many(a.real)} views. The most followed creators would have brought ${many(f.real)} for the same money.` : `The plan brought ${many(a.real)} views. This time the most followed creators would have brought more: ${many(f.real)}.`}</p>`);
  out.push(`<p class="then">I expected about ${many(a.expected)}. ${a.inside} of ${a.seen} posts landed inside my range; about ${Math.round(a.seen * .8)} should.</p>`);
  if (worst && worst.real < worst.expected) out.push(`<p class="then">My worst miss was ${who(desk, worst.i)}: the ${nth(worst.k)} post got <span class="less">${many(worst.real)}</span> views and I expected ${many(worst.expected)}.${best.real > best.expected * 1.5 ? ` The best surprise was ${who(desk, best.i)}, with <span class="got">${many(best.real)}</span> against ${many(best.expected)}.` : ""}</p>`);
  if (s.fail.length) {
    const b = later.tally(as === "advised" ? "planned" : "advised"), d = a.real - b.real;
    out.push(`<p class="then">${as === "advised" ? "Moving the held money" : "Paying everyone as planned"} ${Math.abs(d) < .01 * a.real ? "made no real difference" : d > 0 ? `brought about ${many(d)} views more than ${as === "advised" ? "paying as planned" : "moving it"}` : `cost about ${many(-d)} views`}.</p>`);
  }
  if (a.missing) out.push(`<p class="then">${plural(a.missing, "post")} ${a.missing === 1 ? "is" : "are"} not counted on either side, because the creator did not post enough.</p>`);
  if (replay) out.push(`<p class="then">One campaign can go either way. I replayed ${replay.plans} plans like this, and they beat the most followed creators in ${replay.wins}.${desk.data.final ? ` In a last test on later posts I had never used: ${desk.data.final.wins} of ${desk.data.final.plans}.` : ""}</p>`);
  out.push(`<div class="buttons">${button("again", "Plan something else", "main")}${button("reopen", "Back to the plan")}</div>`);
  out.push(`<div class="seal"><b class="${checked.plan && checked.results ? "got" : "less"}">${checked.plan && checked.results ? "Both seals are intact." : checked.plan === null ? "This browser cannot check the seals." : "A seal does not match."}</b><p class="small">${checked.plan && checked.results ? "The plan is the one you approved, and the results are the ones fixed beforehand." : ""} These are the creators' ordinary posts, counted in autumn 2019. No brand paid for them, so paid posts may do better or worse.</p></div>`);
  return out.join("");
}

const box = r => `left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${r.w.toFixed(1)}px;height:${r.h.toFixed(1)}px`;
const tears = (a, b) => (Math.abs(a.y - b.y) < .5 ? ["right", "left"] : ["bottom", "top"]);

/** Four weeks in: the same slips in the same places, with post 1 filled in and the held slips released or stopped. */
export function firstTable(desk, later, T, last, scale) {
  const p = desk.plan, s = later.second(), on = paid(p).map(i => ({ i, n: p.posts[i], size: p.posts[i] * desk.creators[i].price, first: 1 / p.posts[i] })).sort((a, b) => b.size - a.size || a.i - b.i), laid = arrange(on, T, last), out = [];
  on.forEach((o, k) => {
    const c = desk.creators[o.i], v = later.real(o.i, 0), low = v !== null && v < c.low, [a, b] = laid.slips[k], t = b ? tears(a, b) : [], stop = s.fail.includes(o.i);
    out.push(`<li><button type="button" class="slip shown now" data-open="${o.i}" ${b ? `data-tear="${t[0]}"` : ""} style="${box(a)}"><span class="paper"><span class="who">${c.id}</span><span class="cost ${low ? "less" : "got"}"><span class="short">${v === null ? "no post" : many(v)}</span><span class="full">${v === null ? "No post" : many(v)}</span></span><span class="state">on post 1</span><span class="views">${many(c.views)} expected</span>${scale(c, v === null ? [] : [v])}</span></button></li>`);
    if (b) out.push(`<li><button type="button" class="slip shown held${stop ? " stopped" : ""}" data-open="${o.i}" data-tear="${t[1]}" style="${box(b)}"><span class="paper"><span class="who">${c.id}</span><span class="verdict">${stop ? "Stop" : "Release"}</span><span class="views">${stop ? `needed ${many(later.mark(o.i))}` : later.mark(o.i) ? `passed ${many(later.mark(o.i))}` : ""}</span></span></button></li>`);
  });
  return out.join("");
}

/** The end: two tables of the same size, because both spent the same money. */
export function duel(desk, later, as, W, H, tall) {
  const a = later.tally(as), f = later.famous(), gap = 58, w = tall ? W - 12 : (W - gap - 34) / 2, top = tall ? 78 : 106, h = tall ? w * 1.6 : H - top - 22;
  const table = (sum, x, y, title, cls) => {
    const by = new Map();
    sum.posts.forEach(q => by.set(q.i, [...(by.get(q.i) ?? []), q]));
    const items = [...by].map(([i, q]) => ({ i, q, size: q.reduce((m, z) => m + z.price, 0), first: 1 })).sort((m, n) => n.size - m.size || m.i - n.i), used = sum.spent / desk.plan.budget;
    const T = tall ? { x, y: y + top, w, h: h * used } : { x, y: y + top, w: w * used, h }, laid = arrange(items, T), left = desk.plan.budget - sum.spent;
    return `<h3 style="left:${x}px;top:${y}px;width:${w}px">${title}<b>${many(sum.real)} views</b></h3><div class="ground" style="${box({ x, y: y + top, w, h })}">${left > .04 * desk.plan.budget ? `<span class="bare">${rupees(left)} not spent</span>` : ""}</div><ul aria-label="${title}">${items.map((o, k) => {
      const seen = o.q.filter(z => z.real !== null), real = seen.reduce((m, z) => m + z.real, 0), want = seen.reduce((m, z) => m + z.expected, 0), bad = seen.length && seen.every(z => z.real < z.low);
      return `<li><button type="button" class="slip shown ${cls}" data-open="${o.i}" style="${box(laid.slips[k][0])}" aria-label="${desk.creators[o.i].id}: ${many(real)} views from ${plural(o.q.length, "post")}, ${many(want)} expected"><span class="paper"><span class="who">${desk.creators[o.i].id}</span><span class="cost ${bad ? "less" : "got"}"><span class="short">${seen.length ? many(real) : "no post"}</span><span class="full">${seen.length ? many(real) : "No post"}</span></span><span class="state">${plural(o.q.length, "post")}</span><span class="views">${many(want)} expected</span></span></button></li>`;
    }).join("")}</ul>`;
  };
  const html = `<div class="duel" style="height:${tall ? 2 * (top + h) + 50 : H}px">${table(a, tall ? 4 : 0, 0, "This plan", "now")}${table(f, tall ? 4 : w + gap, tall ? top + h + 40 : 0, "Most followed, same money", "other")}</div>`;
  return html;
}

/** One creator's posts against their forecast. */
export function happened(desk, later, as, i, scale, phase) {
  const c = desk.creators[i], a = (phase === "first" ? later.on.map(j => later.one(j, 0)) : [...later.tally(as).posts, ...later.famous().posts.filter(q => !later.plan.posts[q.i])]).filter(q => q.i === i);
  if (!a.length) return "";
  return `<h3>What happened</h3><p>${a.map(q => `${["First", "Second", "Third"][q.k]} post, day ${later.day(i, q.k) ?? "–"}: ${q.real === null ? "nothing on record" : `<span class="${q.real < q.low ? "less" : "got"}">${many(q.real)} views</span>${q.real < q.low ? ", below my range" : q.real > q.high ? ", above my range" : ", inside my range"}`}`).join(".<br>")}.</p>${scale(c, a.filter(q => q.real !== null).map(q => q.real))}`;
}
