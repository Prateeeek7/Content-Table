import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { fileURLToPath } from "node:url";
import { accept, read } from "../../server/read.js";

const KEY = "stand-in-key", lists = { subjects: ["food", "tech"], rough: ["politics"], languages: ["Hindi"] };
const answer = (status, content, headers = {}) => ({ ok: status === 200, status, headers: new Headers(headers), json: async () => ({ choices: [{ message: { content } }], usage: { total_tokens: 9 } }) });
const ask = (send, kind = "goal") => read({ kind, words: "snacks, 4 lakh", facts: "" }, lists, KEY, send);

test("only sensible requests are accepted", () => {
  assert.deepEqual(accept({ kind: "goal", words: "  a \n b ", facts: "ignored" }), { kind: "goal", words: "a b", facts: "" });
  for (const b of [null, {}, { kind: "goal" }, { kind: "goal", words: " " }, { kind: "other", words: "x" }, { kind: "goal", words: "x".repeat(401) }, { kind: "talk", words: "x".repeat(301) }, { kind: "talk", words: "x", facts: "x".repeat(6001) }, { kind: "goal", words: ["x"] }]) assert.equal(accept(b), null);
});

test("a good answer, a second model when the first is full, and honest failures", async () => {
  const good = { is_goal: true, title: "Snacks", budget_words: "4 lakh", groups: [{ role: "product", subjects: ["food"] }], avoid: [], languages: [], size: "any", doubt: [] }, open = { question: "Q?", assumed: "a", other: "b", groups: [] };
  assert.deepEqual((await ask(async () => answer(200, JSON.stringify(good)))).reading, { ...good, doubt: null });
  assert.deepEqual((await ask(async () => answer(200, JSON.stringify({ ...good, doubt: [open] })))).reading.doubt, open);
  const wrapped = await ask(async () => ({ ...answer(400, ""), json: async () => ({ error: { code: "json_validate_failed", failed_generation: JSON.stringify({ ...good, doubt: open }) } }) }));
  assert.ok(wrapped.ok && wrapped.reading.doubt.question === "Q?");
  assert.deepEqual((await ask(async () => answer(200, '{"do":[{"action":"why","names":"Beauty 01"}]}'), "talk")).reading, { do: [{ action: "why", names: ["Beauty 01"], kinds: [], languages: [], how: null, amount: null }], reply: null });
  assert.equal((await ask(async () => answer(200, '{"do":[{"action":"delete_everything"}]}'), "talk")).why, "unclear");
  const used = [];
  const second = await ask(async (_, o) => { used.push(JSON.parse(o.body).model); return used.length === 1 ? answer(429, "") : answer(200, JSON.stringify(good)); });
  assert.ok(second.ok && used[0] !== used[1]);
  assert.deepEqual(await ask(async () => answer(429, "", { "retry-after": "12" })), { ok: false, why: "busy", wait: 12 });
  assert.equal((await ask(async () => answer(429, "", { "retry-after": "4000" }))).why, "daily");
  let asked = 0;
  assert.ok((await ask(async () => (++asked < 3 ? answer(429, "", { "retry-after": "0.4" }) : answer(200, JSON.stringify(good))))).ok, "a short wait is sat out");
  assert.equal((await ask(async () => answer(429, "", { "retry-after": "0.4" }))).why, "busy");
  assert.equal((await ask(async () => answer(401, KEY))).why, "off");
  assert.equal((await ask(async () => { throw new Error(KEY); })).why, "off");
  let n = 0;
  assert.equal((await ask(async () => { n++; return answer(200, "not json"); })).why, "unclear");
  assert.ok(n <= 3);
  assert.equal((await read({ kind: "goal", words: "x" }, lists, "", () => assert.fail("asked without a key"))).why, "off");
});

test("the local server gives away nothing but the site", async t => {
  const port = 4391, p = spawn(process.execPath, [fileURLToPath(new URL("../../server/local.js", import.meta.url)), port], { env: { ...process.env, GROQ_API_KEY: KEY } });
  t.after(() => p.kill());
  await new Promise((ok, no) => { p.stdout.once("data", ok); p.once("exit", () => no(new Error("the server stopped"))); });
  const get = (path, method = "GET", headers = {}, body = "") => new Promise((ok, no) => { const r = request({ port, host: "127.0.0.1", path, method, headers }, a => { let s = ""; a.on("data", x => (s += x)); a.on("end", () => ok([a.statusCode, s])); }); r.on("error", no); r.end(body); });
  assert.equal((await get("/"))[0], 200);
  for (const path of ["/../.env", "/%2e%2e/.env", "/..%2f.env", "/.env", "/../server/read.js", "/%2e%2e%2fserver%2fpackage.json", "/%", "/nothing.js"]) { const [code, s] = await get(path); assert.ok(code >= 400 && !s.includes("KEY"), `${path} gave ${code}`); }
  assert.equal((await get("/read", "POST", { Origin: "https://example.com" }, '{"kind":"goal","words":"x"}'))[0], 403);
  assert.equal((await get("/read", "POST", {}, "{"))[0], 400);
  assert.equal((await get("/read"))[0], 405);
  assert.equal((await get("/"))[0], 200);
});
