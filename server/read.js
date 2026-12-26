// Turns a manager's sentence into a reading the page can act on, using a free language model.
// The model decides what was meant. It never supplies a figure: amounts are copied word for word from
// the sentence and worked out by our code, and answers carry gaps that our code fills.
// Written with web standards only, so the same file can run on a Cloudflare Worker later.

const URL_ = "https://api.groq.com/openai/v1/chat/completions", SMALL = "openai/gpt-oss-20b", LARGE = "openai/gpt-oss-120b";
const LIMIT = { goal: 400, talk: 300, facts: 6000 }, WAIT = 12000, PATIENCE = 7;

const list = (items, max) => ({ type: "array", items, ...(max ? { maxItems: max } : {}) });
const pick = names => ({ type: "string", enum: names });
const maybe = t => ({ anyOf: [t, { type: "null" }] });
const obj = p => ({ type: "object", properties: p, required: Object.keys(p), additionalProperties: false });
const text = { type: "string" };

function goalQuestion(words, { subjects, rough, languages }) {
  const group = obj({ role: pick(["product", "audience", "moment"]), subjects: list(pick(subjects)) });
  return {
    system: `You read an Indian brand manager's campaign goal and decide which kinds of YouTube creators to consider. The goal may be in English, Hindi or a mix. Reply in JSON.

is_goal: false if the text is not about promoting something.
title: the product and who it is for, in 2 to 7 plain English words, no figures. Example: "Sunscreen for college students".
budget_words: the exact words that state the money, copied letter for letter. null if no money is stated.
groups: 1 to 3 kinds of creators, most important first, each with 1 to 3 subjects from the list, no subject twice.
  product = creators whose subject is the product itself. audience = creators whose subject is the buyers' own life: students mean study and college, parents mean parents and children, farmers mean farming and gardens, gamers mean gaming. Do not add what such people might also enjoy. moment = when or where it is used.
  For a moment, name every listed subject that fits, for example travel and outdoors, sport, and fitness and health for something used in the sun. Only a product tied to a place, season or activity has a moment, such as a sunscreen, a raincoat or a tent; a phone, an app, a snack or clothes have none. Leave a group out rather than stretch for it.
avoid: subjects that would hurt this brand. Always include "adult content". Add others only with a clear reason, for example "alcohol and smoking" and "betting" for anything aimed at children.
languages: only if the goal names a language or an Indian state or city where one is spoken. The language the goal is written in does not count. Otherwise empty.
size: "small" or "big" if the goal wants only those, "not_big" if it rules out big or famous ones (such as "no celebrities" or "bade creators nahi"), otherwise "any".
doubt: the one thing you would ask the manager because the goal leaves it open and the answer would send you to different creators, such as how the product is mainly used or who really buys it. Never ask about money, language, size, timing or anything the goal already says. A list with one entry, or an empty list if nothing is open.
  question: at most 14 words, plain English, no figures, answerable with either of the two answers.
  assumed: the likelier answer, the one your groups above already follow, at most 5 words. other: the other likely answer, at most 5 words.
  groups: what you would pick if the answer is the other one. Must differ from your groups, with a subject the buyers in that answer really watch first.
  Example for "a protein bar for office workers": question "Is it more of a gym snack or an everyday snack?", assumed "Everyday snack", other "Gym snack", groups with fitness and health first.`,
    user: words,
    schema: obj({ is_goal: { type: "boolean" }, title: text, budget_words: maybe(text), groups: list(group), avoid: list(pick([...rough, ...subjects])), languages: list(pick(languages)), size: pick(["any", "small", "big", "not_big"]),
      doubt: list(obj({ question: text, assumed: text, other: text, groups: list(group) })) }),
  };
}

const ACTIONS = {
  budget: "change the total budget; how = to when the amount is the new total, up or down when it is only the difference; amount",
  put_on: "put the named creators in the plan",
  take_off: "remove the named creators",
  let_decide: "drop the manager's own decision about the named creators",
  check: "the manager doubts a creator, for example thinks the followers are fake, or asks if the numbers are real; also who the forecasts are unsure about, with names empty",
  trust: "the manager vouches for a creator whose numbers were marked for checking",
  keep_out: "no creators of these kinds",
  only: "only creators of these kinds",
  add_kind: "also bring in a creator of these kinds",
  language: "only creators who use these languages; empty list = any language",
  size: "limit how big creators are; how = small, big or any, or amount = a follower limit with how = under or over",
  creators: "how many creators; how = more, fewer, exactly, at_least or at_most; amount if stated",
  posts: "how many posts each; how = more, fewer, exactly or at_most; amount if stated; names if for certain creators only, such as \"do more with her\"",
  max_each: "most money for one creator; amount",
  safer: "make the plan safer or less risky, or spread the money wider",
  undo: "take back the last change",
  start_over: "back to the first plan",
  new_goal: "plan a different campaign",
  why: "why the named creators are in or out, or what is known about them",
  why_plan: "why this plan",
  given_up: "what was given up or what comes next in line",
  risk: "what could go wrong, which creator is the biggest gamble, whether the plan leans too much on one creator, how sure we are",
  what_if: "what another budget would bring, without changing it; how = to, up or down; amount",
  compare: "compare the named creators",
  topics: "which topics are growing, what the creators should make",
  sources: "who decides when Scout, Intel and the Auditor disagree, where they disagreed, or what one of them said",
  held: "why some money is held back, when it is paid",
  proof: "how well the forecasts were tested, whether to trust them",
  prices: "where the prices come from",
  answer: "any other question",
};

function talkQuestion(words, { subjects, rough, languages }, facts) {
  return {
    system: `You help an Indian brand manager question or change a plan for paid YouTube creators. The manager may write English, Hindi or a mix. Decide what they want and reply in JSON. Our code then makes the change, works out every figure and answers.

do: the actions, in order. Usually one. Actions about named creators need names. Actions:
${Object.entries(ACTIONS).map(([k, v]) => `- ${k}: ${v}`).join("\n")}

names: creators, exactly as written in the plan, such as "Beauty 07". "her", "him", "them" or "this one" means the creator the manager is looking at. Empty if none.
kinds: subjects from the allowed list. Empty if none.
languages: from the allowed list. Empty if none.
how: one of the words given for that action, otherwise null.
amount: the exact words that state the amount, copied letter for letter from the manager. null if none.
Never choose creators yourself: only name creators the manager named or is looking at. Never guess an action. A question is not a change: "what if" and "why" change nothing.

reply: only for the action "answer", otherwise null. At most 2 short plain sentences, using only the facts given.
  Each figure in the facts has a label, such as {views}=27 lakh or {4}=₹1,20,000. Use the figures to think and compare. In your answer write only the label in brackets, never the figure or a number word; our code puts the figure in.
  Example: "The plan should bring about {views} views from {creators} creators."
  A label stands for a figure, never for a name. It belongs to the creator on its line, so name that creator in the same sentence, for example "Travel 02 carries {9} of the expected views." Creators under "Left out" are not in the plan.
  Speak to the manager as "you". Do not mention the facts, labels or lists. Answer the question itself. If the facts do not hold the answer, say so plainly, and add the closest thing they do say. Do not offer to do anything. Never vouch for a creator and never promise a result.
  We know: subjects and language of their titles, followers, forecast views for a post, assumed prices, what is in the plan.
  We do not know: viewers' age, gender or city, sales, real fees, whether a creator is free or willing, anything after 15 March 2019.`,
    user: `${facts}\n\nThe manager says: ${words}`,
    schema: obj({
      do: list(obj({ action: pick(Object.keys(ACTIONS)), names: list(text), kinds: list(pick([...subjects, ...rough])), languages: list(pick(languages)),
        how: maybe(pick(["to", "up", "down", "small", "big", "not_big", "not_small", "any", "under", "over", "more", "fewer", "exactly", "at_least", "at_most"])), amount: maybe(text) })),
      reply: maybe(text),
    }),
  };
}

const seconds = s => [...String(s ?? "").matchAll(/([\d.]+)(ms|h|m|s)?/g)].reduce((a, [, n, u]) => a + n * ({ ms: .001, m: 60, h: 3600 }[u] ?? 1), 0);

/** Checks the shape of an answer ourselves, and unwraps what the model likes to wrap. Throws when it is no use. */
function shaped(kind, r) {
  const all = (x, f) => Array.isArray(x) && x.every(f), word = x => typeof x === "string", need = ok => { if (!ok) throw new Error("shape"); };
  const groups = g => all(g, x => x && all(x.subjects, word));
  if (kind === "talk") {
    need(all(r.do, d => d && Object.hasOwn(ACTIONS, d.action)) && r.do.length);
    return { do: r.do.map(d => ({ action: d.action, names: [d.names ?? []].flat().filter(word), kinds: [d.kinds ?? []].flat().filter(word), languages: [d.languages ?? []].flat().filter(word), how: word(d.how) ? d.how : null, amount: word(d.amount) ? d.amount : null })), reply: word(r.reply) ? r.reply : null };
  }
  need(typeof r.is_goal === "boolean" && word(r.title) && groups(r.groups));
  const d = [r.doubt].flat()[0];
  return { is_goal: r.is_goal, title: r.title, budget_words: word(r.budget_words) ? r.budget_words : null, groups: r.groups, avoid: [r.avoid ?? []].flat().filter(word), languages: [r.languages ?? []].flat().filter(word), size: r.size, doubt: d && word(d.question) && word(d.assumed) && word(d.other) && groups(d.groups) ? d : null };
}

/** Returns { ok: true, reading } or { ok: false, why: "off" | "busy" | "daily" | "unclear", wait }. Never throws, never repeats the key. */
export async function read({ kind, words, facts }, lists, key, send = fetch) {
  if (!key) return { ok: false, why: "off" };
  const q = kind === "goal" ? goalQuestion(words, lists) : talkQuestion(words, lists, facts);
  const models = kind === "goal" ? [LARGE, SMALL] : [SMALL];               // a goal is read once, so it gets the better reader first
  const body = { model: models[0], temperature: 0, seed: 0, reasoning_effort: kind === "goal" ? "medium" : "low", include_reasoning: false, max_completion_tokens: 2500,
    messages: [{ role: "system", content: q.system }, { role: "user", content: q.user }],
    response_format: { type: "json_schema", json_schema: { name: "reading", strict: true, schema: q.schema } } };
  let trouble = "";                                                       // for our own log: a status or error code, never the words
  const other = () => { body.model = models.at(-1); body.reasoning_effort = "low"; };   // the small model runs out of room when it thinks for long
  let waited = false;
  for (let go = 0; go < 3; go++) {
    let r;
    try { r = await send(URL_, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body: JSON.stringify(body), signal: AbortSignal.timeout(WAIT), redirect: "manual" }); }
    catch { return { ok: false, why: "off" }; }
    if (r.status === 429) {
      if (body.model !== models.at(-1)) { other(); go--; continue; }   // each model has its own free allowance
      const wait = Math.ceil(seconds(r.headers.get("retry-after")));
      if (wait <= PATIENCE && !waited) { waited = true; go--; await new Promise(f => setTimeout(f, wait * 1000)); continue; }   // a short wait is ours, not the manager's
      return { ok: false, why: wait > 120 ? "daily" : "busy", wait };
    }
    if (r.status === 401 || r.status === 403) return { ok: false, why: "off" };
    if (!r.ok) {
      const e = await r.json().then(j => j.error ?? {}, () => ({}));
      trouble += ` ${r.status} ${e.code ?? ""}`;
      try { return { ok: true, reading: shaped(kind, JSON.parse(e.failed_generation)), model: body.model, trouble: "wrapped wrongly but usable" }; } catch { /* nothing to save */ }
    }
    else {
      try {
        const j = await r.json(), reading = shaped(kind, JSON.parse(j.choices[0].message.content));
        return { ok: true, reading, tokens: j.usage?.total_tokens, model: body.model };
      } catch { trouble += " not the agreed format"; }
    }
    body.seed = go + 1;
    if (go) other();                                      // twice wrong: let the other model try
  }
  return { ok: false, why: "unclear", trouble: trouble.trim() };
}

/** Checks a request from the page. Returns the parts we use, or null. */
export function accept(b) {
  const words = typeof b?.words === "string" ? b.words.replace(/\s+/g, " ").trim() : "";
  if (!["goal", "talk"].includes(b?.kind) || !words || words.length > LIMIT[b.kind]) return null;
  const facts = b.kind === "talk" ? String(b.facts ?? "") : "";
  return facts.length > LIMIT.facts ? null : { kind: b.kind, words, facts };
}
