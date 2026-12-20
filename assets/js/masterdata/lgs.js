// ========================================
// Master Data > LGs Loans — កម្ចីក្នុងដែនកំណត់ LGs
// Loans disbursed in the period (OS!S) that sit inside the LGs limit
// (Outstanding Value, OS!N, <= 20,000) and how many of them are already
// refinanced (OS!AX = "YES"), in total and per branch — the figures the
// Daily Credit Monitoring sheet works out with COUNTIFS. Backed by
// GET /api/creditreport/lgs; tapping a total or a branch lists those
// loans (?list=lgs|refinanced).
// ========================================

const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
const lgEsc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lgNum = n => (Number(n) || 0).toLocaleString("en-US");
const lgPct = (part, whole) => whole ? `${Math.round(part / whole * 1000) / 10}%` : "0%";

// "2026-10-20" -> "20/10/2026"
function lgDate(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    return m ? `${m[3]}/${m[2]}/${m[1]}` : (key || "-");
}

// "2026-10-20" -> "20 Oct 2026" / "20 តុលា 2026" for the date pills.
const LG_MONTHS = {
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    km: ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"]
};
function lgDateLong(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    if (!m) return "-";
    const lang = (window.CMLanguage && CMLanguage.get()) === "en" ? "en" : "km";
    return `${+m[3]} ${LG_MONTHS[lang][+m[2] - 1]} ${m[1]}`;
}

// yyyy-mm-dd -> local Date, and whole days between two keys.
const lgParse = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const lgDays = (a, b) => Math.round((lgParse(b) - lgParse(a)) / 86400000) + 1;

let lgData = null;
let lgSheetCtx = null; // { branch, title }
// Latest disbursement date in the data (the server's default "to");
// the date pickers stop there.
let lgAnchor = "";
// Selected branch ("" = all branches in the user's scope); the chat's
// "Open LGs Loans" link can pass one as ?branch=.
let lgBranch = (() => {
    try { return new URLSearchParams(location.search).get("branch") || ""; } catch (e) { return ""; }
})();

// Pills, day count and the hero's period line for the current period.
function lgPaintPeriod(from, to) {
    document.getElementById("lgFrom").value = from || "";
    document.getElementById("lgTo").value = to || "";
    document.getElementById("lgFromText").textContent = lgDateLong(from);
    document.getElementById("lgToText").textContent = lgDateLong(to);
    document.getElementById("lgDays").textContent = from && to ? t("masterdata.lgs.daysN", { n: lgDays(from, to) }) : "-";
    if (lgAnchor) {
        document.getElementById("lgFrom").max = lgAnchor;
        document.getElementById("lgTo").max = lgAnchor;
    }
    document.getElementById("lgPeriodText").textContent = from && to
        ? t("masterdata.lgs.periodText", { from: lgDateLong(from), to: lgDateLong(to) })
        : "-";
}

async function lgGet(params) {
    const q = new URLSearchParams(params).toString();
    const res = await fetch(`${API.BASE_URL}/api/creditreport/lgs${q ? "?" + q : ""}`, {
        headers: { Authorization: `Bearer ${API.getToken()}` }
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || "Failed to load.");
    return data;
}

function lgPeriodParams() {
    const from = document.getElementById("lgFrom").value;
    const to = document.getElementById("lgTo").value;
    return { ...(from ? { fromDate: from } : {}), ...(to ? { toDate: to } : {}) };
}

// One row: label, LGs count, refinanced count, and a bar of refinanced / LGs.
function lgRow({ label, sub, lgs, refinanced, attrs }) {
    const pct = lgs ? Math.round(refinanced / lgs * 100) : 0;
    return `<button type="button" class="lg-row" ${attrs}>
        <div class="lg-row-main">
            <div class="lg-row-label">${lgEsc(label)}${sub ? `<small>${lgEsc(sub)}</small>` : ""}</div>
            <div class="lg-row-nums">
                <span class="lg-chip"><b>${lgNum(lgs)}</b> ${lgEsc(t("masterdata.lgs.chipLgs"))}</span>
                <span class="lg-chip lg-chip-refin"><b>${lgNum(refinanced)}</b> ${lgEsc(t("masterdata.lgs.chipRefin"))}</span>
            </div>
        </div>
        <div class="lg-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
        <span class="lg-row-arrow" aria-hidden="true">›</span>
    </button>`;
}

// Branch chips: All + each branch in scope (hidden when there's only one).
function lgPaintBranchFilter(list) {
    const wrap = document.getElementById("lgBranchFilter");
    if (lgBranch && !list.some(b => b.branch === lgBranch)) lgBranch = "";
    wrap.hidden = list.length < 2;
    const chips = [{ value: "", label: t("masterdata.lgs.allBranches") }, ...list.map(b => ({ value: b.branch, label: b.branch }))];
    wrap.innerHTML = chips.map(c => {
        const on = c.value === lgBranch;
        return `<button type="button" class="lg-preset${on ? " on" : ""}" aria-pressed="${on}" data-branch="${lgEsc(c.value)}">${lgEsc(c.label)}</button>`;
    }).join("");
}

function lgPaint(data) {
    lgData = data;
    const list = data.branches || [];
    lgPaintBranchFilter(list);
    if (list.length === 1) lgBranch = list[0].branch;
    const total = (lgBranch && list.find(b => b.branch === lgBranch)) || data.total;
    document.getElementById("lgBranchName").textContent = lgBranch || t("masterdata.lgs.allBranches");
    document.getElementById("lgTotalLgs").textContent = lgNum(total.lgs);
    document.getElementById("lgTotalRefin").textContent = lgNum(total.refinanced);
    document.getElementById("lgTotalOf").textContent = t("masterdata.lgs.ofDisbursed", { n: lgNum(total.disbursed) });
    document.getElementById("lgTotalPct").textContent = t("masterdata.lgs.pctOfLgs", { pct: lgPct(total.refinanced, total.lgs) });
    document.getElementById("lgMeter").style.width = total.lgs ? `${Math.min(100, total.refinanced / total.lgs * 100)}%` : "0";
    lgPaintPeriod(data.fromDate, data.toDate);

    const branches = document.getElementById("lgBranches");
    const shown = lgBranch ? list.filter(b => b.branch === lgBranch) : list;
    branches.innerHTML = shown.length
        ? shown.map(b => lgRow({
            label: b.branch,
            sub: t("masterdata.lgs.disbursedN", { n: lgNum(b.disbursed) }),
            lgs: b.lgs, refinanced: b.refinanced,
            attrs: `data-branch="${lgEsc(b.branch)}"`
        })).join("")
        : `<div class="lg-empty">${lgEsc(t("masterdata.lgs.empty"))}</div>`;
    if (typeof lgPcPaint === "function") lgPcPaint();
}

function lgShowError() {
    const html = `<div class="lg-empty">${lgEsc(t("masterdata.outArea.loadFailed"))}<br><button type="button" class="lg-retry">${lgEsc(t("masterdata.outArea.retry"))}</button></div>`;
    document.getElementById("lgBranches").innerHTML = html;
    document.querySelector("#lgBranches .lg-retry")?.addEventListener("click", () => lgLoad());
}

async function lgLoad(params = {}) {
    if (typeof showAppLoading === "function") {
        showAppLoading(t("masterdata.lgs.loading"), { progress: true, key: "masterdata:lgs" });
    }
    try {
        const data = await lgGet(params);
        if (!params.fromDate && !params.toDate) lgAnchor = data.toDate || lgAnchor;
        lgPaint(data);
    } catch (err) {
        console.error("[lgs] load failed:", err);
        lgShowError();
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

// ---------- loan list sheet ----------
async function lgOpenSheet(ctx, tab) {
    lgSheetCtx = ctx;
    const sheet = document.getElementById("lgSheet");
    sheet.hidden = false;
    document.body.classList.add("lg-sheet-open");
    document.getElementById("lgSheetTitle").textContent = ctx.title;
    await lgSheetTab(tab);
}

async function lgSheetTab(tab) {
    const ctx = lgSheetCtx;
    if (!ctx) return;
    document.querySelectorAll(".lg-tab").forEach(b => {
        b.classList.toggle("on", b.dataset.tab === tab);
        b.setAttribute("aria-selected", b.dataset.tab === tab ? "true" : "false");
    });
    const list = document.getElementById("lgSheetList");
    const sub = document.getElementById("lgSheetSub");
    list.innerHTML = `<div class="lg-empty">${lgEsc(t("masterdata.lgs.loading"))}</div>`;
    sub.textContent = "";
    try {
        const data = await lgGet({
            ...lgPeriodParams(), list: tab,
            ...(ctx.branch ? { branch: ctx.branch } : {})
        });
        if (lgSheetCtx !== ctx) return;
        const items = data.items || [];
        sub.textContent = t("masterdata.lgs.loansN", { n: lgNum(items.length) });
        list.innerHTML = items.length ? items.map(i => `
            <div class="lg-loan">
                <div class="lg-loan-top">
                    <b>${lgEsc(i.name || "-")}</b>
                    ${i.refinanced ? `<span class="lg-badge">${lgEsc(t("masterdata.lgs.badgeRefin"))}</span>` : ""}
                </div>
                <div class="lg-loan-meta">${lgEsc([i.cif, i.loanNumber, i.branch].filter(Boolean).join(" · "))}</div>
                <div class="lg-loan-meta">${lgEsc(lgDate(i.disburseDate))}${i.productType ? " · " + lgEsc(i.productType) : ""}</div>
                <div class="lg-loan-amt">
                    <span>${lgEsc(t("masterdata.lgs.outstanding"))} <b>${lgNum(i.outstanding)}</b></span>
                    <span>${lgEsc(t("masterdata.lgs.loanSize"))} <b>$${lgNum(i.loanSize)}</b></span>
                </div>
            </div>`).join("") : `<div class="lg-empty">${lgEsc(t("masterdata.lgs.empty"))}</div>`;
    } catch (err) {
        console.error("[lgs] list failed:", err);
        if (lgSheetCtx === ctx) list.innerHTML = `<div class="lg-empty">${lgEsc(t("masterdata.outArea.loadFailed"))}</div>`;
    }
}

function lgCloseSheet() {
    lgSheetCtx = null;
    document.getElementById("lgSheet").hidden = true;
    document.body.classList.remove("lg-sheet-open");
}

document.querySelectorAll(".lg-stat").forEach(b => {
    b.addEventListener("click", () => {
        if (typeof lgIsPc === "function" && lgIsPc()) { lgPcTab = b.dataset.list; lgPcBranches(); return lgPcLoad(); }
        lgOpenSheet({ branch: lgBranch, title: lgBranch || t("masterdata.lgs.allBranches") }, b.dataset.list);
    });
});
document.getElementById("lgBranches").addEventListener("click", e => {
    const row = e.target.closest(".lg-row[data-branch]");
    if (row) lgOpenSheet({ branch: row.dataset.branch, title: row.dataset.branch }, "lgs");
});
document.querySelectorAll(".lg-tab").forEach(b => b.addEventListener("click", () => lgSheetTab(b.dataset.tab)));
document.getElementById("btnLgSheetClose").addEventListener("click", lgCloseSheet);
document.getElementById("lgSheet").addEventListener("click", e => { if (e.target.id === "lgSheet") lgCloseSheet(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !document.getElementById("lgSheet").hidden) lgCloseSheet(); });

// A From after To (or To before From) pulls the other end along, so the
// period is never empty.
["lgFrom", "lgTo"].forEach(id => document.getElementById(id).addEventListener("change", () => {
    const fromEl = document.getElementById("lgFrom");
    const toEl = document.getElementById("lgTo");
    if (!fromEl.value || !toEl.value) return lgPaintPeriod(lgData?.fromDate, lgData?.toDate);
    if (fromEl.value > toEl.value) {
        if (id === "lgFrom") toEl.value = fromEl.value; else fromEl.value = toEl.value;
    }
    lgPaintPeriod(fromEl.value, toEl.value);
    if (typeof lgPcCache !== "undefined") lgPcCache.clear();
    lgLoad(lgPeriodParams());
}));
// Switching branch only re-reads the figures already loaded.
document.getElementById("lgBranchFilter").addEventListener("click", e => {
    const chip = e.target.closest(".lg-preset[data-branch]");
    if (!chip || !lgData) return;
    lgBranch = chip.dataset.branch;
    lgPaint(lgData);
});
document.getElementById("btnLgRefresh").addEventListener("click", () => { if (typeof lgPcCache !== "undefined") lgPcCache.clear(); lgLoad(lgPeriodParams()); });

// ========================================
// COMPUTERS (owner 18/12/2026): the ribbon on top with the period, the
// totals in one slim row, the branches on the left and the loans of the
// one picked on the right as a table like Excel (xl-grid.js), with the
// two lists as tabs; a status bar with the sums. Phones keep the cards
// and the sheet.
// ========================================
function lgIsPc() { return document.body.classList.contains("cm-rb-on"); }

let lgPcTab = "lgs";
let lgItems = [];        // the loans in the table, in its order
let lgItemsRaw = [];     // as the server sent them
let lgSort = null;       // { key, dir }
let lgGrid = null;
let lgPcSeq = 0;
const lgPcCache = new Map();

// [key, type, label key (or the label itself)]
const LG_COLS = [
    ["_no", "number", "masterdata.ab.colNo"],
    ["name", "text", "masterdata.lgs.pc.colName"],
    ["cif", "text", "CIF"],
    ["loanNumber", "text", "LD"],
    ["branch", "text", "masterdata.lgs.branch"],
    ["disburseDate", "date", "masterdata.lgs.pc.colDate"],
    ["productType", "text", "masterdata.lgs.pc.colProduct"],
    ["outstanding", "number", "masterdata.lgs.outstanding"],
    ["loanSize", "number", "masterdata.lgs.loanSize"],
    ["refinanced", "text", "masterdata.lgs.pc.colRefin"]
];
const lgColLabel = c => (LG_COLS[c][2].includes(".") ? t(LG_COLS[c][2]) : LG_COLS[c][2]);
function lgCellText(r, key) {
    if (key === "outstanding" || key === "loanSize") return Number(r[key]) || 0;
    if (key === "disburseDate") return lgDate(r.disburseDate);
    if (key === "refinanced") return r.refinanced ? t("masterdata.lgs.badgeRefin") : "";
    return String(r[key] ?? "").trim();
}
function lgSortVal(r, key) {
    if (key === "outstanding" || key === "loanSize") return Number(r[key]) || 0;
    if (key === "disburseDate") return r.disburseDate || "";
    if (key === "refinanced") return r.refinanced ? 1 : 0;
    return lgCellText(r, key).toLowerCase();
}
function lgSetSort(key, dir) {
    lgSort = key ? { key, dir: dir > 0 ? 1 : -1 } : null;
    lgPcGrid();
}

// the branches on the left: All + each branch in scope
function lgPcBranches() {
    const list = lgData?.branches || [];
    const all = lgData?.total || { disbursed: 0, lgs: 0, refinanced: 0 };
    const rows = [...(list.length > 1 ? [{ branch: "", label: t("masterdata.lgs.allBranches"), ...all }] : []),
        ...list.map(b => ({ ...b, label: b.branch }))];
    document.getElementById("lgBrBody").innerHTML = rows.map(b => `<tr data-branch="${lgEsc(b.branch)}" class="${b.branch === lgBranch ? "on" : ""}${b.branch ? "" : " lg-br-all"}">
        <td>${lgEsc(b.label)}</td>
        <td class="md-num">${lgNum(b.disbursed)}</td>
        <td class="md-num">${lgNum(b.lgs)}</td>
        <td class="md-num">${lgNum(b.refinanced)}</td>
        <td class="md-num">${lgPct(b.refinanced, b.lgs)}</td>
    </tr>`).join("") || `<tr><td colspan="5" class="lg-br-empty">${lgEsc(t("masterdata.lgs.empty"))}</td></tr>`;
    const cur = (lgBranch && list.find(b => b.branch === lgBranch)) || all;
    document.getElementById("lgPcNLgs").textContent = lgNum(cur.lgs);
    document.getElementById("lgPcNRefin").textContent = lgNum(cur.refinanced);
    document.getElementById("lgPcTitle").textContent = lgBranch || t("masterdata.lgs.allBranches");
    document.querySelectorAll(".lg-pc-tab").forEach(b => {
        b.classList.toggle("on", b.dataset.tab === lgPcTab);
        b.setAttribute("aria-selected", String(b.dataset.tab === lgPcTab));
    });
}

// the loans of the branch picked (cached per period / branch / list)
async function lgPcLoad() {
    if (!lgIsPc() || !lgData) return;
    const params = { ...lgPeriodParams(), list: lgPcTab, ...(lgBranch ? { branch: lgBranch } : {}) };
    const key = JSON.stringify(params);
    const seq = ++lgPcSeq;
    const hit = lgPcCache.get(key);
    if (Array.isArray(hit)) { lgItemsRaw = hit; return lgPcGrid(); }
    document.getElementById("crTbody").innerHTML = `<tr class="lg-grid-empty"><td colspan="${LG_COLS.length}">${lgEsc(t("masterdata.lgs.loading"))}</td></tr>`;
    try {
        // one request per list, even when asked twice while it runs
        const req = hit || lgGet(params).then(d => d.items || []);
        lgPcCache.set(key, req);
        const items = await req;
        lgPcCache.set(key, items);
        if (seq !== lgPcSeq) return;
        lgItemsRaw = items;
    } catch (err) {
        console.error("[lgs] list failed:", err);
        lgPcCache.delete(key);
        if (seq !== lgPcSeq) return;
        lgItemsRaw = [];
        document.getElementById("crTbody").innerHTML = `<tr class="lg-grid-empty"><td colspan="${LG_COLS.length}">${lgEsc(t("masterdata.outArea.loadFailed"))}</td></tr>`;
        return;
    }
    lgPcGrid();
}

function lgPcGrid() {
    lgItems = lgItemsRaw.map((r, i) => ({ r, i }));
    if (lgSort) {
        const { key, dir } = lgSort;
        lgItems.sort((a, b) => {
            const x = lgSortVal(a.r, key), y = lgSortVal(b.r, key);
            const d = typeof x === "number" ? x - y : String(x).localeCompare(String(y));
            return d * dir || a.i - b.i;
        });
    }
    document.getElementById("crThead").innerHTML = `<tr>${LG_COLS.map(([key, type], c) => {
        if (key === "_no") return `<th class="cp-no">${lgEsc(lgColLabel(c))}</th>`;
        const on = lgSort && lgSort.key === key ? (lgSort.dir > 0 ? " cp-sort-asc" : " cp-sort-desc") : "";
        // the customer = the "name" column for cr-colfilter.js
        return `<th data-sort-key="${key}" data-sort-type="${type === "date" ? "text" : type}" class="${(type === "number" ? "md-num" : "") + (key === "name" ? " md-name-col cr-branch-col" : "") + on}">${lgEsc(lgColLabel(c))}</th>`;
    }).join("")}</tr>`;
    document.getElementById("crTbody").innerHTML = lgItems.map(({ r }, k) => `<tr data-i="${k}">${LG_COLS.map(([key, type]) => {
        if (key === "_no") return `<td class="cp-no lg-rh">${k + 1}</td>`;
        const v = lgCellText(r, key);
        if (key === "refinanced") return `<td>${v ? `<span class="lg-badge">${lgEsc(v)}</span>` : ""}</td>`;
        if (type === "number") return `<td class="md-num">${lgEsc(key === "loanSize" ? "$" + lgNum(v) : lgNum(v))}</td>`;
        return `<td${key === "name" ? ' class="md-name-col"' : ""}>${lgEsc(v)}</td>`;
    }).join("")}</tr>`).join("")
        || `<tr class="lg-grid-empty"><td colspan="${LG_COLS.length}">${lgEsc(t("masterdata.lgs.empty"))}</td></tr>`;
    if (lgGrid) lgGrid.reset();
    lgPaintStatus();
    requestAnimationFrame(lgFitGrid);
}

// the rows on screen (after the ▾ column filters)
function lgVisible() {
    return [...document.getElementById("crTbody").rows]
        .filter(tr => tr.dataset.i != null && !tr.classList.contains("cr-colf-hide") && !tr.classList.contains("lg-rowhide"))
        .map(tr => lgItems[Number(tr.dataset.i)]?.r).filter(Boolean);
}
function lgPaintStatus() {
    const rows = lgVisible();
    document.getElementById("lgStLoans").textContent = lgNum(rows.length);
    document.getElementById("lgStOs").textContent = lgNum(rows.reduce((s, r) => s + (Number(r.outstanding) || 0), 0));
    document.getElementById("lgStSize").textContent = "$" + lgNum(rows.reduce((s, r) => s + (Number(r.loanSize) || 0), 0));
}

function lgPcPaint() {
    if (!lgIsPc()) return;
    lgPcBranches();
    lgPcLoad();
}

document.getElementById("lgBrBody").addEventListener("click", e => {
    const tr = e.target.closest("tr[data-branch]");
    if (!tr || !lgData || tr.dataset.branch === lgBranch) return;
    lgBranch = tr.dataset.branch;
    lgPaint(lgData);
});
document.querySelectorAll(".lg-pc-tab").forEach(b => b.addEventListener("click", () => {
    if (lgPcTab === b.dataset.tab) return;
    lgPcTab = b.dataset.tab;
    lgPcBranches();
    lgPcLoad();
}));
document.getElementById("crThead").addEventListener("click", e => {
    const th = e.target.closest("th[data-sort-key]");
    if (!th || e.target.closest(".cr-colf-btn") || e.offsetX > th.clientWidth - 8) return;   // the right edge = resize
    const key = th.dataset.sortKey;
    lgSetSort(key, lgSort && lgSort.key === key ? -lgSort.dir : (th.dataset.sortType === "number" ? -1 : 1));
});

async function lgExportExcel(list) {
    const rows = (list || lgVisible()).map(r => LG_COLS.slice(1).map(([key]) => lgCellText(r, key)));
    if (!rows.length) return lgNotify(t("masterdata.lgs.pc.nothingToExport"), "warning");
    try {
        if (typeof showAppLoading === "function") showAppLoading(t("common.loading"));
        if (!window.XLSX) {
            await new Promise((resolve, reject) => {
                const sc = document.createElement("script");
                sc.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
                if (window.cmSri) cmSri(sc, sc.src);
                sc.onload = resolve; sc.onerror = reject;
                document.head.appendChild(sc);
            });
        }
        const head = LG_COLS.slice(1).map((c, k) => lgColLabel(k + 1));
        const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
        ws["!cols"] = LG_COLS.slice(1).map(([key]) => ({ wch: key === "name" ? 26 : key === "productType" ? 20 : 13 }));
        ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: head.length - 1 } }) };
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, lgPcTab === "refinanced" ? "Refinanced" : "LGs");
        const p = lgPeriodParams();
        const stamp = [p.fromDate, p.toDate].filter(Boolean).map(d => d.replace(/-/g, "")).join("-");
        XLSX.writeFile(wb, `LGs_${lgPcTab === "refinanced" ? "Refinanced_" : ""}${lgBranch ? lgBranch.replace(/\W+/g, "") + "_" : ""}${stamp}.xlsx`);
    } catch (err) {
        console.error("[lgs export]", err);
        lgNotify(t("masterdata.lgs.pc.exportFailed"), "error");
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}
function lgNotify(message, type = "info") {
    if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type, title: message, message: "", duration: 3000 });
    else alert(message);
}

if (window.XLGrid) {
    lgGrid = XLGrid.create({
        statusEl: document.getElementById("lgStatus"),
        table: document.getElementById("lgGrid"),
        body: document.getElementById("crTbody"),
        head: document.getElementById("crThead"),
        colCount: LG_COLS.length,
        colLabel: lgColLabel,
        colKey: c => (LG_COLS[c][0] === "_no" ? "" : LG_COLS[c][0]),
        colHidden: () => false,
        canHide: () => false,
        text: (i, c) => { const it = lgItems[i]; const key = LG_COLS[c][0]; return !it ? "" : key === "_no" ? i + 1 : lgCellText(it.r, key); },
        rowKey: i => (lgItems[i] ? lgItems[i].r.loanNumber || i : i),
        sort: (key, dir) => lgSetSort(key, dir),
        hide: () => {},
        hiddenCount: () => 0,
        showAll: () => {},
        wrap: document.getElementById("lgGridWrap"),
        onLayout: lgPaintViewBtns,
        exportRows: idx => lgExportExcel(idx.map(i => lgItems[i]?.r).filter(Boolean)),
        canDelete: false,
        onChange: () => {},
        store: { headings: "lg_grid_headings", widths: "lg_grid_widths", freeze: "lg_grid_freeze" },
        freeze0: { cols: 2, rows: 0 },
        bg: "var(--md-card-bg, #fff)", line: "var(--md-border, #e5e7eb)",
        t, toast: lgNotify
    });
}
if (window.CRColFilter) {
    CRColFilter.init({ sort: (key, type, dir) => lgSetSort(key, dir), items: () => null });
    let colfTimer = null;
    new MutationObserver(() => {
        clearTimeout(colfTimer);
        colfTimer = setTimeout(() => { if (lgIsPc()) lgPaintStatus(); }, 30);
    }).observe(document.getElementById("crTbody"), { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
}
function lgPaintViewBtns(st) {
    document.getElementById("lgRbHeadings").setAttribute("aria-pressed", String(!!(st ? st.headings : lgGrid && lgGrid.headings)));
    document.getElementById("lgRbUnfreeze").hidden = !(st ? st.frozen : lgGrid && lgGrid.frozen);
}
if (lgGrid) {
    lgPaintViewBtns();
    document.getElementById("lgRbHeadings").addEventListener("click", () => lgGrid.setHeadings(!lgGrid.headings));
    document.getElementById("lgRbResetWidths").addEventListener("click", () => lgGrid.resetWidths());
    document.getElementById("lgRbFreeze").addEventListener("click", () => lgGrid.freezeHere());
    document.getElementById("lgRbUnfreeze").addEventListener("click", () => lgGrid.unfreeze());
}
document.getElementById("lgRbExcel").addEventListener("click", () => lgExportExcel());
document.getElementById("lgRbRefresh").addEventListener("click", () => { lgPcCache.clear(); lgLoad(lgPeriodParams()); });
document.getElementById("lgRbClearFilters").addEventListener("click", () => { if (window.CRColFilter) CRColFilter.clear(); });
document.getElementById("lgRbClearSort").addEventListener("click", () => lgSetSort(null));

// the two sides fill the screen down to the status bar
function lgFitGrid() {
    const pc = lgIsPc();
    const w = document.getElementById("lgGridWrap"), side = document.querySelector(".lg-pc-side");
    if (!pc) { w.style.height = ""; side.style.maxHeight = ""; return; }
    const st = document.getElementById("lgStatus");
    const stH = st ? Math.round(st.getBoundingClientRect().height) : 0;
    const fit = el => Math.max(200, window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - stH - 8);
    w.style.height = `${fit(w)}px`;
    side.style.maxHeight = `${fit(side)}px`;
}
window.addEventListener("resize", lgFitGrid);
if (window.ResizeObserver) new ResizeObserver(lgFitGrid).observe(document.querySelector(".lg-hero"));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(lgFitGrid);

const LG_XL = {
    lgRbExcel: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    lgRbRefresh: '<path d="M16.5 10a6.5 6.5 0 1 1-2-4.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round"/><path d="M15 2.5v3.6h-3.6" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    lgRbClearFilters: '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    lgRbClearSort: '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    lgRbResetWidths: '<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
    lgRbFreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
    lgRbUnfreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
};
if (window.CMRibbon) {
    Object.entries(LG_XL).forEach(([id, svg]) => {
        const b = document.getElementById(id);
        if (b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
    });
    const $lg = id => document.getElementById(id);
    CMRibbon.create({
        id: "lgRibbon",
        host: document.querySelector(".page-container"),
        storageKey: "lg_ribbon",
        qatKey: "lg_ribbon_qat",
        qatDefaults: ["lgRbRefresh", "lgRbExcel"],
        qatVersion: "1",
        tabs: [
            { id: "file", key: "ribbon.file", groups: [
                { key: "ribbon.gExport", els: () => [$lg("lgRbExcel")] },
                { key: "ribbon.gUpdate", els: () => [$lg("lgRbRefresh")] }
            ] },
            { id: "data", key: "ribbon.data", groups: [
                { key: "ribbon.gSortFilter", els: () => [$lg("lgRbClearFilters"), $lg("lgRbClearSort")] }
            ] },
            { id: "view", key: "ribbon.view", groups: [
                { key: "ribbon.gShow", els: () => (lgGrid ? [$lg("lgRbHeadings")] : []) },
                { key: "grid.gGrid", els: () => (lgGrid ? [$lg("lgRbResetWidths"), $lg("lgRbFreeze"), $lg("lgRbUnfreeze")] : []) }
            ] }
        ],
        tools: () => document.querySelector(".lg-range"),
        tips: {
            lgRbExcel: "masterdata.lgs.pc.exportExcel", lgRbRefresh: "common.refresh",
            lgRbClearFilters: "ribbon.clearFilters", lgRbClearSort: "ribbon.clearSort",
            lgRbHeadings: "grid.headings", lgRbResetWidths: "grid.resetWidths", lgRbFreeze: "grid.freezeShort", lgRbUnfreeze: "grid.unfreezeShort"
        },
        onPlace: pc => {
            document.getElementById("lgPc").hidden = !pc;
            if (pc && lgSheetCtx) lgCloseSheet();
            if (lgData) lgPaint(lgData);
            requestAnimationFrame(lgFitGrid);
        }
    });
}

lgLoad();

// ========================================
// COMPONENT LOADER (topbar + bottomnav)
// ========================================
let lgLoaded = 0;
async function loadComponent(id, file) {
    try {
        const useCache = id !== "topbar-container";
        const cached = useCache ? sessionStorage.getItem("comp_" + id) : null;
        if (cached) {
            document.getElementById(id).innerHTML = cached;
        } else {
            const response = await fetch(file);
            const html = await response.text();
            document.getElementById(id).innerHTML = html;
            if (useCache) {
                sessionStorage.setItem("comp_" + id, html);
            }
        }
        if (id === "topbar-container") {
            initTopbar({
                titleKey: "masterdata.hub.lgs",
                showBack: true,
                showLogo: false,
                showProfile: false
            });
            // Belongs under Master Data — Back goes there, not history.back().
            const backBtn = document.getElementById("topbarBackBtn");
            if (backBtn) {
                backBtn.onclick = () => cmNav.back("/CM_Pro/pages/masterdata/index.html");
            }
        }
    } catch (error) {
        console.error(error);
    } finally {
        lgLoaded++;
        if (lgLoaded >= 2) {
            setTimeout(() => {
                if (typeof hideGlobalSplash === "function") {
                    hideGlobalSplash();
                }
            }, 300);
        }
    }
}
loadComponent("topbar-container", "/CM_Pro/components/topbar.html");
loadComponent("bottomnav-container", "/CM_Pro/components/bottomnav.html");

// ========================================
// OFFLINE DETECT
// ========================================
function updateOnlineStatus() {
    const banner = document.getElementById("offlineBanner");
    if (banner) {
        banner.style.display = navigator.onLine ? "none" : "block";
    }
}
window.addEventListener("online", updateOnlineStatus);
window.addEventListener("offline", updateOnlineStatus);
updateOnlineStatus();

setTimeout(() => {
    if (typeof loadNotificationBadge === "function") {
        loadNotificationBadge();
    }
}, 500);
