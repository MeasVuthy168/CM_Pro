// ========================================
// List Location — pages/masterdata/location.html
// Reads/writes GET /api/address/list, POST /api/address/upsert,
// DELETE /api/address/:id. Unlike List Officer (keyed by officerId),
// a location row has no natural business key, so it's keyed on the
// Mongo _id (returned as "id") instead — see the backend comment on
// these endpoints for why. Add/Edit/Delete are admin-only — matches
// the backend's own isAdmin() gate, so this is UX convenience, not
// the real guard.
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

let mdLocations = [];     // full list from the server, unfiltered
let mdEditingId = null;   // location id currently being edited, or null for "add"
let mdViewMode = localStorage.getItem("md_location_view") === "list" ? "list" : "card";

function mdEscapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
}

// ========================================
// LOAD
// ========================================
async function mdLoadLocations() {
    try {
        const data = await API.get("/api/address/list");
        if (!data.ok) {
            notify(data.message || t("masterdata.location.loadFailed"), "error");
            return;
        }
        mdLocations = data.items || [];
        mdRenderSummary();
        mdRenderList();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.location.networkError"), "error");
    }
}

// ========================================
// LIST STATE — search, filters and sort, kept for the session so
// coming back to the page shows the same list.
// ========================================
const MD_STATE_KEY = "md_location_state";
const MD_STATE_DEFAULT = { q: "", district: "", commune: "", branch: "", officer: "", sort: "district_asc" };
let mdState = { ...MD_STATE_DEFAULT };
try { mdState = { ...MD_STATE_DEFAULT, ...JSON.parse(sessionStorage.getItem(MD_STATE_KEY) || "{}") }; } catch (e) {}

function mdSaveState() {
    try { sessionStorage.setItem(MD_STATE_KEY, JSON.stringify(mdState)); } catch (e) {}
}

// Cards render a page at a time — a whole province's villages at once
// is slow to lay out on a phone.
const MD_PAGE = 100;
let mdShown = MD_PAGE;

const mdFamily = l => parseInt(l.family, 10) || 0;
const mdCmp = (f) => (a, b) => (a[f] || "").localeCompare(b[f] || "");
const mdByPlace = (a, b) => mdCmp("district")(a, b) || mdCmp("commune")(a, b) || mdCmp("village")(a, b);

// group: the card view puts a header above each district (or commune).
const MD_SORTS = {
    district_asc: { key: "masterdata.location.sortDistrictAsc", fn: mdByPlace, group: "district" },
    district_desc: { key: "masterdata.location.sortDistrictDesc", fn: (a, b) => mdCmp("district")(b, a) || mdCmp("commune")(a, b) || mdCmp("village")(a, b), group: "district" },
    commune_asc: { key: "masterdata.location.sortCommuneAsc", fn: (a, b) => mdCmp("commune")(a, b) || mdCmp("village")(a, b), group: "commune" },
    village_asc: { key: "masterdata.location.sortVillageAsc", fn: (a, b) => mdCmp("village")(a, b) || mdByPlace(a, b) },
    village_desc: { key: "masterdata.location.sortVillageDesc", fn: (a, b) => mdCmp("village")(b, a) || mdByPlace(a, b) },
    family_desc: { key: "masterdata.location.sortFamilyDesc", fn: (a, b) => mdFamily(b) - mdFamily(a) || mdByPlace(a, b) },
    family_asc: { key: "masterdata.location.sortFamilyAsc", fn: (a, b) => mdFamily(a) - mdFamily(b) || mdByPlace(a, b) },
    branch: { key: "masterdata.location.sortBranch", fn: (a, b) => mdCmp("branch")(a, b) || mdByPlace(a, b) },
    officer: { key: "masterdata.location.sortOfficer", fn: (a, b) => mdCmp("officer")(a, b) || mdByPlace(a, b) }
};

function mdFmt(n) {
    return Number(n || 0).toLocaleString("en-US");
}

// ========================================
// SUMMARY — whole dataset
// ========================================
function mdRenderSummary() {
    document.getElementById("mdSummaryTotal").textContent = mdFmt(mdLocations.length);
    document.getElementById("mdSummaryFamily").textContent = mdFmt(mdLocations.reduce((sum, l) => sum + mdFamily(l), 0));
    document.getElementById("mdSummaryDistricts").textContent = new Set(mdLocations.map(l => l.district).filter(Boolean)).size;
    document.getElementById("mdSummaryCommunes").textContent = new Set(mdLocations.map(l => `${l.district}|${l.commune}`).filter(k => k !== "|")).size;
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
    const fn = key === "family"
        ? (a, b) => dir * (mdFamily(a) - mdFamily(b)) || mdByPlace(a, b)
        : (a, b) => dir * mdCmp(key)(a, b) || mdByPlace(a, b);
    return { key, dir, fn };
}
function mdSortFn() {
    const c = mdColSort(mdState.sort);
    return c ? c.fn : (MD_SORTS[mdState.sort] || MD_SORTS.district_asc).fn;
}

function mdFilteredLocations(skipPlace) {
    const words = mdNormalize(mdState.q).split(" ").filter(Boolean);
    const rows = mdLocations.filter(l => {
        if (!skipPlace && mdState.district && l.district !== mdState.district) return false;
        if (!skipPlace && mdState.commune && l.commune !== mdState.commune) return false;
        if (mdState.branch && l.branch !== mdState.branch) return false;
        if (mdState.officer && l.officer !== mdState.officer) return false;
        if (words.length) {
            // Every word must appear somewhere: "rumduol kampong" etc.
            const hay = mdNormalize(`${l.village} ${l.commune} ${l.district} ${l.branch || ""} ${l.officer || ""}`);
            if (!words.every(w => hay.includes(w))) return false;
        }
        return true;
    });
    return skipPlace ? rows : rows.sort(mdSortFn());
}

function mdActiveFilters() {
    const out = [];
    if (mdState.district) out.push({ field: "district", label: `${t("masterdata.location.colDistrict")}: ${mdState.district}` });
    if (mdState.commune) out.push({ field: "commune", label: `${t("masterdata.location.colCommune")}: ${mdState.commune}` });
    if (mdState.branch) out.push({ field: "branch", label: mdState.branch });
    if (mdState.officer) out.push({ field: "officer", label: mdState.officer });
    return out;
}

function mdRenderToolbar(rows) {
    const filters = mdActiveFilters();
    const countEl = document.getElementById("mdFilterCount");
    countEl.hidden = !filters.length;
    countEl.textContent = filters.length;
    document.getElementById("mdFilterBtn").classList.toggle("on", filters.length > 0);
    const cs = mdColSort(mdState.sort);
    const csCol = cs && MD_TABLE_COLS.find(c => c.key === cs.key);
    document.getElementById("mdSortLabel").textContent = csCol
        ? `${t(csCol.label)} ${cs.dir > 0 ? "▲" : "▼"}`
        : t((MD_SORTS[mdState.sort] || MD_SORTS.district_asc).key);

    document.getElementById("mdChips").innerHTML = filters.map(f => `
        <button type="button" class="md-chip" data-field="${f.field}">
            <span>${mdEscapeHtml(f.label)}</span><span class="md-chip-x" aria-hidden="true">&times;</span>
        </button>`).join("");

    const families = rows.reduce((sum, l) => sum + mdFamily(l), 0);
    document.getElementById("mdResultCount").innerHTML =
        `${mdEscapeHtml(t("masterdata.location.resultCount", { shown: mdFmt(rows.length), total: mdFmt(mdLocations.length) }))} · ` +
        `<span class="md-result-family">${mdEscapeHtml(t("masterdata.location.familyCount", { n: mdFmt(families) }))}</span>`;
    document.getElementById("mdClearFilterBtn").hidden = !(filters.length || mdState.q);
    mdRenderQuick();
    mdRenderStatus(rows);
}

// Phones (owner 17/12/2026): one chip per district under the search,
// with its villages counted under the search / branch / officer filters.
function mdRenderQuick() {
    const box = document.getElementById("mdQuick");
    if (!box) return;
    const counts = new Map();
    for (const l of mdFilteredLocations(true)) {
        const d = l.district || "";
        if (d) counts.set(d, (counts.get(d) || 0) + 1);
    }
    const all = [...counts.values()].reduce((a, b) => a + b, 0);
    const chip = (value, label, n) => `<button type="button" class="md-q-chip${mdState.district === value ? " on" : ""}" data-q-district="${mdEscapeHtml(value)}" aria-pressed="${mdState.district === value}">${mdEscapeHtml(label)} <b>${mdFmt(n)}</b></button>`;
    box.hidden = counts.size < 2 && !mdState.district;
    box.innerHTML = chip("", t("masterdata.location.quickAll"), all) +
        [...counts.keys()].sort((a, b) => a.localeCompare(b)).map(d => chip(d, d, counts.get(d))).join("");
    const on = box.querySelector(".md-q-chip.on");
    if (on && on.scrollIntoView && box.scrollWidth > box.clientWidth) {
        const r = on.offsetLeft - box.offsetLeft;
        if (r < box.scrollLeft || r + on.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = Math.max(0, r - 8);
    }
}

// Computers: the status bar — the figures of what is shown.
function mdRenderStatus(rows) {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set("mdStTotal", mdFmt(rows.length));
    set("mdStDistricts", mdFmt(new Set(rows.map(l => l.district).filter(Boolean)).size));
    set("mdStCommunes", mdFmt(new Set(rows.map(l => `${l.district}|${l.commune}`).filter(k => k !== "|")).size));
    set("mdStFamily", mdFmt(rows.reduce((sum, l) => sum + mdFamily(l), 0)));
}

// ========================================
// RENDER LIST
// ========================================
function mdRenderList(keepPage) {
    if (!keepPage) mdShown = MD_PAGE;
    const list = document.getElementById("mdList");
    const rows = mdFilteredLocations();
    mdRenderToolbar(rows);

    const pc = mdIsPc();
    document.getElementById("mdGridWrap").hidden = !pc || !rows.length;
    list.hidden = pc && rows.length > 0;
    if (!rows.length) {
        list.innerHTML = `
            <div class="md-empty">
                <div class="md-empty-ico" aria-hidden="true">📍</div>
                <div>${t("masterdata.location.noData")}</div>
                ${mdActiveFilters().length || mdState.q ? `<button type="button" class="md-link-btn" data-clear-all>${t("masterdata.location.clearAll")}</button>` : ""}
            </div>`;
        return;
    }

    if (mdIsPc()) {
        list.innerHTML = "";
        mdRenderGrid(rows);
    } else if (mdViewMode === "list") {
        mdRenderTable(list, rows);
    } else {
        mdRenderCards(list, rows);
    }
}

function mdHighlight(text) {
    const safe = mdEscapeHtml(text);
    const words = mdNormalize(mdState.q).split(" ").filter(w => w.length >= 2);
    if (!words.length || !safe) return safe;
    const rx = new RegExp(`(${words.map(w => mdEscapeHtml(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
    return safe.replace(rx, "<mark>$1</mark>");
}

function mdActionButtons(cls) {
    if (!mdIsAdmin) return "";
    return `
        <div class="${cls}">
            <button type="button" class="md-icon-btn md-edit-btn" aria-label="${t("masterdata.location.editBtn")}"><span class="ui-ico ui-ico-edit" aria-hidden="true"></span></button>
            <button type="button" class="md-icon-btn md-danger md-delete-btn" aria-label="${t("masterdata.location.deleteBtn")}"><span class="ui-ico ui-ico-trash" aria-hidden="true"></span></button>
        </div>`;
}

const MD_PIN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`;
const MD_ICO_BRANCH = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V8l8-5 8 5v13M9 21v-6h6v6"/></svg>`;
const MD_ICO_OFFICER = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`;

function mdCard(l) {
    return `
        <div class="md-row-card" data-id="${mdEscapeHtml(l.id)}">
            <div class="md-row-top">
                <div class="md-loc-ico">${MD_PIN}</div>
                <div class="md-row-main">
                    <div class="md-row-name">${mdHighlight(l.village) || "-"}</div>
                    <div class="md-crumb">${t("masterdata.location.colCommune")} <b>${mdHighlight(l.commune) || "-"}</b> · ${t("masterdata.location.colDistrict")} <b>${mdHighlight(l.district) || "-"}</b></div>
                </div>
                <div class="md-family-badge"><b>${mdFmt(mdFamily(l))}</b><span>${t("masterdata.location.colFamily")}</span></div>
            </div>
            <div class="md-row-meta md-row-meta-actions">
                <div class="md-meta-list">
                    <span class="md-meta">${MD_ICO_BRANCH}<span class="md-meta-k">${t("masterdata.location.colBranch")}</span><span class="md-meta-v">${mdHighlight(l.branch) || "-"}</span></span>
                    <span class="md-meta">${MD_ICO_OFFICER}<span class="md-meta-k">CO</span><span class="md-meta-v">${mdHighlight(l.officer) || "-"}</span></span>
                </div>
                ${mdActionButtons("md-row-actions")}
            </div>
        </div>`;
}

// Card view: a header above each district / commune with its village
// and family count (counted over the whole result, not just this page).
function mdRenderCards(list, rows) {
    const group = (MD_SORTS[mdState.sort] || {}).group;
    const totals = {};
    if (group) {
        for (const l of rows) {
            const k = l[group] || "-";
            totals[k] = totals[k] || { n: 0, fam: 0 };
            totals[k].n++;
            totals[k].fam += mdFamily(l);
        }
    }
    let html = "";
    let last = null;
    for (const l of rows.slice(0, mdShown)) {
        if (group && (l[group] || "-") !== last) {
            last = l[group] || "-";
            html += `
                <div class="md-group">
                    <span class="md-group-name">${t(group === "district" ? "masterdata.location.colDistrict" : "masterdata.location.colCommune")} ${mdHighlight(last)}</span>
                    <span class="md-group-meta">${t("masterdata.location.groupMeta", { n: mdFmt(totals[last].n), fam: mdFmt(totals[last].fam) })}</span>
                </div>`;
        }
        html += mdCard(l);
    }
    if (rows.length > mdShown) {
        html += `<button type="button" class="md-more" data-more>${t("masterdata.location.showMore", { n: mdFmt(Math.min(MD_PAGE, rows.length - mdShown)), left: mdFmt(rows.length - mdShown) })}</button>`;
    }
    list.innerHTML = html;
}

const MD_TABLE_COLS = [
    { key: "village", label: "masterdata.location.colVillage", sort: "village" },
    { key: "commune", label: "masterdata.location.colCommune", sort: "commune" },
    { key: "district", label: "masterdata.location.colDistrict", sort: "district" },
    { key: "family", label: "masterdata.location.colFamily", sort: "family", num: true },
    { key: "branch", label: "masterdata.location.colBranch", sort: "branch" },
    { key: "officer", label: "masterdata.location.colOfficer", sort: "officer" }
];

function mdRenderTable(list, rows) {
    const arrow = col => {
        if (mdState.sort === `${col.sort}_asc` || mdState.sort === col.sort) return " ▲";
        if (mdState.sort === `${col.sort}_desc`) return " ▼";
        return "";
    };
    const shown = rows.slice(0, Math.max(mdShown, 300));
    list.innerHTML = `
        <div class="md-table-wrap">
        <table class="md-table">
        <thead>
        <tr>
            ${MD_TABLE_COLS.map(c => `<th${c.num ? ' style="text-align:right"' : ""}><button type="button" class="md-th-sort" data-sort="${c.sort}">${t(c.label)}${arrow(c)}</button></th>`).join("")}
            ${mdIsAdmin ? `<th>${t("masterdata.location.colActions")}</th>` : ""}
        </tr>
        </thead>
        <tbody>${shown.map(l => `
            <tr data-id="${mdEscapeHtml(l.id)}">
                <td class="md-td-strong">${mdHighlight(l.village) || "-"}</td>
                <td>${mdHighlight(l.commune) || "-"}</td>
                <td>${mdHighlight(l.district) || "-"}</td>
                <td class="md-table-family">${mdFmt(mdFamily(l))}</td>
                <td>${mdHighlight(l.branch) || "-"}</td>
                <td>${mdHighlight(l.officer) || "-"}</td>
                ${mdIsAdmin ? `<td>${mdActionButtons("md-table-actions")}</td>` : ""}
            </tr>`).join("")}
        </tbody>
        </table>
        </div>
        ${rows.length > shown.length ? `<button type="button" class="md-more" data-more>${t("masterdata.location.showMore", { n: mdFmt(Math.min(300, rows.length - shown.length)), left: mdFmt(rows.length - shown.length) })}</button>` : ""}
    `;
}

// Table header tap: village / district toggle A-Z ↔ Z-A, family
// high ↔ low; the rest sort one way.
function mdSortByColumn(col) {
    if (col === "village" || col === "district") {
        mdState.sort = mdState.sort === `${col}_asc` ? `${col}_desc` : `${col}_asc`;
    } else if (col === "family") {
        mdState.sort = mdState.sort === "family_desc" ? "family_asc" : "family_desc";
    } else if (col === "commune") {
        mdState.sort = "commune_asc";
    } else {
        mdState.sort = col;
    }
    mdSaveState();
    mdRenderList();
}

// ========================================
// FILTER / SORT SHEETS — district narrows communes, branch narrows
// officers (inside the sheet, before Apply).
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

function mdUnique(rows, field) {
    return [...new Set(rows.map(l => (l[field] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function mdFillSelect(id, allKey, values, current) {
    const sel = document.getElementById(id);
    sel.innerHTML = `<option value="">${t(allKey)}</option>` +
        values.map(v => `<option value="${mdEscapeHtml(v)}">${mdEscapeHtml(v)}</option>`).join("");
    sel.value = values.includes(current) ? current : "";
}

function mdFillCommunes(current) {
    const district = document.getElementById("mdFilterDistrict").value;
    const scoped = district ? mdLocations.filter(l => l.district === district) : mdLocations;
    mdFillSelect("mdFilterCommune", "masterdata.location.allCommunes", mdUnique(scoped, "commune"), current);
}

function mdFillOfficers(current) {
    const branch = document.getElementById("mdFilterBranch").value;
    const scoped = branch ? mdLocations.filter(l => l.branch === branch) : mdLocations;
    mdFillSelect("mdFilterOfficer", "masterdata.location.allOfficers", mdUnique(scoped, "officer"), current);
}

function mdOpenFilterSheet() {
    mdFillSelect("mdFilterDistrict", "masterdata.location.allDistricts", mdUnique(mdLocations, "district"), mdState.district);
    mdFillCommunes(mdState.commune);
    mdFillSelect("mdFilterBranch", "masterdata.location.allBranches", mdUnique(mdLocations, "branch"), mdState.branch);
    mdFillOfficers(mdState.officer);
    mdOpenSheet("mdFilterSheet");
}

function mdApplyFilterSheet() {
    ["district", "commune", "branch", "officer"].forEach(f => {
        mdState[f] = document.getElementById(`mdFilter${f[0].toUpperCase()}${f.slice(1)}`).value;
    });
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
    mdState = { ...MD_STATE_DEFAULT, sort: mdState.sort };
    document.getElementById("mdSearchInput").value = "";
    mdUpdateSearchClearVisibility();
    mdSaveState();
    mdRenderList();
}

// ========================================
// EXPORT — the list exactly as filtered and sorted on screen.
// SheetJS / html2canvas / jsPDF load only when first used.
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

function mdExportHeaders() {
    return ["No.", t("masterdata.location.colVillage"), t("masterdata.location.colCommune"), t("masterdata.location.colDistrict"),
        t("masterdata.location.colFamily"), t("masterdata.location.colBranch"), t("masterdata.location.colOfficer")];
}

function mdExportRows(list) {
    return (Array.isArray(list) ? list : mdFilteredLocations()).map((l, i) => [i + 1, l.village || "", l.commune || "", l.district || "", mdFamily(l), l.branch || "", l.officer || ""]);
}

async function mdExportExcel(list) {
    mdCloseMenu();
    const rows = mdExportRows(list);
    if (!rows.length) return notify(t("masterdata.location.nothingToExport"), "warning");
    try {
        if (typeof showAppLoading === "function") showAppLoading(t("masterdata.location.exporting"));
        await mdLoadLib("xlsx");
        const total = rows.reduce((s, r) => s + r[4], 0);
        const ws = XLSX.utils.aoa_to_sheet([mdExportHeaders(), ...rows, ["", t("masterdata.location.total"), "", "", total, "", ""]]);
        ws["!cols"] = [{ wch: 6 }, { wch: 24 }, { wch: 20 }, { wch: 18 }, { wch: 10 }, { wch: 14 }, { wch: 22 }];
        ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: 6 } }) };
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Locations");
        XLSX.writeFile(wb, `ListLocation_${mdExportStamp()}.xlsx`);
    } catch (e) {
        console.error("[location export excel]", e);
        notify(t("masterdata.location.exportFailed"), "error");
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

// Off-screen, always-light A4 table snapshotted with html2canvas (so
// Khmer place names keep the app font), sliced at row boundaries with
// the header repeated on every page.
async function mdExportPdf() {
    mdCloseMenu();
    const rows = mdExportRows();
    if (!rows.length) return notify(t("masterdata.location.nothingToExport"), "warning");

    const filters = mdActiveFilters().map(f => f.label);
    if (mdState.q) filters.unshift(`"${mdState.q}"`);
    const total = rows.reduce((s, r) => s + r[4], 0);
    const holder = document.createElement("div");
    holder.className = "md-print";
    holder.innerHTML = `
        <div class="md-print-head">
            <div class="md-print-title">${mdEscapeHtml(t("masterdata.location.title"))}</div>
            <div class="md-print-sub">${mdEscapeHtml(new Date().toLocaleString())} · ${mdEscapeHtml(t("masterdata.location.resultCount", { shown: mdFmt(rows.length), total: mdFmt(mdLocations.length) }))} · ${mdEscapeHtml(t("masterdata.location.familyCount", { n: mdFmt(total) }))}${filters.length ? ` · ${mdEscapeHtml(filters.join(", "))}` : ""}</div>
        </div>
        <table class="md-print-table">
            <thead><tr>${mdExportHeaders().map((h, i) => `<th${i === 4 ? ' style="text-align:right"' : ""}>${mdEscapeHtml(h)}</th>`).join("")}</tr></thead>
            <tbody>${rows.map(r => `<tr>${r.map((v, i) => `<td${i === 4 ? ' style="text-align:right"' : ""}>${mdEscapeHtml(i === 4 ? mdFmt(v) : v)}</td>`).join("")}</tr>`).join("")}
            <tr class="md-print-total"><td></td><td>${mdEscapeHtml(t("masterdata.location.total"))}</td><td></td><td></td><td style="text-align:right">${mdFmt(total)}</td><td></td><td></td></tr></tbody>
        </table>`;
    document.body.appendChild(holder);

    try {
        if (typeof showAppLoading === "function") showAppLoading(t("masterdata.location.generatingPdf"));
        await Promise.all([mdLoadLib("html2canvas"), mdLoadLib("jspdf")]);
        if (document.fonts && document.fonts.ready) await document.fonts.ready;

        const SCALE = 2;
        const full = await html2canvas(holder, { scale: SCALE, backgroundColor: "#ffffff" });
        const headCanvas = await html2canvas(holder.querySelector("thead"), { scale: SCALE, backgroundColor: "#ffffff" });
        const hRect = holder.getBoundingClientRect();
        const bounds = [...holder.querySelectorAll("tbody tr")].map(tr => (tr.getBoundingClientRect().bottom - hRect.top) * SCALE);

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
        const pageW = 210, pageH = 297, margin = 8;
        const usableW = pageW - margin * 2, usableH = pageH - margin * 2;
        const sliceH = full.width * (usableH / usableW);
        const headH = headCanvas.height;

        let start = 0, first = true, page = 0;
        while (start < full.height - 2) {
            const end = start + (first ? sliceH : sliceH - headH);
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
            pdf.addImage(canvas.toDataURL("image/jpeg", 0.9), "JPEG", margin, margin, usableW, usableW * (canvas.height / canvas.width));
            pdf.setFontSize(8);
            pdf.setTextColor(140);
            pdf.text(String(page + 1), pageW - margin, pageH - 3, { align: "right" });

            start = cut;
            first = false;
            page++;
        }
        pdf.save(`ListLocation_${mdExportStamp()}.pdf`);
    } catch (e) {
        console.error("[location export pdf]", e);
        notify(t("masterdata.location.exportFailed"), "error");
    } finally {
        holder.remove();
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

function mdCloseMenu() {
    document.getElementById("mdMenu").classList.remove("show");
    document.getElementById("mdMenuBtn").setAttribute("aria-expanded", "false");
}

// ========================================
// ADD / EDIT DIALOG
// ========================================
function mdOpenDialog(location) {
    mdEditingId = location ? location.id : null;
    document.getElementById("mdDialogTitle").textContent =
        location ? t("masterdata.location.modalEditTitle") : t("masterdata.location.modalAddTitle");

    document.getElementById("mdFieldDistrict").value = location ? location.district : "";
    document.getElementById("mdFieldCommune").value = location ? location.commune : "";
    document.getElementById("mdFieldVillage").value = location ? location.village : "";
    document.getElementById("mdFieldFamily").value = location ? (location.family || "") : "";
    document.getElementById("mdFieldBranch").value = location ? (location.branch || "") : "";
    document.getElementById("mdFieldOfficer").value = location ? (location.officer || "") : "";

    document.getElementById("mdLocationDialog").classList.add("show");
}

function mdCloseDialog() {
    document.getElementById("mdLocationDialog").classList.remove("show");
    mdEditingId = null;
}

async function mdSaveLocation() {
    const district = document.getElementById("mdFieldDistrict").value.trim();
    const commune = document.getElementById("mdFieldCommune").value.trim();
    const village = document.getElementById("mdFieldVillage").value.trim();
    const family = document.getElementById("mdFieldFamily").value.trim();
    const branch = document.getElementById("mdFieldBranch").value;
    const officer = document.getElementById("mdFieldOfficer").value.trim();

    if (!district) return notify(t("masterdata.location.districtRequired"), "warning");
    if (!commune) return notify(t("masterdata.location.communeRequired"), "warning");
    if (!village) return notify(t("masterdata.location.villageRequired"), "warning");

    try {
        const data = await API.post("/api/address/upsert", {
            id: mdEditingId || undefined,
            district, commune, village, family, branch, officer
        });
        if (!data.ok) {
            notify(data.message || t("masterdata.location.saveFailed"), "error");
            return;
        }
        notify(t("masterdata.location.saveSuccess"), "success");
        mdCloseDialog();
        mdLoadLocations();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.location.networkError"), "error");
    }
}

// ========================================
// DELETE DIALOG
// ========================================
let mdDeletingId = null;

function mdOpenDeleteDialog(location) {
    mdDeletingId = location.id;
    document.getElementById("mdDeleteBody").textContent =
        t("masterdata.location.deleteConfirmBody", { name: location.village || location.district });
    document.getElementById("mdDeleteDialog").classList.add("show");
}

function mdCloseDeleteDialog() {
    document.getElementById("mdDeleteDialog").classList.remove("show");
    mdDeletingId = null;
}

async function mdConfirmDelete() {
    if (!mdDeletingId) return;
    try {
        const res = await fetch(`${API.BASE_URL}/api/address/${encodeURIComponent(mdDeletingId)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${API.getToken()}` }
        });
        const data = await res.json();
        if (!data.ok) {
            notify(data.message || t("masterdata.location.deleteFailed"), "error");
            return;
        }
        notify(t("masterdata.location.deleteSuccess"), "success");
        mdCloseDeleteDialog();
        mdLoadLocations();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.location.networkError"), "error");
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
    }, 150);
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

document.getElementById("mdChips").addEventListener("click", (e) => {
    const chip = e.target.closest(".md-chip");
    if (!chip) return;
    mdState[chip.dataset.field] = "";
    // A commune / officer only makes sense inside its district / branch.
    if (chip.dataset.field === "district") mdState.commune = "";
    if (chip.dataset.field === "branch") mdState.officer = "";
    mdSaveState();
    mdRenderList();
});
document.getElementById("mdClearFilterBtn").addEventListener("click", mdClearAll);

document.getElementById("mdFilterBtn").addEventListener("click", mdOpenFilterSheet);
document.getElementById("mdSortBtn").addEventListener("click", mdOpenSortSheet);
document.getElementById("mdFilterDistrict").addEventListener("change", () => mdFillCommunes(document.getElementById("mdFilterCommune").value));
document.getElementById("mdFilterBranch").addEventListener("change", () => mdFillOfficers(document.getElementById("mdFilterOfficer").value));
document.getElementById("mdFilterApply").addEventListener("click", mdApplyFilterSheet);
document.getElementById("mdFilterReset").addEventListener("click", () => {
    document.getElementById("mdFilterDistrict").value = "";
    document.getElementById("mdFilterBranch").value = "";
    mdFillCommunes("");
    mdFillOfficers("");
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
    localStorage.setItem("md_location_view", mode);
    mdApplyViewModeButtons();
    mdRenderList();
}
document.getElementById("mdViewCardBtn").addEventListener("click", () => mdSetViewMode("card"));
document.getElementById("mdViewListBtn").addEventListener("click", () => mdSetViewMode("list"));
mdApplyViewModeButtons();

document.getElementById("btnMdAdd").addEventListener("click", () => mdOpenDialog(null));
document.getElementById("btnMdSave").addEventListener("click", mdSaveLocation);
document.getElementById("btnMdCancel").addEventListener("click", mdCloseDialog);
document.getElementById("mdLocationDialog").addEventListener("click", (e) => {
    if (e.target.id === "mdLocationDialog") mdCloseDialog();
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
    if (e.target.closest("[data-more]")) {
        mdShown += mdViewMode === "list" ? 300 : MD_PAGE;
        return mdRenderList(true);
    }
    const th = e.target.closest(".md-th-sort");
    if (th) return mdSortByColumn(th.dataset.sort);
    const card = e.target.closest("[data-id]");
    if (!card) return;
    const id = card.dataset.id;
    const location = mdLocations.find(l => l.id === id);
    if (!location) return;

    if (e.target.closest(".md-edit-btn")) {
        mdOpenDialog(location);
    } else if (e.target.closest(".md-delete-btn")) {
        mdOpenDeleteDialog(location);
    } else if (!mdIsPc() && !e.target.closest("button, a")) {
        mdOpenDetail(location);
    }
});

// ========================================
// PHONES — a tap on a location opens its details (owner 17/12/2026),
// with Edit / Delete for admins (the cards are smaller without them).
// ========================================
let mdDetailId = null;
function mdOpenDetail(location) {
    mdDetailId = location.id;
    document.getElementById("mdDetailTitle").textContent = location.village || "-";
    const row = (k, v, cls) => `<div class="md-drow"><span class="md-dk">${mdEscapeHtml(t(k))}</span><span class="md-dv${cls ? " " + cls : ""}">${mdEscapeHtml(v || "-")}</span></div>`;
    document.getElementById("mdDetailBody").innerHTML =
        row("masterdata.location.colVillage", location.village) +
        row("masterdata.location.colCommune", location.commune) +
        row("masterdata.location.colDistrict", location.district) +
        row("masterdata.location.colFamily", mdFmt(mdFamily(location)), "md-dnum") +
        row("masterdata.location.colBranch", location.branch) +
        row("masterdata.location.colOfficer", location.officer);
    document.getElementById("mdDetailBtns").hidden = !mdIsAdmin;
    mdOpenSheet("mdDetailSheet");
}
function mdDetailLocation() { return mdLocations.find(l => l.id === mdDetailId); }
document.getElementById("mdDetailSheet").addEventListener("click", (e) => {
    if (e.target.id === "mdDetailSheet" || e.target.closest("[data-close]")) mdCloseSheet("mdDetailSheet");
});
document.getElementById("mdDetailEdit").addEventListener("click", () => {
    const l = mdDetailLocation();
    mdCloseSheet("mdDetailSheet");
    if (l) mdOpenDialog(l);
});
document.getElementById("mdDetailDelete").addEventListener("click", () => {
    const l = mdDetailLocation();
    mdCloseSheet("mdDetailSheet");
    if (l) mdOpenDeleteDialog(l);
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.getElementById("mdDetailSheet").hidden) mdCloseSheet("mdDetailSheet");
});
document.getElementById("mdQuick").addEventListener("click", (e) => {
    const b = e.target.closest("[data-q-district]");
    if (!b) return;
    const d = b.dataset.qDistrict;
    if (mdState.district === d) return;
    mdState.district = d;
    mdState.commune = "";
    mdSaveState();
    mdRenderList();
});

// ========================================
// COMPUTERS — like the other pages (owner 17/12/2026): the ribbon
// (shared/ribbon.js), the table like Excel (shared/xl-grid.js) filling
// the screen down to the status bar (the figures of what is shown).
// ========================================
function mdIsPc() { return document.body.classList.contains("cm-rb-on"); }

const MD_GRID_COLS = [["_no", "number", "masterdata.location.colNo"]].concat(
    MD_TABLE_COLS.map(c => [c.key, c.num ? "number" : "text", c.label]));
let mdGrid = null;
let mdGridRows = [];

function mdGridText(l, key) {
    if (key === "family") return mdFamily(l);
    return l[key] || "";
}

function mdRenderGrid(rows) {
    mdGridRows = rows;
    const cs = mdColSort(mdState.sort);
    document.getElementById("mdGridHead").innerHTML = `<tr>${MD_GRID_COLS.map(([key, type, label]) => {
        if (key === "_no") return `<th class="cp-no">${mdEscapeHtml(t(label))}</th>`;
        const on = cs && cs.key === key ? (cs.dir > 0 ? " md-sort-asc" : " md-sort-desc") : "";
        return `<th data-sort-key="${key}" class="${(type === "number" ? "md-num" : "") + (key === "village" ? " md-name-col" : "") + on}">${mdEscapeHtml(t(label))}</th>`;
    }).join("")}</tr>`;
    document.getElementById("mdGridBody").innerHTML = rows.map((l, i) =>
        `<tr data-i="${i}">${MD_GRID_COLS.map(([key, type]) => {
            if (key === "_no") return `<td class="cp-no lg-rh">${i + 1}</td>`;
            const v = mdGridText(l, key);
            return `<td class="${type === "number" ? "md-num" : ""}${key === "village" ? " md-name-col" : ""}">${type === "number" ? mdFmt(v) : mdHighlight(v) || "-"}</td>`;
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
    mdGridSort(key, cs && cs.key === key ? -cs.dir : (key === "family" ? -1 : 1));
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
            { id: "mdEdit", label: t("masterdata.location.editBtn"), ico: "✎" },
            { id: "mdDelete", label: t("masterdata.location.deleteBtn"), ico: "🗑" },
        ] : []),
        onItem: (id, rows) => {
            const l = mdGridRows[rows[0]];
            if (!l) return;
            if (id === "mdEdit") mdOpenDialog(l);
            if (id === "mdDelete") mdOpenDeleteDialog(l);
        },
        store: { headings: "md_grid_headings", widths: "md_grid_widths", freeze: "md_grid_freeze" },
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
document.getElementById("mdRbClearFilters").addEventListener("click", mdClearAll);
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
        storageKey: "md_loc_ribbon",
        qatKey: "md_loc_ribbon_qat",
        qatDefaults: ["mdExportExcel", "mdRbFind"],
        qatVersion: "1",
        tabs: [
            { id: "file", key: "ribbon.file", groups: [{ key: "ribbon.gExport", els: () => [document.getElementById("mdExportExcel"), document.getElementById("mdExportPdf")] }] },
            { id: "data", key: "ribbon.data", groups: [
                { key: "ribbon.gSortFilter", els: () => [document.getElementById("mdRbFind"), document.getElementById("mdFilterBtn"), document.getElementById("mdSortBtn"), document.getElementById("mdRbClearFilters"), document.getElementById("mdRbClearSort")] },
            ] },
            { id: "admin", key: "ribbon.admin", show: () => mdIsAdmin, groups: [{ key: "masterdata.location.gEdit", els: () => [document.getElementById("btnMdAdd")] }] },
            { id: "view", key: "ribbon.view", groups: [
                { key: "ribbon.gShow", els: () => (mdGrid ? [document.getElementById("mdRbHeadings")] : []) },
                { key: "grid.gGrid", els: () => (mdGrid ? [document.getElementById("mdRbResetWidths"), document.getElementById("mdRbFreeze"), document.getElementById("mdRbUnfreeze")] : []) },
            ] },
        ],
        search: () => document.querySelector(".md-search-wrap"),
        tips: {
            mdExportExcel: "masterdata.location.exportExcel", mdExportPdf: "masterdata.location.exportPdf",
            mdRbFind: "ribbon.find", mdFilterBtn: "masterdata.location.filter", mdSortBtn: "masterdata.location.sortBy",
            mdRbClearFilters: "ribbon.clearFilters", mdRbClearSort: "ribbon.clearSort", btnMdAdd: "masterdata.location.addBtn",
            mdRbHeadings: "grid.headings", mdRbResetWidths: "grid.resetWidths", mdRbFreeze: "grid.freezeShort", mdRbUnfreeze: "grid.unfreezeShort",
        },
        onPlace: () => { mdCloseMenu(); if (mdLocations.length) mdRenderList(true); requestAnimationFrame(mdFitGrid); },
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
                titleKey: "masterdata.location.title",
                showBack: true,
                showLogo: false,
                showProfile: false
            });
            // ⋮ menu lives in the topbar's right side; moved (not
            // rebuilt) so its handlers stay wired.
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
mdLoadLocations();
