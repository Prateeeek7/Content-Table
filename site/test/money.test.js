import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findMoney, readMoney, readCount, readChange, budgetIn, plainly, amountsIn } from "../money.js";
import { listen } from "../listen.js";
import { goalFrom, trustworthy } from "../talk.js";
import { Desk } from "../desk.js";

const LAKH = 1e5, SPOKEN = [["seven and a half lakh",7.5],["7 and a half lakh",7.5],["one and a half lakh",1.5],["a lakh and a half",1.5],["two lakhs and a half",2.5],["two and a quarter lakh",2.25],["three quarters of a lakh",.75],["seven point five lakh",7.5],["seven lakh fifty thousand",7.5],["7 lakh 50 thousand",7.5],["7 lakh 50,000",7.5],["dedh lakh",1.5],["dhai lakh",2.5],["saade saat lakh",7.5],["sadhe saat lakh",7.5],["sava do lakh",2.25],["sava lakh",1.25],["paune do lakh",1.75],["half a crore",50],["half a lakh",.5],["twenty five lakh",25],["twenty-five lakh",25],["quarter of a crore",25],["half a million",5],["5-6 lakh",6],["around 7,50,000 rupees",7.5],["about 7.5L",7.5],["साढ़े सात लाख",7.5],["डेढ़ लाख",1.5],["ढाई लाख",2.5],["पांच लाख",5],["पच्चीस लाख",25],["सवा दो लाख",2.25],["₹7.5 lakhs",7.5],["₹ 7 and a half lakh",7.5],["Rs. twenty five lakh",25],["one lakh twenty thousand",1.2],["a lakh",1],["one hundred thousand",1],["two hundred and fifty thousand",2.5],["ten thousand",.1],["five and half lakh",5.5],["5½ lakh",5.5],["one lakh and fifty thousand",1.5],["1.2 crore",120],["one crore twenty lakh",120],["eight hundred thousand",8],["fifteen lakh",15],["six lakh",6],["chhe lakh",6],["6,00,000",6],["10 lakh",10],["forty five thousand",.45]];
const GOALS = [["a snack loved by 5 lakh followers, budget 10 lakh",10],["We reach 2 lakh customers. We can spend seven and a half lakh",7.5],["a ₹20,000 phone, 8 lakh budget",8],["We have 8 lakh for a 20,000 rupee phone",8],["phone priced at 1 lakh 20 thousand, we have 9 lakh",9],["we spent 12 lakh last year, now 8 lakh",8],["We spent 12 lakh in 2018, now only 8 lakh for the new soap",8,"8 lakh"],["shoes for one and a half year olds, 4 lakh",4],["4 lakh for students in Kolkata",4],["we have 7 lakh and 50 thousand followers",7],["earbuds, 12 lakh",12],["Hamara naya gaming phone aa raha hai, chhe lakh hai apne paas, bade creators nahi chahiye.",6],["we make low-cost running shoes, people in small towns should hear about it before the monsoon, around seven and a half lakh in hand",7.5,"a half lakh"],["soap, lots of money",null],["5 to 6 lakh for soap",6],["between 5 and 6 lakh for soap",6],["cream at 499 rupees, 6 lakh",6],["we sell 50,000 bottles a month, spend 5 lakh",5],["₹10,00,000 for sunscreen SPF 50",10]];

test("reads amounts the way people say them, in English, Hindi and a mix", () => {
  for (const [s, n] of SPOKEN) {
    assert.equal(findMoney(s), Math.round(n * LAKH), s);
    assert.equal(budgetIn(`Running shoes for students and we have ${s}.`), Math.round(n * LAKH), s);
    assert.equal(budgetIn(`${s} for running shoes`), Math.round(n * LAKH), s);
    if (s !== "5-6 lakh") assert.equal(readMoney(s), Math.round(n * LAKH), s);
  }
  for (const [s, n] of [["6", 6], ["7.5", 7.5], ["seven and a half", 7.5]]) assert.equal(readMoney(s), n * LAKH, s);
  for (const s of ["6 lakh 5", "lots", "-3", "5-6 lakh", ""]) assert.equal(readMoney(s), null, s);
});
test("picks the budget out of a goal, not followers, prices or last year", () => {
  for (const [s, n, hint] of GOALS) assert.equal(budgetIn(s, hint), n === null ? null : Math.round(n * LAKH), s);
});
test("every round amount survives being said in words", () => {
  const ones = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"], teens = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const say = n => (n < 10 ? ones[n] : n < 20 ? teens[n - 10] : tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : ""));
  for (let n = 1; n < 100; n++) {
    assert.equal(findMoney(`${say(n)} lakh`), n * LAKH, say(n)); assert.equal(findMoney(`${say(n)} and a half lakh`), n * LAKH + 50000, say(n)); assert.equal(findMoney(`${say(n)} thousand`), n * 1000, say(n));
    assert.equal(findMoney(`three lakh ${say(n)} thousand`), 3 * LAKH + n * 1000, say(n)); assert.equal(findMoney(`${n} lakh`), n * LAKH); assert.equal(findMoney(`${n}.5 lakh`), n * LAKH + 50000);
  }
});
test("leaves everything that is not an amount alone", () => {
  for (const s of ["cut the budget to 6 lakh", "why not Beauty 25?", "two posts for Sport 01 and a half", "only creators under 5 lakh followers", "no more than 1 lakh on one creator", "I do like it", "teen creators", "do more with her"]) assert.equal(plainly(s), s);
  assert.equal(readCount("twenty five creators"), 25); assert.deepEqual(readChange("seven and a half percent"), { share: .075 }); assert.deepEqual(readChange("half"), { share: .5 }); assert.deepEqual(amountsIn("5 lakh followers, 3 lakh rupees"), [300000]);
});
test("a request with a spoken amount changes the budget to exactly that", () => {
  const ctx = { ids: ["Beauty 07"], open: null };
  for (const [s, how, n] of [["make it seven and a half lakh", "to", 7.5], ["cut the budget to six and a half lakh", "to", 6.5], ["budget sadhe saat lakh kar do", "to", 7.5], ["raise it by one lakh twenty thousand", "up", 1.2], ["what if we had twenty five lakh", "to", 25]]) {
    const r = listen(s, ctx); assert.equal(r?.length, 1, s); assert.equal(r[0].how, how, s); assert.equal(readChange(r[0].amount).money, Math.round(n * LAKH), s);
  }
});
test("a piece of an amount from the language model is not taken for the whole", () => {
const load = f => JSON.parse(readFileSync(new URL(f, import.meta.url))), data = load("../data/creators.json"), [first] = load("../data/readings.json"), desk = new Desk(data);
  assert.ok(desk.open(goalFrom(first.reading, first.words, data), 1000000));
  const say = (amount, s) => trustworthy({ do: [{ action: "budget", how: "to", amount, names: [], kinds: [], languages: [] }] }, s, desk)[0].amount;
  assert.equal(readChange(say("a half lakh", "could we do it with seven and a half lakh")).money, 750000);
  assert.equal(readChange(say("seven and a half lakh", "could we do it with seven and a half lakh")).money, 750000);
  assert.equal(say("2 lakh", "make it a bit less"), null);
});
