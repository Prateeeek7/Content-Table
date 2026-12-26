// The online version, for a free Cloudflare Worker. Cloudflare serves the files in site/;
// this program only answers /read, with the same code as the local server.
// The key is a Worker secret called GROQ_API_KEY. It is never in a file and never sent to the page.
import { accept, read } from "./read.js";

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (code, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: code, headers: HEADERS });
const seen = new Map();                                      // repeated sentences do not use up the free allowance
let lists = null;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/read") return env.ASSETS.fetch(request);
    if (request.method !== "POST") return reply(405, {});
    const from = request.headers.get("Origin");
    if (from && from !== url.origin) return reply(403, {});  // other websites may not spend the allowance
    if (+request.headers.get("Content-Length") > 20000) return reply(413, {});
    const raw = await request.text();
    if (raw.length > 20000) return reply(413, {});
    let b = null;
    try { b = accept(JSON.parse(raw)); } catch { /* not JSON */ }
    if (!b) return reply(400, { ok: false, why: "unclear" });
    const same = JSON.stringify(b);
    if (seen.has(same)) return reply(200, seen.get(same));
    if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "one" })).success) return reply(200, { ok: false, why: "busy", wait: 60 });
    if (!lists) {
      const d = await (await env.ASSETS.fetch(new URL("/data/creators.json", url))).json();
      lists = { subjects: d.subjects.map(s => s[0]), rough: d.rough, languages: d.languages };
    }
    const a = await read(b, lists, env.GROQ_API_KEY);
    if (!a.ok) return reply(200, { ok: false, why: a.why, wait: a.wait });
    if (seen.size > 500) seen.clear();
    seen.set(same, JSON.stringify({ ok: true, reading: a.reading }));
    return reply(200, seen.get(same));
  },
};
