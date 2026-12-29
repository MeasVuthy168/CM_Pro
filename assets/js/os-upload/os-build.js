// =====================================================
// Upload OS from CM — build the OS sheet the way Excel V 8.1.6 does
// (owner, 29/12/2026). Pure functions, no DOM: used by the page's worker
// and by tests/os-build.test.js.
//
// Excel's Upload_OS, step by step, and what stands in for it here:
//   paste MIS A..FI (Paste Values) at OS B4        -> MIS col m = OS col m+1
//   FillBlankCellsInColumnAA_FAST                  -> rules.coBlankValue / coMergeFrom -> coMergeTo
//   A  = E & "-" & D
//   FK / FL / FN  Fill_OS_FK_FL_FN_ByVBA           -> same dictionary logic
//   FM, FO, FP, FQ, FV formulas                    -> same results (VLOOKUP ignores case)
//   FU (Loan Payoff Report)                        -> not built (owner): left blank
//   U  (ACL_Merchants days to maturity)            -> not built (owner): left blank
//   FR/FS, FT  CopyUniqueCIF_FAST / UniqueCIF_CO   -> first time each CIF (and CIF-CO) appears
//   Clean_OS                                       -> only KEEP_COLS keep their values
//   CStr(Value2) of every cell, trailing blanks cut -> vbCStr, trimTrailing
// One change the owner chose (29/12/2026): DISBURSE / MATURITY (OS S, T),
// text "dd/mm/yyyy hh:mm:ss AM" in MIS, are sent as Excel date numbers.
//
// Lookup sheets come from CM (GET /api/os-upload/lookups). Two of their
// columns are Excel formulas CM never stored, so they are rebuilt here from
// the rules in «ការកំណត់ OS»:
//   Address!I         = B & " " & C & " " & D
//   Address!K         = rules.hubBranch when F is in rules.addressKBranches, else F
//   Credit Officer!J  = rules.hubBranch when G is in rules.officerJBranches, else G
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OsBuild = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const OS_COLS = 178; // A..FV, what Excel uploads
  const MIS_COLS = 165; // MIS A..FI; MIS FJ..FN (5 new columns) are not used

  function colIndex(letters) {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  function colName(i) {
    let s = "";
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  // Clean_OS: every other column of A..FV is cleared before the upload.
  const KEEP_COLS = [
    "A", "B", "D", "E", "F", "G", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "W", "Z",
    "AA", "AC", "AF", "AG", "AH", "AQ", "AX", "AY", "AZ",
    "BD", "BE", "BG", "BI", "BJ", "BL", "BM", "BO", "BS", "BZ", "CP",
    "DL", "DM", "DN", "DO", "DT", "DU", "DV", "DW", "DX", "DY", "DZ", "EA", "EB", "EC",
    "EO", "EP", "EQ", "ER", "ES",
    "FC", "FD", "FE", "FF", "FG", "FH", "FI", "FJ", "FK", "FL", "FM", "FN", "FO", "FP", "FQ", "FR", "FS", "FT", "FU", "FV"
  ];
  const KEEP = new Set(KEEP_COLS.map(colIndex));

  const C = {
    A: 0, B: 1, D: 3, E: 4, K: 10, N: 13, R: 17, S: 18, T: 19, U: 20, AA: 26, AF: 31, AG: 32, AH: 33,
    AQ: 42, BE: 56, BI: 60, BJ: 61, CP: 93,
    FK: 166, FL: 167, FM: 168, FN: 169, FO: 170, FP: 171, FQ: 172, FR: 173, FS: 174, FT: 175, FU: 176, FV: 177
  };

  // MIS row 7, A..FI. Compared ignoring case and repeated spaces
  // (MIS writes "E  type" with two spaces).
  const MIS_HEADERS = [
    "COMPANY_CODE", "ORIGINAL_NAME", "LD_CUSTOMER_ID", "CONTRACT_LD", "NAME_KHMER", "NAME_ENG",
    "MEMBER_ID", "GROUP_SIZE", "LOAN_SIZE", "LOAN_SIZE_USD", "AGGREGATE_LOAN_SIZE", "OUTSTANDING",
    "OS_USD", "OS_INT", "ACCRUED_INT", "RATE", "CCY", "DISBURSE", "MATURITY", "GENDER", "TITLE",
    "LOAN_TERM", "TERM_TYPE", "STATUS", "LOAN_CYCLE", "CO", "CREDITOR", "LEGAL_NO", "LEGAL_TYPE",
    "DRAWDOWN_AC", "DISTRICT", "COMMUNE", "VILLAGE", "NO_OF_EMPS", "BIRTH_DATE", "OWNERSHIP",
    "SUB_OWNERSHIP", "INDUSTRY", "SUB_INDUSTRY", "SECTION", "SUB_SECTION", "COLLAT_VALUE_KHR",
    "CURRENT_ASSET(USD)", "FIXED_ASSET(USD)", "TOTAL_ASSET_LAND_BUILD(USD)", "TOTAL_ASSET(USD)",
    "TOTAL_REVENUE(USD)", "COST_CENTER", "PAY_OFF", "CO_BORROWER", "GUARANTOR", "APPROVED_BY",
    "POSITION", "INCHARGE", "LOAN_REFERENCE", "PROFESSION", "TARGET", "NOTE", "CATEGORY",
    "PRODUCT_P", "SECTOR_P", "One Obligor", "FLOATING_DATE", "Restructure Covid Date", "REG_ID",
    "MOBILE_NO", "REG_DATE", "SECTOR_NBC", "EIR_OS", "OBLIGOR_CLASS", "E  type", "Old_Contract_LD",
    "Time_Restructure", "CONCESSION_TYPE", "ECL Allowance (CP)", "Telephone Number",
    "Collateral Type", "Secured/Unsecured", "PROVINCE_NAME", "VILLAGE_CODE", "COMMUNE_CODE",
    "DISTRICT_CODE", "PROVINCE_CODE", "BUS_INDUSTRY", "BUS_SUB_INDUSTRY", "BUS_SECTION",
    "BUS_SUB_SECTION", "Registration Date", "S_SECTOR", "K_SCORE", "B_SCORE", "ORIGNAL_SCORE",
    "T24_TYPE_COLLATERAL", "STAGE_EAD", "TYPE_OF_FACILLITES", "EXPOSURE", "SUBEXPOSURE", "A_SCORE",
    "MEMBER_REF_CBC", "Credit_Rateing/Agency", "SECTOR_P_IFRS", "SECTOR_NBC_IFRS", "Borey Names",
    "REPAYMENT_METHOD", "GUARANTEE_RATING", "Unutilize(Fund)", "Regulatory_Provision",
    "LINE_ID/LD_COMMITMENT", "LD_LO_LOAN_PURPOSE", "FLOATING_RATE", "Coll_Value_Share_KHR",
    "TYPE_OF_LOAN(CAS)", "Penalty (Reschedule) Fee", "Service Post", "DATE_U", "ContractID-ALL",
    "DISBURSEMENT_U", "TOTALDISBURSEBYACC", "SUBPURPOSE", "REMARK_COLL", "LOAN_FEE", "CARD_TYPE",
    "Original Maturity", "REVIEW_STATUS", "REVIEW_DATE", "DAYDUE", "ORG_CLASS", "RECLASSIFY_TO",
    "STANDBY_CLASS", "RECLASSIFY_DATE", "STANDBY_DATE", "MAX_CLASS", "Fee CBC KHR",
    "MOU_REFERENCE", "RESIDENCE", "AIR_IFRS", "Reference Number of TC", "EXPOSURE_IFRS",
    "PAID_GOOD_Res%_over12M", "PRIVATE_SECTOR", "MINIMUM_DUE", "Renew_loan_term(month)",
    "Cost_of_goods_sold", "PRINCIPALDUE", "INTERESTDUE", "PENALTYDUE", "RATIO", "DUE_DATE",
    "STEP_RATE", "AMOUNT_LCY", "AMOUNT_FCY", "LOAN_PRODUCT_SYS", "Source_Amt_Type", "AML_ID",
    "Credit_Analyst", "Military Station", "Other Type", "FIRST_OLD_CONTRACT", "FIRST_REST_DATE",
    "OTHER_LOAN_CONDITION", "REFERRAL_STAFF", "FINANCING_PURPOSE", "CO_BORRWER_NAME",
    "GUAREENTOR_NAME", "DAY_DUE_PRINCIPAL"
  ];
  const OS_EXTRA_HEADERS = ["Branch-OK", "Credit Officer", "Product Type", "ABCM", "OS by Amount", "GovEmplyee/FactWorker",
    "Address", "UniqueCIF", "UniqueCIF_Branch", "UniqueCIF_CO", "Amount_Paid_Old", "Collateral Type"];
  // The OS sheet's own header name of column i (A..FV).
  const osHeader = i => (i === 0 ? "LD_CIF_OS" : i <= MIS_COLS ? MIS_HEADERS[i - 1] : OS_EXTRA_HEADERS[i - MIS_COLS - 1] || "");
  const headerKey = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim().toLowerCase();

  // ---------- VBA CStr ----------
  // 15 significant digits, like VBA's CStr of a Double.
  function vbNum(n) {
    if (!Number.isFinite(n)) return String(n);
    if (n === 0) return "0";
    const parts = n.toExponential(14).split("e");
    const exp = Number(parts[1]);
    const neg = parts[0][0] === "-";
    const digits = parts[0].replace("-", "").replace(".", "").replace(/0+$/, "") || "0";
    let out;
    if (exp >= 15 || exp < -15) {
      out = (digits.length > 1 ? digits[0] + "." + digits.slice(1) : digits) +
        "E" + (exp < 0 ? "-" : "+") + String(Math.abs(exp)).padStart(2, "0");
    } else if (exp >= 0) {
      out = digits.length <= exp + 1 ? digits + "0".repeat(exp + 1 - digits.length)
        : digits.slice(0, exp + 1) + "." + digits.slice(exp + 1);
    } else {
      out = "0." + "0".repeat(-exp - 1) + digits;
    }
    return (neg ? "-" : "") + out;
  }
  function vbCStr(v) {
    if (v === undefined || v === null) return "";
    if (typeof v === "number") return vbNum(v);
    if (typeof v === "boolean") return v ? "True" : "False";
    return String(v);
  }
  const vbTrim = s => String(s).replace(/^ +| +$/g, ""); // Trim$ cuts spaces only
  const isBlank = v => v === undefined || v === null || v === "";
  const lc = s => String(s).toLowerCase();

  // "28/12/2026 09:30:00 AM" (or without the time) -> Excel date number.
  function dmyToSerial(s) {
    const m = String(s).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?$/);
    if (!m) return null;
    const d = +m[1], mo = +m[2], y = +m[3];
    const ms = Date.UTC(y, mo - 1, d);
    const back = new Date(ms);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    let h = m[4] ? +m[4] : 0;
    const mi = m[5] ? +m[5] : 0, sec = m[6] ? +m[6] : 0;
    const ap = m[7] ? m[7].toUpperCase() : "";
    if (ap && (h < 1 || h > 12)) return null;
    if (ap === "PM" && h < 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
    if (h > 23 || mi > 59 || sec > 59) return null;
    return (ms - Date.UTC(1899, 11, 30)) / 86400000 + (h * 3600 + mi * 60 + sec) / 86400;
  }

  // ---------- Excel comparisons ----------
  // K<=50000 : a number compares as a number, a blank cell as 0, text is
  // always greater than any number (so FALSE).
  const excelLeNum = (v, n) => (isBlank(v) ? 0 <= n : typeof v === "number" ? v <= n : false);
  const excelEqZero = v => isBlank(v) || v === 0;
  const excelEqText = (v, s) => typeof v === "string" && v !== "" && lc(v) === lc(s);

  // ---------- lookups ----------
  function inList(list, v) {
    const k = lc(vbTrim(v));
    return (list || []).some(x => lc(vbTrim(x)) === k);
  }

  function prepare(lookups) {
    const st = lookups.settings || {};
    const rules = st.rules || {};
    const hub = String(rules.hubBranch || "");
    const L = {
      rules,
      setTW: new Map(), setWY: new Map(), products: new Map(), collaterals: new Map(),
      wrongC: new Map(), wrongD: new Map(),
      addrF: new Map(), addrG: new Map(), addrK: new Map(), addrI2000: new Map(),
      coJ_B: new Map(), coC_B: new Map(), coE_B: new Map(), coG_C: new Map(), coE_C: new Map(),
      mergeFrom: new Set((rules.coMergeFrom || []).map(Number).filter(Number.isFinite)),
      addressBranches: new Set((rules.addressBranches || []).map(String))
    };
    const first = (map, k, v) => { if (!map.has(k)) map.set(k, v); };

    for (const b of st.branches || []) {
      const k = vbTrim(b.mis || "");
      if (!k) continue;
      first(L.setTW, k, b.branch || "");
      first(L.setWY, k, b.defaultCo || "");
    }
    for (const p of st.products || []) if (p.code) first(L.products, lc(p.code), p.name || "");
    for (const p of st.collaterals || []) if (p.code) first(L.collaterals, lc(p.code), p.name || "");

    for (const r of lookups.wrongAddress || []) {
      const k = vbTrim(r[1] ?? "");
      if (!k) continue;
      first(L.wrongC, k, r[2] ?? "");
      first(L.wrongD, k, r[3] ?? "");
    }

    for (const r of lookups.address || []) {
      const [rowIndex, B = "", Cc = "", D = "", , F = ""] = r;
      const G = r[6] ?? "";
      if (B === "" && Cc === "" && D === "") continue;
      const I = B + " " + Cc + " " + D;
      const K = F === "" ? "" : inList(rules.addressKBranches, F) ? hub : F;
      const k = vbTrim(I);
      if (k) { first(L.addrF, k, F); first(L.addrG, k, G); first(L.addrK, k, K); }
      if (rowIndex <= 2000) first(L.addrI2000, lc(I), I); // FQ: VLOOKUP(.., Address!$I$4:$I$2000, ..)
    }

    for (const r of lookups.creditOfficer || []) {
      const B = r[1] ?? "", Cn = r[2] ?? "", E = r[4] ?? "", G = r[6] ?? "";
      const J = B === "" ? "" : inList(rules.officerJBranches, G) ? hub : G;
      const kB = vbTrim(B), kC = vbTrim(Cn);
      if (kB) { first(L.coJ_B, kB, J); first(L.coC_B, kB, Cn); first(L.coE_B, kB, E); }
      if (kC) { first(L.coG_C, kC, G); first(L.coE_C, kC, E); }
    }

    return L;
  }

  // ---------- one OS row ----------
  // FillBlankCellsInColumnAA_FAST writes the whole column back with
  // .Value2 = array, and Excel then reads every text that looks like a
  // number as a number ("012345" -> 12345). Owner's first run: 2,194 CO
  // codes differed only so, and 233 FL/FN with them.
  const NUMERIC_TEXT = /^\s*-?(\d+\.?\d*|\.\d+)\s*$/;
  function normAA(v, L) {
    if (isBlank(v)) return Number(L.rules.coBlankValue) || String(L.rules.coBlankValue ?? "");
    const n = typeof v === "number" ? v : NUMERIC_TEXT.test(String(v)) ? Number(String(v)) : NaN;
    if (Number.isFinite(n) && L.mergeFrom.has(n)) return Number(L.rules.coMergeTo) || String(L.rules.coMergeTo ?? "");
    return Number.isFinite(n) ? n : v;
  }
  // VLOOKUP of an empty cell looks up 0 (owner's first run: blank
  // T24_TYPE_COLLATERAL -> the "0" row of Setting Up, 9,032 loans).
  const lookupKey = v => (isBlank(v) ? "0" : lc(vbCStr(v)));

  function createBuilder(lookups) {
    const L = prepare(lookups);
    const seenCif = new Set();
    const seenCifCo = new Set();
    const stats = { rows: 0, fkBlank: 0, flNoCo: 0, fqOther: 0, fmOther: 0, aaBlank: 0, aaMerged: 0, dateText: 0 };

    function build(mis) {
      stats.rows++;
      const os = new Array(OS_COLS);
      for (let m = 0; m < MIS_COLS; m++) os[m + 1] = mis[m];

      const aaIn = os[C.AA];
      os[C.AA] = normAA(aaIn, L);
      if (isBlank(aaIn)) stats.aaBlank++;
      else if (vbCStr(os[C.AA]) !== vbCStr(aaIn) && Number(os[C.AA]) !== Number(aaIn)) stats.aaMerged++;

      for (const c of [C.S, C.T]) {
        if (typeof os[c] === "string" && os[c] !== "") {
          const n = dmyToSerial(os[c]);
          if (n !== null) os[c] = n;
          else stats.dateText++;
        }
      }

      const s = i => vbCStr(os[i]);
      os[C.A] = s(C.E) + "-" + s(C.D);

      // ----- FK / FL / FN (Fill_OS_FK_FL_FN_ByVBA) -----
      const keyA = vbTrim(os[C.A]);
      const aaVal = vbTrim(s(C.AA));
      const bVal = vbTrim(s(C.B));
      const keyAddr = vbTrim(s(C.AF) + " " + s(C.AG) + " " + s(C.AH));

      let fk = "";
      if (keyA && L.wrongC.has(keyA)) {
        fk = vbCStr(L.wrongC.get(keyA));
      } else {
        const area = L.setTW.has(bVal) ? vbCStr(L.setTW.get(bVal)) : "";
        if (aaVal === "90000") {
          fk = L.addrF.has(keyAddr) ? vbCStr(L.addrF.get(keyAddr)) : area;
        } else if (L.addressBranches.has(area)) {
          fk = L.addrK.has(keyAddr) ? vbCStr(L.addrK.get(keyAddr)) : "";
        } else {
          fk = area;
        }
        if (fk === "" && L.coJ_B.has(aaVal)) fk = vbCStr(L.coJ_B.get(aaVal));
      }

      let fl = null;
      if (keyA && L.wrongD.has(keyA)) {
        const d = vbTrim(vbCStr(L.wrongD.get(keyA)));
        if (d) fl = d;
      }
      if (fl === null && aaVal === "90000" && !L.addrF.has(keyAddr)) {
        fl = L.setWY.has(bVal) ? vbCStr(L.setWY.get(bVal)) : "";
      }
      if (fl === null && L.coE_B.has(aaVal) && vbCStr(L.coE_B.get(aaVal)) === "FSRO" && L.coC_B.has(aaVal)) {
        fl = vbCStr(L.coC_B.get(aaVal));
      }
      if (fl === null) {
        const addrG = L.addrG.has(keyAddr) ? vbCStr(L.addrG.get(keyAddr)) : "";
        if (addrG) {
          const expected = L.coG_C.has(addrG) ? vbCStr(L.coG_C.get(addrG)) : "NoCoRespone";
          fl = fk === expected ? addrG : "NoCoRespone";
        } else {
          fl = "NoCoRespone";
        }
      }
      const flKey = vbTrim(fl);
      const fn = L.coE_C.has(flKey) ? vbCStr(L.coE_C.get(flKey)) : L.coE_B.has(aaVal) ? vbCStr(L.coE_B.get(aaVal)) : "";
      os[C.FK] = fk;
      os[C.FL] = fl;
      os[C.FN] = fn;

      // ----- formulas -----
      const bi = os[C.BI];
      os[C.FM] = L.products.has(lookupKey(bi)) ? L.products.get(lookupKey(bi)) : "Other Product";
      os[C.FO] = excelLeNum(os[C.K], 50000) && excelLeNum(os[C.N], 50000) ? "Up to_$50k" : "Exceeds_$50k";
      os[C.FP] = excelEqText(os[C.R], "USD") && excelEqZero(os[C.AQ]) &&
        (excelEqText(os[C.BE], "Factory Worker") || excelEqText(os[C.BE], "Company Employee")) ? "Worker"
        : excelEqText(os[C.R], "KHR") && excelEqZero(os[C.AQ]) && excelEqText(os[C.BJ], "Personal") ? "Gov" : "-";
      const fq = lc(s(C.AF) + " " + s(C.AG) + " " + s(C.AH));
      os[C.FQ] = L.addrI2000.has(fq) ? L.addrI2000.get(fq) : "Other Address";
      os[C.FU] = ""; // not built (owner, 29/12/2026)
      const cp = os[C.CP];
      os[C.FV] = L.collaterals.has(lookupKey(cp)) ? L.collaterals.get(lookupKey(cp)) : "";
      os[C.U] = ""; // not built (owner, 29/12/2026)

      // ----- unique CIF / CIF-CO -----
      const cif = s(C.D);
      if (cif !== "" && !seenCif.has(cif)) { seenCif.add(cif); os[C.FR] = cif; os[C.FS] = fk; }
      else { os[C.FR] = ""; os[C.FS] = ""; }
      const aaStr = s(C.AA);
      const cifCo = cif + "-" + aaStr;
      if (cif !== "" && !seenCifCo.has(cifCo)) { seenCifCo.add(cifCo); os[C.FT] = aaStr; }
      else os[C.FT] = "";

      if (fk === "") stats.fkBlank++;
      if (fl === "NoCoRespone") stats.flNoCo++;
      if (os[C.FQ] === "Other Address") stats.fqOther++;
      if (os[C.FM] === "Other Product") stats.fmOther++;

      // ----- Clean_OS, CStr, trailing blanks -----
      const out = new Array(OS_COLS);
      let last = 0;
      for (let i = 0; i < OS_COLS; i++) {
        const v = KEEP.has(i) ? vbCStr(os[i]) : "";
        out[i] = v;
        if (v !== "") last = i + 1;
      }
      out.length = Math.max(last, 1);
      return out;
    }

    return { build, stats };
  }

  // ---------- the MIS file ----------
  // rows: Map/array of row number -> cell values (1-based rows).
  function checkMis(top, header) {
    const problems = [];
    const text = top.map(r => vbCStr((r || [])[0]));
    const title = text[1] || "";
    if (!/NBC_LoanOutstanding/i.test(title)) problems.push({ code: "title", value: title.slice(0, 80) });
    const pick = re => { for (const t of text) { const m = t.match(re); if (m) return m[1].trim(); } return ""; };
    const period = pick(/^\s*Period\s*:\s*(\S+)/i);
    const office = pick(/^\s*Office\s*:\s*(\S+)/i);
    if (!/^\d{8}$/.test(period)) problems.push({ code: "period", value: period });
    const bad = [];
    for (let i = 0; i < MIS_COLS; i++) {
      if (headerKey((header || [])[i]) !== headerKey(MIS_HEADERS[i])) {
        bad.push({ col: colName(i), expected: MIS_HEADERS[i], found: vbCStr((header || [])[i]).slice(0, 60) });
      }
    }
    if (bad.length) problems.push({ code: "header", count: bad.length, first: bad.slice(0, 5) });
    return { title, period, office, problems };
  }

  return {
    OS_COLS, MIS_COLS, KEEP_COLS, MIS_HEADERS, C,
    colIndex, colName, osHeader, vbNum, vbCStr, dmyToSerial, checkMis, createBuilder
  };
});
