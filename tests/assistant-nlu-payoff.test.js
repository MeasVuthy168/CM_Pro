"use strict";
// node --test tests/
// Loan Payoff questions are answered once: "pay off" words are the Loan
// Payoff figure; "loan completed" words keep the Loan Completed card.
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

test("loan completed words keep the Loan Completed card; other figures unchanged", () => {
  assert.equal(N.parse("កម្ចីបានបញ្ចប់ខែនេះ").type, "completed");
  assert.equal(N.parse("loan completed").type, "completed");
  assert.equal(N.parse("open loan completed").type, "navigate");
  assert.equal(N.parse("ការបញ្ចេញឥណទាន").metric, "disb");
  assert.equal(N.parse("NPL ថ្ងៃនេះ").metric, "npl");
  assert.equal(N.parse("promise to pay today").type, "work");
});
