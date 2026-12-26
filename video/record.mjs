// Records the demo video from the real, running page. Nothing on screen is mocked: only the arrow, the captions, the voice and the first and last card are added.
// Needs Playwright, Google Chrome and ffmpeg. Start the website first, then, from a folder that has Playwright:
//   node <project>/video/record.mjs <temporary folder> [address]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const { chromium } = createRequire(join(process.cwd(), "x.js"))("playwright");
const [, , tmp, address = "http://localhost:4173/"] = process.argv, here = dirname(fileURLToPath(import.meta.url)), at = f => join(tmp, f);
rmSync(at("frames"), { recursive: true, force: true }); mkdirSync(at("frames"), { recursive: true });

/* ---------- the voice: lines.json holds the words, voice/ the spoken lines (see speak.py). The filming waits for each line. ---------- */
const LINES = JSON.parse(readFileSync(join(here, "lines.json"), "utf8")), spoken = k => join(here, `voice/${String(k).padStart(2, "0")}.wav`);
const lasts = LINES.map((_, k) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", spoken(k)]));

const browser = await chromium.launch({ channel: "chrome" }), W = 1920, H = 972, SCALE = 1.2;
const page = await browser.newPage({ viewport: { width: W / SCALE, height: H / SCALE }, deviceScaleFactor: SCALE });
await page.goto(address); await page.waitForSelector("#samples li button"); await page.waitForTimeout(700);
await page.evaluate(() => { document.body.insertAdjacentHTML("beforeend", `<svg id="arrow" viewBox="0 0 24 32" style="position:fixed;left:0;top:0;width:25px;z-index:2147483647;pointer-events:none;transition:transform .75s cubic-bezier(.4,0,.2,1);transform:translate(1100px,560px)"><path d="M2 1.5v23l6-5.5 4 9.5 4.6-2-4-9.2H21z" fill="#1d2326" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`); });

/* ---------- film ---------- */
const cdp = await page.context().newCDPSession(page), frames = [], captions = [];
cdp.on("Page.screencastFrame", f => { const n = at(`frames/${String(frames.length).padStart(5, "0")}.jpg`); writeFileSync(n, Buffer.from(f.data, "base64")); frames.push([n, f.metadata.timestamp]); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 96, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
const now = () => Date.now() / 1000, start = now(), wait = ms => page.waitForTimeout(ms);
let free = 0; // when the voice has finished its line
const quiet = () => wait(Math.max(0, (free + .4 - now()) * 1000)), rest = async ms => { await wait(ms); await quiet(); };
const line = async k => { await quiet(); captions.push([now(), LINES[k].caption]); free = now() + lasts[k]; };
const top = async l => { const d = page.locator("dialog[open]"); if (await d.count()) await d.evaluate(e => e.append(document.querySelector("#arrow"))); return l; };
const point = async l => { await top(l); const b = await l.boundingBox(); await page.evaluate(([x, y]) => { document.querySelector("#arrow").style.transform = `translate(${x}px,${y}px)`; }, [b.x + Math.min(b.width * .55, 150), b.y + b.height * .55]); await wait(900); };
const click = async l => { await point(l); await page.evaluate(() => document.querySelector("#arrow").animate([{ scale: 1 }, { scale: .82 }, { scale: 1 }], 220)); await l.click(); };
const type = async (l, s, delay = 42) => { await click(l); await page.keyboard.type(s, { delay }); await wait(450); await page.keyboard.press("Enter"); };
const talk = page.locator("#say-it"), press = n => page.getByRole("button", { name: n }).first();

await line(1); await wait(700);
await type(page.locator("#words-goal"), "We are launching a sunscreen for college students and we have ₹ 10 lakh.", 48);
await line(2); await rest(4600);
await line(3); await point(page.locator(".slip.held:visible").first()); await rest(3000);
await line(4); await point(page.locator("#answer")); await rest(3000);
await line(5); await click(press("Outdoor sports")); await rest(4600);
await page.locator("#hush").click(); await page.locator("#voices").evaluate(e => e.scrollIntoView({ behavior: "smooth", block: "start" }));
await line(6); await rest(4600);
await line(7); await rest(4600);
await page.locator(".pad .sheet").evaluate(e => e.scrollTo({ top: 0, behavior: "smooth" }));
await line(8); await type(talk, "why not Beauty 25?"); await wait(500);
await line(9); await rest(4600);
await line(10); await type(talk, "cut the budget to ₹6,00,000"); await wait(500);
await line(11); await rest(4600);
await line(12); await type(talk, "undo", 70); await wait(1300);
await page.locator("#hush").click(); await click(page.locator("#approve")); await wait(2400);
await line(13); await rest(4000);
await line(14); await click(page.locator("[data-step=first]").first()); await rest(4000);
await line(15); await click(page.locator('[data-step^="final"]').last()); await rest(5000);
await line(16); await point(page.locator("#done .then").nth(1)); await rest(2600);
const end = now();
await cdp.send("Page.stopScreencast"); await page.close();

/* ---------- cards and captions, in the website's own type ---------- */
const card = await browser.newPage({ viewport: { width: 1920, height: 1080 } }), css = await (await fetch(new URL("style.css", address))).text(), url = f => pathToFileURL(join(here, "..", f)).href;
const fonts = css.split("\n").filter(l => l.startsWith("@font-face")).join("\n").replaceAll("url(fonts/", `url(${url("site/fonts/")}`);
const sheet = async (html, name, clip) => { writeFileSync(at("card.html"), `<!doctype html><meta charset="utf-8"><style>${fonts} *{box-sizing:border-box;margin:0} body{width:1920px;height:1080px;overflow:hidden;font-family:Mukta;color:#1d2326;background:repeating-linear-gradient(90deg,#6d261c 0 3px,#0000 3px 300px) 150px 0,repeating-linear-gradient(#6d261c 0 3px,#0000 3px 300px) 0 120px,#7c2d22}
.bar{width:1920px;height:108px;background:#17483a;color:#fff;font:600 43px/1 Khand;display:flex;align-items:center;padding:8px 60px 0}
.slip{position:absolute;background:#fbfaf4;box-shadow:14px 16px 0 #571b13;padding:70px 80px} h1{font:600 150px/.9 Khand} p{font:600 50px/1.18 Khand;margin-top:26px} small{display:block;font:400 30px/1.45 Mukta;color:#50595c;margin-top:28px} i{font:400 46px/1.35 Kalam;color:#1d3fae;display:block;margin-top:30px}</style><body>${html}`);
  await card.goto(pathToFileURL(at("card.html")).href); await card.waitForTimeout(250); await card.screenshot({ path: at(name), ...(clip ? { clip } : {}) }); };
await sheet(`<div class="slip" style="left:240px;top:250px;width:1300px;rotate:-1deg"><h1>On the Table</h1><p>Say what you are launching. See where the money goes.</p><i>Planning day: 15 March 2019</i></div>`, "first.png");
await sheet(`<div class="slip" style="left:130px;top:130px;width:1120px;rotate:-.6deg"><h1 style="font-size:104px">One plan can get lucky.</h1><p>So we ran a last test on 57,825 later posts we had never used.</p><p>Plans like this beat the most followed creators in 84&nbsp;of&nbsp;88.</p><p>Our 80% range held 77% of posts. We say so.</p><small>Real Indian YouTube creators, names hidden. Ordinary posts, not paid ones. Prices are assumed.</small></div><img src="${url("report/pictures/phone-table.png")}" style="position:absolute;right:170px;top:90px;height:900px;box-shadow:14px 16px 0 #571b13;rotate:1.2deg">`, "last.png");
for (const [k, [, text]] of captions.entries()) await sheet(`<div class="bar">${text}</div>`, `c${k}.png`, { x: 0, y: 0, width: 1920, height: 108 });
await browser.close();

/* ---------- put together ---------- */
const OPEN = lasts[0] + 1.2, CLOSE = lasts.at(-1) + 1.8, list = [];
frames.forEach(([f, t], k) => { const from = Math.max(t, start), to = k + 1 < frames.length ? frames[k + 1][1] : end; if (to > from) list.push(`file '${f}'\nduration ${(to - from).toFixed(4)}`); });
writeFileSync(at("frames.txt"), list.join("\n") + `\nfile '${frames.at(-1)[0]}'\n`);
const s = t => (t - start).toFixed(2), n = captions.length, whole = OPEN + (end - start) + CLOSE;
const overlay = captions.map(([t], k) => `[v${k}][${k + 3}:v]overlay=0:972:enable='between(t,${s(t)},${k + 1 < n ? s(captions[k + 1][0]) : 9999})'[v${k + 1}]`).join(";");
const starts = [.6, ...captions.map(([t]) => t - start + OPEN), end - start + OPEN + .5]; // when each line is spoken
const sound = `${starts.map((t, k) => `[${3 + n + k}:a]aresample=48000,adelay=${Math.round(t * 1000)}:all=1[s${k}]`).join(";")};${starts.map((_, k) => `[s${k}]`).join("")}amix=inputs=${starts.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,apad,atrim=duration=${whole.toFixed(2)},aformat=channel_layouts=stereo[voice]`;
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", at("frames.txt"), "-loop", "1", "-t", String(OPEN), "-i", at("first.png"), "-loop", "1", "-t", String(CLOSE), "-i", at("last.png"), ...captions.flatMap((_, k) => ["-i", at(`c${k}.png`)]), ...starts.flatMap((_, k) => ["-i", spoken(k)]),
  "-filter_complex", `[0:v]fps=30,scale=1920:972:flags=lanczos,pad=1920:1080:0:0:color=0x17483a,trim=duration=${s(end)},setsar=1[v0];${overlay};[1:v]fps=30,setsar=1,format=yuv420p[a];[2:v]fps=30,setsar=1,format=yuv420p[z];[v${n}]format=yuv420p[m];[a][m][z]concat=n=3:v=1[out];${sound}`,
  "-map", "[out]", "-map", "[voice]", "-c:a", "aac", "-b:a", "160k", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(here, "on-the-table-demo.mp4")], { stdio: "inherit" });
const clock = t => `${Math.floor(Math.round(t) / 60)}:${String(Math.round(t) % 60).padStart(2, "0")}`;
writeFileSync(join(here, "script.md"), `# Words for the demo video\n\nThe voice is a computer voice: Kokoro-82M, a free speech model. To use your own instead, record each line, save the recordings over voice/00.wav to voice/17.wav, and run record.mjs again. It fits the pictures to the voice.\n\n| Time | Say |\n|---|---|\n${starts.map((t, k) => `| ${clock(t)} | ${LINES[k].say} |`).join("\n")}\n`);
writeFileSync(at("starts.json"), JSON.stringify(starts.map((t, k) => ({ from: +t.toFixed(2), to: +(t + lasts[k]).toFixed(2), words: LINES[k].say }))));
console.log("frames", frames.length, "film", s(end), "s, whole video", whole.toFixed(1), "s");
