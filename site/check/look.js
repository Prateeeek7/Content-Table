// Layout check, run inside the page (see README): walks goals, budgets and phases, and lists any text that is cut off.
const wait = ms => new Promise(f => setTimeout(f, ms)), $ = q => document.querySelector(q), all = q => [...document.querySelectorAll(q)];
function cut() {
  const bad = [];
  for (const b of all(".slip")) {
    if (!b.offsetParent || +getComputedStyle(b).opacity < .5 || b.closest("[inert]")) continue;
    const p = b.querySelector(".paper").getBoundingClientRect();
    for (const t of b.querySelectorAll(".who, .cost, .state, .views, .verdict")) {
      if (!t.offsetParent || !t.textContent.trim()) continue;
      const r = document.createRange(), low = t.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(t).fontSize) * .12); r.selectNodeContents(t);   // letters end a little above their line
      for (const q of r.getClientRects()) if (q.width && (q.right > p.right + 1.5 || low > p.bottom + 1 || q.left < p.left - 1)) { bad.push(`${t.className} "${t.textContent}" in ${Math.round(p.width)}x${Math.round(p.height)}`); break; }
    }
  }
  return bad;
}
export async function look(budgets = ["3 lakh", "5 lakh", "7.5 lakh", "10 lakh", "14 lakh"], samples = [0, 1, 2, 3]) {
  const out = { width: innerWidth, checked: 0, cut: {}, sideways: [], small: new Set() };
  const note = what => { const c = cut(); out.checked += all(".slip").filter(b => b.offsetParent).length; if (c.length) out.cut[what] = c.slice(0, 4); if (document.documentElement.scrollWidth > innerWidth) out.sideways.push(what); for (const q of ["#reply", "#why", "#done", ".pad", "#detail"]) { const e = $(q); if (e?.offsetParent && e.scrollWidth > e.clientWidth + 1) out.sideways.push(`${q} at ${what}`); } all("main *").forEach(e => { if (e.offsetParent && e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13) out.small.add(e.className || e.tagName); }); };
  document.head.insertAdjacentHTML("beforeend", "<style>*{transition:none!important;animation:none!important}</style>");
  for (const s of samples) {
    if (!document.body.classList.contains("asking")) { $("#again").click(); await wait(60); }
    all("#samples li button")[s].click(); await wait(500); note(`goal ${s}`);
    for (const b of budgets) {
      $("#budget").value = b; $("#budget").dispatchEvent(new Event("change", { bubbles: true })); await wait(520); note(`goal ${s}, ${b}`);
      $("#say-it").value = "what could go wrong?"; $("#ask").requestSubmit(); await wait(120); note(`goal ${s}, ${b}, answer`);
      if (b !== budgets[2] && b !== budgets[0]) continue;
      $("#approve").click(); await wait(1900); note(`goal ${s}, ${b}, sealed`);
      $("[data-step=first]").click(); await wait(350); note(`goal ${s}, ${b}, first`);
      $("[data-step^=final]").click(); await wait(350); note(`goal ${s}, ${b}, final`);
      $("[data-step=reopen]").click(); await wait(250); $("#hush").click();
    }
  }
  out.small = [...out.small];
  return out;
}
