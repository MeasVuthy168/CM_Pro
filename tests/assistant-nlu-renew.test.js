"use strict";
// Renew (paid off, then a new LD within 30 days): its own figure.
const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../assets/js/assistant-nlu.js");

test("renew words ask for the Renew rate", () => {
  for (const q of ["អត្រា Renew ខែនេះ", "renew rate this month", "ខ្ចីបន្ត សាខាញរ", "renewal Nhor", "renew of paid off loans"]) {
    const r = N.parse(q);
    assert.deepEqual([r.type, r.metric], ["ask", "renew"], q);
  }
  const rank = N.parse("CO renew ច្រើនជាងគេ");
  assert.deepEqual([rank.metric, rank.rank && rank.rank.level, rank.rank && rank.rank.dir], ["renew", "officer", "top"]);
  assert.equal(N.parse("renew vs end of last month").compare.mode, "month");
  // Pay off words stay Loan Payoff.
  assert.equal(N.parse("បង់ផ្តាច់ សាខាញរ").metric, "payoff");
});

test("the welcome's new chips are understood (km + en)", () => {
  assert.deepEqual([N.parse("កម្ចីបានបញ្ចប់ខែនេះ").metric, N.parse("Loans completed this month").metric], ["completed", "completed"]);
  assert.deepEqual([N.parse("អត្រា Renew ខែនេះ").metric, N.parse("Renew rate this month").metric], ["renew", "renew"]);
});
