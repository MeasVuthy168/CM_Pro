/* =========================================================
   pages/spotcheck/  ->  js/spotcheck.js
   Add / Edit / Delete for Facilities Spot Check records.

   Sits alongside spotcheck-loader.js the same way arrears.js
   sits alongside arrears-loader.js: the loader only handles
   topbar/bottomnav/splash/offline-banner/notification-badge;
   this file owns all page behavior and does NOT touch the
   component loading.

   Mirrors the VBA (ReportSP_Mongo + frmSpotCheck) logic:
   - CIF is the unique key
   - Required fields match ValidateSpotCheckForm
   - Delete removes from server first, then updates local state

   ASSUMPTIONS TO VERIFY / ADJUST:
   - API base + endpoints: reuses /api/reportsp/*
   - OPTION_LISTS below are placeholders — the real values come
     from the "Setting Up" sheet / combobox RowSource in Excel,
     which I don't have. Fill these in with real values.
   - Occupation autosuggest source: Setting Up!AO18:AO350 in
     Excel — mapped here to GET /api/settings/occupation-list
     returning a plain string array. Adjust to match your backend.
   - Owner restriction (5 hardcoded user IDs in IsAllowedReportSPUser)
     is NOT enforced client-side here — enforce server-side.
   ========================================================= */

const SC_EP = {
  list: API.BASE_URL + "/api/reportsp/get",
  upsert: API.BASE_URL + "/api/reportsp/upsert",
  delete: API.BASE_URL + "/api/reportsp/delete",
  nbcosByCif: API.BASE_URL + "/api/nbcos/byCif/",
  export: API.BASE_URL + "/api/spotcheck/export/",
  exportBatch: API.BASE_URL + "/api/spotcheck/export-batch",
};

// Most forms the "Download Word (all)" zip takes at once (same limit as
// the backend's SPOTCHECK_BATCH_MAX), and how many each request fills.
const SC_WORD_BATCH_MAX = 300;
const SC_WORD_BATCH_CHUNK = 10;
const SC_JSZIP_URL = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";

// 0-based indices into the nbcos "values" array (178 cols) — confirmed
// from the live collection, used to autofill Section I on Add New.
const SC_NBCOS_MAP = {
  branch: 166,
  loanId: 4,
  customerName: 5,
  disbursementDate: 18,
  maturityDate: 19,
  loanSize: 9,
  currency: 17,
  outstanding: 12,
  interestRate: 16,
  loanType: 168,
  term: 22,
  creditOfficer: 26,
};

// ========================================
// TOKEN — same pattern as arrears.js
// ========================================
const scToken =
  localStorage.getItem("token") ||
  sessionStorage.getItem("token");


// Column order B..AI (34 values) — must match the VBA v[] array order exactly
const SC_FIELD_ORDER = [
  "branch", "cif", "loanId", "customerName", "disbursementDate", "maturityDate",
  "loanSize", "currency", "outstanding", "creditOfficer", "interestRate", "loanType", "term",
  "cycle", "repaymentHistory", "lateDays", "loanCompletion", "loanCompletionNote",
  "occupationInFile", "currentOccupation", "businessSituation", "occupationDifferenceNote",
  "collateralType", "collateralChange", "collateralPrice", "collateralNote",
  "purpose", "purposeNote", "repaymentSource", "repaymentSourceNote", "conclusion",
  "spotCheckDate", "owner", "timestamp",
];

// Real values confirmed from the VBA UserForm (frmSpotCheck) dropdowns
const SC_OPTION_LISTS = {
  cboRepaymentHistory: ["ទៀងទាត់", "យឺតយ៉ាវក្នុងខែ", "យឺតយ៉ាវ"],
  cboLoanCompletion: ["ត្រឹមត្រូវ", "មិនត្រឹមត្រូវតាមនីតិវិធីនិងសេចក្តីណែនាំ_Violate"],
  cboBusinessSituation: ["ដដែល", "កើនឡើង", "ឱនភាព", "ក្ស័យធន"],
  cboCollateralType: ["Payroll", "Clean", "ដីភូមិ និងផ្ទះ", "ដីភូមិ ផ្ទះ និងដីស្រែ", "ដីភូមិ", "ដីស្រែ"],
  cboCollateralChange: ["រក្សាភាពដើម", "ប្រែប្រួល", "NA"],
  cboCollateralPrice: ["អាចធានាឥណទានបាន", "មិនអាចធានាឥណទានបាន", "NA"],
  cboPurpose: ["ត្រឹមត្រូវតាមការស្នើសុំ", "មិនត្រឹមត្រូវតាមការស្នើសុំ"],
  cboRepaymentSource: ["ផ្ទាល់ខ្លួន", "សាច់ញាតិ", "អ្នកធានា", "ធនាគារ", "ស្ថាប័នហិរញ្ញវត្ថុ", "មេខ្យល់", "ផ្សេងៗ"],
};

const SC_CONCLUSION_OPTIONS = [
  "ឥណទានមិនមានសញ្ញាណហានិភ័យណាមួយកើតឡើងទេ ៕",
  "យោងតាមការត្រួតពិនិត្យឯកសារឥណទាន និងចុះត្រួតពិនិត្យដល់លំនៅដ្ឋាន បង្ហាញថាឥណទានមិនមានសញ្ញាណហានិភ័យណាមួយកើតឡើងទេ ៕",
];
const SC_CONCLUSION_OTHER = "ផ្សេងៗ (សរសេរផ្ទាល់)";

const SC_REQUIRED_IDS = [
  "txtCIF", "cboCycle", "txtSpotCheckDate", "cboRepaymentHistory", "cboLoanCompletion",
  "txtOccupationInFile", "txtCurrentOccupation", "cboBusinessSituation",
  "cboCollateralType", "cboCollateralChange", "cboCollateralPrice",
  "cboPurpose", "cboRepaymentSource", "cboConclusion",
];

// Required fields that live on Tab I — once all of these are filled while
// still viewing Tab I, the Save button switches to "បន្ទាប់" (Next).
const SC_TAB1_REQUIRED_IDS = ["txtCIF", "cboCycle", "txtSpotCheckDate", "cboRepaymentHistory", "cboLoanCompletion"];

let scAllRecords = [];      // raw {k, v, uploadedAt} from server
let scEditingCIF = null;    // null = adding new
let scDeleteTargetCIF = null;
let scOccupationSuggestions = [];
let scConclusionSuggestions = [];
let scCollateralTypeSuggestions = [...SC_OPTION_LISTS.cboCollateralType]; // presets + typed before   // conclusions written by hand before (សរសេរផ្ទាល់)
let scCurrentRows = [];     // whatever's currently displayed (post-filter, post-sort) — feeds Export Excel
// The table only (owner, 16/12/2026: the card view is gone).
try { localStorage.removeItem("sc_view"); } catch (_) { /* private mode */ }
let scOriginalCycle = null; // the cycle value a record was opened with, while editing — see the cboCycle change listener
let scLastSavedCif = null;  // most recently saved/updated CIF — pinned to the top of the list/card view
let scRiskOnly = false;     // "ត្រូវតាមដាន" tile: only records whose conclusion flags a risk

const scT = (key, vars) => {
  let out = window.CMI18n ? CMI18n.t(key) : key;
  Object.entries(vars || {}).forEach(([k, v]) => { out = out.split(`{${k}}`).join(v); });
  return out;
};

// Toast instead of a blocking alert() (falls back to alert if toast.js
// didn't load).
function scNotify(message, type = "error") {
  if (typeof CMToast !== "undefined" && typeof CMToast.show === "function") {
    CMToast.show({ type, title: message, message: "", duration: 3500 });
  } else {
    alert(message);
  }
}

// A conclusion other than the two "no risk" presets means the officer
// wrote something to follow up on.
function scIsRisk(rec) {
  const c = String(rec.conclusion || "").trim();
  return !!c && !SC_CONCLUSION_OPTIONS.includes(c);
}

// ទៀងទាត់ / យឺតយ៉ាវក្នុងខែ / យឺតយ៉ាវ -> good / warn / bad colour
function scRepaymentTone(value) {
  const i = SC_OPTION_LISTS.cboRepaymentHistory.indexOf(value);
  return i === 0 ? "good" : i === 1 ? "warn" : i === 2 ? "bad" : "";
}

// ---------------------------------------------------------
// Bootstrapping — independent of the component loader; only
// needs the DOM elements this page itself owns (form, list).
// ---------------------------------------------------------
document.addEventListener("DOMContentLoaded", scInit);

async function scInit() {
  scPopulateSelectOptions();
  scBindEvents();
  scBindViewTools();
  scBindPhoneMenu();
  await scRefreshList();
}

function scPopulateSelectOptions() {
  Object.entries(SC_OPTION_LISTS).forEach(([id, options]) => {
    const el = document.getElementById(id);
    if (!el || el.tagName !== "SELECT") return;  // Collateral Type is a typed combobox
    options.forEach((opt) => {
      const o = document.createElement("option");
      o.value = opt;
      o.textContent = opt;
      el.appendChild(o);
    });
  });

  // Conclusion: 2 preset long-form sentences + a custom "other" entry
  // (form dropdown only — the toolbar's Conclusion filter was removed).
  const conclusionEl = document.getElementById("cboConclusion");
  SC_CONCLUSION_OPTIONS.forEach((text) => {
    const o1 = document.createElement("option");
    o1.value = text;
    o1.textContent = text;
    conclusionEl.appendChild(o1);
  });
  const otherOpt = document.createElement("option");
  otherOpt.value = SC_CONCLUSION_OTHER;
  otherOpt.textContent = SC_CONCLUSION_OTHER;
  conclusionEl.appendChild(otherOpt);
}

// ---------------------------------------------------------
// Data loading
// ---------------------------------------------------------
async function scRefreshList() {
  // Officer names load beside the records; the list waits up to 2.5 s
  // for them (so column filters see names from the start), else renders
  // with IDs and re-renders when the names arrive.
  let namesIn = scOfficerById.size > 0;
  const names = namesIn ? null : scLoadOfficerList().then((list) => { scBuildOfficerMap(list); namesIn = true; });
  try {
    const res = await fetch(SC_EP.list, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...scAuthHeaders() },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Load failed");
    scAllRecords = data.data || [];
    if (names) await Promise.race([names, new Promise((r) => setTimeout(r, 2500))]);
    if (names && !namesIn) names.then(() => { scPopulateOfficerOptions(); scRenderList(); });
    scRebuildOccupationSuggestions();
    scPopulateMonthOptions();
    scPopulateBranchOptions();
    scPopulateOfficerOptions();
    scPopulateProductTypeOptions();
    scRenderSummary();
    scRenderList();
  } catch (err) {
    console.error(err);
    scNotify(scT("spotcheck.msg.loadFailed"));
  }
}

// Occupation suggestions come from existing Spot Check records
// themselves — both "មុខរបរពេលខ្ចី" and "មុខរបរបច្ចុប្បន្ន" values already
// saved by any officer — rather than a separate fetch. Rebuilt every
// time the list reloads (after refresh, save, or delete), so a newly
// entered occupation shows up as a suggestion right away next time.
function scRebuildOccupationSuggestions() {
  const set = new Set();
  scAllRecords.forEach((r) => {
    const rec = scRecordToObj(r);
    [rec.occupationInFile, rec.currentOccupation].forEach((v) => {
      const trimmed = (v || "").trim();
      if (trimmed) set.add(trimmed);
    });
  });
  scOccupationSuggestions = Array.from(set).sort((a, b) => a.localeCompare(b));

  // Conclusions typed in "សរសេរផ្ទាល់" (not the preset choices), most
  // used first, for that field's suggestions.
  const counts = new Map();
  scAllRecords.forEach((r) => {
    const c = String(scRecordToObj(r).conclusion || "").trim();
    if (c && !SC_CONCLUSION_OPTIONS.includes(c)) counts.set(c, (counts.get(c) || 0) + 1);
  });
  scConclusionSuggestions = Array.from(counts.keys())
    .sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));

  // Collateral Type can be typed: the preset list first, then other
  // values already saved (legacy wording, types typed by hand).
  const presets = SC_OPTION_LISTS.cboCollateralType;
  const seen = new Set(presets.map(scNormalizeKhmer));
  const extra = new Set();
  scAllRecords.forEach((r) => {
    const v = String(scRecordToObj(r).collateralType || "").trim();
    if (v && !seen.has(scNormalizeKhmer(v))) extra.add(v);
  });
  scCollateralTypeSuggestions = [...presets, ...[...extra].sort((a, b) => a.localeCompare(b))];
}

// ---------------------------------------------------------
// Filter dropdowns — Month/Branch/Officer/Product Type. Branch, Officer
// and Product Type have no master-data source on this page (they're
// free-text fields on each record — see SC_FIELD_ORDER), so their
// options are derived from whatever's actually been entered, same
// low-tech approach assets/js/arrears.js uses for its own Branch/
// Officer/Product filters.
// ---------------------------------------------------------
function scDistinctSorted(records, field) {
  const set = new Set();
  records.forEach((r) => {
    const rec = scRecordToObj(r);
    const v = (rec[field] || "").trim();
    if (v) set.add(v);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

// Keeps the first option (the "All" placeholder) and replaces the rest,
// preserving the current selection if it's still among the new values.
function scSetSelectOptions(selectEl, values, labelFn) {
  const placeholder = selectEl.options[0];
  const currentValue = selectEl.value;
  selectEl.innerHTML = "";
  if (placeholder) selectEl.appendChild(placeholder);
  values.forEach((v) => {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = labelFn ? labelFn(v) : v;
    selectEl.appendChild(o);
  });
  const stillValid = Array.from(selectEl.options).some((o) => o.value === currentValue);
  selectEl.value = stillValid ? currentValue : "";
}

// "YYYY-MM" key derived from the stored "dd-mmm-yyyy" spotCheckDate, via
// the same scStoredToIso() the form already uses.
function scMonthKey(rec) {
  const iso = scStoredToIso(rec.spotCheckDate);
  return iso ? iso.slice(0, 7) : "";
}

function scPopulateMonthOptions() {
  const set = new Set();
  scAllRecords.forEach((r) => {
    const key = scMonthKey(scRecordToObj(r));
    if (key) set.add(key);
  });
  const months = Array.from(set).sort((a, b) => b.localeCompare(a)); // newest first
  scSetSelectOptions(document.getElementById("filterMonth"), months, (v) => {
    const [y, m] = v.split("-");
    return `${m}/${y}`;
  });
}

function scPopulateBranchOptions() {
  scSetSelectOptions(document.getElementById("filterBranch"), scDistinctSorted(scAllRecords, "branch"));
}

// Cascades on the selected Branch — only officers who have at least one
// spot check record under that branch show up.
function scPopulateOfficerOptions() {
  const branch = document.getElementById("filterBranch").value;
  const scoped = branch ? scAllRecords.filter((r) => scRecordToObj(r).branch === branch) : scAllRecords;
  scSetSelectOptions(document.getElementById("filterOfficer"), scDistinctSorted(scoped, "creditOfficer"), (id) => {
    const n = scOfficerLabel(id);
    return n !== id ? `${n} (${id})` : id;
  });
}

function scPopulateProductTypeOptions() {
  scSetSelectOptions(document.getElementById("filterProductType"), scDistinctSorted(scAllRecords, "loanType"));
}

// ---------------------------------------------------------
// Rendering
// ---------------------------------------------------------
// "YYYY-MM" for the current local month, in the same shape scMonthKey()
// produces for a record's spotCheckDate — so the two compare directly.
function scCurrentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function scRenderSummary() {
  document.getElementById("statTotal").textContent = scAllRecords.length;

  // Was comparing new Date(rec.spotCheckDate) directly — but spotCheckDate
  // is stored "dd-mmm-yyyy" (or sometimes a raw Excel serial number),
  // neither of which native Date() parses, so this always silently read
  // as 0. scMonthKey() already does the real parsing (via scStoredToIso)
  // for the month filter dropdown — reuse it here too.
  const currentMonthKey = scCurrentMonthKey();
  const thisMonth = scAllRecords.filter((r) => scMonthKey(scRecordToObj(r)) === currentMonthKey).length;
  document.getElementById("statMonth").textContent = thisMonth;
  const risk = scAllRecords.filter((r) => scIsRisk(scRecordToObj(r))).length;
  document.getElementById("statRisk").textContent = risk;
  // the same counts in the phone status bar
  document.getElementById("scStMonth").textContent = thisMonth.toLocaleString();
  document.getElementById("scStRisk").textContent = risk.toLocaleString();
}

// Highlights the tile matching the current filter, counts active filters
// on the Filters button, and shows Clear only when something is set.
function scSyncFilterUi() {
  const month = document.getElementById("filterMonth").value;
  const active = ["filterMonth", "filterBranch", "filterOfficer", "filterProductType"]
    .filter((id) => document.getElementById(id).value).length;
  const badge = document.getElementById("scFilterBadge");
  badge.textContent = active;
  badge.hidden = !active;
  const colActive = window.SCList ? SCList.active().length : 0;
  const anyFilter = active > 0 || colActive > 0 || scRiskOnly || !!document.getElementById("searchInput").value.trim();
  document.getElementById("btnClearFilter").hidden = !anyFilter;
  scRenderActiveChips();
  const done = document.getElementById("btnScFilterDone");
  if (done) done.textContent = `${scT("spotcheck.showResults").replace("{n}", scCurrentRows.length.toLocaleString())}`;
  document.querySelectorAll("[data-sc-stat]").forEach((tile) => {
    const kind = tile.dataset.scStat;
    tile.classList.toggle("active",
      kind === "risk" ? scRiskOnly :
      kind === "month" ? (!scRiskOnly && month === scCurrentMonthKey() && active === 1) :
      !anyFilter);
  });
}

// Each filter in use as a removable chip under the search box (same as
// Daily Arrears): "សាខា: Svay Rieng ✕" — the label is the filter's
// "… — ទាំងអស់" option text before the dash.
const SC_FILTER_IDS = ["filterMonth", "filterBranch", "filterOfficer", "filterProductType"];
function scRenderActiveChips() {
  const wrap = document.getElementById("scActiveChips");
  const list = document.getElementById("scChipList");
  if (!wrap || !list) return;
  const chips = SC_FILTER_IDS.map((id) => {
    const el = document.getElementById(id);
    if (!el.value) return "";
    const label = (el.options[0]?.textContent || "").split("—")[0].trim();
    const value = el.selectedOptions[0]?.textContent.trim() || el.value;
    return `<button type="button" class="sc-fchip" data-chip="${id}"><span class="sc-fchip-k">${scEscapeHtml(label)}:</span> <b>${scEscapeHtml(value)}</b><span class="sc-fchip-x" aria-hidden="true">✕</span></button>`;
  });
  // Column filters (the table headers' ▾): "Branch: Nhor, Svay Rieng ✕".
  if (window.SCList) SCList.active().forEach((key) => {
    const vals = SCList.values(key).map((v) => v || "—");
    const shown = vals.length > 2 ? `${vals.slice(0, 2).join(", ")} +${vals.length - 2}` : vals.join(", ");
    chips.push(`<button type="button" class="sc-fchip" data-chip="col:${scEscapeHtml(key)}"><span class="sc-fchip-k">${scEscapeHtml(SCList.label(key))}:</span> <b>${scEscapeHtml(shown)}</b><span class="sc-fchip-x" aria-hidden="true">✕</span></button>`);
  });
  if (scRiskOnly) chips.push(`<button type="button" class="sc-fchip sc-fchip-risk" data-chip="risk"><b>${scEscapeHtml(scT("spotcheck.statRiskLabel"))}</b><span class="sc-fchip-x" aria-hidden="true">✕</span></button>`);
  list.innerHTML = chips.join("");
  wrap.hidden = !chips.some(Boolean) && !document.getElementById("searchInput").value.trim();
}

function scSetFilterSheetOpen(open) {
  const sheet = document.getElementById("scFilterPanel");
  const dim = document.getElementById("scFilterDim");
  if (!sheet) return;
  sheet.hidden = !open;
  dim.hidden = !open;
  document.body.classList.toggle("sc-fsheet-open", open);
  document.getElementById("btnScFilterToggle").setAttribute("aria-expanded", String(open));
}

function scClearFilters() {
  document.getElementById("filterMonth").value = "";
  document.getElementById("filterBranch").value = "";
  document.getElementById("filterProductType").value = "";
  scPopulateOfficerOptions(); // branch reset -> officer list reverts to unscoped
  document.getElementById("filterOfficer").value = "";
  scRiskOnly = false;
  if (window.SCList) SCList.clear();
}

// Empty/invalid dates always sort to the end, regardless of direction.
function scCompareDates(aIso, bIso) {
  if (!aIso && !bIso) return 0;
  if (!aIso) return 1;
  if (!bIso) return -1;
  return aIso.localeCompare(bIso);
}

const SC_SORTERS = {
  name_asc: (a, b) => (a.customerName || "").localeCompare(b.customerName || ""),
  name_desc: (a, b) => (b.customerName || "").localeCompare(a.customerName || ""),
  officer_asc: (a, b) => scOfficerLabel(a.creditOfficer).localeCompare(scOfficerLabel(b.creditOfficer)),
  officer_desc: (a, b) => scOfficerLabel(b.creditOfficer).localeCompare(scOfficerLabel(a.creditOfficer)),
  checkdate_desc: (a, b) => scCompareDates(scStoredToIso(b.spotCheckDate), scStoredToIso(a.spotCheckDate)),
  checkdate_asc: (a, b) => scCompareDates(scStoredToIso(a.spotCheckDate), scStoredToIso(b.spotCheckDate)),
  bookdate_desc: (a, b) => scCompareDates(scStoredToIso(b.disbursementDate), scStoredToIso(a.disbursementDate)),
  bookdate_asc: (a, b) => scCompareDates(scStoredToIso(a.disbursementDate), scStoredToIso(b.disbursementDate)),
};

// The list view's columns (owner, 09/12/2026): every header sorts on
// tap (▲ / ▼ / off) and has a filter button (spotcheck-list.js), like
// Daily Arrears. type: text | number | date (stored "dd-Mon-yyyy").
const SC_COLS = [
  // Name first, frozen next to # — like Daily Arrears (09/12/2026).
  // Then what a reviewer reads first: check date, repayment, conclusion;
  // the reference columns follow (owner, 10/12/2026).
  { key: "customerName", label: "spotcheck.colName", type: "text" },
  { key: "spotCheckDate", label: "spotcheck.colCheckDate", type: "date" },
  { key: "repaymentHistory", label: "spotcheck.colRepayment", type: "text" },
  { key: "conclusion", label: "spotcheck.colConclusion", type: "text" },
  { key: "cif", label: "spotcheck.colCif", type: "text" },
  { key: "loanId", label: "spotcheck.colLoanId", type: "text" },
  { key: "creditOfficer", label: "spotcheck.colOfficer", type: "text" },
  { key: "cycle", label: "spotcheck.colCycle", type: "number" },
  // the amounts, with the loan's currency (owner 19/12/2026)
  { key: "loanSize", label: "spotcheck.colLoanSize", type: "amount" },
  { key: "outstanding", label: "spotcheck.colOutstanding", type: "amount" },
  { key: "branch", label: "spotcheck.colBranch", type: "text" },
  { key: "loanType", label: "spotcheck.colLoanType", type: "text" },
  { key: "disbursementDate", label: "spotcheck.colBookDate", type: "date" },
];
const SC_FROZEN_COL = "customerName";
const SC_LONG_COLS = new Set(["loanType", "branch"]);
const scColType = (key) => (SC_COLS.find((c) => c.key === key) || {}).type || "text";
// What a cell shows (the column filter lists and compares these).
function scColText(rec, key) {
  const v = rec[key];
  if (scColType(key) === "date") return v ? scDisplayDate(v) : "";
  if (scColType(key) === "amount") {
    const a = String(v == null ? "" : v).trim();
    if (!a) return "";
    const ccy = String(rec.currency || "").trim();
    const n = Number(a.replace(/,/g, ""));
    // riel has no cents; other currencies keep two decimals
    const num = Number.isFinite(n) && /^KHR$/i.test(ccy) ? Math.round(n).toLocaleString("en-US") : scFormatAmount(a);
    return ccy ? `${num} ${ccy}` : num;
  }
  if (key === "creditOfficer") return scOfficerLabel(v);
  return String(v == null ? "" : v).trim();
}
// A header sort { key, dir: 1 | -1 }: blanks last either way.
function scColSorter({ key, dir }) {
  const type = scColType(key);
  const val = (rec) => {
    if (type === "date") return scStoredToIso(rec[key]) || "";
    if (type === "number" || type === "amount") { const n = parseFloat(String(rec[key] ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : ""; }
    return scColText(rec, key);
  };
  return (a, b) => {
    const x = val(a), y = val(b);
    if (x === "" && y === "") return 0;
    if (x === "") return 1;
    if (y === "") return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c * dir;
  };
}
let scBaseRows = [];        // the rows left by search / sheet filters, before the column filters

function scRenderList() {
  const search = document.getElementById("searchInput").value.trim().toLowerCase();
  const monthFilter = document.getElementById("filterMonth").value;
  const branchFilter = document.getElementById("filterBranch").value;
  const officerFilter = document.getElementById("filterOfficer").value;
  const productFilter = document.getElementById("filterProductType").value;
  const sortBy = document.getElementById("sortSelect").value;

  const filtered = scAllRecords
    .map((r) => scRecordToObj(r))
    .filter((rec) => {
      // CIF, name, LD (Loan ID) or credit officer (audit 09/12/2026).
      const matchesSearch =
        !search ||
        [rec.cif, rec.customerName, rec.loanId, rec.creditOfficer, scOfficerLabel(rec.creditOfficer)].some((v) => String(v || "").toLowerCase().includes(search));
      const matchesMonth = !monthFilter || scMonthKey(rec) === monthFilter;
      const matchesBranch = !branchFilter || rec.branch === branchFilter;
      const matchesOfficer = !officerFilter || rec.creditOfficer === officerFilter;
      const matchesProduct = !productFilter || rec.loanType === productFilter;
      const matchesRisk = !scRiskOnly || scIsRisk(rec);
      return matchesSearch && matchesMonth && matchesBranch && matchesOfficer && matchesProduct && matchesRisk;
    })
    ;
  // The rows before the column filters feed their value lists (cascade).
  scBaseRows = filtered.slice();
  const colFiltered = window.SCList ? filtered.filter((rec) => SCList.match(rec)) : filtered;
  filtered.length = 0;
  filtered.push(...colFiltered);
  const headSort = window.SCList ? SCList.sortState() : null;
  filtered.sort(headSort ? scColSorter(headSort) : (SC_SORTERS[sortBy] || SC_SORTERS.checkdate_desc));

  // Pin the just-saved/updated record to the top of whatever sort/filter
  // is currently applied, so the officer sees their own entry right away.
  if (scLastSavedCif) {
    const pinnedIndex = filtered.findIndex((rec) => rec.cif === scLastSavedCif);
    if (pinnedIndex > 0) {
      const [pinned] = filtered.splice(pinnedIndex, 1);
      filtered.unshift(pinned);
    }
  }

  scCurrentRows = filtered;
  document.getElementById("scResultCount").textContent = scT("spotcheck.resultCount").replace("{n}", filtered.length.toLocaleString());
  // phone status bar: "shown / all" when something filters the list
  document.getElementById("scStCount").textContent = filtered.length < scAllRecords.length
    ? `${filtered.length.toLocaleString()} / ${scAllRecords.length.toLocaleString()}` : filtered.length.toLocaleString();
  scSyncFilterUi();

  const container = document.getElementById("listContainer");
  const emptyState = document.getElementById("emptyState");
  const noResultsState = document.getElementById("noResultsState");

  container.classList.add("sc-list-table");
  container.innerHTML = "";

  if (scAllRecords.length === 0) {
    emptyState.hidden = false;
    noResultsState.hidden = true;
    return;
  }
  emptyState.hidden = true;

  if (filtered.length === 0) {
    noResultsState.hidden = false;
    // Keep the header (its filter buttons) on screen when only the
    // column filters emptied the list, so they can be undone there.
    if (window.SCList && SCList.active().length) { container.appendChild(scBuildTable(filtered)); if (scGrid) scGrid.reset(); }
    if (window.SCList) SCList.afterRender();
    return;
  }
  noResultsState.hidden = true;

  container.appendChild(scBuildTable(filtered));
  if (scGrid) scGrid.reset();
  if (window.SCList) SCList.afterRender();
}

const SC_MENU_SORT_KEYS = { name: "customerName", officer: "creditOfficer", checkdate: "spotCheckDate", bookdate: "disbursementDate" };
function scMenuSortState() {
  const v = (document.getElementById("sortSelect") || {}).value || "checkdate_desc";
  const [k, d] = v.split("_");
  return SC_MENU_SORT_KEYS[k] ? { key: SC_MENU_SORT_KEYS[k], dir: d === "asc" ? 1 : -1 } : null;
}

// Columns the user hid (☰ Columns, owner 10/12/2026). Name is always
// shown. Default: hide the columns that rarely tell checks apart.
const SC_COLS_STORE = "sc_cols_hidden";
const SC_COLS_DEFAULT_HIDDEN = ["branch", "loanType", "disbursementDate"];
function scHiddenCols() {
  try {
    const v = JSON.parse(localStorage.getItem(SC_COLS_STORE));
    if (Array.isArray(v)) return new Set(v);
  } catch (e) { /* default */ }
  return new Set(SC_COLS_DEFAULT_HIDDEN);
}
function scSetHiddenCols(set) {
  try { localStorage.setItem(SC_COLS_STORE, JSON.stringify([...set])); } catch (e) { /* this visit only */ }
  scHiddenColsCache = set;
}
let scHiddenColsCache = null;
function scVisibleCols() {
  const hidden = scHiddenColsCache || (scHiddenColsCache = scHiddenCols());
  return SC_COLS.filter((c) => c.key === SC_FROZEN_COL || !hidden.has(c.key));
}

// The table (owner 12/2026, like Loan Completed): one table kept across
// renders, every row in it (shared/xl-grid.js lays out only the rows near
// the screen: smooth scroll), and it works like Excel on computers — a
// click selects a cell, a double-click / Enter / Open opens the check,
// right-click = Copy, Sort, Hide, Export, Word, Delete. Phones: tap opens,
// hold picks (the bar below) and opens the same menu.
let scTblWrap = null, scTblBody = null, scGrid = null;   // (window.scGrid: spotcheck-list.js)
const scFine = () => !!(window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches);
// Computers: the Edit panel sits on the right above the status bar, like
// Daily Arrears' customer panel, and the table beside it stays usable
// (spotcheck.css, same media query).
const SC_SIDE_MQ = "(hover:hover) and (pointer:fine) and (min-width:1024px)";
const scSidePanel = () => !!(window.matchMedia && matchMedia(SC_SIDE_MQ).matches);
function scFitSidePanel() {
  const st = document.getElementById("scStatus");
  const h = st && st.offsetHeight ? Math.round(window.innerHeight - st.getBoundingClientRect().top) : 0;
  document.documentElement.style.setProperty("--sc-panel-bottom", `${Math.max(0, h)}px`);
}
window.addEventListener("resize", () => { if (!document.getElementById("formOverlay")?.hidden) scFitSidePanel(); });
function scGridCols() { return scVisibleCols(); }   // the columns between No and Actions
function scGridPicked() {
  const sel = window.SCList && SCList.selected();
  if (!sel || !sel.length) return null;
  const on = new Set(sel.map((r) => r.cif));
  const out = [];
  scCurrentRows.forEach((r, i) => { if (on.has(r.cif)) out.push(i); });
  return out;
}
// Phones (owner, 12/2026): a tap on a row opens a bottom sheet with every
// field of the check (no sideways scrolling), with Edit and Word below.
function scCloseDetail() {
  document.getElementById("scDetailDim")?.remove();
  document.getElementById("scDetailSheet")?.remove();
  document.body.classList.remove("sc-fsheet-open");
  document.removeEventListener("keydown", scDetailKey);
}
function scDetailKey(e) { if (e.key === "Escape") scCloseDetail(); }
function scOpenDetail(rec) {
  scCloseDetail();
  const esc = scEscapeHtml;
  const dim = document.createElement("div");
  dim.className = "sc-fsheet-dim"; dim.id = "scDetailDim";
  const sh = document.createElement("div");
  sh.className = "sc-fsheet sc-dsheet"; sh.id = "scDetailSheet";
  sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true"); sh.setAttribute("aria-labelledby", "scDetailTitle");
  const rowsHtml = SC_COLS.filter((c) => c.key !== SC_FROZEN_COL).map((c) => {
    const v = scColText(rec, c.key);
    return `<div class="sc-drow"><span class="sc-dk">${esc(scT(c.label))}</span><span class="sc-dv${v ? "" : " is-empty"}">${esc(v || "–")}</span></div>`;
  }).join("");
  sh.innerHTML = `<div class="sc-fsheet-grab" aria-hidden="true"></div>
    <div class="sc-fsheet-head"><span id="scDetailTitle">${esc(rec.customerName || rec.cif || "")}</span>
      <button type="button" class="sc-dclose" aria-label="${esc(scT("spotcheck.detail.close"))}">✕</button></div>
    <div class="sc-fsheet-body sc-dbody">${rowsHtml}</div>
    <div class="sc-fsheet-foot sc-dfoot">
      <button type="button" class="sc-dbtn sc-dword"><span>${esc(scT("spotcheck.grid.word1"))}</span></button>
      <button type="button" class="sc-fsheet-apply sc-dedit">${esc(scT("spotcheck.detail.edit"))}</button>
    </div>`;
  document.body.append(dim, sh);
  document.body.classList.add("sc-fsheet-open");
  dim.addEventListener("click", scCloseDetail);
  sh.querySelector(".sc-dclose").addEventListener("click", scCloseDetail);
  sh.querySelector(".sc-dedit").addEventListener("click", () => { scCloseDetail(); scOpenForm(rec); });
  sh.querySelector(".sc-dword").addEventListener("click", (e) => scExportForm(rec, e.currentTarget));
  document.addEventListener("keydown", scDetailKey);
  sh.querySelector(".sc-dedit").focus({ preventScroll: true });
}
function scEnsureTable() {
  if (scTblWrap) return scTblWrap;
  const wrap = document.createElement("div");
  wrap.className = "sc-table-wrap";
  wrap.id = "scTableWrap";
  wrap.innerHTML = '<table class="sc-table" id="scTable"><thead></thead><tbody></tbody></table>';
  scTblWrap = wrap;
  scTblBody = wrap.querySelector("tbody");   // (xl-grid.js adds spacer <tbody>s around it)
  // One listener for the whole table: a tap on a row opens the form (a
  // mouse click selects: xl-grid.js); the row's button downloads its
  // form. spotcheck-list.js handles header taps (sort / filter) and the
  // long-press multi-select before this.
  wrap.addEventListener("click", (e) => {
    const tr = e.target.closest("tbody tr[data-index]");
    if (!tr) return;
    const rec = scCurrentRows[Number(tr.dataset.index)];
    if (!rec) return;
    const exp = e.target.closest(".sc-export-btn");
    if (exp) { e.stopPropagation(); scExportForm(rec, exp); return; }
    if (e.target.closest("[data-stop]")) return;
    // Edit panel open beside the table: a click on another row opens that
    // customer in it (unsaved changes asked first).
    if (scSidePanel() && !document.getElementById("formOverlay").hidden) {
      if (rec.cif === scEditingCIF) return;
      if (window.SCList && SCList.isDirty() && !window.confirm(scT("spotcheck.sel.unsaved"))) return;
      scOpenForm(rec);
      return;
    }
    if (scGrid && (e.pointerType === "mouse" || (!e.pointerType && scFine()))) return;
    scOpenDetail(rec);   // phones: a sheet with every field first (owner, 12/2026)
  });
  if (window.XLGrid) {
    const table = wrap.querySelector("table");
    const last = () => scGridCols().length + 1;   // Actions
    const keyOf = (c) => (c > 0 && c < last() ? scGridCols()[c - 1].key : "");
    const recs = (idx) => idx.map((i) => scCurrentRows[i]).filter(Boolean);
    const t = scT;
    scGrid = XLGrid.create({
      statusEl: document.getElementById("scStatus"),   // the status bar (computers)
      table, body: scTblBody, head: table.tHead,
      get colCount() { return last() + 1; },
      colLabel: (c) => (c === 0 ? "No" : c < last() ? scT(scGridCols()[c - 1].label) : ""),
      colKey: keyOf,
      colHidden: (c) => c === last(),
      canHide: (c) => !!keyOf(c) && keyOf(c) !== SC_FROZEN_COL,
      text: (i, c) => (c === 0 ? i + 1 : scCurrentRows[i] ? scColText(scCurrentRows[i], keyOf(c)) : ""),
      sort: (key, dir) => { if (window.SCList) SCList.sortBy(key, dir); },
      hide: (cols) => { const h = scHiddenCols(); cols.forEach((c) => { if (keyOf(c)) h.add(keyOf(c)); }); scSetHiddenCols(h); scRenderList(); },
      hiddenCount: () => scHiddenCols().size,
      showAll: () => { scSetHiddenCols(new Set()); scRenderList(); },
      exportRows: (idx) => scExportExcel(recs(idx)),
      canDelete: true,
      deleteRows: (idx) => {
        const cifs = recs(idx).map((r) => r.cif).filter(Boolean);
        if (cifs.length) scOpenDeleteMany(cifs, () => { if (window.SCList) SCList.endSelect(); });
      },
      open: (i) => { const rec = scCurrentRows[i]; if (rec) scOpenForm(rec); },
      items: (n) => [
        { id: "edit", label: t("spotcheck.grid.edit", { n: n.toLocaleString() }), ico: "✎", off: !n },
        { id: "word", label: t(n === 1 ? "spotcheck.grid.word1" : "spotcheck.grid.word", { n: n.toLocaleString() }), ico: "W", off: !n },
      ],
      rowKey: (i) => (scCurrentRows[i] ? scCurrentRows[i].cif : i),
      onItem: (id, idx) => {
        if (id === "edit") { if (window.SCList && SCList.editQueue) SCList.editQueue(recs(idx).map((r) => r.cif)); return; }
        if (id !== "word") return;
        const r = recs(idx);
        if (r.length === 1) scExportForm(r[0], document.createElement("button"));
        else if (r.length) scExportWordBatch(r);
      },
      touch: false,
      picked: scGridPicked,
      unpick: () => { if (window.SCList) SCList.endSelect(); },
      msgs: { delete: "spotcheck.grid.delete" },
      store: { headings: "sc_grid_headings", widths: "sc_col_widths", freeze: "sc_grid_freeze" },
      freeze0: { cols: 2, rows: 0 },
      ownFreeze: true,
      headingsDefault: false,
      onLayout: scPaintViewBtns,
      // white in the light themes, Daily Arrears' dark cells in the dark ones
      // (spotcheck.css: --sc-row follows the zebra rows)
      bg: "var(--sc-row, var(--sc-cell, #fff))",
      line: "var(--sc-cell-line, #c9cfda)",
      wrap,
      t, toast: (msg, type) => scNotify(msg, type),
    });
    window.scGrid = scGrid;
    scPaintViewBtns();
  }
  return wrap;
}

// View tab (computers, owner 12/2026, like Loan Completed): Headings,
// Reset widths, Freeze / Unfreeze Panes (the grid, kept per device) and
// Saved views (shared/xl-views.js: columns, sort, the grid's layout;
// also in the ⋮ menu on phones).
function scPaintViewBtns(st) {
  const h = document.getElementById("scRbHeadings"), u = document.getElementById("scRbUnfreeze");
  if (h) h.setAttribute("aria-pressed", String(!!(st ? st.headings : scGrid && scGrid.headings)));
  if (u) u.hidden = !(st ? st.frozen : scGrid && scGrid.frozen);
}
function scBindViewTools() {
  const $ = (id) => document.getElementById(id);
  // the grid lives in the table view: switch to it first
  const withGrid = (fn) => () => {
    if (scGrid) fn(scGrid);
  };
  $("scRbHeadings")?.addEventListener("click", withGrid((g) => g.setHeadings(!g.headings)));
  $("scRbResetWidths")?.addEventListener("click", withGrid((g) => g.resetWidths()));
  $("scRbFreeze")?.addEventListener("click", withGrid((g) => g.freezeHere()));
  $("scRbUnfreeze")?.addEventListener("click", withGrid((g) => g.unfreeze()));
  if (!window.XLViews) return;
  const colOk = (k) => SC_COLS.some((c) => c.key === k && c.key !== SC_FROZEN_COL);
  const views = XLViews.create({
    prefix: "sc", key: "sc_views",
    current: () => ({
      hidden: [...scHiddenCols()],
      sort: (window.SCList && SCList.sortState()) || null,
      menuSort: (document.getElementById("sortSelect") || {}).value || "checkdate_desc",
      grid: scGrid ? scGrid.snapshot() : null,
    }),
    apply: (v) => {
      v = v || { hidden: SC_COLS_DEFAULT_HIDDEN, sort: null, menuSort: "checkdate_desc", grid: { headings: false, widths: {}, freeze: null } };
      scSetHiddenCols(new Set((v.hidden || []).filter(colOk)));
      const sel = document.getElementById("sortSelect");
      if (sel && v.menuSort && [...sel.options].some((o) => o.value === v.menuSort)) sel.value = v.menuSort;
      if (scGrid) scGrid.restore(v.grid || { headings: false, widths: {}, freeze: null });
      const s = v.sort && SC_COLS.some((c) => c.key === v.sort.key) ? v.sort : null;
      if (window.SCList) SCList.sortBy(s ? s.key : null, s ? s.dir : 1); else scRenderList();
    },
    summary: (v) => {
      const bits = [];
      if (v.hidden && v.hidden.length) bits.push(scT("grid.views.hiddenN", { n: v.hidden.length }));
      const c = v.sort && SC_COLS.find((x) => x.key === v.sort.key);
      if (c) bits.push(`${scT(c.label)} ${v.sort.dir === 1 ? "▲" : "▼"}`);
      const f = v.grid && v.grid.freeze;
      if (f && (f.cols !== 2 || f.rows)) bits.push("❄");
      return bits;
    },
    t: scT, toast: (msg, type) => scNotify(msg, type),
  });
  $("scRbViews")?.addEventListener("click", views.open);
  $("scMenuViews")?.addEventListener("click", views.open);
}

// ---------------------------------------------------------
// Phones (owner, 12/2026): ⋮ also holds Columns, Clear sort and Full
// screen (only the table: no top bar / bottom nav, like Daily Arrear).
// ---------------------------------------------------------
function scSetFull(on) {
  if (document.body.classList.contains("sc-full") === on) return;
  document.body.classList.toggle("sc-full", on);
  document.getElementById("scFsExit").hidden = !on;
  const d = document.documentElement;
  try {
    if (on && d.requestFullscreen && !document.fullscreenElement) d.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  } catch (e) { /* not allowed: the page still hides its bars */ }
  window.dispatchEvent(new Event("resize"));
}

function scBindPhoneMenu() {
  const $ = (id) => document.getElementById(id);
  // after the menu's own click closes it (and the Columns popup's
  // outside-click check has run)
  $("scMenuCols")?.addEventListener("click", () => setTimeout(() => window.SCList && SCList.openCols && SCList.openCols($("btnScMenu"))));
  $("scMenuClearSort")?.addEventListener("click", () => $("scRbClearSort")?.click());
  $("scMenuFs")?.addEventListener("click", () => scSetFull(true));
  $("scFsExit")?.addEventListener("click", () => scSetFull(false));
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) scSetFull(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("sc-full") && !document.querySelector(".sc-cols-pop:not([hidden])")) scSetFull(false);
  });
}

function scBuildTable(rows) {
  const wrap = scEnsureTable();
  const table = wrap.querySelector("table");
  const cols = scVisibleCols();
  // No header sort → show the arrow of the sort the list uses (the sort
  // menu, newest check first by default) so the order is never a guess.
  const sort = (window.SCList && SCList.sortState()) || scMenuSortState();
  const head = cols.map((c) => {
    const cls = sort && sort.key === c.key ? (sort.dir === 1 ? " sc-sort-asc" : " sc-sort-desc") : "";
    return `<th class="sc-th${c.key === SC_FROZEN_COL ? " sc-col-key" : ""}${cls}" data-sort-key="${c.key}" data-sort-type="${c.type}"><span class="sc-th-label">${scEscapeHtml(scT(c.label))}</span></th>`;
  }).join("");
  const cell = (rec, c) => {
    const text = scColText(rec, c.key) || "—";
    if (c.key === "repaymentHistory" && rec.repaymentHistory) return `<td><span class="sc-chip sc-chip-${scRepaymentTone(rec.repaymentHistory)}">${scEscapeHtml(text)}</span></td>`;
    // Long text stays on one line (cut with …, full text on hover / in
    // the form) so every row is the same height — like Daily Arrears.
    if (c.key === "conclusion" && rec.conclusion) return `<td class="sc-td-long${scIsRisk(rec) ? " sc-td-risk" : ""}" title="${scEscapeHtml(text)}">${scEscapeHtml(text)}</td>`;
    if (c.key === SC_FROZEN_COL) return `<td class="sc-col-key" title="${scEscapeHtml(text)}">${scEscapeHtml(text)}</td>`;
    if (c.key === "creditOfficer" && text !== rec.creditOfficer) return `<td class="sc-td-long" title="${scEscapeHtml(rec.creditOfficer)}">${scEscapeHtml(text)}</td>`;
    if (c.type === "amount") return `<td class="sc-td-num">${scEscapeHtml(text)}</td>`;
    if (SC_LONG_COLS.has(c.key)) return `<td class="sc-td-long" title="${scEscapeHtml(text)}">${scEscapeHtml(text)}</td>`;
    return `<td>${scEscapeHtml(text)}</td>`;
  };
  const dl = scEscapeHtml(scT("spotcheck.downloadBtn"));
  const rowHtml = (rec, i) => `<tr data-i="${i}" data-index="${i}" data-cif="${scEscapeHtml(rec.cif)}"${scIsRisk(rec) ? ' class="sc-row-risk"' : ""}><td class="sc-col-no lg-rh">${i + 1}</td>${cols.map((c) => cell(rec, c)).join("")}<td class="sc-col-act" data-stop><div class="sc-table-actions"><button type="button" class="sc-row-dl sc-export-btn" aria-label="${dl}" title="${dl}"><span class="ui-ico ui-ico-install" aria-hidden="true"></span></button></div></td></tr>`;

  table.tHead.innerHTML = `<tr><th class="sc-col-no">${scEscapeHtml(scT("arrears.colNo"))}</th>${head}<th class="sc-col-act">${scEscapeHtml(scT("spotcheck.colActions"))}</th></tr>`;
  scTblBody.innerHTML = rows.map(rowHtml).join("");
  if (window.SCList && SCList.refresh) SCList.refresh();
  return wrap;
}

// ---------------------------------------------------------
// Export Excel (⋮ menu) — the monthly Spot Check report, laid out like
// the bank's paper report: the ACLEDA logo top right, "Facilities Spot
// Check" and its period, a three-level header (I. Credit Information /
// II. Physical Inspection, their sections, then each column), one row per
// check (columns A–AF: No + Branch … សន្និដ្ឋាន, in the stored order),
// and the prepared / certified / approved signature block at the bottom.
// A second sheet counts the checks by branch. Exports scCurrentRows —
// whatever is visible after search / filter / sort. Built with ExcelJS
// (arrears-export.js loads it); free text goes in as text, never a formula.
// ---------------------------------------------------------

const SC_LOGO_URL = "/CM_Pro/assets/images/acleda-logo-whiteBG.png";
const SC_XL_FONT = "Krasar";
const SC_KH_DIGITS = "០១២៣៤៥៦៧៨៩";
const SC_KH_MONTHS = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];

// [field, column label, width, kind]; kind: date | money | center | bold | wrap
const SC_XL_COLUMNS = [
  ["no", "No", 5, "center"],
  ["branch", "Branch", 11],
  ["cif", "CIF", 10, "center"],
  ["loanId", "Contract LD", 17],
  ["customerName", "Name", 18, "wrap"],
  ["disbursementDate", "Disburse", 12, "date"],
  ["maturityDate", "Maturity", 12, "date"],
  ["loanSize", "Loan Size", 13, "money"],
  ["currency", "CCY", 7, "center"],
  ["outstanding", "O.S", 11, "money"],
  ["creditOfficer", "CO", 8, "bold"],
  ["interestRate", "អត្រាការប្រាក់", 15, "wrap"],
  ["loanType", "ប្រភេទឥណទាន", 15, "wrap"],
  ["term", "រយៈពេល", 8, "center"],
  ["cycle", "វដ្តត្រួតពិនិត្យ", 9, "center"],
  ["repaymentHistory", "ស្ថានភាព", 12, "wrap"],
  ["lateDays", "មូលហេតុ", 7, "wrap"],
  ["loanCompletion", "ស្ថានភាព", 12, "wrap"],
  ["loanCompletionNote", "មូលហេតុ", 11, "wrap"],
  ["occupationInFile", "មុខរបរពេលខ្ចី", 18, "wrap"],
  ["currentOccupation", "មុខរបរបច្ចុប្បន្ន", 18, "wrap"],
  ["businessSituation", "ស្ថានភាពជំនួញ", 10, "wrap"],
  ["occupationDifferenceNote", "បញ្ជាក់បន្ថែម", 16, "wrap"],
  ["collateralType", "ប្រភេទទ្រព្យ", 15, "wrap"],
  ["collateralChange", "ស្ថានភាពទ្រព្យ", 12, "wrap"],
  ["collateralPrice", "តម្លៃ", 13, "wrap"],
  ["collateralNote", "បញ្ជាក់បន្ថែម", 16, "wrap"],
  ["purpose", "គោលបំណងប្រើប្រាស់", 18, "wrap"],
  ["purposeNote", "បញ្ជាក់បន្ថែម", 16, "wrap"],
  ["repaymentSource", "ប្រភពប្រាក់សម្រាប់សង", 13, "wrap"],
  ["repaymentSourceNote", "បញ្ជាក់បន្ថែម", 16, "wrap"],
  ["conclusion", "សន្និដ្ឋាន", 56, "wrap"],
];

// Header levels 1 and 2, by column (1-based, inclusive), as on the paper report.
const SC_XL_PARTS = [
  [1, 19, "I. ព័ត៌មានឥណទាន (Credit Information)"],
  [20, 32, "II. ព័ត៌មានចុះត្រួតពិនិត្យជាក់ស្តែង (Physical Inspection on site visit)"],
];
const SC_XL_SECTIONS = [
  [1, 15, "ក. ព័ត៌មានអតិថិជន"],
  [16, 17, "ខ. ប្រវត្តិសង"],
  [18, 19, "គ. ស្ថានភាព"],
  [20, 23, "ក. ព័ត៌មានមុខរបរ"],
  [24, 27, "ខ. ព័ត៌មានទ្រព្យដាក់ធានាឥណទាន"],
  [28, 31, "គ. សញ្ញាណហានិភ័យ"],
  // សន្និដ្ឋាន (32) runs down through levels 2 and 3.
];

const scKhDigits = (s) => String(s).replace(/\d/g, (d) => SC_KH_DIGITS[d]);

function scExcelDate(stored) {
  const iso = scStoredToIso(stored || "");
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function scExcelNumber(value) {
  const s = String(value ?? "").replace(/[,\s]/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

// The report period: the Check Month filter's month, else the first and
// last spot-check date of the exported rows.
function scExportPeriod(rows) {
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (y, m, d) => `${pad(d)}-${pad(m)}-${String(y).slice(-2)}`;
  const month = document.getElementById("filterMonth")?.value;
  if (/^\d{4}-\d{2}$/.test(month || "")) {
    const [y, m] = month.split("-").map(Number);
    return `${fmt(y, m, 1)} To ${fmt(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  }
  const isos = rows.map((r) => scStoredToIso(r.spotCheckDate || "")).filter(Boolean).sort();
  if (!isos.length) return "";
  const f = (iso) => { const [y, m, d] = iso.split("-").map(Number); return fmt(y, m, d); };
  return `${f(isos[0])} To ${f(isos[isos.length - 1])}`;
}

function scXlCellValue(rec, key, i) {
  if (key === "no") return i + 1;
  const raw = rec[key];
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  if (key === "disbursementDate" || key === "maturityDate") return scExcelDate(raw) || String(raw);
  if (key === "loanSize" || key === "outstanding") { const n = scExcelNumber(raw); return n === null ? String(raw) : n; }
  if (key === "cycle") { const n = scExcelNumber(raw); return n === null ? String(raw) : n; }
  if (key === "interestRate") return scFormatRate(String(raw));
  if (key === "term") return scFormatTerm(String(raw));
  return String(raw);
}

// ---------------------------------------------------------
// Signatures — asked each time Excel / PDF is exported: the prepared
// date, and who prepares, certifies and approves, picked from List
// Officer by position. Who signs depends on the branch's class (its
// Branch Manager's "A" / "B" / "C"):
//   A  prepared: Assistant Branch Credit Manager "A"
//      certified: Branch Credit Manager "A"
//      approved: Branch Manager "A"
//   B  prepared: Branch Credit Manager "B" or Financial Service Relation Manager "B"
//      certified: — (left blank)
//      approved: Branch Manager "B"
//   C  prepared: Financial Service Relation Manager "C"
//      certified: — (left blank)
//      approved: Branch Manager "C"
// The title under each role is filled in from the position and can be
// edited; the last picks per branch and edited titles are remembered on
// this device.
// ---------------------------------------------------------
const SC_SIGN_RULES = {
  A: {
    prepared: ['Assistant Branch Credit Manager "A"'],
    certified: ['Branch Credit Manager "A"'],
    approved: ['Branch Manager "A"'],
  },
  B: {
    prepared: ['Branch Credit Manager "B"', 'Financial Service Relation Manager "B"'],
    certified: null,
    approved: ['Branch Manager "B"'],
  },
  C: {
    prepared: ['Financial Service Relation Manager "C"'],
    certified: null,
    approved: ['Branch Manager "C"'],
  },
};
const SC_SIGN_ROLES = [
  ["prepared", "រៀបចំដោយ"],
  ["certified", "បញ្ជាក់ដោយ"],
  ["approved", "អនុម័តដោយ"],
];
// Khmer titles under each role; class A's are the paper report's own,
// the others are a starting point the user can correct (kept per device).
const SC_POSITION_TITLES = {
  'Assistant Branch Credit Manager "A"': "អនុប្រធានឥណទាន",
  'Branch Credit Manager "A"': "ប្រធានឥណទានជាន់ខ្ពស់",
  'Branch Manager "A"': "នាយកជាន់ខ្ពស់",
  'Branch Credit Manager "B"': "ប្រធានឥណទាន",
  'Financial Service Relation Manager "B"': "ប្រធានផ្នែកទំនាក់ទំនងសេវាហិរញ្ញវត្ថុ",
  'Branch Manager "B"': "នាយកសាខា",
  'Financial Service Relation Manager "C"': "ប្រធានផ្នែកទំនាក់ទំនងសេវាហិរញ្ញវត្ថុ",
  'Branch Manager "C"': "នាយកសាខា",
};
const SC_SIGN_STORE = "sc_sign_memory";
const SC_SIGN_PLACE = "ស្វាយរៀង";
const scNormBranch = (b) => String(b || "").trim().toLowerCase();
const scClassOf = (position) => (/"([ABC])"/.exec(position || "") || [])[1] || "";

let scOfficerList = null;
// Officer ID → name from List Officer, so the list shows who, not a
// number (owner, 10/12/2026). Unknown IDs stay as they are. Exports
// keep the stored ID.
let scOfficerById = new Map();
function scBuildOfficerMap(list) {
  scOfficerById = new Map((list || []).filter((o) => o.officerId).map((o) => [String(o.officerId).trim(), scOfficerName(o)]).filter(([, n]) => n));
}
function scOfficerLabel(id) {
  const v = String(id == null ? "" : id).trim();
  return (v && scOfficerById.get(v)) || v;
}

async function scLoadOfficerList() {
  if (scOfficerList) return scOfficerList;
  try {
    const data = await API.get("/api/creditofficer/list");
    scOfficerList = data && data.ok ? (data.items || []) : [];
  } catch (e) {
    scOfficerList = [];
  }
  return scOfficerList;
}

function scSignMemory() {
  try { return JSON.parse(localStorage.getItem(SC_SIGN_STORE) || "{}"); } catch (e) { return {}; }
}
function scSaveSignMemory(mem) {
  try { localStorage.setItem(SC_SIGN_STORE, JSON.stringify(mem)); } catch (e) {}
}

// A branch's class from its Branch Manager's position (else any
// lettered position there); "A" when List Officer has nothing for it.
function scBranchClass(officers, branch) {
  const here = officers.filter((o) => scNormBranch(o.branch) === scNormBranch(branch));
  const bm = here.find((o) => /^Branch Manager "[ABC]"$/.test(o.position || ""));
  return scClassOf(bm?.position) || scClassOf(here.find((o) => scClassOf(o.position))?.position) || "A";
}

const scOfficerName = (o) => (o ? (o.nameKh || o.name || "").trim() : "");

// Resolves to { date, dateLine, roles: { prepared|certified|approved: { title, name } | null } },
// or null when cancelled.
async function scAskSignatures(rows) {
  const officers = await scLoadOfficerList();
  const mem = scSignMemory();
  const rowBranches = [...new Set(rows.map((r) => r.branch).filter(Boolean))];
  const branches = [...new Set([...rowBranches, ...officers.map((o) => o.branch).filter((b) => b && scNormBranch(b) !== "stop disburse")])]
    .sort((a, b) => a.localeCompare(b));
  const esc = scEscapeHtml;

  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "sc-overlay sc-overlay-center";
    overlay.innerHTML = `
      <div class="sc-confirm sc-sign" role="dialog" aria-modal="true" aria-labelledby="scSignTitle">
        <h3 id="scSignTitle">ហត្ថលេខាលើរបាយការណ៍</h3>
        <div class="sc-sign-role sc-sign-setup">
        <b>ការរៀបចំ</b>
        <div class="sc-sign-grid">
          <label>ថ្ងៃរៀបចំ<input type="date" id="scSignDate" required></label>
          <label>សាខា<select id="scSignBranch">${branches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("")}</select></label>
          <label>ប្រភេទសាខា<select id="scSignClass"><option value="A">A</option><option value="B">B</option><option value="C">C</option></select></label>
          <label class="sc-sign-wide">ធ្វើនៅ<input type="text" id="scSignPlace" placeholder="ឧ. ស្វាយរៀង"></label>
        </div>
        </div>
        <div id="scSignRoles"></div>
        <p class="sc-confirm-warn" id="scSignError" hidden></p>
        <div class="sc-confirm-actions">
          <button type="button" class="sc-btn sc-btn-outline" data-sign="cancel">បោះបង់</button>
          <button type="button" class="sc-btn sc-btn-navy" data-sign="ok">នាំចេញ</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const $ = (sel) => overlay.querySelector(sel);
    const branchSel = $("#scSignBranch");
    const classSel = $("#scSignClass");
    branchSel.value = rowBranches.length === 1 ? rowBranches[0] : (mem.lastBranch && branches.includes(mem.lastBranch) ? mem.lastBranch : branches[0] || "");

    // One row per role: officer (eligible positions in this branch first,
    // then the same positions elsewhere) and the title.
    function renderRoles() {
      const cls = classSel.value;
      const rule = SC_SIGN_RULES[cls];
      const branch = branchSel.value;
      const picks = (mem.branches || {})[scNormBranch(branch)] || {};
      $("#scSignRoles").innerHTML = SC_SIGN_ROLES.map(([role, label]) => {
        const positions = rule[role];
        if (!positions) {
          return `<div class="sc-sign-role sc-sign-off"><b>${label}</b><span>— មិនមាន (ទុកទទេ) —</span></div>`;
        }
        const pool = officers.filter((o) => positions.includes(o.position));
        const here = pool.filter((o) => scNormBranch(o.branch) === scNormBranch(branch));
        const others = pool.filter((o) => scNormBranch(o.branch) !== scNormBranch(branch));
        const opt = (o) => `<option value="${esc(o.officerId)}" data-position="${esc(o.position)}">${esc(scOfficerName(o))} · ${esc(o.position)}${o.branch ? ` · ${esc(o.branch)}` : ""}</option>`;
        const chosen = picks[role] && pool.some((o) => o.officerId === picks[role]) ? picks[role] : (here[0]?.officerId || "");
        return `<div class="sc-sign-role" data-role="${role}">
          <b>${label}</b>
          <select data-officer>
            <option value="">— ទុកឈ្មោះទទេ —</option>
            ${here.length ? `<optgroup label="${esc(branch)}">${here.map(opt).join("")}</optgroup>` : ""}
            ${others.length ? `<optgroup label="សាខាផ្សេង">${others.map(opt).join("")}</optgroup>` : ""}
          </select>
          <input type="text" data-title placeholder="តួនាទី">
          ${pool.length ? "" : `<small>មិនទាន់មាន ${esc(positions.join(" / "))} ក្នុង List Staff</small>`}
        </div>`;
      }).join("");
      overlay.querySelectorAll(".sc-sign-role[data-role]").forEach((row) => {
        const sel = row.querySelector("[data-officer]");
        const title = row.querySelector("[data-title]");
        const role = row.dataset.role;
        sel.value = picks[role] && [...sel.options].some((o) => o.value === picks[role]) ? picks[role] : (sel.options[1]?.value || "");
        const fillTitle = () => {
          const position = sel.selectedOptions[0]?.dataset.position || rule[role][0];
          title.value = (mem.titles || {})[position] || SC_POSITION_TITLES[position] || position;
          title.dataset.position = position;
        };
        fillTitle();
        sel.addEventListener("change", fillTitle);
      });
    }

    // "ធ្វើនៅ" — the place written before the date ("ស្វាយរៀង, ថ្ងៃទី…");
    // always starts as ស្វាយរៀង (editable for this export).
    const placeInput = $("#scSignPlace");
    const fillPlace = () => { placeInput.value = SC_SIGN_PLACE; };
    const syncClass = () => { classSel.value = scBranchClass(officers, branchSel.value); fillPlace(); renderRoles(); };
    branchSel.addEventListener("change", syncClass);
    classSel.addEventListener("change", renderRoles);
    syncClass();
    setTimeout(() => $("#scSignDate").focus(), 50);

    const close = (result) => { overlay.remove(); resolve(result); };
    overlay.addEventListener("click", (e) => {
      const act = e.target.closest("[data-sign]")?.dataset.sign;
      if (e.target === overlay || act === "cancel") return close(null);
      if (act !== "ok") return;
      const date = $("#scSignDate").value;
      if (!date) {
        const err = $("#scSignError");
        err.textContent = "សូមបញ្ចូលថ្ងៃរៀបចំ";
        err.hidden = false;
        $("#scSignDate").focus();
        return;
      }
      const roles = {};
      const branchKey = scNormBranch(branchSel.value);
      mem.branches = mem.branches || {};
      mem.titles = mem.titles || {};
      mem.branches[branchKey] = mem.branches[branchKey] || {};
      SC_SIGN_ROLES.forEach(([role]) => { roles[role] = null; });
      overlay.querySelectorAll(".sc-sign-role[data-role]").forEach((row) => {
        const role = row.dataset.role;
        const id = row.querySelector("[data-officer]").value;
        const titleEl = row.querySelector("[data-title]");
        const officer = officers.find((o) => o.officerId === id);
        roles[role] = { title: titleEl.value.trim(), name: scOfficerName(officer) };
        mem.branches[branchKey][role] = id;
        const position = titleEl.dataset.position;
        if (position && titleEl.value.trim() && titleEl.value.trim() !== SC_POSITION_TITLES[position]) mem.titles[position] = titleEl.value.trim();
      });
      mem.lastBranch = branchSel.value;
      scSaveSignMemory(mem);
      const [y, m, d] = date.split("-").map(Number);
      const place = placeInput.value.trim() || "..................";
      close({
        date,
        dateLine: `${place}, ថ្ងៃទី${scKhDigits(d)} ខែ${SC_KH_MONTHS[m - 1]} ឆ្នាំ${scKhDigits(y)}`,
        roles,
      });
    });
  });
}

async function scLogoBase64() {
  try {
    const blob = await (await fetch(SC_LOGO_URL)).blob();
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  } catch (e) {
    return null;   // the report still exports, without the logo
  }
}

// Checks per branch: total, each repayment history, and follow-ups.
function scExportSummary(rows) {
  const hist = SC_OPTION_LISTS.cboRepaymentHistory;
  const by = new Map();
  rows.forEach((rec) => {
    const k = rec.branch || "—";
    if (!by.has(k)) by.set(k, { branch: k, total: 0, risk: 0, h: hist.map(() => 0) });
    const g = by.get(k);
    g.total++;
    if (scIsRisk(rec)) g.risk++;
    const i = hist.indexOf(rec.repaymentHistory);
    if (i >= 0) g.h[i]++;
  });
  const list = [...by.values()].sort((a, b) => a.branch.localeCompare(b.branch));
  const total = { branch: "សរុប", total: 0, risk: 0, h: hist.map(() => 0), isTotal: true };
  list.forEach((g) => { total.total += g.total; total.risk += g.risk; g.h.forEach((n, i) => { total.h[i] += n; }); });
  return { head: ["Branch", "ចំនួនត្រួតពិនិត្យ", ...hist, "ត្រូវតាមដាន"], rows: [...list, total].map((g) => [g.branch, g.total, ...g.h, g.risk, !!g.isTotal]) };
}

// rowsArg: the multi-selected checks (spotcheck-list.js); a click event
// or nothing = the list on screen.
async function scExportExcel(rowsArg) {
  const rows = (Array.isArray(rowsArg) ? rowsArg : scCurrentRows).slice();
  if (!rows.length) {
    scNotify(scT("spotcheck.exportNothing"), "warning");
    return;
  }
  if (!window.ArrExport?.workbook) {
    scNotify(scT("spotcheck.msg.buildFailed"), "error");
    return;
  }
  const sign = await scAskSignatures(rows);
  if (!sign) return;
  if (typeof showAppLoading === "function") showAppLoading(scT("spotcheck.msg.buildingExcel"));
  try {
    const wb = await ArrExport.workbook();
    const logo = await scLogoBase64();
    const logoId = logo ? wb.addImage({ base64: logo, extension: "png" }) : null;
    const title = "Facilities Spot Check";
    const period = scExportPeriod(rows);
    const n = SC_XL_COLUMNS.length;
    const HEAD = 4;                 // header rows 4–6, data from row 7
    const thin = { style: "thin", color: { argb: "FF000000" } };
    const box = { top: thin, left: thin, bottom: thin, right: thin };
    const font = (extra) => ({ name: SC_XL_FONT, size: 10, ...extra });
    const headStyle = (c) => {
      c.font = font({ bold: true });
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      c.border = box;
    };

    // ---------- sheet 1: the report ----------
    const ws = wb.addWorksheet("SpotCheck", {
      views: [{ state: "frozen", xSplit: 5, ySplit: HEAD + 2 }],
      pageSetup: {
        paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
        margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
        printTitlesRow: `${HEAD}:${HEAD + 2}`,
      },
      headerFooter: { oddFooter: `&R&"${SC_XL_FONT}"&8&P / &N` },
    });
    SC_XL_COLUMNS.forEach(([, , width], j) => { ws.getColumn(j + 1).width = width; });

    ws.mergeCells(1, 1, 1, 12);
    Object.assign(ws.getCell(1, 1), { value: title });
    ws.getCell(1, 1).font = font({ size: 16, bold: true });
    ws.mergeCells(2, 1, 2, 12);
    ws.getCell(2, 1).value = period ? `Period: ${period}` : "";
    ws.getCell(2, 1).font = font({ size: 11, bold: true });
    ws.getRow(1).height = 26;
    ws.getRow(2).height = 20;
    ws.getRow(3).height = 14;
    if (logoId !== null) {
      // Top right, over the last columns (about 2.9 : 1, as the logo file).
      ws.addImage(logoId, { tl: { col: n - 3.2, row: 0.1 }, ext: { width: 200, height: 70 }, editAs: "oneCell" });
    }

    // Header: parts, sections, columns.
    SC_XL_PARTS.forEach(([c1, c2, label]) => {
      ws.mergeCells(HEAD, c1, HEAD, c2);
      ws.getCell(HEAD, c1).value = label;
    });
    SC_XL_SECTIONS.forEach(([c1, c2, label]) => {
      if (c2 > c1) ws.mergeCells(HEAD + 1, c1, HEAD + 1, c2);
      ws.getCell(HEAD + 1, c1).value = label;
    });
    SC_XL_COLUMNS.forEach(([, label], j) => { ws.getCell(HEAD + 2, j + 1).value = label; });
    ws.mergeCells(HEAD + 1, n, HEAD + 2, n);   // សន្និដ្ឋាន
    ws.getCell(HEAD + 1, n).value = SC_XL_COLUMNS[n - 1][1];
    for (let r = HEAD; r <= HEAD + 2; r++) {
      for (let j = 1; j <= n; j++) headStyle(ws.getCell(r, j));
    }
    ws.getRow(HEAD).height = 22;
    ws.getRow(HEAD + 1).height = 22;
    ws.getRow(HEAD + 2).height = 34;

    // One row per check. Row height from the longest wrapped text.
    rows.forEach((rec, i) => {
      const r = ws.getRow(HEAD + 3 + i);
      let lines = 1;
      SC_XL_COLUMNS.forEach(([key, , width, kind], j) => {
        const c = r.getCell(j + 1);
        const v = scXlCellValue(rec, key, i);
        c.value = v;
        c.border = box;
        c.font = font({ bold: kind === "bold" });
        if (v instanceof Date) c.numFmt = "dd/mm/yyyy";
        else if (typeof v === "number") c.numFmt = kind === "money" ? "#,##0" : "0";
        else c.numFmt = "@";
        const align = kind === "money" ? "right" : (kind === "center" || kind === "bold" || kind === "date") ? "center" : "left";
        c.alignment = { vertical: "middle", horizontal: align, wrapText: kind === "wrap" };
        if (kind === "wrap" && typeof v === "string") lines = Math.max(lines, Math.ceil(v.length / Math.max(4, width - 2)));
      });
      r.height = Math.max(30, 15 * lines);
    });

    // Signatures: approved (left), certified (middle), prepared (right);
    // a role with no signer (certified, for B / C branches) stays blank.
    const today = new Date();
    const sig = HEAD + 3 + rows.length + 2;
    const blocks = [[1, 8], [13, 20], [26, n]];
    const put = (row, [c1, c2], text, bold, size = 11) => {
      ws.mergeCells(row, c1, row, c2);
      const c = ws.getCell(row, c1);
      c.value = text;
      c.font = font({ size, bold });
      c.alignment = { horizontal: "center", vertical: "middle" };
    };
    // Date line, roles and titles 1.75× the old 11 pt; names 2×.
    put(sig, blocks[2], sign.dateLine, false, 19);
    [["approved", blocks[0]], ["certified", blocks[1]], ["prepared", blocks[2]]].forEach(([role, block]) => {
      const who = sign.roles[role];
      if (!who) return;
      put(sig + 1, block, SC_SIGN_ROLES.find((r) => r[0] === role)[1], true, 19);
      put(sig + 2, block, who.title, true, 19);
      // Signer's name twice the size, bold.
      put(sig + 7, block, who.name || "..................................", true, who.name ? 22 : 11);
    });
    // Room to sign (rows 3–6 under the title) is twice the old height.
    for (let r = sig; r <= sig + 7; r++) ws.getRow(r).height = r >= sig + 3 && r <= sig + 6 ? 40 : 20;
    ws.getRow(sig + 7).height = 34;
    for (let r = sig; r <= sig + 2; r++) ws.getRow(r).height = 30;

    // ---------- sheet 2: by branch ----------
    const sum = scExportSummary(rows);
    const ws2 = wb.addWorksheet("តាមសាខា", {
      views: [{ state: "frozen", xSplit: 1, ySplit: HEAD }],
      pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    ws2.getCell(1, 1).value = title;
    ws2.getCell(1, 1).font = font({ size: 14, bold: true });
    ws2.getCell(2, 1).value = period ? `Period: ${period}` : "";
    ws2.getCell(2, 1).font = font({ size: 11, bold: true });
    sum.head.forEach((h, j) => {
      const c = ws2.getCell(HEAD, j + 1);
      c.value = h;
      headStyle(c);
      ws2.getColumn(j + 1).width = j === 0 ? 18 : 14;
    });
    ws2.getRow(HEAD).height = 30;
    sum.rows.forEach((vals, i) => {
      const isTotal = vals[vals.length - 1];
      vals.slice(0, -1).forEach((v, j) => {
        const c = ws2.getCell(HEAD + 1 + i, j + 1);
        c.value = v;
        c.border = box;
        c.font = font({ bold: isTotal });
        c.alignment = { horizontal: j === 0 ? "left" : "center", vertical: "middle" };
        if (isTotal) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
      });
    });

    const pad = (x) => String(x).padStart(2, "0");
    const month = document.getElementById("filterMonth")?.value;
    const stamp = /^\d{4}-\d{2}$/.test(month || "") ? month.replace("-", "") : `${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}`;
    const user = scUsername();
    await ArrExport.save(wb, `SpotCheck_${stamp}${user ? `_${user}` : ""}.xlsx`);
  } catch (err) {
    console.error("[spotcheck export] failed:", err);
    scNotify(scT("spotcheck.msg.buildFailed"), "error");
  } finally {
    if (typeof hideAppLoading === "function") hideAppLoading();
  }
}

// ---------------------------------------------------------
// Export PDF (⋮ menu) — the same monthly report as the Excel (title and
// period, logo, the three-level header, columns A–AF, the signatures), on
// A4 landscape. The report is laid out as a page of HTML off screen — so
// the browser shapes the Khmer — then each A4 page is cut from it between
// rows (never through one), with the header rows repeated on every page
// and the signature block kept whole. html2canvas and jsPDF load on first
// use.
// ---------------------------------------------------------
const SC_PDF_LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
];
const SC_PDF_WIDTH_PX = 2600;   // report width before it is fitted to the page
// Short values (dates, amounts, codes) stay on one line on paper.
const SC_PDF_NOWRAP = new Set(["date", "money", "center", "bold"]);

const scScriptLoads = {};
function scLoadScript(url) {
  if (!scScriptLoads[url]) {
    scScriptLoads[url] = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = url;
      if (window.cmSri) cmSri(el, el.src);
      el.onload = resolve;
      el.onerror = () => { delete scScriptLoads[url]; reject(new Error(`Could not load ${url}`)); };
      document.head.appendChild(el);
    });
  }
  return scScriptLoads[url];
}

// A cell as it reads on paper (dates dd/mm/yyyy, amounts #,##0).
function scPdfCellText(rec, key, i) {
  const v = scXlCellValue(rec, key, i);
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(v.getUTCDate())}/${pad(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
  }
  if (typeof v === "number") return (key === "loanSize" || key === "outstanding") ? Math.round(v).toLocaleString("en-US") : String(v);
  return v;
}

function scBuildReportElement(rows, sign) {
  const esc = scEscapeHtml;
  const n = SC_XL_COLUMNS.length;
  // Short values size their own column; text columns share the rest
  // (at least about their Excel width each).
  const cols = SC_XL_COLUMNS.map(([, , width, kind]) => (SC_PDF_NOWRAP.has(kind) ? "<col>" : `<col style="min-width:${width * 6}px">`)).join("");
  const parts = SC_XL_PARTS.map(([c1, c2, label]) => `<th colspan="${c2 - c1 + 1}">${esc(label)}</th>`).join("");
  const sections = SC_XL_SECTIONS.map(([c1, c2, label]) => `<th colspan="${c2 - c1 + 1}">${esc(label)}</th>`).join("")
    + `<th rowspan="2">${esc(SC_XL_COLUMNS[n - 1][1])}</th>`;
  const labels = SC_XL_COLUMNS.slice(0, n - 1).map((c) => `<th>${esc(c[1])}</th>`).join("");
  const body = rows.map((rec, i) => `<tr>${SC_XL_COLUMNS.map(([key, , , kind]) => {
    const cls = kind === "money" ? "r" : (kind === "center" || kind === "date" || kind === "bold") ? "c" : "";
    return `<td class="${cls}${kind === "bold" ? " b" : ""}${SC_PDF_NOWRAP.has(kind) ? " n" : ""}">${esc(scPdfCellText(rec, key, i))}</td>`;
  }).join("")}</tr>`).join("");
  const period = scExportPeriod(rows);

  const el = document.createElement("div");
  el.className = "sc-pdf-report";
  el.style.cssText = `position:fixed;left:-${SC_PDF_WIDTH_PX + 200}px;top:0;width:${SC_PDF_WIDTH_PX}px;background:#fff;color:#000;padding:0;`;
  el.innerHTML = `
    <style>
      .sc-pdf-report{font-family:'KRASAR',sans-serif;font-size:14px;line-height:1.35}
      .sc-pdf-report .top{display:flex;justify-content:space-between;align-items:flex-start;padding:4px 2px 10px}
      .sc-pdf-report h1{font-size:30px;margin:0 0 4px;font-weight:700}
      .sc-pdf-report .period{font-size:19px;font-weight:700}
      .sc-pdf-report .top img{height:96px}
      .sc-pdf-report table{width:100%;border-collapse:collapse}
      .sc-pdf-report th,.sc-pdf-report td{border:1px solid #000;padding:3px 4px;vertical-align:middle;overflow-wrap:break-word}
      .sc-pdf-report td.n{white-space:nowrap}
      .sc-pdf-report th{background:#F2F2F2;font-weight:700;text-align:center}
      .sc-pdf-report td.r{text-align:right}.sc-pdf-report td.c{text-align:center}.sc-pdf-report td.b{font-weight:700}
      .sc-pdf-report .sig{display:grid;grid-template-columns:1fr 1fr 1fr;padding-top:30px;font-size:33px;line-height:1.45;text-align:center}
      .sc-pdf-report .sig b{display:block}
      .sc-pdf-report .sig .line{margin-top:240px}
      .sc-pdf-report .sig .line.name{font-weight:700;font-size:38px}
    </style>
    <div class="top">
      <div><h1>Facilities Spot Check</h1><div class="period">${period ? `Period: ${esc(period)}` : ""}</div></div>
      <img src="${SC_LOGO_URL}" alt="">
    </div>
    <table>
      <colgroup>${cols}</colgroup>
      <thead><tr>${parts}</tr><tr>${sections}</tr><tr>${labels}</tr></thead>
      <tbody>${body}</tbody>
    </table>
    <div class="sig">${["approved", "certified", "prepared"].map((role) => {
      const who = sign.roles[role];
      const top = role === "prepared" ? esc(sign.dateLine) : "&nbsp;";
      if (!who) return `<div><div>${top}</div></div>`;
      const label = SC_SIGN_ROLES.find((r) => r[0] === role)[1];
      return `<div><div>${top}</div><b>${esc(label)}</b><b>${esc(who.title)}</b><div class="line${who.name ? " name" : ""}">${who.name ? esc(who.name) : ".................................."}</div></div>`;
    }).join("")}</div>`;
  return el;
}

async function scExportPdf(rowsArg) {
  const rows = (Array.isArray(rowsArg) ? rowsArg : scCurrentRows).slice();
  if (!rows.length) {
    scNotify(scT("spotcheck.exportNothing"), "warning");
    return;
  }
  const sign = await scAskSignatures(rows);
  if (!sign) return;
  if (typeof showAppLoading === "function") showAppLoading(scT("spotcheck.msg.buildingPdf"));
  let el = null;
  try {
    await Promise.all(SC_PDF_LIBS.map(scLoadScript));
    try { await document.fonts.load("12px KRASAR"); } catch (e) { /* drawn with the fallback font */ }
    el = scBuildReportElement(rows, sign);
    document.body.appendChild(el);
    // The columns' minimum widths can add up to more than the layout
    // width: widen it to the table, so nothing is cut off on the right.
    const tableW = el.querySelector("table").scrollWidth;
    if (tableW > el.clientWidth) el.style.width = `${tableW}px`;
    const img = el.querySelector(".top img");
    if (img && !img.complete) await new Promise((r) => { img.onload = img.onerror = r; });

    const SCALE = 2;
    const canvas = await window.html2canvas(el, { scale: SCALE, backgroundColor: "#ffffff", useCORS: true });
    const top = el.getBoundingClientRect().top;
    const y = (node, edge) => (node.getBoundingClientRect()[edge] - top) * SCALE;
    const thead = el.querySelector("thead");
    const headTop = y(thead, "top"), headBottom = y(thead, "bottom");
    // Where a page may end: after any body row, and before / after the signatures.
    const cuts = [...el.querySelectorAll("tbody tr")].map((tr) => y(tr, "bottom"));
    const sigTop = y(el.querySelector(".sig"), "top");
    const end = canvas.height;

    const pageW = 297, pageH = 210, margin = 8, footH = 6;
    const usableW = pageW - margin * 2, usableH = pageH - margin * 2 - footH;
    const pxPerMm = canvas.width / usableW;
    const pageHPx = usableH * pxPerMm;
    const headH = headBottom - headTop;

    // Pages as [from, to) slices of the canvas; pages after the first
    // start with the header rows again.
    const pages = [];
    let from = 0;
    while (from < end - 2) {
      const room = pages.length ? pageHPx - headH : pageHPx;
      let to = from + room;
      if (to >= end) { pages.push([from, end]); break; }
      const fit = cuts.filter((c) => c > from + 1 && c <= to);
      // The signature block moves whole to the next page when it doesn't fit.
      to = fit.length ? Math.max(...fit) : (sigTop > from + 1 && sigTop <= to ? sigTop : to);
      pages.push([from, to]);
      from = to;
    }

    const pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
    pages.forEach(([a, b], k) => {
      if (k > 0) pdf.addPage();
      const repeat = k > 0;
      const page = document.createElement("canvas");
      page.width = canvas.width;
      page.height = Math.ceil((b - a) + (repeat ? headH : 0));
      const ctx = page.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, page.width, page.height);
      let at = 0;
      if (repeat) { ctx.drawImage(canvas, 0, headTop, canvas.width, headH, 0, 0, canvas.width, headH); at = headH; }
      ctx.drawImage(canvas, 0, a, canvas.width, b - a, 0, at, canvas.width, b - a);
      pdf.addImage(page.toDataURL("image/jpeg", 0.9), "JPEG", margin, margin, usableW, page.height / pxPerMm);
      pdf.setFontSize(8);
      pdf.setTextColor(90);
      pdf.text(`${k + 1} / ${pages.length}`, pageW - margin, pageH - margin + 1, { align: "right" });
    });

    const pad = (x) => String(x).padStart(2, "0");
    const today = new Date();
    const month = document.getElementById("filterMonth")?.value;
    const stamp = /^\d{4}-\d{2}$/.test(month || "") ? month.replace("-", "") : `${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}`;
    const user = scUsername();
    pdf.save(`SpotCheck_${stamp}${user ? `_${user}` : ""}.pdf`);
  } catch (err) {
    console.error("[spotcheck pdf] failed:", err);
    scNotify(scT("spotcheck.msg.buildFailed"), "error");
  } finally {
    el?.remove();
    if (typeof hideAppLoading === "function") hideAppLoading();
  }
}

async function scExportForm(rec, btn) {
  const cif = rec.cif;
  // Icon-only buttons (table row, card) keep their icon and pulse;
  // labelled ones show "Downloading…".
  const last = btn.querySelector("span:last-child");
  const label = last && !last.classList.contains("ui-ico") ? last : null;
  const original = label ? label.textContent : "";
  if (label) label.textContent = scT("spotcheck.msg.downloading");
  btn.classList.add("sc-busy");
  btn.disabled = true;

  try {
    const res = await fetch(SC_EP.export + encodeURIComponent(cif), {
      headers: scAuthHeaders(),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.message || `HTTP ${res.status}`);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = scWordFileName(rec, false);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Export failed:", err);
    scNotify(scT("spotcheck.msg.downloadFailed", { err: err.message || "" }));
  } finally {
    if (label) label.textContent = original;
    btn.classList.remove("sc-busy");
    btn.disabled = false;
  }
}

// ⋮ menu → Download Word (all): every form in the current list (after
// search / filter / sort) as one .zip of .docx files, in list order.
async function scExportWordBatch(rowsArg) {
  const rows = (Array.isArray(rowsArg) ? rowsArg : scCurrentRows).filter((rec) => rec.cif);
  if (!rows.length) {
    scNotify(scT("spotcheck.exportNothing"));
    return;
  }
  if (rows.length > SC_WORD_BATCH_MAX) {
    scNotify(scT("spotcheck.wordBatchTooMany").replace("{n}", rows.length).replace("{max}", SC_WORD_BATCH_MAX));
    return;
  }
  if (!window.confirm(scT("spotcheck.wordBatchConfirm").replace("{n}", rows.length))) return;

  const total = rows.length;
  const names = scWordFileNames(rows);
  const progress = (done) => {
    if (typeof setAppLoadingProgress === "function") {
      setAppLoadingProgress((done / total) * 95, `${done} / ${total}`);
    }
  };
  if (typeof showAppLoading === "function") {
    showAppLoading(scT("spotcheck.wordBatchLoading").replace("{n}", total), { progress: true, key: "spotcheck-word-batch" });
  }
  progress(0);
  try {
    await scLoadScript(SC_JSZIP_URL);
    // The server fills SC_WORD_BATCH_CHUNK forms per request, so the bar
    // moves as each part comes back; the parts are joined into one zip.
    const out = new JSZip();
    let done = 0;
    for (let i = 0; i < total; i += SC_WORD_BATCH_CHUNK) {
      const part = rows.slice(i, i + SC_WORD_BATCH_CHUNK);
      const res = await fetch(SC_EP.exportBatch, {
        method: "POST",
        headers: { ...scAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ cifs: part.map((rec) => rec.cif) }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      const zip = await JSZip.loadAsync(await res.arrayBuffer());
      for (const rec of part) {
        const file = zip.file(`Spotcheck_${String(rec.cif).replace(/[\\/:*?"<>|\s]+/g, "_")}.docx`);
        if (file) out.file(names.get(rec.cif), await file.async("uint8array"));
      }
      done += part.length;
      progress(done);
    }

    const blob = await out.generateAsync({ type: "blob", compression: "STORE" });
    if (typeof setAppLoadingProgress === "function") setAppLoadingProgress(100, `${total} / ${total}`);
    scSaveBlob(blob, `Spotcheck_${total}_forms_${new Date().toISOString().slice(0, 10)}.zip`);
  } catch (err) {
    console.error("Word batch export failed:", err);
    scNotify(scT("spotcheck.msg.downloadFailed", { err: err.message || "" }));
  } finally {
    if (typeof hideAppLoading === "function") hideAppLoading();
  }
}

// "Spotcheck_<customer name>.docx" for each row (the CIF when there is
// no name); when two rows share a name, each gets "_<CIF>" too.
function scWordFileName(rec, withCif) {
  const name = String(rec.customerName || "").replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim();
  const base = name || String(rec.cif);
  return `Spotcheck_${base}${withCif && name ? `_${rec.cif}` : ""}.docx`;
}

function scWordFileNames(rows) {
  const seen = new Map();
  rows.forEach((rec) => {
    const key = scWordFileName(rec, false).toLowerCase();
    seen.set(key, (seen.get(key) || 0) + 1);
  });
  return new Map(rows.map((rec) => [rec.cif, scWordFileName(rec, seen.get(scWordFileName(rec, false).toLowerCase()) > 1)]));
}

function scSaveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The logged-in username (staff ID), for export file names.
function scUsername() {
  try {
    const user = JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}");
    return String(user.username || "").replace(/[\\/:*?"<>|\s]+/g, "_");
  } catch {
    return "";
  }
}

// ---------------------------------------------------------
// Record <-> array mapping (mirrors v[] order from VBA)
// ---------------------------------------------------------
function scRecordToObj(r) {
  const obj = { cif: r.k, uploadedAt: r.uploadedAt };
  (r.v || []).forEach((val, i) => {
    obj[SC_FIELD_ORDER[i]] = val;
  });
  return obj;
}

function scFormToArray() {
  const get = (id) => document.getElementById(id).value.trim();
  const conclusionSel = get("cboConclusion");
  const conclusionFinal =
    conclusionSel === SC_CONCLUSION_OTHER ? get("txtConclusionOther") : conclusionSel;

  const map = {
    branch: get("txtBranch"),
    cif: get("txtCIF"),
    loanId: get("txtLoanID"),
    customerName: get("txtCustomerName"),
    disbursementDate: scIsoToStored(get("txtDisbursementDate")),
    maturityDate: scIsoToStored(get("txtMaturityDate")),
    loanSize: scUnformatAmount(get("txtLoanSize")),
    currency: get("txtCurrency"),
    outstanding: scUnformatAmount(get("txtOutstanding")),
    creditOfficer: get("txtCreditOfficer"),
    interestRate: scFormatRate(get("txtInterestRate")),
    loanType: get("txtLoanType"),
    term: scFormatTerm(get("txtTerm")),
    cycle: get("cboCycle"),
    repaymentHistory: get("cboRepaymentHistory"),
    lateDays: get("txtLateDays"),
    loanCompletion: get("cboLoanCompletion"),
    loanCompletionNote: get("txtLoanCompletionNote"),
    occupationInFile: get("txtOccupationInFile"),
    currentOccupation: get("txtCurrentOccupation"),
    businessSituation: get("cboBusinessSituation"),
    occupationDifferenceNote: get("txtOccupationDifferenceNote"),
    collateralType: get("cboCollateralType"),
    collateralChange: get("cboCollateralChange"),
    collateralPrice: get("cboCollateralPrice"),
    collateralNote: get("txtCollateralNote"),
    purpose: get("cboPurpose"),
    purposeNote: get("txtPurposeNote"),
    repaymentSource: get("cboRepaymentSource"),
    repaymentSourceNote: get("txtRepaymentSourceNote"),
    conclusion: conclusionFinal,
    spotCheckDate: scIsoToStored(get("txtSpotCheckDate")),
    owner: scGetCurrentUser(),
    timestamp: new Date().toISOString(),
  };
  return SC_FIELD_ORDER.map((key) => map[key] || "");
}

// ---------------------------------------------------------
// Form open / close
// ---------------------------------------------------------

// Sets a <select>'s value. If the stored value doesn't match any
// existing <option> (legacy wording, data from before this option
// list existed, etc.), a new option is added on the fly so the real
// saved value is preserved and visible instead of silently going
// blank — this was making Section II dropdowns look "not loaded".
// Khmer text can reach this page via different input paths (manual
// typing, copy/paste, the original VBA/Excel export) that don't always
// produce byte-identical Unicode for visually-identical text — the same
// glyphs can be encoded with combining characters in a different order.
// Comparing raw strings then treats a stored value as "not matching any
// option" even when it's really the same option, which was spawning a
// visually-duplicate extra <option> (see scSetSelectValue below).
// Normalizing to NFC before comparing fixes that.
function scNormalizeKhmer(s) {
  return (s || "").normalize("NFC").trim();
}

function scSetSelectValue(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  const normalized = scNormalizeKhmer(value);
  const match = [...el.options].find((o) => scNormalizeKhmer(o.value) === normalized);

  if (match) {
    el.value = match.value;
    return;
  }

  const v = value || "";
  if (v) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v;
    el.appendChild(o);
  }
  el.value = v;
}

// Collateral Type "Payroll"/"Clean" means there's no physical collateral
// to describe — Collateral (changed?) and Collateral Value (can it
// secure the loan?) don't apply, so they're forced to "NA" and locked.
// Any other Collateral Type is a real property type, so those two
// unlock again (and reset to blank, since there's no sensible value to
// carry over from the "NA" state).
// Matched loosely: older records hold wording like «ប្រាក់បៀវត្សរ៍(Payroll)»,
// and the type can now be typed by hand.
function scIsNoCollateral(v) {
  const s = scNormalizeKhmer(v).toLowerCase();
  return !!s && (s.includes("payroll") || s.includes("clean") || s.includes("ប្រាក់បៀវត្ស"));
}

function scApplyCollateralLock() {
  const typeEl = document.getElementById("cboCollateralType");
  const changeEl = document.getElementById("cboCollateralChange");
  const priceEl = document.getElementById("cboCollateralPrice");
  const noCollateral = scIsNoCollateral(typeEl.value);

  changeEl.disabled = noCollateral;
  priceEl.disabled = noCollateral;

  if (noCollateral) {
    changeEl.value = "NA";
    priceEl.value = "NA";
  } else if (changeEl.value === "NA" || priceEl.value === "NA") {
    changeEl.value = "";
    priceEl.value = "";
  }
}

// ---------------------------------------------------------
// Form view helpers (10/12/2026)
// ---------------------------------------------------------
// The read-only loan-system fields show as text (dates dd-Mon-yyyy, the
// officer by name) in #scAutofill; the inputs keep the values.
function scSyncFormView() {
  document.querySelectorAll("#scAutofill .sc-field").forEach((f) => {
    const el = f.querySelector("input, select");
    if (!el) return;
    let out = f.querySelector(".sc-ro");
    if (!out) {
      out = document.createElement("span");
      out.className = "sc-ro";
      el.after(out);
    }
    let v = String(el.value || "").trim();
    if (el.type === "date") v = v ? scIsoToStored(v) : "";
    if (el.id === "txtCreditOfficer" && v) { const n = scOfficerLabel(v); if (n !== v) v = `${n} (${v})`; }
    out.textContent = v || "—";
    out.classList.toggle("empty", !v);
  });
  scSyncNotes();
}

// Optional notes stay folded behind "+ label" until used or filled.
const SC_NOTE_IDS = ["txtLateDays", "txtLoanCompletionNote", "txtOccupationDifferenceNote", "txtCollateralNote", "txtPurposeNote", "txtRepaymentSourceNote"];
function scInitNoteToggles() {
  SC_NOTE_IDS.forEach((id) => {
    const el = document.getElementById(id);
    const field = el && el.closest(".sc-field");
    if (!field || field.previousElementSibling?.classList.contains("sc-note-add")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sc-note-add";
    btn.dataset.for = id;
    field.before(btn);
    btn.addEventListener("click", () => {
      field.hidden = false;
      btn.hidden = true;
      el.focus();
    });
  });
  scPaintNoteToggles();
  window.addEventListener("cm-language-changed", scPaintNoteToggles);
}
function scPaintNoteToggles() {
  document.querySelectorAll(".sc-note-add").forEach((btn) => {
    const label = document.querySelector(`label[for="${btn.dataset.for}"]`);
    btn.textContent = scT("spotcheck.form.addNote", { label: label ? label.textContent.trim() : "" });
  });
}
function scSyncNotes() {
  SC_NOTE_IDS.forEach((id) => {
    const el = document.getElementById(id);
    const field = el && el.closest(".sc-field");
    const btn = field && field.previousElementSibling;
    if (!btn || !btn.classList.contains("sc-note-add")) return;
    const has = !!String(el.value || "").trim();
    field.hidden = !has;
    btn.hidden = has;
  });
}

function scOpenForm(rec) {
  const overlay = document.getElementById("formOverlay");
  const title = document.getElementById("formPanelTitle");
  const form = document.getElementById("spotCheckForm");
  form.reset();
  scClearFieldErrors();
  scSwitchTab("tab1");
  scNbcosLookupToken++; // invalidate any in-flight lookup from a previous open
  scSetCifStatus(null, "");
  scHideLoanPick();

  if (rec) {
    scEditingCIF = rec.cif;
    title.textContent = rec.customerName
      ? scT("spotcheck.formEditTitleName", { name: `${rec.customerName} (${rec.cif})` })
      : scT("spotcheck.formEditTitle", { cif: rec.cif });
    document.getElementById("txtCIF").value = rec.cif || "";
    document.getElementById("txtCIF").readOnly = true;
    document.getElementById("txtBranch").value = rec.branch || "";
    document.getElementById("txtLoanID").value = rec.loanId || "";
    document.getElementById("txtCustomerName").value = rec.customerName || "";
    document.getElementById("txtDisbursementDate").value = scStoredToIso(rec.disbursementDate);
    document.getElementById("txtMaturityDate").value = scStoredToIso(rec.maturityDate);
    document.getElementById("txtLoanSize").value = scFormatAmount(rec.loanSize);
    document.getElementById("txtCurrency").value = rec.currency || "";
    document.getElementById("txtOutstanding").value = scFormatAmount(rec.outstanding);
    document.getElementById("txtCreditOfficer").value = rec.creditOfficer || "";
    document.getElementById("txtInterestRate").value = rec.interestRate || "";
    document.getElementById("txtLoanType").value = rec.loanType || "";
    document.getElementById("txtTerm").value = rec.term || "";
    document.getElementById("cboCycle").value = rec.cycle || "";
    scOriginalCycle = rec.cycle || "";
    scSetSelectValue("cboRepaymentHistory", rec.repaymentHistory);
    document.getElementById("txtLateDays").value = rec.lateDays || "";
    scSetSelectValue("cboLoanCompletion", rec.loanCompletion);
    document.getElementById("txtLoanCompletionNote").value = rec.loanCompletionNote || "";
    document.getElementById("txtOccupationInFile").value = rec.occupationInFile || "";
    document.getElementById("txtCurrentOccupation").value = rec.currentOccupation || "";
    scSetSelectValue("cboBusinessSituation", rec.businessSituation);
    document.getElementById("txtOccupationDifferenceNote").value = rec.occupationDifferenceNote || "";
    document.getElementById("cboCollateralType").value = rec.collateralType || "";
    scSetSelectValue("cboCollateralChange", rec.collateralChange);
    scSetSelectValue("cboCollateralPrice", rec.collateralPrice);
    scApplyCollateralLock();
    document.getElementById("txtCollateralNote").value = rec.collateralNote || "";
    scSetSelectValue("cboPurpose", rec.purpose);
    document.getElementById("txtPurposeNote").value = rec.purposeNote || "";
    scSetSelectValue("cboRepaymentSource", rec.repaymentSource);
    document.getElementById("txtRepaymentSourceNote").value = rec.repaymentSourceNote || "";
    document.getElementById("txtSpotCheckDate").value = scStoredToIso(rec.spotCheckDate);

    const conclusionEl = document.getElementById("cboConclusion");
    const otherWrap = document.getElementById("conclusionOtherWrap");
    const otherInput = document.getElementById("txtConclusionOther");
    if (rec.conclusion && !SC_CONCLUSION_OPTIONS.includes(rec.conclusion)) {
      conclusionEl.value = SC_CONCLUSION_OTHER;
      otherInput.value = rec.conclusion;
      otherWrap.hidden = false;
    } else {
      conclusionEl.value = rec.conclusion || "";
      otherInput.value = "";
      otherWrap.hidden = true;
    }

    document.getElementById("metaUser").textContent = rec.owner ? scT("spotcheck.metaOwner", { who: rec.owner }) : "";
    document.getElementById("metaTimestamp").textContent = rec.uploadedAt
      ? scT("spotcheck.metaUpdated", { at: scFormatTimestamp(rec.uploadedAt) })
      : "";
  } else {
    scEditingCIF = null;
    scOriginalCycle = null;
    title.textContent = scT("spotcheck.addNewBtn");
    document.getElementById("txtCIF").readOnly = false;
    document.getElementById("cboCycle").value = "1";
    document.getElementById("conclusionOtherWrap").hidden = true;
    document.getElementById("metaUser").textContent = "";
    document.getElementById("metaTimestamp").textContent = "";
    scApplyCollateralLock();
  }

  overlay.classList.remove("sc-tried");
  scSyncFormView();
  scUpdateSaveButtonMode();
  scUpdateTabBadges();
  if (window.SCList) SCList.formOpened(rec);
  overlay.hidden = false;
  if (scSidePanel()) scFitSidePanel();
  else document.body.style.overflow = "hidden";
}

// ✕ / Cancel / Esc: ask before throwing away unsaved changes.
function scRequestCloseForm() {
  if (document.getElementById("formOverlay").hidden) return;
  if (window.SCList && SCList.isDirty() && !window.confirm(scT("spotcheck.form.discard"))) return;
  scCloseForm();
}

function scCloseForm() {
  document.getElementById("formOverlay").hidden = true;
  document.body.style.overflow = "";
  scEditingCIF = null;
  if (window.SCList) SCList.formClosed();
}

// ---------------------------------------------------------
// Validation — mirrors ValidateSpotCheckForm in the VBA
// ---------------------------------------------------------
function scClearFieldErrors() {
  SC_REQUIRED_IDS.forEach((id) => document.getElementById(id).classList.remove("sc-field-error"));
}

// The form is novalidate (10/12/2026): the browser's own check stopped
// Save silently when the empty field sat on the hidden tab, and spoke
// English. This one switches to the tab, marks every gap and says how
// many are left where.
function scValidateForm() {
  scClearFieldErrors();
  let ok = true;
  SC_REQUIRED_IDS.forEach((id) => {
    const el = document.getElementById(id);
    if (!el.value.trim()) {
      el.classList.add("sc-field-error");
      ok = false;
    }
  });
  const cycleEl = document.getElementById("cboCycle");
  const cycle = Number(cycleEl.value);
  let cycleBad = false;
  if (cycleEl.value.trim() && !(Number.isInteger(cycle) && cycle >= 1 && cycle <= 20)) {
    cycleEl.classList.add("sc-field-error");
    cycleBad = true;
    ok = false;
  }

  // a CIF with several contracts: one must be picked
  if (scLoanPickPending()) {
    document.getElementById("scLoanPick").classList.add("sc-field-error");
    ok = false;
  }

  const conclusionEl = document.getElementById("cboConclusion");
  const otherInput = document.getElementById("txtConclusionOther");
  if (conclusionEl.value === SC_CONCLUSION_OTHER && !otherInput.value.trim()) {
    otherInput.classList.add("sc-field-error");
    ok = false;
  } else {
    otherInput.classList.remove("sc-field-error");
  }

  if (!ok) {
    document.getElementById("formOverlay").classList.add("sc-tried");
    const errs = [...document.querySelectorAll("#spotCheckForm .sc-field-error")];
    const per = { tab1: 0, tab2: 0 };
    errs.forEach((el) => { const p = el.closest(".sc-tab-panel"); if (p) per[p.id] = (per[p.id] || 0) + 1; });
    const firstError = errs[0];
    if (firstError) {
      const panel = firstError.closest(".sc-tab-panel");
      if (panel) scSwitchTab(panel.id);
      firstError.scrollIntoView({ behavior: "smooth", block: "center" });
      try { firstError.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
    if (cycleBad && errs.length === 1) {
      scNotify(scT("spotcheck.form.cycleRange"), "warning");
    } else {
      const where = [["tab1", "I"], ["tab2", "II"]].filter(([id]) => per[id]).map(([id, tab]) => scT("spotcheck.form.missingTab", { tab, n: per[id] })).join(", ");
      scNotify(scT("spotcheck.form.missing", { n: errs.length, where }), "warning");
    }
  }
  return ok;
}

// ---------------------------------------------------------
// Save (Add or Edit — both are just an upsert by CIF)
// ---------------------------------------------------------
async function scSaveRecord(e) {
  e.preventDefault();

  // The form only submits (type="submit") when btnSaveForm is in "save"
  // mode — the Next step is type="button", handled separately on click.
  if (!scValidateForm()) return;

  const cif = document.getElementById("txtCIF").value.trim();
  const isNew = !scEditingCIF;

  if (isNew && scAllRecords.some((r) => r.k === cif)) {
    scNotify(scT("spotcheck.msg.cifExists"), "warning");
    return;
  }

  const v = scFormToArray();
  const btn = document.getElementById("btnSaveForm");
  btn.disabled = true;

  try {
    const res = await fetch(SC_EP.upsert, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...scAuthHeaders() },
      body: JSON.stringify({ rows: [{ k: cif, v }] }),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || "Save failed");

    scLastSavedCif = cif;
    if (window.SCList) SCList.holdQueue();
    scCloseForm();
    await scRefreshList();
    // Editing several picked checks: the next one opens after a save.
    if (window.SCList) SCList.afterSave(cif);
  } catch (err) {
    console.error(err);
    scNotify(scT("spotcheck.msg.saveFailed"));
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------
// Delete
// ---------------------------------------------------------
function scOpenDeleteConfirm(cif) {
  scDeleteTargetCIF = cif;
  document.getElementById("deleteCifLabel").textContent = cif;
  document.getElementById("deleteOverlay").hidden = false;
}

function scCloseDeleteConfirm() {
  document.getElementById("deleteOverlay").hidden = true;
  scDeleteTargetCIF = null;
  scDeleteMany = null;
  document.querySelector("#deleteOverlay h3").textContent = scT("spotcheck.deleteConfirmTitle");
}

// Several picked checks (selection bar → Delete): one confirm, then one
// delete call per CIF — the same endpoint as a single delete.
let scDeleteMany = null;    // { cifs, onDone }
function scOpenDeleteMany(cifs, onDone) {
  if (!cifs.length) return;
  scDeleteTargetCIF = null;
  scDeleteMany = { cifs, onDone };
  document.querySelector("#deleteOverlay h3").textContent = scT("spotcheck.deleteManyTitle", { n: cifs.length });
  const shown = cifs.slice(0, 10).join(", ");
  document.getElementById("deleteCifLabel").textContent = cifs.length > 10 ? `${shown} +${cifs.length - 10}` : shown;
  document.getElementById("deleteOverlay").hidden = false;
}

async function scConfirmDeleteMany() {
  const job = scDeleteMany;
  if (!job) return;
  const btn = document.getElementById("btnConfirmDelete");
  btn.disabled = true;
  const gone = new Set();
  for (const cif of job.cifs) {
    try {
      const res = await fetch(SC_EP.delete, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...scAuthHeaders() },
        body: JSON.stringify({ k: cif }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || "Delete failed");
      gone.add(cif);
    } catch (err) {
      console.error("delete", cif, err);
    }
  }
  btn.disabled = false;
  scAllRecords = scAllRecords.filter((r) => !gone.has(r.k));
  scCloseDeleteConfirm();
  scRenderSummary();
  scRenderList();
  if (job.onDone) job.onDone();
  scNotify(scT("spotcheck.msg.deletedMany", { ok: gone.size, n: job.cifs.length }), gone.size === job.cifs.length ? "success" : "warning");
}

async function scConfirmDelete() {
  if (!scDeleteTargetCIF) return;
  const btn = document.getElementById("btnConfirmDelete");
  btn.disabled = true;

  try {
    // Delete on server FIRST — only update local state if that succeeds,
    // same order as DeleteReportSP_RowMongo / DeleteSpotCheck in the VBA.
    const res = await fetch(SC_EP.delete, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...scAuthHeaders() },
      body: JSON.stringify({ k: scDeleteTargetCIF }),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || "Delete failed");

    scAllRecords = scAllRecords.filter((r) => r.k !== scDeleteTargetCIF);
    scRenderSummary();
    scRenderList();
    scCloseDeleteConfirm();
    if (scEditingCIF === scDeleteTargetCIF) scCloseForm();
  } catch (err) {
    console.error(err);
    scNotify(scT("spotcheck.msg.deleteFailed"));
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------
// Autosuggest (Occupation In File / Current Occupation, and the
// conclusion written by hand). source() -> the values to suggest.
// ---------------------------------------------------------
function scBindAutosuggest(inputId, listId, source = () => scOccupationSuggestions, opts = {}) {
  const input = document.getElementById(inputId);
  const list = document.getElementById(listId);
  let active = -1;

  const items = () => [...list.querySelectorAll("li")];
  const setActive = (i) => {
    const li = items();
    active = li.length ? (i + li.length) % li.length : -1;
    li.forEach((el, k) => el.classList.toggle("active", k === active));
    if (li[active]) li[active].scrollIntoView({ block: "nearest" });
  };
  const pick = (m) => {
    input.value = m;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    list.hidden = true;   // after the input event, which re-filters the list
  };
  // showAll: an empty field (or the ▾ button) lists every choice.
  const show = (all) => {
    const kw = all ? "" : input.value.trim().toLowerCase();
    if (!kw && !opts.showAll) { list.hidden = true; return; }
    const matches = source()
      .filter((s) => !kw || (s.toLowerCase().includes(kw) && (opts.showAll || s.toLowerCase() !== kw)))
      .slice(0, opts.showAll ? 50 : 20);
    list.innerHTML = "";
    matches.forEach((m) => {
      const li = document.createElement("li");
      li.textContent = m;
      // mousedown, so the pick lands before the input's blur hides the list
      li.addEventListener("mousedown", (e) => { e.preventDefault(); pick(m); });
      list.appendChild(li);
    });
    active = -1;
    list.hidden = matches.length === 0;
    if (!list.hidden && opts.showAll) list.scrollIntoView({ block: "nearest" });
  };

  input.addEventListener("input", () => show(false));
  if (opts.showAll) input.addEventListener("focus", () => show(!input.value.trim()));
  if (opts.toggleId) {
    document.getElementById(opts.toggleId).addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (!list.hidden) { list.hidden = true; return; }
      input.focus();
      show(true);
    });
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden) { show(!input.value.trim()); if (list.hidden) return; }
      e.preventDefault();
      setActive(active + (e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Enter" && !list.hidden && active >= 0) {
      e.preventDefault();
      pick(items()[active].textContent);
    } else if (e.key === "Escape" && !list.hidden) {
      e.preventDefault();       // close the list only, not the whole form
      e.stopPropagation();
      list.hidden = true;
    }
  });

  input.addEventListener("blur", () => {
    setTimeout(() => (list.hidden = true), 150);
  });
}

// ---------------------------------------------------------
// Autofill Section I from nbcos on CIF entry (Add New only —
// never overwrites an already-loaded record while editing)
// ---------------------------------------------------------
let scNbcosLookupToken = 0;

function scSetCifStatus(state, text) {
  const el = document.getElementById("cifLookupStatus");
  el.className = "sc-cif-status" + (state ? ` ${state}` : "");
  el.innerHTML = state === "loading" ? `<span class="sc-cif-spinner"></span>${text}` : text;
  el.hidden = !text;
}

// ---------------------------------------------------------
// Autofill Section I from nbcos on CIF entry (Add New only —
// never overwrites an already-loaded record while editing)
// Section I from one nbcos row (null clears it).
function scFillFromNbcos(values) {
    const v = values || [];
    const at = (idx) => (v[idx] != null ? String(v[idx]).trim() : "");

    document.getElementById("txtBranch").value = at(SC_NBCOS_MAP.branch);
    document.getElementById("txtLoanID").value = at(SC_NBCOS_MAP.loanId);
    document.getElementById("txtCustomerName").value = at(SC_NBCOS_MAP.customerName);
    document.getElementById("txtDisbursementDate").value = scStoredToIso(at(SC_NBCOS_MAP.disbursementDate));
    document.getElementById("txtMaturityDate").value = scStoredToIso(at(SC_NBCOS_MAP.maturityDate));
    document.getElementById("txtLoanSize").value = scFormatAmount(at(SC_NBCOS_MAP.loanSize));
    document.getElementById("txtOutstanding").value = scFormatAmount(at(SC_NBCOS_MAP.outstanding));
    document.getElementById("txtLoanType").value = at(SC_NBCOS_MAP.loanType);
    document.getElementById("txtCreditOfficer").value = at(SC_NBCOS_MAP.creditOfficer);

    const currency = at(SC_NBCOS_MAP.currency);
    const currencyEl = document.getElementById("txtCurrency");
    if ([...currencyEl.options].some((o) => o.value === currency)) {
      currencyEl.value = currency;
    }

    document.getElementById("txtInterestRate").value = scFormatRate(at(SC_NBCOS_MAP.interestRate));
    document.getElementById("txtTerm").value = scFormatTerm(at(SC_NBCOS_MAP.term));

  scSyncFormView();
}

// The CIF's contracts as cards (newest disbursement first); a tap fills
// Section I from that one. scLoanPickRows: the rows on show (null = none).
let scLoanPickRows = null;
function scLoanDisbKey(v) {
  const iso = scStoredToIso(String(v[SC_NBCOS_MAP.disbursementDate] ?? "").trim());
  return iso || "";
}
function scShowLoanPick(loans) {
  const box = document.getElementById("scLoanPick");
  scLoanPickRows = loans.slice().sort((a, b) => scLoanDisbKey(b).localeCompare(scLoanDisbKey(a)));
  const at = (v, k) => (v[SC_NBCOS_MAP[k]] != null ? String(v[SC_NBCOS_MAP[k]]).trim() : "");
  box.innerHTML = `<div class="sc-loan-pick-head">${scEscapeHtml(scT("spotcheck.cif.pickTitle", { n: scLoanPickRows.length }))}</div>` +
    scLoanPickRows.map((v, i) => {
      const disb = scLoanDisbKey(v);
      const ccy = at(v, "currency");
      return `<button type="button" class="sc-loan-opt" data-loan="${i}" aria-pressed="false">
        <span class="sc-loan-opt-dot" aria-hidden="true"></span>
        <span class="sc-loan-opt-main"><b>${scEscapeHtml(at(v, "loanId") || "-")}</b><small>${scEscapeHtml([at(v, "loanType"), disb ? scIsoToStored(disb) : ""].filter(Boolean).join(" · "))}</small></span>
        <span class="sc-loan-opt-amt"><b>${scEscapeHtml(scFormatAmount(at(v, "loanSize")))}${ccy ? ` ${scEscapeHtml(ccy)}` : ""}</b><small>${scEscapeHtml(scT("spotcheck.cif.pickOs", { os: scFormatAmount(at(v, "outstanding")) }))}</small></span>
      </button>`;
    }).join("");
  box.hidden = false;
  box.classList.remove("sc-field-error");
}
function scHideLoanPick() {
  const box = document.getElementById("scLoanPick");
  scLoanPickRows = null;
  box.hidden = true;
  box.innerHTML = "";
}
// A pick is still owed (Save waits for it).
const scLoanPickPending = () => !!scLoanPickRows && !document.querySelector("#scLoanPick .sc-loan-opt[aria-pressed='true']");

// ---------------------------------------------------------
async function scAutofillFromNbcos(cif) {
  if (!cif || scEditingCIF) {
    scSetCifStatus(null, "");
    scHideLoanPick();
    return;
  }

  const myToken = ++scNbcosLookupToken;
  scHideLoanPick();
  scSetCifStatus("loading", scT("spotcheck.cif.loading"));

  try {
    const res = await fetch(SC_EP.nbcosByCif + encodeURIComponent(cif), {
      headers: scAuthHeaders(),
    });

    if (res.status === 404) {
      console.error("nbcos autofill: 404 — /api/nbcos/byCif route is not deployed on the server yet.");
      scSetCifStatus("error", scT("spotcheck.cif.noRoute"));
      return;
    }
    if (res.status === 401 || res.status === 403) {
      console.error(`nbcos autofill: ${res.status} — auth token rejected by /api/nbcos/byCif.`);
      scSetCifStatus("error", scT("spotcheck.cif.auth"));
      return;
    }
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      console.error(`nbcos autofill: HTTP ${res.status}`, bodyText.slice(0, 300));
      scSetCifStatus("error", scT("spotcheck.cif.server", { status: res.status }));
      return;
    }

    const data = await res.json();

    // A newer lookup started while this one was in flight — drop this result
    if (myToken !== scNbcosLookupToken) return;

    if (!data.ok || !Array.isArray(data.values)) {
      scSetCifStatus("notfound", scT("spotcheck.cif.notFound"));
      return;
    }

    // Several contracts for this CIF: the user picks one (nothing filled until then).
    const loans = Array.isArray(data.loans) && data.loans.length ? data.loans : [data.values];
    if (loans.length > 1) {
      scFillFromNbcos(null);
      scShowLoanPick(loans);
      scSetCifStatus("found", scT("spotcheck.cif.pickLoan", { n: loans.length }));
      return;
    }
    scFillFromNbcos(loans[0]);
    scSyncFormView();
    scSetCifStatus("found", scT("spotcheck.cif.found"));
    setTimeout(() => {
      if (myToken === scNbcosLookupToken) scSetCifStatus(null, "");
    }, 2500);
  } catch (err) {
    if (myToken !== scNbcosLookupToken) return;
    console.error("nbcos autofill failed (likely CORS or network):", err.message || err);
    scSetCifStatus("error", scT("spotcheck.cif.network", { err: err.message || scT("spotcheck.cif.retry") }));
  }
}

// ---------------------------------------------------------
// Event binding
// ---------------------------------------------------------
function scBindEvents() {
  document.getElementById("btnAddNew").addEventListener("click", () => scOpenForm(null));
  document.getElementById("btnEmptyAdd").addEventListener("click", () => scOpenForm(null));
  document.getElementById("btnCloseForm").addEventListener("click", scRequestCloseForm);
  document.getElementById("btnCancelForm").addEventListener("click", scRequestCloseForm);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || document.getElementById("formOverlay").hidden) return;
    if (!document.getElementById("deleteOverlay").hidden) return;
    scRequestCloseForm();
  });
  // Live feedback while filling: clear a field's red outline once it has
  // a value, and keep the tab badges' missing counts current.
  const scFormEl = document.getElementById("spotCheckForm");
  const scLiveCheck = (e) => {
    const el = e.target;
    if (el && el.classList && el.classList.contains("sc-field-error") && String(el.value || "").trim()) {
      el.classList.remove("sc-field-error");
    }
    scUpdateTabBadges();
  };
  scInitNoteToggles();
  scFormEl.addEventListener("input", scLiveCheck);
  scFormEl.addEventListener("change", scLiveCheck);
  document.getElementById("spotCheckForm").addEventListener("submit", scSaveRecord);
  scBindNextOrder();
  // Next (Tab I -> Tab II) never submits the form — see scUpdateSaveButtonMode()
  // for why — so it's handled on click, independent of the submit event.
  document.getElementById("btnSaveForm").addEventListener("click", (e) => {
    if (e.currentTarget.dataset.mode === "next") {
      e.preventDefault();
      scSwitchTab("tab2");
    }
  });

  SC_TAB1_REQUIRED_IDS.forEach((id) => {
    document.getElementById(id).addEventListener("input", scUpdateSaveButtonMode);
    document.getElementById(id).addEventListener("change", scUpdateSaveButtonMode);
  });

  document.getElementById("btnCancelDelete").addEventListener("click", scCloseDeleteConfirm);
  document.getElementById("btnConfirmDelete").addEventListener("click", () => (scDeleteMany ? scConfirmDeleteMany() : scConfirmDelete()));

  const searchInput = document.getElementById("searchInput");
  const searchClearBtn = document.getElementById("searchClear");
  const scUpdateSearchClearVisibility = () => {
    searchClearBtn.style.display = searchInput.value ? "flex" : "none";
  };
  searchInput.addEventListener("input", scDebounce(() => {
    scUpdateSearchClearVisibility();
    scRenderList();
  }, 200));
  searchClearBtn.addEventListener("click", () => {
    searchInput.value = "";
    scUpdateSearchClearVisibility();
    scRenderList();
    searchInput.focus();
  });

  document.getElementById("filterMonth").addEventListener("change", scRenderList);
  document.getElementById("btnScFilterClose").addEventListener("click", () => scSetFilterSheetOpen(false));
  document.getElementById("filterBranch").addEventListener("change", () => {
    scPopulateOfficerOptions(); // re-scope the Officer list to the newly picked Branch
    scRenderList();
  });
  document.getElementById("filterOfficer").addEventListener("change", scRenderList);
  document.getElementById("filterProductType").addEventListener("change", scRenderList);
  // The sheet's Sort takes over from a header sort.
  document.getElementById("sortSelect").addEventListener("change", () => { if (window.SCList) SCList.clearSort(); scRenderList(); });

  const clearAll = () => {
    scClearFilters();
    searchInput.value = "";
    scUpdateSearchClearVisibility();
    scRenderList();
  };
  document.getElementById("btnClearFilter").addEventListener("click", clearAll);
  document.getElementById("btnClearFilterSheet").addEventListener("click", clearAll);

  // Filters open in a bottom sheet; they apply as they change, the
  // sheet's button just closes it (showing how many checks are left).
  document.getElementById("btnScFilterToggle").addEventListener("click", () => scSetFilterSheetOpen(true));
  document.getElementById("btnScFilterDone").addEventListener("click", () => scSetFilterSheetOpen(false));
  document.getElementById("scFilterDim").addEventListener("click", () => scSetFilterSheetOpen(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.getElementById("scFilterPanel").hidden) scSetFilterSheetOpen(false);
  });

  // A chip's ✕ clears just that filter.
  document.getElementById("scChipList").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-chip]");
    if (!chip) return;
    if (chip.dataset.chip === "risk") {
      scRiskOnly = false;
    } else if (chip.dataset.chip.startsWith("col:")) {
      if (window.SCList) SCList.remove(chip.dataset.chip.slice(4));
      return;
    } else {
      document.getElementById(chip.dataset.chip).value = "";
      if (chip.dataset.chip === "filterBranch") scPopulateOfficerOptions();
    }
    scRenderList();
  });

  // Summary tiles double as quick filters.
  document.querySelectorAll("[data-sc-stat]").forEach((tile) => tile.addEventListener("click", () => {
    const kind = tile.dataset.scStat;
    if (kind === "risk") {
      scRiskOnly = !scRiskOnly;
    } else {
      scClearFilters();
      if (kind === "month") document.getElementById("filterMonth").value = scCurrentMonthKey();
    }
    scRenderList();
  }));

  // Missing-required count on each form tab.
  const scForm = document.getElementById("spotCheckForm");
  scForm.addEventListener("input", scUpdateTabBadges);
  scForm.addEventListener("change", scUpdateTabBadges);


  const scMenuToggle = document.getElementById("btnScMenu");
  const scMenuDropdown = document.getElementById("scMenuDropdown");
  if (scMenuToggle && scMenuDropdown) {
    scMenuToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      scMenuDropdown.classList.toggle("show");
    });
    scMenuDropdown.addEventListener("click", (e) => {
      if (e.target.closest("button")) scMenuDropdown.classList.remove("show");
    });
    document.addEventListener("click", (e) => {
      if (!scMenuDropdown.contains(e.target) && e.target !== scMenuToggle) {
        scMenuDropdown.classList.remove("show");
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") scMenuDropdown.classList.remove("show");
    });
  }
  // While checks are picked (long-press), the ⋮ exports cover just those;
  // otherwise the list on screen (owner, 10/12/2026).
  const scMenuRows = () => (window.SCList && SCList.selected && SCList.selected()) || undefined;
  document.getElementById("btnScExportExcel").addEventListener("click", () => scExportExcel(scMenuRows()));
  document.getElementById("btnScExportPdf")?.addEventListener("click", () => scExportPdf(scMenuRows()));
  document.getElementById("btnScExportWordAll")?.addEventListener("click", () => {
    const rows = scMenuRows();
    if (rows && rows.length === 1) {
      // One check: its own .docx, not a one-file zip.
      const b = document.createElement("button");
      b.innerHTML = "<span></span>";
      scExportForm(rows[0], b);
    } else {
      scExportWordBatch(rows);
    }
  });

  scBindAutosuggest("txtOccupationInFile", "lstOccupationInFileSuggest");
  scBindAutosuggest("txtCurrentOccupation", "lstCurrentOccupationSuggest");
  scBindAutosuggest("txtConclusionOther", "lstConclusionOtherSuggest", () => scConclusionSuggestions);
  scBindAutosuggest("cboCollateralType", "lstCollateralTypeSuggest", () => scCollateralTypeSuggestions,
    { showAll: true, toggleId: "btnCollateralTypeList" });

  document.querySelectorAll(".sc-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const leaving1 = btn.dataset.tab === "tab2" && !document.getElementById("tab1").hidden;
      scSwitchTab(btn.dataset.tab);
      if (leaving1) scWarnTab1Missing();
    });
  });

  document.getElementById("cboConclusion").addEventListener("change", (e) => {
    const wrap = document.getElementById("conclusionOtherWrap");
    wrap.hidden = e.target.value !== SC_CONCLUSION_OTHER;
    if (!wrap.hidden) document.getElementById("txtConclusionOther").focus();
  });

  document.getElementById("cboCollateralType").addEventListener("change", scApplyCollateralLock);
  document.getElementById("cboCollateralType").addEventListener("input", scApplyCollateralLock);

  // Editing an existing record and changing the cycle number means this
  // is a different visit — the previously-saved check date no longer
  // applies, so clear it and make the officer pick the date of this visit.
  document.getElementById("cboCycle").addEventListener("change", (e) => {
    if (scEditingCIF && e.target.value !== scOriginalCycle) {
      document.getElementById("txtSpotCheckDate").value = "";
    }
  });

  document.getElementById("txtTerm").addEventListener("blur", (e) => {
    e.target.value = scFormatTerm(e.target.value);
  });
  document.getElementById("txtInterestRate").addEventListener("blur", (e) => {
    e.target.value = scFormatRate(e.target.value);
  });
  document.getElementById("txtLoanSize").addEventListener("blur", (e) => {
    e.target.value = scFormatAmount(e.target.value);
  });
  document.getElementById("txtOutstanding").addEventListener("blur", (e) => {
    e.target.value = scFormatAmount(e.target.value);
  });

  document.getElementById("txtCIF").addEventListener("blur", (e) => {
    const cif = e.target.value.trim();
    if (!cif || scEditingCIF) return;

    const existing = scAllRecords.find((r) => r.k === cif);
    if (existing) {
      scOpenForm(scRecordToObj(existing));
      return;
    }
    scAutofillFromNbcos(cif);
  });

  document.getElementById("scLoanPick").addEventListener("click", (e) => {
    const b = e.target.closest(".sc-loan-opt");
    if (!b || !scLoanPickRows) return;
    const v = scLoanPickRows[Number(b.dataset.loan)];
    if (!v) return;
    document.querySelectorAll("#scLoanPick .sc-loan-opt").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    document.getElementById("scLoanPick").classList.remove("sc-field-error");
    scFillFromNbcos(v);
    scUpdateTabBadges();
  });

  document.getElementById("txtSpotCheckDate").addEventListener("change", (e) => {
    if (!e.target.value) return;
    const card = document.getElementById("cardRepaymentHistory");
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.remove("sc-highlight");
    void card.offsetWidth; // restart the animation if it's already run once
    card.classList.add("sc-highlight");
    setTimeout(() => card.classList.remove("sc-highlight"), 2400);
  });
}

function scUpdateTabBadges() {
  ["tab1", "tab2"].forEach((tabId) => {
    const panel = document.getElementById(tabId);
    const missing = SC_REQUIRED_IDS.filter((id) => {
      const el = document.getElementById(id);
      return el && panel.contains(el) && !String(el.value || "").trim();
    }).length;
    const badge = document.querySelector(`[data-tab-badge="${tabId}"]`);
    if (!badge) return;
    badge.hidden = false;
    badge.classList.toggle("done", missing === 0);
    badge.textContent = missing === 0 ? "✓" : String(missing);
    badge.title = missing === 0 ? "" : scT("spotcheck.tabMissing").replace("{n}", missing);
  });
}

// ---------------------------------------------------------
// Keyboard "Next" order (09/12/2026): Next / Enter in a text box goes to
// the next field in form order — dropdowns included, opening their list —
// and from the end of tab I on to tab II. Phones skip <select> when they
// move focus themselves, so that move is corrected too.
// ---------------------------------------------------------
const SC_TEXT_TYPES = new Set(["text", "number", "search", "tel", "email", "url", ""]);
const scIsTextInput = (el) => !!el && el.tagName === "INPUT" && SC_TEXT_TYPES.has((el.getAttribute("type") || "").toLowerCase());

function scFormFields() {
  return [...document.querySelectorAll("#spotCheckForm input, #spotCheckForm select, #spotCheckForm textarea")]
    .filter((el) => !el.disabled && !el.readOnly && el.type !== "hidden" && !el.closest("[hidden]:not(.sc-tab-panel)"));
}

function scFocusField(el) {
  const panel = el.closest(".sc-tab-panel");
  if (panel && panel.hidden) scSwitchTab(panel.id);
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  if (el.tagName === "SELECT" || el.type === "date") { try { el.showPicker(); } catch (e) { /* iOS: focus shows the picker */ } }
}

// Next from CIF went to Cycle — already 1 for a new check, on a number
// pad with no Next key on iPhone — so Check date was easy to miss
// (owner, 10/12/2026). Next skips fields that come pre-filled.
const SC_NEXT_SKIP_FILLED = new Set(["cboCycle"]);
function scFocusNext(from) {
  const fields = scFormFields();
  let i = fields.indexOf(from) + 1;
  while (fields[i] && SC_NEXT_SKIP_FILLED.has(fields[i].id) && String(fields[i].value || "").trim()) i++;
  const next = fields[i];
  if (next) scFocusField(next);
  else from.blur();   // last field: close the keyboard
}

function scBindNextOrder() {
  const form = document.getElementById("spotCheckForm");
  let lastPointer = 0, lastTab = 0, prev = null;
  document.addEventListener("pointerdown", () => { lastPointer = Date.now(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Tab") lastTab = Date.now(); }, true);

  form.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.defaultPrevented || e.isComposing) return;
    if (e.target.tagName !== "INPUT") return;      // textarea: Enter is a new line
    e.preventDefault();                            // never submit the form from Enter
    scFocusNext(e.target);
  });

  form.addEventListener("focusin", (e) => {
    const from = prev;
    prev = e.target;
    if (!scIsTextInput(from) || Date.now() - lastPointer < 400 || Date.now() - lastTab < 400) return;
    // A forward move that jumped over a dropdown = the phone's own Next key.
    const fields = scFormFields();
    const i = fields.indexOf(from), j = fields.indexOf(e.target);
    if (i < 0 || j <= i + 1) return;
    if (fields.slice(i + 1, j).some((el) => el.tagName === "SELECT" || el.type === "date")) scFocusNext(from);
  });

  // Picking a value in a dropdown moves on to the next field, so the
  // whole form can be filled in order. (Only a person's pick fires
  // "change"; values the code sets don't.)
  // Desktop arrow keys on a closed dropdown fire "change" per key press —
  // those don't move on.
  let lastArrow = 0;
  form.addEventListener("keydown", (e) => {
    if (e.target.tagName === "SELECT" && /^Arrow|^Home$|^End$|^Page/.test(e.key)) lastArrow = Date.now();
  });
  form.addEventListener("change", (e) => {
    if (e.target.tagName !== "SELECT" || !e.target.value || Date.now() - lastArrow < 400) return;
    scFocusNext(e.target);
  });

  // Keyboards label the Enter key "Next" (tab II ends with a textarea).
  form.querySelectorAll("input").forEach((el) => el.setAttribute("enterkeyhint", "next"));
}

// Moving on to tab II with tab I gaps (e.g. Check date): say which, now,
// not only at Save (owner, 10/12/2026). Only once the CIF is in.
function scWarnTab1Missing() {
  if (!document.getElementById("txtCIF").value.trim()) return;
  const missing = SC_TAB1_REQUIRED_IDS.filter((id) => !document.getElementById(id).value.trim());
  if (!missing.length) return;
  const names = missing.map((id) => {
    // Both status selects are labelled «ស្ថានភាព»: name them by their section.
    const leg = id.startsWith("cbo") && id !== "cboCycle" && document.getElementById(id).closest("fieldset")?.querySelector("legend");
    const lab = leg || document.querySelector(`label[for="${id}"] [data-i18n], label[for="${id}"]`);
    return lab ? lab.textContent.replace("*", "").replace(/^\S+\s*-\s*/, "").trim() : id;
  });
  scNotify(scT("spotcheck.form.tab1Missing", { list: names.join(", ") }), "warning");
}

function scSwitchTab(tabId) {
  document.querySelectorAll(".sc-tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });
  document.querySelectorAll(".sc-tab-panel").forEach((panel) => {
    panel.hidden = panel.id !== tabId;
  });
  scUpdateSaveButtonMode();
  scUpdateTabBadges();
}

// Tab I complete + still viewing Tab I -> button becomes "បន្ទាប់" (Next),
// which just advances to Tab II instead of submitting. Anywhere else,
// it's the real Save/Edit button.
//
// The Next step also switches the button's own type to "button" (not
// "submit") — some browsers/webviews don't reliably exclude required
// fields inside a hidden="" tab panel from native constraint validation
// before the submit event fires, which silently blocks the click with
// no visible error. type="button" sidesteps native form submission
// (and its validation) entirely for this step; only the real Save/Edit
// step (type="submit") goes through scSaveRecord()'s own scValidateForm().
function scUpdateSaveButtonMode() {
  const btn = document.getElementById("btnSaveForm");
  const onTab1 = !document.getElementById("tab1").hidden;
  const tab1Complete = SC_TAB1_REQUIRED_IDS.every((id) => document.getElementById(id).value.trim());

  if (onTab1 && tab1Complete) {
    btn.textContent = scT("spotcheck.btnNext");
    btn.dataset.mode = "next";
    btn.type = "button";
  } else {
    btn.textContent = scT(scEditingCIF ? "spotcheck.btnUpdate" : "spotcheck.btnSave");
    btn.dataset.mode = "save";
    btn.type = "submit";
  }
}

// ---------------------------------------------------------
// Helpers
// ---------------------------------------------------------
function scAuthHeaders() {
  return scToken ? { Authorization: `Bearer ${scToken}` } : {};
}

function scGetCurrentUser() {
  try {
    const user = JSON.parse(
      localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}"
    );
    return user.fullname || user.username || "";
  } catch {
    return "";
  }
}

function scEscapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function scDebounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function scParseDateFlexible(str) {
  if (!str) return null;
  const d = new Date(str);
  return isNaN(d) ? null : d;
}

const SC_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

// Native <input type="date"> value ("yyyy-mm-dd") -> stored "dd-mmm-yyyy".
// Stores the FULL year (not 2-digit) — a 2-digit year is inherently
// ambiguous for any date more than ~40-50 years from today, which is
// exactly what caused 2032 to round-trip back as 1932.
function scIsoToStored(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return "";
  const dd = String(d).padStart(2, "0");
  return `${dd}-${SC_MONTHS[m - 1]}-${y}`;
}

// Stored "dd-mmm-yy", a bare Excel serial date number (e.g. "46177" —
// real data synced from the Excel sheet where date cells came through
// as raw numbers), or already-ISO -> "yyyy-mm-dd" for the date input.
function scStoredToIso(stored) {
  if (!stored) return "";
  const trimmed = stored.trim();

  const dmy = /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/.exec(trimmed);
  if (dmy) {
    const dd = String(parseInt(dmy[1], 10)).padStart(2, "0");
    const monthIdx = SC_MONTHS.findIndex((mo) => mo.toLowerCase() === dmy[2].toLowerCase());
    if (monthIdx === -1) return "";
    const mm = String(monthIdx + 1).padStart(2, "0");
    let yy = dmy[3];
    if (yy.length === 2) yy = (Number(yy) < 70 ? "20" : "19") + yy;
    return `${yy}-${mm}-${dd}`;
  }

  // Bare Excel serial number (no letters/dashes) — e.g. "46177".
  // Excel epoch is Dec 30 1899; serials in a sane date range (roughly
  // 1970-2100) are 5-6 digits, well outside a plausible 4-digit year,
  // so this check won't collide with real ISO years.
  if (/^\d{5,6}$/.test(trimmed)) {
    const serial = Number(trimmed);
    const d = new Date((serial - 25569) * 86400 * 1000);
    const year = d.getUTCFullYear();
    // Guard against genuinely bad stored data (e.g. a stray small serial
    // like "11962" -> 1932) that would otherwise render as a convincing
    // but wrong date. Leave it blank instead so it's obviously missing.
    if (!isNaN(d) && year >= 1990 && year <= 2060) {
      return `${year}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    }
    console.warn(`Ignoring implausible stored date serial "${trimmed}" (would resolve to ${year})`);
    return "";
  }

  // Already ISO (yyyy-mm-dd) or something Date() can parse
  const d = scParseDateFlexible(trimmed);
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Normalizes ANY stored date representation (proper "dd-mmm-yyyy", a bare
// Excel serial number from data synced from the Excel sheet — e.g.
// "46326" — or already-ISO) into the canonical "dd-mmm-yyyy" display
// format, by round-tripping through scStoredToIso()/scIsoToStored(), the
// same conversion the edit form already uses for its date inputs. Without
// this, a record whose date came through as a raw serial shows that
// serial number as-is in the list/card/export instead of a real date.
// Falls back to the raw stored string (or "—") only if it truly can't be
// parsed as a date.
function scDisplayDate(stored) {
  if (!stored) return "—";
  const iso = scStoredToIso(stored);
  return iso ? scIsoToStored(iso) : stored;
}

// "36" -> "36ខែ" — only appends the suffix if the value is a bare number
function scFormatTerm(val) {
  const trimmed = (val || "").trim();
  if (/^\d+$/.test(trimmed)) return `${trimmed}ខែ`;
  return trimmed;
}

// "18" -> "18%ក្នុងមួយឆ្នាំ" — only appends the suffix if the value is a bare number
function scFormatRate(val) {
  const trimmed = (val || "").trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return `${trimmed}%ក្នុងមួយឆ្នាំ`;
  return trimmed;
}

// "108000000" or an already-formatted "108,000,000.00" -> "108,000,000.00"
// (#,##0.00) — Loan Size / Outstanding display format. Strips existing
// commas first so re-formatting an already-formatted value on a second
// blur is a no-op rather than compounding. Non-numeric input (empty,
// partially typed) is left as-is rather than forced to "0.00".
function scFormatAmount(val) {
  const cleaned = String(val || "").replace(/,/g, "").trim();
  if (!cleaned || isNaN(Number(cleaned))) return val || "";
  return Number(cleaned).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Reverses scFormatAmount() for storage — the DB keeps these as plain
// numeric strings (no thousand separators), same shape as the existing
// data, so only the on-screen display is formatted.
function scUnformatAmount(val) {
  return String(val || "").replace(/,/g, "").trim();
}

function scFormatTimestamp(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  // dd-Mon-yyyy HH:mm, like every other date in Spot Check.
  const p2 = (n) => String(n).padStart(2, "0");
  const mon = d.toLocaleString("en-GB", { month: "short" });
  return `${p2(d.getDate())}-${mon}-${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
