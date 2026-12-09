// ========================================
// LOCATION PERFORMANCE — per-location drill-down from
// RepDetailbyLocation.html (click a location name there to land here).
//
// CO / FSRO / Digital breakdown — every category splits the same way,
// just scoped by location instead of branch/product. Digital here is the
// OFFICER-ID-driven concept Branch Productivity uses (officer ID "90000"),
// not Product Performance's product-driven one — a location isn't tied to
// one product the way a Product Performance page is, so the geographic
// (Branch-style) definition fits. CM-backend's computeLocationPerformance()
// reuses the exact same column indices already confirmed in
// lib/creditreport-branch.js for these 5 sheets.
//
// Like Branch/Product Performance, there's no "already-fetched" instant-
// paint handoff: RepDetailbyLocation.js's own report only ever holds each
// location's combined Total, never the CO/FSRO/Digital breakdown, so this
// page always fetches its own summary on load (URL query string only —
// location name + the report's current date filters — no sessionStorage
// cache needed).
//
// BACKEND ENDPOINTS (CM-backend's lib/creditreport-location.js)
//   GET /api/creditreport/location-performance-summary
//     ?location=<name>&fromDate=&toDate=&woFromDate=&woToDate=
//   -> { ok, location, meta, co, fsro, digital, total }
//   Each of co/fsro/digital/total has the same shape:
//     { loanOutstanding:{loan,client,value}, loanDisburse:{loan,value},
//       parT24:{loan,value,parPct}, nbcOverdue:{...8 keys...},
//       writeOff:{balanceWO,wo,woCollected} }
//
//   GET /api/creditreport/location-clients
//     ?location=<name>&section=<outstanding|disburse|parT24|nbcOverdue|
//               writeOff>&bucket=<co|fsro|digital>
//     &fromDate=&toDate=&woFromDate=&woToDate=
//   -> { ok, items: [...] } — same row shape as Branch Productivity's
//      branch-clients.
//
//   GET /api/creditreport/location-disburse-chart
//     ?location=<name>&fromDate=
//   -> { ok, labels, dates, values, counts }
//   Location-wide daily disbursement (CO+FSRO+Digital combined — one
//   chart, not three), same mechanism as branch-disburse-chart.
//
//   GET /api/creditreport/byco/kh-holidays — reused as-is (not
//   location-specific), same as Branch/Officer/Product Performance.
//
// CLIENT LIST PAGINATION — same "Show More" pagination as Branch/Product
// Performance (a location can carry far more clients under one category
// than a single officer would) — see lpRenderClientListInto().
// ========================================

const t = (key, vars) => window.CMI18n ? CMI18n.t(key, vars) : key;

// Built by a function (not a frozen module-level const) so every label
// picks up the current language whenever a card is (re)rendered, rather
// than being baked in once at page-load time.
function lpCategories() {
    const clientLists = () => [
        { bucket: "co", label: t("creditreport.byBranch.teamCo") },
        { bucket: "fsro", label: t("creditreport.byCO.fsro") },
        { bucket: "digital", label: t("creditreport.byBranch.teamDigital") }
    ].filter(c => !lpFsroOnly() || c.bucket === "fsro");
    const loan = k => ({ k, label: t("creditreport.productivity.colLoan") });
    const value = k => ({ k, label: t("creditreport.detail.colValue"), money: true, main: true });
    const par = k => ({ k, label: t("creditreport.productivity.colPar"), pct: true });
    // fields: the section's figures per CO / FSRO / Digital / Total row
    // (main = the one compared with last month row by row); risk = a
    // rise is bad news. No Monthly Plan by location.
    return [
    {
        key: "outstanding",
        icon: '<span class="cr-ico cr-ico-barchart" aria-hidden="true"></span>',
        label: t("creditreport.detail.sectionOutstanding"),
        chart: false,
        fields: [loan("loanOutstanding.loan"), { k: "loanOutstanding.client", label: t("creditreport.productivity.colClient") }, value("loanOutstanding.value")],
        plan: null,
        clientLists: clientLists()
    },
    {
        key: "disburse",
        icon: '<span class="cr-ico cr-ico-money" aria-hidden="true"></span>',
        label: t("creditreport.detail.sectionDisburse"),
        chart: true,
        fields: [loan("loanDisburse.loan"), value("loanDisburse.value")],
        plan: null,
        clientLists: clientLists()
    },
    // Loan Payoff (owner, 07/12/2026): Loan Completed "Paid off" loans whose
    // payoff date is in the period — Value = their last OS (USD). No plan.
    {
        key: "payoff",
        icon: '<span class="cr-ico cr-ico-money-bag" aria-hidden="true"></span>',
        label: t("creditreport.detail.sectionPayoff"),
        chart: false,
        fields: [loan("loanPayoff.ld"), { k: "loanPayoff.cif", label: t("creditreport.detail.colCifHash") }, { k: "loanPayoff.renew", label: t("creditreport.detail.colRenew") }, value("loanPayoff.value")],
        plan: null,
        clientLists: clientLists()
    },
    {
        key: "nbcOverdue",
        icon: '<span class="cr-ico cr-ico-warning" aria-hidden="true"></span>',
        label: t("creditreport.detail.sectionNbcOverdue"),
        chart: false,
        risk: true,
        fields: [loan("nbcOverdue.total.count"), value("nbcOverdue.total.value"), par("nbcOverdue.total.parPct")],
        plan: null,
        clientLists: clientLists()
    },
    // Shows Balance WO (the outstanding written-off balance, # cif/Int/Prn)
    // rather than the WO period figures, per explicit request 2026-10-01 —
    // same change made to Location/Product Performance/Officer Productivity.
    {
        key: "writeOff",
        icon: '<span class="cr-ico cr-ico-writeoff" aria-hidden="true"></span>',
        label: t("creditreport.detail.sectionWriteOff"),
        chart: false,
        risk: true,
        fields: [
            { k: "writeOff.balanceWO.cif", label: t("creditreport.detail.colCifHash") },
            { k: "writeOff.balanceWO.int", label: t("creditreport.detail.colInt"), money: true },
            { k: "writeOff.balanceWO.prn", label: t("creditreport.detail.colPrn"), money: true, main: true }
        ],
        actualTitle: t("creditreport.detail.woBalanceWO"),
        plan: null,
        clientLists: clientLists()
    }
    ];
}

const LP_LIST_PAGE_SIZE = 100;

const lpToken =
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

let lpState = { location: null, meta: null, data: null };

// Last-fetched Loan Disburse heatmap data — kept around so the
// fullscreen view can re-render without re-fetching.
let lpDisburseChartData = null;

// ========================================
// HELPERS
// ========================================
function lpGet(...args) { return CRPerf.kit.get(...args); }
function lpFmtNum(...args) { return CRPerf.kit.fmtNum(...args); }
function lpFmtDateDMY(...args) { return CRPerf.kit.fmtDateDMY(...args); }
function lpFmtDateDDMMYY(...args) { return CRPerf.kit.fmtDateDDMMYY(...args); }
function lpToDMY(...args) { return CRPerf.kit.toDMY(...args); }
function lpEscapeHtml(...args) { return CRPerf.kit.escapeHtml(...args); }
function lpSkeletonHtml(...args) { return CRPerf.kit.skeletonHtml(...args); }
function lpErrorHtml(...args) { return CRPerf.kit.errorHtml(...args); }

// ========================================
// READ LOCATION + FILTERS FROM THE URL
// ========================================
function lpReadParams() {
    const params = new URLSearchParams(location.search);
    return {
        location: params.get("location") || "",
        meta: {
            fromDate: params.get("fromDate") || "",
            toDate: params.get("toDate") || "",
            woFromDate: params.get("woFromDate") || "",
            woToDate: params.get("woToDate") || ""
        }
    };
}

function lpBuildQuery(meta) {
    const parts = [];
    if (meta.fromDate) parts.push(`fromDate=${lpToDMY(meta.fromDate)}`);
    if (meta.toDate) parts.push(`toDate=${lpToDMY(meta.toDate)}`);
    if (meta.woFromDate) parts.push(`woFromDate=${lpToDMY(meta.woFromDate)}`);
    if (meta.woToDate) parts.push(`woToDate=${lpToDMY(meta.woToDate)}`);
    return parts.length ? `&${parts.join("&")}` : "";
}

async function lpFetchSummary(locationName, meta) {
    const url = `${API.BASE_URL}/api/creditreport/location-performance-summary?location=${encodeURIComponent(locationName)}${lpBuildQuery(meta)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${lpToken}` } });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || t("creditreport.productivity.failedLoadLocationData"));
    return data;
}

// ========================================
// RENDER — HEADER + CARDS
// ========================================
function lpRenderHeader() {
    const locationName = lpState.location;
    const meta = lpState.meta;

    document.getElementById("lpAvatar").textContent =
        (locationName || "?").trim().charAt(0).toUpperCase() || "?";
    document.getElementById("lpLocationName").textContent = locationName || "-";

    const chips = [];
    if (meta.fromDate && meta.toDate) {
        chips.push(`${lpFmtDateDMY(meta.fromDate)} – ${lpFmtDateDMY(meta.toDate)}`);
    }
    // The NBC Overdue day the cards' figures are of (owner, 02/12/2026).
    const odDay = lpAsOfDay(lpState.data && lpState.data.meta && lpState.data.meta.overdueGridMergeText);
    if (odDay) chips.push(t("creditreport.productivity.overdueChip", { date: odDay }));
    document.getElementById("lpLocationMeta").innerHTML =
        chips.map(c => `<span class="op-meta-chip">${lpEscapeHtml(c)}</span>`).join("");

    document.getElementById("lpHeaderCard").style.display = "flex";
}

// ========================================
// COMPARISON — Actual Only | Last Month (cr-perf.js; there is no
// Monthly Plan by location). Last Month = the location's last saved Daily
// History day of last month (CRLastMonth, T24 from its NBC Overdue).
// The saved day keeps only the location's total, not its CO / FSRO /
// Digital split, so only the Total row has last month's figures.
// ========================================
const LP_BUCKETS = ["co", "fsro", "digital", "total"];

// An FSRO-only branch manager (Staff scope "fsro") is served the FSRO
// part only (the server marks it staffScope: "fsro"): CO and Digital
// would always read 0, so they are not shown.
function lpFsroOnly() {
    return !!(lpState.data && lpState.data.staffScope === "fsro");
}
function lpBuckets() {
    return lpFsroOnly() ? LP_BUCKETS.filter(b => b === "fsro" || b === "total") : LP_BUCKETS;
}

function lpBucketLabel(b) {
    return b === "co" ? t("creditreport.byBranch.teamCo")
        : b === "fsro" ? t("creditreport.byCO.fsro")
            : b === "digital" ? t("creditreport.byBranch.teamDigital")
                : t("common.total");
}

const lpCompare = CRPerf.controller({
    ids: { compare: "lpCompare", note: "lpCompareNote", strip: "lpStrip", cards: "lpCards" },
    cats: () => lpCategories(),
    rows: (cat, last) => lpBuckets().map(b => ({
        label: lpBucketLabel(b),
        data: lpState.data[b],
        last: b === "total" ? last : null,
        total: b === "total",
        head: b === "total"
    })),
    current: () => lpState.data.total,
    strip: [
        { label: t("creditreport.perf.kpiOutstanding"), k: "loanOutstanding.value", money: true,
            sub: cur => `${lpEscapeHtml(t("creditreport.productivity.colLoan"))} ${lpFmtNum(lpGet(cur, "loanOutstanding.loan"))}` },
        { label: t("creditreport.perf.kpiNbc"), k: "nbcOverdue.total.parPct", pct: true, risk: true,
            sub: cur => CRPerf.fmt(lpGet(cur, "nbcOverdue.total.value"), { money: true }, true) },
        { label: t("creditreport.perf.kpiDisburse"), k: "loanDisburse.value", money: true,
            sub: cur => `${lpEscapeHtml(t("creditreport.productivity.colLoan"))} ${lpFmtNum(lpGet(cur, "loanDisburse.loan"))}` }
    ],
    toDate: () => lpState.data.toDate || lpState.meta.toDate,
    loadLastMonth: async () => {
        const all = String(lpState.location || "") === "All Location";
        const info = await CRLastMonth.load({
            endpoint: "/api/creditreport/bylocation/history",
            token: lpToken,
            toDate: lpState.data.toDate || lpState.meta.toDate,
            query: all ? {} : { location: lpState.location }
        });
        const day = info && info.day;
        const raw = !day ? null : all ? day.total : (day.items || []).find(it => it.location === lpState.location);
        return { info, row: raw ? CRLastMonth.scopeSaved(raw, { t24Class: [], t24Product: [], nbcProduct: [] }) : null };
    },
    lastMonthNote: t("creditreport.perf.lmTotalOnly")
});

function lpCardMarkup(cat) {
    const listTabsHtml = cat.clientLists.map((cl, i) =>
        `<button type="button" class="op-mode-tab${i === 0 ? " active" : ""}" data-mode="list:${cl.bucket}"><span class="cr-ico cr-ico-users" aria-hidden="true"></span> List of Client ${lpEscapeHtml(cl.label)}</button>`
    ).join("");

    const chartTabHtml = cat.chart
        ? `<button type="button" class="op-mode-tab" data-mode="chart"><span class="cr-ico cr-ico-trend-up" aria-hidden="true"></span> Chart</button>`
        : "";

    return `
      <div class="op-card" data-key="${cat.key}">
        <button type="button" class="op-card-head" aria-expanded="false">
          <div class="op-card-icon">${cat.icon}</div>
          <div class="op-card-title">
            <div class="op-card-label">${lpEscapeHtml(cat.label)}</div>
            ${CRPerf.headSlot}
          </div>
          <div class="op-card-caret">▾</div>
        </button>
        ${CRPerf.bodySlot}
        <div class="op-card-panel">
          <div class="op-mode-tabs">
            ${listTabsHtml}
            ${chartTabHtml}
          </div>
          <div class="op-mode-body" data-mode-body></div>
        </div>
      </div>`;
}

function lpRenderCards() {
    const wrap = document.getElementById("lpCards");
    wrap.innerHTML = lpCategories().map(cat => lpCardMarkup(cat)).join("");
    wrap.style.display = "flex";
    lpCompare.start();
}

// ========================================
// ACCORDION + MODE SWITCHING
// ========================================
document.getElementById("lpCards").addEventListener("click", (e) => {
    const head = e.target.closest(".op-card-head");
    if (head) {
        const card = head.closest(".op-card");
        const willOpen = !card.classList.contains("open");
        document.querySelectorAll("#lpCards .op-card.open").forEach(c => {
            if (c !== card) { c.classList.remove("open"); c.querySelector(".op-card-head").setAttribute("aria-expanded", "false"); }
        });
        card.classList.toggle("open", willOpen);
        head.setAttribute("aria-expanded", willOpen ? "true" : "false");
        if (willOpen) {
            const activeTab = card.querySelector(".op-mode-tab.active");
            lpEnsureModeLoaded(card, activeTab ? activeTab.dataset.mode : "list");
        }
        return;
    }

    const tab = e.target.closest(".op-mode-tab");
    if (tab) {
        const card = tab.closest(".op-card");
        card.querySelectorAll(".op-mode-tab").forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        lpEnsureModeLoaded(card, tab.dataset.mode);
    }
});

async function lpEnsureModeLoaded(card, mode) {
    const key = card.dataset.key;
    const body = card.querySelector("[data-mode-body]");

    if (mode.startsWith("list:")) {
        const bucket = mode.slice(5);
        card._lpListCache = card._lpListCache || {};
        const renderOpts = {
            arrears: LP_ARREARS_CATEGORIES.has(key),
            payoff: key === "payoff",
            filenamePrefix: `${lpState.location || "location"}_${key}_${bucket}`
        };
        if (card._lpListCache[mode]) {
            lpRenderClientListInto(body, card._lpListCache[mode], renderOpts);
            return;
        }
        body.innerHTML = lpSkeletonHtml();
        try {
            const rows = await lpFetchClientListRows(key, bucket);
            card._lpListCache[mode] = rows;
            lpRenderClientListInto(body, rows, renderOpts);
        } catch (err) {
            body.innerHTML = lpErrorHtml(err);
        }
        return;
    }

    // Chart (calendar heatmap) — always re-fetches/re-renders on reselect,
    // same rationale as Branch/Product Performance's own chart tab.
    body.innerHTML = `<div class="op-chart-wrap">${lpSkeletonHtml()}</div>`;
    const chartWrap = body.querySelector(".op-chart-wrap");
    try {
        await lpRenderDisburseChart(chartWrap);
    } catch (err) {
        chartWrap.innerHTML = lpErrorHtml(err);
    }
}

// parT24 and NBC Overdue's client lists use the richer arrears-style
// table (lpArrearsTableHtml) instead of the generic one — same
// convention as Branch/Product Performance's own *_ARREARS_CATEGORIES.
const LP_ARREARS_CATEGORIES = new Set(["parT24", "nbcOverdue"]);

async function lpFetchClientListRows(section, bucket) {
    const q = lpBuildQuery(lpState.meta);
    const url = `${API.BASE_URL}/api/creditreport/location-clients?location=${encodeURIComponent(lpState.location)}` +
        `&section=${encodeURIComponent(section)}&bucket=${encodeURIComponent(bucket)}${q}`;

    const res = await fetch(url, { headers: { Authorization: `Bearer ${lpToken}` } });
    if (!res.ok) throw new Error(t("creditreport.productivity.clientListLoadFailedRetry"));
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || t("creditreport.productivity.clientListLoadFailed"));
    const rows = data.items || [];
    // NBC Overdue lists: the Overdue day they are of (lpOverdueNoteHtml).
    if (section === "nbcOverdue") rows.overdueAsOf = data.overdueAsOf || "";
    return rows;
}

// "dd/mm/yyyy" of an "as of" text ("-" / "" = none).
function lpAsOfDay(v) {
    const m = String(v || "").match(/\d{1,2}\/\d{1,2}\/\d{4}/);
    return m ? m[0] : "";
}

// Over an NBC Overdue list: the day it is of, and — when the cards'
// figures are of another day (the Overdue file was uploaded again since
// the page opened) — a warning with a button that loads them again.
function lpOverdueNoteHtml(rows) {
    const list = lpAsOfDay(rows && rows.overdueAsOf);
    if (!list) return "";
    const card = lpAsOfDay(lpState.data && lpState.data.meta && lpState.data.meta.overdueGridMergeText);
    if (card && card !== list) {
        return `<div class="op-asof op-asof-warn" role="status"><span class="cr-ico cr-ico-warning" aria-hidden="true"></span>`
            + `<span>${lpEscapeHtml(t("creditreport.productivity.asOfMismatch", { card, list }))}</span>`
            + `<button type="button" class="op-asof-refresh" data-op-refresh>${lpEscapeHtml(t("creditreport.productivity.refreshFigures"))}</button></div>`;
    }
    return `<div class="op-asof">${lpEscapeHtml(t("creditreport.productivity.overdueAsOf", { date: list }))}</div>`;
}

// "Update the figures": this page's summary again, the cards drawn again.
async function lpReloadSummary(e) {
    if (e && e.currentTarget) e.currentTarget.disabled = true;
    try {
        lpState.data = await lpFetchSummary(lpState.location, lpState.meta);
    } catch (err) {
        console.error(err);
    }
    lpFinishLoad();
}

// ---- Column specs (same shape as Branch/Product Performance's own) ----
// Functions (not frozen consts) so labels pick up the current language.
function lpClientTableCols() {
    return [
        { key: "name", label: t("creditreport.compare.colName"), type: "text" },
        { key: "cif", label: t("creditreport.compare.colCif"), type: "text" },
        { key: "loanNumber", label: t("creditreport.productivity.colLoanNumber"), type: "text" },
        { key: "class", label: t("creditreport.compare.colClass"), type: "text" },
        { key: "disburseDate", label: t("creditreport.productivity.colDisburseDate"), type: "date" },
        { key: "payoffDate", label: t("creditreport.productivity.colPayoffDate"), type: "date" },
        { key: "renew", label: t("creditreport.productivity.colRenew"), type: "text" },
        { key: "address", label: t("creditreport.productivity.colAddress"), type: "text" },
        { key: "loanSize", label: t("creditreport.productivity.colLoanSize"), type: "number" },
        { key: "osUsd", label: t("creditreport.productivity.colOsUsd"), type: "number" }
    ];
}

function lpArrearsTableCols() {
    return [
        { key: "name", label: t("creditreport.productivity.colCustomer"), type: "text" },
        { key: "loanNumber", label: t("creditreport.productivity.colLoanNumber"), type: "text" },
        { key: "class", label: t("creditreport.compare.colClass"), type: "text" },
        { key: "address", label: t("creditreport.compare.dimLocation"), type: "text" },
        { key: "disburseDate", label: t("creditreport.productivity.colDisDate"), type: "date" },
        { key: "prnOS", label: t("creditreport.productivity.colPrnOs"), type: "number" },
        { key: "intOS", label: t("creditreport.productivity.colIntOs"), type: "number" },
        { key: "prnDue", label: t("creditreport.productivity.colPrnDue"), type: "number" },
        { key: "intDue", label: t("creditreport.productivity.colIntDue"), type: "number" },
        { key: "penalty", label: t("creditreport.productivity.colPenalty"), type: "number" },
        { key: "arreas", label: t("creditreport.productivity.colArreas"), type: "number" },
        { key: "day", label: t("creditreport.productivity.colDay"), type: "number" },
        { key: "balance", label: t("creditreport.productivity.colBalnce"), type: "number" },
        { key: "accountLoan", label: t("creditreport.productivity.colAccountLoan"), type: "text" },
        { key: "cif", label: t("creditreport.compare.colCif"), type: "text" }
    ];
}

function lpTableThHtml(...args) { return CRPerf.kit.tableThHtml(...args); }
function lpTableTdHtml(...args) { return CRPerf.kit.tableTdHtml(...args); }

// The generic list's columns: Disburse Date unless showDate is off,
// Payoff Date only on the Loan Payoff lists.
function lpListCols({ showDate = true, payoff = false } = {}) {
    return lpClientTableCols().filter(c => (showDate || c.key !== "disburseDate") && (payoff || (c.key !== "payoffDate" && c.key !== "renew")));
}

function lpClientTableHtml(rows, { showDate = true, payoff = false } = {}) {
    if (!rows.length && !rows.filtered) return `<div class="op-state">${t("creditreport.productivity.noClientsFound")}</div>`;
    const cols = lpListCols({ showDate, payoff });
    return `
      <div class="op-client-table-wrap">
        <table class="op-client-table">
          <thead><tr>${cols.map(lpTableThHtml).join("")}</tr></thead>
          <tbody>${rows.map(r => `<tr>${cols.map(c => lpTableTdHtml(c, r)).join("")}</tr>`).join("") || CRPerf.kit.noMatchRow(cols.length)}</tbody>
        </table>
      </div>`;
}

function lpArrearsTableHtml(rows) {
    if (!rows.length && !rows.filtered) return `<div class="op-state">${t("creditreport.productivity.noClientsFound")}</div>`;
    const cols = lpArrearsTableCols();
    return `
      <div class="op-client-table-wrap">
        <table class="op-client-table op-client-table--no">
          <thead><tr><th>${t("creditreport.productivity.colNo")}</th>${cols.map(lpTableThHtml).join("")}</tr></thead>
          <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map(c => lpTableTdHtml(c, r)).join("")}</tr>`).join("") || CRPerf.kit.noMatchRow(cols.length + 1)}</tbody>
        </table>
      </div>`;
}

function lpCompareForSort(a, b, type) {
    const blank = v => v === "" || v == null;
    if (type === "number") {
        const na = blank(a) ? Infinity : Number(a);
        const nb = blank(b) ? Infinity : Number(b);
        return na - nb;
    }
    if (type === "date") {
        const da = blank(a) ? "9999-99-99" : a;
        const db = blank(b) ? "9999-99-99" : b;
        return da < db ? -1 : da > db ? 1 : 0;
    }
    const sa = blank(a) ? "￿" : String(a).toLowerCase();
    const sb = blank(b) ? "￿" : String(b).toLowerCase();
    return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function lpExportRowsToExcel(...args) { return CRPerf.kit.exportRowsToExcel(...args); }

// One-stop render for any client list on this page — same "Show More"
// pagination as Branch/Product Performance's own *RenderClientListInto().
//
// Column headers cycle through 3 states: ascending -> descending ->
// default (the order `rows` arrived in) -> ascending again. `rows`
// itself is never mutated — originalRows is a pristine snapshot taken
// once up front, and every render computes a sorted VIEW from it — so
// the "default" state always has an intact original order to return to.
function lpRenderClientListInto(container, rows, { arrears = false, showDate = true, payoff = false, filenamePrefix = "clients" } = {}) {
    const cols = arrears ? lpArrearsTableCols() : lpListCols({ showDate, payoff });
    const buildTableHtml = arrears ? lpArrearsTableHtml : (rs => lpClientTableHtml(rs, { showDate, payoff }));

    const originalRows = rows.slice();
    let visibleCount = Math.min(LP_LIST_PAGE_SIZE, rows.length);
    let sortKey = null;
    let sortDir = 1;
    let sortType = "text";
    // Column filters + Reset (CRPerf.kit.listFilter, owner 10/12/2026).
    const lf = CRPerf.kit.listFilter({
        cols, rows: originalRows,
        onChange: () => { visibleCount = Math.min(LP_LIST_PAGE_SIZE, rows.length); render(); },
        onSort: (key, type, dir) => { sortKey = key; sortType = type; sortDir = dir; render(); }
    });

    function getDisplayRows() {
        const sorted = !sortKey ? originalRows
            : originalRows.slice().sort((a, b) => sortDir * lpCompareForSort(a[sortKey], b[sortKey], sortType));
        return lf.apply(sorted);
    }

    function render() {
        const displayRows = getDisplayRows();
        const visibleRows = displayRows.slice(0, visibleCount);
        visibleRows.filtered = displayRows.filtered;   // no match: keep the header (and its filters)
        const exportBtnHtml = rows.length
            ? `<div class="op-list-actions">${lf.barHtml(displayRows.length, rows.length)}<button type="button" class="op-list-export-btn"><span class="cr-ico cr-ico-download" aria-hidden="true"></span> ${t("creditreport.menu.exportExcel")}</button></div>`
            : "";
        const countHtml = displayRows.length
            ? `<div class="op-list-count">${t("creditreport.productivity.showingXOfY", { shown: visibleRows.length.toLocaleString(), total: displayRows.length.toLocaleString() })}</div>`
            : "";
        const moreHtml = visibleCount < displayRows.length
            ? `<div class="op-list-more-wrap"><button type="button" class="op-list-more-btn">${t("creditreport.productivity.showMore")}</button></div>`
            : "";
        container.innerHTML = lpOverdueNoteHtml(rows) + exportBtnHtml + buildTableHtml(visibleRows) + countHtml + moreHtml;
        container.querySelector("[data-op-refresh]")?.addEventListener("click", lpReloadSummary);
        if (!rows.length) return;
        lf.wire(container);
        lf.decorate(container);

        const thead = container.querySelector("thead");
        if (thead) {
            thead.querySelectorAll("th[data-sort-key]").forEach(th => {
                if (th.dataset.sortKey === sortKey) th.classList.add(sortDir === 1 ? "op-sort-asc" : "op-sort-desc");
                th.addEventListener("click", () => {
                    const key = th.dataset.sortKey;
                    const type = th.dataset.sortType || "text";
                    if (sortKey !== key) {
                        sortKey = key; sortType = type; sortDir = 1;
                    } else if (sortDir === 1) {
                        sortDir = -1;
                    } else {
                        sortKey = null; sortType = "text"; sortDir = 1;
                    }
                    render();
                });
            });
        }

        container.querySelector(".op-list-export-btn")?.addEventListener("click", () => {
            lpExportRowsToExcel(getDisplayRows(), cols, filenamePrefix);
        });
        container.querySelector(".op-list-more-btn")?.addEventListener("click", () => {
            visibleCount = Math.min(visibleCount + LP_LIST_PAGE_SIZE, rows.length);
            render();
        });
    }

    render();
}

// ========================================
// LOAN DISBURSE — CALENDAR HEATMAP
// Same mechanism as Branch/Product Performance's own (*BuildDisburseHeatmapHtml
// etc.) — location-wide (CO+FSRO+Digital combined into one chart, not
// split into three), reused function-for-function under the lp prefix.
// ========================================
function lpHeatBucket(...args) { return CRPerf.kit.heatBucket(...args); }

function lpHeatDow(...args) { return CRPerf.kit.heatDow(...args); }

let lpKhHolidays = new Set();
let lpKhHolidaysPromise = null;
function lpEnsureKhHolidays() {
    if (!lpKhHolidaysPromise) {
        lpKhHolidaysPromise = fetch(`${API.BASE_URL}/api/creditreport/byco/kh-holidays`, {
            headers: { Authorization: `Bearer ${lpToken}` }
        })
            .then(res => res.json())
            .then(data => {
                if (data && data.ok && Array.isArray(data.holidays)) {
                    lpKhHolidays = new Set(data.holidays.map(h => h.date));
                }
            })
            .catch(err => console.error("kh-holidays fetch failed:", err));
    }
    return lpKhHolidaysPromise;
}

function lpBuildDisburseHeatmapHtml(dates, values, counts, locationName, meta, totalData) {
    const maxValue = Math.max(0, ...values);
    const firstDow = new Date(dates[0] + "T00:00:00").getDay();

    let cells = lpHeatDow().map(d => `<div class="op-heat-dow">${d}</div>`).join("");
    for (let i = 0; i < firstDow; i++) cells += `<div class="op-heat-cell op-heat-pad"></div>`;

    dates.forEach((dateStr, i) => {
        const day = Number(dateStr.slice(8, 10));
        const value = values[i] || 0;
        const count = counts[i] || 0;
        const bucket = lpHeatBucket(value, maxValue);
        const dow = new Date(dateStr + "T00:00:00").getDay();

        const classes = ["op-heat-cell"];
        if (bucket) classes.push(`op-heat-h${bucket}`);
        if (dow === 0 || dow === 6) classes.push("op-heat-weekend");
        if (lpKhHolidays.has(dateStr)) classes.push("op-heat-holiday");

        cells += `
          <div class="${classes.join(" ")}"
               data-date="${dateStr}" data-value="${value}" data-count="${count}">
            <span class="op-heat-day">${day}</span>
            ${count > 0 ? `<span class="op-heat-badge">${count}</span>` : ""}
          </div>`;
    });

    const displayedMonthKey = dates[0].slice(0, 7);
    const isOriginalMonth = meta && meta.fromDate && displayedMonthKey === meta.fromDate.slice(0, 7);

    let period, totalLoan, totalValue;
    if (isOriginalMonth && meta.toDate) {
        period = `${lpFmtDateDDMMYY(meta.fromDate)}-${lpFmtDateDDMMYY(meta.toDate)}`;
        totalLoan = lpGet(totalData, "loanDisburse.loan");
        totalValue = lpGet(totalData, "loanDisburse.value");
    } else {
        period = `${lpFmtDateDDMMYY(dates[0])}-${lpFmtDateDDMMYY(dates[dates.length - 1])}`;
        totalLoan = counts.reduce((sum, c) => sum + (c || 0), 0);
        totalValue = values.reduce((sum, v) => sum + (v || 0), 0);
    }

    const monthLabel = new Date(dates[0] + "T00:00:00")
        .toLocaleString("en-US", { month: "long", year: "numeric" });

    return `
      <div class="op-heat-title">${t("creditreport.productivity.dailyLoanDisbursement")} — ${lpEscapeHtml(locationName)}</div>
      <div class="op-heat-subtitle-group">
        <div class="op-heat-subtitle-line">${t("creditreport.productivity.periodDate")}: ${period}</div>
        <div class="op-heat-subtitle-line">${t("creditreport.productivity.totalDisburse")}: ${lpFmtNum(totalLoan)}LD, USD${lpFmtNum(totalValue)}</div>
      </div>
      <div class="op-heat-grid">${cells}</div>
      <div class="op-heat-legend">
        <span>${t("creditreport.productivity.less")}</span>
        <span class="op-heat-sw op-heat-h0"></span>
        <span class="op-heat-sw op-heat-h1"></span>
        <span class="op-heat-sw op-heat-h2"></span>
        <span class="op-heat-sw op-heat-h3"></span>
        <span class="op-heat-sw op-heat-h4"></span>
        <span>${t("creditreport.productivity.more")}</span>
      </div>
      <div class="op-heat-legend op-heat-legend-2">
        <span class="op-heat-sw op-heat-ring-weekend"></span><span>${t("creditreport.productivity.weekend")}</span>
        <span class="op-heat-sw op-heat-ring-holiday"></span><span>${t("creditreport.productivity.holiday")}</span>
      </div>
      <div class="op-heat-nav">
        <button type="button" class="op-heat-nav-btn" data-dir="prev" aria-label="${t("creditreport.compare.prevMonth")}">‹</button>
        <span class="op-heat-nav-label">${lpEscapeHtml(monthLabel)}</span>
        <button type="button" class="op-heat-nav-btn" data-dir="next" aria-label="${t("creditreport.compare.nextMonth")}">›</button>
      </div>
      <div class="op-heat-day-panel"></div>`;
}

function lpWireDisburseNav(...args) { return CRPerf.kit.wireDisburseNav(...args); }

function lpShiftMonthKey(...args) { return CRPerf.kit.shiftMonthKey(...args); }

let lpHeatTooltipEl = null;
function lpEnsureHeatTooltip() {
    if (!lpHeatTooltipEl) {
        lpHeatTooltipEl = document.createElement("div");
        lpHeatTooltipEl.className = "op-heat-tooltip";
        document.body.appendChild(lpHeatTooltipEl);
    }
    return lpHeatTooltipEl;
}

function lpShowHeatTooltip(...args) { return CRPerf.kit.showHeatTooltip(...args); }

function lpWireHeatmapTooltips(container) {
    const tooltip = lpEnsureHeatTooltip();
    container.querySelectorAll(".op-heat-cell:not(.op-heat-pad)").forEach(cell => {
        cell.addEventListener("mouseenter", () => lpShowHeatTooltip(cell, tooltip));
        cell.addEventListener("mousemove", e => {
            tooltip.style.transform = "";
            tooltip.style.left = `${e.clientX + 14}px`;
            tooltip.style.top = `${e.clientY + 14}px`;
        });
        cell.addEventListener("mouseleave", () => tooltip.classList.remove("show"));
    });
}

// Unlike Officer Productivity's per-day panel (one officer, one bucket
// implicitly), a location day's disbursements can span CO/FSRO/Digital —
// the heatmap itself is combined, so the day-click panel fetches all
// three buckets in parallel and merges them, rather than adding a
// bucket-less "all" mode to the location-clients endpoint just for this.
async function lpFetchDayClients(dateKey) {
    const q = lpBuildQuery({ ...lpState.meta, fromDate: dateKey, toDate: dateKey });
    const buckets = lpFsroOnly() ? ["fsro"] : ["co", "fsro", "digital"];
    const results = await Promise.all(buckets.map(async bucket => {
        const url = `${API.BASE_URL}/api/creditreport/location-clients?location=${encodeURIComponent(lpState.location)}` +
            `&section=disburse&bucket=${bucket}${q}`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${lpToken}` } });
        if (!res.ok) throw new Error(t("creditreport.productivity.dayClientsLoadFailedRetry"));
        const data = await res.json();
        if (!data.ok) throw new Error(data.message || t("creditreport.productivity.dayClientsLoadFailed"));
        return data.items || [];
    }));
    return results.flat();
}

function lpWireDayClientPanel(container) {
    const panel = container.querySelector(".op-heat-day-panel");
    if (!panel) return;
    let activeDate = null;

    container.querySelectorAll(".op-heat-cell:not(.op-heat-pad)").forEach(cell => {
        cell.addEventListener("click", async e => {
            e.stopPropagation();
            const date = cell.dataset.date;

            container.querySelectorAll(".op-heat-cell.op-heat-cell-selected")
                .forEach(c => c.classList.remove("op-heat-cell-selected"));

            if (activeDate === date) {
                activeDate = null;
                panel.innerHTML = "";
                return;
            }
            activeDate = date;
            cell.classList.add("op-heat-cell-selected");

            const [, mm, dd] = date.split("-");
            const count = Number(cell.dataset.count) || 0;
            const heading = `<div class="op-heat-day-panel-head">${dd}-${mm}: ${t("creditreport.productivity.loanCount", { count })}</div>`;

            if (count === 0) {
                panel.innerHTML = `<div class="op-heat-day-panel-head">${dd}-${mm}: No disbursement</div>`;
                return;
            }

            panel.innerHTML = heading + lpSkeletonHtml();
            try {
                const rows = await lpFetchDayClients(date);
                if (activeDate !== date) return;
                panel.innerHTML = heading + `<div class="op-heat-day-panel-body"></div>`;
                lpRenderClientListInto(panel.querySelector(".op-heat-day-panel-body"), rows, {
                    showDate: false,
                    filenamePrefix: `${lpState.location || "location"}_disburse_${date}`
                });
            } catch (err) {
                if (activeDate !== date) return;
                panel.innerHTML = heading + lpErrorHtml(err);
            }
        });
    });
}

let lpDisburseChartAnchor = null;

async function lpFetchDisburseChartData(monthOverride) {
    const metaForQuery = monthOverride ? { ...lpState.meta, fromDate: monthOverride } : lpState.meta;
    const q = lpBuildQuery(metaForQuery);
    const url = `${API.BASE_URL}/api/creditreport/location-disburse-chart?location=${encodeURIComponent(lpState.location)}${q}`;

    const holidaysReady = lpEnsureKhHolidays();

    const res = await fetch(url, { headers: { Authorization: `Bearer ${lpToken}` } });
    if (!res.ok) throw new Error(t("creditreport.productivity.chartLoadFailedRetry"));
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || t("creditreport.productivity.chartLoadFailed"));
    await holidaysReady;

    const dates = data.dates || [];
    if (!dates.length) {
        lpDisburseChartData = null;
        return null;
    }
    lpDisburseChartData = { dates, values: data.values || [], counts: data.counts || [] };
    lpDisburseChartAnchor = `${dates[0].slice(0, 7)}-01`;
    return lpDisburseChartData;
}

function lpRenderDisburseHeatmapInto(container, fullscreen) {
    const { dates, values, counts } = lpDisburseChartData;
    const btnHtml = fullscreen
        ? ""
        : `<button type="button" class="op-chart-fullscreen-btn" aria-label="${t("creditreport.productivity.fullscreenChartAria")}"><span class="cr-ico cr-ico-fullscreen" aria-hidden="true"></span></button>`;
    container.innerHTML = btnHtml + lpBuildDisburseHeatmapHtml(dates, values, counts, lpState.location, lpState.meta, lpState.data?.total);

    lpWireHeatmapTooltips(container);
    lpWireDayClientPanel(container);
    if (!fullscreen) lpWireChartFullscreenTriggers(container);
    lpWireDisburseNav(container, delta => lpNavigateDisburseMonth(delta, container, fullscreen));
}

async function lpNavigateDisburseMonth(delta, container, fullscreen) {
    const newAnchor = lpShiftMonthKey(lpDisburseChartAnchor, delta);
    container.innerHTML = lpSkeletonHtml();
    try {
        const chartData = await lpFetchDisburseChartData(newAnchor);
        if (!chartData) {
            container.innerHTML = `<div class="op-state">${t("creditreport.productivity.noDisbursementDataPeriod")}</div>`;
            return;
        }
        lpRenderDisburseHeatmapInto(container, fullscreen);
    } catch (err) {
        container.innerHTML = lpErrorHtml(err);
    }
}

async function lpRenderDisburseChart(wrap) {
    const chartData = await lpFetchDisburseChartData();
    if (!chartData) {
        wrap.innerHTML = `<div class="op-state">${t("creditreport.productivity.noDisbursementDataPeriod")}</div>`;
        return;
    }
    lpRenderDisburseHeatmapInto(wrap, false);
}

function lpWireChartFullscreenTriggers(wrap) {
    wrap.addEventListener("click", lpOpenChartFullscreen);
}

async function lpOpenChartFullscreen() {
    if (!lpDisburseChartData) return;
    const overlay = document.getElementById("lpChartFsOverlay");
    const body = document.getElementById("lpChartFsBody");
    if (!overlay || !body) return;

    overlay.hidden = false;
    document.body.style.overflow = "hidden";

    lpRenderDisburseHeatmapInto(body, true);

    try {
        if (overlay.requestFullscreen) await overlay.requestFullscreen();
        else if (overlay.webkitRequestFullscreen) overlay.webkitRequestFullscreen();
    } catch (e) { /* not supported / denied — the CSS overlay alone still works */ }
}

function lpCloseChartFullscreen() {
    const overlay = document.getElementById("lpChartFsOverlay");
    if (!overlay || overlay.hidden) return;

    overlay.hidden = true;
    document.body.style.overflow = "";

    if (document.fullscreenElement === overlay) {
        try { document.exitFullscreen(); } catch (e) { /* no-op */ }
    }
}

document.getElementById("lpChartFsClose")?.addEventListener("click", lpCloseChartFullscreen);

document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) lpCloseChartFullscreen();
});

// ========================================
// INIT
// ========================================
function lpFinishLoad() {
    document.getElementById("lpPageSkel").style.display = "none";
    lpRenderHeader();
    lpRenderCards();
}

function lpShowEmpty(msg) {
    document.getElementById("lpPageSkel").style.display = "none";
    const el = document.getElementById("lpEmpty");
    el.textContent = msg;
    el.style.display = "block";
}

async function lpInit() {
    const { location: locationName, meta } = lpReadParams();
    lpState.meta = meta;

    if (!locationName) {
        lpShowEmpty(t("creditreport.productivity.noLocationSpecified"));
        return;
    }
    lpState.location = locationName;

    try {
        const data = await lpFetchSummary(locationName, meta);
        lpState.data = data;
        lpFinishLoad();
    } catch (err) {
        console.error(err);
        lpShowEmpty(err.message || t("creditreport.productivity.networkErrorLocationData"));
    }
}

lpInit();
