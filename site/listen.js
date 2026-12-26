// Understands simple sentences at once, on the page itself, without a language model.
// Only used when the whole sentence fits a known shape; anything else goes to the language model.
import { readMoney, readChange, readCount, findMoney, plainly } from "./money.js";

// words people use for each subject
const KINDS = {
  "beauty and skin": "beauty|skin ?care|make ?up|skin", "study and college": "college|student|study|education|exam", "travel and outdoors": "travel|outdoors?|trekking", "sport": "sports?|cricket", "fitness and health": "fitness|gym|yoga|health",
  "tech": "tech|phone|gadget|technology", "food": "food|cooking|recipe|kitchen", "gaming": "gaming|gamer|games?|pubg", "comedy": "comedy|comedian|funny", "music and dance": "music|dance|song|singing",
  "fashion": "fashion|style|saree", "weddings and mehndi": "weddings?|mehndi|bridal", "parents and children": "parents?|parenting|mothers?|moms?|family|kids?|children", "home and craft": "home|craft|diy", "cars and bikes": "cars?|bikes?|motor|auto",
  "money and business": "money|business|finance", "jobs and motivation": "jobs?|career|motivation(?:al)?", "farming and gardens": "farming|farm|garden(?:ing)?", "faith and festivals": "faith|religious|devotional|festivals?", "pets and animals": "pets?|dogs?|animals?",
  "science and making": "science", "stories and poetry": "story|stories|poetry|shayari", "pranks and roasts": "pranks?|roasts?|roasting", "horror and crime": "horror|crime|ghost", "adult content": "adult|vulgar", "politics": "politics|political",
  "betting": "betting|gambling|fantasy cricket", "alcohol and smoking": "alcohol|smoking|drinking",
};
const LANGS = ["hindi", "marathi", "tamil", "telugu", "malayalam", "kannada", "bengali", "gujarati", "punjabi"];
const KIND = Object.entries(KINDS).map(([k, r]) => [k, new RegExp(`^(?:${r})s?$`)]);
const PEOPLE = "(?:creators?|channels?|people|you ?tubers?|influencers?|names?|ones?|accounts?|pages?)";
const cap = s => s[0].toUpperCase() + s.slice(1);

const list = s => s.split(/\s*(?:,|&|\+|\band\b|\bor\b|\baur\b)\s*/).filter(Boolean);
const every = (s, f) => { const r = list(s).map(f); return r.length && r.every(Boolean) ? r : null; };
const kinds = s => every(s.replace(new RegExp(`\\s*\\b${PEOPLE}\\b`, "g"), "").replace(/\b(the|any|all|more|some|a|an|other)\b\s*/g, "").trim(), w => KIND.find(([, r]) => r.test(w))?.[0]);
const langs = s => every(s.replace(new RegExp(`\\s*\\b(?:${PEOPLE}|speaking|language)\\b`, "g"), "").trim(), w => LANGS.includes(w) && cap(w));

/** ctx: { ids: ["Beauty 07"], open: "Beauty 07" | null }. Returns [{ action, names, kinds, languages, how, amount }] or null. */
export function listen(sentence, ctx) {
  const byKey = new Map(ctx.ids.map(id => [id.toLowerCase().replace(/ 0*/, " "), id]));
  const names = s => every(s.replace(/\s+(?:too|as well|also)$/, ""), w => (/^(her|him|them|this one|that one|this creator|that creator|this|isko|usko|isse)$/.test(w) ? ctx.open : byKey.get(w.replace(/^([a-z]+)[\s-]*0*(\d+)$/, "$1 $2"))));
  const tidy = s => plainly(s).toLowerCase().normalize("NFC").replace(/[“”"’']/g, m => (/[’']/.test(m) ? "'" : "")).replace(/[.!?।]+$/g, "").replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:ok|okay|so|now|then|please|just|hey|hmm|and|but|also|can you|could you|can we|could we|i want to|i want you to|i'd like to|let's|lets)\s+)+/, "").replace(/\s+(?:please|now|for me|thanks|thank you)$/, "").trim();
  const act = (action, more = {}) => [{ action, names: [], kinds: [], languages: [], how: null, amount: null, ...more }];

  const one = s => {
    let m;
    const is = r => (m = s.match(r)), money = x => x && readMoney(x) !== null;
    if (is(/^(?:undo(?: (?:that|this|it|the last change))?|go back|take (?:that|it) back|wapas)$/)) return act("undo");
    if (is(/^(?:start over|reset(?: everything| the plan)?|undo (?:everything|all)|back to (?:your|the) (?:first |original )?plan)$/)) return act("start_over");
    if (is(/^(?:new (?:goal|campaign|plan)|start a new (?:goal|campaign|plan))$/)) return act("new_goal");
    if (is(/^why (?:this|that|did you (?:choose|pick|make) this) (?:plan|mix)$|^why$|^explain(?: the plan| this| this plan)?$/)) return act("why_plan");
    if (is(/^what (?:could|can|might) (?:go wrong|prove (?:this|it) wrong)$|^what(?:'s| is| are) the risks?$|^how sure are you$|^are you sure$/)) return act("risk");
    if (is(/^what (?:did|do|have) (?:i|we|you) (?:give|given) up$|^who (?:did you leave|is left|was left|is) out$|^who(?:'s| is) next(?: in line)?$/)) return act("given_up");
    if (is(/^(?:what(?:'s| is) trending|what(?:'s| is| topics are| are the topics) (?:growing|rising|trending)|which topics are (?:growing|rising|trending)|what should they (?:make|post)(?: about)?)$/)) return act("topics");
    if (is(/^(?:can i trust (?:this|you|these numbers|the forecasts?|it)|how (?:do you|did you) (?:know|test(?: this| it)?)|how (?:accurate|good) (?:is this|are (?:you|the forecasts|these numbers))|why should i (?:trust|believe) (?:this|you))$/)) return act("proof");
    if (is(/^(?:why (?:hold|are you holding|do you hold|is|are)(?: some| the)?(?: money| posts?)?(?: held| back| held back)?|what (?:is|does) held(?: money| mean)?|when do i pay(?: the rest)?)$/) && /h[eo]ld|pay/.test(s)) return act("held");
    if (is(/^(?:who (?:decides|decided|has the last word|wins|settles it)(?: (?:when|if) .*(?:disagree|differ|clash|fight|argue)\w*)?|(?:where |when |why |how |what if )?(?:do |did )?(?:they|the (?:three|agents|sources)|your (?:three |agents|sources)|you(?:r)? three|scout,? (?:and )?intel(?: and the auditor)?)(?: \w+){0,2} (?:disagree|agree|differ)\w*|did (?:anyone|anybody|any of them|the auditor|scout|intel) (?:disagree|object)\w*|what did (?:scout|intel|the auditor|the agents|each (?:of them|agent)) say)$/)) return act("sources");
    if (is(/^(?:where (?:do|did) (?:the|these) prices come from|are (?:the|these) prices real|how did you get the prices?)$/)) return act("prices");

    // budget
    if (is(/^(?:what (?:if|about|would|happens if|happens with|can i get)|how about|and)(?: (?:the|my|our))?(?: (?:budget|i|we))?(?: (?:was|were|is|had|have|with|at|for|get|spend|spent|only))*\s+(.+?)(?: (?:instead|get me|get us|buy|budget))*$/) && money(m[1])) return act("what_if", { how: "to", amount: m[1] });
    if (is(/^(?:(?:cut|reduce|lower|bring|drop|change|set|make|raise|increase|take|keep|move)\s+)?(?:(?:the |my |our |total |whole )*(?:budget|spend)|it|everything)?\s*(?:down |up |back )?(?:to|at|is|=|ko)?\s*(.+?)(?:\s+(?:only|total|budget|kar do|kardo|kar de|karo|kar dijiye|kar dena|instead|me|mein))*$/) && money(m[1]) && /budget|spend|\b(?:cut|reduce|lower|bring|raise|increase|make|set|change|drop)\b|kar|₹|\d|lakh|lac|crore|लाख/.test(s)) return act("budget", { how: "to", amount: m[1] });
    if (is(/^budget (?:ko )?(.+?)(?: (?:kar do|kardo|karo|kar dijiye))?$/) && money(m[1])) return act("budget", { how: "to", amount: m[1] });
    if (is(/^(?:halve(?: (?:the budget|it))?|(?:cut|reduce) (?:the budget|it|budget) (?:in|by) half)$/)) return act("budget", { how: "to", amount: "half" });
    if (is(/^double (?:the budget|it|budget)$/)) return act("budget", { how: "to", amount: "double" });
    if (is(/^(cut|reduce|lower|drop|decrease|trim|raise|increase|bump(?: up)?)\s+(?:(?:the |my |our )?budget|it|spend)?\s*(?:down |up )?by (.+)$/) && readChange(m[2])) return act("budget", { how: /^(raise|inc|bump)/.test(m[1]) ? "up" : "down", amount: m[2] });
    if (is(/^add (.+?)(?: more)?(?: to the budget| to it)?$/) && findMoney(m[1]) && money(m[1])) return act("budget", { how: "up", amount: m[1] });

    // people
    let who;
    if (is(/^(?:why|how come)(?: (?:not|isn't|aren't|is|are|was|were|wasn't|did you|didn't you|do you))*(?: (?:leave out|left out|pick|choose|include|drop|remove|back|add|use|have))? (.+?)(?: (?:not|on|off|out|in|here|left out|on the table|not on the table|in the plan|not in the plan|there))*$/) && (who = names(m[1]))) return act("why", { names: who });
    if (is(/^(?:tell me (?:more )?about|show me|show|open|who is|what about|how about)?\s*(.+)$/) && (who = names(m[1]))) return act(who.length === 2 && /\b(?:or|vs|and)\b/.test(s) && !/about|show|open/.test(s) ? "compare" : "why", { names: who });
    if (is(/^(?:(?:is|are) (.+?)(?:'s)?(?: (?:followers|views|numbers|likes))? (?:fake|real|genuine|bought)|(.+?) (?:seems?|looks?|is|are) fake)$/) && (who = names((m[1] ?? m[2]).replace(/^her$|^she$|^his$|^he$|^their$|^they$/, "her")))) return act("check", { names: who });
    if (is(/^(?:(?:who|which creators?|which ones?)(?: here)? (?:are|is) (?:you )?(?:least sure|unsure|not sure)(?: (?:about|of))?|who (?:looks|seems|is) (?:odd|suspicious|fake)|(?:is|are) any(?:one|body| of them) (?:odd|suspicious|fake)|any (?:fake|suspicious|odd) (?:creators|channels|ones|numbers|followers))$/)) return act("check");
    if (is(/^(?:make (?:it|the plan) safer|safer(?: plan)?|(?:play it|be) safe|spread (?:it|the money|the budget)(?: wider| more| out)*|less risky?|reduce the risk)$/)) return act("safer");
    if (is(/^compare (.+)$/) && (who = names(m[1].replace(/\b(?:with|to|vs|versus|against)\b/g, ",").replace(/,\s*,/g, ",")))) return act("compare", { names: who });
    if (is(/^(.+?) (?:vs|versus|or) (.+)$/) && (who = names(`${m[1]}, ${m[2]}`))) return act("compare", { names: who });
    if ((is(/^(?:remove|drop|take off|take out|lose|delete|exclude|leave out|no|without|cut|skip|hatao) (.+?)(?: (?:off|out|from)?(?: ?the (?:table|plan))?)?$/) || is(/^take (.+?) (?:off|out)(?: (?:of )?the (?:table|plan))?$/) || is(/^(.+?) (?:ko )?(?:hata do|hatao|nikal do)$/)) && (who = names(m[1]))) return act("take_off", { names: who });
    if ((is(/^(?:add|include|put on|use|bring in|bring back|keep|put back|put|back|choose|pick) (.+?)(?: (?:on|in|back|to|into)(?: the (?:table|plan))?)?$/) || is(/^(.+?) (?:ko )?(?:daal do|dalo|add karo|le lo)$/)) && (who = names(m[1]))) return act("put_on", { names: who });
    if (is(/^let the plan decide (?:on |about )?(.+)$/) && (who = names(m[1]))) return act("let_decide", { names: who });
    if (is(/^(?:i |we )?(?:trust|know|vouch for|checked) (.+)$/) && (who = names(m[1]))) return act("trust", { names: who });

    // kinds of creators
    let k;
    if (is(new RegExp(`^(?:only|just|use only|stick to|show only)? ?(small|smaller|tiny|micro|big|bigger|famous|large) ${PEOPLE}(?: only)?$`))) return act("size", { how: /small|tiny|micro/.test(m[1]) ? "small" : "big" });
    if (is(new RegExp(`^(?:no|avoid|skip|without|leave out) (big|famous|large|celebrity|celebrities|small|tiny)(?: (?:${PEOPLE}|celebrities))?$`))) return act("size", { how: /small|tiny/.test(m[1]) ? "not_small" : "not_big" });
    if (is(/^(?:only|just|stick to|use only) (.+?)(?: only)?$/) || is(/^(.+?) only$/)) {
      if ((k = langs(m[1]))) return act("language", { languages: k });
      if ((k = kinds(m[1]))) return act("only", { kinds: k });
    }
    if (is(new RegExp(`^(?:any|all) languages?$`))) return act("language");
    if (is(/^(?:no(?: more)?|without|remove|drop|avoid|exclude|leave out|skip|keep out|get rid of) (.+)$/) && (k = kinds(m[1]))) return act("keep_out", { kinds: k });
    if (is(/^(?:add|include|bring in|get me|i want|we need|also add|more) (.+?)(?: too| as well| also)?$/) && (k = kinds(m[1]))) return act("add_kind", { kinds: k });

    // shape of the plan
    if (is(new RegExp(`^(?:use |i want |give me |make it )?(more|fewer|less) ${PEOPLE}$`))) return act("creators", { how: m[1] === "more" ? "more" : "fewer" });
    if (is(new RegExp(`^(?:use |i want |give me |only |make it )*(at least|at most|exactly|no more than|not more than|only|just|up to|minimum|maximum)? ?(\\S+) ${PEOPLE}(?: (?:only|at most|maximum|max))?$`)) && readCount(m[2]) && !findMoney(m[2]))
      return act("creators", { how: /most|more than|up to|max/.test(s) ? "at_most" : /least|min/.test(s) ? "at_least" : "exactly", amount: m[2] });
    if (is(/^(?:only |just |at most |max(?:imum)? |no more than |not more than )*(\S+) posts? (?:each|per (?:creator|person|channel)|max(?:imum)?)$/) && readCount(m[1])) return act("posts", { how: "at_most", amount: m[1] });
    if (is(/^(?:give |get )?(.+?) (?:just |only )?(\S+) posts?$/) && readCount(m[2]) && (who = names(m[1]))) return act("posts", { how: "exactly", amount: m[2], names: who });
    if (is(/^(\S+) posts? (?:for|from|by|with) (.+)$/) && readCount(m[1]) && (who = names(m[2]))) return act("posts", { how: "exactly", amount: m[1], names: who });
    if (is(/^(?:no more than|not more than|at most|max(?:imum)?) (.+?) (?:on|for|to|per) (?:any |a |each )?(?:one |single )*(?:creator|person|channel)$/) && money(m[1])) return act("max_each", { amount: m[1] });
    return null;
  };

  const s = tidy(sentence);
  if (!s) return null;
  const all = one(s);
  if (all) return all;
  const parts = s.split(/\s*(?:[,;.]\s+(?:and |then )?|\band then\b|\band\b|\bthen\b|\baur\b)\s*/).filter(Boolean).map(tidy);
  if (parts.length < 2 || parts.length > 4) return null;
  const done = parts.map(one);
  return done.every(Boolean) && done.flat().every(d => !["why", "compare"].includes(d.action)) ? done.flat() : null;
}

/* ---------- a goal, when the language model cannot be reached ---------- */
// the commonest words of a goal written in Devanagari, so Hindi works without the model too
const HINDI = [[/फ़ोन|फोन|मोबाइल/, "phone"], [/ईयरबड्?स?|इयरबड्?स?/, "earbuds"], [/लैपटॉप/, "laptop"], [/ऐप|एप/, "app"], [/सनस्क्रीन/, "sunscreen"], [/क्रीम/, "cream"], [/शैम्पू|शैंपू/, "shampoo"], [/साबुन/, "soap"], [/मेहंदी|मेहँदी/, "mehndi"], [/मसाल/, "masala"], [/चाय/, "tea"], [/नमकीन|बिस्कुट|स्नैक्स/, "snacks"], [/कपड़|कपड़/, "clothes"], [/जूत/, "shoes"], [/किताब/, "books"], [/खिलौन/, "toys"], [/खाद|उर्वरक/, "fertiliser"], [/बीज/, "seeds"], [/गेम/, "games"], [/बाइक/, "bikes"],
  [/कॉलेज|कालेज|छात्र|स्टूडेंट|विद्यार्थ/, "college students"], [/बच्च/, "children"], [/किसान/, "farmers"], [/शादी|दुल्हन/, "weddings"], [/महिला|लड़कि|लड़कि/, "women"]];
const PRODUCTS = [
  [/\b(mehndi|henna|bridal)\b/, ["weddings and mehndi"], ["beauty and skin"]],
  [/\b(sun ?screen|sunblock)\b/, ["beauty and skin"], ["travel and outdoors", "sport"]],
  [/\b(skin|face ?wash|serum|lipstick|make ?up|shampoo|soap|hair|cream|lotion|perfume|deo)\b/, ["beauty and skin"], ["weddings and mehndi", "fashion"]],
  [/\b(phones?|mobile|laptop|earbuds|headphones?|gadget|smart ?watch|camera|app|software)\b/, ["tech"], ["gaming"]],
  [/\b(protein|supplements?|gym|yoga|fitness)\b/, ["fitness and health"], ["sport"]],
  [/\b(snacks?|chocolates?|biscuits?|cookies?|drink|juice|tea|coffee|masala|spices?|food|cooker|kitchen|restaurant|noodles|atta|oil)\b/, ["food"], ["home and craft"]],
  [/\b(shoes?|sneakers?|clothes|clothing|t-?shirts?|kurtas?|sarees?|jewell?ery|fashion|bags?)\b/, ["fashion"], ["weddings and mehndi"]],
  [/\b(games?|gaming)\b/, ["gaming"], ["tech"]],
  [/\b(cars?|bikes?|scooters?|helmets?|tyres?)\b/, ["cars and bikes"], ["travel and outdoors"]],
  [/\b(bank|loan|credit card|insurance|mutual fund|invest\w*|upi|trading)\b/, ["money and business"], ["jobs and motivation"]],
  [/\b(course|coaching|exam|books?|notebooks?|pens?|tuition)\b/, ["study and college"], ["jobs and motivation"]],
  [/\b(toys?|diapers?|baby)\b/, ["parents and children"], ["home and craft"]],
  [/\b(hotel|travel|luggage|backpacks?|trip|tour)\b/, ["travel and outdoors"], []],
  [/\b(dog food|cat food|pets?)\b/, ["pets and animals"], []],
  [/\b(seeds?|fertili[sz]er|tractor|farm\w*)\b/, ["farming and gardens"], []],
];
const BUYERS = [[/\b(colleges?|campus|students?|hostels?)\b/, "study and college"], [/\b(gamers?)\b/, "gaming"], [/\b(mothers?|moms?|parents?|kids|children|families)\b/, "parents and children"], [/\b(brides?|weddings?)\b/, "weddings and mehndi"], [/\b(farmers?)\b/, "farming and gardens"], [/\b(bikers?|drivers?)\b/, "cars and bikes"], [/\b(job seekers?|freshers?)\b/, "jobs and motivation"], [/\b(women|girls)\b/, "fashion"]];

export function readGoal(sentence) {
  const known = HINDI.filter(([r]) => r.test(sentence.normalize("NFC"))).map(x => x[1]);
  const s = [sentence.toLowerCase(), ...known].join(" "), p = PRODUCTS.find(([r]) => r.test(s)), who = BUYERS.filter(([r]) => r.test(s)).map(([, k]) => k);
  if (!p && !who.length) return null;
  const used = new Set(), group = (role, ks) => { const g = ks.filter(k => !used.has(k)); g.forEach(k => used.add(k)); return { role, subjects: g }; };
  const groups = [group("product", p?.[1] ?? []), group("audience", who), group("moment", p?.[2] ?? [])].filter(g => g.subjects.length);
  let t = (known.length ? known.slice(0, 2).join(" for ") : sentence).split(/\s*(?:[,.;:!?₹\d]|\b(?:and (?:we|i|our)|with a|but|budget|we have)\b)/i)[0].trim(), was;
  do { was = t; t = t.replace(/^(?:we|we're|i|i'm|are|am|is|want|need|to|our|my|the|an?|new|please|help|launch(?:ing)?|promot(?:e|ing)|sell(?:ing)?|advertis(?:e|ing)|plan|campaign|for|hamara|hamari|naya|nayi)\s+/i, ""); } while (t !== was);
  return { is_goal: true, title: t && t.length < 60 ? cap(t) : "Your campaign", budget_words: null, groups, avoid: ["adult content"], languages: LANGS.filter(l => s.includes(l)).map(cap), size: "any", doubt: null };
}
