// Upload Overdue from CM (owner, 30/12/2026): the MIS file check.
const test = require("node:test");
const assert = require("node:assert");
const S = require("../assets/js/overdue-upload/overdue-sheet.js");

const top = [["ACLEDA Bank Plc."], ["NBC_Overdue of Loan(Grid)_Merge"], ["Office : KH0010001"], ["Currency : ALL"], ["Period : 20261228"]];

test("Overdue sheet: columns B..CG", () => {
  assert.equal(S.HEADERS.length, 84);
  assert.equal(S.colName(0), "B");
  assert.equal(S.colName(83), "CG");
  assert.equal(S.HEADERS[S.HEADERS.length - 1], "Paid");
  assert.equal(S.HEADERS[75], "LD-CIF");
});

test("Overdue sheet: MIS title, period, header", () => {
  const ok = S.checkMis(top, S.MIS_HEADERS.slice());
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.period, "20261228");
  assert.equal(ok.office, "KH0010001");
  const h = S.MIS_HEADERS.slice(); h[2] = "CIF_NO";
  const bad = S.checkMis([top[0], ["NBC_LoanOutstanding(Gird)_Merge"], top[2], top[3], ["Period : x"]], h);
  assert.deepEqual(bad.problems.map(p => p.code), ["title", "period", "header"]);
  assert.equal(bad.problems[2].first[0].col, "C");
});
