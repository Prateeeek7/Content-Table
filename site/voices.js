// The three agents, where they pulled apart on this plan, and how it was settled.
// Each has as much say as it earned on later posts: Intel's forecast decides the money, the Auditor can halve
// a forecast or keep a creator out, and Scout says what to make and may bring in one creator for at most 1% of the views.
import { rupees, plural, many, topicName } from "./text.js";
import { join } from "./talk.js";

const link = (desk, i) => ({ v: desk.creators[i].id, id: i });
const some = (desk, is) => join(is.slice(0, 3).map(i => link(desk, i)));
const pc = x => Math.round(x * 100) + "%";

/** What the plan would be if one agent had no say. */
const without = (desk, change) => desk.work({ ...desk.state, ...change }, null);

/** Creators whose fate an agent changed: { i: "Auditor" | "Scout" }. */
export function marks(desk) {
  const out = {};
  for (const v of voices(desk)) for (const i of v.changed ?? []) out[i] = v.agent;
  return out;
}

/** Up to three disagreements, the ones that move most money first. Each: { agent, title, say, act, changed, money }. */
export function voices(desk) {
  if (desk.voicesFor === desk.plan) return desk.voices;
  const { plan, state, data } = desk, out = [], left = i => !desk.posts(i);

  // the Auditor against the forecast: who would be on at their full forecast?
  const odd = plan.who.filter(i => desk.creators[i].check.length && !state.trust.includes(i) && state.calls[i] === undefined);
  if (odd.length) {
    const p = without(desk, { trust: [...state.trust, ...odd] }), lost = odd.filter(i => (p?.posts[i] ?? 0) > desk.posts(i)), still = odd.filter(i => desk.posts(i));
    if (lost.length) {
      const i = lost[0], c = desk.creators[i], n = p.posts[i];
      out.push({ agent: "Auditor", title: "Intel wanted them, the Auditor did not", changed: lost, money: n * c.price,
        say: [["Intel would put ", link(desk, i), ` on for ${plural(n, "post")} (${rupees(n * c.price)}). The Auditor objected: `, data.checks[c.check[0]].replace(/^./, x => x.toLowerCase()), "."],
          ["I count their forecast at half until you have seen their channel statistics, so ", ...(left(i) ? ["they are left out"] : [`they get ${plural(desk.posts(i), "post")}`]), `. That gives up about ${many(p.views - plan.views)} views that may not be real.`]],
        act: { label: "I have seen their statistics", todo: [{ action: "trust", names: [c.id], kinds: [], languages: [], how: null, amount: null }] } });
    } else if (still.length) {
      const i = still[0], c = desk.creators[i];
      out.push({ agent: "Auditor", title: "The Auditor has a doubt", changed: [], money: desk.posts(i) * c.price,
        say: [[link(desk, i), ` stays, but the Auditor wants a look first: ${data.checks[c.check[0]].replace(/^./, x => x.toLowerCase())}.`], ["I counted their forecast at half and they still earn a place. Ask for their channel statistics before you pay."]],
        act: { label: "I have seen their statistics", todo: [{ action: "trust", names: [c.id], kinds: [], languages: [], how: null, amount: null }] } });
    }
  }

  // Scout against the forecast: a growing topic whose owner did not make it
  const hot = plan.scout ? undefined : plan.who.filter(i => desk.creators[i].topic && left(i) && state.calls[i] === undefined && !odd.includes(i)).map(i => ({ i, w: desk.adding(i, 1) })).filter(x => x.w && x.w.cost > plan.views * .002).sort((a, b) => a.w.cost - b.w.cost)[0];
  if (hot) {
    const c = desk.creators[hot.i];
    out.push({ agent: "Scout", title: "Scout wanted them, Intel did not", changed: [], money: c.price,
      say: [["Scout would back ", link(desk, hot.i), `: “${topicName(c.topic.name)}” is likely to keep growing (${pc(c.topic.chance)}) and it is already theirs. By Intel's forecast, one post from them costs the plan about ${many(hot.w.cost)} views.`],
        ["I went with the forecast. In our test, growing topics did not bring a creator more views."]],
      act: { label: "Put them on anyway", todo: [{ action: "put_on", names: [c.id], kinds: [], languages: [], how: null, amount: null }] } });
  }
  if (plan.scout && desk.posts(plan.scout.i)) {
    const { i, cost } = plan.scout, c = desk.creators[i];
    out.push({ agent: "Scout", title: "Scout asked for one creator, and got them", changed: [i], money: desk.posts(i) * c.price,
      say: [["Intel ranked ", link(desk, i), ` just below the line. Scout wanted them because “${topicName(c.topic.name)}” is likely to keep growing (${pc(c.topic.chance)}) and it is already theirs.`],
        [`It costs about ${many(Math.max(1, cost))} views, under the 1% I let Scout spend. In our test, growing topics did not bring a creator more views, so Scout gets no more than that.`]],
      act: { label: "Take the views instead", todo: [{ action: "take_off", names: [c.id], kinds: [], languages: [], how: null, amount: null }] } });
  }

  // the Auditor on fit: strong creators kept away from this brand
  if (state.avoid.length) {
    const p = without(desk, { avoid: [] }), kept = p ? p.who.filter(i => p.posts[i] && !plan.who.includes(i) && state.avoid.some(n => { const k = data.rough.indexOf(n); return k >= 0 ? k in desk.rows[desk.creators[i].row].rough : desk.is(i, [n]); })) : [];
    if (kept.length && p.views > plan.views * 1.002) out.push({ agent: "Auditor", title: "Strong numbers, wrong company", changed: [], money: kept.reduce((a, i) => a + p.posts[i] * desk.creators[i].price, 0),
      say: [[`Intel would have ${kept.length > 1 ? `${kept.length} more creators` : "one more creator"} on the table. The Auditor kept them out because they also post about ${join(state.avoid.filter(n => kept.some(i => { const k = data.rough.indexOf(n); return k >= 0 ? k in desk.rows[desk.creators[i].row].rough : desk.is(i, [n]); }))).join("")}.`], [`I agreed. It gives up about ${many(p.views - plan.views)} views.`]] });
  }
  desk.voicesFor = plan;
  return (desk.voices = out.sort((a, b) => b.money - a.money).slice(0, 3));
}

/** One creator, as each agent sees them. */
export function views(desk, i) {
  const c = desk.creators[i], odd = c.check.length > 0, trusted = desk.state.trust.includes(i);
  return [
    ["Scout", c.topic ? `Ask for “${topicName(c.topic.name)}”. It is already theirs, and has a ${pc(c.topic.chance)} chance of still growing when the post goes live.` : "No growing topic is clearly theirs. Let them make what they usually make."],
    ["Intel", `About ${many(c.views)} views for a post. Eight in ten should land between ${many(c.low)} and ${many(c.high)}. Their usual post gets ${many(c.usual)}.`],
    ["Auditor", odd ? `${c.check.map(k => desk.data.checks[k]).join(". ")}. That is something to check, not proof of anything wrong. ${trusted ? "You vouched for them, so their forecast counts in full." : "Until you have seen their channel statistics, their forecast counts at half."}` : "Nothing stands out in their followers, views and likes."],
  ];
}
