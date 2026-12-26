// Runs the website on this computer: serves the pages in site/ and passes sentences to the language model.
// The key is read from .env here and never leaves this program except to Groq.
// Usage, from the project folder: node server/local.js [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { accept, read } from "./read.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), SITE = join(ROOT, "site"), PORT = +(process.argv[2] ?? 4173), ENV = join(ROOT, ".env");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8" };
const key = process.env.GROQ_API_KEY || (existsSync(ENV) && readFileSync(ENV, "utf8").match(/^\s*GROQ_API_KEY=(.*)$/m)?.[1].trim().replace(/^['"]|['"]$/g, "")) || "";
const data = JSON.parse(readFileSync(join(SITE, "data", "creators.json"), "utf8"));
const lists = { subjects: data.subjects.map(s => s[0]), rough: data.rough, languages: data.languages }, seen = new Map();

// the same safety headers as online, read from the file Cloudflare uses
const SAFE = Object.fromEntries(readFileSync(join(SITE, "_headers"), "utf8").split("\n").filter(l => /^\s+\S/.test(l)).map(l => { const i = l.indexOf(":"); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const reply = (res, code, body, type = TYPES[".json"]) => { res.writeHead(code, { ...SAFE, "Content-Type": type, "Cache-Control": "no-store" }); res.end(body); };

async function sentence(req, res) {
  const mine = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
  if (req.headers.origin && !mine.includes(req.headers.origin)) return reply(res, 403, "{}");   // other websites may not spend the allowance
  let raw = "";
  for await (const part of req) { raw += part; if (raw.length > 20000) return reply(res, 413, "{}"); }
  let b = null;
  try { b = accept(JSON.parse(raw)); } catch { /* not JSON */ }
  if (!b) return reply(res, 400, JSON.stringify({ ok: false, why: "unclear" }));
  const same = JSON.stringify(b);
  if (!seen.has(same)) {
    const t = Date.now(), a = await read(b, lists, key);
    console.log(`${b.kind}: ${a.ok ? "read" : a.why}, ${Date.now() - t} ms, ${a.tokens ?? 0} tokens${a.model ? ", " + a.model.split("/")[1] : ""}${a.trouble ? ", " + a.trouble : ""}`);   // never the words or the key
    if (!a.ok) return reply(res, 200, JSON.stringify({ ok: false, why: a.why, wait: a.wait }));
    if (seen.size > 500) seen.clear();
    seen.set(same, JSON.stringify({ ok: true, reading: a.reading }));
  }
  reply(res, 200, seen.get(same));
}

createServer(async (req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return reply(res, 400, "Bad address", "text/plain"); }
  if (path === "/read") return req.method === "POST" ? sentence(req, res) : reply(res, 405, "{}");
  const file = normalize(join(SITE, path.endsWith("/") ? path + "index.html" : path));
  if (req.method !== "GET" || !file.startsWith(SITE + sep) || !TYPES[extname(file)]) return reply(res, 404, "Not found", "text/plain");
  try { reply(res, 200, await readFile(file), TYPES[extname(file)]); } catch { reply(res, 404, "Not found", "text/plain"); }
}).listen(PORT, "127.0.0.1", () => console.log(`On the Table: http://localhost:${PORT}${key ? "" : "  (no key in .env, so only simple sentences are understood)"}`));
