// ========================================
// PRODUCT PERFORMANCE — per-product drill-down from
// RepDetailbyProduct.html (click a product name there to land here).
//
// CO / FSRO / Digital breakdown — every category splits the same way,
// just scoped by product instead of branch. Digital here is NOT the
// officer-ID-based concept Branch Productivity uses for its own page —
// it's product-driven (reintroduced 2026-09-29 per explicit request):
// Advance Salary Loan, Loan againts Term Deposit, Payroll Loan, and By
// Now Pay Later aren't real CO/FSRO officer productivity at all, so
// EVERY row of one of those 4 products counts as Digital regardless of
// its own team field (see DIGITAL_PRODUCTS in
// CM-backend's lib/creditreport-product.js). A page for one of those 4
// products is therefore entirely Digital (CO/FSRO both zero); every
// other product page has zero Digital. CM-backend's
// computeProductPerformance() reuses the exact same column indices
// already confirmed in lib/creditreport-branch.js for these 5 sheets.
//
// Like Branch Productivity, there's no "already-fetched" instant-paint
// handoff: RepDetailbyProduct.js's own report only ever holds each
// product's combined Total, never the CO/FSRO/Digital breakdown, so this
// page always fetches its own summary on load (URL query string only —
// product name + the report's current date filters — no sessionStorage
// cache needed).
//
// BACKEND ENDPOINTS (CM-backend's lib/creditreport-product.js)
//   GET /api/creditreport/product-performance-summary
//     ?product=<name>&fromDate=&toDate=&woFromDate=&woToDate=
//   -> { ok, product, meta, co, fsro, digital, total }
//   Each of co/fsro/digital/total has the same shape:
//     { loanOutstanding:{loan,client,value}, loanDisburse:{loan,value},
//       parT24:{loan,value,parPct}, nbcOverdue:{...8 keys...},
//       writeOff:{balanceWO,wo,woCollected} }
//
//   GET /api/creditreport/product-clients
//     ?product=<name>&section=<outstanding|disburse|parT24|nbcOverdue|
//               writeOff>&bucket=<co|fsro|digital>
//     &fromDate=&toDate=&woFromDate=&woToDate=
//   -> { ok, items: [...] } — same row shape as Branch Productivity's
//      branch-clients (see that file's own header comment for the full
//      field-by-field breakdown).
//
//   GET /api/creditreport/product-disburse-chart
//     ?product=<name>&fromDate=
//   -> { ok, labels, dates, values, counts }
//   Product-wide daily disbursement (CO+FSRO+Digital combined — one
//   chart, not three), same mechanism as branch-disburse-chart.
//
//   GET /api/creditreport/byco/kh-holidays — reused as-is (not
//   product-specific), same as Branch/Officer Productivity.
//
// CLIENT LIST PAGINATION — same "Show More" pagination as Branch
// Productivity (a product can carry far more clients under one category
// than a single officer would) — see ppRenderClientListInto().
// ========================================

const t = (key, vars) => window.CMI18n ? CMI18n.t(key, vars) : key;

// Built by a function (not a frozen module-level const) so every label
// picks up the current language whenever a card is (re)rendered, rather
// than being baked in once at page-load time.
function ppCategories() {
    const clientLists = () => [
        { bucket: "co", label: t("creditreport.byBranch.teamCo") },
        { bucket: "fsro", label: t("creditreport.byCO.fsro") },
        { bucket: "digital", label: t("creditreport.byBranch.teamDigital") }
    ].filter(c => !ppFsroOnly() || c.bucket === "fsro");
    const loan = k => ({ k, label: t("creditreport.productivity.colLoan") });
    const value = k => ({ k, label: t("creditreport.detail.colValue"), money: true, main: true });
    const par = k => ({ k, label: t("creditreport.productivity.colPar"), pct: true });
    // fields: the section's figures per CO / FSRO / Digital / Total row
    // (main = the one compared with last month row by row); risk = a
    // rise is bad news. No Monthly Plan by product.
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

const PP_LIST_PAGE_SIZE = 100;

const ppToken =
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

let ppState = { product: null, meta: null, data: null };

// Last-fetched Loan Disburse heatmap data — kept around so the
// fullscreen view can re-render without re-fetching.
let ppDisburseChartData = null;

// ========================================
// HELPERS
// ========================================
function ppGet(...args) { return CRPerf.kit.get(...args); }
function ppFmtNum(...args) { return CRPerf.kit.fmtNum(...args); }
function ppFmtDateDMY(...args) { return CRPerf.kit.fmtDateDMY(...args); }
function ppFmtDateDDMMYY(...args) { return CRPerf.kit.fmtDateDDMMYY(...args); }
function ppToDMY(...args) { return CRPerf.kit.toDMY(...args); }
function ppEscapeHtml(...args) { return CRPerf.kit.escapeHtml(...args); }
function ppSkeletonHtml(...args) { return CRPerf.kit.skeletonHtml(...args); }
function ppErrorHtml(...args) { return CRPerf.kit.errorHtml(...args); }

// ========================================
// READ PRODUCT + FILTERS FROM THE URL
// ========================================
function ppReadParams() {
    const params = new URLSearchParams(location.search);
    return {
        product: params.get("product") || "",
        meta: {
            fromDate: params.get("fromDate") || "",
            toDate: params.get("toDate") || "",
            woFromDate: params.get("woFromDate") || "",
            woToDate: params.get("woToDate") || ""
        }
    };
}

function ppBuildQuery(meta) {
    const parts = [];
    if (meta.fromDate) parts.push(`fromDate=${ppToDMY(meta.fromDate)}`);
    if (meta.toDate) parts.push(`toDate=${ppToDMY(meta.toDate)}`);
    if (meta.woFromDate) parts.push(`woFromDate=${ppToDMY(meta.woFromDate)}`);
    if (meta.woToDate) parts.push(`woToDate=${ppToDMY(meta.woToDate)}`);
    return parts.length ? `&${parts.join("&")}` : "";
}

async function ppFetchSummary(product, meta) {
    const url = `${API.BASE_URL}/api/creditreport/product-performance-summary?product=${encodeURIComponent(product)}${ppBuildQuery(meta)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${ppToken}` } });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || t("creditreport.productivity.failedLoadProductData"));
    return data;
}

// ========================================
// RENDER — HEADER + CARDS
// ========================================
function ppRenderHeader() {
    const product = ppState.product;
    const meta = ppState.meta;

    document.getElementById("ppAvatar").textContent =
        (product || "?").trim().charAt(0).toUpperCase() || "?";
    document.getElementById("ppProductName").textContent = product || "-";

    const chips = [];
    if (meta.fromDate && meta.toDate) {
        chips.push(`${ppFmtDateDMY(meta.fromDate)} – ${ppFmtDateDMY(meta.toDate)}`);
    }
    // The NBC Overdue day the cards' figures are of (owner, 02/12/2026).
    const odDay = ppAsOfDay(ppState.data && ppState.data.meta && ppState.data.meta.overdueGridMergeText);
    if (odDay) chips.push(t("creditreport.productivity.overdueChip", { date: odDay }));
    document.getElementById("ppProductMeta").innerHTML =
        chips.map(c => `<span class="op-meta-chip">${ppEscapeHtml(c)}</span>`).join("");

    document.getElementById("ppHeaderCard").style.display = "flex";
}

// ========================================
// COMPARISON — Actual Only | Last Month (cr-perf.js; there is no
// Monthly Plan by product). Last Month = the product's last saved Daily
// History day of last month (CRLastMonth, T24 from its NBC Overdue).
// The saved day keeps only the product's total, not its CO / FSRO /
// Digital split, so only the Total row has last month's figures.
// ========================================
const PP_BUCKETS = ["co", "fsro", "digital", "total"];

// An FSRO-only branch manager (Staff scope "fsro") is served the FSRO
// part only (the server marks it staffScope: "fsro"): CO and Digital
// would always read 0, so they are not shown.
function ppFsroOnly() {
    return !!(ppState.data && ppState.data.staffScope === "fsro");
}
function ppBuckets() {
    return ppFsroOnly() ? PP_BUCKETS.filter(b => b === "fsro" || b === "total") : PP_BUCKETS;
}

function ppBucketLabel(b) {
    return b === "co" ? t("creditreport.byBranch.teamCo")
        : b === "fsro" ? t("creditreport.byCO.fsro")
            : b === "digital" ? t("creditreport.byBranch.teamDigital")
                : t("common.total");
}

const ppCompare = CRPerf.controller({
    ids: { compare: "ppCompare", note: "ppCompareNote", strip: "ppStrip", cards: "ppCards" },
    cats: () => ppCategories(),
    rows: (cat, last) => ppBuckets().map(b => ({
        label: ppBucketLabel(b),
        data: ppState.data[b],
        last: b === "total" ? last : null,
        total: b === "total",
        head: b === "total"
    })),
    current: () => ppState.data.total,
    strip: [
        { label: t("creditreport.perf.kpiOutstanding"), k: "loanOutstanding.value", money: true,
            sub: cur => `${ppEscapeHtml(t("creditreport.productivity.colLoan"))} ${ppFmtNum(ppGet(cur, "loanOutstanding.loan"))}` },
        { label: t("creditreport.perf.kpiNbc"), k: "nbcOverdue.total.parPct", pct: true, risk: true,
            sub: cur => CRPerf.fmt(ppGet(cur, "nbcOverdue.total.value"), { money: true }, true) },
        { label: t("creditreport.perf.kpiDisburse"), k: "loanDisburse.value", money: true,
            sub: cur => `${ppEscapeHtml(t("creditreport.productivity.colLoan"))} ${ppFmtNum(ppGet(cur, "loanDisburse.loan"))}` }
    ],
    toDate: () => ppState.data.toDate || ppState.meta.toDate,
    loadLastMonth: async () => {
        const all = String(ppState.product || "") === "All Product";
        const info = await CRLastMonth.load({
            endpoint: "/api/creditreport/byproduct/history",
            token: ppToken,
            toDate: ppState.data.toDate || ppState.meta.toDate,
            query: all ? {} : { product: ppState.product }
        });
        const day = info && info.day;
        const raw = !day ? null : all ? day.total : (day.items || []).find(it => it.product === ppState.product);
        return { info, row: raw ? CRLastMonth.scopeSaved(raw, { t24Class: [], t24Product: [], nbcProduct: [] }) : null };
    },
    lastMonthNote: t("creditreport.perf.lmTotalOnly")
});

function ppCardMarkup(cat) {
    const listTabsHtml = cat.clientLists.map((cl, i) =>
        `<button type="button" class="op-mode-tab${i === 0 ? " active" : ""}" data-mode="list:${cl.bucket}"><span class="cr-ico cr-ico-users" aria-hidden="true"></span> ${t("creditreport.productivity.listOfClient")} ${ppEscapeHtml(cl.label)}</button>`
    ).join("");

    const chartTabHtml = cat.chart
        ? `<button type="button" class="op-mode-tab" data-mode="chart"><span class="cr-ico cr-ico-trend-up" aria-hidden="true"></span> ${t("creditreport.detail.chart")}</button>`
        : "";

    return `
      <div class="op-card" data-key="${cat.key}">
        <button type="button" class="op-card-head" aria-expanded="false">
          <div class="op-card-icon">${cat.icon}</div>
          <div class="op-card-title">
            <div class="op-card-label">${ppEscapeHtml(cat.label)}</div>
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

function ppRenderCards() {
    const wrap = document.getElementById("ppCards");
    wrap.innerHTML = ppCategories().map(cat => ppCardMarkup(cat)).join("");
    wrap.style.display = "flex";
    ppCompare.start();
}

// ========================================
// ACCORDION + MODE SWITCHING
// ========================================
document.getElementById("ppCards").addEventListener("click", (e) => {
    const head = e.target.closest(".op-card-head");
    if (head) {
        const card = head.closest(".op-card");
        const willOpen = !card.classList.contains("open");
        document.querySelectorAll("#ppCards .op-card.open").forEach(c => {
            if (c !== card) { c.classList.remove("open"); c.querySelector(".op-card-head").setAttribute("aria-expanded", "false"); }
        });
        card.classList.toggle("open", willOpen);
        head.setAttribute("aria-expanded", willOpen ? "true" : "false");
        if (willOpen) {
            const activeTab = card.querySelector(".op-mode-tab.active");
            ppEnsureModeLoaded(card, activeTab ? activeTab.dataset.mode : "list");
        }
        return;
    }

    const tab = e.target.closest(".op-mode-tab");
    if (tab) {
        const card = tab.closest(".op-card");
        card.querySelectorAll(".op-mode-tab").forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        ppEnsureModeLoaded(card, tab.dataset.mode);
    }
});

async function ppEnsureModeLoaded(card, mode) {
    const key = card.dataset.key;
    const body = card.querySelector("[data-mode-body]");

    if (mode.startsWith("list:")) {
        const bucket = mode.slice(5);
        card._ppListCache = card._ppListCache || {};
        const renderOpts = {
            arrears: PP_ARREARS_CATEGORIES.has(key),
            payoff: key === "payoff",
            filenamePrefix: `${ppState.product || "product"}_${key}_${bucket}`
        };
        if (card._ppListCache[mode]) {
            ppRenderClientListInto(body, card._ppListCache[mode], renderOpts);
            return;
        }
        body.innerHTML = ppSkeletonHtml();
        try {
            const rows = await ppFetchClientListRows(key, bucket);
            card._ppListCache[mode] = rows;
            ppRenderClientListInto(body, rows, renderOpts);
        } catch (err) {
            body.innerHTML = ppErrorHtml(err);
        }
        return;
    }

    // Chart (calendar heatmap) — always re-fetches/re-renders on reselect,
    // same rationale as Branch Productivity's own chart tab.
    body.innerHTML = `<div class="op-chart-wrap">${ppSkeletonHtml()}</div>`;
    const chartWrap = body.querySelector(".op-chart-wrap");
    try {
        await ppRenderDisburseChart(chartWrap);
    } catch (err) {
        chartWrap.innerHTML = ppErrorHtml(err);
    }
}

// parT24 and NBC Overdue's client lists use the richer arrears-style
// table (ppArrearsTableHtml) instead of the generic one — same
// convention as Branch Productivity's BP_ARREARS_CATEGORIES.
const PP_ARREARS_CATEGORIES = new Set(["parT24", "nbcOverdue"]);

async function ppFetchClientListRows(section, bucket) {
    const q = ppBuildQuery(ppState.meta);
    const url = `${API.BASE_URL}/api/creditreport/product-clients?product=${encodeURIComponent(ppState.product)}` +
        `&section=${encodeURIComponent(section)}&bucket=${encodeURIComponent(bucket)}${q}`;

    const res = await fetch(url, { headers: { Authorization: `Bearer ${ppToken}` } });
    if (!res.ok) throw new Error(t("creditreport.productivity.clientListLoadFailedRetry"));
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || t("creditreport.productivity.clientListLoadFailed"));
    const rows = data.items || [];
    // NBC Overdue lists: the Overdue day they are of (ppOverdueNoteHtml).
    if (section === "nbcOverdue") rows.overdueAsOf = data.overdueAsOf || "";
    return rows;
}

// "dd/mm/yyyy" of an "as of" text ("-" / "" = none).
function ppAsOfDay(v) {
    const m = String(v || "").match(/\d{1,2}\/\d{1,2}\/\d{4}/);
    return m ? m[0] : "";
}

// Over an NBC Overdue list: the day it is of, and — when the cards'
// figures are of another day (the Overdue file was uploaded again since
// the page opened) — a warning with a button that loads them again.
function ppOverdueNoteHtml(rows) {
    const list = ppAsOfDay(rows && rows.overdueAsOf);
    if (!list) return "";
    const card = ppAsOfDay(ppState.data && ppState.data.meta && ppState.data.meta.overdueGridMergeText);
    if (card && card !== list) {
        return `<div class="op-asof op-asof-warn" role="status"><span class="cr-ico cr-ico-warning" aria-hidden="true"></span>`
            + `<span>${ppEscapeHtml(t("creditreport.productivity.asOfMismatch", { card, list }))}</span>`
            + `<button type="button" class="op-asof-refresh" data-op-refresh>${ppEscapeHtml(t("creditreport.productivity.refreshFigures"))}</button></div>`;
    }
    return `<div class="op-asof">${ppEscapeHtml(t("creditreport.productivity.overdueAsOf", { date: list }))}</div>`;
}

// "Update the figures": this page's summary again, the cards drawn again.
async function ppReloadSummary(e) {
    if (e && e.currentTarget) e.currentTarget.disabled = true;
    try {
        ppState.data = await ppFetchSummary(ppState.product, ppState.meta);
    } catch (err) {
        console.error(err);
    }
    ppFinishLoad();
}

// ---- Column specs (same shape as Branch Productivity's own) ----
// Functions (not frozen consts) so labels pick up the current language.
function ppClientTableCols() {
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

function ppArrearsTableCols() {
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

function ppTableThHtml(...args) { return CRPerf.kit.tableThHtml(...args); }
function ppTableTdHtml(...args) { return CRPerf.kit.tableTdHtml(...args); }

// The generic list's columns: Disburse Date unless showDate is off,
// Payoff Date only on the Loan Payoff lists.
function ppListCols({ showDate = true, payoff = false } = {}) {
    return ppClientTableCols().filter(c => (showDate || c.key !== "disburseDate") && (payoff || (c.key !== "payoffDate" && c.key !== "renew")));
}

function ppClientTableHtml(rows, { showDate = true, payoff = false } = {}) {
    if (!rows.length && !rows.filtered) return `<div class="op-state">${t("creditreport.productivity.noClientsFound")}</div>`;
    const cols = ppListCols({ showDate, payoff });
    return `
      <div class="op-client-table-wrap">
        <table class="op-client-table">
          <thead><tr>${cols.map(ppTableThHtml).join("")}</tr></thead>
          <tbody>${rows.map(r => `<tr>${cols.map(c => ppTableTdHtml(c, r)).join("")}</tr>`).join("") || CRPerf.kit.noMatchRow(cols.length)}</tbody>
        </table>
      </div>`;
}

function ppArrearsTableHtml(rows) {
    if (!rows.length && !rows.filtered) return `<div class="op-state">${t("creditreport.productivity.noClientsFound")}</div>`;
    const cols = ppArrearsTableCols();
    return `
      <div class="op-client-table-wrap">
        <table class="op-client-table op-client-table--no">
          <thead><tr><th>${t("creditreport.productivity.colNo")}</th>${cols.map(ppTableThHtml).join("")}</tr></thead>
          <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map(c => ppTableTdHtml(c, r)).join("")}</tr>`).join("") || CRPerf.kit.noMatchRow(cols.length + 1)}</tbody>
        </table>
      </div>`;
}

function ppCompareForSort(a, b, type) {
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

function ppExportRowsToExcel(...args) { return CRPerf.kit.exportRowsToExcel(...args); }

// One-stop render for any client list on this page — same "Show More"
// pagination as Branch Productivity's own bpRenderClientListInto().
//
// Column headers cycle through 3 states: ascending -> descending ->
// default (the order `rows` arrived in) -> ascending again. `rows`
// itself is never mutated — originalRows is a pristine snapshot taken
// once up front, and every render computes a sorted VIEW from it — so
// the "default" state always has an intact original order to return to.
function ppRenderClientListInto(container, rows, { arrears = false, showDate = true, payoff = false, filenamePrefix = "clients" } = {}) {
    const cols = arrears ? ppArrearsTableCols() : ppListCols({ showDate, payoff });
    const buildTableHtml = arrears ? ppArrearsTableHtml : (rs => ppClientTableHtml(rs, { showDate, payoff }));

    const originalRows = rows.slice();
    let visibleCount = Math.min(PP_LIST_PAGE_SIZE, rows.length);
    let sortKey = null;
    let sortDir = 1;
    let sortType = "text";
    // Column filters + Reset (CRPerf.kit.listFilter, owner 10/12/2026).
    const lf = CRPerf.kit.listFilter({
        cols, rows: originalRows,
        onChange: () => { visibleCount = Math.min(PP_LIST_PAGE_SIZE, rows.length); render(); },
        onSort: (key, type, dir) => { sortKey = key; sortType = type; sortDir = dir; render(); }
    });

    function getDisplayRows() {
        const sorted = !sortKey ? originalRows
            : originalRows.slice().sort((a, b) => sortDir * ppCompareForSort(a[sortKey], b[sortKey], sortType));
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
        container.innerHTML = ppOverdueNoteHtml(rows) + exportBtnHtml + buildTableHtml(visibleRows) + countHtml + moreHtml;
        container.querySelector("[data-op-refresh]")?.addEventListener("click", ppReloadSummary);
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
            ppExportRowsToExcel(getDisplayRows(), cols, filenamePrefix);
        });
        container.querySelector(".op-list-more-btn")?.addEventListener("click", () => {
            visibleCount = Math.min(visibleCount + PP_LIST_PAGE_SIZE, rows.length);
            render();
        });
    }

    render();
}

// ========================================
// LOAN DISBURSE — CALENDAR HEATMAP
// Same mechanism as Branch Productivity's own (bpBuildDisburseHeatmapHtml
// etc.) — product-wide (CO+FSRO+Digital combined into one chart, not
// split into three), reused function-for-function under the pp prefix.
// ========================================
function ppHeatBucket(...args) { return CRPerf.kit.heatBucket(...args); }

function ppHeatDow(...args) { return CRPerf.kit.heatDow(...args); }

let ppKhHolidays = new Set();
let ppKhHolidaysPromise = null;
function ppEnsureKhHolidays() {
    if (!ppKhHolidaysPromise) {
        ppKhHolidaysPromise = fetch(`${API.BASE_URL}/api/creditreport/byco/kh-holidays`, {
            headers: { Authorization: `Bearer ${ppToken}` }
        })
            .then(res => res.json())
            .then(data => {
                if (data && data.ok && Array.isArray(data.holidays)) {
                    ppKhHolidays = new Set(data.holidays.map(h => h.date));
                }
            })
            .catch(err => console.error("kh-holidays fetch failed:", err));
    }
    return ppKhHolidaysPromise;
}

function ppBuildDisburseHeatmapHtml(dates, values, counts, product, meta, totalData) {
    const maxValue = Math.max(0, ...values);
    const firstDow = new Date(dates[0] + "T00:00:00").getDay();

    let cells = ppHeatDow().map(d => `<div class="op-heat-dow">${d}</div>`).join("");
    for (let i = 0; i < firstDow; i++) cells += `<div class="op-heat-cell op-heat-pad"></div>`;

    dates.forEach((dateStr, i) => {
        const day = Number(dateStr.slice(8, 10));
        const value = values[i] || 0;
        const count = counts[i] || 0;
        const bucket = ppHeatBucket(value, maxValue);
        const dow = new Date(dateStr + "T00:00:00").getDay();

        const classes = ["op-heat-cell"];
        if (bucket) classes.push(`op-heat-h${bucket}`);
        if (dow === 0 || dow === 6) classes.push("op-heat-weekend");
        if (ppKhHolidays.has(dateStr)) classes.push("op-heat-holiday");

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
        period = `${ppFmtDateDDMMYY(meta.fromDate)}-${ppFmtDateDDMMYY(meta.toDate)}`;
        totalLoan = ppGet(totalData, "loanDisburse.loan");
        totalValue = ppGet(totalData, "loanDisburse.value");
    } else {
        period = `${ppFmtDateDDMMYY(dates[0])}-${ppFmtDateDDMMYY(dates[dates.length - 1])}`;
        totalLoan = counts.reduce((sum, c) => sum + (c || 0), 0);
        totalValue = values.reduce((sum, v) => sum + (v || 0), 0);
    }

    const monthLabel = new Date(dates[0] + "T00:00:00")
        .toLocaleString("en-US", { month: "long", year: "numeric" });

    return `
      <div class="op-heat-title">${t("creditreport.productivity.dailyLoanDisbursement")} — ${ppEscapeHtml(product)}</div>
      <div class="op-heat-subtitle-group">
        <div class="op-heat-subtitle-line">${t("creditreport.productivity.periodDate")}: ${period}</div>
        <div class="op-heat-subtitle-line">${t("creditreport.productivity.totalDisburse")}: ${ppFmtNum(totalLoan)}LD, USD${ppFmtNum(totalValue)}</div>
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
        <span class="op-heat-nav-label">${ppEscapeHtml(monthLabel)}</span>
        <button type="button" class="op-heat-nav-btn" data-dir="next" aria-label="${t("creditreport.compare.nextMonth")}">›</button>
      </div>
      <div class="op-heat-day-panel"></div>`;
}

function ppWireDisburseNav(...args) { return CRPerf.kit.wireDisburseNav(...args); }

function ppShiftMonthKey(...args) { return CRPerf.kit.shiftMonthKey(...args); }

let ppHeatTooltipEl = null;
function ppEnsureHeatTooltip() {
    if (!ppHeatTooltipEl) {
        ppHeatTooltipEl = document.createElement("div");
        ppHeatTooltipEl.className = "op-heat-tooltip";
        document.body.appendChild(ppHeatTooltipEl);
    }
    return ppHeatTooltipEl;
}

function ppShowHeatTooltip(...args) { return CRPerf.kit.showHeatTooltip(...args); }

function ppWireHeatmapTooltips(container) {
    const tooltip = ppEnsureHeatTooltip();
    container.querySelectorAll(".op-heat-cell:not(.op-heat-pad)").forEach(cell => {
        cell.addEventListener("mouseenter", () => ppShowHeatTooltip(cell, tooltip));
        cell.addEventListener("mousemove", e => {
            tooltip.style.transform = "";
            tooltip.style.left = `${e.clientX + 14}px`;
            tooltip.style.top = `${e.clientY + 14}px`;
        });
        cell.addEventListener("mouseleave", () => tooltip.classList.remove("show"));
    });
}

// Unlike Officer Productivity's per-day panel (one officer, one bucket
// implicitly), a product day's disbursements can span CO/FSRO/Digital —
// the heatmap itself is combined, so the day-click panel fetches all
// three buckets in parallel and merges them, rather than adding a
// bucket-less "all" mode to the product-clients endpoint just for this.
async function ppFetchDayClients(dateKey) {
    const q = ppBuildQuery({ ...ppState.meta, fromDate: dateKey, toDate: dateKey });
    const buckets = ppFsroOnly() ? ["fsro"] : ["co", "fsro", "digital"];
    const results = await Promise.all(buckets.map(async bucket => {
        const url = `${API.BASE_URL}/api/creditreport/product-clients?product=${encodeURIComponent(ppState.product)}` +
            `&section=disburse&bucket=${bucket}${q}`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${ppToken}` } });
        if (!res.ok) throw new Error(t("creditreport.productivity.dayClientsLoadFailedRetry"));
        const data = await res.json();
        if (!data.ok) throw new Error(data.message || t("creditreport.productivity.dayClientsLoadFailed"));
        return data.items || [];
    }));
    return results.flat();
}

function ppWireDayClientPanel(container) {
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
                panel.innerHTML = `<div class="op-heat-day-panel-head">${dd}-${mm}: ${t("creditreport.productivity.noDisbursement")}</div>`;
                return;
            }

            panel.innerHTML = heading + ppSkeletonHtml();
            try {
                const rows = await ppFetchDayClients(date);
                if (activeDate !== date) return;
                panel.innerHTML = heading + `<div class="op-heat-day-panel-body"></div>`;
                ppRenderClientListInto(panel.querySelector(".op-heat-day-panel-body"), rows, {
                    showDate: false,
                    filenamePrefix: `${ppState.product || "product"}_disburse_${date}`
                });
            } catch (err) {
                if (activeDate !== date) return;
                panel.innerHTML = heading + ppErrorHtml(err);
            }
        });
    });
}

let ppDisburseChartAnchor = null;

async function ppFetchDisburseChartData(monthOverride) {
    const metaForQuery = monthOverride ? { ...ppState.meta, fromDate: monthOverride } : ppState.meta;
    const q = ppBuildQuery(metaForQuery);
    const url = `${API.BASE_URL}/api/creditreport/product-disburse-chart?product=${encodeURIComponent(ppState.product)}${q}`;

    const holidaysReady = ppEnsureKhHolidays();

    const res = await fetch(url, { headers: { Authorization: `Bearer ${ppToken}` } });
    if (!res.ok) throw new Error(t("creditreport.productivity.chartLoadFailedRetry"));
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || t("creditreport.productivity.chartLoadFailed"));
    await holidaysReady;

    const dates = data.dates || [];
    if (!dates.length) {
        ppDisburseChartData = null;
        return null;
    }
    ppDisburseChartData = { dates, values: data.values || [], counts: data.counts || [] };
    ppDisburseChartAnchor = `${dates[0].slice(0, 7)}-01`;
    return ppDisburseChartData;
}

function ppRenderDisburseHeatmapInto(container, fullscreen) {
    const { dates, values, counts } = ppDisburseChartData;
    const btnHtml = fullscreen
        ? ""
        : `<button type="button" class="op-chart-fullscreen-btn" aria-label="${t("creditreport.productivity.fullscreenChartAria")}"><span class="cr-ico cr-ico-fullscreen" aria-hidden="true"></span></button>`;
    container.innerHTML = btnHtml + ppBuildDisburseHeatmapHtml(dates, values, counts, ppState.product, ppState.meta, ppState.data?.total);

    ppWireHeatmapTooltips(container);
    ppWireDayClientPanel(container);
    if (!fullscreen) ppWireChartFullscreenTriggers(container);
    ppWireDisburseNav(container, delta => ppNavigateDisburseMonth(delta, container, fullscreen));
}

async function ppNavigateDisburseMonth(delta, container, fullscreen) {
    const newAnchor = ppShiftMonthKey(ppDisburseChartAnchor, delta);
    container.innerHTML = ppSkeletonHtml();
    try {
        const chartData = await ppFetchDisburseChartData(newAnchor);
        if (!chartData) {
            container.innerHTML = `<div class="op-state">${t("creditreport.productivity.noDisbursementDataPeriod")}</div>`;
            return;
        }
        ppRenderDisburseHeatmapInto(container, fullscreen);
    } catch (err) {
        container.innerHTML = ppErrorHtml(err);
    }
}

async function ppRenderDisburseChart(wrap) {
    const chartData = await ppFetchDisburseChartData();
    if (!chartData) {
        wrap.innerHTML = `<div class="op-state">${t("creditreport.productivity.noDisbursementDataPeriod")}</div>`;
        return;
    }
    ppRenderDisburseHeatmapInto(wrap, false);
}

function ppWireChartFullscreenTriggers(wrap) {
    wrap.addEventListener("click", ppOpenChartFullscreen);
}

async function ppOpenChartFullscreen() {
    if (!ppDisburseChartData) return;
    const overlay = document.getElementById("ppChartFsOverlay");
    const body = document.getElementById("ppChartFsBody");
    if (!overlay || !body) return;

    overlay.hidden = false;
    document.body.style.overflow = "hidden";

    ppRenderDisburseHeatmapInto(body, true);

    try {
        if (overlay.requestFullscreen) await overlay.requestFullscreen();
        else if (overlay.webkitRequestFullscreen) overlay.webkitRequestFullscreen();
    } catch (e) { /* not supported / denied — the CSS overlay alone still works */ }
}

function ppCloseChartFullscreen() {
    const overlay = document.getElementById("ppChartFsOverlay");
    if (!overlay || overlay.hidden) return;

    overlay.hidden = true;
    document.body.style.overflow = "";

    if (document.fullscreenElement === overlay) {
        try { document.exitFullscreen(); } catch (e) { /* no-op */ }
    }
}

document.getElementById("ppChartFsClose")?.addEventListener("click", ppCloseChartFullscreen);

document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) ppCloseChartFullscreen();
});

// ========================================
// INIT
// ========================================
function ppFinishLoad() {
    document.getElementById("ppPageSkel").style.display = "none";
    ppRenderHeader();
    ppRenderCards();
}

function ppShowEmpty(msg) {
    document.getElementById("ppPageSkel").style.display = "none";
    const el = document.getElementById("ppEmpty");
    el.textContent = msg;
    el.style.display = "block";
}

async function ppInit() {
    const { product, meta } = ppReadParams();
    ppState.meta = meta;

    if (!product) {
        ppShowEmpty(t("creditreport.productivity.noProductSpecified"));
        return;
    }
    ppState.product = product;

    try {
        const data = await ppFetchSummary(product, meta);
        ppState.data = data;
        ppFinishLoad();
    } catch (err) {
        console.error(err);
        ppShowEmpty(err.message || t("creditreport.productivity.networkErrorProductData"));
    }
}

ppInit();
