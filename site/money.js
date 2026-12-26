// Amounts the way people say them: "seven and a half lakh", "twenty five lakh", "7 lakh 50 thousand", "साढ़े सात लाख".
// text.js reads the simple forms. It was fingerprinted before the final exam and stays as it was, so this file goes
// in front of it: harder forms are first written in figures. A budget read wrongly is the worst mistake this page could make.
import * as text from "./text.js";

const table = s => Object.fromEntries(s.trim().split(/\s+/).map(x => x.split(":")).flatMap(([n, w]) => w.split("|").map(k => [bare(k), +n])));
const bare = w => w.toLowerCase().normalize("NFC").replace(/\u093c/g, "");                          // without the dot below, which people type or leave out
const SMALL = table(`1:one|ek|एक 2:two|do|दो 3:three|teen|tin|तीन 4:four|char|chaar|चार 5:five|paanch|panch|पांच|पाँच 6:six|chhe|che|chhah|chah|chhai|छह|छः|छे|छ 7:seven|saat|sat|सात 8:eight|aath|aat|आठ 9:nine|nau|नौ
  10:ten|das|dus|दस 11:eleven|gyarah|ग्यारह 12:twelve|barah|baarah|बारह 13:thirteen|terah|तेरह 14:fourteen|chaudah|चौदह 15:fifteen|pandrah|पंद्रह|पन्द्रह 16:sixteen|solah|सोलह 17:seventeen|satrah|सत्रह 18:eighteen|atharah|अठारह 19:nineteen|unnis|उन्नीस
  25:pachees|pachis|पच्चीस 35:paintis|पैंतीस 45:paintalis|पैंतालीस 75:pachattar|पचहत्तर 30:tees|तीस 40:chalis|chaalis|चालीस 50:pachas|pachaas|पचास 20:bees|बीस 60:saath|साठ 70:sattar|सत्तर 80:assi|अस्सी 90:nabbe|नब्बे
  1.5:dedh|deadh|डेढ़ 2.5:dhai|adhai|dhaai|ढाई|अढ़ाई`);
const TENS = table("20:twenty 30:thirty 40:forty|fourty 50:fifty 60:sixty 70:seventy 80:eighty 90:ninety"), ONES = table("1:one 2:two 3:three 4:four 5:five 6:six 7:seven 8:eight 9:nine"), DIGIT = { ...ONES, zero: 0, oh: 0 };
const MORE = table("0.5:sadhe|saadhe|saade|sade|saadhey|साढ़े|साढे 0.25:sava|savaa|sawa|सवा -0.25:paune|pone|पौने"), PART = table("0.5:half|aadha|adha|आधा 0.25:quarter|chauthai");
const LONG = table("10000000:crore|crores|karod|karor|करोड़ 100000:lakh|lakhs|lac|lacs|लाख 1000000:million|millions 1000:thousand|thousands|hazaar|hazar|hajar|हज़ार"), SHORT = table("10000000:cr 100000:l 1000000:m|mn 1000:k");
const COUNTED = /^\s*(?:\+|plus|or more|or less)?\s*(?:(?:young|new|more|monthly|daily|active|total|small|regular|loyal|average)\s+){0,2}(?:followers?|subscribers?|subs|views?|viewers?|people|persons?|users?|customers?|buyers?|students?|farmers?|families|households|creators?|channels?|influencers?|units?|pieces|packs?|packets|bottles?|pairs?|copies|downloads?|installs?|orders|likes|fans|members|shops|stores|dealers|cities|towns|villages|years?|days?|log\b|logon|kisan|लोग|लोगों|फॉलोअर|फ़ॉलोअर|सब्सक्राइबर|व्यूज)/i;
const PRICED = /^\s*(?:rupees?|rs\.?|\/-)?\s*(?:each|apiece|a piece|per\b|a (?:month|bottle|pack|pair|plate|kg|unit)|mrp|last (?:year|time|month|quarter)|pichhl?e)/i, PRICE = /(?:mrp|priced?(?: at| of)?|costs?|costing|sells? (?:for|at)|worth|starting at|starts at)\s*(?:is|:)?\s*(?:₹|rs\.?|inr)?\s*$/i;
const SPEND = /(?:budget|spend|have|got|hai|paas|kharch|बजट|खर्च|पास)/i;

/** Every number phrase in a sentence: { from, to, value, unit }. The unit is null when no lakh, thousand or the like follows. */
function phrases(s) {
  const t = [...s.matchAll(/\d[\d,]*(?:\.\d+)?|[½¼¾]|[a-z]+|[\u0900-\u097f]+/gi)].map(m => ({ w: bare(m[0]), from: m.index, to: m.index + m[0].length }));
  const w = i => t[i]?.w ?? "", near = i => i > 0 && i < t.length && /^[\s\u00a0-]*$/.test(s.slice(t[i - 1].to, t[i].from));          // nothing but a space or a dash in between
  const next = (i, ...words) => near(i) && words.includes(w(i));
  const unit = i => (near(i) ? LONG[w(i)] ?? (/^\d/.test(w(i - 1)) ? SHORT[w(i)] : undefined) : undefined);
  const figure = i => (/^\d/.test(w(i)) && !/^0\d/.test(w(i)) ? +w(i).replace(/,/g, "") : undefined);

  function whole(i) {                                                   // 7, seven, twenty five, two hundred and fifty
    let v = figure(i), k = i + 1;
    if (v === undefined && TENS[w(i)]) { v = TENS[w(i)]; if (near(k) && ONES[w(k)]) v += ONES[w(k++)]; }
    v ??= SMALL[w(i)];
    if (v === undefined && ["a", "an"].includes(w(i)) && next(k, "hundred")) v = 1;
    if (v === undefined) return null;
    if (next(k, "hundred", "sau", "सौ")) {
      v *= 100; k++;
      const j = next(k, "and", "aur") ? k + 1 : k, rest = near(j) && figure(j) === undefined ? whole(j) : null;
      if (rest && rest.v < 100 && (j === k || unit(rest.k))) { v += rest.v; k = rest.k; }
    }
    return { v, k };
  }
  function number(i) {
    const add = MORE[w(i)];
    if (add !== undefined) {
      const n = near(i + 1) ? whole(i + 1) : null;
      return n ? { v: n.v + add, k: n.k } : add === .25 && unit(i + 1) ? { v: 1.25, k: i + 1 } : null;
    }
    if (next(i + 1, "quarters") && w(i) === "three") { let k = i + 2; if (next(k, "of")) k++; if (next(k, "a", "an")) k++; return unit(k) ? { v: .75, k } : null; }
    const lone = ["½", "¼", "¾"].indexOf(w(i));
    if (PART[w(i)] || lone >= 0) { let k = i + 1; if (next(k, "of")) k++; if (next(k, "a", "an")) k++; return unit(k) ? { v: PART[w(i)] ?? [.5, .25, .75][lone], k } : null; }
    if (["a", "an"].includes(w(i)) && (unit(i + 1) || near(i + 1) && PART[w(i + 1)] && unit(i + 2))) return unit(i + 1) ? { v: 1, k: i + 1 } : number(i + 1);
    const n = whole(i);
    if (!n) return null;
    let { v, k } = n;
    if (next(k, "point") && near(k + 1) && DIGIT[w(k + 1)] !== undefined) { let d = ""; k++; while (near(k) && DIGIT[w(k)] !== undefined) d += DIGIT[w(k++)]; return { v: +`${v}.${d}`, k, hard: true }; }
    const sign = ["½", "¼", "¾"].indexOf(w(k));
    if (sign >= 0 && t[k].from - t[k - 1].to <= 1) return { v: v + [.5, .25, .75][sign], k: k + 1, hard: true };
    let j = next(k, "and", "aur", "n") ? k + 1 : k; const joined = j > k, article = next(j, "a", "an", "one");
    if (article) j++;
    if (joined && near(j) && PART[w(j)] && (article || unit(j + 1))) return { v: v + PART[w(j)], k: j + 1, hard: true };
    return { v, k, hard: n.k - i > 1 };
  }

  const out = [];
  for (let i = 0; i < t.length; i++) {
    const n = number(i);
    if (!n) continue;
    let u = unit(n.k), k = u ? n.k + 1 : n.k, value = n.v * (u ?? 1), size = u;
    while (size) {                                                      // "7 lakh 50 thousand", "a lakh and a half"
      const j = next(k, "and", "aur", "और") ? k + 1 : k;
      if (!near(j)) break;
      if (j > k && ["a", "an"].includes(w(j)) && near(j + 1) && PART[w(j + 1)] && !unit(j + 2) && !/^\s+(?!for|to|in|on|only|rupees|is|hai|budget|total|maximum|max)[a-z]/i.test(s.slice(t[j + 1].to))) { value += PART[w(j + 1)] * size; k = j + 2; break; }
      const m = number(j), v = m && unit(m.k);
      if (m && v && v < size && !COUNTED.test(s.slice(t[m.k].to))) { value += m.v * v; size = v; k = m.k + 1; continue; }
      if (m && !v && j === k && figure(j) >= 1000 && figure(j) < size && !COUNTED.test(s.slice(t[j].to))) { value += figure(j); k = j + 1; }
      break;
    }
    if (u || n.hard || figure(i) !== undefined) { out.push({ from: t[i].from, to: t[k - 1].to, value: +value.toPrecision(12), unit: u ?? null, counted: COUNTED.test(s.slice(t[k - 1].to)), priced: PRICED.test(s.slice(t[k - 1].to)) || PRICE.test(s.slice(0, t[i].from)) }); i = k - 1; }
  }
  return out;
}

/** The same sentence, with every amount text.js would misread written in figures. */
export function plainly(sentence) {
  const s = String(sentence ?? "").normalize("NFC");
  let out = "", at = 0;
  for (const p of phrases(s)) {
    const said = s.slice(p.from, p.to), money = p.unit && !p.counted;
    if (p.unit ? text.findMoney(said) === Math.round(p.value) : /^[\d,.]+$/.test(said)) continue;
    out += s.slice(at, p.from) + (money && !/(?:₹|\brs\.?|\binr|\brupees)\s*$/i.test(s.slice(0, p.from)) ? "₹" : "") + p.value; at = p.to;
  }
  return out + s.slice(at);
}
export const findMoney = s => text.findMoney(plainly(s));
export const readMoney = s => text.readMoney(plainly(s).replace(/^\s*(?:around|about|approx(?:imately|\.)?|roughly|nearly|almost|up ?to|max(?:imum)?|total(?: of)?|lagbhag|kareeb|करीब|लगभग)\s+/i, ""));
export const readChange = s => text.readChange(plainly(s));
export const readCount = s => text.readCount(plainly(s));

/** Every amount of money in a sentence, leaving out followers, bottles and other things that are counted. */
const sums = s => phrases(s).filter(p => !p.counted && (p.unit || p.value >= 5000 || /(?:₹|\brs\.?|\binr)\s*$/i.test(s.slice(0, p.from)) || /^\s*(?:rupees|rs|\/-)/i.test(s.slice(p.to))));
export const amountsIn = s => sums(String(s).normalize("NFC")).map(p => Math.round(p.value));

/**
 * What a goal says can be spent. `hint` is the piece of the sentence the language model took for the budget. It only
 * chooses between amounts the manager wrote. Without it: not a price or last year's figure, best beside "budget" or "spend", else the largest.
 */
export function budgetIn(sentence, hint) {
  const s = String(sentence).normalize("NFC"), all = sums(s);
  if (all.length < 2) return all.length ? Math.round(all[0].value) : null;
  const at = hint ? s.toLowerCase().indexOf(String(hint).normalize("NFC").toLowerCase().trim()) : -1, end = at + String(hint ?? "").trim().length;
  const meant = at < 0 ? [] : all.filter(p => p.from < end && p.to > at);
  const free = all.filter(p => !p.priced), pool = meant.length ? meant : free.length ? free : all;
  const cued = pool.filter(p => { const before = s.slice(0, p.from).split(/[,.;!?]/).at(-1).slice(-28), after = s.slice(p.to).split(/[,.;!?\d]/)[0].slice(0, 16); return SPEND.test(before) || SPEND.test(after); });
  return Math.round(Math.max(...(cued.length ? cued : pool).map(p => p.value)));
}
