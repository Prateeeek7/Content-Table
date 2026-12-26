// Optional: walks through the page in Chrome, Safari's engine and Firefox, on a desktop and a phone screen.
// Needs Playwright (npm install playwright, npx playwright install webkit firefox); the website itself needs nothing.
// Usage: node site/check/browsers.mjs <chrome|webkit|firefox> <folder for pictures> [address] [desktop|phone]
import { createRequire } from "node:module";
import { join } from "node:path";
const { chromium, webkit, firefox } = createRequire(join(process.cwd(), "x.js"))("playwright");
const [, , name, to, address = "http://localhost:4173/", only] = process.argv;
const browser = await { chrome: () => chromium.launch({ channel: "chrome" }), webkit: () => webkit.launch(), firefox: () => firefox.launch() }[name]();

for (const [kind, width, height, phone] of [["desktop", 1440, 900, false], ["phone", 390, 844, true]]) {
  if (only && only !== kind) continue;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, ...(name === "firefox" ? {} : { isMobile: phone }) });
  context.setDefaultTimeout(6000);
  // this engine's mouse reports wrong positions even on an empty page, so there we tap (phone) or press the button directly (desktop)
  const press = l => (name !== "webkit" ? l.click() : phone ? l.tap() : l.dispatchEvent("click"));
  const page = await context.newPage(), wrong = [], shot = n => page.screenshot({ path: join(to, `${name}-${kind}-${n}.png`) }), pause = ms => page.waitForTimeout(ms);
  page.on("console", m => m.type() === "error" && wrong.push(m.text())); page.on("pageerror", e => wrong.push(String(e)));
  await page.goto(address); await page.waitForSelector("#samples li button"); await pause(500); await shot("1-goal");
  await press(page.locator("#samples li button").first()); await pause(1300); await shot("2-plan");
  const say = async s => { await page.fill("#say-it", s); await page.press("#say-it", "Enter"); await pause(900); return page.locator("#answer").innerText(); };
  const answers = [await say("why not Beauty 25?"), await say("cut the budget to ₹6,00,000"), await say("undo")];
  await press(page.locator("#hush")); await press(page.locator(".slip.now").first()); await pause(400); await shot("3-card"); await page.keyboard.press("Escape"); await pause(200);
  await press(page.locator("#approve")); await pause(2600); await shot("4-sealed");
  await press(page.getByRole("button", { name: "Open it four weeks later" })); await pause(1500); await shot("5-first");
  await press(page.locator('#done [data-step="final"]').last()); await pause(1500); await shot("6-final");
  const end = (await page.locator("#done").innerText()).replace(/\s+/g, " ").slice(0, 330);
  const look = await page.evaluate(async budgets => { sessionStorage.clear(); const m = await import("./check/look.js"); return m.look(budgets, [0, 3]); }, ["3 lakh", "6 lakh", "14 lakh"]);
  let offline = "not tried";
  if (name === "chrome") {
    offline = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => "ready"), new Promise(f => setTimeout(() => f("no worker"), 6000))]));
    await context.setOffline(true); await page.reload(); await page.waitForSelector("#samples li button", { state: "attached", timeout: 5000 }); await pause(400);
    offline += ", opens without a connection: " + (await page.locator("#samples li").count()) + " samples"; await context.setOffline(false);
  }
  console.log(JSON.stringify({ name, kind, answers: answers.map(a => a.split("\n").filter(Boolean).slice(1).join(" ")), end, look, offline, wrong }, null, 1));
  await context.close();
}
await browser.close();
