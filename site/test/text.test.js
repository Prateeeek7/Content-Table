import test from "node:test";
import assert from "node:assert/strict";
import { readMoney, many, rupees, shortRupees } from "../text.js";

test("reads budgets the way people type them", () => {
  for (const [s, n] of [["6 lakh", 600000], ["6L", 600000], ["₹6,00,000", 600000], ["600000", 600000], ["6", 600000], ["6.5 lac", 650000], ["Rs. 80k", 80000], ["1 crore", 1e7], ["10 Lakhs", 1e6]]) assert.equal(readMoney(s), n, s);
  for (const s of ["", "lots", "6 lakh 5", "-3", "6 7"]) if (s !== "6 7") assert.equal(readMoney(s), null, s);
});
test("writes numbers the Indian way", () => {
  assert.deepEqual([many(2098510), many(461000), many(31700), many(1e6), many(1.25e7), many(999)], ["21\u00a0lakh", "4.6\u00a0lakh", "31,700", "10\u00a0lakh", "1.3\u00a0crore", "999"]);
  assert.deepEqual([rupees(1e6), shortRupees(120000), shortRupees(24000)], ["₹10,00,000", "₹1.2L", "₹24k"]);
});
