// ========================================
// List Staff (was List Officer) — pages/masterdata/officer.html
// Reads/writes GET /api/creditofficer/list, POST
// /api/creditofficer/upsert, DELETE /api/creditofficer/:officerId.
// Add/Edit/Delete are admin-only — matches the backend's own
// isAdmin() gate, so this is UX convenience, not the real guard.
// ========================================

const t = (key, vars) => window.CMI18n ? CMI18n.t(key, vars) : key;

function notify(message, type = "info") {
    if (typeof showToast === "function") {
        showToast(message, type);
    } else {
        alert(message);
    }
}

const mdLoggedInUser = JSON.parse(
    localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}"
);
const mdIsAdmin = String(mdLoggedInUser.role || "").toLowerCase() === "admin";

let mdOfficers = [];      // full list from the server, unfiltered
let mdEditingId = null;   // officerId currently being edited, or null for "add"
let mdViewMode = localStorage.getItem("md_officer_view") === "list" ? "list" : "card";

function mdEscapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
}

// ========================================
// LOAD
// ========================================
async function mdLoadOfficers() {
    try {
        const data = await API.get("/api/creditofficer/list");
        if (!data.ok) {
            notify(data.message || t("masterdata.officer.loadFailed"), "error");
            return;
        }
        mdOfficers = data.items || [];
        mdRenderSummary();
        mdRenderList();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.officer.networkError"), "error");
    }
}

// ========================================
// LIST STATE — search, filters, sort and the quick-filter tile, kept
// for the session so coming back to the page shows the same list.
// ========================================
const MD_POSITIONS = [
    'Branch Manager "A"', 'Branch Manager "B"', 'Branch Manager "C"',
    'Branch Credit Manager "A"', 'Branch Credit Manager "B"', 'Assistant Branch Credit Manager "A"',
    'Financial Service Relation Manager "A"', 'Financial Service Relation Manager "B"', 'Financial Service Relation Manager "C"',
    "Credit Officer", "Financial Service Relation Officer", "Loan Recovery Officer"
];
const MD_STATE_KEY = "md_officer_state";
const MD_STATE_DEFAULT = { q: "", status: "", position: "", team: "", branch: "", sort: "name_asc", quick: "" };
let mdState = { ...MD_STATE_DEFAULT };
try { mdState = { ...MD_STATE_DEFAULT, ...JSON.parse(sessionStorage.getItem(MD_STATE_KEY) || "{}") }; } catch (e) {}

function mdSaveState() {
    try { sessionStorage.setItem(MD_STATE_KEY, JSON.stringify(mdState)); } catch (e) {}
}

const mdIsStopped = o => (o.branch || "").trim().toLowerCase() === "stop disburse";
const mdPositionRank = o => {
    const i = MD_POSITIONS.indexOf(o.position || "");
    return i < 0 ? MD_POSITIONS.length : i;
};
// Officer IDs are numbers in the sheet ("1461", "13099"): compare as
// numbers so 1461 sorts before 13099.
const mdIdCompare = (a, b) => {
    const x = Number(a.officerId), y = Number(b.officerId);
    if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
    return String(a.officerId || "").localeCompare(String(b.officerId || ""));
};
const mdNameCompare = (a, b) => (a.name || "").localeCompare(b.name || "");

const MD_SORTS = {
    name_asc: { key: "masterdata.officer.sortNameAsc", fn: mdNameCompare },
    name_desc: { key: "masterdata.officer.sortNameDesc", fn: (a, b) => mdNameCompare(b, a) },
    id_asc: { key: "masterdata.officer.sortIdAsc", fn: mdIdCompare },
    id_desc: { key: "masterdata.officer.sortIdDesc", fn: (a, b) => mdIdCompare(b, a) },
    position: { key: "masterdata.officer.sortPosition", fn: (a, b) => mdPositionRank(a) - mdPositionRank(b) || mdNameCompare(a, b) },
    branch: { key: "masterdata.officer.sortBranch", fn: (a, b) => (a.branch || "").localeCompare(b.branch || "") || mdNameCompare(a, b) },
    team: { key: "masterdata.officer.sortTeam", fn: (a, b) => (a.team || "").localeCompare(b.team || "") || mdNameCompare(a, b) }
};

// ========================================
// SUMMARY — counted from each officer's Position, active officers only
// (anyone moved to "Stop Disburse" is left out): Total = active
// officers with a position, CO = "Credit Officer", FSRO = "Financial
// Service Relation Officer". Each tile is also a quick filter.
// ========================================
const MD_QUICK = {
    all: o => (o.position || "").trim() && !mdIsStopped(o),
    co: o => o.position === "Credit Officer" && !mdIsStopped(o),
    fsro: o => o.position === "Financial Service Relation Officer" && !mdIsStopped(o)
};

function mdRenderSummary() {
    document.getElementById("mdSummaryTotal").textContent = mdOfficers.filter(MD_QUICK.all).length;
    document.getElementById("mdSummaryCO").textContent = mdOfficers.filter(MD_QUICK.co).length;
    document.getElementById("mdSummaryFSRO").textContent = mdOfficers.filter(MD_QUICK.fsro).length;
    document.getElementById("mdStTotal").textContent = mdOfficers.filter(MD_QUICK.all).length;
    document.getElementById("mdStCO").textContent = mdOfficers.filter(MD_QUICK.co).length;
    document.getElementById("mdStFSRO").textContent = mdOfficers.filter(MD_QUICK.fsro).length;
    document.querySelectorAll(".md-st-item[data-quick]").forEach(b => b.classList.toggle("active", b.dataset.quick === mdState.quick));
    document.querySelectorAll(".md-summary-tile").forEach(tile => {
        tile.classList.toggle("active", tile.dataset.quick === mdState.quick);
        tile.setAttribute("aria-pressed", tile.dataset.quick === mdState.quick ? "true" : "false");
    });
}

// ========================================
// SEARCH + FILTER + SORT
// ========================================
function mdNormalize(text) {
    return String(text == null ? "" : text).toLowerCase().replace(/\s+/g, " ").trim();
}

// Computers: a column header / the right-click menu sorts by any column,
// either way ("col:<key>:<1|-1>"); the sort sheet's choices stay as they are.
function mdColSort(sort) {
    const m = /^col:(\w+):(-?1)$/.exec(sort || "");
    if (!m) return null;
    const key = m[1], dir = Number(m[2]);
    const fn = key === "officerId" ? (a, b) => dir * mdIdCompare(a, b)
        : key === "position" ? (a, b) => dir * (mdPositionRank(a) - mdPositionRank(b)) || mdNameCompare(a, b)
        : (a, b) => dir * String(a[key] || "").localeCompare(String(b[key] || "")) || mdNameCompare(a, b);
    return { key, dir, fn };
}

function mdFilteredOfficers(skipBranch) {
    const words = mdNormalize(mdState.q).split(" ").filter(Boolean);
    const quick = MD_QUICK[mdState.quick];
    const list = mdOfficers.filter(o => {
        if (quick && !quick(o)) return false;
        if (mdState.status === "active" && mdIsStopped(o)) return false;
        if (mdState.status === "stop" && !mdIsStopped(o)) return false;
        if (mdState.position === "__none__" ? (o.position || "") : (mdState.position && o.position !== mdState.position)) return false;
        if (mdState.team === "__blank__" ? (o.team || "") : (mdState.team && o.team !== mdState.team)) return false;
        if (!skipBranch && mdState.branch && o.branch !== mdState.branch) return false;
        if (words.length) {
            // Every word must appear somewhere: "sok 9027" finds Sok Dara (9027).
            const hay = mdNormalize(`${o.officerId} ${o.name} ${o.nameKh || ""} ${o.position || ""} ${o.phone || ""} ${o.team || ""} ${o.branch || ""}`);
            const digits = hay.replace(/[\s-]/g, "");
            if (!words.every(w => hay.includes(w) || digits.includes(w.replace(/[\s-]/g, "")))) return false;
        }
        return true;
    });
    if (skipBranch) return list;
    const cs = mdColSort(mdState.sort);
    return list.sort(cs ? cs.fn : (MD_SORTS[mdState.sort] || MD_SORTS.name_asc).fn);
}

function mdActiveFilters() {
    const out = [];
    if (mdState.quick) out.push({ field: "quick", label: t(`masterdata.officer.summary${{ all: "Total", co: "CO", fsro: "FSRO" }[mdState.quick]}`) });
    if (mdState.status) out.push({ field: "status", label: t(mdState.status === "active" ? "masterdata.officer.statusActive" : "masterdata.officer.statusStop") });
    if (mdState.position) out.push({ field: "position", label: mdState.position === "__none__" ? t("masterdata.officer.noPosition") : mdState.position });
    if (mdState.team) out.push({ field: "team", label: `${t("masterdata.officer.colTeam")}: ${mdState.team === "__blank__" ? t("masterdata.officer.blank") : mdState.team}` });
    if (mdState.branch) out.push({ field: "branch", label: mdState.branch });
    return out;
}

function mdRenderToolbar(shown) {
    const filters = mdActiveFilters();
    const sheetCount = filters.filter(f => f.field !== "quick").length;
    const countEl = document.getElementById("mdFilterCount");
    countEl.hidden = !sheetCount;
    countEl.textContent = sheetCount;
    document.getElementById("mdFilterBtn").classList.toggle("on", sheetCount > 0);
    const cs = mdColSort(mdState.sort);
    const csCol = cs && MD_TABLE_COLS.find(c => c.key === cs.key);
    document.getElementById("mdSortLabel").textContent = csCol
        ? `${t(csCol.label)} ${cs.dir > 0 ? "▲" : "▼"}`
        : t((MD_SORTS[mdState.sort] || MD_SORTS.name_asc).key);

    document.getElementById("mdChips").innerHTML = filters.map(f => `
        <button type="button" class="md-chip" data-field="${f.field}">
            <span>${mdEscapeHtml(f.label)}</span><span class="md-chip-x" aria-hidden="true">&times;</span>
        </button>`).join("");

    document.getElementById("mdResultCount").textContent =
        t("masterdata.officer.resultCount", { shown, total: mdOfficers.length });
    document.getElementById("mdClearFilterBtn").hidden = !(filters.length || mdState.q);
    mdRenderQuick();
}

// Phones (owner 17/12/2026): one chip per branch under the search, with
// its officers counted under the other filters; Stop Disburse last.
const mdBranchOrder = (a, b) => (a.toLowerCase() === "stop disburse") - (b.toLowerCase() === "stop disburse") || a.localeCompare(b);
function mdRenderQuick() {
    const box = document.getElementById("mdQuick");
    if (!box) return;
    const counts = new Map();
    for (const o of mdFilteredOfficers(true)) {
        const b = (o.branch || "").trim();
        if (b) counts.set(b, (counts.get(b) || 0) + 1);
    }
    const all = [...counts.values()].reduce((a, b) => a + b, 0);
    const chip = (value, label, n) => `<button type="button" class="md-q-chip${mdState.branch === value ? " on" : ""}${value.toLowerCase() === "stop disburse" ? " md-q-stop" : ""}" data-q-branch="${mdEscapeHtml(value)}" aria-pressed="${mdState.branch === value}">${mdEscapeHtml(label)} <b>${n}</b></button>`;
    box.hidden = counts.size < 2 && !mdState.branch;
    box.innerHTML = chip("", t("masterdata.officer.quickAll"), all) +
        [...counts.keys()].sort(mdBranchOrder).map(b => chip(b, b, counts.get(b))).join("");
}

// ========================================
// RENDER LIST
// ========================================
function mdRenderList() {
    const list = document.getElementById("mdList");
    const rows = mdFilteredOfficers();
    mdRenderToolbar(rows.length);
    mdRenderSummary();
    document.getElementById("mdStShown").textContent = `${rows.length} / ${mdOfficers.length}`;
    const pc = mdIsPc();
    document.getElementById("mdGridWrap").hidden = !pc || !rows.length;
    list.hidden = pc && rows.length > 0;

    if (!rows.length) {
        list.innerHTML = `
            <div class="md-empty">
                <div class="md-empty-ico" aria-hidden="true">🔍</div>
                <div>${t("masterdata.officer.noData")}</div>
                ${mdActiveFilters().length || mdState.q ? `<button type="button" class="md-link-btn" data-clear-all>${t("masterdata.officer.clearAll")}</button>` : ""}
            </div>`;
        return;
    }

    if (pc) {
        list.innerHTML = "";
        mdRenderGrid(rows);
    } else if (mdViewMode === "list") {
        mdRenderTable(list, rows);
    } else {
        mdRenderCards(list, rows);
    }
}

// Marks the search words inside already-escaped text.
function mdHighlight(text) {
    const safe = mdEscapeHtml(text);
    const words = mdNormalize(mdState.q).split(" ").filter(w => w.length >= 2);
    if (!words.length || !safe) return safe;
    const rx = new RegExp(`(${words.map(w => mdEscapeHtml(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
    return safe.replace(rx, "<mark>$1</mark>");
}

function mdInitials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    return ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

// A Manager position (Branch / Branch Credit / FSR Manager …) holds no
// loans, so it has no Team: the field is hidden and saved blank.
const mdIsManager = position => /Manager/.test(position || "");

// Position group drives the avatar / badge colour.
function mdPositionGroup(position) {
    if (!position) return "none";
    if (/Manager/.test(position)) return "mgr";
    if (position === "Credit Officer") return "co";
    if (position === "Financial Service Relation Officer") return "fsro";
    return "other";
}

function mdPhoneLinks(phone) {
    const raw = String(phone || "").trim();
    if (!raw || raw === "/" || raw === "-") return `<span class="md-muted">-</span>`;
    return raw.split(/[\/,;]+/).map(p => p.trim()).filter(Boolean).map(p => {
        const tel = p.replace(/[^\d+]/g, "");
        return tel.length >= 6
            ? `<a class="md-phone" href="tel:${tel}">${mdHighlight(p)}</a>`
            : `<span>${mdHighlight(p)}</span>`;
    }).join(" ");
}

function mdActionButtons() {
    if (!mdIsAdmin) return "";
    return `
        <div class="md-row-actions">
            <button type="button" class="md-icon-btn md-edit-btn" aria-label="${t("masterdata.officer.editBtn")}"><span class="ui-ico ui-ico-edit" aria-hidden="true"></span></button>
            <button type="button" class="md-icon-btn md-danger md-delete-btn" aria-label="${t("masterdata.officer.deleteBtn")}"><span class="ui-ico ui-ico-trash" aria-hidden="true"></span></button>
        </div>`;
}

// Card view (owner 17/12/2026): grouped by branch (Stop Disburse last),
// each with a header that stays under the topbar; the sort orders
// the officers inside each branch.
function mdRenderCards(list, rows) {
    const groups = new Map();
    for (const o of rows) {
        const b = (o.branch || "").trim() || "-";
        if (!groups.has(b)) groups.set(b, []);
        groups.get(b).push(o);
    }
    const keys = [...groups.keys()].sort((a, b) => (a === "-") - (b === "-") || mdBranchOrder(a, b));
    list.innerHTML = keys.map(b => `
        <div class="md-group${b.toLowerCase() === "stop disburse" ? " md-group-stop" : ""}">
            <span class="md-group-name">${b === "-" ? "-" : mdHighlight(b)}</span>
            <span class="md-group-meta">${t("masterdata.officer.groupMeta", { n: groups.get(b).length })}</span>
        </div>` + mdCardsHtml(groups.get(b))).join("");
}

function mdCardsHtml(rows) {
    return rows.map(o => {
        const stopped = mdIsStopped(o);
        const group = mdPositionGroup(o.position);
        return `
        <div class="md-row-card${stopped ? " md-stopped" : ""}" data-id="${mdEscapeHtml(o.officerId)}">
            <div class="md-row-top">
                <div class="md-avatar md-pos-${group}" aria-hidden="true">${mdEscapeHtml(mdInitials(o.name))}</div>
                <div class="md-row-main">
                    <div class="md-row-name">${mdHighlight(o.name) || "-"}</div>
                    ${o.nameKh ? `<div class="md-row-kh">${mdHighlight(o.nameKh)}</div>` : ""}
                    <div class="md-row-badges">
                        <span class="md-id-badge">ID ${mdHighlight(o.officerId) || "-"}</span>
                        ${o.position
                            ? `<span class="md-pos-badge md-pos-${group}">${mdHighlight(o.position)}</span>`
                            : `<span class="md-pos-badge md-pos-none">${t("masterdata.officer.noPosition")}</span>`}
                    </div>
                </div>
                ${mdActionButtons()}
            </div>
            <div class="md-row-meta">
                <span class="md-meta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V8l8-5 8 5v13M9 21v-6h6v6"/></svg><span class="md-meta-k">${t("masterdata.officer.colBranch")}</span><span class="md-meta-v">${stopped
                    ? `<span class="md-stop-badge">Stop Disburse</span>`
                    : (mdHighlight(o.branch) || "-")}</span></span>
                <span class="md-meta"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg><span class="md-meta-k">${t("masterdata.officer.colTeam")}</span><span class="md-meta-v">${mdIsManager(o.position) ? "-" : (mdHighlight(o.team) || "-")}</span></span>
                <span class="md-meta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2"/></svg><span class="md-meta-v">${mdPhoneLinks(o.phone)}</span></span>
            </div>
        </div>`;
    }).join("");
}

const MD_TABLE_COLS = [
    { key: "officerId", label: "masterdata.officer.colId", sort: "id" },
    { key: "name", label: "masterdata.officer.colName", sort: "name" },
    { key: "nameKh", label: "masterdata.officer.colNameKh" },
    { key: "position", label: "masterdata.officer.colPosition", sort: "position" },
    { key: "phone", label: "masterdata.officer.colPhone" },
    { key: "team", label: "masterdata.officer.colTeam", sort: "team" },
    { key: "branch", label: "masterdata.officer.colBranch", sort: "branch" }
];

function mdRenderTable(list, rows) {
    const arrow = col => {
        if (!col.sort) return "";
        if (mdState.sort === `${col.sort}_asc` || mdState.sort === col.sort) return " ▲";
        if (mdState.sort === `${col.sort}_desc`) return " ▼";
        return "";
    };
    const bodyRows = rows.map(o => `
        <tr data-id="${mdEscapeHtml(o.officerId)}"${mdIsStopped(o) ? ' class="md-stopped"' : ""}>
            <td>${mdHighlight(o.officerId) || "-"}</td>
            <td class="md-td-strong">${mdHighlight(o.name) || "-"}</td>
            <td>${mdHighlight(o.nameKh) || "-"}</td>
            <td>${o.position ? `<span class="md-pos-badge md-pos-${mdPositionGroup(o.position)}">${mdHighlight(o.position)}</span>` : "-"}</td>
            <td>${mdPhoneLinks(o.phone)}</td>
            <td>${mdIsManager(o.position) ? "-" : (mdHighlight(o.team) || "-")}</td>
            <td>${mdIsStopped(o) ? `<span class="md-stop-badge">Stop Disburse</span>` : (mdHighlight(o.branch) || "-")}</td>
            ${mdIsAdmin ? `<td>${mdActionButtons().replace("md-row-actions", "md-table-actions")}</td>` : ""}
        </tr>
    `).join("");

    list.innerHTML = `
        <div class="md-table-wrap">
        <table class="md-table">
        <thead>
        <tr>
            ${MD_TABLE_COLS.map(c => c.sort
                ? `<th><button type="button" class="md-th-sort" data-sort="${c.sort}">${t(c.label)}${arrow(c)}</button></th>`
                : `<th>${t(c.label)}</th>`).join("")}
            ${mdIsAdmin ? `<th>${t("masterdata.officer.colActions")}</th>` : ""}
        </tr>
        </thead>
        <tbody>${bodyRows}</tbody>
        </table>
        </div>
    `;
}

// Tapping a table header: name / ID toggle A-Z ↔ Z-A; position, team
// and branch sort one way (their natural order).
function mdSortByColumn(col) {
    if (col === "name" || col === "id") {
        mdState.sort = mdState.sort === `${col}_asc` ? `${col}_desc` : `${col}_asc`;
    } else {
        mdState.sort = col;
    }
    mdSaveState();
    mdRenderList();
}

// ========================================
// FILTER / SORT SHEETS
// ========================================
function mdOpenSheet(id) {
    const el = document.getElementById(id);
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add("show"));
}

function mdCloseSheet(id) {
    const el = document.getElementById(id);
    el.classList.remove("show");
    setTimeout(() => { el.hidden = true; }, 180);
}

function mdUniqueValues(field) {
    return [...new Set(mdOfficers.map(o => (o[field] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function mdFillSelect(id, allKey, values, current, extra = []) {
    const sel = document.getElementById(id);
    sel.innerHTML = `<option value="">${t(allKey)}</option>` +
        values.map(v => `<option value="${mdEscapeHtml(v)}">${mdEscapeHtml(v)}</option>`).join("") +
        extra.map(([v, label]) => `<option value="${v}">${mdEscapeHtml(label)}</option>`).join("");
    sel.value = current || "";
}

let mdSheetStatus = "";

function mdSetSegStatus(value) {
    mdSheetStatus = value;
    document.querySelectorAll("#mdFilterStatus button").forEach(b => b.classList.toggle("on", b.dataset.value === value));
}

function mdOpenFilterSheet() {
    mdSetSegStatus(mdState.status);
    mdFillSelect("mdFilterPosition", "masterdata.officer.allPositions", MD_POSITIONS, mdState.position, [["__none__", t("masterdata.officer.noPosition")]]);
    mdFillSelect("mdFilterTeam", "masterdata.officer.allTeams", mdUniqueValues("team"), mdState.team, [["__blank__", t("masterdata.officer.blank")]]);
    mdFillSelect("mdFilterBranch", "masterdata.officer.allBranches", mdUniqueValues("branch"), mdState.branch);
    mdOpenSheet("mdFilterSheet");
}

function mdApplyFilterSheet() {
    mdState.status = mdSheetStatus;
    mdState.position = document.getElementById("mdFilterPosition").value;
    mdState.team = document.getElementById("mdFilterTeam").value;
    mdState.branch = document.getElementById("mdFilterBranch").value;
    mdSaveState();
    mdCloseSheet("mdFilterSheet");
    mdRenderList();
}

function mdOpenSortSheet() {
    document.getElementById("mdSortList").innerHTML = Object.entries(MD_SORTS).map(([value, s]) => `
        <button type="button" class="md-sort-opt${value === mdState.sort ? " on" : ""}" data-sort-value="${value}">
            <span>${t(s.key)}</span><span class="md-sort-check" aria-hidden="true">${value === mdState.sort ? "✓" : ""}</span>
        </button>`).join("");
    mdOpenSheet("mdSortSheet");
}

function mdClearAll() {
    const sort = mdState.sort;
    mdState = { ...MD_STATE_DEFAULT, sort };
    document.getElementById("mdSearchInput").value = "";
    mdUpdateSearchClearVisibility();
    mdSaveState();
    mdRenderList();
}

// ========================================
// EXPORT — the list exactly as filtered and sorted on screen.
// SheetJS / html2canvas / jsPDF are loaded only when first used.
// ========================================
const MD_LIBS = {
    xlsx: "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
    html2canvas: "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
    jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"
};
const mdLibPromises = {};

function mdLoadLib(name) {
    if (!mdLibPromises[name]) {
        mdLibPromises[name] = new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = MD_LIBS[name];
            s.onload = resolve;
            s.onerror = () => { delete mdLibPromises[name]; reject(new Error(`${name} failed to load`)); };
            document.head.appendChild(s);
        });
    }
    return mdLibPromises[name];
}

function mdExportStamp() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

function mdExportRows(list) {
    return (Array.isArray(list) ? list : mdFilteredOfficers()).map((o, i) => ({
        no: i + 1,
        officerId: o.officerId || "",
        name: o.name || "",
        nameKh: o.nameKh || "",
        position: o.position || "",
        phone: o.phone || "",
        team: o.team || "",
        branch: o.branch || ""
    }));
}

function mdExportHeaders() {
    return ["No.", t("masterdata.officer.colId"), t("masterdata.officer.colName"), t("masterdata.officer.colNameKh"),
        t("masterdata.officer.colPosition"), t("masterdata.officer.colPhone"), t("masterdata.officer.colTeam"), t("masterdata.officer.colBranch")];
}

async function mdExportExcel(list) {
    mdCloseMenu();
    const rows = mdExportRows(list);
    if (!rows.length) return notify(t("masterdata.officer.nothingToExport"), "warning");
    try {
        if (typeof showAppLoading === "function") showAppLoading(t("masterdata.officer.exporting"));
        await mdLoadLib("xlsx");
        const aoa = [mdExportHeaders(), ...rows.map(r => [r.no, r.officerId, r.name, r.nameKh, r.position, r.phone, r.team, r.branch])];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws["!cols"] = [{ wch: 5 }, { wch: 11 }, { wch: 24 }, { wch: 22 }, { wch: 34 }, { wch: 22 }, { wch: 18 }, { wch: 14 }];
        ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: 7 } }) };
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Officers");
        XLSX.writeFile(wb, `ListOfficer_${mdExportStamp()}.xlsx`);
    } catch (e) {
        console.error("[officer export excel]", e);
        notify(t("masterdata.officer.exportFailed"), "error");
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

// Builds an off-screen, always-light A4 table (so Khmer names render
// with the app font — jsPDF's own text can't shape Khmer), snapshots it
// with html2canvas and slices it into pages at row boundaries.
async function mdExportPdf() {
    mdCloseMenu();
    const rows = mdExportRows();
    if (!rows.length) return notify(t("masterdata.officer.nothingToExport"), "warning");

    const filters = mdActiveFilters().map(f => f.label);
    if (mdState.q) filters.unshift(`"${mdState.q}"`);
    const holder = document.createElement("div");
    holder.className = "md-print";
    holder.innerHTML = `
        <div class="md-print-head">
            <div class="md-print-title">${mdEscapeHtml(t("masterdata.officer.title"))}</div>
            <div class="md-print-sub">${mdEscapeHtml(new Date().toLocaleString())} · ${mdEscapeHtml(t("masterdata.officer.resultCount", { shown: rows.length, total: mdOfficers.length }))}${filters.length ? ` · ${mdEscapeHtml(filters.join(", "))}` : ""}</div>
        </div>
        <table class="md-print-table">
            <thead><tr>${mdExportHeaders().map(h => `<th>${mdEscapeHtml(h)}</th>`).join("")}</tr></thead>
            <tbody>${rows.map(r => `<tr>${[r.no, r.officerId, r.name, r.nameKh, r.position, r.phone, r.team, r.branch].map(v => `<td>${mdEscapeHtml(v)}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>`;
    document.body.appendChild(holder);

    try {
        if (typeof showAppLoading === "function") showAppLoading(t("masterdata.officer.generatingPdf"));
        await Promise.all([mdLoadLib("html2canvas"), mdLoadLib("jspdf")]);
        if (document.fonts && document.fonts.ready) await document.fonts.ready;

        const SCALE = 2;
        const full = await html2canvas(holder, { scale: SCALE, backgroundColor: "#ffffff" });
        const thead = holder.querySelector("thead");
        const headCanvas = await html2canvas(thead, { scale: SCALE, backgroundColor: "#ffffff" });
        const hRect = holder.getBoundingClientRect();
        const bounds = [...holder.querySelectorAll("tbody tr")].map(tr => (tr.getBoundingClientRect().bottom - hRect.top) * SCALE);

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const pageW = 297, pageH = 210, margin = 8;
        const usableW = pageW - margin * 2, usableH = pageH - margin * 2;
        const sliceH = full.width * (usableH / usableW);
        const headH = headCanvas.height;

        let start = 0, first = true, page = 0;
        while (start < full.height - 2) {
            const avail = first ? sliceH : sliceH - headH;
            const end = start + avail;
            let cut = end;
            for (const b of bounds) if (b > start && b <= end) cut = b;
            if (cut <= start) cut = Math.min(end, full.height);
            cut = Math.min(cut, full.height);

            const canvas = document.createElement("canvas");
            canvas.width = full.width;
            canvas.height = (cut - start) + (first ? 0 : headH);
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            let y = 0;
            if (!first) { ctx.drawImage(headCanvas, 0, 0); y = headH; }
            ctx.drawImage(full, 0, start, full.width, cut - start, 0, y, full.width, cut - start);

            if (page > 0) pdf.addPage();
            pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", margin, margin, usableW, usableW * (canvas.height / canvas.width));
            pdf.setFontSize(8);
            pdf.setTextColor(140);
            pdf.text(String(page + 1), pageW - margin, pageH - 3, { align: "right" });

            start = cut;
            first = false;
            page++;
        }
        pdf.save(`ListOfficer_${mdExportStamp()}.pdf`);
    } catch (e) {
        console.error("[officer export pdf]", e);
        notify(t("masterdata.officer.exportFailed"), "error");
    } finally {
        holder.remove();
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

// ⋮ menu
function mdCloseMenu() {
    document.getElementById("mdMenu").classList.remove("show");
    document.getElementById("mdMenuBtn").setAttribute("aria-expanded", "false");
}

// ========================================
// ADD / EDIT DIALOG
// ========================================
function mdOpenDialog(officer) {
    mdEditingId = officer ? officer.officerId : null;
    document.getElementById("mdDialogTitle").textContent =
        officer ? t("masterdata.officer.modalEditTitle") : t("masterdata.officer.modalAddTitle");

    document.getElementById("mdFieldId").value = officer ? officer.officerId : "";
    document.getElementById("mdFieldId").disabled = !!officer;
    document.getElementById("mdFieldName").value = officer ? officer.name : "";
    document.getElementById("mdFieldNameKh").value = officer ? (officer.nameKh || "") : "";
    document.getElementById("mdFieldPosition").value = officer ? (officer.position || "") : "";
    document.getElementById("mdFieldPhone").value = officer ? (officer.phone || "") : "";
    document.getElementById("mdFieldTeam").value = officer ? (officer.team || "") : "";
    document.getElementById("mdFieldBranch").value = officer ? (officer.branch || "") : "";
    mdSyncTeamField();

    document.getElementById("mdOfficerDialog").classList.add("show");
}

function mdSyncTeamField() {
    const mgr = mdIsManager(document.getElementById("mdFieldPosition").value);
    document.getElementById("mdTeamWrap").hidden = mgr;
    document.getElementById("mdTeamMgrNote").hidden = !mgr;
}

function mdCloseDialog() {
    document.getElementById("mdOfficerDialog").classList.remove("show");
    mdEditingId = null;
}

async function mdSaveOfficer() {
    const officerId = document.getElementById("mdFieldId").value.trim();
    const name = document.getElementById("mdFieldName").value.trim();
    const nameKh = document.getElementById("mdFieldNameKh").value.trim();
    const position = document.getElementById("mdFieldPosition").value;
    const phone = document.getElementById("mdFieldPhone").value.trim();
    const team = mdIsManager(position) ? "" : document.getElementById("mdFieldTeam").value;
    const branch = document.getElementById("mdFieldBranch").value;

    if (!officerId) return notify(t("masterdata.officer.idRequired"), "warning");
    if (!name) return notify(t("masterdata.officer.nameRequired"), "warning");

    try {
        const data = await API.post("/api/creditofficer/upsert", { officerId, name, nameKh, position, phone, team, branch });
        if (!data.ok) {
            notify(data.message || t("masterdata.officer.saveFailed"), "error");
            return;
        }
        notify(t("masterdata.officer.saveSuccess"), "success");
        mdCloseDialog();
        mdLoadOfficers();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.officer.networkError"), "error");
    }
}

// ========================================
// DELETE DIALOG
// ========================================
let mdDeletingId = null;

function mdOpenDeleteDialog(officer) {
    mdDeletingId = officer.officerId;
    document.getElementById("mdDeleteBody").textContent =
        t("masterdata.officer.deleteConfirmBody", { name: officer.name || officer.officerId });
    document.getElementById("mdDeleteDialog").classList.add("show");
}

function mdCloseDeleteDialog() {
    document.getElementById("mdDeleteDialog").classList.remove("show");
    mdDeletingId = null;
}

async function mdConfirmDelete() {
    if (!mdDeletingId) return;
    try {
        const res = await fetch(`${API.BASE_URL}/api/creditofficer/${encodeURIComponent(mdDeletingId)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${API.getToken()}` }
        });
        const data = await res.json();
        if (!data.ok) {
            notify(data.message || t("masterdata.officer.deleteFailed"), "error");
            return;
        }
        notify(t("masterdata.officer.deleteSuccess"), "success");
        mdCloseDeleteDialog();
        mdLoadOfficers();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.officer.networkError"), "error");
    }
}

// ========================================
// EVENTS
// ========================================
const mdSearchInput = document.getElementById("mdSearchInput");
const mdSearchClearBtn = document.getElementById("mdSearchClear");

function mdUpdateSearchClearVisibility() {
    mdSearchClearBtn.hidden = !mdSearchInput.value;
}

let mdSearchTimer = null;
mdSearchInput.value = mdState.q;
mdUpdateSearchClearVisibility();
mdSearchInput.addEventListener("input", () => {
    mdUpdateSearchClearVisibility();
    clearTimeout(mdSearchTimer);
    mdSearchTimer = setTimeout(() => {
        mdState.q = mdSearchInput.value;
        mdSaveState();
        mdRenderList();
    }, 120);
});
mdSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") mdSearchInput.blur();
});
mdSearchClearBtn.addEventListener("click", () => {
    mdSearchInput.value = "";
    mdState.q = "";
    mdSaveState();
    mdUpdateSearchClearVisibility();
    mdRenderList();
    mdSearchInput.focus();
});

document.getElementById("mdSummaryRow").addEventListener("click", (e) => {
    const tile = e.target.closest(".md-summary-tile");
    if (!tile) return;
    mdState.quick = mdState.quick === tile.dataset.quick ? "" : tile.dataset.quick;
    mdSaveState();
    mdRenderList();
});

document.getElementById("mdChips").addEventListener("click", (e) => {
    const chip = e.target.closest(".md-chip");
    if (!chip) return;
    mdState[chip.dataset.field] = "";
    mdSaveState();
    mdRenderList();
});
document.getElementById("mdClearFilterBtn").addEventListener("click", mdClearAll);

document.getElementById("mdFilterBtn").addEventListener("click", mdOpenFilterSheet);
document.getElementById("mdSortBtn").addEventListener("click", mdOpenSortSheet);
document.getElementById("mdFilterStatus").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-value]");
    if (b) mdSetSegStatus(b.dataset.value);
});
document.getElementById("mdFilterApply").addEventListener("click", mdApplyFilterSheet);
document.getElementById("mdFilterReset").addEventListener("click", () => {
    mdSetSegStatus("");
    ["mdFilterPosition", "mdFilterTeam", "mdFilterBranch"].forEach(id => { document.getElementById(id).value = ""; });
});
document.getElementById("mdSortList").addEventListener("click", (e) => {
    const opt = e.target.closest("[data-sort-value]");
    if (!opt) return;
    mdState.sort = opt.dataset.sortValue;
    mdSaveState();
    mdCloseSheet("mdSortSheet");
    mdRenderList();
});
["mdFilterSheet", "mdSortSheet"].forEach(id => {
    document.getElementById(id).addEventListener("click", (e) => {
        if (e.target.id === id || e.target.closest("[data-close]")) mdCloseSheet(id);
    });
});
document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    mdCloseMenu();
    ["mdFilterSheet", "mdSortSheet"].forEach(id => { if (!document.getElementById(id).hidden) mdCloseSheet(id); });
});

// ⋮ menu
document.getElementById("mdMenuBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const menu = document.getElementById("mdMenu");
    const open = !menu.classList.contains("show");
    menu.classList.toggle("show", open);
    e.currentTarget.setAttribute("aria-expanded", open ? "true" : "false");
});
document.addEventListener("click", (e) => {
    if (!e.target.closest("#mdMenuWrap")) mdCloseMenu();
});
document.getElementById("mdExportExcel").addEventListener("click", mdExportExcel);
document.getElementById("mdExportPdf").addEventListener("click", mdExportPdf);

function mdApplyViewModeButtons() {
    document.getElementById("mdViewCardBtn").classList.toggle("active", mdViewMode === "card");
    document.getElementById("mdViewListBtn").classList.toggle("active", mdViewMode === "list");
}
function mdSetViewMode(mode) {
    mdViewMode = mode;
    localStorage.setItem("md_officer_view", mode);
    mdApplyViewModeButtons();
    mdRenderList();
}
document.getElementById("mdViewCardBtn").addEventListener("click", () => mdSetViewMode("card"));
document.getElementById("mdViewListBtn").addEventListener("click", () => mdSetViewMode("list"));
mdApplyViewModeButtons();

document.getElementById("btnMdAdd").addEventListener("click", () => mdOpenDialog(null));
document.getElementById("btnMdSave").addEventListener("click", mdSaveOfficer);
document.getElementById("btnMdCancel").addEventListener("click", mdCloseDialog);
document.getElementById("mdOfficerDialog").addEventListener("click", (e) => {
    if (e.target.id === "mdOfficerDialog") mdCloseDialog();
});

document.getElementById("btnMdConfirmDelete").addEventListener("click", mdConfirmDelete);
document.getElementById("btnMdCancelDelete").addEventListener("click", mdCloseDeleteDialog);
document.getElementById("mdDeleteDialog").addEventListener("click", (e) => {
    if (e.target.id === "mdDeleteDialog") mdCloseDeleteDialog();
});

// Event delegation for row edit/delete buttons (rows are re-rendered
// wholesale on every search/filter, so binding once here instead of
// per-row avoids rebinding listeners after every render). Matches
// both the card view's .md-row-card divs and the table view's <tr>s.
document.getElementById("mdList").addEventListener("click", (e) => {
    if (e.target.closest("[data-clear-all]")) return mdClearAll();
    const th = e.target.closest(".md-th-sort");
    if (th) return mdSortByColumn(th.dataset.sort);
    const card = e.target.closest("[data-id]");
    if (!card) return;
    const officerId = card.dataset.id;
    const officer = mdOfficers.find(o => o.officerId === officerId);
    if (!officer) return;

    if (e.target.closest(".md-edit-btn")) {
        mdOpenDialog(officer);
    } else if (e.target.closest(".md-delete-btn")) {
        mdOpenDeleteDialog(officer);
    } else if (!mdIsPc() && !e.target.closest("button, a")) {
        mdOpenDetail(officer);
    }
});

// ========================================
// PHONES — a tap on an officer opens the details (owner 17/12/2026):
// call / copy the phone, Edit / Delete for admins (the cards are
// smaller without them).
// ========================================
let mdDetailId = null;
function mdOpenDetail(officer) {
    mdDetailId = officer.officerId;
    document.getElementById("mdDetailTitle").textContent = officer.name || "-";
    const row = (k, v, raw) => `<div class="md-drow"><span class="md-dk">${mdEscapeHtml(t(k))}</span><span class="md-dv">${raw ? v : mdEscapeHtml(v || "-")}</span></div>`;
    const phones = String(officer.phone || "").split(/[\/,;]+/).map(p => p.trim()).filter(p => p.replace(/[^\d]/g, "").length >= 6);
    const phoneBtns = phones.map(p => {
        const tel = p.replace(/[^\d+]/g, "");
        return `<div class="md-dphone"><a class="md-dcall" href="tel:${tel}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2"/></svg><span>${mdEscapeHtml(p)}</span></a><button type="button" class="md-dcopy" data-copy="${mdEscapeHtml(p)}">${mdEscapeHtml(t("masterdata.officer.copy"))}</button></div>`;
    }).join("");
    document.getElementById("mdDetailBody").innerHTML =
        row("masterdata.officer.colId", officer.officerId) +
        row("masterdata.officer.colName", officer.name) +
        row("masterdata.officer.colNameKh", officer.nameKh) +
        row("masterdata.officer.colPosition", officer.position ? `<span class="md-pos-badge md-pos-${mdPositionGroup(officer.position)}">${mdEscapeHtml(officer.position)}</span>` : "-", true) +
        row("masterdata.officer.colTeam", mdIsManager(officer.position) ? "" : officer.team) +
        row("masterdata.officer.colBranch", mdIsStopped(officer) ? `<span class="md-stop-badge">Stop Disburse</span>` : mdEscapeHtml(officer.branch || "-"), true) +
        (phoneBtns ? `<div class="md-dphones">${phoneBtns}</div>` : row("masterdata.officer.colPhone", officer.phone));
    document.getElementById("mdDetailBtns").hidden = !mdIsAdmin;
    mdOpenSheet("mdDetailSheet");
}
function mdDetailOfficer() { return mdOfficers.find(o => o.officerId === mdDetailId); }
document.getElementById("mdDetailSheet").addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-copy]");
    if (copy) {
        try { await navigator.clipboard.writeText(copy.dataset.copy); notify(t("masterdata.officer.copied"), "success"); }
        catch (_) { notify(copy.dataset.copy, "info"); }
        return;
    }
    if (e.target.id === "mdDetailSheet" || e.target.closest("[data-close]")) mdCloseSheet("mdDetailSheet");
});
document.getElementById("mdDetailEdit").addEventListener("click", () => {
    const o = mdDetailOfficer();
    mdCloseSheet("mdDetailSheet");
    if (o) mdOpenDialog(o);
});
document.getElementById("mdDetailDelete").addEventListener("click", () => {
    const o = mdDetailOfficer();
    mdCloseSheet("mdDetailSheet");
    if (o) mdOpenDeleteDialog(o);
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.getElementById("mdDetailSheet").hidden) mdCloseSheet("mdDetailSheet");
});
document.getElementById("mdQuick").addEventListener("click", (e) => {
    const b = e.target.closest("[data-q-branch]");
    if (!b || mdState.branch === b.dataset.qBranch) return;
    mdState.branch = b.dataset.qBranch;
    mdSaveState();
    mdRenderList();
});
// the status bar's Total / CO / FSRO: the same quick filters as the tiles
document.getElementById("mdStatus").addEventListener("click", (e) => {
    const b = e.target.closest(".md-st-item[data-quick]");
    if (!b) return;
    mdState.quick = mdState.quick === b.dataset.quick ? "" : b.dataset.quick;
    mdSaveState();
    mdRenderList();
});

// ========================================
// COMPUTERS — like the other pages (owner 17/12/2026): the ribbon
// (shared/ribbon.js), the table like Excel (shared/xl-grid.js) filling
// the screen down to the status bar (the figures of what is shown).
// ========================================
function mdIsPc() { return document.body.classList.contains("cm-rb-on"); }

const MD_GRID_COLS = [["_no", "number", "masterdata.officer.colNo"]].concat(
    MD_TABLE_COLS.map(c => [c.key, "text", c.label]));
let mdGrid = null;
let mdGridRows = [];

function mdGridText(o, key) {
    if (key === "team" && mdIsManager(o.position)) return "";
    return o[key] || "";
}
// a cell as shown (the position / Stop Disburse badges, phone links)
function mdGridCell(o, key) {
    if (key === "position") return o.position ? `<span class="md-pos-badge md-pos-${mdPositionGroup(o.position)}">${mdHighlight(o.position)}</span>` : "-";
    if (key === "phone") return mdPhoneLinks(o.phone);
    if (key === "branch" && mdIsStopped(o)) return `<span class="md-stop-badge">Stop Disburse</span>`;
    return mdHighlight(mdGridText(o, key)) || "-";
}

function mdRenderGrid(rows) {
    mdGridRows = rows;
    const cs = mdColSort(mdState.sort);
    document.getElementById("mdGridHead").innerHTML = `<tr>${MD_GRID_COLS.map(([key, type, label]) => {
        if (key === "_no") return `<th class="cp-no">${mdEscapeHtml(t(label))}</th>`;
        const on = cs && cs.key === key ? (cs.dir > 0 ? " md-sort-asc" : " md-sort-desc") : "";
        return `<th data-sort-key="${key}" class="${(key === "name" ? "md-name-col" : "") + on}">${mdEscapeHtml(t(label))}</th>`;
    }).join("")}</tr>`;
    document.getElementById("mdGridBody").innerHTML = rows.map((o, i) =>
        `<tr data-i="${i}"${mdIsStopped(o) ? ' class="md-stopped"' : ""}>${MD_GRID_COLS.map(([key]) => {
            if (key === "_no") return `<td class="cp-no lg-rh">${i + 1}</td>`;
            return `<td class="${key === "name" ? "md-name-col" : ""}${key === "officerId" ? " md-id-col" : ""}">${mdGridCell(o, key)}</td>`;
        }).join("")}</tr>`).join("");
    if (mdGrid) mdGrid.reset();
    requestAnimationFrame(mdFitGrid);
}

function mdGridSort(key, dir) {
    mdState.sort = `col:${key}:${dir > 0 ? 1 : -1}`;
    mdSaveState();
    mdRenderList();
}
document.getElementById("mdGridHead").addEventListener("click", (e) => {
    const th = e.target.closest("th[data-sort-key]");
    if (!th || e.offsetX > th.clientWidth - 8) return;   // the right edge = resize
    const key = th.dataset.sortKey;
    const cs = mdColSort(mdState.sort);
    mdGridSort(key, cs && cs.key === key ? -cs.dir : 1);
});

if (window.XLGrid) {
    mdGrid = XLGrid.create({
        statusEl: document.getElementById("mdStatus"),
        table: document.getElementById("mdGrid"),
        body: document.getElementById("mdGridBody"),
        head: document.getElementById("mdGridHead"),
        colCount: MD_GRID_COLS.length,
        colLabel: c => t(MD_GRID_COLS[c][2]),
        colKey: c => (MD_GRID_COLS[c][0] === "_no" ? "" : MD_GRID_COLS[c][0]),
        colHidden: () => false,
        canHide: () => false,
        text: (i, c) => { const key = MD_GRID_COLS[c][0]; const l = mdGridRows[i]; return !l ? "" : key === "_no" ? i + 1 : mdGridText(l, key); },
        sort: mdGridSort,
        hide: () => {},
        hiddenCount: () => 0,
        showAll: () => {},
        wrap: document.getElementById("mdGridWrap"),
        onLayout: mdPaintViewBtns,
        exportRows: idx => mdExportExcel(idx.map(i => mdGridRows[i]).filter(Boolean)),
        canDelete: false,
        open: mdIsAdmin ? (i => { const l = mdGridRows[i]; if (l) mdOpenDialog(l); }) : undefined,
        items: n => (mdIsAdmin && n === 1 ? [
            { id: "mdEdit", label: t("masterdata.officer.editBtn"), ico: "✎" },
            { id: "mdDelete", label: t("masterdata.officer.deleteBtn"), ico: "🗑" },
        ] : []),
        onItem: (id, rows) => {
            const l = mdGridRows[rows[0]];
            if (!l) return;
            if (id === "mdEdit") mdOpenDialog(l);
            if (id === "mdDelete") mdOpenDeleteDialog(l);
        },
        store: { headings: "mdo_grid_headings", widths: "mdo_grid_widths", freeze: "mdo_grid_freeze" },
        freeze0: { cols: 2, rows: 0 },
        bg: "var(--md-card-bg, #fff)", line: "var(--md-border, #e5e7eb)",
        t, toast: notify,
    });
}

function mdPaintViewBtns(st) {
    const h = document.getElementById("mdRbHeadings"), u = document.getElementById("mdRbUnfreeze");
    if (h) h.setAttribute("aria-pressed", String(!!(st ? st.headings : mdGrid && mdGrid.headings)));
    if (u) u.hidden = !(st ? st.frozen : mdGrid && mdGrid.frozen);
}
if (mdGrid) {
    mdPaintViewBtns();
    document.getElementById("mdRbHeadings").addEventListener("click", () => mdGrid.setHeadings(!mdGrid.headings));
    document.getElementById("mdRbResetWidths").addEventListener("click", () => mdGrid.resetWidths());
    document.getElementById("mdRbFreeze").addEventListener("click", () => mdGrid.freezeHere());
    document.getElementById("mdRbUnfreeze").addEventListener("click", () => mdGrid.unfreeze());
}
document.getElementById("mdRbFind").addEventListener("click", () => { mdSearchInput.focus(); mdSearchInput.select(); });
document.getElementById("mdRbClearFilters").addEventListener("click", () => { mdState.quick = ""; mdClearAll(); });
document.getElementById("mdRbClearSort").addEventListener("click", () => { mdState.sort = MD_STATE_DEFAULT.sort; mdSaveState(); mdRenderList(); });

// The status bar sits on the bottom nav; the table fills the screen down to it.
function mdFitGrid() {
    const nav = document.querySelector(".bottom-nav");
    const navH = nav ? Math.round(nav.getBoundingClientRect().height) : 0;
    const st = document.getElementById("mdStatus");
    const stH = mdIsPc() && st ? Math.round(st.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--md-nav-h", `${navH}px`);
    const wrap = document.getElementById("mdGridWrap");
    if (!mdIsPc() || wrap.hidden) return;
    const top = wrap.getBoundingClientRect().top + window.scrollY;
    wrap.style.height = `${Math.max(240, window.innerHeight - top - navH - stH - 10)}px`;
}
window.addEventListener("resize", mdFitGrid);
new MutationObserver(mdFitGrid).observe(document.getElementById("bottomnav-container"), { childList: true });
if (window.ResizeObserver) new ResizeObserver(mdFitGrid).observe(document.querySelector(".md-toolbar"));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(mdFitGrid);

const MD_XL = {
    mdExportExcel: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    mdExportPdf: '<path d="M4.5 2.5h7l4 4v11h-11z" fill="var(--rb-xl-bg)" stroke="currentColor" stroke-linejoin="round"/><path d="M11.5 2.5v4h4" fill="none" stroke="currentColor" stroke-linejoin="round"/><rect x="2" y="10" width="12" height="6" rx="1" fill="#D93025"/><text x="8" y="14.7" text-anchor="middle" font-size="4.6" font-weight="700" font-family="Arial,sans-serif" fill="#fff">PDF</text>',
    btnMdAdd: '<rect x="2.5" y="3.5" width="12" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11.5h12M7 3.5v13" stroke="currentColor" opacity=".45"/><circle cx="14.5" cy="14.5" r="4" fill="#1E7B45"/><path d="M14.5 12.3v4.4M12.3 14.5h4.4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    mdRbFind: '<rect x="2.5" y="3.5" width="12" height="11" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11h12M6.5 3.5v11" stroke="currentColor" opacity=".45"/><circle cx="13" cy="12.5" r="3.3" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M15.4 14.9l2.6 2.6" stroke="var(--rb-xl-blue)" stroke-width="1.9" stroke-linecap="round"/>',
    mdFilterBtn: '<path d="M2.5 3.5h15l-5.8 7v5.2l-3.4 1.8v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/>',
    mdSortBtn: '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M12 3v13M9.5 13.5L12 16l2.5-2.5" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    mdRbClearFilters: '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    mdRbClearSort: '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    mdRbResetWidths: '<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
    mdRbFreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
    mdRbUnfreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
};
if (window.CMRibbon) {
    // the ribbon's copies: an icon (the menu's own picture stays on phones)
    Object.entries(MD_XL).forEach(([id, svg]) => {
        const b = document.getElementById(id);
        if (b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
    });
    CMRibbon.create({
        id: "mdRibbon",
        host: document.querySelector(".page-container"),
        storageKey: "md_off_ribbon",
        qatKey: "md_off_ribbon_qat",
        qatDefaults: ["mdExportExcel", "mdRbFind"],
        qatVersion: "1",
        tabs: [
            { id: "file", key: "ribbon.file", groups: [{ key: "ribbon.gExport", els: () => [document.getElementById("mdExportExcel"), document.getElementById("mdExportPdf")] }] },
            { id: "data", key: "ribbon.data", groups: [
                { key: "ribbon.gSortFilter", els: () => [document.getElementById("mdRbFind"), document.getElementById("mdFilterBtn"), document.getElementById("mdSortBtn"), document.getElementById("mdRbClearFilters"), document.getElementById("mdRbClearSort")] },
            ] },
            { id: "admin", key: "ribbon.admin", show: () => mdIsAdmin, groups: [{ key: "masterdata.officer.gEdit", els: () => [document.getElementById("btnMdAdd")] }] },
            { id: "view", key: "ribbon.view", groups: [
                { key: "ribbon.gShow", els: () => (mdGrid ? [document.getElementById("mdRbHeadings")] : []) },
                { key: "grid.gGrid", els: () => (mdGrid ? [document.getElementById("mdRbResetWidths"), document.getElementById("mdRbFreeze"), document.getElementById("mdRbUnfreeze")] : []) },
            ] },
        ],
        search: () => document.querySelector(".md-search-wrap"),
        tips: {
            mdExportExcel: "masterdata.officer.exportExcel", mdExportPdf: "masterdata.officer.exportPdf",
            mdRbFind: "ribbon.find", mdFilterBtn: "masterdata.officer.filter", mdSortBtn: "masterdata.officer.sortBy",
            mdRbClearFilters: "ribbon.clearFilters", mdRbClearSort: "ribbon.clearSort", btnMdAdd: "masterdata.officer.addBtn",
            mdRbHeadings: "grid.headings", mdRbResetWidths: "grid.resetWidths", mdRbFreeze: "grid.freezeShort", mdRbUnfreeze: "grid.unfreezeShort",
        },
        onPlace: () => { mdCloseMenu(); if (mdOfficers.length) mdRenderList(); requestAnimationFrame(mdFitGrid); },
    });
}

// ========================================
// COMPONENT LOADER (topbar + bottomnav)
// ========================================
let mdLoaded = 0;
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
                titleKey: "masterdata.officer.title",
                showBack: true,
                showLogo: false,
                showProfile: false
            });
            // ⋮ menu lives in the topbar's right side, like the Credit
            // Report pages; moved (not rebuilt) so its handlers stay wired.
            const menuWrap = document.getElementById("mdMenuWrap");
            const topbarRight = document.querySelector("#topbar-container .topbar-right");
            if (menuWrap && topbarRight) topbarRight.insertBefore(menuWrap, topbarRight.firstChild);
        }
    } catch (error) {
        console.error(error);
    } finally {
        mdLoaded++;
        if (mdLoaded >= 2) {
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

// ========================================
// START
// ========================================
if (mdIsAdmin) {
    document.getElementById("mdAddRow").style.display = "block";
}
mdLoadOfficers();

document.getElementById("mdFieldPosition").addEventListener("change", mdSyncTeamField);
