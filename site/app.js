import { Desk, whole } from "./desk.js";
import { arrange } from "./layout.js";
import { listen, readGoal } from "./listen.js";
import { act, facts, goalFrom, join, openGoal, openPoint, reasons, trustworthy } from "./talk.js";
import { rupees, shortRupees, plural, many, advice, famous, risk } from "./text.js";
import { readMoney, findMoney, budgetIn } from "./money.js";
import { marks, views, voices } from "./voices.js";
import { Later, fingerprint, letter } from "./later.js";
import { cover, DAYS, duel, finalPad, firstPad, firstTable, happened, orderText, sealedPad } from "./after.js";

const $ = id => document.getElementById(id);
const phone = matchMedia("(max-width: 1099px)");
const STEP = 20000, LOW = 100000, HIGH = 1200000, TOP = 10000000;   // drag in steps of 20,000; typing goes higher

let data, desk, creators = [], state, plan, before = null, past = [], nodes = [], order = [], layout = null;
let phase = "plan", seal = null, later = null, checked = {}, as = "advised", replay = null, goal = null;   // phase: plan, sealed, first, final
let open = null, looking = null, lifted = [], unasked = null, dropped = [], readAlone = false;   // looking: who "her" or "this one" means

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const value = i => desk.value(i);
/** Keep the short names used below in step with the desk, and the desk safe from a reload. */
function sync() { ({ creators, state, plan, before, past } = desk); keep(); }
function keep() { try { sessionStorage.setItem("desk", JSON.stringify({ goal, phase, as, seal, desk: desk.save() })); } catch { /* private window */ } }

/** Try a new state. Keeps the old one, and says why, when no plan fits. */
function go(next, { live = false, from = desk.plan, remember = true } = {}) {
  if (!desk.go(next, { from, remember })) {
    const mine = Object.entries(next.calls).filter(([, v]) => v !== "out").map(([i]) => creators[i].id);
    $("money-help").textContent = mine.length ? `No plan fits ${rupees(next.budget)} with ${mine.join(", ")} on the table.` : "That is too little money for a plan.";
    return false;
  }
  $("money-help").textContent = "";
  sync(); draw(live);
  return true;
}

/* ---------- drawing ---------- */
function slip(kind) {
  const li = document.createElement("li"), b = document.createElement("button");
  b.type = "button";
  b.innerHTML = '<span class="paper"><span class="who"></span><span class="cost"><span class="short"></span><span class="full"></span></span><span class="state"></span><span class="views"></span></span><span class="fate"></span>';
  b.className = "slip " + kind;
  li.append(b);
  $("slips").append(li);
  const q = c => b.querySelector(c);
  return { li, b, who: q(".who"), short: q(".short"), full: q(".full"), state: q(".state"), views: q(".views"), paper: q(".paper"), fate: q(".fate") };
}

/** The printed scale of views on every slip and card: hatching for the likely range, a bar for the middle, a green dot for each real result. */
const L0 = Math.log10(400), L1 = Math.log10(3e6), spot = v => Math.max(0, Math.min(100, ((Math.log10(Math.max(v, 1)) - L0) / (L1 - L0)) * 100)).toFixed(1);
const TICKS = [[1000, "1k"], [10000, "10k"], [100000, "1 lakh"], [1000000, "10 lakh"]].map(([v, t]) => `<em style="left:${spot(v)}%"><span>${t}</span></em>`).join("");
const scale = (c, real = []) => `<span class="bar">${TICKS}<i style="left:${spot(c.low)}%;width:${(spot(c.high) - spot(c.low)).toFixed(1)}%"></i><b style="left:${spot(c.views)}%"></b>${real.map(v => `<u style="left:${spot(v)}%"></u>`).join("")}</span>`;
const place = (b, r) => { for (const [k, v] of [["left", r.x], ["top", r.y], ["width", r.w], ["height", r.h]]) b.style[k] = v.toFixed(1) + "px"; };

let fates = {};
function fill(n, c, i, kind, money, posts) {
  if (n.drawn !== i + kind) { n.drawn = i + kind; n.paper.querySelector(".bar")?.remove(); if (kind === "now") n.paper.insertAdjacentHTML("beforeend", scale(c)); }
  n.b.className = "slip " + kind + (lifted.includes(i) ? " lift" : "");
  n.who.textContent = c.id;
  n.short.textContent = shortRupees(money); n.full.textContent = rupees(money);
  const odd = c.check.length > 0, mine = state.calls[i];
  n.state.innerHTML = kind === "now" ? "Pay now" : kind === "held" ? (posts > 1 ? `${posts} posts, held` : "Held") : "";
  if (kind === "now" && odd) n.state.innerHTML = '<span class="mark">Check numbers</span>';
  if (kind === "now" && mine) n.state.innerHTML = '<span class="yours">your call</span>';
  n.views.textContent = kind === "now" ? `${many(value(i))} views expected` : kind === "held" ? (plan.marks[i] > 0 && isFinite(plan.marks[i]) ? `if post 1 passes ${many(plan.marks[i] * c.views)}` : "until post 1 is up") : "";
  n.fate.textContent = kind !== "held" && fates[i] ? fates[i] : "";
  n.b.setAttribute("aria-label", kind === "out" ? `${c.id}, left out. One post costs ${rupees(c.price)}.` + (mine ? " Your call." : "") + " Why not?"
    : `${c.id}. ${kind === "now" ? "Post 1, pay" : plural(posts, "post") + " held,"} ${rupees(money)}${kind === "now" ? " now" : ""}.` + (odd ? " Numbers to check." : "") + (mine ? " Your call." : "")) ;
  n.b.setAttribute("aria-current", String(open === i || (lifted.mark === i && open === null)));
}

/** Slips for creators we have not drawn before. */
function grow() {
  while (nodes.length < creators.length) {
    const n = { a: slip("out"), b: slip("held") };
    n.a.b.dataset.open = n.b.b.dataset.open = nodes.length;
    nodes.push(n);
  }
}

/** A wooden footrule along the top of the table: it measures money, since every slip is as big as its price. */
const RULE = 40;
function ruler(per, W, full) {
  const step = full > 3e6 ? 1e6 : 1e5, by = full > 3e6 ? 2 : W < 800 ? 3 : 2, key = [per, W].join();
  if ($("rule").key === key) return;
  $("rule").key = key;
  let h = "";
  for (let n = 1; n * step * per < W - 78; n++) { const x = 6 + n * step * per; h += `<i class="${n % by ? "" : "long"}" style="left:${x.toFixed(1)}px"></i>${n % by ? "" : `<span style="left:${(x + 6).toFixed(1)}px">₹${(n * step) / 1e5} lakh</span>`}`; }
  $("rule").innerHTML = h;
}

function draw(live = false) {
  if (phase !== "plan") return drawAfter();
  if (!live) fates = marks(desk);                                     // may meet new creators, so it comes before their slips are made
  grow();
  document.body.classList.toggle("live", live);
  const tall = phone.matches, stage = $("stage");
  if (!tall) stage.style.height = "";                                 // measure the room there is, not what a phone layout left behind
  const W = stage.clientWidth, full = Math.max(HIGH, state.budget);
  let T, perRupee;
  // upright, the cheapest slip still gets about 3,000 square pixels: room for a name and a price
  if (tall) { perRupee = Math.max(.25 / W, (W * .5) / 1e6) * Math.min(1, 1.5e6 / full); T = { x: 0, y: 0, w: W, h: Math.max(90, state.budget * perRupee) }; }
  else { perRupee = (W - 210) / full; T = { x: 6, y: RULE, w: Math.max(90, state.budget * perRupee), h: stage.clientHeight - RULE - 8 }; ruler(perRupee, W, full); }
  stage.perRupee = perRupee;
  place($("table"), T);

  // slips on the table, biggest first; bare table shows money not spent
  const on = plan.posts.map((n, i) => ({ i, n, size: n * creators[i].price, first: 1 / n })).filter(o => o.n).sort((a, b) => b.size - a.size || a.i - b.i);
  const used = plan.spent / plan.budget, box = tall ? { ...T, h: T.h * used } : { ...T, w: T.w * used }, laid = arrange(on, box, layout);
  layout = laid.how;
  const left = plan.budget - plan.spent, bare = (1 - used) * (tall ? T.h : T.w);
  $("bare").textContent = left && bare > 26 ? `${rupees(left)} not spent` : "";

  // stubs of those left out, closest first, in the free floor beside or below the table
  const stubs = leftOut(), head = $("left-title"), sh = 46, gap = 9;
  let x0, y0, cols, sw, rows;
  if (tall) { x0 = 0; y0 = T.h + 92; cols = Math.max(2, Math.floor(W / 172)); sw = (W - gap * (cols - 1)) / cols; rows = 4; }
  else { x0 = T.x + T.w + 66; y0 = T.y + 26; cols = Math.max(1, Math.floor((W - x0 + gap) / 140)); sw = Math.min(180, (W - x0 - gap * (cols - 1)) / cols); rows = Math.floor((T.y + T.h - y0 + gap) / (sh + gap)); }
  const cells = Math.min(stubs.length, cols * rows - 1), at = k => ({ x: x0 + (k % cols) * (sw + gap), y: y0 + Math.floor(k / cols) * (sh + gap), w: sw, h: sh });
  Object.assign(head.style, { left: x0 + 3 + "px", top: y0 - 24 + "px" });
  head.textContent = !tall && W - x0 < 172 ? "Left out" : "Left out, closest first";
  const more = stubs.length - cells;
  place($("pile"), at(cells)); $("pile").hidden = more <= 0; $("pile").textContent = `${more} more`;
  if (tall) stage.style.height = y0 + Math.ceil((cells + 1) / cols) * (sh + gap) + "px";

  order = [...on.map(o => o.i), ...stubs];
  creators.forEach((c, i) => {
    const n = nodes[i], k = on.findIndex(o => o.i === i);
    n.a.li.hidden = k < 0 && !stubs.includes(i);                    // no longer on the shortlist
    if (k < 0) {
      if (n.a.li.hidden) { n.b.li.hidden = true; return; }
      const s = stubs.indexOf(i), seen = s < cells;
      fill(n.a, c, i, "out", c.price, 1); place(n.a.b, at(Math.min(s, cells)));
      n.a.li.style.opacity = ""; n.a.b.style.opacity = seen ? 1 : 0; n.a.li.inert = !seen; n.a.b.style.pointerEvents = seen ? "" : "none"; n.a.b.style.setProperty("--tilt", ((i * 37) % 9 - 4) * .32 + "deg"); delete n.a.b.dataset.tear;
      n.b.li.hidden = true;
      return;
    }
    const posts = on[k].n, [r1, r2] = laid.slips[k];
    n.a.b.style.opacity = 1; n.a.li.inert = false; n.a.b.style.pointerEvents = "";
    fill(n.a, c, i, "now", c.price, 1); place(n.a.b, r1);
    n.b.li.hidden = posts < 2;
    if (posts > 1) { fill(n.b, c, i, "held", c.price * (posts - 1), posts - 1); place(n.b.b, r2); [n.a.b.dataset.tear, n.b.b.dataset.tear] = Math.abs(r1.y - r2.y) < .5 ? ["right", "left"] : ["bottom", "top"]; } else delete n.a.b.dataset.tear;
  });

  const edge = $("edge");
  if (tall) Object.assign(edge.style, { left: "0", width: W + "px", top: T.h + 2 + "px", height: "" }); else Object.assign(edge.style, { left: T.x + T.w + "px", width: "", top: T.y + "px", height: T.h + "px" });
  $("tag").textContent = rupees(state.budget) + (tall ? `, ${many(plan.views)} views` : "");
  edge.setAttribute("aria-orientation", tall ? "vertical" : "horizontal");
  edge.setAttribute("aria-valuemax", full); edge.setAttribute("aria-valuenow", state.budget); edge.setAttribute("aria-valuetext", rupees(state.budget));
  if (document.activeElement !== $("budget") || live) $("budget").value = rupees(state.budget);
  words();
  if (open !== null) detail(open, false);
}

/** Those left out: the ones just dropped first, then closest to a place. */
function leftOut() {
  const out = plan.who.filter(i => !plan.posts[i]), near = (desk.nearest ?? []).filter(i => out.includes(i)), known = new Set(near);
  return [...out.filter(i => !known.has(i)), ...near];
}

const say = v => (v.id === undefined ? esc(v.v) : `<button type="button" class="name" data-open="${v.id}">${esc(v.v)}</button>`);
function sentence(now, then) {
  return now.map((p, k) => {
    if (typeof p === "string") return esc(p);
    const old = then?.[k];
    return old && typeof old === "object" && old.v !== p.v ? `<del>${esc(old.v)}</del> <ins>${say(p)}</ins>` : say(p);
  }).join("");
}

/** Text with names that can be opened. A name keeps the punctuation after it, so a full stop never starts a line. */
const line = parts => {
  let out = "";
  parts = parts.filter(p => p !== "");
  parts.forEach((p, k) => {
    const next = parts[k + 1], tail = typeof next === "string" && next.match(/^[.,:;?!)]+/)?.[0];
    if (typeof p !== "string") out += tail && p.id !== undefined ? `<span class="keep">${say(p)}${esc(tail)}</span>` : say(p) + (tail ? esc(tail) : "");
    else out += esc(k && typeof parts[k - 1] !== "string" ? p.replace(/^[.,:;?!)]+/, "") : p);
  });
  return out;
};

function words() {
  const now = advice(desk, plan), then = before && before !== plan ? advice(desk, before) : [];
  const same = (a, b) => b && a.length === b.length;
  $("words").innerHTML = now.map((s, k) => `<p>${sentence(s, same(s, then[k]) ? then[k] : null)}</p>`).join("");
  $("risk").innerHTML = line(risk(desk, plan));
  if (!document.body.classList.contains("live")) said();
  $("reading").innerHTML = line(howRead());
  const mine = Object.entries(state.calls);
  $("calls").hidden = !mine.length;
  if (mine.length) {
    const best = desk.work({ ...state, calls: {} }, null), lost = best ? best.views - plan.views : 0;
    $("calls").textContent = `Your calls: ${mine.map(([i, v]) => `${creators[i].id} ${v === "in" || v === "out" ? v : plural(v, "post")}`).join(", ")}. ` + (lost > .001 * plan.views ? `That costs about ${many(lost)} views compared with the best plan.` : "That costs almost nothing compared with the best plan.");
  }
  $("totals").innerHTML = [["now", "Pay now", rupees(plan.now)], ["held", "Held until post 1 is in", rupees(plan.held)], ["out", "Left out", plural(plan.who.filter(i => !plan.posts[i]).length, "creator")]].map(([k, a, b]) => `<div><i class="${k}"></i><dt>${a}</dt><dd>${b}</dd></div>`).join("");
  $("undo").disabled = !past.length;
  $("reset").hidden = !desk.changed;
}

/** Where the three agents pulled apart, and how it was settled. */
function said() {
  const all = voices(desk);
  $("voices").innerHTML = all.length ? all.map((v, k) => `<div class="voice"><h2>${esc(v.title)}</h2>${v.say.map(p => `<p>${line(p)}</p>`).join("")}${v.act ? `<button type="button" class="link" data-voice="${k}">${esc(v.act.label)}</button>` : ""}</div>`).join("")
    : '<div class="voice"><h2>Scout, Intel and the Auditor agree</h2><p>Nobody on this plan has numbers the Auditor would question, and no growing topic belongs to someone I left out.</p></div>';
}

/** What the goal was taken to mean, in the manager's terms. */
function howRead() {
  const [first, ...next] = state.groups.map(g => join(g, "or").join("")), out = [`I looked for creators on ${first}`];
  if (next.length) out.push(` first, then ${next.join(", then ")}`);
  out.push(".");
  if (state.languages.length) out.push(` They use ${join(state.languages, "or").join("")}.`);
  if (state.max) out.push(` All are under ${many(state.max)} followers.`);
  if (state.min) out.push(` All have ${many(state.min)} followers or more.`);
  if (state.avoid.length) out.push(` I kept out ${join(state.avoid).join("")}.`);
  dropped.forEach(s => out.push(" " + s));
  if (unasked) out.push(` I did not ask “${unasked.question}” because ${unasked.moved ? `the answer would move only ${rupees(unasked.moved)}` : "the answer would not change the plan"}.`);
  if (readAlone) out.push(" The language model was out of reach, so I read your goal by its key words. Please check it.");
  return out;
}

/** Keyboard and screen-reader order: the table first, then those left out, closest first. */
function reorder() {
  const list = $("slips"), want = order.flatMap(i => [nodes[i].a.li, nodes[i].b.li]);
  if (list.contains(document.activeElement) || want.every((n, k) => n === list.children[k])) return;
  document.body.classList.add("first");
  list.append(...want);
  list.offsetWidth;
  document.body.classList.remove("first");
}

/** After a change settles: order those left out by how little it would cost to add them. */
let idle, soon;
function settle() {
  document.body.classList.remove("live");
  clearTimeout(idle); clearTimeout(soon);
  if (!plan) return;
  soon = setTimeout(reorder, 700);
  if (document.body.classList.contains("first")) { desk.near(); draw(); $("stage").offsetWidth; document.body.classList.remove("first"); return; }
  $("say").textContent = advice(desk, plan).slice(0, 2).map(s => s.map(p => p.v ?? p).join("")).join(" ");
  idle = setTimeout(() => { desk.near(); draw(); }, 420);            // once the slips have come to rest
}

/* ---------- one creator ---------- */
/** The other subject of the goal they also post about, if any. */
function second(c) {
  const n = state.groups.flat().find(n => n !== c.subject && c.about[desk.subjects.indexOf(n)] >= .3);
  return n ? ` and ${Math.round(c.about[desk.subjects.indexOf(n)] * 100)}% on ${n}` : "";
}
function card(i) {
  const c = creators[i], n = plan.posts[i] ?? 0, mine = state.calls[i], h = [], trusted = state.trust.includes(i);
  h.push(`<button type="button" class="close" data-close aria-label="Close">×</button><h2>${c.id}</h2><p class="sub">${Math.round(c.share * 100)}% of posts on ${c.subject}${second(c)}. ${many(c.followers)} followers. ${rupees(c.price)} a post, assumed.</p>`);
  if (later) h.push(happened(desk, later, as, i, scale, phase));
  else { const r = reasons(desk, i); h.push(`<p class="lead">${line(r.lead)}</p>`, ...r.more.map(m => `<p class="then">${line(m)}</p>`)); h.stuck = r.stuck; }
  if (!later) h.push(`<div role="img" aria-label="Eight in ten posts should get between ${many(c.low)} and ${many(c.high)} views. The middle forecast is ${many(c.views)}.">${scale(c)}</div>`);
  h.push(`<dl class="trio">${views(desk, i).map(([a, t]) => `<div class="${a === "Auditor" && c.check.length ? "odd" : ""}"><dt>${a}</dt><dd>${esc(t)}</dd></div>`).join("")}</dl>`);
  const b = (what, text, main = false) => `<button type="button" class="${main ? "main" : ""}" data-do="${what}" data-who="${i}">${text}</button>`;
  if (phase === "plan") h.push(`<div class="buttons">${mine ? b("let_decide", "Let the plan decide", !n) : ""}${n ? b("take_off", "Take off the table") : h.stuck ? "" : b("put_on", "Put on the table", !mine)}${c.check.length && !trusted ? b("trust", "I have seen their statistics") : ""}</div>`);
  return h.join("");
}

function list() {
  return `<button type="button" class="close" data-close aria-label="Close">×</button><h2>Left out</h2><p class="sub">Closest to a place first.</p><ul class="list">${leftOut().map(i => `<li><button type="button" data-open="${i}"><b>${creators[i].id}</b><b>${rupees(creators[i].price)}</b><span>${many(creators[i].followers)} followers</span><span>${many(value(i))} views</span></button></li>`).join("")}</ul>`;
}

let cameFrom = null;
function detail(i, move = true) {
  if (move && open === null) cameFrom = document.activeElement;
  open = i;
  if (i !== "list") looking = i;
  const host = phone.matches ? $("sheet") : $("detail"), html = `<div class="card">${i === "list" ? list() : card(i)}</div>`;
  if (host.lastHTML !== html) { host.innerHTML = html; host.lastHTML = html; }
  $("advice").hidden = phase !== "plan" || !phone.matches;
  $("done").hidden = phase === "plan" || !phone.matches;
  $("detail").hidden = phone.matches;
  if (phone.matches) { if (!$("sheet").open) $("sheet").showModal(); } else if ($("sheet").open) $("sheet").close();
  document.querySelectorAll(".slip").forEach(b => b.setAttribute("aria-current", String(nodes[i]?.a.b === b || nodes[i]?.b.b === b)));
  if (move) { host.scrollTop = 0; document.querySelector(".pad .sheet").scrollTop = 0; if (!phone.matches) host.focus({ preventScroll: true }); }
}
function shut() {
  open = null;
  $("detail").hidden = true; $("advice").hidden = phase !== "plan"; $("done").hidden = phase === "plan";
  if ($("sheet").open) $("sheet").close();
  document.querySelectorAll(".slip").forEach(b => b.setAttribute("aria-current", "false"));
  if (cameFrom?.isConnected) cameFrom.focus({ preventScroll: true });
  cameFrom = null;
}

/* ---------- after approval ---------- */
const still = matchMedia("(prefers-reduced-motion: reduce)"), wait = ms => new Promise(f => setTimeout(f, still.matches ? 0 : ms));
/** Stamp the plan, gather the slips and seal them with a number made from every figure in the plan. */
async function approve() {
  if (phase !== "plan" || document.querySelector(".rubber")) return;
  if (open !== null) shut();
  hush(); $("approve").disabled = true;
  const text = letter(desk, goal.reading.title, data.sealed.fingerprint);
  seal = { text, print: await fingerprint(text) };
  if (phone.matches) $("stage").scrollIntoView({ block: "center", behavior: still.matches ? "auto" : "smooth" });
  const s = document.createElement("div");
  s.className = "rubber"; s.innerHTML = `Approved<small>${DAYS.sealed}</small>`;
  $("stage").append(s);
  await wait(1150);
  document.body.classList.add("gather");
  await wait(520);
  s.remove(); document.body.classList.remove("gather"); $("approve").disabled = false;
  enter("sealed");
}
/** Fetch the real results, and check that neither they nor the plan have changed since they were sealed. */
async function unseal() {
  if (later) return true;
  try {
    const raw = await (await fetch("data/results.json")).arrayBuffer(), print = await fingerprint(raw);
    checked = { plan: print && (await fingerprint(letter(desk, goal.reading.title, data.sealed.fingerprint))) === seal.print, results: print && print === data.sealed.fingerprint };
    later = new Later(desk, JSON.parse(new TextDecoder().decode(raw)));
    replay = await fetch("data/replay.json").then(r => r.json()).catch(() => null);
    return true;
  } catch { reply([["I could not fetch the results. Check your connection and try again."]]); return false; }
}
async function enter(next, { focus = true } = {}) {
  if (["first", "final"].includes(next) && !(await unseal())) return;
  if (next === "plan") { later = null; seal = null; $("after").html = ""; }
  phase = next; open = null; hush();
  document.body.classList.toggle("away", phase !== "plan"); document.body.classList.toggle("phase-sealed", phase === "sealed");
  $("after").hidden = phase === "plan"; $("detail").hidden = true; $("advice").hidden = phase !== "plan"; $("done").hidden = phase === "plan";
  if ($("sheet").open) $("sheet").close();
  $("done").innerHTML = phase === "sealed" ? sealedPad(desk, seal) : phase === "first" ? firstPad(desk, later) : phase === "final" ? finalPad(desk, later, as, checked, replay) : "";
  keep(); draw(); ideas();
  $("say-it").placeholder = phase === "plan" ? "Ask, or change it…" : "Ask about it…";
  if (phase === "plan") settle();
  if (focus) { document.querySelector(".pad .sheet").scrollTop = 0; if (phone.matches) phase === "sealed" ? scrollTo(0, 0) : document.querySelector(".pad").scrollIntoView({ block: "start" }); (phase === "plan" ? $("title") : $("done")).focus({ preventScroll: true }); }
}
const show = html => { if ($("after").html !== html) { $("after").html = html; $("after").innerHTML = html; } };   // drawn once, so nothing flickers when you talk
function drawAfter() {
  const s = $("stage"), W = s.clientWidth, tall = phone.matches;
  s.style.height = "";
  if (phase === "sealed") { show(cover(goal.reading.title, seal)); return; }
  if (phase === "final") { show(duel(desk, later, as, W, s.clientHeight, tall)); return; }
  const per = tall ? Math.max(.25 / W, (W * .5) / 1e6) * Math.min(1, 1.5e6 / Math.max(HIGH, plan.budget)) : 0, used = plan.spent / plan.budget;
  const T = tall ? { x: 0, y: 0, w: W, h: Math.max(90, plan.budget * per) } : { x: 6, y: 6, w: W - 40, h: s.clientHeight - 16 }, box = tall ? { ...T, h: T.h * used } : { ...T, w: T.w * used };
  if (tall) s.style.height = T.h + 24 + "px";
  show(`<div class="ground" style="left:${T.x}px;top:${T.y}px;width:${T.w}px;height:${T.h}px"></div><ul aria-label="First posts">${firstTable(desk, later, box, layout, scale)}</ul>`);
}
const STEPS = {
  first: () => enter("first"), final: () => { as = "advised"; enter("final"); }, "final-planned": () => { as = "planned"; enter("final"); }, again: () => begin(), print: () => print(),
  reopen: () => { const seen = Boolean(later); enter("plan").then(() => { if (seen) reply([["You have seen the results now, so a new plan is no longer a fair test. Change what you like, though."]]); }); },
  copy: async () => { const b = document.querySelector("[data-step=copy]"); try { await navigator.clipboard.writeText(orderText(desk, goal.reading.title)); b.textContent = "Copied"; } catch { b.textContent = "This browser does not allow copying"; } },
};

/* ---------- talking ---------- */
const HINT = "Simple requests still work, for example: cut to 6 lakh, why not this one, no gaming creators.";
const post = async body => { try { const r = await fetch("read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return r.ok ? await r.json() : { ok: false, why: "off" }; } catch { return { ok: false, why: "off" }; } };

/** Show an answer. choices: [[label, function]] */
function reply(lines, { you = "", choices = [], lift = [], mark = null } = {}) {
  $("answer").innerHTML = (you ? `<p class="you">${esc(you)}</p>` : "") + lines.map(l => `<p>${line(l)}</p>`).join("");
  $("choices").replaceChildren(...choices.map(([label, f]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", f); return b; }));
  $("reply").hidden = false; $("ideas").hidden = true;
  $("reply").scrollTop = 0;
  lifted = Object.assign([...lift], { mark });
}
function hush() { $("reply").hidden = true; if (lifted.length || lifted.mark != null) { lifted = []; draw(); } }

/** Carry out what was asked and answer. */
const ASKS = new Set(["why", "why_plan", "given_up", "risk", "what_if", "compare", "topics", "sources", "held", "proof", "prices", "check", "answer", "new_goal"]);
function perform(todo, { you = "", text = null } = {}) {
  if (phase !== "plan" && todo.some(d => !ASKS.has(d.action))) return reply([[later ? "This plan is approved and the results are out." : "This plan is approved and sealed."], ["Go back to the plan to change it."]], { you, choices: [["Back to the plan", STEPS.reopen]] });
  const r = act(desk, todo, { open: looking, reply: text });
  if (r.goal) return begin();
  sync();
  const choices = [];
  if (r.offer && phase === "plan") choices.push([r.offer.label, () => perform(r.offer.todo)]);
  if (r.changed && past.length) choices.push(["Undo", () => perform([{ action: "undo" }])]);
  if (r.mark != null) { looking = r.mark; choices.push(["See more", () => detail(r.mark)]); }
  reply(r.say, { you, choices, lift: r.lift, mark: r.mark ?? null });
  draw();
  if (r.changed) settle();
}

let waiting = false;
async function ask(words) {
  if (waiting || !words) return;
  if (open !== null) shut();
  if (/^(ok(ay)?,? )?(i )?(approve|approved|go ahead|done|looks good|perfect|final|finali[sz]e|theek hai|thik hai|chalega|ho gaya)\b[^?]{0,24}$/i.test(words) && phase === "plan") { $("say-it").value = ""; return reply([["Good. Approving seals the plan as it stands."]], { you: words, choices: [["Approve this plan", approve]] }); }
  const known = listen(words, { ids: creators.map(c => c.id), open: looking === null ? null : creators[looking].id });
  $("say-it").value = "";
  if (known) return perform(known, { you: words });
  waiting = true;
  reply([["Thinking…"]], { you: words });
  const a = await post({ kind: "talk", words, facts: facts(desk, looking).text });
  waiting = false;
  if (a.ok) return perform(trustworthy(a.reading, words, desk), { you: words, text: a.reading.reply });
  $("say-it").value = words;                                         // nothing is lost: they can send it again
  reply([[a.why === "busy" ? `The language model needs a break of about ${Math.max(5, a.wait || 20)} seconds.` : a.why === "daily" ? "The free allowance of the language model is used up for today." : a.why === "unclear" ? "I did not follow that. Could you say it another way?" : "I cannot reach the language model right now."], ...(a.why === "unclear" ? [] : [[HINT]])], { you: words });
}

/** A few things worth trying, made from this plan. */
function ideas() {
  if (phase !== "plan") { $("ideas").hidden = true; return; }
  const less = whole(Math.max(LOW * 2, Math.round((state.budget * .6) / 100000) * 100000)), f = famous(desk, plan);
  const all = [`Cut the budget to ${rupees(less)}`, ...(f === undefined ? [] : [`Why not ${creators[f].id}?`]), "Make the plan safer"];
  $("ideas").replaceChildren(...all.map(t => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.addEventListener("click", () => ask(t)); return b; }));
  $("ideas").hidden = false;
}

/* ---------- the goal ---------- */
let saved = [], half = null;                                         // half: a goal that still lacks a budget
const help = t => { $("goal-help").textContent = t; };
const same = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function begin() {
  document.body.className = "asking";
  $("start").hidden = false; document.querySelector("main").hidden = true;
  half = null; help("");
  $("question").textContent = "What are you launching, and what can you spend?"; $("go").textContent = "Lay out a plan"; $("samples").hidden = false;
  try { sessionStorage.removeItem("desk"); } catch { /* private window */ }
  phase = "plan"; later = seal = null; open = null; $("after").hidden = true;
  $("words-goal").focus({ preventScroll: true });
}

async function hear(words) {
  if (waiting) return;
  if (!words) return help("Tell me what you are promoting, who it is for and what you can spend.");
  if (half) {
    const n = readMoney(words) ?? findMoney(words);
    return n ? layOut(half.words, half.reading, n) : help("Type an amount, such as 6 lakh or 6,00,000.");
  }
  const kept = saved.find(x => same(x.words) === same(words));
  let a = kept ? { ok: true, reading: kept.reading } : null;
  readAlone = false;
  if (!a) {
    waiting = true; $("go").disabled = true; $("go").textContent = "Reading your goal…"; help("");
    a = await post({ kind: "goal", words });
    waiting = false; $("go").disabled = false; $("go").textContent = "Lay out a plan";
    if (!a.ok) {
      const reading = readGoal(words);
      if (!reading) return help("I cannot reach the language model right now, and I did not recognise the product. Name it simply, or try an example below.");
      a = { ok: true, reading }; readAlone = true;
    }
  }
  const reading = goalFrom(a.reading, words, data);
  if (!reading) return help("Tell me what you are promoting and who it is for, for example: a sunscreen for college students, 10 lakh.");
  const money = budgetIn(words, a.reading.budget_words);                                    // the figure always comes from the manager's own words
  if (!money) {
    half = { words, reading };
    $("question").textContent = `${reading.title}. What can you spend?`;
    $("words-goal").value = ""; $("samples").hidden = true; help("");
    return $("words-goal").focus();
  }
  layOut(words, reading, money);
}

/** Show the desk, empty of whatever was on it before. */
function sit() {
  $("slips").replaceChildren(); nodes = []; layout = null; open = looking = null; lifted = []; unasked = null;
  document.body.className = "first";
  $("start").hidden = true; document.querySelector("main").hidden = false;
  document.body.classList.remove("away", "phase-sealed"); $("say-it").placeholder = "Ask, or change it…";
  $("title").textContent = goal.reading.title; $("quote").textContent = `“${goal.words}”`;
  $("reply").hidden = true; $("detail").hidden = true; $("done").hidden = true; $("after").hidden = true; $("advice").hidden = false; $("money-help").textContent = "";
  sync();
}
function layOut(words, reading, money) {
  if (money > TOP) return help(`This works up to ${rupees(TOP)}.`);
  dropped = openGoal(desk, reading, whole(money));
  if (!dropped) return help(desk.trouble(desk.state) === "too few" ? "I found too few creators who fit that. Try naming the product or the buyers more simply." : `${rupees(money)} is too little for ${data.rules.minCreators} creators.`);
  goal = { words, reading, readAlone, dropped }; phase = "plan"; later = seal = null; as = "advised";
  sit();
  const point = openPoint(desk, reading.doubt);
  if (point && !point.ask) unasked = point;
  draw(); settle(); ideas();
  scrollTo(0, 0); $("title").focus({ preventScroll: true });
  if (!point?.ask && dropped.length) reply(dropped.map(s => [s]));
  if (point?.ask) {
    reply([...dropped.map(s => [s]), [`One question. Your answer moves ${rupees(point.moved)}.`], [point.question]], { choices: [
      [point.assumed, () => reply([[`${point.assumed}: that is how I planned it, so nothing changes.`]])],
      [point.other, () => { const was = desk.plan; desk.go(point.state); sync(); draw(); settle(); const d = plan.views - was.views; reply([[`${point.other}, then. I moved ${rupees(point.moved)} to creators who fit that better.`], [`The plan should now bring about ${many(plan.views)} views, ${Math.abs(d) < .005 * was.views ? "about the same as before" : `${many(Math.abs(d))} ${d < 0 ? "fewer" : "more"} than before`}.`]], { choices: [["Undo", () => perform([{ action: "undo" }])]] }); }]] });
  }
}

/* ---------- hands ---------- */
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.open !== undefined) detail(+b.dataset.open);
  else if (b.dataset.close !== undefined) shut();
  else if (b.dataset.step) STEPS[b.dataset.step]();
  else if (b.dataset.voice !== undefined) perform(voices(desk)[+b.dataset.voice].act.todo);
  else if (b.dataset.do) { const i = +b.dataset.who; shut(); perform([{ action: b.dataset.do, names: [creators[i].id], kinds: [], languages: [], how: null, amount: null }]); }
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && open !== null && !phone.matches) shut(); });
$("goal").addEventListener("submit", e => { e.preventDefault(); hear($("words-goal").value.trim()); });
$("words-goal").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("goal").requestSubmit(); } });
$("again").addEventListener("click", begin);
$("approve").addEventListener("click", approve);
$("ask").addEventListener("submit", e => { e.preventDefault(); ask($("say-it").value.trim()); });
$("hush").addEventListener("click", () => { hush(); ideas(); $("say-it").focus({ preventScroll: true }); });
$("sheet").addEventListener("cancel", e => { e.preventDefault(); shut(); });
$("sheet").addEventListener("click", e => { if (e.target === $("sheet")) shut(); });
$("pile").addEventListener("click", () => detail("list"));
$("more").addEventListener("click", () => { const o = document.querySelector(".pad").classList.toggle("open"); $("more").textContent = o ? "Show less" : "Show why"; $("more").setAttribute("aria-expanded", o); });
$("undo").addEventListener("click", () => { $("money-help").textContent = ""; perform([{ action: "undo" }]); });
$("reset").addEventListener("click", () => perform([{ action: "start_over" }]));

function typed() {
  const n = readMoney($("budget").value);
  if (n === null) { $("money-help").textContent = "Type an amount, such as 6 lakh or 6,00,000."; return; }
  if (n > TOP) { $("money-help").textContent = `This works up to ${rupees(TOP)}.`; return; }
  const b = whole(n);
  if (b === state.budget) { $("money-help").textContent = ""; $("budget").value = rupees(b); return; }
  hush();
  if (go({ ...state, budget: b })) { $("budget").value = rupees(b); settle(); }
}
$("money").addEventListener("submit", e => { e.preventDefault(); typed(); });
$("budget").addEventListener("change", typed);
$("budget").addEventListener("focus", e => e.target.select());

const edge = $("edge");
let drag = null;
edge.addEventListener("pointerdown", e => {
  if (e.button) return;
  hush(); e.preventDefault(); edge.focus({ preventScroll: true }); edge.setPointerCapture(e.pointerId);
  if (phone.matches) $("stage").style.minHeight = $("stage").offsetHeight + "px";   // the page must not shrink under the finger
  drag = { at: phone.matches ? e.clientY + scrollY : e.clientX, state, plan };
});
edge.addEventListener("pointermove", e => {
  if (!drag) return;
  const moved = (phone.matches ? e.clientY + scrollY : e.clientX) - drag.at, top = Math.max(HIGH, drag.state.budget);
  const b = Math.max(LOW, Math.min(top, Math.round((drag.state.budget + moved / $("stage").perRupee) / STEP) * STEP));
  if (b !== state.budget) go({ ...drag.state, budget: b }, { live: true, from: drag.plan, remember: false });
});
function drop() {
  if (!drag) return;
  if (state.budget !== drag.state.budget) desk.past.push({ state: drag.state, plan: drag.plan });
  drag = null; $("stage").style.minHeight = ""; words(); settle();
}
edge.addEventListener("pointerup", drop);
edge.addEventListener("pointercancel", drop);
edge.addEventListener("keydown", e => {
  const by = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, PageDown: -100000, PageUp: 100000 }[e.key];
  let b = by ? state.budget + by : e.key === "Home" ? LOW : e.key === "End" ? HIGH : null;
  if (b === null) return;
  e.preventDefault();
  b = Math.max(LOW, Math.min(Math.max(HIGH, state.budget), b));
  hush();
  if (b !== state.budget && go({ ...state, budget: b })) settle();
});

/* ---------- start ---------- */
try {
  const get = async f => (await fetch(f)).json();
  [data, saved] = await Promise.all([get("data/creators.json"), get("data/readings.json")]);
  data.final = await get("data/final.json").catch(() => null);
  desk = new Desk(data);
  $("samples").querySelector("ul").replaceChildren(...saved.map(x => { const li = document.createElement("li"), b = document.createElement("button"); b.type = "button"; b.textContent = x.words; b.addEventListener("click", () => { $("words-goal").value = x.words; hear(x.words); }); li.append(b); return li; }));
  let size = "";
  new ResizeObserver(() => {
    if (!plan || document.body.classList.contains("asking")) return;
    const now = [phone.matches, $("stage").clientWidth, phone.matches || $("stage").clientHeight, phase].join();
    if (now === size) return;
    size = now;
    if (open !== null) { const o = open; if ($("sheet").open) $("sheet").close(); open = o; }
    draw();
  }).observe($("stage").parentElement);
  new ResizeObserver(() => document.body.style.setProperty("--talk", $("talk").offsetHeight + "px")).observe($("talk"));
  let was = null;
  try { was = JSON.parse(sessionStorage.getItem("desk")); if (was && !desk.resume(was.desk)) was = null; } catch { was = null; /* start fresh */ }
  if (was) {
    ({ goal, as, seal } = was); ({ readAlone, dropped } = goal);
    const at = was.phase;
    sit(); draw(); settle(); ideas();
    if (at !== "plan") enter(at, { focus: false });
  } else if (!phone.matches) $("words-goal").focus({ preventScroll: true });
} catch (e) {
  help("The page could not be loaded. Check your connection and reload.");
  console.error(e);
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { /* the page works without it */ });
