"use strict";
// node --test tests/
// Loan Payoff questions are answered once, from the reports' figures:
// "pay off" words are Loan Payoff; "loan completed" words are Loan Payoff
// + WO (metric "completed"); "open loan completed" opens the page.
const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../assets/js/assistant-nlu.js");

test("pay off words ask for the Loan Payoff figure", () => {
  for (const q of ["ការបង់ផ្តាច់ឥណទាន", "បង់ផ្ដាច់ សាខាញរ", "loan payoff Nhor", "paid off", "pay off this month"]) {
    const r = N.parse(q);
    assert.equal(r.type, "ask", q);
    assert.equal(r.metric, "payoff", q);
  }
  const rank = N.parse("CO បង់ផ្តាច់ច្រើនជាងគេ");
  assert.deepEqual([rank.metric, rank.rank && rank.rank.level, rank.rank && rank.rank.dir], ["payoff", "officer", "top"]);
  assert.equal(N.parse("paid off vs end of last month").compare.mode, "month");
});

test("loan completed words ask for Loan Payoff + WO; other figures unchanged", () => {
  for (const q of ["កម្ចីបានបញ្ចប់ខែនេះ", "loan completed"]) {
    const r = N.parse(q);
    assert.deepEqual([r.type, r.metric], ["ask", "completed"], q);
  }
  assert.equal(N.parse("loan completed vs end of last month").compare.mode, "month");
  assert.equal(N.parse("open loan completed").type, "navigate");
  assert.equal(N.parse("ការបញ្ចេញឥណទាន").metric, "disb");
  assert.equal(N.parse("NPL ថ្ងៃនេះ").metric, "npl");
  assert.equal(N.parse("promise to pay today").type, "work");
});
