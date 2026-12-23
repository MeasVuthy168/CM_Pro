// ========================================
// Master Data > Work to complete > Reason Arrear records
// (pages/masterdata/reasons.html) — every saved Reason Arrear, not only
// today's arrears, with where its loan stands:
//   in arrears / stopped being late (still in OS) / loan closed (not in OS),
// plus stale (in arrears, not updated for 30 days), poor quality and
// unclear format.
//
// Owner, 12/2026: laid out like Edit Out-of-Area Arrears. Every record
// is read once (GET /api/reasonarrear/records?export=1, Admin's whole
// scope); the cards, filters, search, counts and pickers then work here,
// on the device, without asking the server again. The records are a
// table (shared/xl-grid.js: select / copy / right-click / Freeze Panes /
// widths; ▾ column filters on the data; sort on a header tap; show /
// hide columns; saved views), drawn 300 rows at a time as it scrolls. Computers get the ribbon (shared/ribbon.js)
// and the summary as one slim line; phones get search · Filters on one
// row, the counts in a status bar on the bottom nav, ⋮ in the top bar
// (Columns, Clear sort, Full screen, Excel, Copy, Saved views, Refresh).
//
// A tap on a row (phones) / double-click or Enter (computers) opens that
// record in Work to complete's editor (‹ › walks the rows on screen);
// ☐ on the row number (or hold a row) picks several to open together.
// Copy for Telegram, Excel, delete closed-loan records (Excel backup
// first) and the officers' changes waiting for approval stay as before.
// ========================================

const t = (key) => (window.CMI18n ? CMI18n.t(key) : key);
const tf = (key, vars) => Object.entries(vars || {}).reduce((s, [k, v]) => s.split(`{${k}}`).join(v), t(key));
const $ = id => document.getElementById(id);

const rrUser = (() => {
    try { return JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}"); }
    catch (e) { return {}; }
})();
const rrRole = String(rrUser.role || "").toLowerCase();
const rrIsAdmin = rrRole === "admin";
// Admin only (the API refuses everyone else too): anyone else goes back
// to Work to complete.
if (!rrIsAdmin) location.replace("/CM_Pro/pages/masterdata/work.html");
const rrIsStaff = rrRole === "viewer_staff";

const PARTS = [
    ["occupationLoan", "arrears.reasonOccLoanLabel"],
    ["occupationNow", "arrears.reasonOccNowLabel"],
    ["purpose", "arrears.reasonPurposeLabel"],
    ["reason", "arrears.reasonReasonLabel"],
    ["solution", "arrears.reasonSolutionOnlyLabel"]
];

const CARDS = ["all", "arrears", "current", "closed", "stale", "poor", "messy"];
const CARD_LABEL = {
    all: "rr.cardAll", arrears: "rr.cardArrears", current: "rr.cardCurrent", closed: "rr.cardClosed",
    stale: "rr.cardStale", poor: "rr.cardPoor", messy: "rr.cardMessy"
};

let rrAll = [];          // every record in scope (newest first)
let rrMeta = { osLoaded: true, staleDays: 30, total: 0 };
let rrCard = "all";
let rrFiltered = [];     // after the filters / search (the cards count these)
let rrList = [];         // ... and the card
let rrShown = [];        // the table, in its order
let rrSort = null;       // { key, type, dir } — none: newest first
let rrBusy = false;
let rrLoadedOnce = false;

function rrToken() { return API.getToken ? API.getToken() : (localStorage.getItem("token") || sessionStorage.getItem("token")); }

function escapeHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function notify(message, type = "info") {
    if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type, title: message, message: "", duration: 3000 });
    else alert(message);
}

// Cambodia time (UTC+7), "yyyy-mm-dd hh:mm AM".
function fmtDateTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const k = new Date(d.getTime() + 7 * 3600 * 1000);
    const pad = n => String(n).padStart(2, "0");
    let h = k.getUTCHours();
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ${pad(h)}:${pad(k.getUTCMinutes())} ${ampm}`;
}
const isoToDMY = v => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };

// ---------- the filters (the server's own rules, lib/reason-records.js) ----------
// Branch / officer / user / status pick several (multi-select.js, like
// Daily Arrear); none = all. The entry date is a quick range (Cambodia
// time) or Custom (two dates).
const ms = id => (window.MultiSelect ? MultiSelect.values($(id)) : ($(id).value ? [$(id).value] : []));
// the date pick: "" | today | 7 | 30 | month | lastMonth | custom
const rrDateOf = () => ms("rrDateSel")[0] || "";
const ppDay = iso => { const d = Date.parse(iso || ""); return isNaN(d) ? "" : new Date(d + 7 * 3600e3).toISOString().slice(0, 10); };
function dateRange() {
    const today = ppDay(new Date().toISOString());
    const shift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
    switch (rrDateOf()) {
        case "today": return { from: today, to: today };
        case "7": return { from: shift(today, -6), to: today };
        case "30": return { from: shift(today, -29), to: today };
        case "month": return { from: `${today.slice(0, 8)}01`, to: today };
        case "lastMonth": { const end = shift(`${today.slice(0, 8)}01`, -1); return { from: `${end.slice(0, 8)}01`, to: end }; }
        case "custom": return { from: $("rrFrom").value, to: $("rrTo").value };
        default: return { from: "", to: "" };
    }
}
function filters() {
    const d = dateRange();
    return {
        q: $("rrSearch").value.trim().slice(0, 100),
        branch: ms("rrBranch"),
        officer: ms("rrOfficer"),
        uploadedBy: ms("rrUploader"),
        status: ms("rrStatusSel"),
        from: d.from,
        to: d.to
    };
}
const PICK_KEYS = ["branch", "officer", "uploadedBy", "status"];
function matchesFilters(r, f) {
    if (f.branch.length && !f.branch.includes(r.branch)) return false;
    if (f.officer.length && !f.officer.includes(r.coResponse)) return false;
    if (f.uploadedBy.length && !f.uploadedBy.includes(r.uploadedBy)) return false;
    if (f.status.length && !f.status.includes(r.status || "unknown")) return false;
    if (f.from || f.to) {
        const day = ppDay(r.uploadedAt);
        if (f.from && (!day || day < f.from)) return false;
        if (f.to && (!day || day > f.to)) return false;
    }
    if (f.q) {
        const hay = [r.cif, r.loanNumber, r.customerCif, r.customer, r.coResponse, r.uploadedBy].join(" ").toLowerCase();
        if (!hay.includes(f.q.toLowerCase())) return false;
    }
    return true;
}
// The filters in words (Excel's info line, the Telegram copy).
function filterWords(f) {
    const list = (vals, fmt = v => v) => vals.slice(0, 3).map(fmt).join(", ") + (vals.length > 3 ? ` +${vals.length - 3}` : "");
    return [
        f.branch.length && list(f.branch),
        f.officer.length && list(f.officer),
        f.uploadedBy.length && `${t("rr.colUser")}: ${list(f.uploadedBy, userLabel)}`,
        f.status.length && list(f.status, v => t(`rr.st.${v}`)),
        (f.from || f.to) && `${f.from || "…"} → ${f.to || "…"}`,
        f.q && `"${f.q}"`
    ].filter(Boolean);
}
function matchesCard(r, card) {
    switch (card) {
        case "arrears": case "current": case "closed": return r.status === card;
        case "stale": return !!r.stale;
        case "poor": return !!r.poor;
        case "messy": return !!r.messy;
        default: return true;
    }
}
function countCards(rows) {
    const c = { all: rows.length, arrears: 0, current: 0, closed: 0, unknown: 0, stale: 0, poor: 0, messy: 0 };
    for (const r of rows) {
        c[r.status] = (c[r.status] || 0) + 1;
        if (r.stale) c.stale++;
        if (r.poor) c.poor++;
        if (r.messy) c.messy++;
    }
    return c;
}
// Per officer, most problems (stale + poor) first (Copy for Telegram).
function summarizeByOfficer(rows) {
    const map = new Map();
    for (const r of rows) {
        const k = r.coResponse || "-";
        const o = map.get(k) || { officer: k, total: 0, arrears: 0, current: 0, closed: 0, stale: 0, poor: 0, messy: 0 };
        o.total++;
        if (o[r.status] !== undefined) o[r.status]++;
        if (r.stale) o.stale++;
        if (r.poor) o.poor++;
        if (r.messy) o.messy++;
        map.set(k, o);
    }
    return [...map.values()].sort((a, b) =>
        (b.stale + b.poor) - (a.stale + a.poor) || b.arrears - a.arrears || a.officer.localeCompare(b.officer));
}

// ---------- load: every record once ----------
// Opening the page paints the copy kept this app session at once and
// refreshes it quietly; only a first open waits behind the loading box.
// The copy is too big for sessionStorage (thousands of records), so it
// goes in IndexedDB, tied to this app session (a new session / another
// user never sees it; it is replaced on the next load).
try { sessionStorage.removeItem("cm_rr_first_view"); } catch (e) {}   // the old 50-row copy
const rrCache = (() => {
    const SID_KEY = "cm_rr_sid";
    let sid = "";
    try {
        sid = sessionStorage.getItem(SID_KEY) || "";
        if (!sid) { sid = `${Date.now()}-${Math.random().toString(36).slice(2)}`; sessionStorage.setItem(SID_KEY, sid); }
    } catch (e) { sid = ""; }
    const who = String(rrUser.username || "");
    const db = () => new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error("no IndexedDB"));
        const q = indexedDB.open("cm_reason_records", 1);
        q.onupgradeneeded = () => q.result.createObjectStore("kv");
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
    });
    const run = (mode, fn) => db().then(d => new Promise((res, rej) => {
        const tx = d.transaction("kv", mode);
        const req = fn(tx.objectStore("kv"));
        tx.oncomplete = () => { d.close(); res(req && req.result); };
        tx.onerror = tx.onabort = () => { d.close(); rej(tx.error); };
    }));
    return {
        async read() {
            if (!sid) return null;
            try {
                const v = await run("readonly", st => st.get("all"));
                if (v && v.sid === sid && v.who === who && v.data && Array.isArray(v.data.rows)) return v.data;
                if (v) run("readwrite", st => st.delete("all")).catch(() => {});
            } catch (e) { /* none */ }
            return null;
        },
        save(data) {
            if (!sid) return;
            run("readwrite", st => st.put({ sid, who, at: Date.now(), data }, "all")).catch(() => {});
        }
    };
})();

function applyData(data) {
    rrAll = Array.isArray(data.rows) ? data.rows : [];
    rrMeta = {
        osLoaded: data.osLoaded !== false,
        staleDays: data.staleDays || 30,
        total: (data.counts && data.counts.all) || rrAll.length
    };
    rrPendingCount = data.pendingCount || 0;
    // picks that are still there stay picked
    const have = new Set(rrAll.map(r => r.cif));
    [...rrSel.keys()].forEach(k => { if (!have.has(k)) rrSel.delete(k); });
    rrSel.forEach((v, k) => rrSel.set(k, rrAll.find(r => r.cif === k) || v));
    renderFacets();
    refresh(false);
    paintPendingBanner();
    loadStaffNames();
}

async function load({ opening = false } = {}) {
    if (rrBusy) return;
    rrBusy = true;
    const cached = opening ? await rrCache.read() : null;
    if (cached) applyData(cached);
    const blocking = !cached;
    if (blocking && typeof showAppLoading === "function") showAppLoading(t("common.loading"));
    try {
        const res = await fetch(`${API.BASE_URL}/api/reasonarrear/records?card=all&export=1`, {
            headers: { Authorization: `Bearer ${rrToken()}` }
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.message || `HTTP ${res.status}`);
        applyData(data);
        rrLoadedOnce = true;
        rrCache.save(data);
        // The server sends up to 20,000: say so if there are more.
        if (rrMeta.total > rrAll.length) notify(tf("rr.cutoff", { n: rrAll.length.toLocaleString(), total: rrMeta.total.toLocaleString() }), "warning");
    } catch (err) {
        console.error("[reasons] load failed:", err);
        // "Database busy, try again at HH:MM" while the server pauses the
        // read (shared/i18n.js), else the usual message.
        const failMsg = (window.CMI18n && CMI18n.dbBusyMessage(err)) || t("rr.loadFailed");
        notify(failMsg, "error");
        if (!cached && !rrAll.length) {
            $("rrTableWrap").hidden = true;
            $("rrList").innerHTML = `<div class="oa-empty">${escapeHtml(failMsg)}</div>`;
        }
    } finally {
        rrBusy = false;
        if (blocking && typeof hideAppLoading === "function") hideAppLoading();
    }
}

// The filters / card changed (fresh: the person changed them — picks start over).
function refresh(fresh = true) {
    if (fresh && rrSel.size) rrSel.clear();
    const f = filters();
    rrFiltered = rrAll.filter(r => matchesFilters(r, f));
    rrList = rrCard === "all" ? rrFiltered : rrFiltered.filter(r => matchesCard(r, rrCard));
    renderCounts(countCards(rrFiltered));
    renderTable();
}

// ---------- the filter sheet + chips (like Daily Arrear, arrears.js) ----------
const fSheet = $("rrFilterSheet"), fDim = $("rrFilterDim");
document.body.append(fDim, fSheet);   // never clipped by the page
const PICK_EL = { branch: "rrBranch", officer: "rrOfficer", uploadedBy: "rrUploader", status: "rrStatusSel" };
const PICK_LABEL = { branch: "rr.colBranch", officer: "rr.colOfficer", uploadedBy: "rr.colUser", status: "rr.colStatus" };
const DATE_LABEL = { today: "rr.dToday", 7: "rr.d7", 30: "rr.d30", month: "rr.dMonth", lastMonth: "rr.dLastMonth", custom: "rr.dCustom" };
const optText = (id, v) => { const o = [...$(id).options].find(x => x.value === v); return o ? o.textContent.trim() : v; };
function setPick(key, vals) {
    if (window.MultiSelect) MultiSelect.setValues($(PICK_EL[key]), vals);
    if (key === "branch") renderOfficers();
    refresh();
}
function chipHtml(attr, label, value) {
    const aria = tf("arrears.removeFilterAria", { f: label });
    return `<button type="button" class="arr-chip" ${attr} aria-label="${escapeHtml(aria)}">
        <span class="arr-chip-k">${escapeHtml(label)}:</span> <span class="arr-chip-v">${escapeHtml(value)}</span>
        <span class="arr-chip-x" aria-hidden="true">✕</span></button>`;
}
function paintFilterUi() {
    const f = filters();
    const more = vals => (vals.length > 1 ? ` +${vals.length - 1}` : "");
    const chips = [];
    [...rrColf].forEach(([key, set]) => {
        const vals = [...set];
        chips.push(chipHtml(`data-colf-chip="${escapeHtml(key)}"`, colLabelOf(key), (vals[0] || colfT("creditreport.colf.blank")) + more(vals)));
    });
    PICK_KEYS.forEach(k => {
        if (!f[k].length) return;
        chips.push(chipHtml(`data-chip-key="${k}"`, t(PICK_LABEL[k]), optText(PICK_EL[k], f[k][0]) + more(f[k])));
    });
    const rrDate = rrDateOf();
    if (rrDate) {
        const v = rrDate === "custom" ? `${isoToDMY(f.from) || "…"} → ${isoToDMY(f.to) || "…"}` : t(DATE_LABEL[rrDate]);
        chips.push(chipHtml('data-chip-key="date"', t("rr.colAt"), v));
    }
    const n = chips.length;
    const badge = $("rrFilterBadge");
    badge.hidden = !n;
    badge.textContent = String(n);
    $("rrActiveChips").hidden = !n;
    $("rrChipList").innerHTML = chips.join("");
    // the sheet: custom dates, the result count
    $("rrDateCustom").hidden = rrDate !== "custom";
    $("rrFilterResult").textContent = tf("rr.showN", { n: rrShown.length.toLocaleString() });
}
function setSheetOpen(open) {
    fSheet.hidden = !open;
    fDim.hidden = !open;
    document.body.classList.toggle("arr-fsheet-open", open);
    $("btnRrFilter").setAttribute("aria-expanded", String(open));
    if (open) { paintFilterUi(); fSheet.querySelector(".arr-fsheet-body").scrollTop = 0; }
}
$("btnRrFilter").addEventListener("click", () => setSheetOpen(true));
fDim.addEventListener("click", () => setSheetOpen(false));
$("btnRrFilterDone").addEventListener("click", () => setSheetOpen(false));
$("btnRrClearSheet").addEventListener("click", () => clearFilters());
document.addEventListener("keydown", e => {
    // a picker open over the sheet closes first
    if (e.key === "Escape" && !fSheet.hidden && !document.querySelector(".ms-dim:not([hidden])")) setSheetOpen(false);
});
$("rrDateSel").addEventListener("change", () => {
    refresh();
    if (rrDateOf() === "custom" && !$("rrFrom").value) setTimeout(() => $("rrFrom").focus(), 50);
});
$("rrChipList").addEventListener("click", e => {
    const col = e.target.closest("[data-colf-chip]");
    if (col) { rrColf.delete(col.dataset.colfChip); saveColf(); return renderTable(); }
    const chip = e.target.closest("[data-chip-key]");
    if (!chip) return;
    if (chip.dataset.chipKey === "date") { MultiSelect.setValues($("rrDateSel"), []); return refresh(); }
    setPick(chip.dataset.chipKey, []);
});

function renderCounts(c) {
    const fmt = n => (n || 0).toLocaleString();
    CARDS.forEach(k => { $(`rrCount-${k}`).textContent = fmt(c[k]); });
    const staleN = tf("rr.cardStaleN", { n: rrMeta.staleDays });
    $("rrStaleLabel").textContent = staleN;
    document.querySelectorAll(".rr-st-stale-lbl").forEach(x => { x.textContent = staleN; });
    rrCounts = c;
    paintStatus();
    paintQuick();
    document.querySelectorAll("[data-rr-card]").forEach(b => {
        const on = b.dataset.rrCard === rrCard;
        b.classList.toggle("active", on);
        if (b.getAttribute("role") === "tab") b.setAttribute("aria-selected", String(on));
    });
    $("rrSub").textContent = rrMeta.osLoaded ? tf("rr.subTotal", { n: fmt(rrAll.length) }) : t("rr.noOs");
    $("rrNoOs").hidden = rrMeta.osLoaded;
    $("btnRrDelete").hidden = !(rrIsAdmin && rrCard === "closed" && (c.closed || 0) > 0);
    $("rrDeleteText").textContent = tf("rr.delBtn", { n: fmt(c.closed) });
}

// Status bar (phones): every card's count; the open card's is
// "shown / all" while a ▾ column filter hides some.
let rrCounts = {};
function paintStatus() {
    const shown = shownRows().length;
    CARDS.forEach(k => {
        const b = $(`rrSt-${k}`);
        if (!b) return;
        const all = rrCounts[k] || 0;
        b.textContent = k === rrCard && shown < all && !$("rrTableWrap").hidden
            ? `${shown.toLocaleString()} / ${all.toLocaleString()}` : all.toLocaleString();
    });
}

function paintPendingBanner() {
    $("btnRrPending").hidden = !rrIsAdmin || !rrPendingCount;
    $("rrPendingText").textContent = tf("rr.pendingBtn", { n: rrPendingCount.toLocaleString() });
}

// ---------- waiting for approval (Admin) ----------
// An officer's change to a reason Admin corrected is held on the server
// (lib/reason-review.js) until Admin approves or rejects it here.
let rrPendingCount = 0;
let rrPendingItems = [];

function showPendingView(on) {
    $("rrPendingView").hidden = !on;
    $("rrMainCard").hidden = on;
    if (on) requestAnimationFrame(() => {
        const y = $("rrPendingView").getBoundingClientRect().top + window.scrollY - 70;
        window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    });
}

async function loadPending() {
    if (typeof showAppLoading === "function") showAppLoading(t("common.loading"));
    try {
        const res = await fetch(`${API.BASE_URL}/api/reasonarrear/pending`, { headers: { Authorization: `Bearer ${rrToken()}` } });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.message || `HTTP ${res.status}`);
        rrPendingItems = data.items || [];
        rrPendingCount = rrPendingItems.length;
        renderPending();
        paintPendingBanner();
        showPendingView(true);
    } catch (err) {
        console.error("[reasons] pending failed:", err);
        notify(t("rr.loadFailed"), "error");
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

function renderPending() {
    const n = rrPendingItems.length;
    $("rrPendingTitle").textContent = tf("rr.pendingTitle", { n: n.toLocaleString() });
    $("btnRrApproveAll").disabled = $("btnRrRejectAll").disabled = !n;
    const list = $("rrPendingList");
    if (!n) {
        list.innerHTML = `<div class="oa-empty">${escapeHtml(t("rr.pendingEmpty"))}</div>`;
        return;
    }
    const fields = PARTS.concat([["al", "rr.promise"]]);
    list.innerHTML = rrPendingItems.map(it => {
        const rows = fields.map(([k, key]) => {
            const a = (it.current && it.current[k]) || "";
            const b = (it.proposed && it.proposed[k]) || "";
            const show = v => (k === "al" ? isoToDMY(v) : v) || "—";
            const diff = a !== b;
            return `<div class="rr-cmp-row${diff ? " diff" : ""}">
                <span class="rr-cmp-label">${escapeHtml(t(key))}</span>
                <span class="rr-cmp-a">${escapeHtml(show(a))}</span>
                <span class="rr-cmp-b">${escapeHtml(show(b))}</span>
            </div>`;
        }).join("");
        const ld = String(it.cif).split("-");
        return `<div class="oa-item rr-pending-item" data-rr-pending="${escapeHtml(it.cif)}">
            <div class="oa-item-main">
                <div class="oa-item-name">${escapeHtml(it.customer || it.cif)}</div>
                <div class="oa-item-sub">${escapeHtml(ld[0])}${ld[1] ? ` · CIF ${escapeHtml(ld[1])}` : ""}${it.officer ? ` · ${escapeHtml(it.officer)}` : ""}${it.branch ? ` · ${escapeHtml(it.branch)}` : ""}</div>
                <div class="rr-cmp">
                    <div class="rr-cmp-row rr-cmp-head"><span></span><span>${escapeHtml(tf("rr.cmpAdmin", { by: it.adminBy || "Admin" }))}</span><span>${escapeHtml(tf("rr.cmpOfficer", { by: it.submittedName || it.submittedBy || "-" }))}</span></div>
                    ${rows}
                </div>
                <div class="rr-by">${escapeHtml(tf("rr.pendingBy", { by: it.submittedName || it.submittedBy || "-", at: fmtDateTime(it.submittedAt) || "-", src: it.source === "excel" ? "Excel" : "App" }))}</div>
                <div class="rr-pending-actions">
                    <button type="button" class="rr-pending-btn no" data-rr-decide="reject">${escapeHtml(t("rr.reject"))}</button>
                    <button type="button" class="rr-pending-btn ok" data-rr-decide="approve">${escapeHtml(t("rr.approve"))}</button>
                </div>
            </div>
        </div>`;
    }).join("");
}

async function decidePending(cifs, action) {
    if (!cifs.length) return;
    if (cifs.length > 1 && !confirm(tf(action === "approve" ? "rr.approveAllConfirm" : "rr.rejectAllConfirm", { n: cifs.length.toLocaleString() }))) return;
    if (typeof showAppLoading === "function") showAppLoading(t("common.loading"));
    try {
        const res = await fetch(`${API.BASE_URL}/api/reasonarrear/pending/decide`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${rrToken()}` },
            body: JSON.stringify({ cifs, action })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.message || `HTTP ${res.status}`);
        notify(tf(action === "approve" ? "rr.approvedN" : "rr.rejectedN", { n: cifs.length.toLocaleString() }), "success");
        const gone = new Set(cifs);
        rrPendingItems = rrPendingItems.filter(it => !gone.has(it.cif));
        rrPendingCount = rrPendingItems.length;
        renderPending();
        paintPendingBanner();
    } catch (err) {
        console.error("[reasons] decide failed:", err);
        notify(err.message || t("rr.decideFailed"), "error");
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

// Who submitted, as "Name-ID" (20/11/2026): a username that is a Staff
// ID gets its List Staff name (leading zeros ignored); a name, admin or
// an ID not on List Staff stays as it is. List Staff is read once; the
// list and the user picker re-draw when it arrives.
let rrStaff = null;          // Map id -> name, once loaded
let rrStaffLoading = null;
function loadStaffNames() {
    if (!rrStaffLoading) {
        rrStaffLoading = fetch(`${API.BASE_URL}/api/creditofficer/list`, { headers: { Authorization: `Bearer ${API.getToken()}` } })
            .then(res => res.json())
            .then(data => {
                rrStaff = new Map(((data && data.items) || [])
                    .map(o => [String(o.officerId || "").trim().replace(/^0+(?=.)/, ""), String(o.name || "").trim()])
                    .filter(([id, name]) => id && name));
                if (rrAll.length) { renderFacets(); renderTable(); }
            })
            .catch(() => { rrStaffLoading = null; });
    }
    return rrStaffLoading;
}
function userLabel(by) {
    const id = String(by || "").trim();
    if (!rrStaff || !/^\d+$/.test(id)) return id;
    const name = rrStaff.get(id.replace(/^0+(?=.)/, ""));
    return name ? `${name}-${id}` : id;
}

// Pickers keep the chosen values even if they fall out of the list.
// label(v): the text shown for a value (the value itself by default).
function fillSelect(el, values, allKey, label = v => v) {
    const cur = window.MultiSelect ? MultiSelect.values(el) : [];
    const opts = [`<option value="">${escapeHtml(t(allKey))}</option>`]
        .concat(values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(label(v))}</option>`))
        .concat(cur.filter(v => !values.includes(v)).map(v => `<option value="${escapeHtml(v)}">${escapeHtml(label(v))}</option>`));
    el.innerHTML = opts.join("");
    if (window.MultiSelect) MultiSelect.setValues(el, cur);
}

// The values to pick from: every record's (not only the filtered ones).
function renderFacets() {
    const set = key => [...new Set(rrAll.map(r => r[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const branches = set("branch");
    fillSelect($("rrBranch"), branches, "rr.allBranches");
    renderOfficers();
    // By name (A-Z), the value stays the username the filter uses.
    const uploaders = set("uploadedBy").sort((a, b) => userLabel(a).localeCompare(userLabel(b)));
    fillSelect($("rrUploader"), uploaders, "rr.allUploaders", userLabel);
    // One branch / one officer only: no point offering the picker.
    $("rrBranchGroup").hidden = rrIsStaff || branches.length < 2;
    $("rrOfficerGroup").hidden = rrIsStaff;
    // "Unknown (no OS)" only when there are such records
    const unk = [...$("rrStatusSel").options].find(o => o.value === "unknown");
    if (unk) unk.hidden = !rrAll.some(r => !r.status || r.status === "unknown") && !ms("rrStatusSel").includes("unknown");
}
// Officers: only those of the picked branches (all when none picked);
// a picked officer outside them is dropped.
function renderOfficers() {
    const br = ms("rrBranch");
    const rows = br.length ? rrAll.filter(r => br.includes(r.branch)) : rrAll;
    const list = [...new Set(rows.map(r => r.coResponse).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const el = $("rrOfficer");
    if (window.MultiSelect) MultiSelect.setValues(el, ms("rrOfficer").filter(v => list.includes(v)));
    fillSelect(el, list, "rr.allOfficers");
}
// Every filter is a Daily Arrear picker button; the date picks one.
if (window.MultiSelect) {
    ["rrBranch", "rrOfficer", "rrUploader", "rrStatusSel"].forEach(id => MultiSelect.enhance($(id)));
    MultiSelect.enhance($("rrDateSel"), { single: true });
}

// ========================================
// THE TABLE
// [key, type, label (i18n key or text), value(r) — what the cell shows,
//  copies, exports and the ▾ filter lists —, html(r) optional]
// ========================================
const STATUS_CSS = { arrears: "rr-st-arrears", current: "rr-st-current", closed: "rr-st-closed", unknown: "rr-st-closed" };
const flagsOf = r => [
    r.stale && t("rr.flagStale"),
    r.poor && t("rr.flagPoor"),
    r.messy && t("rr.cardMessy"),
    r.adminBy && tf("rr.flagAdmin", { by: r.adminBy })
].filter(Boolean);
const RR_COLS = [
    ["_no", "int", "No"],
    // phones: a status dot before the name (red arrears, green stopped, grey closed; hidden on computers)
    ["_name", "text", "rr.colCustomer", r => r.customer || "",
        r => `<i class="rr-dot rr-dot-${escapeHtml(r.status || "unknown")}" aria-hidden="true"></i>${escapeHtml(r.customer || "")}`],
    ["ld", "text", "LD", r => r.loanNumber || ""],
    ["cif", "text", "CIF", r => r.customerCif || ""],
    ["day", "number", "rr.colDays", r => (r.day === "" || r.day == null || isNaN(Number(r.day)) ? (r.day || "") : Number(r.day))],
    ["status", "text", "rr.colStatus", r => t(`rr.st.${r.status}`),
        r => `<span class="rr-chip ${STATUS_CSS[r.status] || ""}">${escapeHtml(t(`rr.st.${r.status}`))}</span>`],
    ["branch", "text", "rr.colBranch", r => r.branch || ""],
    ["officer", "text", "rr.colOfficer", r => r.coResponse || ""],
    ...PARTS.map(([k, key]) => [k, "text", key, r => r[k] || ""]),
    ["al", "date", "rr.promise", r => isoToDMY(r.al)],
    ["by", "text", "rr.colUser", r => userLabel(r.uploadedBy)],
    ["at", "date", "rr.colAt", r => fmtDateTime(r.uploadedAt)],
    ["flags", "text", "rr.colFlags", r => flagsOf(r).join(", "),
        r => [
            r.stale ? `<span class="rr-chip rr-st-stale">${escapeHtml(t("rr.flagStale"))}</span>` : "",
            r.poor ? `<span class="rr-chip rr-st-poor">${escapeHtml(t("rr.flagPoor"))}</span>` : "",
            r.messy ? `<span class="rr-chip rr-st-messy">${escapeHtml(t("rr.cardMessy"))}</span>` : "",
            r.adminBy ? `<span class="rr-chip rr-st-admin">${escapeHtml(tf("rr.flagAdmin", { by: r.adminBy }))}</span>` : ""
        ].join(" ")]
];
const LONG = new Set(PARTS.map(p => p[0]).concat(["_name", "flags"]));
// sort on the raw value where the shown one doesn't sort (dates)
const SORT_RAW = { al: r => r.al || "", at: r => r.uploadedAt || "" };
const lab = k => (k.includes(".") ? t(k) : k);

const HIDE_KEY = "rr_cols_hidden";
const rrHidden = (() => { try { return new Set(JSON.parse(localStorage.getItem(HIDE_KEY) || "[]")); } catch (e) { return new Set(); } })();
function saveHidden() { try { localStorage.setItem(HIDE_KEY, JSON.stringify([...rrHidden])); } catch (e) { /* not kept */ } }
const colStyle = document.createElement("style");
document.head.appendChild(colStyle);
function applyHiddenCols() {
    colStyle.textContent = RR_COLS.map((c, i) => (rrHidden.has(c[0]) ? `#crTable tr > :nth-child(${i + 1}){display:none}` : "")).join("\n");
    if (rrGrid) requestAnimationFrame(rrGrid.layout);
}

function sortedRows(rows) {
    if (!rrSort) return rows.slice();
    const col = RR_COLS.find(c => c[0] === rrSort.key);
    if (!col || !col[3]) return rows.slice();
    const val = SORT_RAW[rrSort.key] || col[3], dir = rrSort.dir;
    const blank = v => v == null || v === "";
    return rows.slice().sort((a, b) => {
        const x = val(a), y = val(b);
        if (blank(x) || blank(y)) return blank(x) && blank(y) ? 0 : blank(x) ? 1 : -1;   // blanks last
        const c = (typeof x === "number" && typeof y === "number") ? x - y
            : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
        return c * dir;
    });
}

const FUNNEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg>';
function renderHead() {
    $("crThead").innerHTML = `<tr>${RR_COLS.map(([key, type, label]) => {
        if (key === "_no") return `<th class="cp-no">${escapeHtml(lab(label))}</th>`;
        const on = rrSort && rrSort.key === key ? (rrSort.dir > 0 ? " cp-sort-asc" : " cp-sort-desc") : "";
        const f = rrColf.has(key);
        const cls = (on + (type === "number" ? " cp-num" : "") + (key === "_name" ? " cr-name-col" : "") + (f ? " cr-colf-active" : "")).trim();
        return `<th data-sort-key="${key}" data-sort-type="${type}" class="${cls}">${escapeHtml(lab(label))}<button type="button" class="cr-colf-btn${f ? " on" : ""}" data-colf="${key}" title="${escapeHtml(colfT("creditreport.colf.open"))}" aria-label="${escapeHtml(colfT("creditreport.colf.open"))}">${FUNNEL}</button></th>`;
    }).join("")}</tr>`;
}

function cellHtml(c, r, i, picked) {
    const [key, type, , val, html] = c;
    if (key === "_no") return `<td class="cp-no lg-rh">${i + 1}</td>`;
    const text = val(r);
    const inner = html ? html(r) : escapeHtml(text == null ? "" : type === "number" && typeof text === "number" ? text.toLocaleString() : text);
    const cls = [type === "number" ? "cp-num" : "", key === "_name" ? "cr-name-col" : "", LONG.has(key) && key !== "_name" ? "oa-td-long" : ""].filter(Boolean).join(" ");
    return `<td${cls ? ` class="${cls}"` : ""}${LONG.has(key) && text ? ` title="${escapeHtml(text)}"` : ""}>${inner}</td>`;
}
const rowHtml = (r, i) => {
    const on = rrSel.has(r.cif);
    return `<tr data-i="${i}" class="rr-row-${r.status || "unknown"}${on ? " oa-picked" : ""}">${RR_COLS.map(c => cellHtml(c, r, i, on)).join("")}</tr>`;
};

// Thousands of rows in the page at once took seconds to lay out on a
// phone: the table holds the first BATCH rows and adds the next ones as
// it scrolls near its end. Counts, Excel, Select all and the ▾ filters
// work on every row (the data), not only the ones drawn.
const BATCH = 300;
let rrDrawn = 0;
function drawMore() {
    if (rrDrawn >= rrShown.length) return false;
    const end = Math.min(rrShown.length, rrDrawn + BATCH);
    let html = "";
    for (let i = rrDrawn; i < end; i++) html += rowHtml(rrShown[i], i);
    $("crTbody").insertAdjacentHTML("beforeend", html);
    rrDrawn = end;
    return true;
}
function fillWrap() {
    const w = $("rrTableWrap");
    // until the box can scroll (or every row is in)
    let guard = 0;
    while (!w.hidden && w.scrollHeight <= w.clientHeight + 200 && drawMore() && guard++ < 50) { /* more */ }
}
$("rrTableWrap").addEventListener("scroll", () => {
    const w = $("rrTableWrap");
    if (w.scrollTop + w.clientHeight > w.scrollHeight - 900 && drawMore() && rrGrid && rrGrid.refresh) rrGrid.refresh();
}, { passive: true });

function renderTable() {
    const wrap = $("rrTableWrap");
    rrShown = sortedRows(applyColf(rrList));
    renderHead();
    applyHiddenCols();
    $("crTbody").innerHTML = "";
    rrDrawn = 0;
    drawMore();
    if (rrGrid) rrGrid.reset();
    ensureGrid();
    wrap.scrollTop = 0;
    wrap.hidden = !rrShown.length;
    const empty = $("rrList");
    empty.innerHTML = rrShown.length || !rrLoadedOnce && !rrAll.length ? "" : `<div class="oa-empty oa-empty-art">
        <span class="oa-empty-ico"><span class="ui-ico ui-ico-clipboard" aria-hidden="true"></span></span>
        <strong>${escapeHtml(t("arrears.oaEmpty"))}</strong></div>`;
    $("rrSubtitle").textContent = tf("rr.subtitle", { tab: t(CARD_LABEL[rrCard]), n: rrShown.length.toLocaleString() });
    renderSelBar();
    paintStatus();
    paintFilterUi();
    requestAnimationFrame(() => { rrFit(); fillWrap(); });
}

// the rows on screen: after the card / filters and the ▾ column filters
const shownRows = () => rrShown;

// ---------- ▾ column filters (Excel-style), on the data ----------
// Like cr-colfilter.js (its look: .cr-colf-*), but over every record,
// not only the rows drawn: a column's values (as the table shows them)
// among the rows the other column filters keep, a search, Select all,
// Sort A→Z / Z→A. Kept for this app session.
const COLF_KEY = "rr_colf_v1";
const COLF_EN = { "creditreport.colf.open": "Filter column", "creditreport.colf.search": "Search...", "creditreport.colf.selectAll": "Select all",
    "creditreport.colf.selectAllResults": "Select all search results", "creditreport.colf.blank": "(Blanks)", "creditreport.colf.none": "No values",
    "creditreport.colf.clear": "Clear filter", "creditreport.colf.ok": "OK", "creditreport.colf.sortAZ": "Sort A → Z", "creditreport.colf.sortZA": "Sort Z → A",
    "creditreport.colf.sortAsc": "Sort smallest → largest", "creditreport.colf.sortDesc": "Sort largest → smallest" };
const colfT = k => { const v = t(k); return v === k ? (COLF_EN[k] || k) : v; };
const rrColf = new Map();   // key -> Set of the texts kept
try { Object.entries(JSON.parse(sessionStorage.getItem(COLF_KEY) || "{}")).forEach(([k, v]) => { if (Array.isArray(v) && RR_COLS.some(c => c[0] === k)) rrColf.set(k, new Set(v)); }); } catch (e) { /* none */ }
function saveColf() {
    try { const o = {}; rrColf.forEach((v, k) => { o[k] = [...v]; }); sessionStorage.setItem(COLF_KEY, JSON.stringify(o)); } catch (e) { /* not kept */ }
}
const colOf = key => RR_COLS.find(c => c[0] === key);
function colText(c, r) {
    const v = c[3](r);
    if (v == null) return "";
    return String(c[1] === "number" && typeof v === "number" ? v.toLocaleString() : v).trim();
}
function applyColf(rows, exceptKey) {
    const use = [...rrColf].filter(([k]) => k !== exceptKey).map(([k, set]) => [colOf(k), set]).filter(([c]) => c);
    return use.length ? rows.filter(r => use.every(([c, set]) => set.has(colText(c, r)))) : rows;
}
let colfSheet = null, colfCur = null;
function colfVisible() {
    const q = colfCur.q;
    return q ? colfCur.all.filter(x => (x.v || colfT("creditreport.colf.blank")).toLowerCase().includes(q)) : colfCur.all;
}
function colfSync() {
    const vis = colfVisible();
    const box = colfSheet.querySelector(".cr-colf-all input");
    const n = vis.filter(x => colfCur.checked.has(x.v)).length;
    box.checked = vis.length > 0 && n === vis.length;
    box.indeterminate = n > 0 && n < vis.length;
    colfSheet.querySelector(".cr-colf-ok").disabled = colfCur.checked.size === 0;
}
function colfList() {
    const vis = colfVisible(), MAX = 500;
    colfSheet.querySelector(".cr-colf-all span").textContent = colfT(colfCur.q ? "creditreport.colf.selectAllResults" : "creditreport.colf.selectAll");
    colfSheet.querySelector(".cr-colf-list").innerHTML = vis.length ? vis.slice(0, MAX).map(x => `
        <label class="cr-colf-item"><input type="checkbox" data-v="${escapeHtml(x.v)}" ${colfCur.checked.has(x.v) ? "checked" : ""}>
            <span class="cr-colf-v${x.v ? "" : " blank"}">${escapeHtml(x.v || colfT("creditreport.colf.blank"))}</span><small>${x.n.toLocaleString()}</small></label>`).join("")
        : `<div class="cr-colf-none">${escapeHtml(colfT("creditreport.colf.none"))}</div>`;
    colfSheet.querySelector(".cr-colf-more").textContent = vis.length > MAX ? `… +${(vis.length - MAX).toLocaleString()}` : "";
    colfSync();
}
function colfClose() { if (colfSheet) colfSheet.hidden = true; document.body.classList.remove("cr-colf-open"); }
function colfDone() { saveColf(); colfClose(); renderTable(); }
function colfEnsure() {
    if (colfSheet) return;
    colfSheet = document.createElement("div");
    colfSheet.className = "cr-colf-wrap";
    colfSheet.hidden = true;
    colfSheet.innerHTML = `
        <div class="cr-colf-dim" data-colf-close></div>
        <div class="cr-colf-sheet" role="dialog" aria-modal="true">
            <div class="cr-colf-head"><b class="cr-colf-title"></b><button type="button" class="cr-colf-x" data-colf-close aria-label="Close">✕</button></div>
            <div class="cr-colf-sort"><button type="button" data-colf-sort="1"></button><button type="button" data-colf-sort="-1"></button></div>
            <input type="search" class="cr-colf-search" autocomplete="off">
            <label class="cr-colf-all"><input type="checkbox"> <span></span></label>
            <div class="cr-colf-list"></div>
            <div class="cr-colf-more"></div>
            <div class="cr-colf-actions"><button type="button" class="cr-colf-clear"></button><button type="button" class="cr-colf-ok"></button></div>
        </div>`;
    document.body.appendChild(colfSheet);
    colfSheet.addEventListener("click", e => {
        if (e.target.closest("[data-colf-close]")) return colfClose();
        const s = e.target.closest("[data-colf-sort]");
        if (s) {
            rrSort = { key: colfCur.key, type: colfCur.type, dir: Number(s.dataset.colfSort) };
            colfClose();
            return renderTable();
        }
        if (e.target.closest(".cr-colf-clear")) { rrColf.delete(colfCur.key); return colfDone(); }
        if (e.target.closest(".cr-colf-ok")) {
            if (!colfCur.checked.size) return;
            if (colfCur.all.every(x => colfCur.checked.has(x.v))) rrColf.delete(colfCur.key);
            else rrColf.set(colfCur.key, new Set(colfCur.checked));
            return colfDone();
        }
    });
    colfSheet.querySelector(".cr-colf-list").addEventListener("change", e => {
        const cb = e.target.closest("input[data-v]");
        if (!cb) return;
        if (cb.checked) colfCur.checked.add(cb.dataset.v); else colfCur.checked.delete(cb.dataset.v);
        colfSync();
    });
    colfSheet.querySelector(".cr-colf-all input").addEventListener("change", e => {
        colfVisible().forEach(x => { if (e.target.checked) colfCur.checked.add(x.v); else colfCur.checked.delete(x.v); });
        colfList();
    });
    colfSheet.querySelector(".cr-colf-search").addEventListener("input", e => { colfCur.q = e.target.value.trim().toLowerCase(); colfList(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && colfSheet && !colfSheet.hidden) colfClose(); });
}
function colfOpen(key) {
    const c = colOf(key);
    if (!c) return;
    colfEnsure();
    const counts = new Map();
    applyColf(rrList, key).forEach(r => { const v = colText(c, r); counts.set(v, (counts.get(v) || 0) + 1); });
    const active = rrColf.get(key);
    if (active) active.forEach(v => { if (!counts.has(v)) counts.set(v, 0); });
    const type = c[1];
    const num = v => parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
    const vals = [...counts.keys()].sort((a, b) => {
        if (a === "") return 1;
        if (b === "") return -1;
        if (type === "number" || type === "int") { const x = num(a), y = num(b); if (!isNaN(x) && !isNaN(y)) return x - y; }
        return a.localeCompare(b);
    });
    colfCur = { key, type, all: vals.map(v => ({ v, n: counts.get(v) })), q: "", checked: new Set(active ? [...active] : vals) };
    colfSheet.querySelector(".cr-colf-title").textContent = lab(c[2]);
    colfSheet.querySelector('[data-colf-sort="1"]').textContent = colfT(type === "text" ? "creditreport.colf.sortAZ" : "creditreport.colf.sortAsc");
    colfSheet.querySelector('[data-colf-sort="-1"]').textContent = colfT(type === "text" ? "creditreport.colf.sortZA" : "creditreport.colf.sortDesc");
    const clear = colfSheet.querySelector(".cr-colf-clear");
    clear.textContent = colfT("creditreport.colf.clear");
    clear.disabled = !active;
    colfSheet.querySelector(".cr-colf-ok").textContent = colfT("creditreport.colf.ok");
    const search = colfSheet.querySelector(".cr-colf-search");
    search.value = "";
    search.placeholder = colfT("creditreport.colf.search");
    colfList();
    colfSheet.hidden = false;
    document.body.classList.add("cr-colf-open");
}
// The funnel's click opens the sheet — caught before the header's own
// click (sort) and xl-grid's.
document.addEventListener("click", e => {
    const btn = e.target.closest && e.target.closest("#crThead [data-colf]");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    colfOpen(btn.dataset.colf);
}, true);

// ---------- Excel-like grid (shared/xl-grid.js) ----------
let rrGrid = null;
const fine = () => !!(window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches);
function ensureGrid() {
    if (rrGrid || !window.XLGrid) return;
    const keyOf = c => { const col = RR_COLS[c]; return col && col[0] !== "_no" ? col[0] : ""; };
    rrGrid = XLGrid.create({
      statusEl: $("rrStatus"),   // the status bar: Ready, figures, zoom (computers)
        table: $("crTable"), body: $("crTbody"), head: $("crThead"),
        colCount: RR_COLS.length,
        colLabel: c => lab(RR_COLS[c][2]),
        colKey: keyOf,
        colHidden: c => rrHidden.has(RR_COLS[c][0]),
        canHide: c => !!keyOf(c) && keyOf(c) !== "_name",
        text: (i, c) => { const col = RR_COLS[c]; const r = rrShown[i]; if (!col || !r) return ""; return col[0] === "_no" ? i + 1 : (col[3](r) ?? ""); },
        sort: (key, dir) => { const col = RR_COLS.find(c => c[0] === key); rrSort = { key, type: col ? col[1] : "text", dir }; renderTable(); },
        hide: cs => { cs.forEach(c => { if (keyOf(c)) rrHidden.add(keyOf(c)); }); saveHidden(); applyHiddenCols(); },
        hiddenCount: () => rrHidden.size,
        showAll: () => { rrHidden.clear(); saveHidden(); applyHiddenCols(); },
        exportRows: idx => exportExcel(idx.map(i => rrShown[i]).filter(Boolean)),
        canDelete: false,
        items: n => [{ id: "work", label: tf("rr.openInWork", { n: Math.min(n, MAX_OPEN).toLocaleString() }), ico: "✎", off: !n }],
        onItem: (id, rows) => { if (id === "work") openInWork(rows.map(i => rrShown[i]).filter(Boolean)); },
        open: i => { const r = rrShown[i]; if (r) openInWork(shownRows(), r.cif); },
        touch: false,
        picked: () => rrShown.map((r, i) => (rrSel.has(r.cif) ? i : -1)).filter(i => i >= 0),
        unpick: () => { rrSel.clear(); paintPicks(); },
        store: { headings: "rr_grid_headings", widths: "rr_col_widths", freeze: "rr_grid_freeze" },
        freeze0: { cols: 2, rows: 0 },
        headingsDefault: false,
        // white in the light themes, dark cells in the dark ones (arrears.css)
        bg: "var(--oa-row, var(--oa-cell, #fff))",
        line: "var(--oa-cell-line, #c9cfda)",
        wrap: $("rrTableWrap"),
        onLayout: st => { if (window.rrPaintViewBtns) window.rrPaintViewBtns(st); },
        t: (k, v) => (v ? tf(k, v) : t(k)),
        toast: (msg, type) => notify(msg, type),
    });
}
function clearSort() { rrSort = null; renderTable(); }
function clearFilters() {
    $("rrSearch").value = "";
    if (window.MultiSelect) ["rrBranch", "rrOfficer", "rrUploader", "rrStatusSel", "rrDateSel"].forEach(id => MultiSelect.setValues($(id), []));
    if (rrAll.length) renderOfficers();
    $("rrFrom").value = $("rrTo").value = "";
    rrColf.clear();
    saveColf();
    refresh();
}
// Saved views: hidden columns, sort, the grid's Headings / widths / frozen panes.
const rrLayout = () => ({ hidden: [...rrHidden], sort: rrSort ? { ...rrSort } : null, grid: rrGrid ? rrGrid.snapshot() : null });
function rrApplyLayout(v) {
    v = v || { hidden: [], sort: null, grid: { headings: false, widths: {}, freeze: null } };
    rrHidden.clear();
    (Array.isArray(v.hidden) ? v.hidden : []).forEach(k => { if (k !== "_name" && RR_COLS.some(c => c[0] === k)) rrHidden.add(k); });
    saveHidden();
    applyHiddenCols();
    rrSort = v.sort && RR_COLS.some(c => c[0] === v.sort.key) ? { ...v.sort } : null;
    if (rrGrid) rrGrid.restore(v.grid || { headings: false, widths: {}, freeze: null });
    renderTable();
}
const colLabelOf = key => { const c = RR_COLS.find(x => x[0] === key); return c ? lab(c[2]) : key; };

// header tap: sort ▲ / ▼ (the ▾ button opens the column filter)
$("crThead").addEventListener("click", e => {
    const th = e.target.closest("th[data-sort-key]");
    if (!th || e.target.closest(".cr-colf-btn")) return;
    const key = th.dataset.sortKey;
    rrSort = { key, type: th.dataset.sortType, dir: rrSort && rrSort.key === key ? -rrSort.dir : (th.dataset.sortType === "text" ? 1 : -1) };
    renderTable();
});

// ---------- Columns: show / hide (a small pop-up at the button) ----------
const colsPop = document.createElement("div");
colsPop.className = "oa-cols-pop";
colsPop.hidden = true;
colsPop.setAttribute("role", "dialog");
document.body.appendChild(colsPop);
let colsAnchor = null;
function buildCols() {
    colsPop.innerHTML = `<div class="oa-cols-head"><b>${escapeHtml(t("arrears.oaColsTitle"))}</b><button type="button" class="oa-cols-reset">${escapeHtml(t("arrears.oaColsAll"))}</button></div>`
        + RR_COLS.filter(c => c[0] !== "_no").map(([key, , label]) => `<label class="oa-cols-item${key === "_name" ? " fixed" : ""}"><input type="checkbox" value="${key}"${rrHidden.has(key) ? "" : " checked"}${key === "_name" ? " disabled" : ""}><span>${escapeHtml(lab(label))}</span></label>`).join("");
}
function placeCols() {
    if (!colsAnchor) return;
    const r = colsAnchor.getBoundingClientRect();
    const w = colsPop.offsetWidth || 230;
    colsPop.style.top = `${Math.round(Math.max(8, Math.min(r.bottom + 6, window.innerHeight - colsPop.offsetHeight - 8)))}px`;
    colsPop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`;
}
const closeCols = () => { colsPop.hidden = true; colsAnchor = null; };
function openCols(anchor) {
    if (!colsPop.hidden && colsAnchor === anchor) { closeCols(); return; }
    colsAnchor = anchor || $("rrTableWrap");
    buildCols();
    colsPop.hidden = false;
    placeCols();
}
colsPop.addEventListener("change", e => {
    const box = e.target.closest("input[type=checkbox]");
    if (!box) return;
    if (box.checked) rrHidden.delete(box.value); else rrHidden.add(box.value);
    saveHidden();
    applyHiddenCols();
});
colsPop.addEventListener("click", e => {
    if (!e.target.closest(".oa-cols-reset")) return;
    rrHidden.clear();
    saveHidden();
    applyHiddenCols();
    buildCols();
});
document.addEventListener("click", e => { if (!colsPop.hidden && !colsPop.contains(e.target) && !(colsAnchor && colsAnchor.contains(e.target))) closeCols(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !colsPop.hidden) closeCols(); });
window.addEventListener("resize", () => { if (!colsPop.hidden) placeCols(); });

// ---------- pick records -> edit them in Work to complete ----------
// ☐ on a row's number picks it (or hold a row on a phone; then taps pick
// / unpick). "Open in the work list" hands them to Work to complete's
// editor (?from=records), which walks them with ‹ › and comes back here.
const MAX_OPEN = 1000;              // what the hand-over carries
const rrSel = new Map();            // cif -> record

function paintPicks() {
    const body = $("crTbody");
    for (const tr of body.rows) {
        const r = rrShown[Number(tr.dataset.i)];
        const on = !!r && rrSel.has(r.cif);
        tr.classList.toggle("oa-picked", on);
    }
    renderSelBar();
    if (rrGrid && rrGrid.refresh) rrGrid.refresh();
}
function togglePick(r) {
    if (!r) return;
    if (rrSel.has(r.cif)) rrSel.delete(r.cif); else rrSel.set(r.cif, r);
    paintPicks();
}

function renderSelBar() {
    const bar = $("rrSelBar");
    const n = rrSel.size;
    bar.hidden = n === 0;
    document.body.classList.toggle("rr-selecting", n > 0);
    if (!n) return;
    const vis = shownRows();
    const allOn = vis.length > 0 && vis.every(r => rrSel.has(r.cif));
    $("rrSelN").textContent = tf("rr.selectedN", { n: n.toLocaleString() });
    $("btnRrSelAll").textContent = allOn ? t("rr.unselectAll") : tf("rr.selectAll", { n: vis.length.toLocaleString() });
    $("btnRrOpenWork").textContent = tf("rr.openInWork", { n: Math.min(n, MAX_OPEN).toLocaleString() });
}
function pickAll() {
    const vis = shownRows();
    if (vis.length && vis.every(r => rrSel.has(r.cif))) rrSel.clear();
    else vis.forEach(r => rrSel.set(r.cif, r));
    paintPicks();
}

// A record as Work to complete's rows look (GET /api/arreast24byco/work).
function toWorkRow(r) {
    return {
        loanNumber: r.loanNumber, customer: r.customer, location: r.location || "", arreas: r.arreas || "", day: r.day || "",
        accountLoan: r.accountLoan || "", tell: r.tell || "", cif: r.customerCif || "", occu: r.occu || "", ministry: r.ministry || "",
        branch: r.branch || "", coId: r.coId || "", coResponse: r.coResponse || "", ccy: r.ccy || "", teamLeader: "", class: r.class || "",
        concate: r.cif, product: r.product || "", al: r.al || "", recStatus: r.status || "", user: r.uploadedBy || "", dateBackup: r.uploadedAt || "",
        occupationLoan: r.occupationLoan || "", occupationNow: r.occupationNow || "", purpose: r.purpose || "",
        reason: r.reason || "", solution: r.solution || "", aj: "", ak: ""
    };
}

// startCif: the record to open first; ‹ › walks the others (up to
// MAX_OPEN around it).
function openInWork(records, startCif) {
    let rows = records;
    if (rows.length > MAX_OPEN) {
        const at = startCif ? Math.max(0, rows.findIndex(r => r.cif === startCif)) : 0;
        const from = Math.max(0, Math.min(at - MAX_OPEN / 2, rows.length - MAX_OPEN));
        rows = rows.slice(from, from + MAX_OPEN);
        if (!startCif) notify(tf("rr.tooMany", { max: MAX_OPEN.toLocaleString(), n: records.length.toLocaleString() }), "warning");
    }
    if (!rows.length) return;
    const focus = {
        at: Date.now(),
        username: rrUser.username || "",
        concate: startCif && rows.some(r => r.cif === startCif) ? startCif : rows[0].cif,
        nav: rows.map(r => r.cif),
        rows: rows.map(toWorkRow),
        applyAll: false,
        suggest: {}
    };
    try {
        sessionStorage.setItem("cm_work_focus_v1", JSON.stringify(focus));
    } catch (e) {
        return notify(t("rr.openFailed"), "error");
    }
    location.href = "/CM_Pro/pages/masterdata/work.html?from=records";
}
// the picks, in the table's order
function openPicked() {
    const order = new Map(rrShown.map((r, i) => [r.cif, i]));
    openInWork([...rrSel.values()].sort((a, b) => (order.get(a.cif) ?? 1e9) - (order.get(b.cif) ?? 1e9)));
}

// Rows (phones): hold a row to pick it; then each tap picks / unpicks;
// with nothing picked a tap opens the record. Computers: a click selects
// (xl-grid.js; double-click / Enter opens, right-click opens the picks).
// The kind of pointer comes from pointerdown: iOS Safari gives a tap's
// click pointerType "mouse" (as xl-grid.js does).
(function rowEvents() {
    const body = $("crTbody");
    let holdTimer = null, holdAt = null, holdFired = false, skipUntil = 0, lastType = "";
    const rowOf = el => { const tr = el.closest && el.closest("#crTbody tr[data-i]"); return tr ? rrShown[Number(tr.dataset.i)] : null; };
    body.addEventListener("pointerdown", e => {
        lastType = e.pointerType || "";
        if (e.pointerType === "mouse") return;
        const r = rowOf(e.target);
        if (!r) return;
        holdAt = { x: e.clientX, y: e.clientY };
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
            holdTimer = null;
            holdFired = true;
            try { if (navigator.vibrate) navigator.vibrate(15); } catch (_) {}
            try { window.getSelection().removeAllRanges(); } catch (_) {}
            if (!rrSel.has(r.cif)) togglePick(r);
        }, 450);
    });
    document.addEventListener("pointermove", e => {
        if (holdTimer && holdAt && Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 8) { clearTimeout(holdTimer); holdTimer = null; }
    });
    ["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, () => {
        clearTimeout(holdTimer);
        holdTimer = null;
        if (holdFired) { holdFired = false; skipUntil = Date.now() + 300; }
    }));
    body.addEventListener("contextmenu", e => { if (!fine()) e.preventDefault(); });
    body.addEventListener("click", e => {
        if (Date.now() < skipUntil) { skipUntil = 0; e.stopPropagation(); return; }
        const r = rowOf(e.target);
        if (!r) return;
        const mouse = lastType ? lastType === "mouse" : fine();
        if (mouse) return;                       // computers: select (xl-grid.js)
        if (rrSel.size) { togglePick(r); return; }
        openDetail(r);   // phones: the record's details first (owner, 12/2026)
    });
})();

// ---------- Excel ----------
// rows: the rows on screen (after every filter), or the ones given.
// deleted: the delete's backup. Returns true once the file is saved.
async function exportExcel(rows, { deleted = false } = {}) {
    if (typeof ArrExport === "undefined") return false;
    const list = rows || shownRows();
    if (!list.length) { notify(t("arrears.oaEmpty"), "info"); return false; }
    if (!deleted && typeof showAppLoading === "function") showAppLoading(t("rr.exporting"));
    try {
        const text = key => ({ type: "text", value: r => r[key] || null });
        const cols = [
            { label: "No", type: "int", value: (r, i) => i + 1 },
            { label: t("rr.colCustomer"), ...text("customer"), maxChars: 30 },
            { label: "LD", ...text("loanNumber") },
            { label: "CIF", ...text("customerCif") },
            { label: t("rr.colDays"), type: "text", value: r => (r.day === "" || r.day == null ? null : String(r.day)) },
            { label: t("rr.colBranch"), ...text("branch") },
            { label: t("rr.colOfficer"), ...text("coResponse") },
            { label: t("rr.colStatus"), type: "text", value: r => t(`rr.st.${r.status}`) },
            ...PARTS.map(([k, key]) => ({ label: t(key), ...text(k), maxChars: 40 })),
            { label: t("arrears.reasonPromiseDateLabel"), type: "text", value: r => isoToDMY(r.al) || null },
            { label: t("rr.colStale"), type: "text", value: r => (r.stale ? "✓" : null) },
            { label: t("rr.colPoor"), type: "text", value: r => (r.poor ? "✓" : null) },
            { label: t("rr.cardMessy"), type: "text", value: r => (r.messy ? "✓" : null) },
            { label: "User", type: "text", value: r => userLabel(r.uploadedBy) || null },
            { label: "DateBackUpReasonArrear", type: "text", value: r => fmtDateTime(r.uploadedAt) || null }
        ];
        const f = filters();
        const info = [`${t("rr.heroTitle")} · ${t(CARD_LABEL[deleted ? "closed" : rrCard])} · ${list.length.toLocaleString()}`]
            .concat(filterWords(f));
        const stamp = new Date().toISOString().slice(0, 10);
        await ArrExport.excel({
            filename: `ReasonArrear_${deleted ? "deleted_closed" : rrCard}_${stamp}.xlsx`,
            sheets: [{ name: "Reason Arrear", title: t("rr.heroTitle"), info, cols, rows: list }]
        });
        return true;
    } catch (err) {
        console.error("[reasons] export failed:", err);
        notify(t("rr.exportFailed"), "error");
        return false;
    } finally {
        if (!deleted && typeof hideAppLoading === "function") hideAppLoading();
    }
}

// ---------- copy for Telegram ----------
// The filtered records (every card): the cards, then one block per
// officer (most stale + poor first) with only what's above 0. "▪️" so
// Telegram keeps the layout.
async function copyReport() {
    try {
        const c = countCards(rrFiltered);
        const f = filters();
        const where = filterWords(f).join(" · ");
        const n = v => (v || 0).toLocaleString();
        const lines = [
            `📋 ${t("rr.heroTitle")}`,
            `📅 ${isoToDMY(new Date(Date.now() + 7 * 3600e3).toISOString())}${where ? " · " + where : ""}`,
            `📊 ${tf("rr.subTotal", { n: n(c.all) })}`,
            "",
            `🔴 ${t("rr.cardArrears")}: ${n(c.arrears)}`,
            `🟢 ${t("rr.cardCurrent")}: ${n(c.current)}`,
            `⚫ ${t("rr.cardClosed")}: ${n(c.closed)}`,
            `🕒 ${tf("rr.cardStaleN", { n: rrMeta.staleDays })}: ${n(c.stale)}`,
            `✏️ ${t("rr.cardPoor")}: ${n(c.poor)}`,
            `⚠️ ${t("rr.cardMessy")}: ${n(c.messy)}`,
            "",
            `👤 ${t("rr.rpByOfficer")}`
        ];
        const MAX = 40;
        const offs = summarizeByOfficer(rrFiltered);
        offs.slice(0, MAX).forEach(o => {
            const items = [
                o.arrears && `${t("rr.cardArrears")} ${n(o.arrears)}`,
                o.stale && `${t("rr.rpStale")} ${n(o.stale)}`,
                o.poor && `${t("rr.rpPoor")} ${n(o.poor)}`,
                o.closed && `${t("rr.cardClosed")} ${n(o.closed)}`
            ].filter(Boolean);
            lines.push(`▪️ ${o.officer === "-" ? t("rr.noOfficer") : o.officer} — ${n(o.total)}`);
            if (items.length) lines.push(`   ${items.join(" · ")}`);
        });
        if (offs.length > MAX) lines.push(tf("rr.rpMore", { n: n(offs.length - MAX) }));
        await copyText(lines.join("\n"));
        notify(t("rr.copied"), "success");
    } catch (err) {
        console.error("[reasons] copy failed:", err);
        notify(t("rr.copyFailed"), "error");
    }
}

// ---------- delete closed-loan records (admin) ----------
// The "loan closed" records matching the filters: confirm, save them to
// Excel first, then delete. The server re-checks each against a fresh
// read of OS and only deletes those still closed.
async function deleteClosed() {
    if (!rrIsAdmin || rrCard !== "closed") return;
    const rows = rrFiltered.filter(r => r.status === "closed");
    if (!rows.length) return notify(t("arrears.oaEmpty"), "info");
    if (!confirm(tf("rr.delConfirm", { n: rows.length.toLocaleString() }))) return;
    if (typeof showAppLoading === "function") showAppLoading(t("rr.delBackup"));
    try {
        // Backup first: no file, no delete.
        if (!(await exportExcel(rows, { deleted: true }))) return;
        if (typeof showAppLoading === "function") showAppLoading(tf("rr.deleting", { n: rows.length.toLocaleString() }));
        const res = await fetch(`${API.BASE_URL}/api/reasonarrear/records/delete-closed`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${rrToken()}` },
            body: JSON.stringify({ cifs: rows.map(r => r.cif) })
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error(out.message || `HTTP ${res.status}`);
        notify(tf("rr.deleted", { n: (out.deletedCount || 0).toLocaleString() }) +
            (out.skipped ? " " + tf("rr.delSkipped", { n: out.skipped.toLocaleString() }) : ""), "success");
    } catch (err) {
        console.error("[reasons] delete failed:", err);
        notify(err.message || t("rr.delFailed"), "error");
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
        load();
    }
}

// ---------- Phones (owner, 12/2026): a tap on a row opens a sheet with
// every field of the record; «កែ» opens it in the work list ----------
function closeDetail() {
    $("rrDetailDim")?.remove();
    $("rrDetailSheet")?.remove();
    document.body.classList.remove("rr-dsheet-open");
}
function openDetail(r) {
    closeDetail();
    const dim = document.createElement("div");
    dim.className = "arr-fsheet-dim"; dim.id = "rrDetailDim";
    const sh = document.createElement("div");
    sh.className = "arr-fsheet rr-dsheet"; sh.id = "rrDetailSheet";
    sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true"); sh.setAttribute("aria-labelledby", "rrDetailTitle");
    const rows = RR_COLS.filter(c => !["_no", "_name", "ld", "cif"].includes(c[0])).map(c => {
        const [, type, label, val, html] = c;
        const v = val(r);
        const inner = html ? html(r) : escapeHtml(v == null || v === "" ? "" : type === "number" && typeof v === "number" ? v.toLocaleString() : v);
        return `<div class="rr-drow"><span class="rr-dk">${escapeHtml(lab(label))}</span><span class="rr-dv">${inner || "–"}</span></div>`;
    }).join("");
    sh.innerHTML = `<div class="arr-fsheet-grab" aria-hidden="true"></div>
      <div class="arr-fsheet-head rr-dhead"><div class="rr-dtitle"><span id="rrDetailTitle">${escapeHtml(r.customer || r.cif || "")}</span><small>${escapeHtml([r.loanNumber, r.customerCif].filter(Boolean).join(" · "))}</small></div>
        <button type="button" class="rr-dclose" aria-label="${escapeHtml(t("rr.detailClose"))}">✕</button></div>
      <div class="arr-fsheet-body rr-dbody">${rows}</div>
      <div class="arr-fsheet-foot"><button type="button" class="arr-fsheet-apply rr-dedit">${escapeHtml(t("rr.detailEdit"))}</button></div>`;
    document.body.append(dim, sh);
    document.body.classList.add("rr-dsheet-open");
    dim.addEventListener("click", closeDetail);
    sh.querySelector(".rr-dclose").addEventListener("click", closeDetail);
    sh.querySelector(".rr-dedit").addEventListener("click", () => { closeDetail(); openInWork(shownRows(), r.cif); });
    sh.querySelector(".rr-dclose").focus({ preventScroll: true });
}
document.addEventListener("keydown", e => { if (e.key === "Escape" && $("rrDetailSheet")) closeDetail(); });

// ---------- Phones (owner, 12/2026): quick chips under the search — the
// same cards as the status bar, one tap ----------
function paintQuick() {
    const box = $("rrQuick");
    if (!box) return;
    box.hidden = !rrAll.length;
    box.innerHTML = CARDS.map(k => {
        const lbl = k === "stale" ? tf("rr.cardStaleN", { n: rrMeta.staleDays }) : t(CARD_LABEL[k]);
        return `<button type="button" class="rr-qchip is-${k}${rrCard === k ? " is-on" : ""}" data-q="${k}" aria-pressed="${rrCard === k}">${escapeHtml(lbl)} <b>${(rrCounts[k] || 0).toLocaleString()}</b></button>`;
    }).join("");
    const on = box.querySelector(".is-on");
    if (on && on.scrollIntoView && box.scrollWidth > box.clientWidth) box.scrollLeft = Math.max(0, on.offsetLeft - 8);
}
$("rrQuick")?.addEventListener("click", e => {
    const b = e.target.closest("[data-q]");
    if (b) setCard(rrCard === b.dataset.q && b.dataset.q !== "all" ? "all" : b.dataset.q);
});

// ---------- events ----------
function setCard(card) {
    if (!CARD_LABEL[card]) return;
    rrCard = card;
    refresh();
    const st = document.querySelector(`#rrStatus [data-rr-card="${card}"]`);
    if (st && st.scrollIntoView) st.scrollIntoView({ block: "nearest", inline: "nearest" });
}
document.querySelectorAll("[data-rr-card]").forEach(btn => btn.addEventListener("click", () => setCard(btn.dataset.rrCard)));
let searchTimer = null;
$("rrSearch").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => refresh(), 250); });
$("rrBranch").addEventListener("change", () => { renderOfficers(); refresh(); });
["rrOfficer", "rrUploader", "rrStatusSel", "rrFrom", "rrTo"].forEach(id => $(id).addEventListener("change", () => refresh()));
$("btnRrClear").addEventListener("click", clearFilters);
$("btnRrRefresh").addEventListener("click", () => load());
$("btnRrCopy").addEventListener("click", copyReport);
$("btnRrDelete").addEventListener("click", deleteClosed);
$("btnRrPending").addEventListener("click", loadPending);
$("btnRrPendingBack").addEventListener("click", () => { showPendingView(false); load(); });
$("btnRrApproveAll").addEventListener("click", () => decidePending(rrPendingItems.map(it => it.cif), "approve"));
$("btnRrRejectAll").addEventListener("click", () => decidePending(rrPendingItems.map(it => it.cif), "reject"));
$("rrPendingList").addEventListener("click", e => {
    const b = e.target.closest("[data-rr-decide]");
    if (!b) return;
    const cif = b.closest("[data-rr-pending]")?.dataset.rrPending;
    if (cif) decidePending([cif], b.dataset.rrDecide);
});
window.addEventListener("cm-language-changed", () => { renderFacets(); refresh(false); });
$("btnRrSelAll").addEventListener("click", pickAll);
$("btnRrSelCancel").addEventListener("click", () => { rrSel.clear(); paintPicks(); });
$("btnRrOpenWork").addEventListener("click", openPicked);

// ========================================
// PHONES, like Edit Out-of-Area Arrears: search · Filters on one row,
// the counts in a status bar on the bottom nav (no summary card), ⋮ in
// the top bar. The table fills the screen down to the status bar.
// ========================================
(function rrPhone() {
    const menu = $("rrMenuDropdown"), menuBtn = $("btnRrMenu");
    menuBtn.addEventListener("click", e => { e.stopPropagation(); menu.classList.toggle("show"); });
    menu.addEventListener("click", e => { if (e.target.closest("button")) menu.classList.remove("show"); });
    document.addEventListener("click", e => { if (!menu.contains(e.target) && e.target !== menuBtn) menu.classList.remove("show"); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") menu.classList.remove("show"); });
    // after the menu's own click closed it (and the pop-up's outside-click check ran)
    $("rrMenuCols").addEventListener("click", () => setTimeout(() => openCols(menuBtn)));
    $("rrMenuClearSort").addEventListener("click", clearSort);
    $("rrMenuExcel").addEventListener("click", () => exportExcel());
    $("rrMenuCopy").addEventListener("click", copyReport);
    $("rrMenuViews").addEventListener("click", () => { if (window.rrViews) window.rrViews.open(); });
    $("rrMenuRefresh").addEventListener("click", () => load());

    // Full screen: only the table (no top bar / bottom nav); the gold
    // button by Filters (or Esc) goes back.
    function setFull(on) {
        if (document.body.classList.contains("oa-full") === on) return;
        document.body.classList.toggle("oa-full", on);
        $("rrFsExit").hidden = !on;
        const d = document.documentElement;
        try {
            if (on && d.requestFullscreen && !document.fullscreenElement) d.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
            if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
        } catch (e) { /* not allowed: the page still hides its bars */ }
        requestAnimationFrame(rrFit);
        setTimeout(rrFit, 300);
    }
    $("rrMenuFs").addEventListener("click", () => setFull(true));
    $("rrFsExit").addEventListener("click", () => setFull(false));
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) setFull(false); });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && document.body.classList.contains("oa-full") && !document.querySelector(".oa-cols-pop:not([hidden]), .cr-colf-wrap:not([hidden]), .xv-sheet:not([hidden])")) setFull(false);
    });


    ["resize", "orientationchange", "load", "cm-navtoggle"].forEach(ev => window.addEventListener(ev, () => requestAnimationFrame(rrFit)));
    const bn = $("bottomnav-container");
    if (bn) new MutationObserver(() => requestAnimationFrame(rrFit)).observe(bn, { childList: true });
})();

// The table fills the screen down to the status bar (phones) / the
// bottom nav (computers).
function rrFit() {
    const wrap = $("rrTableWrap");
    const nav = document.querySelector(".bottom-nav");
    const navR = nav && getComputedStyle(nav).position === "fixed" ? nav.getBoundingClientRect() : null;
    const navH = window.cmNavSpace ? window.cmNavSpace() : (navR && navR.height && navR.top < window.innerHeight ? window.innerHeight - navR.top : 0);
    document.documentElement.style.setProperty("--oa-nav-h", `${Math.round(navH)}px`);
    const st = $("rrStatus");
    const stH = st && getComputedStyle(st).display !== "none" ? st.getBoundingClientRect().height : 0;
    document.documentElement.style.setProperty("--oa-bottom", `${Math.round(navH + stH)}px`);
    // computers too: the table ends above the bottom nav (the page doesn't scroll)
    if (!wrap || wrap.hidden) return;
    const top = wrap.getBoundingClientRect().top + window.scrollY;
    const h = `${Math.max(240, Math.round(window.innerHeight - top - navH - stH - 10))}px`;
    wrap.style.maxHeight = h;
    // computers: the box reaches the status bar even with a few rows, so the
    // horizontal scroll bar always sits right above it (owner 19/12/2026)
    wrap.style.height = document.body.classList.contains("cm-rb-on") ? h : "";
}

// ========================================
// RIBBON on computers (shared/ribbon.js), like Edit Out-of-Area Arrears:
// File (Excel), Data (Find, Clear filters, Clear sort, Refresh, Copy for
// Telegram, Pick all, Open in the work list), View (Columns, Saved views,
// Headings, Reset widths, Freeze / Unfreeze). The search sits on the tab
// line; the cards stay on the slim summary line.
// ========================================
(function rrRibbon() {
    const grid = fn => () => { if (rrGrid) fn(rrGrid); };
    $("rrRbExcel").addEventListener("click", () => exportExcel());
    $("rrRbFind").addEventListener("click", () => { const q = $("rrSearch"); q.focus(); q.select(); });
    $("rrRbClearFilters").addEventListener("click", clearFilters);
    $("rrRbClearSort").addEventListener("click", clearSort);
    $("rrRbPickAll").addEventListener("click", pickAll);
    $("rrRbOpenWork").addEventListener("click", () => {
        if (rrSel.size) return openPicked();
        const rows = rrGrid ? rrGrid.rows().map(i => rrShown[i]).filter(Boolean) : [];
        if (rows.length) return openInWork(rows);
        notify(t("rr.pickFirst"), "info");
    });
    $("rrRbCols").addEventListener("click", e => { e.stopPropagation(); openCols($("rrRbCols")); });
    $("rrRbHeadings").addEventListener("click", grid(g => g.setHeadings(!g.headings)));
    $("rrRbResetWidths").addEventListener("click", grid(g => g.resetWidths()));
    $("rrRbFreeze").addEventListener("click", grid(g => g.freezeHere()));
    $("rrRbUnfreeze").addEventListener("click", grid(g => g.unfreeze()));
    window.rrPaintViewBtns = st => {
        const g = rrGrid;
        $("rrRbHeadings").setAttribute("aria-pressed", String(!!(st ? st.headings : g && g.headings)));
        $("rrRbUnfreeze").hidden = !(st ? st.frozen : g && g.frozen);
    };

    // Saved views (shared/xl-views.js), on this device ("rr_views").
    const views = window.XLViews && XLViews.create({
        prefix: "rr", key: "rr_views",
        current: rrLayout,
        apply: rrApplyLayout,
        summary: v => {
            const bits = [];
            const n = Array.isArray(v.hidden) ? v.hidden.length : 0;
            if (n) bits.push(tf("grid.views.hiddenN", { n }));
            if (v.sort && v.sort.key) bits.push(`${colLabelOf(v.sort.key)} ${v.sort.dir === 1 ? "▲" : "▼"}`);
            const f = v.grid && v.grid.freeze;
            if (f && (f.cols !== 2 || f.rows)) bits.push("❄");
            return bits;
        },
        t: (k, v) => (v ? tf(k, v) : t(k)),
        toast: (msg, type) => notify(msg, type || "info"),
    });
    window.rrViews = views;
    if (views) $("rrRbViews").addEventListener("click", views.open);
    else { $("rrRbViews").hidden = true; $("rrMenuViews").hidden = true; }

    if (!window.CMRibbon) return;
    // Excel-style icons (ribbon only)
    const XL = {
        rrRbExcel: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
        rrRbFind: '<rect x="2.5" y="3.5" width="12" height="11" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11h12M6.5 3.5v11" stroke="currentColor" opacity=".45"/><circle cx="13" cy="12.5" r="3.3" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M15.4 14.9l2.6 2.6" stroke="var(--rb-xl-blue)" stroke-width="1.9" stroke-linecap="round"/>',
        rrRbClearFilters: '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
        rrRbClearSort: '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
        btnRrRefresh: '<path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.7h-3.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
        btnRrCopy: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M3.5 13.5v-9a1 1 0 0 1 1-1h9" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5"/><path d="M9 10h6M9 13h4" stroke="currentColor" opacity=".55"/>',
        rrRbPickAll: '<rect x="2.5" y="2.5" width="15" height="15" rx="2" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3"/><path d="M6 10.2l2.6 2.6L14.2 7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
        rrRbOpenWork: '<rect x="2.5" y="3.5" width="12" height="14" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 7.5h7M5 10.5h5" stroke="currentColor" opacity=".45"/><path d="M10.5 15.5l1-3.2 5.6-5.6 2.2 2.2-5.6 5.6z" fill="#FFD700" stroke="#8A6D00" stroke-width="1.1" stroke-linejoin="round"/>',
        rrRbCols: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="8" y="3.5" width="4" height="13" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M2.5 7.5h15M2.5 11.5h15" stroke="currentColor" opacity=".55"/>',
        rrRbViews: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="3.5" width="15" height="3.5" rx="1" fill="var(--rb-xl-blue)"/><path d="M2.5 10.5h15M2.5 13.5h15M7.5 7v9.5M12.5 7v9.5" stroke="currentColor" opacity=".55"/>',
        rrRbResetWidths: '<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
        rrRbFreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
        rrRbUnfreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
    };
    Object.entries(XL).forEach(([id, svg]) => {
        const b = $(id);
        if (b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
    });

    CMRibbon.create({
        id: "rrRibbon",
        host: document.querySelector(".page-container"),
        storageKey: "rr_ribbon",
        qatKey: "rr_ribbon_qat",
        qatDefaults: ["btnRrRefresh", "rrRbExcel", "btnRrCopy"],
        qatVersion: "1",
        tabs: [
            { id: "file", key: "ribbon.file", groups: [{ key: "ribbon.gExport", els: () => [$("rrRbExcel"), $("btnRrCopy")] }] },
            { id: "data", key: "ribbon.data", groups: [
                { key: "ribbon.gSortFilter", els: () => [$("rrRbFind"), $("rrRbClearFilters"), $("rrRbClearSort")] },
                { key: "ribbon.gUpdate", els: () => [$("btnRrRefresh")] },
                { key: "rr.rbGWork", els: () => [$("rrRbPickAll"), $("rrRbOpenWork")] },
            ] },
            { id: "view", key: "ribbon.view", groups: [
                { key: "ribbon.gShow", els: () => [$("rrRbCols"), $("rrRbViews"), $("rrRbHeadings")] },
                { key: "grid.gGrid", els: () => [$("rrRbResetWidths"), $("rrRbFreeze"), $("rrRbUnfreeze")] },
            ] },
        ],
        defaultTab: "data",
        search: () => document.querySelector(".oa-rb-line"),
        observe: () => [$("rrRbHeadings"), $("rrRbUnfreeze")],
        onPlace: () => requestAnimationFrame(rrFit),
        tips: {
            rrRbExcel: "arrears.oaTip.excel", rrRbFind: "arrears.oaTip.find", rrRbClearFilters: "arrears.oaTip.clearFilters",
            rrRbClearSort: "arrears.oaTip.clearSort", btnRrRefresh: "arrears.oaTip.refresh", btnRrCopy: "rr.tip.copy",
            rrRbPickAll: "rr.tip.pickAll", rrRbOpenWork: "rr.tip.openWork",
            rrRbCols: "arrears.oaTip.cols", rrRbViews: "arrears.oaTip.views", rrRbHeadings: "arrears.oaTip.headings",
            rrRbResetWidths: "arrears.oaTip.resetWidths", rrRbFreeze: "arrears.oaTip.freeze", rrRbUnfreeze: "arrears.oaTip.unfreeze",
        },
    });
    window.rrPaintViewBtns();
    // The approval list has its own buttons: the ribbon steps aside.
    const pv = $("rrPendingView");
    const sync = () => document.body.classList.toggle("rr-pending-on", !pv.hidden);
    new MutationObserver(sync).observe(pv, { attributes: true, attributeFilter: ["hidden"] });
    sync();
})();

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
    } catch (e) {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.parentNode.removeChild(ta);
        if (!ok) throw e;
    }
}

// ========================================
// COMPONENT LOADER (topbar + bottomnav)
// ========================================
let rrLoaded = 0;
async function loadComponent(id, file) {
    try {
        const useCache = id !== "topbar-container";
        const cached = useCache ? sessionStorage.getItem("comp_" + id) : null;
        if (cached) {
            document.getElementById(id).innerHTML = cached;
        } else {
            const html = await (await fetch(file)).text();
            document.getElementById(id).innerHTML = html;
            if (useCache) sessionStorage.setItem("comp_" + id, html);
        }
        if (id === "topbar-container") {
            initTopbar({ titleKey: "rr.pageTitle", showBack: true, showLogo: false, showProfile: false });
            // Phones: the page's ⋮ goes on the top bar's right.
            const menuWrap = $("rrMenuWrap");
            const topbarRight = document.querySelector("#topbar-container .topbar-right");
            if (menuWrap && topbarRight) topbarRight.insertBefore(menuWrap, topbarRight.firstChild);
            const backBtn = document.getElementById("topbarBackBtn");
            if (backBtn) backBtn.onclick = () => cmNav.back("/CM_Pro/pages/masterdata/work.html");
        }
    } catch (error) {
        console.error(error);
    } finally {
        rrLoaded++;
        if (rrLoaded >= 2) setTimeout(() => { if (typeof hideGlobalSplash === "function") hideGlobalSplash(); }, 300);
    }
}
loadComponent("topbar-container", "/CM_Pro/components/topbar.html");
loadComponent("bottomnav-container", "/CM_Pro/components/bottomnav.html");

function updateOnlineStatus() {
    const banner = document.getElementById("offlineBanner");
    if (banner) banner.style.display = navigator.onLine ? "none" : "block";
}
window.addEventListener("online", updateOnlineStatus);
window.addEventListener("offline", updateOnlineStatus);
updateOnlineStatus();

// Back from the editor: its message (e.g. "submitted n").
try {
    const flash = JSON.parse(sessionStorage.getItem("cm_records_flash_v1") || "null");
    sessionStorage.removeItem("cm_records_flash_v1");
    if (flash && Date.now() - flash.at < 60000 && flash.message) setTimeout(() => notify(flash.message, flash.type || "success"), 400);
} catch (e) {}


load({ opening: true });
// From the "Waiting for Approval" notification: open that list.
if (rrIsAdmin && new URLSearchParams(location.search).get("view") === "pending") loadPending();
