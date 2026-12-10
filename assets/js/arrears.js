// ========================================
// Daily Arrears — ArreasT24ByCO web port
// Reads from GET /api/arreast24byco/rows (paginated, 41 cols/row,
// same collection the VBA Download/Upload buttons already sync).
// Reason Arrear (filled on Work to complete, which a tap on a loan
// opens) reads/writes via /api/reasonarrear/* keyed
// on the row's Concate value (AG) — see COL.CONCATE below and the
// note in the HTML/plan message for why, not raw CIF.
// ========================================

// ========================================
// COLUMN MAP
// values[] index -> field, per the confirmed header row (B is
// the sheet's own row-number column and is NOT part of values[]
// — values[] starts at C = "Loan Number").
// ========================================
const COL = {
    LOAN_NUMBER: 0,
    CUSTOMER: 1,
    LOCATION: 2,
    DIS_DATE: 3,
    PRN_OS: 4,
    INT_OS: 5,
    PRN_DUE: 6,
    INT_DUE: 7,
    PENALTY: 8,
    ARREAS: 9,
    DAY: 10,
    BALANCE: 11,
    ACCOUNT_LOAN: 12,
    TELL: 13,
    CIF: 14,
    OCCU: 15,
    MINISTRY: 16,
    PROMISE_STATUS_1: 17,   // T — legacy/secondary, shown read-only if ever needed
    BRANCH: 18,
    CO_ID: 19,
    CO_RESPONSE: 20,
    CCY: 21,
    OS_USD: 22,
    OS_CLASSIFY: 23,
    TEAM_LEADER: 24,
    ACC_PAYROLL: 25,
    CIF_COBORROWER: 26,
    BLOCKING: 27,
    CLASS: 28,
    PD: 29,
    CONCATE: 30,            // AG — used as the Reason Arrear key (see note above)
    PRODUCT: 31,
    PROMISE_STATUS: 32,     // AI — the LIVE promise status (matches the M4 filter field)
    AJ_REASON: 33,          // មុខរបរ
    AK_SOLUTION: 34,        // មូលហេតុ/ដំណោះស្រាយ
    AL_FOLLOWUP: 35,        // ថ្ងៃសន្យាសង
    USER: 36,
    DATE_BACKUP: 37,
    REPORT_DATE: 38,
    COLLATERAL_TYPE: 39,
    TOTAL_BALANCE: 40
};

const t = (key) => (window.CMI18n ? CMI18n.t(key) : key);

const DIGITAL_PRODUCTS = [
    "Advance Salary Loan",
    "By Now Pay Later",
    "Payroll Loan",
    "Loan against Term Deposit"
];

// ========================================
// TOKEN + ELEMENTS
// ========================================

const arrearsToken =
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

// ========================================
// SCOPE MODE (Viewer_Staff "All" vs "My Own")
// Mirrors the Excel VBA Download_ArreasT24ByCO /
// Download_ArreasT24ByCO_Own choice: "" (default) asks the backend
// for the original column-W/fullname-scoped view, "own" asks for the
// column-V/username-scoped view. Set once at page load (see the
// PAGE READY IIFE at the bottom of this file) and read by every
// arreast24byco fetch below.
// ========================================
let arrearsScopeMode = "";

const tbodyArrears = document.getElementById("tbodyArrears");
const summaryLD = document.getElementById("sumLD");
const summaryOS = document.getElementById("sumOS");
const summaryCIF = document.getElementById("sumCIF");
const summarySplit = document.getElementById("sumSplit");
const lastUploadAtEl = document.getElementById("lastUploadAt");
const lastUploadByEl = document.getElementById("lastUploadBy");

const filterEls = {
    branch: document.getElementById("fBranch"),
    officerResponse: document.getElementById("fOfficerResponse"),
    officerOwner: document.getElementById("fOfficerOwner"),
    teamLeader: document.getElementById("fTeamLeader"),
    currency: document.getElementById("fCurrency"),
    osClassify: document.getElementById("fOsClassify"),
    class: document.getElementById("fClass"),
    pd: document.getElementById("fPD"),
    occupation: document.getElementById("fOccupation"),
    productType: document.getElementById("fProductType"),
    keyword: document.getElementById("fKeyword"),
    promiseStatus: document.getElementById("fPromiseStatus")
};

// Every filter <select> picks several values (multi-select.js); none = All.
Object.values(filterEls).forEach(el => { if (el && el.tagName === "SELECT") MultiSelect.enhance(el); });

// The values picked in a filter ([] = All).
function filterVals(key) {
    const el = filterEls[key];
    if (!el) return [];
    if (el.tagName === "SELECT") return MultiSelect.values(el);
    const v = el.value.trim();
    return v ? [v] : [];
}

// A row passes a multi-value filter when nothing is picked or any pick matches.
const anyOf = (vals, test) => !vals.length || vals.some(test);

let allRows = [];        // every row, parsed to objects, unfiltered
let arrearsUnsortedRows = []; // post-filter order, never reordered by sort — what "default" restores
let currentRows = [];    // whatever's currently displayed (post-filter, post-sort)
let arrearsBaseRows = []; // the page filters applied, before the column filters (their value lists)
let selectedRow = null;  // the loan last opened in Work to complete (highlighted)

// ========================================
// COLUMN SORT
// Every column header cycles through 3 states: ascending -> descending
// -> default (the filtered-but-unsorted order, i.e. allRows' own order)
// -> ascending again. arrearsUnsortedRows is never reordered — sorting
// always derives a fresh copy from it — so "default" has an intact
// original order to go back to, and every other consumer (record
// navigation, surgical row updates, infinite-scroll batching) keeps
// working exactly as it does today: they all just walk currentRows,
// whatever order it currently holds, and none of them mutate it in
// place (currentRows is only ever reassigned wholesale, never pushed/
// spliced into).
// ========================================
// Remembered per device ("arr_sort_ld"), shared by the LD table header
// and the card-view Sort sheet.
function loadSortState(storageKey) {
    try {
        const v = JSON.parse(localStorage.getItem(storageKey) || "null");
        if (v && typeof v.key === "string" && (v.dir === 1 || v.dir === -1)) return { key: v.key, type: v.type || "text", dir: v.dir };
    } catch (e) {}
    return { key: null, type: null, dir: 1 };
}
let arrearsSortState = loadSortState("arr_sort_ld");

function arrearsCompareForSort(a, b, type) {
    const blank = v => v === "" || v == null;
    // Class: by severity (blank, Normal, Special Mention, Sub Standard,
    // Doubtful, Loss), not A-Z.
    if (type === "class") {
        const rank = v => (blank(v) ? 0 : (CLASS_RANK[String(v).trim()] || 1));
        return rank(a) - rank(b);
    }
    if (type === "number") {
        const na = blank(a) ? -Infinity : parseFloat(String(a).replace(/,/g, ""));
        const nb = blank(b) ? -Infinity : parseFloat(String(b).replace(/,/g, ""));
        return (isNaN(na) ? -Infinity : na) - (isNaN(nb) ? -Infinity : nb);
    }
    if (type === "date") {
        const da = blank(a) ? null : parseFlexibleDate(a);
        const db = blank(b) ? null : parseFlexibleDate(b);
        const ta = da ? da.getTime() : -Infinity;
        const tb = db ? db.getTime() : -Infinity;
        return ta - tb;
    }
    const sa = blank(a) ? "" : String(a).toLowerCase();
    const sb = blank(b) ? "" : String(b).toLowerCase();
    return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function applyArrearsSort(rows) {
    if (!arrearsSortState.key) return rows.slice();
    const { key, dir, type } = arrearsSortState;
    return rows.slice().sort((a, b) => dir * arrearsCompareForSort(a[key], b[key], type));
}

document.getElementById("arrearsHeadRow")?.addEventListener("click", (e) => {
    if (e.target.closest(".arr-colf-btn")) return; // its filter, not a sort
    const th = e.target.closest("th[data-sort-key]");
    if (!th) return;

    const key = th.dataset.sortKey;
    const type = th.dataset.sortType || "text";
    if (arrearsSortState.key !== key) setLdSort({ key, type, dir: 1 });
    else if (arrearsSortState.dir === 1) setLdSort({ key, type, dir: -1 });
    else setLdSort(null);
});

// ▲ / ▼ on whichever header matches the state (the card Sort sheet can
// set a key the table has no column for, e.g. OS (USD) — then none).
function syncSortHeader(headRowId, state) {
    document.querySelectorAll(`#${headRowId} th[data-sort-key]`).forEach(h => {
        h.classList.remove("arrears-sort-asc", "arrears-sort-desc");
        if (state.key && h.dataset.sortKey === state.key) {
            h.classList.add(state.dir === 1 ? "arrears-sort-asc" : "arrears-sort-desc");
        }
    });
}

function setLdSort(state) {
    arrearsSortState = state || { key: null, type: null, dir: 1 };
    try {
        if (arrearsSortState.key) localStorage.setItem("arr_sort_ld", JSON.stringify(arrearsSortState));
        else localStorage.removeItem("arr_sort_ld");
    } catch (e) {}
    syncSortHeader("arrearsHeadRow", arrearsSortState);
    currentRows = applyArrearsSort(arrearsUnsortedRows);
    renderTable(currentRows);
    updateSortUi();
}

// ========================================
// DISTINCT VALUE HELPERS
// ========================================

function distinctSorted(rows, field) {
    const set = new Set();
    rows.forEach(r => {
        const v = (r[field] || "").trim();
        if (v) set.add(v);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function setSelectOptions(selectEl, values, { keepFirstN = 1 } = {}) {
    // keeps the first N existing <option> elements (e.g. "All", or
    // "All"+"Digital Products"+"Non-Digital Products") and replaces
    // everything after that with fresh options built from `values`
    const kept = Array.from(selectEl.options).slice(0, keepFirstN);
    const currentValues = MultiSelect.values(selectEl);

    selectEl.innerHTML = "";
    kept.forEach(opt => selectEl.appendChild(opt));

    values.forEach(v => {
        const opt = document.createElement("option");
        opt.value = v;
        opt.textContent = v;
        selectEl.appendChild(opt);
    });

    // keep the picks that are still options; none left = "All"
    MultiSelect.setValues(selectEl, currentValues);
}

// ========================================
// POPULATE ALL FILTER DROPDOWNS FROM REAL DATA
// Called once after every fetch, since the underlying data can
// change between refreshes.
// ========================================

function populateFilterOptions() {
    setSelectOptions(filterEls.branch, distinctSorted(allRows, "branch"), { keepFirstN: 1 });
    setSelectOptions(filterEls.teamLeader, distinctSorted(allRows, "teamLeader"), { keepFirstN: 1 });
    setSelectOptions(filterEls.osClassify, distinctSorted(allRows, "osClassify"), { keepFirstN: 1 });
    setSelectOptions(filterEls.occupation, distinctSorted(allRows, "occu"), { keepFirstN: 1 });

    // Product Type keeps "All" + "Digital Products" + "Non-Digital Products",
    // then appends every individual product name found in the data.
    setSelectOptions(filterEls.productType, distinctSorted(allRows, "product"), { keepFirstN: 3 });

    populateOfficerOptions();
}

// Officer Response / Officer Owner — scoped to whichever Branch is
// currently selected (or all rows if Branch = "All"), per the
// cascading behavior requested: pick a Branch, the two Officer
// dropdowns narrow to only officers who actually appear under it.
function populateOfficerOptions() {
    const branches = filterVals("branch");
    const scoped = branches.length
        ? allRows.filter(r => branches.includes(r.branch))
        : allRows;

    setSelectOptions(filterEls.officerResponse, distinctSorted(scoped, "coResponse"), { keepFirstN: 1 });
    setSelectOptions(filterEls.officerOwner, distinctSorted(scoped, "coId"), { keepFirstN: 1 });
}

filterEls.branch.addEventListener("change", () => {
    runWithLoading(() => {
        populateOfficerOptions();
        applyFilters();
    });
});

// ========================================
// MESSAGE HELPER
// ========================================

// Same toast as the rest of the app (toast.js). There is no global
// showToast(), so the old check always fell through to alert().
function notify(message, type = "info") {
    if (typeof CMToast !== "undefined" && CMToast.show) {
        CMToast.show({ type, title: message, message: "", duration: 3000 });
    } else {
        alert(message);
    }
}

function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    // textContent->innerHTML escapes & < > but not quotes — this also feeds
    // quoted HTML attributes (data-ldcif, option value) elsewhere in this
    // file, so those need escaping too.
    return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// ========================================
// RAW-ROW CACHE (sessionStorage, short TTL)
// This page previously re-downloaded the ENTIRE table (up to 15000
// rows x 41 columns) on every single page load/reload with zero
// caching — refreshArrears() runs unconditionally once at script
// load, so every visit paid for a full bulk fetch. Since this data
// only actually changes when someone runs the Excel
// Upload_ArreasT24ByCO sync (not continuously), a short TTL cache
// eliminates most of that redundant traffic without ever showing
// stale-by-more-than-a-few-minutes data. The per-row "Reason Arrear"
// fields (promise status, follow-up notes) are NOT part of this cache
// — refreshArrears() always re-fetches those live via the separate
// fetchReasonArrearData() overlay below, cache or no cache, so a
// cache hit here never shows stale promise/follow-up status.
//
// Caches the compact raw `values` arrays (pre-parseRow), not the
// fully-keyed parsed objects — much smaller when JSON-stringified.
// Size-checked before writing and wrapped in try/catch: sessionStorage
// has a small quota (~5-10MB), so on an unusually large table this
// silently skips caching rather than throwing QuotaExceededError and
// breaking the page — a cache miss is safe, a crash isn't.
// ========================================
const ARREARS_CACHE_KEY = "arrears_raw_rows_cache_v1";
const ARREARS_CACHE_TTL_MS = 3 * 60 * 1000;
const ARREARS_CACHE_MAX_BYTES = 4 * 1024 * 1024; // stay well under sessionStorage's quota

// Keyed per scope mode — "All" and "My Own" return different row sets
// for the same account, so a cache hit under one mode must never be
// served back for the other.
function arrearsCacheKey(mode) {
    return ARREARS_CACHE_KEY + (mode === "own" ? "_own" : "");
}

function readArrearsRowsCache(mode, maxAgeMs = ARREARS_CACHE_TTL_MS) {
    try {
        const raw = sessionStorage.getItem(arrearsCacheKey(mode));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.rows)) return null;
        if (Date.now() - parsed.fetchedAt > maxAgeMs) return null;
        return parsed.rows;
    } catch (e) {
        return null;
    }
}

function writeArrearsRowsCache(mode, valuesArrays) {
    try {
        const payload = JSON.stringify({ fetchedAt: Date.now(), rows: valuesArrays });
        if (payload.length > ARREARS_CACHE_MAX_BYTES) {
            console.warn(`[arrears cache] ${(payload.length / 1024 / 1024).toFixed(1)}MB exceeds the cache cap — skipping cache, every load will hit the network`);
            return;
        }
        sessionStorage.setItem(arrearsCacheKey(mode), payload);
    } catch (e) {
        // Quota exceeded or storage unavailable (private browsing, etc.) —
        // caching is an optimization, not a requirement, so just skip it.
        console.warn("[arrears cache] could not write cache (non-fatal):", e.message);
    }
}

// ========================================
// FETCH ALL ROWS (paginated — server caps at 1000/request,
// sheet can hold up to 15000 rows, so we loop until a page
// comes back short of the limit)
// ========================================

async function fetchAllArrearsRows() {
    // Coming back from Work to complete, the rows loaded before going
    // there are still good (they only change on an ArreasT24ByCO upload).
    const cached = readArrearsRowsCache(arrearsScopeMode, arrearsReturn ? ARREARS_RETURN_MAX_MS : ARREARS_CACHE_TTL_MS);
    if (cached) {
        console.log(`[arrears cache] using cached rows (${cached.length} rows) — skipped the network fetch`);
        return cached.map(parseRow);
    }

    const limit = 1000;
    const BATCH_SIZE = 5; // fetch this many pages concurrently before checking if more exist
    let startRow = 6; // matches the sheet's own data start row
    let all = [];
    let reachedEnd = false;

    const scopeQuery = arrearsScopeMode === "own" ? "&scope=own" : "";

    // Loading-overlay progress: rows received vs. how many this scope
    // had last time (this device), so the % tracks real pages.
    const countKey = `cm_arrears_rows:${arrearsScopeMode}`;
    let expected = 0;
    try { expected = Number(localStorage.getItem(countKey)) || 0; } catch (e) {}
    let received = 0;
    const reportProgress = n => {
        received += n;
        if (typeof setAppLoadingProgress !== "function") return;
        const total = Math.max(expected, received + limit);
        const rowsWord = (localStorage.getItem("cm_language") === "en") ? "rows" : "ជួរ";
        setAppLoadingProgress(received / total * 95, `${received.toLocaleString()} / ~${total.toLocaleString()} ${rowsWord}`);
    };

    // Previously this awaited one page at a time — for ~4000 rows
    // that's 4-5 full sequential round-trips. Since the server
    // already handles startRow going past the actual data gracefully
    // (returns a short/empty page — that's how "reached the end" was
    // always detected), it's safe to speculatively fire several pages
    // at once and only pay for extra latency once every BATCH_SIZE
    // pages, instead of on every single page.
    while (!reachedEnd) {
        const batchRequests = [];
        for (let i = 0; i < BATCH_SIZE; i++) {
            const thisStartRow = startRow + i * limit;
            const url = `${API.BASE_URL}/api/arreast24byco/rows?startRow=${thisStartRow}&limit=${limit}&cols=41${scopeQuery}`;
            batchRequests.push(
                fetch(url, { headers: { Authorization: `Bearer ${arrearsToken}` } })
                    .then(res => {
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        return res.json();
                    })
                    .then(data => {
                        reportProgress((data && data.rows && data.rows.length) || 0);
                        return data;
                    })
            );
        }

        const results = await Promise.all(batchRequests);

        for (const data of results) {
            if (!data.ok) throw new Error(data.message || "Failed to load arrears data.");
            const rows = data.rows || [];
            all = all.concat(rows);
            if (rows.length < limit) {
                reachedEnd = true;
                break; // any pages later in this same batch would just be empty — no need to keep counting
            }
        }

        startRow += BATCH_SIZE * limit;
    }

    try { localStorage.setItem(countKey, String(all.length)); } catch (e) {}
    const valuesArrays = all.map(r => r.values || []);
    writeArrearsRowsCache(arrearsScopeMode, valuesArrays);
    return valuesArrays.map(parseRow);
}

function parseRow(values) {
    const row = parseRowFields(values);
    setReasonParts(row);
    return row;
}

function parseRowFields(values) {
    const get = i => (values[i] ?? "").toString().trim();
    return {
        loanNumber: get(COL.LOAN_NUMBER),
        customer: get(COL.CUSTOMER),
        location: get(COL.LOCATION),
        disDate: get(COL.DIS_DATE),
        prnOS: get(COL.PRN_OS),
        intOS: get(COL.INT_OS),
        prnDue: get(COL.PRN_DUE),
        intDue: get(COL.INT_DUE),
        penalty: get(COL.PENALTY),
        arreas: get(COL.ARREAS),
        day: get(COL.DAY),
        balance: get(COL.BALANCE),
        accountLoan: get(COL.ACCOUNT_LOAN),
        tell: get(COL.TELL),
        cif: get(COL.CIF),
        occu: get(COL.OCCU),
        ministry: get(COL.MINISTRY),
        promiseStatus: get(COL.PROMISE_STATUS),
        branch: get(COL.BRANCH),
        coId: get(COL.CO_ID),
        coResponse: get(COL.CO_RESPONSE),
        ccy: get(COL.CCY),
        osUsd: get(COL.OS_USD),
        osClassify: get(COL.OS_CLASSIFY),
        teamLeader: get(COL.TEAM_LEADER),
        cifCoborrower: get(COL.CIF_COBORROWER),
        class: get(COL.CLASS),
        pd: get(COL.PD),
        concate: get(COL.CONCATE),
        product: get(COL.PRODUCT),
        ajReason: get(COL.AJ_REASON),
        akSolution: get(COL.AK_SOLUTION),
        alFollowup: get(COL.AL_FOLLOWUP),
        user: get(COL.USER),
        dateBackup: get(COL.DATE_BACKUP)
    };
}

// ========================================
// FILTERING — mirrors Worksheet_Change's AutoFilter logic
// ========================================

function containsMatch(value, query) {
    if (!query) return true;
    return value.toLowerCase().includes(query.toLowerCase());
}

function exactMatch(value, query) {
    if (!query) return true;
    return value.trim().toLowerCase() === query.trim().toLowerCase();
}

function classMatch(value, filterValue) {
    if (!filterValue) return true;
    if (filterValue === "Normal_to_SpecialMention") {
        return value === "Normal" || value === "Special Mention";
    }
    if (filterValue === "SubStandard_to_Loss") {
        return ["Sub Standard", "Sub-Standard", "Doubtful", "Loss"].includes(value);
    }
    return value === filterValue;
}

function productMatch(value, filterValue) {
    if (!filterValue) return true;
    if (filterValue === "Digital Products") {
        return DIGITAL_PRODUCTS.includes(value);
    }
    if (filterValue === "Non-Digital Products") {
        return !DIGITAL_PRODUCTS.includes(value);
    }
    return value === filterValue;
}

// "មិនទាន់សន្យា" (not yet promised) isn't a value that appears in the
// Promise Status column itself — it means the AK (មូលហេតុ/ដំណោះស្រាយ)
// solution field is still blank, i.e. no follow-up has been logged yet.
function promiseStatusMatch(row, filterValue) {
    if (!filterValue) return true;
    if (filterValue === "មិនទាន់សន្យា") {
        return !row.akSolution;
    }
    return containsMatch(row.promiseStatus, filterValue);
}

// ========================================
// REMINDER FOCUS
// Opened from an Officer Reminder's detail page (pages/notifications/
// detail.html) with ?focus=unfilled|expired|outarea&co=<name>&coId=<id>:
// show only that officer's clients the reminder counted — the same
// rules as CM-backend lib/officer-reminders.js:
//   unfilled  CO (col W, by name) · has a CIF · no Solution (AK)
//   expired   CO (col W, by name) · promise date before today
//   outarea   still NoCoRespone · current CO (col V, by ID)
// On top of the normal filters; the banner's x clears it.
// ========================================
const reminderFocus = (() => {
    const p = new URLSearchParams(location.search);
    const kind = p.get("focus");
    if (!["unfilled", "expired", "outarea"].includes(kind)) return null;
    return { kind, co: p.get("co") || "", coId: p.get("coId") || "" };
})();
let reminderFocusOn = !!reminderFocus;

function focusNameKey(v) {
    return String(v || "").trim().toUpperCase().replace(/\s+/g, " ");
}

function focusIdKey(v) {
    return String(v || "").trim().toLowerCase().replace(/^0+/, "");
}

function reminderFocusMatch(row) {
    if (!reminderFocusOn) return true;
    const f = reminderFocus;
    const noCo = String(row.coResponse || "").toLowerCase().includes("nocorespone");
    if (f.kind === "outarea") {
        return noCo && !!row.concate && focusIdKey(row.coId) === focusIdKey(f.coId);
    }
    if (noCo || focusNameKey(row.coResponse) !== focusNameKey(f.co)) return false;
    if (f.kind === "unfilled") return !!String(row.cif || "").trim() && !String(row.akSolution || "").trim();
    return String(row.promiseStatus || "").startsWith("Expired");
}

function renderReminderFocusBanner(count) {
    let bar = document.getElementById("arrFocusBar");
    if (!reminderFocusOn) {
        bar?.remove();
        return;
    }
    if (!bar) {
        bar = document.createElement("div");
        bar.id = "arrFocusBar";
        bar.className = "arr-focus-bar";
        document.querySelector(".page-container")?.prepend(bar);
    }
    const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
    const ico = `<span class="ui-ico ui-ico-${{ unfilled: "edit", expired: "clock", outarea: "pin" }[reminderFocus.kind]}" aria-hidden="true"></span>`;
    const who = reminderFocus.kind === "outarea"
        ? `${reminderFocus.co || reminderFocus.coId} (${reminderFocus.coId})`
        : reminderFocus.co;
    bar.innerHTML = `
        <span class="arr-focus-ico">${ico}</span>
        <span class="arr-focus-text">
            <b>${escapeFocus(t(`arrears.focus.${reminderFocus.kind}`))}</b>
            <small>${escapeFocus(who)} · ${escapeFocus(t("arrears.focus.count", { n: count }))}</small>
        </span>
        <button type="button" class="arr-focus-clear" aria-label="${escapeFocus(t("arrears.focus.clear"))}">✕</button>`;
    bar.querySelector(".arr-focus-clear").onclick = () => {
        reminderFocusOn = false;
        try { history.replaceState(null, "", location.pathname); } catch (e) {}
        applyFilters();
    };
}

function escapeFocus(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function applyFilters() {
    // Each select filter holds 0..n values (any of them matches).
    const f = {
        branch: filterVals("branch"),
        officerResponse: filterVals("officerResponse"),
        officerOwner: filterVals("officerOwner"),
        teamLeader: filterVals("teamLeader"),
        currency: filterVals("currency"),
        osClassify: filterVals("osClassify"),
        classVal: filterVals("class"),
        pd: filterVals("pd"),
        occupation: filterVals("occupation"),
        productType: filterVals("productType"),
        keyword: filterEls.keyword.value.trim(),
        promiseStatus: filterVals("promiseStatus")
    };

    arrearsBaseRows = allRows.filter(row => {
        return anyOf(f.branch, v => containsMatch(row.branch, v))
            && anyOf(f.officerResponse, v => containsMatch(row.coResponse, v))
            && anyOf(f.officerOwner, v => exactMatch(row.coId, v))
            && anyOf(f.teamLeader, v => exactMatch(row.teamLeader, v))
            && anyOf(f.currency, v => exactMatch(row.ccy, v))
            && anyOf(f.osClassify, v => exactMatch(row.osClassify, v))
            && anyOf(f.classVal, v => classMatch(row.class, v))
            && anyOf(f.pd, v => exactMatch(row.pd, v))
            && anyOf(f.occupation, v => exactMatch(row.occu, v))
            && anyOf(f.productType, v => productMatch(row.product, v))
            && (containsMatch(row.customer, f.keyword)
                || containsMatch(row.loanNumber, f.keyword)
                || containsMatch(row.cif, f.keyword))
            && anyOf(f.promiseStatus, v => promiseStatusMatch(row, v))
            && reminderFocusMatch(row);
    });
    // Excel-style column filters (arrears-colfilter.js).
    arrearsUnsortedRows = window.ArrColFilter
        ? arrearsBaseRows.filter(row => ArrColFilter.match(row))
        : arrearsBaseRows;

    currentRows = applyArrearsSort(arrearsUnsortedRows);
    renderTable(currentRows);
    renderSummary(currentRows);
    renderReminderFocusBanner(currentRows.length);
    updateFilterUi();
}

// Show the search box's x button only while it has text.
const btnClearKeyword = document.getElementById("btnClearKeyword");
function syncKeywordClearButton() {
    if (btnClearKeyword) btnClearKeyword.hidden = !filterEls.keyword.value;
}
filterEls.keyword.addEventListener("input", syncKeywordClearButton);
btnClearKeyword?.addEventListener("click", () => {
    filterEls.keyword.value = "";
    filterEls.keyword.dispatchEvent(new Event("input"));
    filterEls.keyword.focus();
});

function clearFilters() {
    Object.values(filterEls).forEach(el => {
        if (el.tagName === "SELECT") MultiSelect.setValues(el, []);
        else el.value = "";
    });
    syncKeywordClearButton();
    populateOfficerOptions();
    window.ArrColFilter?.clear();
    applyFilters();
}

// ========================================
// LOADING WRAPPER
// Filtering + re-rendering ~2871 rows is synchronous JS, which can
// block the main thread just long enough to feel like a freeze on
// slower phones. showAppLoading() alone wouldn't actually appear
// on screen before that work runs (same synchronous call stack —
// the browser never gets a chance to paint), so this shows the
// loading state, then defers the real work one tick via setTimeout
// so the browser paints first, then hides loading once done.
// ========================================

function runWithLoading(fn, message = "សូមរង់ចាំ...") {
    if (typeof showAppLoading === "function") {
        showAppLoading(message);
    }
    setTimeout(() => {
        try {
            fn();
        } finally {
            if (typeof hideAppLoading === "function") {
                hideAppLoading();
            }
        }
    }, 20);
}

// Debounced so rapid typing in the keyword box doesn't trigger a
// full filter/render/loading-flash on every keystroke.
function debounce(fn, delay) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
}

const applyFiltersDebounced = debounce(() => runWithLoading(applyFilters), 350);

// ========================================
// SUMMARY — mirrors RefreshSummary (Gov/Worker/Other by Occu,
// summed on OS_USD)
// ========================================

function formatShortAmount(v) {
    const abs = Math.abs(v);
    if (abs >= 1000000) return (v / 1000000).toFixed(1) + "M";
    if (abs >= 1000) return (v / 1000).toFixed(1) + "K";
    return v.toLocaleString();
}

// "yyyy-mm-dd hh:mm:ss AM/PM"
function formatDateTime24h(isoString) {
    if (!isoString) return "-";
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "-";

    const pad = n => String(n).padStart(2, "0");
    const yyyy = d.getFullYear();
    const mm = pad(d.getMonth() + 1);
    const dd = pad(d.getDate());

    let h = d.getHours();
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12;
    if (h === 0) h = 12;

    const hh = pad(h);
    const min = pad(d.getMinutes());

    return `${yyyy}-${mm}-${dd} ${hh}:${min} ${ampm}`;
}

// ========================================
// ROW DATE/PHONE FORMATTING
// The sheet's raw values can arrive as Excel serial numbers (e.g.
// "45531") rather than proper date strings — that's what was showing
// up unformatted in DisDate/ថ្ងៃសន្យាសង/DateBackUpReasonArrear. These
// use UTC getters deliberately: Excel serials convert to UTC-midnight
// JS dates, and using local getters here would risk shifting the
// displayed day depending on the browser's timezone.
// ========================================

function excelSerialToDate(serial) {
    const utcDays = Math.floor(serial - 25569); // days between 1899-12-30 and 1970-01-01
    return new Date(utcDays * 86400 * 1000);
}

function parseFlexibleDate(value) {
    if (value === null || value === undefined) return null;
    const str = String(value).trim();
    if (!str) return null;

    if (/^\d+(\.\d+)?$/.test(str)) {
        const serial = parseFloat(str);
        if (serial > 20000 && serial < 60000) { // sane range, roughly 1954-2064
            return excelSerialToDate(serial);
        }
    }

    // Excel/VBA writes dd/mm/yyyy, but new Date("10/07/2026") reads it as
    // mm/dd — October 7 instead of 10 July — and redisplays it as
    // 07/10/2026. Dates with a day above 12 came out Invalid and passed
    // through untouched, so only SOME rows looked wrong, which is what
    // made this hard to spot. Parse the slash/dash form explicitly.
    const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmy) {
        const dd = Number(dmy[1]);
        const mm = Number(dmy[2]);
        const yyyy = Number(dmy[3]);
        if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
            const d = new Date(Date.UTC(yyyy, mm - 1, dd));
            // Rejects impossible dates like 31/02 rather than letting
            // them roll silently into the next month.
            if (d.getUTCDate() === dd && d.getUTCMonth() === mm - 1) return d;
        }
        return null;
    }

    const parsed = new Date(str);
    return isNaN(parsed.getTime()) ? null : parsed;
}

// dd/mm/yyyy — for DisDate, ថ្ងៃសន្យាសង, and DateBackUpReasonArrear
function formatRowDateDMY(value) {
    const d = parseFlexibleDate(value);
    if (!d) return value || "";
    const pad = n => String(n).padStart(2, "0");
    return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

// yyyy-mm-dd hh:mm AM/PM — for DateBackUpReasonArrear
// Cambodia is UTC+7 with no DST. Shifting the timestamp by 7 hours
// and then reading it with UTC getters gives a consistent Cambodia
// wall-clock time regardless of what timezone the viewing device
// itself happens to be set to — more robust than relying on the
// browser's local timezone (toLocaleString()), which is what caused
// the table (previously plain UTC) and the modal (device-local time)
// to show different hours for the exact same timestamp.
function toCambodiaTime(d) {
    return new Date(d.getTime() + 7 * 60 * 60 * 1000);
}

function formatRowDateTime12h(value) {
    const raw = parseFlexibleDate(value);
    if (!raw) return value || "";
    const d = toCambodiaTime(raw);
    const pad = n => String(n).padStart(2, "0");

    let h = d.getUTCHours();
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12;
    if (h === 0) h = 12;

    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(h)}:${pad(d.getUTCMinutes())} ${ampm}`;
}

// Cambodian phone numbers start with 0 — Excel/JS often strips a
// leading zero when a phone number gets treated as a number rather
// than text, e.g. "16848527" instead of "016848527". Only touches
// values that are purely digits, so already-fine cells (multiple
// numbers separated by "/", etc.) are left untouched.
function formatPhone(value) {
    if (!value) return "";
    const v = String(value).trim();
    if (/^\d+$/.test(v) && !v.startsWith("0")) {
        return "0" + v;
    }
    return v;
}

// Tell cell in the tables: on a phone a tap calls the number (the
// first one when a cell holds several); a mouse click doesn't (on a
// computer the cell is selected, arrears-grid.js). Too short to be a
// phone number: plain text.
function telNumber(value) {
    const first = (formatPhone(value).match(/\+?\d[\d\s.-]*/) || [""])[0].replace(/[^\d+]/g, "");
    return first.replace(/\D/g, "").length >= 8 ? first : "";
}
function telCellHtml(value) {
    const text = formatPhone(value);
    const tel = telNumber(value);
    return tel ? `<span class="arr-tel" data-tel="${escapeHtml(tel)}">${escapeHtml(text)}</span>` : escapeHtml(text);
}
let arrLastPointer = "";
document.addEventListener("pointerdown", e => { arrLastPointer = e.pointerType; }, true);
// Capture phase: before the row's own tap (actions) and the long press's
// click swallowing in arrears-row-actions.js (registered after this file).
document.addEventListener("click", e => {
    const cell = e.target.closest && e.target.closest(".arr-tel[data-tel]");
    if (!cell || arrLastPointer === "mouse" || document.body.classList.contains("arx-selecting")) return;
    e.stopPropagation();
    e.preventDefault();
    window.location.href = `tel:${cell.dataset.tel}`;
}, true);

// Uses /api/arreast24byco/info (buildInfo on the server) which already
// returns lastUploadAt/lastUploadedBy — cheaper than scanning all rows
// for this ourselves.
let lastUploadAtRaw = null; // kept for the Export PDF filename — display text is already 12h-formatted, this preserves the exact source value

async function fetchArrearsInfo() {
    try {
        const scopeQuery = arrearsScopeMode === "own" ? "?scope=own" : "";
        const res = await fetch(`${API.BASE_URL}/api/arreast24byco/info${scopeQuery}`, {
            headers: { Authorization: `Bearer ${arrearsToken}` }
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.message || "Failed to load upload info.");

        lastUploadAtRaw = data.lastUploadAt || null;
        lastUploadAtEl.textContent = formatDateTime24h(data.lastUploadAt);
        lastUploadByEl.textContent = data.lastUploadedBy || "-";
    } catch (err) {
        console.error(err);
        lastUploadAtRaw = null;
        lastUploadAtEl.textContent = "-";
        lastUploadByEl.textContent = "-";
    }
}

// Balance DG: OverdueDG's column CU, one figure per CIF (the same on
// every LD of that CIF). GET /api/arreast24byco/balance-dg returns it
// only for the CIFs this user may see, keyed by CIF without leading
// zeros. Missing or failed → every row shows "-"; the table still loads.
const balanceDgKey = cif => String(cif ?? "").trim().replace(/^0+/, "");

async function fetchBalanceDg() {
    try {
        const scopeQuery = arrearsScopeMode === "own" ? "?scope=own" : "";
        const res = await fetch(`${API.BASE_URL}/api/arreast24byco/balance-dg${scopeQuery}`, {
            headers: { Authorization: `Bearer ${arrearsToken}` }
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.message || "Failed to load Balance DG.");
        return new Map(Object.entries(data.items || {}));
    } catch (err) {
        console.error(err);
        return new Map();
    }
}

const balanceDgText = v => (typeof v === "number" ? arrFormatAmount(v) : "-");

function renderSummary(rows) {
    let govCnt = 0, workerCnt = 0, otherCnt = 0;
    let govOS = 0, workerOS = 0, otherOS = 0, totalOS = 0;
    const uniqueCifs = new Set();

    rows.forEach(row => {
        const amt = parseFloat(row.osUsd) || 0;
        totalOS += amt;
        if (row.cif) uniqueCifs.add(row.cif);
        if (row.occu === "Gov") { govCnt++; govOS += amt; }
        else if (row.occu === "Worker") { workerCnt++; workerOS += amt; }
        else { otherCnt++; otherOS += amt; }
    });

    summaryLD.textContent = rows.length.toLocaleString();
    summaryCIF.textContent = uniqueCifs.size.toLocaleString();
    summaryOS.textContent = formatShortAmount(totalOS);

    // Gov / Worker / Other split: one bar sized by LD count, and a
    // legend with each group's count + OS.
    const groups = [
        ["gov", "Gov", govCnt, govOS],
        ["worker", "Worker", workerCnt, workerOS],
        ["other", "Other", otherCnt, otherOS]
    ];
    const total = rows.length;
    const bar = total
        ? groups.filter(g => g[2] > 0)
            .map(([key, , cnt]) => `<i class="arr-split-seg arr-split-${key}" style="flex-grow:${cnt}"></i>`).join("")
        : "";
    summarySplit.innerHTML = `
        <div class="arr-split-bar" aria-hidden="true">${bar}</div>
        <div class="arr-split-legend">${groups.map(([key, label, cnt, os]) => `
            <span class="arr-split-item">
                <span class="arr-split-top">
                    <i class="arr-split-dot arr-split-${key}" aria-hidden="true"></i>
                    <span class="arr-split-label">${label}</span>
                    <span class="arr-split-value">${cnt.toLocaleString()}</span>
                </span>
                <span class="arr-split-os">${formatShortAmount(os)}</span>
            </span>`).join("")}
        </div>`;
}

// ========================================
// RENDER TABLE
// ========================================

// Matches the Excel row-Class rules ($AE6="Loss" etc.)
function classRowCssClass(classValue) {
    switch (classValue) {
        case "Loss": return "row-class-loss";
        case "Doubtful": return "row-class-doubtful";
        case "Sub Standard":
        case "Sub-Standard": return "row-class-substandard"; // both spellings seen in real data
        case "Special Mention": return "row-class-specialmention";
        default: return "";
    }
}

// Matches the Excel SEARCH(...)>0 rules on Promise Status —
// substring match, same as promiseStatusMatch's filter logic.
function promiseCellCssClass(promiseStatus) {
    const v = (promiseStatus || "").toLowerCase();
    if (v.includes("today_payment")) return "cell-promise-today";
    if (v.includes("upcoming_left")) return "cell-promise-upcoming";
    if (v.includes("expired")) return "cell-promise-expired";
    return "";
}

let __hasRenderedOnce = false; // used below to skip the paint-forcing fix after the first render

// ========================================
// BATCHED RENDERING
// With ~4000 rows × 26 columns, building the full table on every
// filter/search interaction means creating ~100,000 DOM nodes
// synchronously — long enough to block the main thread and feel like
// a genuine freeze, not just "slow". Instead: render an initial batch
// immediately, then append more as the user scrolls near the bottom
// of .table-scroll. Filtering/searching still only has to build the
// first batch's worth of rows, not the entire result set.
// ========================================

const RENDER_BATCH_SIZE = 300;
let renderedCount = 0;          // how many of the CURRENT currentRows are in the DOM
let customerCountsForRender = new Map(); // duplicate-detection map, computed once per renderTable() call

function buildRowElement(row, index) {
    const tr = document.createElement("tr");
    tr.dataset.index = index;

    const rowClassCss = classRowCssClass(row.class);
    if (rowClassCss) tr.classList.add(rowClassCss);

    const arreaClass = (parseFloat(row.arreas) || 0) > 0 ? "cell-negative" : "";
    const balClass = (parseFloat(row.balance) || 0) < 0 ? "cell-negative" : "";
    const balPdClass = row.pd === "Balanced_PD" ? "cell-balance-pd" : "";
    const dupClass = (customerCountsForRender.get(row.customer) || 0) > 1 ? "cell-duplicate-customer" : "";

    const promiseCss = promiseCellCssClass(row.promiseStatus);
    const followupCssBase = promiseCss || "cell-followup-default";
    const followupCss = row.__pendingSubmit ? `${followupCssBase} cell-pending-local` : followupCssBase;

    tr.innerHTML = `
        <td>${index + 1}</td>
        <td class="${dupClass}">${escapeHtml(row.customer)}</td>
        <td>${escapeHtml(row.loanNumber)}</td>
        <td>${escapeHtml(row.location)}</td>
        <td>${escapeHtml(formatRowDateDMY(row.disDate))}</td>
        <td>${escapeHtml(row.prnOS)}</td>
        <td>${escapeHtml(row.intOS)}</td>
        <td>${escapeHtml(row.prnDue)}</td>
        <td>${escapeHtml(row.intDue)}</td>
        <td>${escapeHtml(row.penalty)}</td>
        <td class="${arreaClass}">${escapeHtml(row.arreas)}</td>
        <td>${escapeHtml(row.day)}</td>
        <td>${escapeHtml(row.class)}</td>
        <td class="${balClass} ${balPdClass}">${escapeHtml(row.balance)}</td>
        <td class="arr-num">${escapeHtml(balanceDgText(row.balanceDg))}</td>
        <td>${escapeHtml(row.accountLoan)}</td>
        <td>${telCellHtml(row.tell)}</td>
        <td>${escapeHtml(row.cif)}</td>
        <td>${escapeHtml(row.occu)}</td>
        <td>${escapeHtml(row.ministry)}</td>
        <td class="${promiseCss}">${escapeHtml(row.promiseStatus)}</td>
        <td>${escapeHtml(row.coId)}</td>
        <td>${escapeHtml(row.coResponse)}</td>
        <td>${escapeHtml(row.cifCoborrower)}</td>
        <td>${escapeHtml(row.product)}</td>
        <td>${gpsCellHtml(row.gps)}</td>
        ${reasonPartCells(row, followupCss)}
        <td class="${followupCss}">${escapeHtml(formatRowDateDMY(row.alFollowup))}</td>
        <td>${escapeHtml(row.user)}</td>
        <td>${escapeHtml(formatRowDateTime12h(row.dateBackup))}</td>
    `;
    return tr;
}

// ========================================
// VIRTUAL LD TABLE (arrears-virtual.js)
// Only the rows near the screen are in the page (thousands of rows made
// scrolling slow on phones); spacer rows stand in for the rest. Rows
// are all the same height, measured once per render. Zebra stripes come
// from the row's index (tr.arr-zebra), not its place in the page.
// ========================================
let ldRowH = 33;
let ldMeasured = false;
const ldVirtual = new ArrVirtualList({
    box: document.querySelector(".table-scroll"),
    container: tbodyArrears,
    makeSpacer: () => {
        const tr = document.createElement("tr");
        tr.className = "arr-vspace";
        tr.setAttribute("aria-hidden", "true");
        tr.innerHTML = `<td colspan="34"></td>`;
        return tr;
    },
    build: i => {
        const tr = buildRowElement(currentRows[i], i);
        if (i % 2 === 1) tr.classList.add("arr-zebra");
        return tr;
    },
    heightOf: () => ldRowH,
    measure: items => {
        if (ldMeasured || !items.length) return false;
        ldMeasured = true;
        const h = items.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0) / items.length;
        if (!(h > 0) || Math.abs(h - ldRowH) < 0.5) return false;
        ldRowH = h;
        return true;
    }
});

// Rows added per scroll-load, a few per animation frame: one frame that
// builds and lays out 100+ rows of Khmer text is long enough to make
// scrolling stutter on phones; 25 at a time keeps each frame short.
const TABLE_APPEND_SIZE = 100;
const TABLE_APPEND_CHUNK = 25;
let tableAppending = false;
let tableAppendGen = 0;

function appendRowsNow(count) {
    const start = renderedCount;
    const end = Math.min(start + count, currentRows.length);
    const frag = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
        frag.appendChild(buildRowElement(currentRows[i], i));
    }
    tbodyArrears.appendChild(frag);
    renderedCount = end;
    updateRenderedNote();
}

// sync = true: a whole batch right now (first render, or a caller that
// loops until a row exists) — and any chunked load in progress stops.
function appendMoreRows(sync) {
    if (renderedCount >= currentRows.length) return;
    if (sync) {
        tableAppendGen++;
        tableAppending = false;
        appendRowsNow(RENDER_BATCH_SIZE);
        return;
    }
    if (tableAppending) return;
    tableAppending = true;
    const gen = ++tableAppendGen;
    const rowsRef = currentRows;
    const stop = Math.min(renderedCount + TABLE_APPEND_SIZE, currentRows.length);
    const step = () => {
        // Replaced by a new render or a sync batch: stop here.
        if (gen !== tableAppendGen || rowsRef !== currentRows) {
            if (gen === tableAppendGen) tableAppending = false;
            return;
        }
        appendRowsNow(Math.min(TABLE_APPEND_CHUNK, stop - renderedCount));
        if (renderedCount < stop) requestAnimationFrame(step);
        else tableAppending = false;
    };
    step();
}

function updateRenderedNote() {
    const note = document.getElementById("renderedCountNote");
    if (note) {
        note.textContent = renderedCount < currentRows.length
            ? `កំពុងបង្ហាញ ${renderedCount.toLocaleString()} នៃ ${currentRows.length.toLocaleString()} — រំកិលចុះក្រោមដើម្បីមើលបន្ថែម`
            : `បង្ហាញទាំងអស់ ${currentRows.length.toLocaleString()}`;
    }
}

// Infinite-scroll trigger — appends the next batch when the user
// scrolls near the bottom of the table.
document.querySelector(".table-scroll")?.addEventListener("scroll", () => {
    const el = document.querySelector(".table-scroll");
    if (!el || renderedCount >= currentRows.length) return;
    // Well before the end, so new rows are ready before they're reached.
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1500) {
        appendMoreRows();
    }
});

function renderTableView(rows) {
    arrTableStale = false;
    ldVirtual.stop();
    tbodyArrears.innerHTML = "";
    renderedCount = 0;

    if (!rows.length) {
        tbodyArrears.innerHTML = `
            <tr class="row-empty">
                <td colspan="34">No data found</td>
            </tr>
        `;
        updateRenderedNote(); // else the last result's count stays
        return;
    }

    // Duplicate-customer detection (column D) — scoped to the rows
    // actually being shown, same as Excel's "Duplicate Values" rule
    // would effectively read against the visible/filtered range.
    // Computed once here for the WHOLE result set (not per-batch),
    // since duplicate detection needs to see all matching rows
    // regardless of which batch each one ends up rendered in.
    customerCountsForRender = new Map();
    rows.forEach(row => {
        if (!row.customer) return;
        customerCountsForRender.set(row.customer, (customerCountsForRender.get(row.customer) || 0) + 1);
    });

    // Every row is "shown" (virtual): only those near the screen are in the page.
    renderedCount = rows.length;
    ldMeasured = false;
    ldVirtual.reset(rows.length);
    updateRenderedNote();

    // This paint-forcing fix is only needed ONCE, on the very first
    // render after data loads — that's when the "far-right columns
    // don't paint until touched" bug actually happens (a known quirk
    // with position:sticky + horizontal overflow scrolling on mobile
    // WebViews). Once that first paint has correctly established the
    // compositing layer, subsequent renders (every filter keystroke,
    // every search) don't need this anymore — running a synchronous
    // reflow + double requestAnimationFrame scroll-nudge on every
    // single re-render was pure unnecessary cost.
    if (!__hasRenderedOnce) {
        void tbodyArrears.offsetHeight;

        const scrollEl = document.querySelector(".table-scroll");
        if (scrollEl) {
            requestAnimationFrame(() => {
                const original = scrollEl.scrollLeft;
                scrollEl.scrollLeft = original + 1;
                requestAnimationFrame(() => {
                    scrollEl.scrollLeft = original;
                });
            });
        }
        __hasRenderedOnce = true;
    }
    // Fix the column widths now, so rows added on scroll don't make the
    // browser lay the whole table out again (arrears-scroll.js) — measured
    // with the rows holding each field's longest value.
    window.ArrScroll?.lockSoon(document.getElementById("arrearsTable"), () =>
        longestIndexes(currentRows).map(i => ({ parent: tbodyArrears, node: buildRowElement(currentRows[i], i) })));
}

// For each field, the item whose value is drawn widest (plus the last
// item, whose No is the widest): the rows the column widths are measured with. Same-length
// values differ in width ("LD…000" is wider than "LD…111"), so the few
// within 3 characters of the longest are measured in the table's font.
let arrMeasureCtx = null;
function longestIndexes(items, valueOf = x => x) {
    const str = v => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
    const vals = items.map(valueOf);
    const maxLen = new Map();
    vals.forEach(obj => {
        for (const k in obj) {
            const len = str(obj[k]).length;
            if (len > (maxLen.get(k) || 0)) maxLen.set(k, len);
        }
    });
    if (!arrMeasureCtx) {
        arrMeasureCtx = document.createElement("canvas").getContext("2d");
        const td = document.querySelector(".table-card td") || document.body;
        const cs = getComputedStyle(td);
        arrMeasureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    }
    const best = new Map();
    vals.forEach((obj, i) => {
        for (const k in obj) {
            const s = str(obj[k]);
            if (!s || s.length < (maxLen.get(k) || 0) - 3) continue;
            const w = arrMeasureCtx.measureText(s).width;
            if (!best.has(k) || w > best.get(k)[1]) best.set(k, [i, w]);
        }
    });
    const out = new Set([...best.values()].map(([i]) => i));
    if (items.length) out.add(items.length - 1);
    return [...out];
}

// ========================================
// CARD VIEW
// Phone-friendly alternative to the 26-column table: one card per
// loan with the fields an officer acts on (who, how late, how much,
// phone, promise status, reason). Same data (currentRows), same
// batching (RENDER_BATCH_SIZE, more on scroll) and same tap ->
// Work to complete on that loan as the table rows. Toggle state is remembered
// in localStorage ("arr_view"); Print / Export PDF work on
// the table, so they switch back to it first (ensureTableView()).
// ========================================

const arrCardList = document.getElementById("arrCardList");
// Default (approved 11/11/2026): the list (table) view, by CIF. Applied
// once for everyone (arr_default_v2), then each person's own choice is kept.
try {
    if (!localStorage.getItem("arr_default_v2")) {
        localStorage.setItem("arr_view", "table");
        localStorage.setItem("arr_group", "cif");
        localStorage.setItem("arr_default_v2", "1");
    }
} catch (e) {}
let arrViewMode = (localStorage.getItem("arr_view") || "table") === "card" ? "card" : "table";
let arrTableStale = true;   // table DOM is out of date with currentRows (rebuilt when shown)
let renderedCardCount = 0;

function renderTable(rows) {
    if (arrViewMode === "card") {
        arrTableStale = true;
        renderCards(rows);
    } else if (arrGroupMode === "cif") {
        arrTableStale = true;
        renderCifTable(rows);
    } else {
        renderTableView(rows);
    }
}

function arrFormatAmount(value) {
    const n = parseFloat(String(value ?? "").replace(/,/g, ""));
    if (!Number.isFinite(n)) return value || "-";
    return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function buildCardElement(row, index) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "arr-card";
    card.dataset.index = index;

    const classCss = classRowCssClass(row.class);
    if (classCss) card.classList.add(classCss);
    if (row.__pendingSubmit) card.classList.add("arr-card-pending");
    if (selectedRow === row) card.classList.add("is-selected");

    const dup = (customerCountsForRender.get(row.customer) || 0) > 1;
    const arrears = parseFloat(row.arreas) || 0;
    const day = parseInt(row.day, 10);
    const promiseCss = promiseCellCssClass(row.promiseStatus);
    const phone = formatPhone(row.tell);
    const phoneDigits = String(row.tell || "").replace(/[^\d+]/g, "");
    const hasReason = row.ajReason || row.akSolution || row.alFollowup;

    card.innerHTML = `
        <div class="arr-card-top">
            <div class="arr-card-name ${dup ? "arr-card-dup" : ""}">${escapeHtml(row.customer || "-")}</div>
            ${Number.isFinite(day) ? `<span class="arr-day-badge">${day.toLocaleString()} <small>${escapeHtml(t("arrears.cardDays"))}</small></span>` : ""}
        </div>
        <div class="arr-card-ids">
            <span>${escapeHtml(row.loanNumber || "-")}</span>
            <span>CIF ${escapeHtml(row.cif || "-")}</span>
            ${row.class ? `<span class="arr-class-chip">${escapeHtml(row.class)}</span>` : ""}
        </div>
        <div class="arr-card-amounts">
            <div class="arr-amount ${arrears > 0 ? "arr-amount-bad" : ""}">
                <span>Arrears</span><strong>${escapeHtml(arrFormatAmount(row.arreas))}</strong>
            </div>
            <div class="arr-amount">
                <span>Prn.OS${row.ccy ? ` · ${escapeHtml(row.ccy)}` : ""}</span><strong>${escapeHtml(arrFormatAmount(row.prnOS))}</strong>
            </div>
        </div>
        <div class="arr-card-metas">
            ${phone ? `<a class="arr-card-meta arr-card-phone" href="tel:${escapeHtml(phoneDigits)}" data-stop><span class="ui-ico ui-ico-phone" aria-hidden="true"></span>${escapeHtml(phone)}</a>` : ""}
            ${row.occu ? `<span class="arr-card-meta">${escapeHtml(row.occu)}</span>` : ""}
            ${row.coId ? `<span class="arr-card-meta">CO ${escapeHtml(row.coId)}</span>` : ""}
            ${row.promiseStatus ? `<span class="arr-promise ${promiseCss}">${escapeHtml(row.promiseStatus)}</span>` : ""}
        </div>
        ${row.location ? `<div class="arr-card-location"><span class="ui-ico ui-ico-pin" aria-hidden="true"></span><span>${escapeHtml(row.location)}</span></div>` : ""}
        <div class="arr-card-reason ${hasReason ? (promiseCss || "cell-followup-default") : "arr-card-reason-empty"}">
            ${hasReason
                ? `<div class="arr-reason-text">${escapeHtml([row.ajReason, row.akSolution].filter(Boolean).join(" · ") || "-")}</div>
                   ${row.alFollowup ? `<div class="arr-reason-date"><span class="ui-ico ui-ico-calendar" aria-hidden="true"></span>${escapeHtml(formatRowDateDMY(row.alFollowup))}</div>` : ""}`
                : `<span class="ui-ico ui-ico-edit" aria-hidden="true"></span> ${escapeHtml(t("arrears.cardNoReason"))}`}
        </div>
    `;
    return card;
}

function appendMoreCards() {
    if (renderedCardCount >= currentRows.length) return;

    const start = renderedCardCount;
    const end = Math.min(start + RENDER_BATCH_SIZE, currentRows.length);

    const frag = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
        frag.appendChild(buildCardElement(currentRows[i], i));
    }
    arrCardList.appendChild(frag);
    renderedCardCount = end;

    const note = document.getElementById("renderedCountNote");
    if (note) {
        note.textContent = renderedCardCount < currentRows.length
            ? `កំពុងបង្ហាញ ${renderedCardCount.toLocaleString()} នៃ ${currentRows.length.toLocaleString()} — រំកិលចុះក្រោមដើម្បីមើលបន្ថែម`
            : `បង្ហាញទាំងអស់ ${currentRows.length.toLocaleString()}`;
    }
}

function renderCards(rows) {
    if (arrGroupMode === "cif") {
        renderCifCards(rows);
        return;
    }

    arrCardList.innerHTML = "";
    renderedCardCount = 0;

    if (!rows.length) {
        arrCardList.innerHTML = `<div class="arr-card-empty">${escapeHtml(t("arrears.cardNoData"))}</div>`;
        const note = document.getElementById("renderedCountNote");
        if (note) note.textContent = "";
        return;
    }

    customerCountsForRender = new Map();
    rows.forEach(row => {
        if (!row.customer) return;
        customerCountsForRender.set(row.customer, (customerCountsForRender.get(row.customer) || 0) + 1);
    });

    appendMoreCards();
}

// More cards as the page (body) scrolls near the bottom.
function arrCardScrollCheck() {
    if (arrViewMode !== "card" && arrGroupMode !== "cif") return;
    const more = arrGroupMode === "cif"
        ? renderedGroupCount < arrGroups.length
        : renderedCardCount < currentRows.length;
    if (!more) return;
    const scroller = document.body.scrollHeight > window.innerHeight + 2 ? document.body : document.scrollingElement;
    if (scroller.scrollTop + window.innerHeight >= scroller.scrollHeight - 600) {
        if (arrGroupMode === "cif") appendMoreGroups();
        else appendMoreCards();
    }
}
document.body.addEventListener("scroll", arrCardScrollCheck, { passive: true });
window.addEventListener("scroll", arrCardScrollCheck, { passive: true });

arrCardList.addEventListener("click", (e) => {
    if (e.target.closest("[data-stop]")) return; // phone link dials instead

    // CIF mode: an LD row inside an expanded group opens the Reason
    // panel with ‹ › limited to that customer's LDs.
    const ldRow = e.target.closest(".arr-group-ld[data-index]");
    if (ldRow) {
        const row = currentRows[Number(ldRow.dataset.index)];
        const group = arrGroupByKey.get(ldRow.closest(".arr-group").dataset.key);
        if (!row) return;
        arrCardList.querySelectorAll(".is-selected").forEach(c => c.classList.remove("is-selected"));
        ldRow.classList.add("is-selected");
        arrRowTap(row, group ? group.rows : null);
        return;
    }

    // CIF mode: the group's header expands / collapses its LDs.
// (Card view only — the CIF table has its own listener below.)
    const groupHead = e.target.closest(".arr-group-head");
    if (groupHead) {
        const groupEl = groupHead.closest(".arr-group");
        toggleGroup(groupEl);
        return;
    }

    const card = e.target.closest(".arr-card[data-index]");
    if (!card) return;
    const row = currentRows[Number(card.dataset.index)];
    if (!row) return;
    arrCardList.querySelectorAll(".arr-card.is-selected").forEach(c => c.classList.remove("is-selected"));
    card.classList.add("is-selected");
    arrRowTap(row);
});

// ========================================
// CIF GROUPING (card view)
// "LD" shows one card per loan (above); "CIF" shows one card per
// customer, grouping all of their LDs that match the current filters:
// LD count (x of the customer's total), total OS in USD (OS_USD, so
// USD and KHR loans add up correctly), the latest days late, the worst
// class, the most urgent promise status and how many LDs already have
// a Reason Arrear. Tapping the card lists its LDs; tapping an LD opens
// it on Work to complete with ‹ › limited to that customer's LDs.
// Remembered in localStorage ("arr_group"). Table view stays per LD.
// ========================================

let arrGroupMode = (localStorage.getItem("arr_group") || "cif") === "ld" ? "ld" : "cif";
let arrGroups = [];
let arrGroupByKey = new Map();
let renderedGroupCount = 0;
const arrExpandedGroups = new Set(); // keys of open groups, kept across re-renders

const CLASS_RANK = { "Loss": 5, "Doubtful": 4, "Sub Standard": 3, "Sub-Standard": 3, "Special Mention": 2 };
function promiseRank(status) {
    const css = promiseCellCssClass(status);
    return css === "cell-promise-today" ? 3 : css === "cell-promise-expired" ? 2 : css === "cell-promise-upcoming" ? 1 : 0;
}

function groupKeyOf(row) {
    return row.cif ? `cif:${row.cif}` : `name:${row.customer || row.concate}`;
}

function buildGroups(rows) {
    // total LDs per customer in ALL loaded rows, for "x of y LD"
    const totals = new Map();
    allRows.forEach(r => {
        const k = groupKeyOf(r);
        totals.set(k, (totals.get(k) || 0) + 1);
    });

    const map = new Map();
    rows.forEach((row, index) => {
        const key = groupKeyOf(row);
        let g = map.get(key);
        if (!g) {
            g = { key, cif: row.cif, customer: row.customer, rows: [], indexes: [],
                  osUsd: 0, maxDay: null, worstClass: "", worstRank: 0,
                  promise: "", promiseRank: 0, withReason: 0, phone: "", coId: "", pending: false };
            map.set(key, g);
        }
        g.rows.push(row);
        g.indexes.push(index);
        g.osUsd += parseFloat(row.osUsd) || 0;
        const day = parseInt(row.day, 10);
        if (Number.isFinite(day) && (g.maxDay === null || day > g.maxDay)) g.maxDay = day;
        const rank = CLASS_RANK[row.class] || 0;
        if (rank > g.worstRank) { g.worstRank = rank; g.worstClass = row.class; }
        const pr = promiseRank(row.promiseStatus);
        if (pr > g.promiseRank) { g.promiseRank = pr; g.promise = row.promiseStatus; }
        if (row.ajReason || row.akSolution || row.alFollowup) g.withReason++;
        if (!g.phone && row.tell) g.phone = row.tell;
        if (!g.coId && row.coId) g.coId = row.coId;
        if (row.__pendingSubmit) g.pending = true;
    });

    const groups = [...map.values()];
    groups.forEach(g => { g.totalLd = totals.get(g.key) || g.rows.length; });
    // Highest risk first: latest days late, then largest OS.
    groups.sort((a, b) => ((b.maxDay ?? -1) - (a.maxDay ?? -1)) || (b.osUsd - a.osUsd));
    return groups;
}

function buildGroupLdRow(row, index) {
    const promiseCss = promiseCellCssClass(row.promiseStatus);
    const hasReason = row.ajReason || row.akSolution || row.alFollowup;
    const day = parseInt(row.day, 10);
    return `
        <button type="button" class="arr-group-ld ${classRowCssClass(row.class)} ${row.__pendingSubmit ? "arr-card-pending" : ""}" data-index="${index}">
            <div class="arr-group-ld-top">
                <span class="arr-group-ld-no">${escapeHtml(row.loanNumber || "-")}</span>
                ${Number.isFinite(day) ? `<span class="arr-day-badge">${day.toLocaleString()} <small>${escapeHtml(t("arrears.cardDays"))}</small></span>` : ""}
            </div>
            <div class="arr-group-ld-meta">
                <span>Arrears <strong class="${(parseFloat(row.arreas) || 0) > 0 ? "arr-amount-bad" : ""}">${escapeHtml(arrFormatAmount(row.arreas))}${row.ccy ? ` ${escapeHtml(row.ccy)}` : ""}</strong></span>
                <span>OS <strong>${escapeHtml(formatShortAmount(parseFloat(row.osUsd) || 0))} USD</strong></span>
                ${row.disDate ? `<span>DisDate <strong>${escapeHtml(formatRowDateDMY(row.disDate))}</strong></span>` : ""}
                ${row.promiseStatus ? `<span class="arr-promise ${promiseCss}">${escapeHtml(row.promiseStatus)}</span>` : ""}
            </div>
            <div class="arr-group-ld-reason ${hasReason ? "" : "arr-group-ld-reason-empty"}">
                ${hasReason
                    ? escapeHtml([row.ajReason, row.akSolution].filter(Boolean).join(" · ") || "-") + (row.alFollowup ? ` · ${escapeHtml(formatRowDateDMY(row.alFollowup))}` : "")
                    : escapeHtml(t("arrears.cardNoReason"))}
            </div>
        </button>`;
}

function buildGroupElement(g) {
    const el = document.createElement("div");
    el.className = "arr-group";
    el.dataset.key = g.key;
    const classCss = classRowCssClass(g.worstClass);
    if (classCss) el.classList.add(classCss);
    const open = arrExpandedGroups.has(g.key);
    if (open) el.classList.add("is-open");
    const phone = formatPhone(g.phone);
    const phoneDigits = String(g.phone || "").replace(/[^\d+]/g, "");
    const promiseCss = promiseCellCssClass(g.promise);
    const pct = g.rows.length ? Math.round(g.withReason / g.rows.length * 100) : 0;
    const reasonRow = cifReason(g.rows);
    const ldText = g.totalLd > g.rows.length
        ? `${g.rows.length.toLocaleString()} ${t("arrears.groupOf")} ${g.totalLd.toLocaleString()} LD`
        : `${g.rows.length.toLocaleString()} LD`;

    el.innerHTML = `
        <button type="button" class="arr-card arr-group-head ${g.pending ? "arr-card-pending" : ""}" aria-expanded="${open}">
            <div class="arr-card-top">
                <div class="arr-card-name">${escapeHtml(g.customer || "-")}</div>
                ${g.maxDay !== null ? `<span class="arr-day-badge">${g.maxDay.toLocaleString()} <small>${escapeHtml(t("arrears.cardDays"))}</small></span>` : ""}
            </div>
            <div class="arr-card-ids">
                <span>CIF ${escapeHtml(g.cif || "-")}</span>
                <span class="arr-ld-count">${escapeHtml(ldText)}</span>
                ${g.worstClass ? `<span class="arr-class-chip">${escapeHtml(g.worstClass)}</span>` : ""}
            </div>
            <div class="arr-card-amounts arr-group-amounts">
                <div class="arr-amount">
                    <span>OS (USD)</span><strong>${escapeHtml(arrFormatAmount(g.osUsd))}</strong>
                </div>
                <div class="arr-amount">
                    <span>Reason Arrear</span>
                    <strong>${g.withReason.toLocaleString()} / ${g.rows.length.toLocaleString()}</strong>
                    <span class="arr-progress"><span style="width:${pct}%"></span></span>
                </div>
            </div>
            ${reasonRow.any ? `
            <div class="arr-card-reason ${promiseCss || "cell-followup-default"}">
                <div class="arr-reason-text">${escapeHtml([reasonRow.ajReason, reasonRow.akSolution].filter(Boolean).join(" · ") || "-")}</div>
                ${reasonRow.alFollowup ? `<div class="arr-reason-date"><span class="ui-ico ui-ico-calendar" aria-hidden="true"></span>${escapeHtml(formatRowDateDMY(reasonRow.alFollowup))}</div>` : ""}
            </div>` : ""}
            <div class="arr-card-metas">
                ${phone ? `<a class="arr-card-meta arr-card-phone" href="tel:${escapeHtml(phoneDigits)}" data-stop><span class="ui-ico ui-ico-phone" aria-hidden="true"></span>${escapeHtml(phone)}</a>` : ""}
                ${g.coId ? `<span class="arr-card-meta">CO ${escapeHtml(g.coId)}</span>` : ""}
                ${g.promise ? `<span class="arr-promise ${promiseCss}">${escapeHtml(g.promise)}</span>` : ""}
                <span class="arr-group-toggle">${escapeHtml(t(open ? "arrears.groupHide" : "arrears.groupShow"))} <span class="arr-group-chevron" aria-hidden="true">›</span></span>
            </div>
        </button>
        <div class="arr-group-lds" ${open ? "" : "hidden"}>
            ${open ? g.rows.map((r, i) => buildGroupLdRow(r, g.indexes[i])).join("") : ""}
        </div>`;
    return el;
}

function toggleGroup(groupEl) {
    const g = arrGroupByKey.get(groupEl.dataset.key);
    if (!g) return;
    if (arrExpandedGroups.has(g.key)) arrExpandedGroups.delete(g.key);
    else arrExpandedGroups.add(g.key);
    groupEl.replaceWith(groupEl.tagName === "TBODY"
        ? buildGroupTbody(g, Number(groupEl.dataset.no))
        : buildGroupElement(g));
    // CIF table: the spacers below follow the new height.
    if (groupEl.tagName === "TBODY") cifVirtual.relayout();
}

// After a Reason Arrear save in CIF mode: recompute and redraw just the
// customer's card (keeping it open), instead of re-rendering the list.
function refreshGroupOf(row) {
    const key = groupKeyOf(row);
    const old = arrGroupByKey.get(key);
    const el = (arrViewMode === "card" ? arrCardList : arrCifTable)
        .querySelector(`.arr-group[data-key="${CSS.escape(key)}"]`);
    if (!old || !el) return false;
    const fresh = buildGroups(old.rows.map(r => r)).find(x => x.key === key);
    if (!fresh) return false;
    fresh.indexes = old.indexes;          // indexes into currentRows stay the same
    fresh.totalLd = old.totalLd;
    arrGroupByKey.set(key, fresh);
    arrGroups[arrGroups.indexOf(old)] = fresh;
    el.replaceWith(el.tagName === "TBODY"
        ? buildGroupTbody(fresh, Number(el.dataset.no))
        : buildGroupElement(fresh));
    return true;
}

function appendMoreGroups() {
    if (renderedGroupCount >= arrGroups.length) return;
    const start = renderedGroupCount;
    const end = Math.min(start + RENDER_BATCH_SIZE, arrGroups.length);
    const inTable = arrViewMode !== "card";
    const frag = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
        frag.appendChild(inTable ? buildGroupTbody(arrGroups[i], i) : buildGroupElement(arrGroups[i]));
    }
    (inTable ? arrCifTable : arrCardList).appendChild(frag);
    renderedGroupCount = end;

    const note = document.getElementById("renderedCountNote");
    if (note) {
        note.textContent = renderedGroupCount < arrGroups.length
            ? `កំពុងបង្ហាញ ${renderedGroupCount.toLocaleString()} នៃ ${arrGroups.length.toLocaleString()} CIF — រំកិលចុះក្រោមដើម្បីមើលបន្ថែម`
            : `បង្ហាញទាំងអស់ ${arrGroups.length.toLocaleString()} CIF (${currentRows.length.toLocaleString()} LD)`;
    }
}

function renderCifCards(rows) {
    arrCardList.innerHTML = "";
    renderedGroupCount = 0;
    arrGroups = applyCifSort(buildGroups(rows));
    arrGroupByKey = new Map(arrGroups.map(g => [g.key, g]));

    if (!arrGroups.length) {
        arrCardList.innerHTML = `<div class="arr-card-empty">${escapeHtml(t("arrears.cardNoData"))}</div>`;
        const note = document.getElementById("renderedCountNote");
        if (note) note.textContent = "";
        return;
    }
    appendMoreGroups();
}

// ---- CIF table (table view + CIF) ----
// Same columns as the LD table, plus OS (USD) after Loan Number. The
// customer row shows what the LDs add up to (amounts summed per
// currency, the latest Day, the most urgent promise) or what they share
// (Location, Occu, …, the Reason Arrear when every LD has the same one);
// its LD rows show each loan in full.
const arrCifTable = document.getElementById("arrCifTable");
const CIF_AMOUNT_KEYS = ["prnOS", "intOS", "prnDue", "intDue", "penalty", "arreas", "balance"];
const CIF_COLS = 35;

// Column header sort for the CIF table — same ▲ / ▼ / default cycle as
// the LD table. Sorts the customers, and the LDs inside each customer.
let cifSortState = loadSortState("arr_sort_cif");

function cifNumber(v) {
    const n = parseFloat(String(v ?? "").replace(/,/g, ""));
    return Number.isFinite(n) ? n : 0;
}

// The one value every LD shares, or "" when they differ.
function cifSharedValue(rows, key) {
    const first = rows[0] ? rows[0][key] ?? "" : "";
    return rows.every(r => (r[key] ?? "") === first) ? first : "";
}

// Amount totals per currency, e.g. { USD: 1200, KHR: 4000000 }.
function cifAmountTotals(rows, key) {
    const totals = {};
    rows.forEach(r => {
        const ccy = r.ccy || "";
        totals[ccy] = (totals[ccy] || 0) + cifNumber(r[key]);
    });
    return totals;
}

function cifAmountHtml(totals) {
    const entries = Object.entries(totals);
    if (entries.length === 1) return escapeHtml(arrFormatAmount(entries[0][1]));
    return entries.map(([ccy, v]) =>
        `<div>${escapeHtml(arrFormatAmount(v))}${ccy ? ` <small>${escapeHtml(ccy)}</small>` : ""}</div>`).join("");
}

function cifLatestRow(rows) {
    let best = null, bestTime = -Infinity;
    rows.forEach(r => {
        const d = r.dateBackup ? parseFlexibleDate(r.dateBackup) : null;
        const tm = d ? d.getTime() : -Infinity;
        if (!best || tm > bestTime) { best = r; bestTime = tm; }
    });
    return best || {};
}

// A customer's reason cells: for each of មុខរបរ / មូលហេតុ / ថ្ងៃសន្យាសង,
// the most recently saved non-empty value among its LDs (their reasons
// often differ a little — the table used to show just "8 / 8 LD" then,
// with the cells blank). All "" when no LD has a reason yet.
function cifReason(rows) {
    const pick = key => {
        const has = rows.filter(r => r[key]);
        if (!has.length) return "";
        // One just typed (not submitted yet) has no newer save time: it wins.
        return (has.find(r => r.__pendingSubmit) || cifLatestRow(has))[key];
    };
    const reason = { ajReason: pick("ajReason"), akSolution: pick("akSolution"), alFollowup: pick("alFollowup") };
    ["rOccLoan", "rOccNow", "rPurpose", "rReason", "rSolution"].forEach(k => { reason[k] = pick(k); });
    reason.any = !!(reason.ajReason || reason.akSolution || reason.alFollowup);
    return reason;
}

// One value per customer to sort by.
function cifGroupSortValue(g, key, type) {
    if (key === "customer") return g.customer;
    if (key === "loanNumber") return g.rows.length;
    if (key === "osUsd") return g.osUsd;
    if (key === "day") return g.maxDay;
    if (key === "class") return g.worstClass || cifSharedValue(g.rows, "class") || "";
    if (key === "balanceDg") return g.rows[0]?.balanceDg ?? "";
    if (key === "promiseStatus") return g.promise;
    if (key === "promiseRank") return g.promiseRank;
    if (key === "reasonPct") return g.rows.length ? g.withReason / g.rows.length : 0;
    if (key === "user" || key === "dateBackup") return cifLatestRow(g.rows)[key];
    if (CIF_AMOUNT_KEYS.includes(key)) {
        // Ordering only: one figure per customer even when its LDs mix
        // currencies (KHR counted at an approximate 4,100 per USD).
        const totals = cifAmountTotals(g.rows, key);
        return Object.entries(totals).reduce((n, [ccy, v]) => n + (ccy === "KHR" ? v / 4100 : v), 0);
    }
    if (type === "date") {
        const times = g.rows.map(r => (r[key] ? parseFlexibleDate(r[key]) : null)).filter(Boolean).map(d => d.getTime());
        return times.length ? new Date(Math.max(...times)) : "";
    }
    return cifSharedValue(g.rows, key) || (g.rows.find(r => r[key]) || {})[key] || "";
}

function applyCifSort(groups) {
    const { key, type, dir } = cifSortState;
    if (!key) return groups;
    groups.forEach(g => {
        const pairs = g.rows.map((r, i) => [r, g.indexes[i]]);
        pairs.sort((a, b) => dir * arrearsCompareForSort(a[0][key], b[0][key], type));
        g.rows = pairs.map(p => p[0]);
        g.indexes = pairs.map(p => p[1]);
    });
    const groupType = key === "loanNumber" ? "number" : type;
    return groups.slice().sort((a, b) =>
        dir * arrearsCompareForSort(cifGroupSortValue(a, key, type), cifGroupSortValue(b, key, type), groupType));
}

document.getElementById("arrCifHeadRow")?.addEventListener("click", (e) => {
    if (e.target.closest(".arr-colf-btn")) return; // its filter, not a sort
    const th = e.target.closest("th[data-sort-key]");
    if (!th) return;
    const key = th.dataset.sortKey;
    const type = th.dataset.sortType || "text";
    if (cifSortState.key !== key) setCifSort({ key, type, dir: 1 });
    else if (cifSortState.dir === 1) setCifSort({ key, type, dir: -1 });
    else setCifSort(null);
});

function setCifSort(state) {
    cifSortState = state || { key: null, type: null, dir: 1 };
    try {
        if (cifSortState.key) localStorage.setItem("arr_sort_cif", JSON.stringify(cifSortState));
        else localStorage.removeItem("arr_sort_cif");
    } catch (e) {}
    syncSortHeader("arrCifHeadRow", cifSortState);
    renderTable(currentRows);
    updateSortUi();
}

function buildGroupTbody(g, no) {
    const tbody = document.createElement("tbody");
    tbody.className = "arr-group";
    tbody.dataset.key = g.key;
    tbody.dataset.no = no;
    const open = arrExpandedGroups.has(g.key);
    if (open) tbody.classList.add("is-open");
    const classCss = classRowCssClass(g.worstClass);
    const promiseCss = promiseCellCssClass(g.promise);
    const ldText = g.totalLd > g.rows.length
        ? `${g.rows.length.toLocaleString()} / ${g.totalLd.toLocaleString()} LD`
        : `${g.rows.length.toLocaleString()} LD`;
    const shared = key => escapeHtml(cifSharedValue(g.rows, key));
    const amount = key => cifAmountHtml(cifAmountTotals(g.rows, key));
    const arrearsBad = Object.values(cifAmountTotals(g.rows, "arreas")).some(v => v > 0) ? "cell-negative" : "";
    const latest = cifLatestRow(g.rows);
    const pct = g.rows.length ? Math.round(g.withReason / g.rows.length * 100) : 0;
    const reasonRow = cifReason(g.rows);
    const followCss = (promiseCss || "cell-followup-default") + (g.pending ? " cell-pending-local" : "");
    // Some LDs still without a reason: say how many have one.
    const reasonCount = g.withReason < g.rows.length
        ? `<div class="arr-cif-reason-count">${g.withReason.toLocaleString()} / ${g.rows.length.toLocaleString()} LD</div>` : "";
    const reasonCells = reasonRow.any
        ? `<td class="${followCss}">${escapeHtml(reasonRow.rOccLoan || "")}${reasonCount}</td>
           <td class="${followCss}">${escapeHtml(reasonRow.rOccNow || "")}</td>
           <td class="${followCss}">${escapeHtml(reasonRow.rPurpose || "")}</td>
           <td class="${followCss}">${escapeHtml(reasonRow.rReason || "")}</td>
           <td class="${followCss}">${escapeHtml(reasonRow.rSolution || "")}</td>
           <td class="${followCss}">${escapeHtml(formatRowDateDMY(reasonRow.alFollowup))}</td>`
        : `<td class="arr-cif-reason">${g.withReason.toLocaleString()} / ${g.rows.length.toLocaleString()} LD
               <span class="arr-progress"><span style="width:${pct}%"></span></span></td><td></td><td></td><td></td><td></td><td></td>`;

    let html = `
        <tr class="arr-cif-row ${g.pending ? "arr-card-pending" : ""}" aria-expanded="${open}">
            <td class="arr-cif-no ${classCss}">${no + 1}</td>
            <td class="arr-cif-name"><span class="arr-group-chevron" aria-hidden="true">›</span> ${escapeHtml(g.customer || "-")}</td>
            <td><span class="arr-ld-count">${escapeHtml(ldText)}</span></td>
            <td class="arr-num"><strong>${escapeHtml(arrFormatAmount(g.osUsd))}</strong></td>
            <td>${shared("location")}</td>
            <td>${escapeHtml(formatRowDateDMY(cifSharedValue(g.rows, "disDate")))}</td>
            <td class="arr-num">${amount("prnOS")}</td>
            <td class="arr-num">${amount("intOS")}</td>
            <td class="arr-num">${amount("prnDue")}</td>
            <td class="arr-num">${amount("intDue")}</td>
            <td class="arr-num">${amount("penalty")}</td>
            <td class="arr-num ${arrearsBad}">${amount("arreas")}</td>
            <td class="arr-num ${classCss}">${g.maxDay !== null ? g.maxDay.toLocaleString() : "-"}</td>
            <td>${escapeHtml(g.worstClass || cifSharedValue(g.rows, "class") || "")}</td>
            <td class="arr-num">${amount("balance")}</td>
            <td class="arr-num">${escapeHtml(balanceDgText(g.rows[0]?.balanceDg))}</td>
            <td>${shared("accountLoan")}</td>
            <td>${telCellHtml(g.phone)}</td>
            <td>${escapeHtml(g.cif || "")}</td>
            <td>${shared("occu")}</td>
            <td>${shared("ministry")}</td>
            <td class="${promiseCss}">${escapeHtml(g.promise || "")}</td>
            <td>${escapeHtml(g.coId || "")}</td>
            <td>${shared("coResponse")}</td>
            <td>${shared("cifCoborrower")}</td>
            <td>${shared("product")}</td>
            <td>${gpsCellHtml(cifSharedValue(g.rows, "gps"))}</td>
            ${reasonCells}
            <td>${escapeHtml(latest.user || "")}</td>
            <td>${escapeHtml(formatRowDateTime12h(latest.dateBackup || ""))}</td>
        </tr>`;

    if (open) {
        html += g.rows.map((row, i) => {
            const idx = g.indexes[i];
            const rowClass = classRowCssClass(row.class);
            const pCss = promiseCellCssClass(row.promiseStatus);
            const followupCss = (pCss || "cell-followup-default") + (row.__pendingSubmit ? " cell-pending-local" : "");
            const arreaClass = (parseFloat(row.arreas) || 0) > 0 ? "cell-negative" : "";
            const balClass = (parseFloat(row.balance) || 0) < 0 ? "cell-negative" : "";
            const balPdClass = row.pd === "Balanced_PD" ? "cell-balance-pd" : "";
            return `
            <tr class="arr-cif-ld" data-index="${idx}">
                <td class="arr-cif-no ${rowClass}"></td>
                <td class="arr-cif-ld-mark" aria-hidden="true">↳</td>
                <td class="arr-cif-ld-no">${escapeHtml(row.loanNumber || "-")}${row.ccy ? ` <small>${escapeHtml(row.ccy)}</small>` : ""}</td>
                <td class="arr-num">${escapeHtml(arrFormatAmount(row.osUsd))}</td>
                <td>${escapeHtml(row.location)}</td>
                <td>${escapeHtml(formatRowDateDMY(row.disDate))}</td>
                <td class="arr-num">${escapeHtml(row.prnOS)}</td>
                <td class="arr-num">${escapeHtml(row.intOS)}</td>
                <td class="arr-num">${escapeHtml(row.prnDue)}</td>
                <td class="arr-num">${escapeHtml(row.intDue)}</td>
                <td class="arr-num">${escapeHtml(row.penalty)}</td>
                <td class="arr-num ${arreaClass}">${escapeHtml(row.arreas)}</td>
                <td class="arr-num ${rowClass}">${escapeHtml(row.day)}</td>
                <td>${escapeHtml(row.class)}</td>
                <td class="arr-num ${balClass} ${balPdClass}">${escapeHtml(row.balance)}</td>
                <td class="arr-num">${escapeHtml(balanceDgText(row.balanceDg))}</td>
                <td>${escapeHtml(row.accountLoan)}</td>
                <td>${telCellHtml(row.tell)}</td>
                <td>${escapeHtml(row.cif)}</td>
                <td>${escapeHtml(row.occu)}</td>
                <td>${escapeHtml(row.ministry)}</td>
                <td class="${pCss}">${escapeHtml(row.promiseStatus)}</td>
                <td>${escapeHtml(row.coId)}</td>
                <td>${escapeHtml(row.coResponse)}</td>
                <td>${escapeHtml(row.cifCoborrower)}</td>
                <td>${escapeHtml(row.product)}</td>
                <td>${gpsCellHtml(row.gps)}</td>
                ${reasonPartCells(row, followupCss)}
                <td class="${followupCss}">${escapeHtml(formatRowDateDMY(row.alFollowup))}</td>
                <td>${escapeHtml(row.user)}</td>
                <td>${escapeHtml(formatRowDateTime12h(row.dateBackup))}</td>
            </tr>`;
        }).join("");
    }

    tbody.innerHTML = html;
    return tbody;
}

// Virtual CIF table: one <tbody> per customer, only those near the
// screen in the page. A closed customer is one row tall; an open one
// adds a row per LD — both heights measured from rendered groups.
let cifRowH = 38;
let cifLdH = 33;
let cifMeasured = false;
const cifVirtual = new ArrVirtualList({
    box: document.getElementById("arrCifTableWrap"),
    container: arrCifTable,
    keep: [arrCifTable.tHead],
    makeSpacer: () => {
        const tb = document.createElement("tbody");
        tb.className = "arr-vspace";
        tb.setAttribute("aria-hidden", "true");
        tb.innerHTML = `<tr><td colspan="${CIF_COLS}"></td></tr>`;
        return tb;
    },
    build: i => buildGroupTbody(arrGroups[i], i),
    heightOf: i => {
        const g = arrGroups[i];
        return cifRowH + (g && arrExpandedGroups.has(g.key) ? g.rows.length * cifLdH : 0);
    },
    measure: items => {
        if (cifMeasured || !items.length) return false;
        cifMeasured = true;
        const head = items.map(tb => tb.querySelector("tr.arr-cif-row")).filter(Boolean);
        const ld = items.flatMap(tb => [...tb.querySelectorAll("tr.arr-cif-ld")]);
        const avg = els => els.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0) / els.length;
        let changed = false;
        if (head.length) { const h = avg(head); if (h > 0 && Math.abs(h - cifRowH) >= 0.5) { cifRowH = h; changed = true; } }
        if (ld.length) { const h = avg(ld); if (h > 0 && Math.abs(h - cifLdH) >= 0.5) { cifLdH = h; changed = true; } }
        return changed;
    }
});

function renderCifTable(rows) {
    cifVirtual.stop();
    arrCifTable.querySelectorAll("tbody").forEach(tb => tb.remove());
    renderedGroupCount = 0;
    arrGroups = applyCifSort(buildGroups(rows));
    arrGroupByKey = new Map(arrGroups.map(g => [g.key, g]));

    if (!arrGroups.length) {
        const tb = document.createElement("tbody");
        tb.innerHTML = `<tr class="row-empty"><td colspan="${CIF_COLS}">${escapeHtml(t("arrears.cardNoData"))}</td></tr>`;
        arrCifTable.appendChild(tb);
        const note = document.getElementById("renderedCountNote");
        if (note) note.textContent = "";
        return;
    }
    // Every customer is "shown" (virtual): only those near the screen are in the page.
    renderedGroupCount = arrGroups.length;
    cifMeasured = false;
    cifVirtual.reset(arrGroups.length);
    const note = document.getElementById("renderedCountNote");
    if (note) note.textContent = `បង្ហាញទាំងអស់ ${arrGroups.length.toLocaleString()} CIF (${currentRows.length.toLocaleString()} LD)`;
    window.ArrScroll?.lockSoon(arrCifTable, () =>
        longestIndexes(arrGroups, g => ({ customer: g.customer, cif: g.cif, phone: g.phone, coId: g.coId, promise: g.promise, worstClass: g.worstClass }))
            .map(i => ({ parent: arrCifTable, node: buildGroupTbody(arrGroups[i], i) })));
}

arrCifTable?.addEventListener("click", (e) => {
    if (e.target.closest(".arr-gps-link")) return;   // the map opens; no row action
    const ldRow = e.target.closest("tr.arr-cif-ld[data-index]");
    if (ldRow) {
        const row = currentRows[Number(ldRow.dataset.index)];
        const group = arrGroupByKey.get(ldRow.closest(".arr-group").dataset.key);
        if (!row) return;
        arrCifTable.querySelectorAll(".row-selected").forEach(r => r.classList.remove("row-selected"));
        ldRow.classList.add("row-selected");
        arrRowTap(row, group ? group.rows : null);
        return;
    }
    const head = e.target.closest("tr.arr-cif-row");
    if (head) toggleGroup(head.closest(".arr-group"));
});

function setArrearsGroupMode(mode) {
    if (mode === arrGroupMode) return;
    arrGroupMode = mode;
    try { localStorage.setItem("arr_group", mode); } catch (e) {}
    applyArrearsViewMode();
    if (arrViewMode === "card") renderCards(currentRows);
    else if (mode === "cif") renderCifTable(currentRows);
    else if (arrTableStale) renderTableView(currentRows);
    else {
        const note = document.getElementById("renderedCountNote");
        if (note) note.textContent = renderedCount < currentRows.length
            ? `កំពុងបង្ហាញ ${renderedCount.toLocaleString()} នៃ ${currentRows.length.toLocaleString()} — រំកិលចុះក្រោមដើម្បីមើលបន្ថែម`
            : `បង្ហាញទាំងអស់ ${currentRows.length.toLocaleString()}`;
    }
}

document.getElementById("arrGroupLdBtn")?.addEventListener("click", () => setArrearsGroupMode("ld"));
document.getElementById("arrGroupCifBtn")?.addEventListener("click", () => setArrearsGroupMode("cif"));

function applyArrearsViewMode() {
    document.body.classList.toggle("arr-view-card", arrViewMode === "card");
    document.body.classList.toggle("arr-group-cif", arrGroupMode === "cif");
    document.getElementById("arrGroupLdBtn")?.classList.toggle("active", arrGroupMode === "ld");
    document.getElementById("arrGroupCifBtn")?.classList.toggle("active", arrGroupMode === "cif");
    document.getElementById("arrViewCardBtn")?.classList.toggle("active", arrViewMode === "card");
    document.getElementById("arrViewTableBtn")?.classList.toggle("active", arrViewMode === "table");
    updateSortUi();
}

// ========================================
// CARD SORT
// The tables sort from their headers; the card views get a ⇅ button
// that opens a sheet with the fields a card shows. Same state as the
// table of the same mode (LD -> arrearsSortState, CIF -> cifSortState),
// so switching views keeps the order, and ‹ › in the Reason panel
// follows it. A chip under the toolbar shows the active sort.
// ========================================

function cardSortOptions() {
    // [key, type, default direction, label]
    return arrGroupMode === "cif"
        ? [
            ["day", "number", -1, t("arrears.sortDay")],
            ["osUsd", "number", -1, "OS (USD)"],
            ["loanNumber", "number", -1, t("arrears.sortLdCount")],
            ["reasonPct", "number", 1, "Reason Arrear", t("arrears.sortReasonHint")],
            ["promiseRank", "number", -1, "Promise Status"],
            ["customer", "text", 1, t("arrears.sortCustomer")]
        ]
        : [
            ["day", "number", -1, t("arrears.sortDay")],
            ["arreas", "number", -1, "Arrears"],
            ["osUsd", "number", -1, "OS (USD)"],
            ["akSolution", "text", 1, "Reason Arrear", t("arrears.sortReasonHint")],
            ["alFollowup", "date", 1, t("arrears.sortPromiseDate")],
            ["customer", "text", 1, t("arrears.sortCustomer")]
        ];
}

function currentCardSort() {
    return arrGroupMode === "cif" ? cifSortState : arrearsSortState;
}

function setCardSort(state) {
    if (arrGroupMode === "cif") setCifSort(state);
    else setLdSort(state);
}

function sortLabelFor(key) {
    const opt = cardSortOptions().find(o => o[0] === key);
    if (opt) return opt[3];
    // set from a table header the sheet doesn't list
    const th = document.querySelector(`#${arrGroupMode === "cif" ? "arrCifHeadRow" : "arrearsHeadRow"} th[data-sort-key="${CSS.escape(key)}"]`);
    return th ? th.textContent.trim() : key;
}

function updateSortUi() {
    const state = currentCardSort();
    document.getElementById("arrSortBtn")?.classList.toggle("is-sorted", !!state.key);
    const row = document.getElementById("arrSortChipRow");
    const chip = document.getElementById("arrSortChip");
    if (row && chip) {
        row.hidden = !state.key;
        if (state.key) chip.textContent = `${t("arrears.sortChip")} ${sortLabelFor(state.key)} ${state.dir === 1 ? "▲" : "▼"}`;
    }
    if (document.getElementById("arrSortBackdrop")?.classList.contains("show")) renderSortSheet();
}

function renderSortSheet() {
    const state = currentCardSort();
    const list = document.getElementById("arrSortOptions");
    list.innerHTML = cardSortOptions().map(([key, , , label, hint]) => `
        <button type="button" role="radio" aria-checked="${state.key === key}"
            class="arr-sort-option ${state.key === key ? "active" : ""}" data-sort-key="${key}">
            <span class="arr-sort-radio" aria-hidden="true"></span>
            <span class="arr-sort-label">${escapeHtml(label)}${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</span>
            ${state.key === key ? `<span class="arr-sort-arrow">${state.dir === 1 ? "▲" : "▼"}</span>` : ""}
        </button>`).join("");
    document.querySelectorAll("[data-sort-dir]").forEach(b => {
        b.classList.toggle("active", !!state.key && Number(b.dataset.sortDir) === state.dir);
        b.disabled = !state.key;
    });
}

function openSortSheet() {
    renderSortSheet();
    document.getElementById("arrSortBackdrop").classList.add("show");
}

function closeSortSheet() {
    document.getElementById("arrSortBackdrop").classList.remove("show");
}

document.getElementById("arrSortBtn")?.addEventListener("click", openSortSheet);
document.getElementById("arrSortChip")?.addEventListener("click", openSortSheet);
document.getElementById("arrSortChipX")?.addEventListener("click", () => setCardSort(null));
document.getElementById("btnArrSortDefault")?.addEventListener("click", () => setCardSort(null));
document.getElementById("btnArrSortDone")?.addEventListener("click", closeSortSheet);
document.getElementById("btnArrSortCloseX")?.addEventListener("click", closeSortSheet);
document.getElementById("arrSortBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "arrSortBackdrop") closeSortSheet();
});

document.getElementById("arrSortOptions")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sort-key]");
    if (!btn) return;
    const opt = cardSortOptions().find(o => o[0] === btn.dataset.sortKey);
    if (!opt) return;
    const state = currentCardSort();
    // picking the active field again flips the direction
    const dir = state.key === opt[0] ? -state.dir : opt[2];
    setCardSort({ key: opt[0], type: opt[1], dir });
});

document.querySelectorAll("[data-sort-dir]").forEach(btn => btn.addEventListener("click", () => {
    const state = currentCardSort();
    if (!state.key) return;
    setCardSort({ ...state, dir: Number(btn.dataset.sortDir) });
}));

function setArrearsViewMode(mode) {
    if (mode === arrViewMode) return;
    arrViewMode = mode;
    try { localStorage.setItem("arr_view", mode); } catch (e) {}
    applyArrearsViewMode();
    if (mode === "card") renderCards(currentRows);
    else if (arrGroupMode === "cif") renderCifTable(currentRows);
    else if (arrTableStale) renderTableView(currentRows);
    else {
        // table DOM already current — just restore its count note
        const note = document.getElementById("renderedCountNote");
        if (note) note.textContent = renderedCount < currentRows.length
            ? `កំពុងបង្ហាញ ${renderedCount.toLocaleString()} នៃ ${currentRows.length.toLocaleString()} — រំកិលចុះក្រោមដើម្បីមើលបន្ថែម`
            : `បង្ហាញទាំងអស់ ${currentRows.length.toLocaleString()}`;
    }
}

// Print / Export PDF capture the table, so make sure it's
// the one on screen (and up to date) first.
function ensureTableView() {
    setArrearsViewMode("table");
    setArrearsGroupMode("ld");
}

syncSortHeader("arrearsHeadRow", arrearsSortState);
syncSortHeader("arrCifHeadRow", cifSortState);

document.getElementById("arrViewCardBtn")?.addEventListener("click", () => setArrearsViewMode("card"));
document.getElementById("arrViewTableBtn")?.addEventListener("click", () => setArrearsViewMode("table"));
applyArrearsViewMode();

// ========================================
// SURGICAL SINGLE-ROW UPDATE
// After saving a Reason Arrear, only 6 cells on ONE row can have
// actually changed (Promise Status, មុខរបរ, មូលហេតុ/ដំណោះស្រាយ,
// ថ្ងៃសន្យាសង, User, DateBackUpReasonArrear). Calling the full
// renderTable(currentRows) for that was rebuilding the entire visible
// table (up to ~2871 rows) just to reflect one row's change — this
// updates only the matching cells on the matching <tr> directly.
// Column indexes below (0-based) must match the <td> order in
// renderTable()'s template exactly — if that template's column order
// ever changes, these indexes need updating too.
// ========================================

function updateRowInTable(row) {
    const idx = currentRows.indexOf(row);
    if (idx === -1) return false; // row isn't in the currently-filtered view — nothing on screen to update

    if (arrViewMode !== "card" && arrGroupMode === "cif") {
        arrTableStale = true;
        return refreshGroupOf(row);
    }

    if (arrViewMode === "card") {
        // The table isn't on screen; redraw just this one card, and
        // rebuild the table from currentRows when it's next shown.
        arrTableStale = true;
        if (arrGroupMode === "cif") return refreshGroupOf(row);
        const card = arrCardList.querySelector(`.arr-card[data-index="${idx}"]`);
        if (!card) return false;
        card.replaceWith(buildCardElement(row, idx));
        return true;
    }

    const tr = tbodyArrears.querySelector(`tr[data-index="${idx}"]`);
    if (!tr) return false;

    const cells = tr.children;
    // Cells by their column's header key (stays right when columns move).
    const ix = {};
    document.querySelectorAll("#arrearsHeadRow th").forEach((th, i) => { if (th.dataset.sortKey) ix[th.dataset.sortKey] = i; });
    const need = ["promiseStatus", "rOccLoan", "rOccNow", "rPurpose", "rReason", "rSolution", "alFollowup", "user", "dateBackup"];
    if (need.some(k => ix[k] == null || !cells[ix[k]])) return false; // structure looks unexpected: full render

    const promiseCss = promiseCellCssClass(row.promiseStatus);
    const followupCss = promiseCss || "cell-followup-default";
    const pendingCss = row.__pendingSubmit ? " cell-pending-local" : "";

    cells[ix.promiseStatus].textContent = row.promiseStatus;
    cells[ix.promiseStatus].className = promiseCss;

    // មុខរបរពេលខ្ចី, មុខរបរបច្ចុប្បន្ន, គោលបំណង, មូលហេតុ, ដំណោះស្រាយ
    ["rOccLoan", "rOccNow", "rPurpose", "rReason", "rSolution"].forEach(k => {
        cells[ix[k]].textContent = row[k] || "";
        cells[ix[k]].className = followupCss + pendingCss;
    });

    cells[ix.alFollowup].textContent = formatRowDateDMY(row.alFollowup); // ថ្ងៃសន្យាសង
    cells[ix.alFollowup].className = followupCss + pendingCss;

    cells[ix.user].textContent = row.user;

    cells[ix.dateBackup].textContent = formatRowDateTime12h(row.dateBackup); // DateBackUpReasonArrear

    return true;
}

// ========================================
// ROW CLICK -> Reason Arrear or Account Blocking (arrears-row-actions.js;
// roles that can't block go straight to Work to complete)
// ========================================

// GPS saved with the loan's Reason Arrear (an unsent local edit wins in
// row.gps too): "lat, lng", a link that opens the map.
function gpsCellHtml(text) {
    const g = window.ReasonKit && text ? ReasonKit.parseGps(text) : null;
    if (!g) return escapeHtml(text || "");
    const ll = `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}`;
    return `<a class="arr-gps-link" href="https://www.google.com/maps?q=${g.lat},${g.lng}" target="_blank" rel="noopener">${escapeHtml(ll)}</a>`;
}

tbodyArrears.addEventListener("click", (e) => {
    if (e.target.closest(".arr-gps-link")) return;   // the map opens; no row action
    // A mouse click selects the cell (arrears-grid.js); Enter / double-click opens.
    if (window.ArrGrid && ArrGrid.takesClick()) return;
    const tr = e.target.closest("tr[data-index]");
    if (!tr) return;

    const idx = Number(tr.dataset.index);
    const row = currentRows[idx];
    if (!row) return;

    document.querySelectorAll("#tbodyArrears tr").forEach(r => r.classList.remove("row-selected"));
    tr.classList.add("row-selected");

    arrRowTap(row);
});

// ========================================
// REASON ARREAR — VIEW (fetch fresh data from MongoDB)
// Mirrors the VBA sheet's ViewReasonArreas_Mongo: pulls the canonical
// aj/ak/al/uploadedBy/uploadedAt for a batch of Concate keys and
// overlays it onto the in-memory rows. Used both after saving a
// single row, and to refresh the whole table's Reason Arrear columns
// on load (since arreast24byco only reflects reasonarrear as of the
// last Excel Upload_ArreasT24ByCO sync — this keeps the web app's
// display current even when it's ahead of that sync).
// ========================================

// Shared with Master Data > Work to complete — see assets/js/reason-kit.js.
function fetchReasonArrearData(concateValues) {
    return ReasonKit.fetchReasons(concateValues, arrearsToken);
}

// VBA StatusFromDate ("Today_Payment" / "Upcoming_left: N Days" /
// "Expired: N Days") — in assets/js/reason-kit.js.
function computeStatusFromDate(alFollowupDMY) {
    return ReasonKit.computeStatus(alFollowupDMY);
}

// The five reason fields (layout v2) shown as their own columns, like
// the workbook's AJ..AN: split from the combined texts (the server keeps
// them in step), the purpose from the record / draft when known.
function setReasonParts(row, purpose) {
    const occ = ReasonKit.splitOccupation(row.ajReason);
    const rea = ReasonKit.splitReason(row.akSolution);
    row.rOccLoan = occ.occupationLoan;
    row.rOccNow = occ.occupationNow;
    row.rReason = rea.reason;
    row.rSolution = rea.solution;
    if (purpose !== undefined) row.rPurpose = String(purpose || "");
    else if (row.rPurpose === undefined) row.rPurpose = "";
}

// The five reason cells of a row (LD table / CIF LD rows).
function reasonPartCells(row, css) {
    return ["rOccLoan", "rOccNow", "rPurpose", "rReason", "rSolution"]
        .map(k => `<td class="${css}">${escapeHtml(row[k] || "")}</td>`).join("");
}

function applyReasonArrearOverlay(rows, map) {
    rows.forEach(row => {
        if (row.concate) {
            const found = map.get(row.concate);
            if (found) {
                row.ajReason = found.aj || "";
                row.akSolution = found.ak || "";
                setReasonParts(row, found.purpose);
                row.alFollowup = found.al ? formatRowDateDMY(found.al) : "";
                row.user = found.uploadedBy || row.user;
                row.dateBackup = found.uploadedAt || row.dateBackup;
                row.gps = found.gps || "";
            }
        }

        // Mirrors VBA's RefreshReasonArrearStatus — recomputed for
        // EVERY row (not just ones with a fresh overlay match), using
        // whatever alFollowup currently holds, exactly matching how
        // the VBA sub does a blanket refresh over the whole sheet.
        // This is what was missing: after a save, the reason/date
        // fields updated but Promise Status stayed stale until the
        // next full page reload.
        row.promiseStatus = computeStatusFromDate(row.alFollowup);
    });
}

// ========================================
// LOCAL PENDING REASON CHANGES
// Save (on Work to complete) doesn't hit the server at all — it writes
// to localStorage instantly. Submit Reason (or the global Submit All
// button) is what actually pushes everything to the server, in one
// batch, whenever the user is ready. This is the whole point: saving
// used to mean a ~10s network round-trip per row; now it's instant,
// and the network cost only happens once, however many rows were
// edited in between.
// ========================================

// The store itself (localStorage "cmpro_pending_reasons") lives in
// assets/js/reason-kit.js, shared with Master Data > Work to complete,
// so a draft saved on either page shows on both.
function getPendingReasonsMap() { return ReasonKit.getPending(); }
function removePendingReasons(concates) { ReasonKit.removePending(concates); }
function getPendingCount() { return ReasonKit.pendingCount(); }
ReasonKit.onPendingChange(() => updatePendingBadge());

function updatePendingBadge() {
    const count = getPendingCount();
    const pendingRow = document.getElementById("pendingRow");
    const pendingCountEl = document.getElementById("pendingCount");
    if (pendingCountEl) pendingCountEl.textContent = count.toLocaleString();
    if (pendingRow) pendingRow.style.display = count > 0 ? "flex" : "none";
}

// Applies any locally-saved-but-not-yet-submitted changes on top of
// the given rows — local edits represent the user's most recent
// intent and take priority over whatever the server currently has.
// Called once after every load, so pending work survives a refresh
// or even closing the browser before submitting.
function applyPendingReasonsToRows(rows) {
    const map = getPendingReasonsMap();
    if (!Object.keys(map).length) return;

    rows.forEach(row => {
        if (!row.concate || !map[row.concate]) return;
        const pending = map[row.concate];
        row.ajReason = pending.aj || "";
        row.akSolution = pending.ak || "";
        setReasonParts(row, typeof pending.purpose === "string" ? pending.purpose : undefined);
        row.alFollowup = pending.al ? formatRowDateDMY(pending.al) : "";
        row.promiseStatus = computeStatusFromDate(row.alFollowup);
        if (typeof pending.gps === "string") row.gps = pending.gps;   // GPS column
        row.__pendingSubmit = true;
    });
}

// Batch-submits ALL pending local changes in one request (chunked at
// 1000, matching the VBA module's own UP_CHUNK), then re-fetches the
// confirmed data and clears the local pending store for whatever
// succeeded.
async function submitAllPendingReasons() {
    const map = getPendingReasonsMap();
    const concates = Object.keys(map);

    if (!concates.length) {
        notify("មិនមានទិន្នន័យត្រូវដាក់ស្នើទេ", "warning");
        return;
    }

    const uploadedBy =
        JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").fullname
        || "unknown";

    if (typeof showAppLoading === "function") {
        showAppLoading(`កំពុងដាក់ស្នើ ${concates.length} កំណត់ត្រា...`);
    }

    try {
        const review = await ReasonKit.upsertPending(concates, map, arrearsToken, uploadedBy);

        // Mirror VBA: after the upsert, pull the confirmed data back
        // (View step) rather than trusting the upsert response alone.
        const reasonMap = await fetchReasonArrearData(concates);
        concates.forEach(concate => {
            const row = allRows.find(r => r.concate === concate);
            if (row) {
                applyReasonArrearOverlay([row], reasonMap);
                row.__pendingSubmit = false;
            }
        });

        removePendingReasons(concates);
        renderTable(currentRows); // multiple rows changed — full re-render is correct here

        notify(`បានដាក់ស្នើដោយជោគជ័យ (${concates.length})`, "success");
        const reviewNote = ReasonKit.reviewNote(review);
        if (reviewNote) setTimeout(() => notify(reviewNote, "warning"), 600);
    } catch (err) {
        console.error(err);
        notify(err.message || "ការដាក់ស្នើបរាជ័យ — ទិន្នន័យនៅតែរក្សាទុកក្នុងម៉ាស៊ីន", "error");
        // deliberately NOT clearing pending storage on failure — the
        // user's edits stay safe locally and they can retry submit
    } finally {
        if (typeof hideAppLoading === "function") {
            hideAppLoading();
        }
    }
}

// Discards local pending edits for the given concate values, restoring
// each affected row to whatever the server currently has (or blank,
// if the server has no record at all for that row). Used by both the
// global "បោះបង់" button.
async function cancelPendingReasons(concates) {
    if (!concates.length) return;

    if (typeof showAppLoading === "function") {
        showAppLoading("កំពុងបោះបង់...");
    }

    try {
        const reasonMap = await fetchReasonArrearData(concates);
        concates.forEach(concate => {
            const row = allRows.find(r => r.concate === concate);
            if (!row) return;

            const found = reasonMap.get(concate);
            if (found) {
                row.ajReason = found.aj || "";
                row.akSolution = found.ak || "";
                setReasonParts(row, found.purpose);
                row.alFollowup = found.al ? formatRowDateDMY(found.al) : "";
                row.user = found.uploadedBy || "";
                row.dateBackup = found.uploadedAt || "";
            } else {
                row.ajReason = "";
                row.akSolution = "";
                setReasonParts(row, "");
                row.alFollowup = "";
            }
            row.promiseStatus = computeStatusFromDate(row.alFollowup);
            row.__pendingSubmit = false;
        });
    } catch (err) {
        console.error("[cancel pending] failed to restore server state:", err);
        notify("មិនអាចទាញយកទិន្នន័យដើម — ការកែប្រែក្នុងម៉ាស៊ីនត្រូវបានលុបទោះជាយ៉ាងណា", "warning");
    } finally {
        if (typeof hideAppLoading === "function") {
            hideAppLoading();
        }
    }

    removePendingReasons(concates);
    renderTable(currentRows);
}

document.getElementById("btnCancelAllPending")?.addEventListener("click", async () => {
    const concates = Object.keys(getPendingReasonsMap());
    if (!concates.length) return;

    if (!confirm(`តើអ្នកពិតជាចង់បោះបង់ការកែប្រែក្នុងម៉ាស៊ីនចំនួន ${concates.length} ដែរឬទេ?`)) return;

    await cancelPendingReasons(concates);
    notify("បានបោះបង់ការកែប្រែក្នុងម៉ាស៊ីនទាំងអស់", "success");
});


// Global "Submit All" button: pushes every draft saved on this phone
// (here or on Work to complete — they share the pending store).
document.getElementById("btnSubmitAllPending")?.addEventListener("click", submitAllPendingReasons);

// ========================================
// TOOLBAR ACTIONS
// ========================================

async function refreshArrears() {
    arrearsReasonsAt = 0;
    if (typeof showAppLoading === "function") {
        // Progress mode: % bar driven by the row pages as they arrive,
        // and the topbar / bottom nav stay usable meanwhile.
        showAppLoading("Loading arrears data...", { progress: true, key: `arrears:${arrearsScopeMode}` });
    }

    try {
        const [rows, balanceDg] = await Promise.all([
            fetchAllArrearsRows(),
            fetchBalanceDg(),
            fetchArrearsInfo()
        ]);
        rows.forEach(r => { r.balanceDg = balanceDg.get(balanceDgKey(r.cif)) ?? null; });
        allRows = rows;
    } catch (err) {
        console.error(err);
        notify(err.message || "Failed to load arrears data.", "error");
        tbodyArrears.innerHTML = `<tr class="row-empty"><td colspan="34">Failed to load data</td></tr>`;
        arrCardList.innerHTML = `<div class="arr-card-empty">Failed to load data</div>`;
        if (typeof hideAppLoading === "function") hideAppLoading();
        return;
    }

    // Local pending (unsubmitted) edits take priority over whatever
    // the server has — they represent the user's most recent intent,
    // not yet sent anywhere. Applied here too (before the overlay
    // fetch below completes) so pending work is visible immediately,
    // not just after the background overlay finishes.
    applyRecentSubmits(allRows);
    applyPendingReasonsToRows(allRows);
    updatePendingBadge();

    // Show the table right away with bulk data — don't make the user
    // wait for the (separate, slower) Reason Arrear overlay too. This
    // is the biggest perceived-speed win: the table is usable in one
    // fetch's time instead of two sequential fetches' time.
    populateFilterOptions();
    const back = arrearsReturn;
    arrearsReturn = null;
    if (back) {
        restoreArrearsFilters(back.filters);
        const row = allRows.find(r => r.concate === back.concate);
        if (row && arrGroupMode === "cif") arrExpandedGroups.add(groupKeyOf(row));
    }
    applyFilters();
    if (typeof hideAppLoading === "function") hideAppLoading();
    if (back) {
        revealArrearsRow(back.concate);
        if (back.summary) restoreNoReasonSummary(back.summary);
        showWorkFlash();
    }

    // Mirrors VBA's ViewReasonArreas_Mongo: the bulk row data above
    // only reflects Reason Arrear as of the last Excel
    // Upload_ArreasT24ByCO sync — overlay the canonical, current data
    // from the reasonarrear collection on top so saves made through
    // this web app show up immediately, not just after the next
    // Excel sync. Runs in the background now — failures here are
    // non-fatal (the table already works fine with bulk data alone),
    // so this just logs rather than showing an error to the user.
    try {
        const concates = allRows.map(r => r.concate).filter(Boolean);
        const reasonMap = await fetchReasonArrearData(concates);
        applyReasonArrearOverlay(allRows, reasonMap);
        applyPendingReasonsToRows(allRows); // re-apply — local pending still wins over the fresh server overlay
        applyFilters(); // quiet re-render with the fresher data
        if (back && !back.summary) revealArrearsRow(back.concate); // keep the loan in view
        if (back && back.summary) refreshOpenNoReasonSummary();
        arrearsReasonsAt = Date.now();
    } catch (err) {
        console.error("[reasonarrear overlay] failed, table still shows bulk data:", err);
    }
    openPendingWorkLink();
}

// ?work=unfilled|expired|outarea[&branch=…] (from a Smart Alert /
// Officer Reminder detail page) opens "ការងារត្រូវបំពេញ" on that tab
// once the data — Reason Arrear overlay included — is in. Once only.
let pendingWorkLink = (() => {
    const p = new URLSearchParams(location.search);
    const kind = p.get("work");
    return ["unfilled", "expired", "outarea"].includes(kind) ? { kind, branch: p.get("branch") || "" } : null;
})();

// Editing out-of-area loans needs upload permission (Admin / User, as
// the backend's canUpload); everyone else gets the editor read-only.
const outAreaCanEdit = (() => {
    try {
        const r = String(JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").role || "").toLowerCase();
        return r === "admin" || r === "user";
    } catch (e) {
        return false;
    }
})();

// Old ?outarea=1 links (the editor used to open here from Master Data)
// go to its own page now.
if (new URLSearchParams(location.search).get("outarea") === "1") {
    location.replace("/CM_Pro/pages/masterdata/outarea.html");
}

function openPendingWorkLink() {
    if (!pendingWorkLink) return;
    const { kind, branch } = pendingWorkLink;
    pendingWorkLink = null;
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
    noReasonKind = kind;
    populateNoReasonBranchFilter();
    const sel = document.getElementById("noReasonBranchFilter");
    if (sel && branch && [...sel.options].some(o => o.value === branch)) sel.value = branch;
    showNoReasonSummary();
}

// ========================================
// EXPORT EXCEL / PDF (arrears-export.js draws the files)
// Both export every row of the current filter, in the table's order,
// with the table's number formats and colours, in the Krasar font.
//   Excel: an LD sheet and a CIF sheet (a row per customer), both
//          No … ថ្ងៃសន្យាសង; the view on screen comes first
//   PDF:   No … Ministry — the LD table, or the CIF one when CIF is on
// Free text goes into Excel as text cells, never formulas, so a note
// that starts with "=" can't become a live formula.
// ========================================

const EXPORT_TITLE = "ឥណទានយឺតយ៉ាវប្រចាំថ្ងៃ (Daily Arrears)";
const exportEn = () => (localStorage.getItem("cm_language") || "km") === "en";
const exportL = (km, en) => (exportEn() ? en : km);

const CLASS_STYLE = {
    "row-class-loss": { fill: "#8B0000", color: "#FFFFFF" },
    "row-class-doubtful": { fill: "#FF0000", color: "#FFFFFF" },
    "row-class-substandard": { fill: "#FFA500" },
    "row-class-specialmention": { fill: "#FFFF00" }
};
const PROMISE_STYLE = {
    "cell-promise-today": { fill: "#FFFF00" },
    "cell-promise-upcoming": { fill: "#92D050" },
    "cell-promise-expired": { fill: "#FF0000", color: "#FFFFFF" }
};
const exportClassStyle = cls => CLASS_STYLE[classRowCssClass(cls)] || null;
const exportPromiseStyle = p => PROMISE_STYLE[promiseCellCssClass(p)] || null;

// "1,234.5" -> 1234.5; text that isn't a number stays text.
function exportNum(value) {
    const s = String(value ?? "").replace(/,/g, "").trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : String(value);
}
const exportAmountText = v => { const n = exportNum(v); return typeof n === "number" ? arrFormatAmount(n) : (n ?? ""); };
const exportIntText = v => { const n = exportNum(v); return typeof n === "number" ? String(Math.round(n)) : (n ?? ""); };
const exportDate = v => parseFlexibleDate(v) || (v ? String(v) : null);

// The LD table's columns, No … ថ្ងៃសន្យាសង, same colours as buildRowElement().
function ldExportCols(rows) {
    const dupCounts = new Map();
    rows.forEach(r => dupCounts.set(r.customer, (dupCounts.get(r.customer) || 0) + 1));
    const text = key => ({ type: "text", value: r => (r[key] ?? "") === "" ? null : String(r[key]) });
    const amount = key => ({ type: "num", value: r => exportNum(r[key]), text: r => exportAmountText(r[key]) });
    const followup = r => exportPromiseStyle(r.promiseStatus) || { fill: "#DCE6F1" };
    return [
        { label: "No", type: "int", align: "center", value: (r, i) => i + 1, style: r => exportClassStyle(r.class) },
        { label: "Customer", ...text("customer"), maxPx: 360, style: r => (dupCounts.get(r.customer) || 0) > 1 ? { fill: "#FAC090" } : null },
        { label: "Loan Number", ...text("loanNumber") },
        { label: "Location", ...text("location"), maxPx: 380 },
        { label: "DisDate", type: "date", align: "center", value: r => exportDate(r.disDate), text: r => formatRowDateDMY(r.disDate) },
        { label: "Prn.OS", ...amount("prnOS") },
        { label: "Int.OS", ...amount("intOS") },
        { label: "Prn.Due", ...amount("prnDue") },
        { label: "Int.Due", ...amount("intDue") },
        { label: "Penalty", ...amount("penalty") },
        { label: "Arreas", ...amount("arreas"), style: r => (parseFloat(r.arreas) || 0) > 0 ? { color: "#C0392B", bold: true } : null },
        { label: "Day", type: "int", align: "center", value: r => exportNum(r.day), text: r => exportIntText(r.day), style: r => exportClassStyle(r.class) },
        { label: "Class", type: "text", value: r => r.class || null },
        {
            label: "Balnce", ...amount("balance"),
            style: r => r.pd === "Balanced_PD" ? { fill: "#C6EFCE", color: "#FF0000", bold: true }
                : (parseFloat(r.balance) || 0) < 0 ? { color: "#C0392B", bold: true } : null
        },
        { label: "Balance DG", type: "num", value: r => r.balanceDg ?? "-", text: r => balanceDgText(r.balanceDg) },
        { label: "Account Loan", ...text("accountLoan") },
        { label: "Tell", type: "text", value: r => formatPhone(r.tell) || null },
        { label: "CIF", ...text("cif") },
        { label: "Occu", ...text("occu") },
        { label: "Ministry", ...text("ministry"), maxPx: 380 },
        // ---- the PDF stops here ----
        { label: "Promise Status", ...text("promiseStatus"), style: r => exportPromiseStyle(r.promiseStatus) },
        { label: "CO_ID", ...text("coId") },
        { label: "CO_Response", ...text("coResponse") },
        { label: "CIF_អ្នករួមខ្ចី", ...text("cifCoborrower") },
        { label: "Product Type", ...text("product") },
        { label: "GPS", type: "text", value: r => gpsText(r.gps) || null },
        { label: "មុខរបរពេលខ្ចី", ...text("rOccLoan"), style: followup, maxChars: 30 },
        { label: "មុខរបរបច្ចុប្បន្ន", ...text("rOccNow"), style: followup, maxChars: 30 },
        { label: "គោលបំណងប្រើប្រាស់", ...text("rPurpose"), style: followup, maxChars: 30 },
        { label: "មូលហេតុ", ...text("rReason"), style: followup, maxChars: 50 },
        { label: "ដំណោះស្រាយ", ...text("rSolution"), style: followup, maxChars: 50 },
        { label: "ថ្ងៃសន្យាសង", type: "date", align: "center", value: r => exportDate(r.alFollowup), text: r => formatRowDateDMY(r.alFollowup), style: followup }
    ];
}
const LD_PDF_LAST = "Ministry";
// GPS as "lat, lng" for the export (as typed when it doesn't read).
function gpsText(text) {
    const g = window.ReasonKit && text ? ReasonKit.parseGps(text) : null;
    return g ? `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}` : String(text || "");
}

// The CIF table's columns, No … ថ្ងៃសន្យាសង: one row per customer, as on
// screen with no customer opened — Loan Number is the LD count, amounts
// are added up per currency (a line per currency when mixed), the
// other columns show the value every LD shares. The PDF stops at Ministry.
function cifExportCols() {
    const shared = key => ({ type: "text", value: g => cifSharedValue(g.rows, key) || null });
    // One currency: a number. Mixed: a line per currency, like the table.
    const groupAmount = (g, key) => {
        const entries = Object.entries(cifAmountTotals(g.rows, key));
        if (entries.length === 1) return entries[0][1];
        return entries.map(([ccy, v]) => `${arrFormatAmount(v)}${ccy ? " " + ccy : ""}`).join("\n");
    };
    const amount = key => ({ type: "num", value: g => groupAmount(g, key), text: g => exportAmountText(groupAmount(g, key)) });
    const anyAmount = (g, key, test) => Object.values(cifAmountTotals(g.rows, key)).some(test);
    // Reason cells: the latest saved values (as in the table), or
    // "0 / y LD" when none of the LDs has one yet.
    const followup = g => (cifReason(g.rows).any ? exportPromiseStyle(g.promise) || { fill: "#DCE6F1" } : null);
    const reason = (g, key) => cifReason(g.rows)[key];
    return [
        { label: "No", type: "int", align: "center", value: (g, i) => i + 1, style: g => exportClassStyle(g.worstClass) },
        { label: "Customer", type: "text", maxPx: 360, value: g => g.customer || "-" },
        { label: "Loan Number", type: "text", align: "center", value: g => (g.totalLd > g.rows.length ? `${g.rows.length} / ${g.totalLd} LD` : `${g.rows.length} LD`) },
        { label: "OS (USD)", type: "num", value: g => g.osUsd, text: g => arrFormatAmount(g.osUsd), style: () => ({ bold: true }) },
        { label: "Location", ...shared("location"), maxPx: 380 },
        { label: "DisDate", type: "date", align: "center", value: g => exportDate(cifSharedValue(g.rows, "disDate")), text: g => formatRowDateDMY(cifSharedValue(g.rows, "disDate")) },
        { label: "Prn.OS", ...amount("prnOS") },
        { label: "Int.OS", ...amount("intOS") },
        { label: "Prn.Due", ...amount("prnDue") },
        { label: "Int.Due", ...amount("intDue") },
        { label: "Penalty", ...amount("penalty") },
        { label: "Arreas", ...amount("arreas"), style: g => (anyAmount(g, "arreas", v => v > 0) ? { color: "#C0392B", bold: true } : null) },
        { label: "Day", type: "int", align: "center", value: g => g.maxDay, text: g => g.maxDay ?? "-", style: g => exportClassStyle(g.worstClass) },
        { label: "Class", type: "text", value: g => g.worstClass || cifSharedValue(g.rows, "class") || null },
        { label: "Balnce", ...amount("balance"), style: g => (anyAmount(g, "balance", v => v < 0) ? { color: "#C0392B", bold: true } : null) },
        { label: "Balance DG", type: "num", value: g => g.rows[0]?.balanceDg ?? "-", text: g => balanceDgText(g.rows[0]?.balanceDg) },
        { label: "Account Loan", ...shared("accountLoan") },
        { label: "Tell", type: "text", value: g => formatPhone(g.phone) || null },
        { label: "CIF", type: "text", value: g => g.cif || null },
        { label: "Occu", ...shared("occu") },
        { label: "Ministry", ...shared("ministry"), maxPx: 380 },
        // ---- the PDF stops here ----
        { label: "Promise Status", type: "text", value: g => g.promise || null, style: g => exportPromiseStyle(g.promise) },
        { label: "CO_ID", type: "text", value: g => g.coId || null },
        { label: "CO_Response", ...shared("coResponse") },
        { label: "CIF_អ្នករួមខ្ចី", ...shared("cifCoborrower") },
        { label: "Product Type", ...shared("product") },
        { label: "GPS", type: "text", value: g => gpsText(cifSharedValue(g.rows, "gps")) || null },
        {
            label: "មុខរបរពេលខ្ចី", type: "text", maxChars: 30, style: followup,
            value: g => (cifReason(g.rows).any ? reason(g, "rOccLoan") || null : `${g.withReason} / ${g.rows.length} LD`)
        },
        { label: "មុខរបរបច្ចុប្បន្ន", type: "text", maxChars: 30, style: followup, value: g => reason(g, "rOccNow") || null },
        { label: "គោលបំណងប្រើប្រាស់", type: "text", maxChars: 30, style: followup, value: g => reason(g, "rPurpose") || null },
        { label: "មូលហេតុ", type: "text", maxChars: 50, style: followup, value: g => reason(g, "rReason") || null },
        { label: "ដំណោះស្រាយ", type: "text", maxChars: 50, style: followup, value: g => reason(g, "rSolution") || null },
        {
            label: "ថ្ងៃសន្យាសង", type: "date", align: "center", style: followup,
            value: g => exportDate(reason(g, "alFollowup")),
            text: g => formatRowDateDMY(reason(g, "alFollowup"))
        }
    ];
}

// The columns up to and including Ministry (what the PDFs show).
const upToMinistry = cols => cols.slice(0, cols.findIndex(c => c.label === LD_PDF_LAST) + 1).filter(c => c.label !== "Class");

// Data date, totals and the filters in use — under the title.
function exportInfoLines(rows) {
    const cifs = new Set(rows.map(r => r.cif).filter(Boolean)).size;
    const os = rows.reduce((n, r) => n + (parseFloat(r.osUsd) || 0), 0);
    const filters = Object.entries(filterEls)
        .map(([key, el]) => {
            const vals = filterVals(key);
            if (!vals.length || !el) return "";
            const lab = document.querySelector(`label[for="${el.id}"], label[for="${el.id}Btn"]`);
            return `${(lab?.textContent || key).trim()}: ${vals.join(", ")}`;
        })
        .filter(Boolean);
    return [
        `${exportL("ទិន្នន័យថ្ងៃ", "Data as of")} ${lastUploadAtEl.textContent || "-"} · ${exportL("ដោយ", "By")} ${lastUploadByEl.textContent || "-"}`,
        `LD: ${rows.length.toLocaleString()} · CIF: ${cifs.toLocaleString()} · OS (USD): ${arrFormatAmount(os)}`,
        ...(filters.length ? [`${exportL("តម្រង", "Filters")} — ${filters.join(" · ")}`] : [])
    ];
}

function exportFooter() {
    const d = toCambodiaTime(new Date());
    const pad = n => String(n).padStart(2, "0");
    let user = "";
    try { user = JSON.parse(sessionStorage.getItem("loggedInUser") || "{}").username || ""; } catch (e) {}
    const when = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return `CM_Pro · ${exportL("នាំចេញ", "Exported")} ${when}${user ? " · " + user : ""}`;
}

// Arrear_<data date>[_<officer>]
function buildExportFilename() {
    const pad = n => String(n).padStart(2, "0");
    let datePart = "unknown-date";

    if (lastUploadAtRaw) {
        const raw = new Date(lastUploadAtRaw);
        if (!isNaN(raw.getTime())) {
            const d = toCambodiaTime(raw);
            datePart = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}_${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
        }
    }

    const officers = filterVals("officerResponse");
    const officerName = officers.length === 1 ? officers[0] : "";
    return `Arrear_${datePart}${officerName ? "_" + officerName : ""}`;
}

// Loading overlay with a % while the file is built.
async function runExport(message, build) {
    document.getElementById("arrearsMenuDropdown")?.classList.remove("show");
    if (!currentRows.length) {
        notify(t("arrears.cardNoData"), "warning");
        return;
    }
    if (typeof showAppLoading === "function") showAppLoading(message, { progress: true, key: "arrears:export" });
    const wait = exportL("សូមរង់ចាំ...", "Please wait...");
    try {
        await build(f => window.setAppLoadingProgress?.(f * 100, wait));
    } catch (err) {
        console.error("[export] failed:", err);
        notify(exportL("មិនអាចបង្កើតឯកសារបានទេ — សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកម្ដងទៀត", "Couldn't create the file — check your connection and try again."), "error");
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

function exportArrears() {
    return runExport(exportL("កំពុងបង្កើតឯកសារ Excel...", "Creating the Excel file..."), onProgress => {
        const rows = currentRows;
        const info = exportInfoLines(rows);
        const cifView = arrGroupMode === "cif";
        const ld = { name: "LD", title: EXPORT_TITLE, info, cols: ldExportCols(rows), rows };
        const cif = { name: "CIF", title: `${EXPORT_TITLE} — CIF`, info, cols: cifExportCols(), rows: applyCifSort(buildGroups(rows)) };
        // The sheet of the view on screen comes first.
        return ArrExport.excel({
            filename: `${cifView ? buildExportFilename().replace(/^Arrear_/, "Arrear_CIF_") : buildExportFilename()}.xlsx`,
            onProgress,
            sheets: cifView ? [cif, ld] : [ld, cif]
        });
    });
}

function exportPdf() {
    return runExport(exportL("កំពុងបង្កើតឯកសារ PDF...", "Creating the PDF file..."), onProgress => {
        const rows = currentRows;
        const common = { info: exportInfoLines(rows), footer: exportFooter(), onProgress };
        if (arrGroupMode === "cif") {
            return ArrExport.pdf({
                ...common,
                filename: `${buildExportFilename().replace(/^Arrear_/, "Arrear_CIF_")}.pdf`,
                title: `${EXPORT_TITLE} — CIF`,
                cols: upToMinistry(cifExportCols()),
                rows: applyCifSort(buildGroups(rows))
            });
        }
        return ArrExport.pdf({
            ...common,
            filename: `${buildExportFilename()}.pdf`,
            title: EXPORT_TITLE,
            cols: upToMinistry(ldExportCols(rows)),
            rows
        });
    });
}

document.getElementById("btnClear").addEventListener("click", () => runWithLoading(clearFilters, "កំពុងសម្អាត..."));
document.getElementById("btnRefresh").addEventListener("click", refreshArrears);
document.getElementById("btnExport").addEventListener("click", exportArrears);
document.getElementById("btnExportPdf")?.addEventListener("click", exportPdf);

window.addEventListener("afterprint", () => ldVirtual.restore());

document.getElementById("btnPrint").addEventListener("click", () => {
    ensureTableView();
    ldVirtual.renderFirst(Math.max(RENDER_BATCH_SIZE, ldVirtual.e));
    window.print();
});

// ========================================
// NO REASON ARREAR SUMMARY
// Groups the currently-filtered rows (respects whatever Branch /
// Officer / etc. filters are active) by officer, counting rows
// where Arreas > 0 and no solution (AK) has been filled in yet —
// same logic as the VBA COUNTIFS(W=officer, AK="", Q>0, U=branch).
// Team is derived from teamLeader: literal "FSRO" = FSRO team,
// anything else (a team leader's name) = Credit Officer — same
// rule as the VBA UCase(teamMarker)="FSRO" check.
// ========================================

function getTeamCategory(row) {
    return (row.teamLeader || "").trim().toUpperCase() === "FSRO" ? "FSRO" : "Credit Officer";
}

// "ការងារត្រូវបំពេញ" (work to complete) — three kinds, the same rules
// as the 9:00 / 15:00 officer reminders (CM-backend lib/officer-reminders.js):
//   unfilled  real row (has a CIF), no Solution (AK) yet — by officer name (W)
//   expired   promise date (AL) before today — by officer name (W)
//   outarea   still NoCoRespone on the Out of Area page — by the loan's
//             current CO ID (V), since W holds the NoCoRespone marker
// NoCoRespone rows belong to the third kind only.
function isNoCoResponseRow(row) {
    return String(row.coResponse || "").toLowerCase().includes("nocorespone");
}

function buildNoReasonRows(sourceRows, branchFilter, teamFilter, kind = "unfilled", officerNames = null) {
    const map = new Map();
    const stats = { total: 0, missing: 0 };
    sourceRows.forEach(row => {
        // Q is the CIF column, so the guard is simply "this is a real
        // row" — NOT "arrears amount > 0" (see the VBA COUNTIFS note above).
        const hasCif = String(row.cif ?? "").trim() !== "";
        if (!hasCif) return;

        const branch = row.branch || "";
        if (branchFilter && branch !== branchFilter) return;

        const team = getTeamCategory(row);
        if (teamFilter && team !== teamFilter) return;

        const noCo = isNoCoResponseRow(row);
        if ((kind === "outarea") !== noCo) return;
        if (kind === "outarea" && !row.concate) return;

        let name, key;
        if (kind === "outarea") {
            const id = normalizeOfficerId(row.coId);
            name = (officerNames && officerNames.get(id)) || `CO ${row.coId || "?"}`;
            key = "id:" + id + "||" + branch + "||" + team;
        } else {
            name = row.coResponse || "(Unknown)";
            key = name + "||" + branch + "||" + team;
        }

        // rows[] keeps references to the real arrears row objects, so a
        // client tapped in the drill-down opens the same object the
        // main table would. total counts every LD of the officer in
        // scope (the "filled x/y" bar on the unfilled tab).
        if (!map.has(key)) map.set(key, { key, name, branch, team, coId: row.coId || "", count: 0, total: 0, rows: [] });
        const entry = map.get(key);
        entry.total++;
        stats.total++;

        const pending = kind === "unfilled" ? String(row.akSolution ?? "").trim() === ""
            : kind === "expired" ? String(row.promiseStatus || "").startsWith("Expired")
            : true;
        if (!pending) return;
        entry.count++;
        entry.rows.push(row);
        stats.missing++;
    });
    const groups = Array.from(map.values()).filter(g => g.count > 0);
    groups.stats = stats;
    return groups;
}

function populateNoReasonBranchFilter() {
    const branchEl = document.getElementById("noReasonBranchFilter");
    if (!branchEl) return;
    setSelectOptions(branchEl, distinctSorted(allRows, "branch"), { keepFirstN: 1 });
}

// Holds the officer groups from the most recent showNoReasonSummary()
// call, so the click handler on #noReasonTbody can look one up by the
// index stashed on its item without re-filtering currentRows.
let noReasonGroups = [];
let noReasonTeam = "";          // "" | "Credit Officer" | "FSRO"
let noReasonSort = "count";     // "count" (most unfilled first) | "name"
let noReasonKind = "unfilled";  // "unfilled" | "expired" | "outarea" (see buildNoReasonRows)

// Whichever officer's client list is currently open in the drill-down
// screen, so its own click handler can resolve a tapped item back to
// the real arrears row object.
let noReasonClientRows = [];
let noReasonOpenKey = null;

function noReasonInitials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    return ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function noReasonFill(template, values) {
    return Object.entries(values).reduce((str, [k, v]) => str.replace(`{${k}}`, v), template);
}

function showNoReasonSummary() {
    populateNoReasonBranchFilter();

    const branchFilter = document.getElementById("noReasonBranchFilter")?.value || "";
    const names = OutAreaEditor.officerNames();
    noReasonGroups = buildNoReasonRows(currentRows, branchFilter, noReasonTeam, noReasonKind, names);

    // Every tab shows its own count for the same Branch / Team choice.
    ["unfilled", "expired", "outarea"].forEach(kind => {
        const n = kind === noReasonKind ? noReasonGroups.stats.missing
            : buildNoReasonRows(currentRows, branchFilter, noReasonTeam, kind, names).stats.missing;
        const el = document.getElementById(`nrKindCount-${kind}`);
        if (el) el.textContent = n.toLocaleString();
    });
    document.querySelectorAll("[data-nr-kind]").forEach(b =>
        b.classList.toggle("active", b.dataset.nrKind === noReasonKind));
    document.getElementById("nrStatMissingLabel").textContent =
        noReasonKind === "outarea" ? "NoCoRespone" : t(noReasonKind === "expired" ? "arrears.workExpired" : "arrears.workUnfilled");
    document.getElementById("nrStatGood").hidden = noReasonKind !== "unfilled";
    // NoCoRespone officers are named from the Master Data list — load it
    // once, then redraw with names instead of bare IDs.
    if (noReasonKind === "outarea" && !names) loadOutAreaOfficerNames().then(() => {
        if (noReasonKind === "outarea" && document.getElementById("noReasonBackdrop").classList.contains("show")) showNoReasonSummary();
    });

    const { total, missing } = noReasonGroups.stats;
    const pct = total ? Math.round((total - missing) / total * 100) : 100;
    document.getElementById("nrStatMissing").textContent = missing.toLocaleString();
    document.getElementById("nrStatOfficers").textContent = noReasonGroups.length.toLocaleString();
    document.getElementById("nrStatPct").textContent = `${pct}%`;
    document.getElementById("nrStatBar").style.width = `${pct}%`;

    document.getElementById("noReasonLastUpload").textContent =
        document.getElementById("lastUploadAt")?.textContent || "-";

    document.querySelectorAll("[data-nr-team]").forEach(b =>
        b.classList.toggle("active", b.dataset.nrTeam === noReasonTeam));
    document.querySelectorAll("[data-nr-sort]").forEach(b =>
        b.classList.toggle("active", b.dataset.nrSort === noReasonSort));

    renderNoReasonOfficers();
    showNoReasonListScreen();
    document.getElementById("noReasonBackdrop").classList.add("show");
}

function renderNoReasonOfficers() {
    const q = (document.getElementById("noReasonSearch")?.value || "").trim().toLowerCase();
    const list = noReasonGroups
        .map((g, i) => ({ g, i }))
        .filter(({ g }) => !q || g.name.toLowerCase().includes(q) || g.branch.toLowerCase().includes(q))
        .sort((a, b) => noReasonSort === "name"
            ? a.g.name.localeCompare(b.g.name)
            : (b.g.count - a.g.count) || a.g.name.localeCompare(b.g.name));

    const el = document.getElementById("noReasonTbody");
    if (!list.length) {
        el.innerHTML = `<div class="oa-empty">${escapeHtml(t(noReasonGroups.length ? "arrears.nrNoMatch" : `arrears.workDone.${noReasonKind}`))}</div>`;
    } else {
        el.innerHTML = list.map(({ g, i }) => {
            const filled = g.total - g.count;
            const pct = g.total ? Math.round(filled / g.total * 100) : 0;
            return `
            <button type="button" class="oa-item nr-item" data-group-index="${i}">
                <span class="nr-avatar" aria-hidden="true">${escapeHtml(noReasonInitials(g.name))}</span>
                <span class="oa-item-main">
                    <span class="oa-item-name">${escapeHtml(g.name)}</span>
                    <span class="oa-item-sub">
                        ${g.branch ? `<span class="oa-branch-chip">${escapeHtml(g.branch)}</span>` : ""}
                        <span>${escapeHtml(g.team === "FSRO" ? "FSRO" : "CO")}</span>
                        ${noReasonKind === "outarea" ? `<span>· ${escapeHtml(g.coId)}</span>` : ""}
                        ${noReasonKind === "unfilled" ? `<span>· ${escapeHtml(noReasonFill(t("arrears.nrFilledOf"), { f: filled.toLocaleString(), t: g.total.toLocaleString() }))}</span>` : ""}
                    </span>
                    ${noReasonKind === "unfilled" ? `<span class="arr-progress nr-item-bar"><span style="width:${pct}%"></span></span>` : ""}
                </span>
                <span class="nr-count"><strong>${g.count.toLocaleString()}</strong><small>LD</small></span>
                <span class="oa-item-chevron" aria-hidden="true">›</span>
            </button>`;
        }).join("");
    }

    const { missing } = noReasonGroups.stats;
    document.getElementById("noReasonSubtitle").textContent = noReasonFill(t(`arrears.workCount.${noReasonKind}`), {
        n: missing.toLocaleString(), o: noReasonGroups.length.toLocaleString()
    });
}

function showNoReasonListScreen() {
    document.getElementById("noReasonClientsScreen").style.display = "none";
    document.getElementById("noReasonListScreen").style.display = "block";
    noReasonOpenKey = null;
}

function closeNoReasonSummary() {
    document.getElementById("noReasonBackdrop").classList.remove("show");
    showNoReasonListScreen();
}

// Drill-down: the officer's own unfilled-reason loans (latest days late
// first), so staff can jump straight to a specific client instead of
// hunting for them in the full table.
function showNoReasonClients(group) {
    noReasonClientRows = group.rows.slice().sort((a, b) =>
        (parseInt(b.day, 10) || 0) - (parseInt(a.day, 10) || 0));
    noReasonOpenKey = group.key;

    const search = document.getElementById("noReasonClientSearch");
    if (search) search.value = "";
    renderNoReasonClients();

    document.getElementById("noReasonClientsTitle").textContent = group.name;
    document.getElementById("noReasonClientsSubtitle").textContent =
        `${group.branch || "-"} · ${group.team} · ${group.count.toLocaleString()} LD · ${t(`arrears.work.${noReasonKind}`)}`;
    document.getElementById("noReasonClientsHint").textContent = t(`arrears.workHint.${noReasonKind}`);

    document.getElementById("noReasonListScreen").style.display = "none";
    document.getElementById("noReasonClientsScreen").style.display = "block";
    document.getElementById("noReasonCard").scrollTop = 0;
}

function renderNoReasonClients() {
    const q = (document.getElementById("noReasonClientSearch")?.value || "").trim().toLowerCase();
    const el = document.getElementById("noReasonClientsTbody");
    const items = noReasonClientRows
        .map((row, i) => ({ row, i }))
        .filter(({ row }) => !q || [row.customer, row.loanNumber, row.cif, row.tell]
            .some(v => String(v || "").toLowerCase().includes(q)));

    if (!items.length) {
        el.innerHTML = `<div class="oa-empty">${escapeHtml(t(noReasonClientRows.length ? "arrears.nrNoMatch" : `arrears.workDone.${noReasonKind}`))}</div>`;
        return;
    }
    el.innerHTML = items.map(({ row, i }) => {
        const day = parseInt(row.day, 10);
        const arrears = parseFloat(row.arreas) || 0;
        const draft = row.ajReason || row.alFollowup;
        return `
        <button type="button" class="oa-item nr-client ${classRowCssClass(row.class)}" data-row-index="${i}">
            <span class="oa-item-main">
                <span class="oa-item-name">${escapeHtml(row.customer || "-")}</span>
                <span class="oa-item-sub">${escapeHtml(row.loanNumber || "-")} · CIF ${escapeHtml(row.cif || "-")}</span>
                <span class="oa-item-sub nr-client-meta">
                    ${arrears > 0 ? `<span class="arr-amount-bad">Arrears ${escapeHtml(arrFormatAmount(row.arreas))}${row.ccy ? ` ${escapeHtml(row.ccy)}` : ""}</span>` : ""}
                    ${row.tell ? `<span><span class="ui-ico ui-ico-phone" aria-hidden="true"></span> ${escapeHtml(formatPhone(row.tell))}</span>` : ""}
                    ${noReasonKind === "expired" && row.promiseStatus ? `<span class="nr-client-expired"><span class="ui-ico ui-ico-clock" aria-hidden="true"></span> ${escapeHtml(formatRowDateDMY(row.alFollowup))} · ${escapeHtml(row.promiseStatus.replace(/^Expired:\s*/, ""))}</span>` : ""}
                    ${noReasonKind !== "expired" && draft ? `<span class="nr-client-draft">${escapeHtml(row.ajReason || formatRowDateDMY(row.alFollowup))}</span>` : ""}
                </span>
            </span>
            ${Number.isFinite(day) ? `<span class="arr-day-badge">${day.toLocaleString()} <small>${escapeHtml(t("arrears.cardDays"))}</small></span>` : ""}
            <span class="oa-item-chevron" aria-hidden="true">›</span>
        </button>`;
    }).join("");
}

// Back from Work to complete: the officer's list as it was, rebuilt so
// a client whose reason was just filled drops off it.
function restoreNoReasonSummary(state) {
    if (!state) return;
    noReasonKind = state.kind || "unfilled";
    noReasonTeam = state.team || "";
    populateNoReasonBranchFilter();
    const sel = document.getElementById("noReasonBranchFilter");
    if (sel && [...sel.options].some(o => o.value === state.branch)) sel.value = state.branch;
    showNoReasonSummary();
    const group = noReasonGroups.find(g => g.key === state.key);
    if (group) showNoReasonClients(group);
}

// The summary put back above was built before the saved reasons loaded:
// rebuild it, where the person is now, once they're in.
function refreshOpenNoReasonSummary() {
    if (!document.getElementById("noReasonBackdrop")?.classList.contains("show")) return;
    restoreNoReasonSummary({
        kind: noReasonKind,
        team: noReasonTeam,
        branch: document.getElementById("noReasonBranchFilter")?.value || "",
        key: noReasonOpenKey
    });
}

document.getElementById("noReasonTbody")?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-group-index]");
    if (!item) return;
    const group = noReasonGroups[Number(item.dataset.groupIndex)];
    if (group) showNoReasonClients(group);
});

document.getElementById("noReasonClientsTbody")?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-row-index]");
    if (!item) return;
    const row = noReasonClientRows[Number(item.dataset.rowIndex)];
    if (!row) return;

    const navRows = noReasonClientRows.slice();
    const summary = {
        kind: noReasonKind,
        team: noReasonTeam,
        branch: document.getElementById("noReasonBranchFilter")?.value || "",
        key: noReasonOpenKey
    };
    closeNoReasonSummary();
    if (noReasonKind === "outarea") {
        // NoCoRespone is fixed by moving the loan to its officer on the
        // Out of Area page — open that editor on this loan.
        openOutAreaModal();
        selectOutAreaCustomer(row);
        return;
    }
    openWorkFor(row, navRows, summary);
});

document.getElementById("noReasonSearch")?.addEventListener("input", renderNoReasonOfficers);
document.getElementById("noReasonClientSearch")?.addEventListener("input", renderNoReasonClients);

document.querySelectorAll("[data-nr-team]").forEach(btn => btn.addEventListener("click", () => {
    noReasonTeam = btn.dataset.nrTeam;
    showNoReasonSummary();
}));
document.querySelectorAll("[data-nr-kind]").forEach(btn => btn.addEventListener("click", () => {
    noReasonKind = btn.dataset.nrKind;
    const search = document.getElementById("noReasonSearch");
    if (search) search.value = "";
    showNoReasonSummary();
}));
document.querySelectorAll("[data-nr-sort]").forEach(btn => btn.addEventListener("click", () => {
    noReasonSort = btn.dataset.nrSort;
    document.querySelectorAll("[data-nr-sort]").forEach(b => b.classList.toggle("active", b === btn));
    renderNoReasonOfficers();
}));

// Plain-text summary for pasting into Telegram / chat.
document.getElementById("btnNoReasonCopy")?.addEventListener("click", async () => {
    const branch = document.getElementById("noReasonBranchFilter")?.value || t("arrears.nrAllBranches");
    const team = noReasonTeam || t("arrears.optionAll");
    const sorted = noReasonGroups.slice().sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name));
    const lines = [
        `${t("arrears.menuNoReasonSummary")} · ${t(`arrears.work.${noReasonKind}`)} — ${branch} · ${team}`,
        `${t("arrears.lastUploadAtLabel")} ${document.getElementById("noReasonLastUpload").textContent}`,
        "",
        ...sorted.map((g, i) => `${i + 1}. ${g.name}${g.branch ? ` (${g.branch})` : ""} — ${g.count} LD`),
        "",
        document.getElementById("noReasonSubtitle").textContent
    ];
    const text = lines.join("\n");
    try {
        await navigator.clipboard.writeText(text);
    } catch (err) {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
    }
    notify(t("arrears.nrCopied"), "success");
});

document.getElementById("btnNoReasonClientsBack")?.addEventListener("click", showNoReasonListScreen);
document.getElementById("btnNoReasonClientsCloseX")?.addEventListener("click", closeNoReasonSummary);
document.getElementById("btnNoReasonCloseX")?.addEventListener("click", closeNoReasonSummary);
document.getElementById("btnNoReasonClose")?.addEventListener("click", closeNoReasonSummary);

// "ការងារត្រូវបំពេញ" now opens its own page (Master Data > Work to
// complete). The summary modal below still serves ?work= links.
document.getElementById("btnNoReasonSummary")?.addEventListener("click", () => {
    handOffWorkRows();
    location.href = "/CM_Pro/pages/masterdata/work.html";
});

// When the Reason Arrear overlay last finished for the rows in memory
// (0 = not yet, or the data has been reloaded since).
let arrearsReasonsAt = 0;

// The rows are already here — hand them to the Work to complete page so
// it opens instantly instead of loading them all again. Same fields as
// its own GET /api/arreast24byco/work. Only when they match what that
// page would load: reasons overlaid, and not Viewer_Staff's "own (ID)"
// scope (the page uses the by-name scope).
function handOffWorkRows() {
    try {
        sessionStorage.removeItem("cm_work_snapshot_v1");
        if (!arrearsReasonsAt || arrearsScopeMode === "own") return;
        const rows = allRows
            .filter(r => String(r.cif || "").trim() && r.concate && !isNoCoResponseRow(r))
            .map(toWorkRow);
        const payload = JSON.stringify({ at: arrearsReasonsAt, username: arrearsUsername(), lastUploadAt: lastUploadAtRaw || "", rows });
        if (payload.length < 4 * 1024 * 1024) sessionStorage.setItem("cm_work_snapshot_v1", payload);
    } catch (e) {
        // Not fatal: the page just loads its own rows.
    }
}

// A row as Work to complete's GET /api/arreast24byco/work shapes it.
function toWorkRow(r) {
    const m = String(r.alFollowup || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return {
        loanNumber: r.loanNumber, customer: r.customer, location: r.location, arreas: r.arreas,
        day: r.day, accountLoan: r.accountLoan, tell: r.tell, cif: r.cif, occu: r.occu,
        branch: r.branch, coId: r.coId, coResponse: r.coResponse, ccy: r.ccy,
        teamLeader: r.teamLeader, class: r.class, concate: r.concate, product: r.product,
        aj: r.ajReason || "", ak: r.akSolution || "", al: m ? `${m[3]}-${m[2]}-${m[1]}` : "",
        user: r.user || "", dateBackup: r.dateBackup || ""
    };
}

function arrearsUsername() {
    try {
        return JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").username || "";
    } catch (e) {
        return "";
    }
}

// ========================================
// OPEN A LOAN IN WORK TO COMPLETE
// Tapping a card / row opens that loan's Reason Arrear on Master Data >
// Work to complete (the one editor, shared with that page) instead of
// a modal here. It gets the loan, the rows its ‹ › walks — what's on
// screen in this filter / sort, or one customer's LDs — and their
// customers' other LDs (for "apply to all LD"). Every way out of it
// comes back here, to the same filters and the same card.
// ========================================
const WORK_FOCUS_KEY = "cm_work_focus_v1";
const ARREARS_RETURN_KEY = "cm_arrears_return_v1";
const ARREARS_RETURN_MAX_MS = 60 * 60 * 1000;

function openWorkFor(row, navRows, summary) {
    if (!row || !row.concate) {
        notify("This row has no Concate key — cannot load/save its reason.", "warning");
        return;
    }
    selectedRow = row;

    const allNav = (navRows || currentRows).filter(r => r.concate);
    // `win`: how many loans either side of this one ‹ › walks (null = all);
    // `cap`: how many answer suggestions go along.
    const build = (win, cap) => {
        let nav = allNav;
        if (win !== null) {
            const i = Math.max(0, allNav.indexOf(row));
            nav = allNav.slice(Math.max(0, i - win), i + win + 1);
        }
        const cifs = new Set(nav.map(r => r.cif).filter(Boolean));
        const byConcate = new Map(nav.map(r => [r.concate, r]));
        allRows.forEach(r => {
            if (r.concate && r.cif && cifs.has(r.cif) && !byConcate.has(r.concate)) byConcate.set(r.concate, r);
        });
        return JSON.stringify({
            at: Date.now(),
            username: arrearsUsername(),
            concate: row.concate,
            nav: nav.map(r => r.concate),
            rows: [...byConcate.values()].map(toWorkRow),
            applyAll: arrGroupMode === "cif",
            suggest: {
                aj: distinctSorted(allRows, "ajReason").slice(0, cap),
                ak: distinctSorted(allRows, "akSolution").slice(0, cap)
            }
        });
    };

    const filters = {};
    Object.entries(filterEls).forEach(([k, el]) => {
        if (el) filters[k] = el.tagName === "SELECT" ? MultiSelect.values(el) : el.value;
    });
    const back = JSON.stringify({
        at: Date.now(),
        username: arrearsUsername(),
        scopeMode: arrearsScopeMode,
        filters,
        concate: row.concate,
        summary: summary || null
    });

    // sessionStorage holds only ~5 MB, shared with this page's own copy of
    // the rows: a big list (a whole branch) didn't fit and the browser's
    // "exceeded the quota" error was all that showed. Each step frees room
    // or sends less, until it fits.
    const isQuota = e => e && (e.name === "QuotaExceededError" || e.code === 22 || /quota/i.test(e.message || ""));
    const steps = [
        { win: null, cap: 2000 },
        { win: null, cap: 2000, free: ["cm_work_snapshot_v1"] },      // Work to complete's own cache
        { win: 500, cap: 1000 },
        { win: 150, cap: 300 },
        { win: 40, cap: 100, free: [arrearsCacheKey("all"), arrearsCacheKey("own")] }  // reloaded on the way back
    ];
    let saved = false;
    let lastErr = null;
    sessionStorage.removeItem(WORK_FOCUS_KEY);
    for (const step of steps) {
        (step.free || []).forEach(k => sessionStorage.removeItem(k));
        try {
            sessionStorage.setItem(WORK_FOCUS_KEY, build(step.win, step.cap));
            sessionStorage.setItem(ARREARS_RETURN_KEY, back);
            saved = true;
            break;
        } catch (e) {
            lastErr = e;
            sessionStorage.removeItem(WORK_FOCUS_KEY);
            if (!isQuota(e)) break;
        }
    }
    if (!saved) {
        console.error("[open work] failed:", lastErr);
        notify(t("arrears.openWorkFailed"), "error");
        return;
    }
    location.href = "/CM_Pro/pages/masterdata/work.html?from=arrears";
}

// What to put back when Work to complete sends the person back here
// (it stamps "cm_arrears_back_v1" just before leaving) — not on a later,
// unrelated visit. Used once.
function takeArrearsReturn() {
    try {
        const r = JSON.parse(sessionStorage.getItem(ARREARS_RETURN_KEY) || "null");
        const backAt = Number(sessionStorage.getItem("cm_arrears_back_v1")) || 0;
        sessionStorage.removeItem(ARREARS_RETURN_KEY);
        sessionStorage.removeItem("cm_arrears_back_v1");
        if (!r || Date.now() - backAt > 60 * 1000) return null;
        if (Date.now() - r.at > ARREARS_RETURN_MAX_MS || r.username !== arrearsUsername()) return null;
        return r;
    } catch (e) {
        return null;
    }
}
let arrearsReturn = takeArrearsReturn();

// Filters as they were (Branch first: it decides the officer lists).
function restoreArrearsFilters(filters) {
    if (!filters) return;
    const set = (key) => {
        const el = filterEls[key];
        const v = filters[key];
        if (!el || v == null) return;
        if (el.tagName === "SELECT") {
            // An array of picks (a single string from before multi-select).
            const want = (Array.isArray(v) ? v : [v]).filter(x => [...el.options].some(o => o.value === x));
            MultiSelect.setValues(el, want);
            return;
        }
        el.value = v;
    };
    set("branch");
    populateOfficerOptions();
    Object.keys(filterEls).forEach(k => { if (k !== "branch") set(k); });
}

// Brings the loan's card / row on screen (rendering more batches, or
// opening its customer's group, as needed) and highlights it.
function revealArrearsRow(concate) {
    const row = currentRows.find(r => r.concate === concate);
    if (!row) return;
    selectedRow = row;
    const idx = currentRows.indexOf(row);
    const find = () => {
        if (arrGroupMode === "cif") {
            const host = arrViewMode === "card" ? arrCardList : arrCifTable;
            return host?.querySelector(`.arr-group-ld[data-index="${idx}"], tr.arr-cif-ld[data-index="${idx}"]`)
                || host?.querySelector(`.arr-group[data-key="${CSS.escape(groupKeyOf(row))}"]`);
        }
        return arrViewMode === "card"
            ? arrCardList.querySelector(`.arr-card[data-index="${idx}"]`)
            : tbodyArrears.querySelector(`tr[data-index="${idx}"]`);
    };
    const more = () => {
        if (arrGroupMode === "cif") {
            if (renderedGroupCount >= arrGroups.length) return false;
            appendMoreGroups();
        } else if (arrViewMode === "card") {
            if (renderedCardCount >= currentRows.length) return false;
            appendMoreCards();
        } else {
            if (renderedCount >= currentRows.length) return false;
            appendMoreRows(true);
        }
        return true;
    };
    let el = find();
    // Tables are virtual: bring the row's part of the table into the page.
    if (!el && arrViewMode !== "card") {
        if (arrGroupMode === "cif") cifVirtual.reveal(arrGroups.findIndex(g => g.key === groupKeyOf(row)));
        else ldVirtual.reveal(idx);
        el = find();
    }
    while (!el && more()) el = find();
    if (!el) return;
    el.classList.add(el.tagName === "TR" ? "row-selected" : "is-selected");
    el.scrollIntoView({ block: "center" });
}

// Reasons submitted on Work to complete (sessionStorage, written by
// work.js) so the cards show them before the overlay below confirms.
function applyRecentSubmits(rows) {
    let map = {};
    try { map = JSON.parse(sessionStorage.getItem("cm_work_recent_v1") || "{}"); } catch (e) {}
    if (!Object.keys(map).length) return;
    rows.forEach(row => {
        const r = row.concate && map[row.concate];
        if (!r) return;
        row.ajReason = r.aj || "";
        row.akSolution = r.ak || "";
        setReasonParts(row, typeof r.purpose === "string" ? r.purpose : undefined);
        row.alFollowup = r.al ? formatRowDateDMY(r.al) : "";
        row.user = r.uploadedBy || row.user;
        row.dateBackup = r.uploadedAt || row.dateBackup;
        row.promiseStatus = computeStatusFromDate(row.alFollowup);
        row.__pendingSubmit = false;
    });
}

// What the Work to complete page wanted said here ("Saved", "Submitted").
function showWorkFlash() {
    try {
        const f = JSON.parse(sessionStorage.getItem("cm_work_flash_v1") || "null");
        sessionStorage.removeItem("cm_work_flash_v1");
        if (f && f.message && Date.now() - f.at < 60 * 1000) notify(f.message, f.type || "success");
    } catch (e) {}
}

// Back from Work to complete with the page kept in memory (bfcache):
// the rows are still the old ones — bring the edited loans up to date.
window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    const back = takeArrearsReturn();
    if (!back) return;
    applyRecentSubmits(allRows);
    const pending = getPendingReasonsMap();
    const dropped = allRows.filter(r => r.__pendingSubmit && !pending[r.concate]).map(r => r.concate);
    applyPendingReasonsToRows(allRows);
    updatePendingBadge();
    applyFilters();
    revealArrearsRow(back.concate);
    if (back.summary) restoreNoReasonSummary(back.summary);
    showWorkFlash();
    // Drafts discarded over there: back to what the server has.
    if (dropped.length) {
        fetchReasonArrearData(dropped).then(map => {
            allRows.filter(r => dropped.includes(r.concate)).forEach(r => {
                const found = map.get(r.concate);
                r.ajReason = found ? found.aj || "" : "";
                r.akSolution = found ? found.ak || "" : "";
                setReasonParts(r, found ? found.purpose : "");
                r.alFollowup = found && found.al ? formatRowDateDMY(found.al) : "";
                r.promiseStatus = computeStatusFromDate(r.alFollowup);
                r.__pendingSubmit = false;
            });
            renderTable(currentRows);
        }).catch(() => {});
    }
});

document.getElementById("noReasonBranchFilter")?.addEventListener("change", showNoReasonSummary);

document.getElementById("noReasonBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "noReasonBackdrop") closeNoReasonSummary();
});

// ========================================
// TOPBAR MENU (Refresh / Export / Print)
// The buttons themselves get physically relocated into the topbar
// by arrears-loader.js — this just wires the "..." toggle. Closes
// automatically after picking an action, clicking outside, or Escape.
// ========================================

const arrearsMenuToggle = document.getElementById("btnArrearsMenu");
const arrearsMenuDropdown = document.getElementById("arrearsMenuDropdown");

if (arrearsMenuToggle && arrearsMenuDropdown) {
    arrearsMenuToggle.addEventListener("click", (e) => {
        e.stopPropagation();
        arrearsMenuDropdown.classList.toggle("show");
    });

    arrearsMenuDropdown.addEventListener("click", (e) => {
        // the button's icon / text too, not only its padding
        if (e.target.closest("button")) {
            arrearsMenuDropdown.classList.remove("show");
        }
    });

    document.addEventListener("click", (e) => {
        if (!arrearsMenuDropdown.contains(e.target) && e.target !== arrearsMenuToggle) {
            arrearsMenuDropdown.classList.remove("show");
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") arrearsMenuDropdown.classList.remove("show");
    });
}

// ========================================
// FULLSCREEN (⋮ menu)
// Only the results bar and the table / cards on screen: the topbar,
// the filters and the bottom bar are hidden, and the browser's own bars
// too where it allows it (Android, computers; iPhone Safari doesn't).
// The screen turns with the phone while in it (arrRotate).
// The ✕ in the results bar, Esc or the browser's own exit comes back.
// Replaces the old Landscape view (the table turned on its side).
// ========================================
// The app is portrait-only (manifest.json); in fullscreen the screen may
// turn with the phone ("any"), and leaving it puts the lock back. Android
// allows this only in fullscreen; iPhone follows its own rotation setting.
function arrRotate(free) {
    const o = screen.orientation;
    try {
        if (free) o?.lock?.("any")?.catch(() => {});
        else o?.unlock?.();
    } catch (e) {}
}

function setArrFullscreen(on) {
    document.getElementById("arrearsMenuDropdown")?.classList.remove("show");
    if (document.body.classList.contains("arr-fullscreen") === on) return;
    document.body.classList.toggle("arr-fullscreen", on);
    try {
        const el = document.documentElement;
        if (on && !document.fullscreenElement && el.requestFullscreen) {
            el.requestFullscreen({ navigationUI: "hide" }).then(() => arrRotate(true)).catch(() => {});
        } else if (on) {
            arrRotate(true);
        }
        if (!on) {
            arrRotate(false);
            if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
        }
    } catch (e) {}
    // Start at the top: the results bar, then the list.
    (document.body.scrollHeight > window.innerHeight + 2 ? document.body : document.scrollingElement).scrollTop = 0;
}
document.getElementById("btnFullscreen")?.addEventListener("click", () => setArrFullscreen(true));
document.getElementById("btnExitFullscreen")?.addEventListener("click", () => setArrFullscreen(false));
// Left the browser's fullscreen (Esc, back gesture): leave ours too.
document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) setArrFullscreen(false);
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector(".ms-dim:not([hidden]), .arx-dim:not([hidden])")) setArrFullscreen(false);
});
// Never kept: a fresh load, or a page restored from the back/forward cache, starts normal.
window.addEventListener("pageshow", () => setArrFullscreen(false));

Object.entries(filterEls).forEach(([key, el]) => {
    if (key === "branch") return; // has its own dedicated listener above

    if (el.tagName === "SELECT") {
        el.addEventListener("change", () => runWithLoading(applyFilters));
    } else {
        el.addEventListener("input", applyFiltersDebounced);
    }
});

// ========================================
// FILTER SHEET + ACTIVE-FILTER CHIPS
// Only the search box and a "Filters" button sit above the table; the
// 11 filter boxes live in a bottom sheet. Filters still apply the
// moment they change (same listeners as before) — the sheet's button
// just closes it and shows how many LD the current picks leave. Each
// active filter shows as a removable chip under the search box, and
// the button's badge counts them, so nothing picked is ever hidden.
// Class and Promise Status are drawn as tap chips inside the sheet;
// their <select> stays the source of truth (multi-value, none = All).
// ========================================

const FILTER_CHIP_KEYS = [
    "branch", "officerResponse", "teamLeader", "officerOwner",
    "class", "promiseStatus",
    "currency", "osClassify", "pd", "occupation", "productType"
];

const btnFilters = document.getElementById("btnFilters");
const filterSheet = document.getElementById("arrFilterSheet");
const filterDim = document.getElementById("arrFilterDim");
const filterCountBadge = document.getElementById("filterCountBadge");
const activeChipsWrap = document.getElementById("arrActiveChips");
const activeChipList = document.getElementById("arrChipList");
const filterResultText = document.getElementById("filterResultText");

const escHtml = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Fixed-position sheet lives on <body>, so no ancestor's overflow or
// transform can clip it.
if (filterSheet) document.body.append(filterDim, filterSheet);

function filterLabel(key) {
    const el = filterEls[key];
    const lab = el && (el._msLabel || document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
    return (lab ? lab.textContent : el?.getAttribute("aria-label") || key).trim();
}

function optionText(el, value) {
    const opt = [...el.options].find(o => o.value === value);
    return opt ? opt.textContent.trim() : value;
}

// Setting a filter from code: same path as picking it in its box.
function setFilterValues(key, vals) {
    const el = filterEls[key];
    if (!el) return;
    MultiSelect.setValues(el, vals);
    el.dispatchEvent(new Event("change", { bubbles: true }));
}

function renderActiveChips() {
    const active = FILTER_CHIP_KEYS.filter(key => filterVals(key).length > 0);
    const colKeys = window.ArrColFilter ? ArrColFilter.active() : [];
    const total = active.length + colKeys.length;
    if (filterCountBadge) {
        filterCountBadge.textContent = String(total);
        filterCountBadge.hidden = total === 0;
    }
    if (!activeChipsWrap) return;
    activeChipsWrap.hidden = total === 0;
    // Column filters (header ▾) first: "Column: value +n".
    const colChips = colKeys.map(key => {
        const vals = ArrColFilter.values(key);
        const blank = window.CMI18n ? CMI18n.t("arrears.colf.blank") : "(blank)";
        const first = vals.length ? (vals[0] || blank) : "-";
        const more = vals.length > 1 ? ` +${vals.length - 1}` : "";
        const label = ArrColFilter.label(key);
        const aria = window.CMI18n ? CMI18n.t("arrears.removeFilterAria", { f: label }) : label;
        return `<button type="button" class="arr-chip arr-chip-col" data-colf-chip="${escHtml(key)}" aria-label="${escHtml(aria)}">
            <span class="arr-chip-k">${escHtml(label)}:</span> <span class="arr-chip-v">${escHtml(first)}${more}</span>
            <span class="arr-chip-x" aria-hidden="true">✕</span></button>`;
    }).join("");
    activeChipList.innerHTML = colChips + active.map(key => {
        const vals = filterVals(key);
        const first = optionText(filterEls[key], vals[0]);
        const more = vals.length > 1 ? ` +${vals.length - 1}` : "";
        const label = filterLabel(key);
        const aria = window.CMI18n ? CMI18n.t("arrears.removeFilterAria", { f: label }) : label;
        return `<button type="button" class="arr-chip" data-chip-key="${key}" aria-label="${escHtml(aria)}">
            <span class="arr-chip-k">${escHtml(label)}:</span> <span class="arr-chip-v">${escHtml(first)}${more}</span>
            <span class="arr-chip-x" aria-hidden="true">✕</span></button>`;
    }).join("");
}

function renderSheetChips() {
    document.querySelectorAll(".arr-fchips[data-chips-for]").forEach(box => {
        const key = box.dataset.chipsFor;
        const el = filterEls[key];
        if (!el) return;
        const picked = new Set(filterVals(key));
        box.innerHTML = [...el.options].map(o => {
            const all = o.value === "";
            const on = all ? picked.size === 0 : picked.has(o.value);
            return `<button type="button" class="arr-fchip${on ? " on" : ""}" data-v="${escHtml(o.value)}" aria-pressed="${on}">${escHtml(o.textContent.trim())}</button>`;
        }).join("");
    });
}

function renderFilterResult() {
    if (!filterResultText) return;
    const n = currentRows.length.toLocaleString();
    filterResultText.textContent = window.CMI18n ? CMI18n.t("arrears.showResults", { n }) : `Show ${n} LD`;
}

function updateFilterUi() {
    renderActiveChips();
    renderSheetChips();
    renderFilterResult();
}

function setFilterSheetOpen(open) {
    if (!filterSheet) return;
    filterSheet.hidden = !open;
    filterDim.hidden = !open;
    document.body.classList.toggle("arr-fsheet-open", open);
    btnFilters?.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
        updateFilterUi();
        filterSheet.querySelector(".arr-fsheet-body").scrollTop = 0;
        document.getElementById("btnFilterDone")?.focus({ preventScroll: true });
    } else {
        btnFilters?.focus({ preventScroll: true });
    }
}

btnFilters?.addEventListener("click", () => setFilterSheetOpen(true));
filterDim?.addEventListener("click", () => setFilterSheetOpen(false));
document.getElementById("btnFilterDone")?.addEventListener("click", () => setFilterSheetOpen(false));
document.getElementById("btnClearSheet")?.addEventListener("click", () => runWithLoading(clearFilters, "កំពុងសម្អាត..."));
document.addEventListener("keydown", (e) => {
    // A multi-select picker open on top of the sheet closes first.
    if (e.key === "Escape" && filterSheet && !filterSheet.hidden
        && !document.querySelector(".ms-dim:not([hidden])")) setFilterSheetOpen(false);
});

activeChipList?.addEventListener("click", (e) => {
    const colChip = e.target.closest("[data-colf-chip]");
    if (colChip) {
        window.ArrColFilter?.remove(colChip.dataset.colfChip);
        return runWithLoading(applyFilters, "សូមរង់ចាំ...");
    }
    const chip = e.target.closest("[data-chip-key]");
    if (chip) setFilterValues(chip.dataset.chipKey, []);
});

filterSheet?.addEventListener("click", (e) => {
    const chip = e.target.closest(".arr-fchip");
    if (!chip) return;
    const key = chip.closest("[data-chips-for]").dataset.chipsFor;
    const v = chip.dataset.v;
    if (v === "") { setFilterValues(key, []); return; }
    const vals = new Set(filterVals(key));
    if (vals.has(v)) vals.delete(v); else vals.add(v);
    setFilterValues(key, [...vals]);
});

window.addEventListener("cm-language-changed", updateFilterUi);
updateFilterUi();

// ========================================
// COLUMN VISIBILITY
// Lets each device hide table columns it doesn't care about, since
// 26 columns is far more than fits on a phone. Column labels are
// read straight off the live <thead> rather than hardcoded here, so
// this can never drift out of sync if columns are ever added/
// reordered. No (1) and Customer (2) are excluded — they're the
// frozen/sticky columns the rest of the layout (and updateRowInTable's
// fixed cell indexes) depends on always being present.
// ========================================

const HIDDEN_COLUMNS_KEY = "arrears_hidden_columns";
const LOCKED_COLUMN_INDEXES = [1, 2]; // 1-based: No, Customer

function loadHiddenColumns() {
    try {
        const raw = JSON.parse(localStorage.getItem(HIDDEN_COLUMNS_KEY) || "[]");
        return new Set(Array.isArray(raw) ? raw.filter(n => Number.isInteger(n)) : []);
    } catch {
        return new Set();
    }
}

function saveHiddenColumns(set) {
    localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify(Array.from(set)));
}

let hiddenColumns = loadHiddenColumns();

// Balance DG went in as column 14: saved picks for column 14 and
// after (from before it existed) move one place along, once.
try {
    if (!localStorage.getItem("arrears_hidden_columns_v2")) {
        hiddenColumns = new Set(Array.from(hiddenColumns).map(n => (n >= 14 ? n + 1 : n)));
        saveHiddenColumns(hiddenColumns);
        localStorage.setItem("arrears_hidden_columns_v2", "1");
    }
    // CO_Response went in as column 22 (after CO_ID): same, once.
    if (!localStorage.getItem("arrears_hidden_columns_v3")) {
        hiddenColumns = new Set(Array.from(hiddenColumns).map(n => (n >= 22 ? n + 1 : n)));
        saveHiddenColumns(hiddenColumns);
        localStorage.setItem("arrears_hidden_columns_v3", "1");
    }
    // The two reason columns (24 មុខរបរ, 25 មូលហេតុ/ដំណោះស្រាយ) became
    // five (24..28): a hidden មុខរបរ hides both occupations, a hidden
    // មូលហេតុ/ដំណោះស្រាយ hides reason + solution; later columns move 3.
    if (!localStorage.getItem("arrears_hidden_columns_v4")) {
        const next = new Set();
        hiddenColumns.forEach(n => {
            if (n === 24) { next.add(24); next.add(25); }
            else if (n === 25) { next.add(27); next.add(28); }
            else next.add(n >= 26 ? n + 3 : n);
        });
        hiddenColumns = next;
        saveHiddenColumns(hiddenColumns);
        localStorage.setItem("arrears_hidden_columns_v4", "1");
    }
    // Product Type + GPS moved from the end (32, 33) to right after
    // CIF_អ្នករួមខ្ចី (24, 25); the reason columns .. DateBackUp move 2.
    if (!localStorage.getItem("arrears_hidden_columns_v5")) {
        const next = new Set();
        hiddenColumns.forEach(n => {
            if (n === 32) next.add(24);
            else if (n === 33) next.add(25);
            else next.add(n >= 24 ? n + 2 : n);
        });
        hiddenColumns = next;
        saveHiddenColumns(hiddenColumns);
        localStorage.setItem("arrears_hidden_columns_v5", "1");
    }
    // Class went in as column 13 (after Day): picks for 13 and after move one, once.
    if (!localStorage.getItem("arrears_hidden_columns_v6")) {
        hiddenColumns = new Set(Array.from(hiddenColumns).map(n => (n >= 13 ? n + 1 : n)));
        saveHiddenColumns(hiddenColumns);
        localStorage.setItem("arrears_hidden_columns_v6", "1");
    }
} catch (e) {}

function applyHiddenColumns() {
    let styleEl = document.getElementById("arrearsHiddenColsStyle");
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "arrearsHiddenColsStyle";
        document.head.appendChild(styleEl);
    }
    const rules = Array.from(hiddenColumns)
        .filter(n => !LOCKED_COLUMN_INDEXES.includes(n))
        .map(n => {
            const c = n >= 4 ? n + 1 : n; // CIF table: OS (USD) is column 4
            return `.table-card th:nth-child(${n}),.table-card td:nth-child(${n}),` +
                `.arr-cif-table th:nth-child(${c}),.arr-cif-table td:nth-child(${c}){display:none}`;
        })
        .join("");
    styleEl.textContent = rules;
    window.ArrScroll?.lockSoon(document.getElementById("arrearsTable"));
    window.ArrScroll?.lockSoon(document.getElementById("arrCifTable"));
}

function getColumnLabels() {
    return Array.from(document.querySelectorAll("#arrearsHeadRow th"))
        .map(th => th.textContent.trim());
}

function renderColumnsPicker() {
    const list = document.getElementById("columnsList");
    if (!list) return;

    const labels = getColumnLabels();
    list.innerHTML = labels.map((label, i) => {
        const colIndex = i + 1;
        const locked = LOCKED_COLUMN_INDEXES.includes(colIndex);
        const checked = locked || !hiddenColumns.has(colIndex);
        return `
            <div class="columns-list-item${locked ? " columns-list-locked" : ""}">
                <input type="checkbox" id="colVis${colIndex}" data-col="${colIndex}" ${checked ? "checked" : ""} ${locked ? "disabled" : ""}>
                <label for="colVis${colIndex}">${escapeHtml(label)}</label>
            </div>
        `;
    }).join("");

    list.querySelectorAll("input[type=checkbox]").forEach(cb => {
        cb.addEventListener("change", () => {
            const colIndex = Number(cb.dataset.col);
            if (cb.checked) hiddenColumns.delete(colIndex);
            else hiddenColumns.add(colIndex);
            saveHiddenColumns(hiddenColumns);
            applyHiddenColumns();
        });
    });
}

applyHiddenColumns(); // restore saved column visibility on page load

const columnsBackdrop = document.getElementById("columnsBackdrop");

document.getElementById("btnColumns")?.addEventListener("click", () => {
    renderColumnsPicker();
    columnsBackdrop.classList.add("show");
    document.getElementById("arrearsMenuDropdown")?.classList.remove("show");
});

function closeColumnsModal() {
    columnsBackdrop.classList.remove("show");
}

document.getElementById("btnColumnsClose")?.addEventListener("click", closeColumnsModal);
document.getElementById("btnColumnsCloseX")?.addEventListener("click", closeColumnsModal);
columnsBackdrop?.addEventListener("click", (e) => {
    if (e.target.id === "columnsBackdrop") closeColumnsModal();
});

document.getElementById("btnColumnsShowAll")?.addEventListener("click", () => {
    hiddenColumns = new Set();
    saveHiddenColumns(hiddenColumns);
    applyHiddenColumns();
    renderColumnsPicker();
});


// ========================================
// OUT-OF-AREA ADDRESS — កែសម្រួលឥណទានយឺតយ៉ាវក្រៅតំបន់
// The editor itself lives in assets/js/outarea-editor.js (shared with
// Master Data > Edit Out-of-Area Arrears). Here it's the modal opened
// from Work to complete > NoCoRespone, working on this page's rows.
// ========================================

OutAreaEditor.init({
    token: () => arrearsToken,
    getCandidateRows: () => currentRows,
    getAllRows: () => allRows,
    getOfficerNames: branch => distinctSorted(allRows.filter(r => r.branch === branch), "coResponse"),
    canEdit: outAreaCanEdit,
    onSaved: () => renderTable(currentRows),
    formatDateTime: formatRowDateTime12h
});

function openOutAreaModal() { OutAreaEditor.open(); }
function selectOutAreaCustomer(row) { return OutAreaEditor.select(row); }
function loadOutAreaOfficerNames() { return OutAreaEditor.loadOfficerNames(); }
const normalizeOfficerId = OutAreaEditor.normalizeOfficerId;

// ========================================
// ALL / MY OWN — Viewer_Staff scope choice
// Mirrors the Excel VBA Toolbar_Action_Download prompt. Only shown to
// Viewer_Staff accounts — for every other role the backend is either
// unrestricted or branch-scoped regardless of this choice, so asking
// would be a meaningless extra tap on every page visit.
// ========================================
function showArrearsScopeDialog() {
    return new Promise(resolve => {
        const dlg = document.getElementById("arrScopeDialog");
        const btnAll = document.getElementById("btnArrScopeAll");
        const btnOwn = document.getElementById("btnArrScopeOwn");
        if (!dlg || !btnAll || !btnOwn) {
            resolve(""); // markup missing — fail open to the original unrestricted view
            return;
        }

        function choose(mode) {
            dlg.classList.remove("show");
            btnAll.removeEventListener("click", onAll);
            btnOwn.removeEventListener("click", onOwn);
            resolve(mode);
        }
        function onAll() { choose(""); }
        function onOwn() { choose("own"); }

        btnAll.addEventListener("click", onAll);
        btnOwn.addEventListener("click", onOwn);
        dlg.classList.add("show");
    });
}

// ========================================
// PAGE READY
// ========================================

(async function initArrearsPage() {
    let loggedInUser = {};
    try {
        loggedInUser = JSON.parse(
            localStorage.getItem("loggedInUser") ||
            sessionStorage.getItem("loggedInUser") ||
            "{}"
        );
    } catch (e) {
        loggedInUser = {};
    }

    if (String(loggedInUser.role || "").toLowerCase() === "viewer_staff") {
        // Work to complete: Viewer_Staff only ever sees their own work,
        // so the summary tiles, branch / All·CO·FSRO filters and officer
        // search are hidden (filters left at "all", so nothing is
        // filtered out).
        document.querySelector("#noReasonCard .nr-stats")?.style.setProperty("display", "none");
        document.querySelector("#noReasonCard .nr-filters")?.style.setProperty("display", "none");
        document.getElementById("noReasonSearch")?.closest(".oa-search")?.style.setProperty("display", "none");

        // From a reminder the scope is already known: their own
        // NoCoRespone loans are under their ID (column V), everything
        // else under their name (column W).
        arrearsScopeMode = arrearsReturn
            ? arrearsReturn.scopeMode || ""
            : reminderFocus
            ? (reminderFocus.kind === "outarea" ? "own" : "")
            : pendingWorkLink
                ? (pendingWorkLink.kind === "outarea" ? "own" : "")
                : await showArrearsScopeDialog();
    }

    refreshArrears();
})();
console.log("Daily Arrears Ready.");
