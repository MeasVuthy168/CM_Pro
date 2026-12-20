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

    document.getElementById("mdChips").innerHTML = filters.map(f => `
        <button type="button" class="md-chip" data-field="${f.field}">
            <span>${mdEscapeHtml(f.label)}</span><span class="md-chip-x" aria-hidden="true">&times;</span>
        </button>`).join("");

    document.getElementById("mdClearFilterBtn").hidden = !(filters.length || mdState.q);
    mdRenderStatus(rows);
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
function mdRenderList() {
    const list = document.getElementById("mdList");
    const rows = mdFilteredLocations();
    mdRenderToolbar(rows);

    document.getElementById("mdGridWrap").hidden = !rows.length;
    list.hidden = rows.length > 0;
    if (!rows.length) {
        list.innerHTML = `
            <div class="md-empty">
                <div class="md-empty-ico" aria-hidden="true">📍</div>
                <div>${t("masterdata.location.noData")}</div>
                ${mdActiveFilters().length || mdState.q ? `<button type="button" class="md-link-btn" data-clear-all>${t("masterdata.location.clearAll")}</button>` : ""}
            </div>`;
        return;
    }

    list.innerHTML = "";
    mdRenderGrid(rows);
}

function mdHighlight(text) {
    const safe = mdEscapeHtml(text);
    const words = mdNormalize(mdState.q).split(" ").filter(w => w.length >= 2);
    if (!words.length || !safe) return safe;
    const rx = new RegExp(`(${words.map(w => mdEscapeHtml(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
    return safe.replace(rx, "<mark>$1</mark>");
}

const MD_TABLE_COLS = [
    { key: "village", label: "masterdata.location.colVillage", sort: "village" },
    { key: "commune", label: "masterdata.location.colCommune", sort: "commune" },
    { key: "district", label: "masterdata.location.colDistrict", sort: "district" },
    { key: "family", label: "masterdata.location.colFamily", sort: "family", num: true },
    { key: "branch", label: "masterdata.location.colBranch", sort: "branch" },
    { key: "officer", label: "masterdata.location.colOfficer", sort: "officer" }
];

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


function mdClearAll() {
    mdState = { ...MD_STATE_DEFAULT, sort: mdState.sort };
    document.getElementById("mdSearchInput").value = "";
    mdUpdateSearchClearVisibility();
    mdSaveState();
    if (window.CRColFilter) CRColFilter.clear();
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
            if (window.cmSri) cmSri(s, s.src);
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
    const all = Array.isArray(list) ? list : (window.CRColFilter && CRColFilter.active().length ? mdVisibleRows() : mdFilteredLocations());
    return all.map((l, i) => [i + 1, l.village || "", l.commune || "", l.district || "", mdFamily(l), l.branch || "", l.officer || ""]);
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
    mdFillOfficerField(location ? (location.officer || "") : "");

    document.getElementById("mdLocationDialog").classList.add("show");
    mdPaintFormNav(location);
    // the officers come from List Staff (once); refill when they arrive
    mdLoadOfficerList().then(() => mdFillOfficerField(document.getElementById("mdFieldOfficer").value));
}

// ---- Edit the picked rows one after another (‹ 1 / 3 ›), like Spot Check
// (owner 18/12/2026): Save moves on to the next; the last one closes. ----
let mdQueue = null, mdQueueI = 0, mdFormSnap = null;
const mdFormState = () => ["mdFieldDistrict", "mdFieldCommune", "mdFieldVillage", "mdFieldFamily", "mdFieldBranch", "mdFieldOfficer"]
    .map(id => document.getElementById(id).value).join("\u0001");
function mdEditPicked(rows) {
    const ids = rows.map(i => mdGridRows[i]).filter(Boolean).map(l => l.id);
    if (!ids.length) return;
    if (mdGrid) mdGrid.reset();
    mdQueue = ids;
    mdQueueOpen(0);
}
function mdQueueOpen(i) {
    if (!mdQueue || i < 0 || i >= mdQueue.length) return;
    const l = mdLocations.find(x => x.id === mdQueue[i]);
    if (!l) return;
    mdQueueI = i;
    mdOpenDialog(l);
}
function mdPaintFormNav(location) {
    const nav = document.getElementById("mdFormNav");
    if (mdQueue && (!location || mdQueue[mdQueueI] !== location.id)) mdQueue = null;
    nav.hidden = !mdQueue || mdQueue.length < 2;
    mdFormSnap = mdFormState();
    if (nav.hidden) return;
    document.getElementById("mdFormNavN").textContent = `${mdQueueI + 1} / ${mdQueue.length}`;
    nav.querySelector('[data-nav="-1"]').disabled = mdQueueI === 0;
    nav.querySelector('[data-nav="1"]').disabled = mdQueueI >= mdQueue.length - 1;
}
document.getElementById("mdFormNav").addEventListener("click", (e) => {
    const b = e.target.closest("[data-nav]");
    if (!b || b.disabled) return;
    if (mdFormSnap !== null && mdFormState() !== mdFormSnap && !window.confirm(t("masterdata.location.unsaved"))) return;
    mdQueueOpen(mdQueueI + Number(b.dataset.nav));
});

// ---- Credit Officer: picked from List Staff, the officers of the branch
// chosen above (owner 17/12/2026). A name not in the list (an older value)
// stays as it is, first. ----
let mdOfficerList = null, mdOfficerListP = null;
function mdLoadOfficerList() {
    if (!mdOfficerListP) {
        mdOfficerListP = API.get("/api/creditofficer/list")
            .then(d => { mdOfficerList = (d && d.ok && Array.isArray(d.items)) ? d.items : []; })
            .catch(e => { console.error(e); mdOfficerList = []; mdOfficerListP = null; });
    }
    return mdOfficerListP;
}
const MD_STOP_BRANCH = /stop\s*disburse/i;
function mdOfficersOf(branch) {
    return (mdOfficerList || [])
        .filter(o => o && o.name && !MD_STOP_BRANCH.test(o.branch || "") && (!branch || o.branch === branch))
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
function mdOfficerOptions(list, current, blankLabel) {
    const opt = (v, label) => `<option value="${mdEscapeHtml(v)}">${mdEscapeHtml(label)}</option>`;
    const names = new Set(list.map(o => o.name));
    return opt("", blankLabel) +
        (current && !names.has(current) ? opt(current, current) : "") +
        list.map(o => opt(o.name, o.nameKh ? `${o.name} · ${o.nameKh}` : o.name)).join("");
}
function mdFillOfficerField(current) {
    const sel = document.getElementById("mdFieldOfficer");
    const branch = document.getElementById("mdFieldBranch").value;
    sel.innerHTML = mdOfficerOptions(mdOfficersOf(branch), current, t("masterdata.location.officerPick"));
    sel.value = current || "";
}

function mdCloseDialog() {
    document.getElementById("mdLocationDialog").classList.remove("show");
    mdEditingId = null;
    mdQueue = null;
    document.getElementById("mdFormNav").hidden = true;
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
        // editing the picked rows one after another: on to the next
        const q = mdQueue, qi = q ? q.indexOf(mdEditingId) : -1;
        if (q && qi >= 0 && qi < q.length - 1) {
            const i = mdLocations.findIndex(l => l.id === mdEditingId);
            if (i >= 0) mdLocations[i] = { ...mdLocations[i], district, commune, village, family, branch, officer };
            mdQueueOpen(qi + 1);
        } else {
            mdCloseDialog();
        }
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
let mdDeletingIds = null;   // several (the picked rows)

function mdOpenDeleteDialog(location) {
    mdDeletingIds = null;
    document.getElementById("mdDeleteTitle").textContent = t("masterdata.location.deleteConfirmTitle");
    mdDeletingId = location.id;
    document.getElementById("mdDeleteBody").textContent =
        t("masterdata.location.deleteConfirmBody", { name: location.village || location.district });
    document.getElementById("mdDeleteDialog").classList.add("show");
}

function mdCloseDeleteDialog() {
    document.getElementById("mdDeleteDialog").classList.remove("show");
    mdDeletingId = null;
    mdDeletingIds = null;
}

async function mdConfirmDelete() {
    if (mdDeletingIds) return mdConfirmBulkDelete();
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
// SEVERAL ROWS (owner 17/12/2026): the rows picked in the table (phones:
// tap the row numbers or hold a row; computers: the mouse) get one
// branch / credit officer, or are deleted. Admins only.
// ========================================
const mdPickedRows = () => (mdGrid ? mdGrid.rows() : []).map(i => mdGridRows[i]).filter(Boolean);
// Looks like Spot Check's (owner 18/12/2026): the picked rows cream with a
// gold ✓ number; on phones the bar floats above the status bar.
function mdPaintBulk(n) {
    const bar = document.getElementById("mdBulkBar");
    const on = mdIsAdmin && n > 0;
    const was = !bar.hidden;
    bar.hidden = !on;
    document.body.classList.toggle("md-selecting", on);
    if (on) {
        document.getElementById("mdBulkCount").textContent = t("masterdata.location.bulkPicked", { n: mdFmt(n) });
        const total = mdGridRows.length, all = n >= total;
        const allBtn = document.getElementById("mdBulkAll");
        allBtn.textContent = all ? t("masterdata.location.bulkNone") : t("masterdata.location.bulkAll", { n: mdFmt(total) });
        allBtn.classList.toggle("on", all);
    }
    if (on !== was) requestAnimationFrame(mdFitGrid);
}
let mdBulkMode = null, mdBulkIds = [];
function mdOpenBulk(mode) {
    const rows = mdPickedRows();
    if (!rows.length) return;
    if (mode === "delete") {
        mdDeletingId = null;
        mdDeletingIds = rows.map(l => l.id);
        document.getElementById("mdDeleteTitle").textContent = t("masterdata.location.bulkDeleteTitle", { n: mdFmt(rows.length) });
        document.getElementById("mdDeleteBody").textContent = t("masterdata.location.bulkDeleteBody", { n: mdFmt(rows.length) });
        document.getElementById("mdDeleteDialog").classList.add("show");
        return;
    }
    mdBulkMode = mode;
    mdBulkIds = rows.map(l => l.id);
    const isOfficer = mode === "officer";
    document.getElementById("mdBulkTitle").textContent = t(isOfficer ? "masterdata.location.bulkOfficer" : "masterdata.location.bulkBranch");
    document.getElementById("mdBulkSub").textContent = t("masterdata.location.bulkPicked", { n: mdFmt(rows.length) });
    document.getElementById("mdBulkLabel").textContent = t(isOfficer ? "masterdata.location.fieldOfficer" : "masterdata.location.fieldBranch");
    const sel = document.getElementById("mdBulkSelect");
    const fill = () => {
        if (isOfficer) {
            // one branch picked: its officers; else every officer, by branch
            const branches = [...new Set(rows.map(l => l.branch || ""))];
            const one = branches.length === 1 && branches[0] ? branches[0] : "";
            const list = mdOfficersOf(one);
            if (one) { sel.innerHTML = mdOfficerOptions(list, "", t("masterdata.location.officerPick")); return; }
            const by = new Map();
            list.forEach(o => { const b = o.branch || "-"; if (!by.has(b)) by.set(b, []); by.get(b).push(o); });
            sel.innerHTML = `<option value="">${mdEscapeHtml(t("masterdata.location.officerPick"))}</option>` +
                [...by.keys()].sort().map(b => `<optgroup label="${mdEscapeHtml(b)}">${by.get(b).map(o => `<option value="${mdEscapeHtml(o.name)}">${mdEscapeHtml(o.nameKh ? `${o.name} · ${o.nameKh}` : o.name)}</option>`).join("")}</optgroup>`).join("");
        } else {
            sel.innerHTML = [...document.getElementById("mdFieldBranch").options].map(o =>
                `<option value="${mdEscapeHtml(o.value)}">${mdEscapeHtml(o.value ? o.textContent : t("masterdata.location.branchPick"))}</option>`).join("");
        }
        sel.value = "";
    };
    fill();
    if (isOfficer) mdLoadOfficerList().then(fill);
    document.getElementById("mdBulkDialog").classList.add("show");
}
function mdCloseBulk() {
    document.getElementById("mdBulkDialog").classList.remove("show");
    mdBulkMode = null;
    mdBulkIds = [];
}
async function mdSaveBulk() {
    const value = document.getElementById("mdBulkSelect").value;
    if (!value) return notify(t(mdBulkMode === "officer" ? "masterdata.location.officerPick" : "masterdata.location.branchPick"), "warning");
    try {
        const data = await API.post("/api/address/bulk-update", { ids: mdBulkIds, [mdBulkMode]: value });
        if (!data.ok) return notify(data.message || t("masterdata.location.saveFailed"), "error");
        notify(t("masterdata.location.bulkSaved", { n: mdFmt(data.matched || mdBulkIds.length) }), "success");
        mdCloseBulk();
        mdLoadLocations();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.location.networkError"), "error");
    }
}
async function mdConfirmBulkDelete() {
    const ids = mdDeletingIds || [];
    try {
        const data = await API.post("/api/address/bulk-delete", { ids });
        if (!data.ok) return notify(data.message || t("masterdata.location.deleteFailed"), "error");
        notify(t("masterdata.location.bulkDeleted", { n: mdFmt(data.deleted || 0) }), "success");
        mdCloseDeleteDialog();
        mdLoadLocations();
    } catch (e) {
        console.error(e);
        notify(t("masterdata.location.networkError"), "error");
    }
}
document.getElementById("mdBulkBar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-bulk]");
    if (!b) return;
    if (b.dataset.bulk === "cancel") { if (mdGrid) mdGrid.reset(); return; }
    if (b.dataset.bulk === "edit") { if (mdGrid) mdEditPicked(mdGrid.rows()); return; }
    if (b.dataset.bulk === "all") {
        if (!mdGrid) return;
        if (mdGrid.rows().length >= mdGridRows.length) mdGrid.reset();
        else mdGrid.pickRows(mdGridRows.map((_, i) => i));
        return;
    }
    mdOpenBulk(b.dataset.bulk);
});
document.getElementById("btnMdBulkSave").addEventListener("click", mdSaveBulk);
document.getElementById("btnMdBulkCancel").addEventListener("click", mdCloseBulk);
document.getElementById("mdBulkDialog").addEventListener("click", (e) => { if (e.target.id === "mdBulkDialog") mdCloseBulk(); });
document.getElementById("mdFieldBranch").addEventListener("change", () => mdFillOfficerField(document.getElementById("mdFieldOfficer").value));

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
// the filter sheet's «Clear all», like Loan Completed's: every filter, then close
document.getElementById("mdFilterClearAll").addEventListener("click", () => { mdClearAll(); mdCloseSheet("mdFilterSheet"); });

document.getElementById("mdFilterBtn").addEventListener("click", mdOpenFilterSheet);
document.getElementById("mdFilterDistrict").addEventListener("change", () => mdFillCommunes(document.getElementById("mdFilterCommune").value));
document.getElementById("mdFilterBranch").addEventListener("change", () => mdFillOfficers(document.getElementById("mdFilterOfficer").value));
document.getElementById("mdFilterApply").addEventListener("click", mdApplyFilterSheet);
document.getElementById("mdFilterReset").addEventListener("click", () => {
    document.getElementById("mdFilterDistrict").value = "";
    document.getElementById("mdFilterBranch").value = "";
    mdFillCommunes("");
    mdFillOfficers("");
});
["mdFilterSheet"].forEach(id => {
    document.getElementById(id).addEventListener("click", (e) => {
        if (e.target.id === id || e.target.closest("[data-close]")) mdCloseSheet(id);
    });
});
document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    mdCloseMenu();
    ["mdFilterSheet"].forEach(id => { if (!document.getElementById(id).hidden) mdCloseSheet(id); });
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
    if (e.target.closest("[data-clear-all]")) mdClearAll();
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
    document.getElementById("crThead").innerHTML = `<tr>${MD_GRID_COLS.map(([key, type, label]) => {
        if (key === "_no") return `<th class="cp-no">${mdEscapeHtml(t(label))}</th>`;
        const on = cs && cs.key === key ? (cs.dir > 0 ? " cp-sort-asc" : " cp-sort-desc") : "";
        // the first column after No = the "name" column for cr-colfilter.js
        return `<th data-sort-key="${key}" data-sort-type="${type}" class="${(type === "number" ? "md-num" : "") + (key === "village" ? " md-name-col cr-branch-col" : "") + on}">${mdEscapeHtml(t(label))}</th>`;
    }).join("")}</tr>`;
    document.getElementById("crTbody").innerHTML = rows.map((l, i) =>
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
document.getElementById("crThead").addEventListener("click", (e) => {
    const th = e.target.closest("th[data-sort-key]");
    if (!th || e.target.closest(".cr-colf-btn") || e.offsetX > th.clientWidth - 8) return;   // the right edge = resize
    const key = th.dataset.sortKey;
    const cs = mdColSort(mdState.sort);
    mdGridSort(key, cs && cs.key === key ? -cs.dir : (key === "family" ? -1 : 1));
});

if (window.XLGrid) {
    mdGrid = XLGrid.create({
        statusEl: document.getElementById("mdStatus"),
        table: document.getElementById("mdGrid"),
        body: document.getElementById("crTbody"),
        head: document.getElementById("crThead"),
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
        onChange: mdPaintBulk,
        tap: i => { const r = mdGridRows[i]; if (r) mdOpenDetail(r); },   // phones: the details sheet
        open: mdIsAdmin ? (i => { const l = mdGridRows[i]; if (l) mdOpenDialog(l); }) : undefined,
        items: n => (!mdIsAdmin || !n ? [] : n === 1 ? [
            { id: "mdEdit", label: t("masterdata.location.editBtn"), ico: "✎" },
            { id: "mdDelete", label: t("masterdata.location.deleteBtn"), ico: "🗑" },
        ] : [
            { id: "mdEditMany", label: t("masterdata.location.bulkEdit", { n: mdFmt(n) }), ico: "✎" },
            { id: "mdBulkOfficer", label: t("masterdata.location.bulkOfficer"), ico: "👤" },
            { id: "mdBulkBranch", label: t("masterdata.location.bulkBranch"), ico: "⌂" },
            { id: "mdBulkDelete", label: `${t("masterdata.location.deleteBtn")} (${mdFmt(n)})`, ico: "🗑" },
        ]),
        onItem: (id, rows) => {
            if (id === "mdEditMany") return mdEditPicked(rows);
            if (id === "mdBulkOfficer") return mdOpenBulk("officer");
            if (id === "mdBulkBranch") return mdOpenBulk("branch");
            if (id === "mdBulkDelete") return mdOpenBulk("delete");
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

// ▾ column filters on the header (cr-colfilter.js), like the other pages;
// its sort A→Z / Z→A is the page's own. The status bar and the export
// follow the rows they leave.
function mdVisibleRows() {
    const body = document.getElementById("crTbody");
    return [...body.rows].filter(tr => tr.dataset.i != null && !tr.classList.contains("cr-colf-hide")).map(tr => mdGridRows[Number(tr.dataset.i)]).filter(Boolean);
}
if (window.CRColFilter) {
    CRColFilter.init({ sort: (key, type, dir) => mdGridSort(key, dir), items: () => null });
    let colfTimer = null;
    new MutationObserver(() => {
        clearTimeout(colfTimer);
        colfTimer = setTimeout(() => { const rows = mdVisibleRows(); mdRenderStatus(rows); }, 30);
    }).observe(document.getElementById("crTbody"), { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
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
    // space from the nav top to the screen bottom (the phone nav floats above it)
    const navH = window.cmNavSpace ? window.cmNavSpace() : nav ? (r => r.height ? Math.max(0, Math.round(window.innerHeight - r.top)) : 0)(nav.getBoundingClientRect()) : 0;
    const st = document.getElementById("mdStatus");
    const stH = st && !st.hidden ? Math.round(st.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--md-nav-h", `${navH}px`);
    document.documentElement.style.setProperty("--md-st-h", `${stH}px`);
    // phones: the floating bar of the picked rows must not hide the last rows
    const bb = document.getElementById("mdBulkBar");
    const bbH = bb && !bb.hidden && !document.body.classList.contains("cm-rb-on") ? Math.round(bb.getBoundingClientRect().height) + 10 : 0;
    const wrap = document.getElementById("mdGridWrap");
    if (wrap.hidden) return;
    const top = wrap.getBoundingClientRect().top + window.scrollY;
    wrap.style.height = `${Math.max(240, window.innerHeight - top - navH - stH - bbH - 10)}px`;
}
window.addEventListener("resize", mdFitGrid);
window.addEventListener("cm-navtoggle", mdFitGrid); // bottom nav auto-hid / came back
new MutationObserver(mdFitGrid).observe(document.getElementById("bottomnav-container"), { childList: true });
if (window.ResizeObserver) new ResizeObserver(mdFitGrid).observe(document.querySelector(".md-toolbar"));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(mdFitGrid);

const MD_XL = {
    mdExportExcel: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    mdExportPdf: '<path d="M4.5 2.5h7l4 4v11h-11z" fill="var(--rb-xl-bg)" stroke="currentColor" stroke-linejoin="round"/><path d="M11.5 2.5v4h4" fill="none" stroke="currentColor" stroke-linejoin="round"/><rect x="2" y="10" width="12" height="6" rx="1" fill="#D93025"/><text x="8" y="14.7" text-anchor="middle" font-size="4.6" font-weight="700" font-family="Arial,sans-serif" fill="#fff">PDF</text>',
    btnMdAdd: '<rect x="2.5" y="3.5" width="12" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11.5h12M7 3.5v13" stroke="currentColor" opacity=".45"/><circle cx="14.5" cy="14.5" r="4" fill="#1E7B45"/><path d="M14.5 12.3v4.4M12.3 14.5h4.4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    mdRbFind: '<rect x="2.5" y="3.5" width="12" height="11" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11h12M6.5 3.5v11" stroke="currentColor" opacity=".45"/><circle cx="13" cy="12.5" r="3.3" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M15.4 14.9l2.6 2.6" stroke="var(--rb-xl-blue)" stroke-width="1.9" stroke-linecap="round"/>',
    mdFilterBtn: '<path d="M2.5 3.5h15l-5.8 7v5.2l-3.4 1.8v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/>',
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
                { key: "ribbon.gSortFilter", els: () => [document.getElementById("mdRbFind"), document.getElementById("mdRbClearFilters"), document.getElementById("mdRbClearSort")] },
            ] },
            { id: "admin", key: "ribbon.admin", show: () => mdIsAdmin, groups: [{ key: "masterdata.location.gEdit", els: () => [document.getElementById("btnMdAdd")] }] },
            { id: "view", key: "ribbon.view", groups: [
                { key: "ribbon.gShow", els: () => (mdGrid ? [document.getElementById("mdRbHeadings")] : []) },
                { key: "grid.gGrid", els: () => (mdGrid ? [document.getElementById("mdRbResetWidths"), document.getElementById("mdRbFreeze"), document.getElementById("mdRbUnfreeze")] : []) },
            ] },
        ],
        search: () => document.querySelector(".md-search-row"),
        tips: {
            mdExportExcel: "masterdata.location.exportExcel", mdExportPdf: "masterdata.location.exportPdf",
            mdRbFind: "ribbon.find", mdFilterBtn: "masterdata.location.filter",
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
