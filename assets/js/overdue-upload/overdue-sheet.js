// =====================================================
// Upload Overdue from CM (owner, 30/12/2026) — the MIS file check and the
// Overdue sheet's column names. The rows themselves are built on the
// server (CM-backend lib/overdue-build.js), which keeps the same lists.
// Pure functions, no DOM: used by the page, its worker and the tests.
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OverdueSheet = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FIRST_ROW = 6; // Overdue B6
  const MIS_COLS = 75; // MIS A..BW -> Overdue B..BX
  const MIS_HEADERS = ["COM_CODE", "LD_NUMBER", "CIF", "CUST_NAME", "ENG_NAME", "CATEGORY", "CCY", "LOAN_SIZE", "OS_PRN", "OS_INT",
    "VALUE_DATE", "ROLL_OVER_DATE", "ORG_MATURITY", "LAST_MATURITY", "LOAN_SIZE_CIF", "OS_AMT_USD", "RATIO", "LOAN_TERM",
    "PAY_TYPE", "DAY_DUE", "ORG_CLASS", "RECLASSIFY_TO", "STANDBY_CLASS", "FINAL_CLASS", "CONSISTENCY_CLASS", "OBLIGOR_CLASS",
    "RECLASSIFY_DATE", "STANDBY", "STANDBY_DATE", "DUE_DATE", "PRINCIPALDUE", "INTERESTDUE", "PENALTYDUE", "CO_BORROWER",
    "OFFICER", "SYS_STATUS", "COLL_PRI_PER", "COLL_INT_PER", "COLL_PEN_PER", "COLL_PRI_END", "COLL_INT_END", "COLL_PEN_END",
    "PRODUCTS", "STAGE_EAD", "One Obligor", "Floating_Date", "SECTOR_P", "SECTOR_NBC", "CONCESSION_TYPE", "REMARK_COLL",
    "LOAN_SIZE_RATIO", "LOAN_REFERENCE", "VILLAGE_NAME", "COMMUNE_NAME", "DISTRICT_NAME", "PROVINCE_NAME", "VILLAGE_CODE",
    "COMMUNE_CODE", "DISTRICT_CODE", "PROVINCE_CODE", "BUS_INDUSTRY", "BUS_SUB_INDUSTRY", "BUS_SECTION", "BUS_SUB_SECTION",
    "S_SECTOR", "PROV_METHOD", "SECTOR_P_IFRS", "SECTOR_NBC_IFRS", "SUBPURPOSE", "COST_CENTER", "MOU_REFERENCE",
    "BAL_ACCOUNT", "DRAWDOWN_ACCOUNT", "Remark_DayDue", "NOTE"];
  // Overdue row 5, B..CG (BX's header is "-", CB's an #N/A formula).
  const HEADERS = [...MIS_HEADERS.slice(0, MIS_COLS - 1), "-", "LD-CIF", "Branch", "Product", "#N/A",
    "Loan_Reclass", "Team", "Co Respone", "Address", "Paid"];

  // Index in the uploaded row (B = 0) -> sheet letter.
  function colName(i) {
    let n = i + 2, s = "";
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  const str = v => (v === undefined || v === null ? "" : String(v));
  const headerKey = s => str(s).replace(/\s+/g, " ").trim().toLowerCase();

  // top: file rows 1..5, header: file row 7.
  function checkMis(top, header) {
    const problems = [];
    const text = top.map(r => str((r || []).find(v => v !== undefined && v !== null && v !== "")));
    const title = text[1] || "";
    if (!/NBC_Overdue of Loan/i.test(title)) problems.push({ code: "title", value: title.slice(0, 80) });
    const pick = re => { for (const t of text) { const m = t.match(re); if (m) return m[1].trim(); } return ""; };
    const period = pick(/^\s*Period\s*:\s*(\S+)/i);
    const office = pick(/^\s*Office\s*:\s*(\S+)/i);
    if (!/^\d{8}$/.test(period)) problems.push({ code: "period", value: period });
    const bad = [];
    for (let i = 0; i < MIS_COLS; i++) {
      if (headerKey((header || [])[i]) !== headerKey(MIS_HEADERS[i])) {
        bad.push({ col: colName(i - 1), expected: MIS_HEADERS[i], found: str((header || [])[i]).slice(0, 60) });
      }
    }
    if (bad.length) problems.push({ code: "header", count: bad.length, first: bad.slice(0, 5) });
    return { title, period, office, problems };
  }

  return { FIRST_ROW, MIS_COLS, MIS_HEADERS, HEADERS, colName, checkMis };
});
