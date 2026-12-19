// ========================================
// Master Data > Edit Out-of-Area Arrears — កែសម្រួលឥណទានយឺតយ៉ាវក្រៅតំបន់
// Its own page, running the shared editor (assets/js/outarea-editor.js)
// on just the rows it needs: GET /api/arreast24byco/outarea returns the
// NoCoRespone loans plus each branch's officers, instead of every
// arrears row the Daily Arrears page loads.
// Upload roles (Admin / User) only — same rule as the backend's
// save / delete; anyone else is sent back to Master Data.
// ========================================

const oaUser = (() => {
    try {
        return JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}");
    } catch (e) {
        return {};
    }
})();
const oaRole = String(oaUser.role || "").toLowerCase();
const oaCanEdit = oaRole === "admin" || oaRole === "user";

if (!oaCanEdit) location.replace("/CM_Pro/pages/masterdata/index.html");

const t = (key) => (window.CMI18n ? CMI18n.t(key) : key);

let oaRows = [];
const oaOfficersByBranch = new Map();

OutAreaEditor.init({
    token: () => API.getToken(),
    getCandidateRows: () => oaRows,
    getAllRows: () => oaRows,
    getOfficerNames: branch => oaOfficersByBranch.get(branch) || [],
    canEdit: oaCanEdit,
    standalone: true,
    onCounts: (view, n) => { oaPaintHero(view, n); if (window.oaStatusCounts) window.oaStatusCounts(view, n); },
    onRender: () => requestAnimationFrame(() => { if (window.oaPaintStatus) window.oaPaintStatus(); }),
    // the View tab's Headings / Unfreeze follow the grid (outarea-ribbon.js)
    onGridLayout: st => { if (window.oaPaintViewBtns) window.oaPaintViewBtns(st); },
    // A saved loan leaves the NoCoRespone list on its own (its row object
    // is patched); Daily Arrears' cached rows are now out of date, so
    // drop them and it reloads on its next visit.
    onSaved: () => {
        try {
            sessionStorage.removeItem("arrears_raw_rows_cache_v1");
            sessionStorage.removeItem("arrears_raw_rows_cache_v1_own");
        } catch (e) {}
    }
});

// Summary card: loans still to move, saved moves, branches involved.
function oaPaintHero(view, n) {
    const set = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = Number.isFinite(v) ? v.toLocaleString() : "-";
    };
    if (view === "edited") return set("oaPhEdited", n);
    set("oaPhToEdit", n);
    const todo = oaRows.filter(r => (r.coResponse || "").toLowerCase().includes("nocorespone"));
    set("oaPhBranches", new Set(todo.map(r => r.branch).filter(Boolean)).size);
    set("oaStBranches", new Set(todo.map(r => r.branch).filter(Boolean)).size);
}

// "2026-10-19 04:06 PM" (Cambodia time) for the data date line.
function oaFormatDateTime(value) {
    const d = new Date(value);
    if (!value || isNaN(d)) return "-";
    const k = new Date(d.getTime() + 7 * 3600 * 1000);
    const pad = n => String(n).padStart(2, "0");
    let h = k.getUTCHours();
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ${pad(h)}:${pad(k.getUTCMinutes())} ${ampm}`;
}

async function oaLoadInfo() {
    try {
        const res = await fetch(`${API.BASE_URL}/api/arreast24byco/info`, {
            headers: { Authorization: `Bearer ${API.getToken()}` }
        });
        const data = await res.json();
        const v = data.ok ? oaFormatDateTime(data.lastUploadAt) : "-";
        document.getElementById("oaPhUpdated").textContent = v;
        const st = document.getElementById("oaStUpdated");   // computers: on the status bar
        if (st) st.textContent = v;
    } catch (e) {
        document.getElementById("oaPhUpdated").textContent = "-";
    }
}

function oaShowState(html) {
    const list = document.getElementById("outAreaTbody");
    if (list) list.innerHTML = `<div class="oa-page-state">${html}</div>`;
}

async function oaLoad() {
    if (!oaCanEdit) return;
    if (typeof showAppLoading === "function") {
        showAppLoading(t("masterdata.outArea.loading"), { progress: true, key: "masterdata:outarea" });
    }
    try {
        const res = await fetch(`${API.BASE_URL}/api/arreast24byco/outarea`, {
            headers: { Authorization: `Bearer ${API.getToken()}` }
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.message || "Failed to load.");

        oaRows = data.rows || [];
        oaOfficersByBranch.clear();
        (data.officers || []).forEach(o => {
            if (!oaOfficersByBranch.has(o.branch)) oaOfficersByBranch.set(o.branch, []);
            oaOfficersByBranch.get(o.branch).push(o.coResponse);
        });
        oaOfficersByBranch.forEach(list => list.sort((a, b) => a.localeCompare(b)));

        OutAreaEditor.open();
    } catch (err) {
        console.error("[outArea page] load failed:", err);
        oaShowState(`${t("masterdata.outArea.loadFailed")}<br><button type="button" id="btnOaRetry">${t("masterdata.outArea.retry")}</button>`);
        document.getElementById("btnOaRetry")?.addEventListener("click", oaLoad);
    } finally {
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

// ---------- Add loans by hand: CIF / LD / LD-CIF ----------
// Any loan, not only the NoCoRespone list: one already with an officer
// (saving moves it), or one not in Daily Arrears yet (the saved move is
// applied by the Excel sync once it appears). A CIF alone lists every LD
// of the customer (GET /api/arreast24byco/find-loans); the ones picked
// open the same reassign screen, which can save them all at once.
const oaManual = {
    btn: document.getElementById("btnOaManual"),
    panel: document.getElementById("oaManualPanel"),
    input: document.getElementById("oaManualLdCif"),
    next: document.getElementById("btnOaManualNext"),
    err: document.getElementById("oaManualErr"),
    results: document.getElementById("oaManualResults")
};
let oaManualItems = [];        // the last search's loans
const oaManualPicked = new Set(); // their concate keys, ticked

const tv = (key, vars) => {
    let s = t(key);
    Object.entries(vars || {}).forEach(([k, v]) => { s = s.split(`{${k}}`).join(v); });
    return s;
};
const oaEsc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function oaManualError(msg) {
    oaManual.err.textContent = msg || "";
    oaManual.err.hidden = !msg;
}

function oaManualReset() {
    oaManualItems = [];
    oaManualPicked.clear();
    oaManual.results.hidden = true;
    oaManual.results.innerHTML = "";
}

oaManual.btn?.addEventListener("click", () => {
    oaManual.panel.hidden = !oaManual.panel.hidden;
    oaManualError("");
    if (!oaManual.panel.hidden) oaManual.input.focus();
});

async function oaManualGet(path, init) {
    const res = await fetch(`${API.BASE_URL}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${API.getToken()}` }
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || "Lookup failed.");
    return data;
}

// The row the reassign screen works on: today's list row when the loan
// is on it (so a save takes it off "to edit"), else the found one.
function oaManualRow(item) {
    const listed = item.inArrears ? oaRows.find(r => String(r.concate).toUpperCase() === item.concate.toUpperCase()) : null;
    // A copy: the list row itself is only patched on save (listRef).
    const row = { ...(listed || item), listRef: listed || null };
    const co = row.coResponse || "";
    row.manualNote = !item.inArrears
        ? t("arrears.oaManualNotInArrears")
        : (co && !/nocorespone/i.test(co) ? t("arrears.oaManualHasOfficer").replace("{co}", co) : "");
    row.manual = true;
    return row;
}

function oaManualOpenRows(rows) {
    if (!rows.length) return oaManualError(t("arrears.oaManualPickOne"));
    const first = rows[0];
    first.applyGroup = rows.length > 1 ? rows : null;
    oaManual.panel.hidden = true;
    oaManual.input.value = "";
    oaManualReset();
    OutAreaEditor.select(first);
}

function oaManualPaint() {
    const n = oaManualItems.length;
    const picked = oaManualPicked.size;
    const all = picked === n;
    const late = oaManualItems.filter(it => it.inArrears);
    // One customer (a CIF typed): their name once, not on every LD.
    const names = [...new Set(oaManualItems.map(it => it.customer).filter(Boolean))];
    const cifs = [...new Set(oaManualItems.map(it => String(it.concate).split("-")[1]).filter(Boolean))];
    const one = names.length === 1 && cifs.length === 1;
    oaManual.results.innerHTML = `
        <div class="oa-manual-head">
            <div class="oa-manual-who">
                ${one ? `<b>${oaEsc(names[0])}</b><small>CIF ${oaEsc(cifs[0])} · ${oaEsc(tv("arrears.oaManualFound", { n }))}</small>`
                      : `<b>${oaEsc(tv("arrears.oaManualFound", { n }))}</b>`}
            </div>
        </div>
        <div class="oa-manual-quick">
            <button type="button" class="oa-manual-chip${all ? " on" : ""}" data-oa-quick="all">${oaEsc(t(all ? "arrears.oaManualUnselectAll" : "arrears.oaManualSelectAll"))} (${n})</button>
            ${late.length && late.length < n ? `<button type="button" class="oa-manual-chip" data-oa-quick="late">${oaEsc(t("arrears.oaManualOnlyLate"))} (${late.length})</button>` : ""}
        </div>
        <div class="oa-manual-list">${oaManualItems.map(it => {
            const day = parseInt(it.day, 10);
            const co = it.coResponse && !/nocorespone/i.test(it.coResponse) ? it.coResponse : t("arrears.oaManualNoCo");
            const on = oaManualPicked.has(it.concate);
            const ld = String(it.concate).split("-")[0];
            return `
            <label class="oa-manual-item${on ? " on" : ""}">
                <input type="checkbox" data-oa-pick="${oaEsc(it.concate)}"${on ? " checked" : ""}>
                <span class="oa-manual-item-text">
                    <span class="oa-manual-line"><b>${oaEsc(one ? ld : it.concate)}</b>
                        <span class="oa-manual-state ${it.inArrears ? "late" : "os"}">${oaEsc(it.inArrears && Number.isFinite(day) ? tv("arrears.oaManualLate", { n: day }) : t("arrears.oaManualNotLate"))}</span></span>
                    ${one ? "" : `<small class="oa-manual-name">${oaEsc(it.customer || "-")}</small>`}
                    <small>${oaEsc([it.product, it.branch, co].filter(Boolean).join(" · "))}</small>
                </span>
            </label>`;
        }).join("")}</div>
        <div class="oa-manual-bar">
            <span class="oa-manual-bar-n">${oaEsc(tv("arrears.oaManualPicked", { n: picked, total: n }))}</span>
            <button type="button" class="oa-manual-go" id="btnOaManualGo"${picked ? "" : " disabled"}>${oaEsc(tv("arrears.oaManualGo", { n: picked }))}</button>
        </div>`;
    oaManual.results.hidden = false;
}

oaManual.results?.addEventListener("change", e => {
    const key = e.target.dataset?.oaPick;
    if (!key) return;
    if (e.target.checked) oaManualPicked.add(key); else oaManualPicked.delete(key);
    oaManualPaint();
});
oaManual.results?.addEventListener("click", e => {
    const quick = e.target.closest("[data-oa-quick]")?.dataset.oaQuick;
    if (quick === "all") {
        if (oaManualPicked.size === oaManualItems.length) oaManualPicked.clear();
        else oaManualItems.forEach(it => oaManualPicked.add(it.concate));
        return oaManualPaint();
    }
    if (quick === "late") {
        oaManualPicked.clear();
        oaManualItems.filter(it => it.inArrears).forEach(it => oaManualPicked.add(it.concate));
        return oaManualPaint();
    }
    if (e.target.closest("#btnOaManualGo")) {
        oaManualOpenRows(oaManualItems.filter(it => oaManualPicked.has(it.concate)).map(oaManualRow));
    }
});

async function oaManualFind() {
    const q = oaManual.input.value.replace(/\s+/g, "").toUpperCase();
    const isLdCif = /^LD\d{6,}-\d+$/.test(q);
    if (!isLdCif && !/^LD\d{6,}$/.test(q) && !/^\d{3,}$/.test(q)) return oaManualError(t("arrears.oaManualBad"));
    oaManualError("");
    oaManualReset();
    oaManual.next.disabled = true;
    try {
        const data = await oaManualGet(`/api/arreast24byco/find-loans?q=${encodeURIComponent(q)}`);
        oaManualItems = data.items || [];
        if (!oaManualItems.length) {
            // A full LD-CIF not anywhere yet: save it ahead, as before.
            if (isLdCif) {
                return oaManualOpenRows([{ concate: q, customer: t("arrears.oaPreEntered"), location: "", branch: "", coId: "", coResponse: "",
                    manual: true, manualNote: t("arrears.oaManualNotFound") }]);
            }
            return oaManualError(tv("arrears.oaManualNone", { q }));
        }
        if (oaManualItems.length === 1) return oaManualOpenRows([oaManualRow(oaManualItems[0])]);
        oaManualItems.forEach(it => oaManualPicked.add(it.concate));
        oaManualPaint();
    } catch (e) {
        console.error("[outArea page] manual lookup failed:", e);
        oaManualError(t("arrears.oaManualFailed"));
    } finally {
        oaManual.next.disabled = false;
    }
}

oaManual.next?.addEventListener("click", oaManualFind);
oaManual.input?.addEventListener("keydown", e => { if (e.key === "Enter") oaManualFind(); });

oaLoad();
oaLoadInfo();

document.getElementById("btnOaRefresh")?.addEventListener("click", () => {
    oaLoad();
    oaLoadInfo();
});

// ========================================
// PHONES (owner, 12/2026), like Spot Check: search · Filters · + on one
// row, the To edit / Edited switch above the table, the counts in a
// status bar on the bottom nav (no summary card), ⋮ in the top bar
// (Columns, Clear sort, Full screen, Excel, Saved views, Refresh). The
// table fills the screen down to the status bar.
// ========================================
(function oaPhone() {
    const $ = id => document.getElementById(id);
    const E = window.OutAreaEditor;
    const menu = $("oaMenuDropdown"), menuBtn = $("btnOaMenu");
    if (menu && menuBtn) {
        menuBtn.addEventListener("click", e => { e.stopPropagation(); menu.classList.toggle("show"); });
        menu.addEventListener("click", e => { if (e.target.closest("button")) menu.classList.remove("show"); });
        document.addEventListener("click", e => { if (!menu.contains(e.target) && e.target !== menuBtn) menu.classList.remove("show"); });
        document.addEventListener("keydown", e => { if (e.key === "Escape") menu.classList.remove("show"); });
    }
    // after the menu's own click closed it (and the pop-up's outside-click check ran)
    $("oaMenuCols")?.addEventListener("click", () => setTimeout(() => E.openCols(menuBtn)));
    $("oaMenuClearSort")?.addEventListener("click", () => E.clearSort());
    $("oaMenuExcel")?.addEventListener("click", () => E.exportExcel());
    $("oaMenuViews")?.addEventListener("click", () => { if (window.oaViews) window.oaViews.open(); });
    $("oaMenuRefresh")?.addEventListener("click", () => $("btnOaRefresh")?.click());

    // Full screen: only the table (no top bar / bottom nav); the gold
    // button by + (or Esc) goes back.
    function setFull(on) {
        if (document.body.classList.contains("oa-full") === on) return;
        document.body.classList.toggle("oa-full", on);
        $("oaFsExit").hidden = !on;
        const d = document.documentElement;
        try {
            if (on && d.requestFullscreen && !document.fullscreenElement) d.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
            if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
        } catch (e) { /* not allowed: the page still hides its bars */ }
        requestAnimationFrame(oaFit);
        setTimeout(oaFit, 300); // the bars come back a frame later
    }
    $("oaMenuFs")?.addEventListener("click", () => setFull(true));
    $("oaFsExit")?.addEventListener("click", () => setFull(false));
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) setFull(false); });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && document.body.classList.contains("oa-full") && !document.querySelector(".oa-cols-pop:not([hidden]), .cr-colf-wrap:not([hidden]), .xv-sheet:not([hidden])")) setFull(false);
    });

    // Filters: shows / hides the branch chips (badge: a branch is picked).
    $("btnOaFilter")?.addEventListener("click", () => {
        const on = !document.body.classList.contains("oa-filters-open");
        document.body.classList.toggle("oa-filters-open", on);
        $("btnOaFilter").setAttribute("aria-expanded", String(on));
        requestAnimationFrame(oaFit);
    });

    // Status bar: To edit · Edited · Branches; the open tab's count is
    // "shown / all" while something filters it.
    const totals = { candidates: NaN, edited: NaN };
    const fmt = n => (Number.isFinite(n) ? n.toLocaleString() : "-");
    function paintStatus() {
        const view = E.view ? E.view() : "candidates";
        const shown = E.shownCount ? E.shownCount() : NaN;
        ["candidates", "edited"].forEach(v => {
            const b = $(v === "edited" ? "oaStDone" : "oaStTodo");
            if (!b) return;
            const all = totals[v];
            b.textContent = v === view && Number.isFinite(all) && shown < all && $("oaTableWrap") && !$("oaTableWrap").hidden
                ? `${shown.toLocaleString()} / ${all.toLocaleString()}` : fmt(all);
        });
        document.querySelectorAll("[data-oa-st]").forEach(x => x.classList.toggle("active", x.dataset.oaSt === view));
        const badge = $("oaFilterBadge");
        if (badge) badge.hidden = !(E.branchFilter && E.branchFilter());
    }
    window.oaStatusCounts = (view, n) => { totals[view] = n; paintStatus(); };
    window.oaPaintStatus = () => { paintStatus(); oaFit(); };
    document.querySelectorAll("[data-oa-st]").forEach(x => x.addEventListener("click", () => {
        const tab = $(x.dataset.oaSt === "edited" ? "oaTabEdited" : "oaTabCandidates");
        if (tab) tab.click();
    }));
    const body = $("crTbody");
    let q = 0;
    if (body) new MutationObserver(() => { if (!q) q = requestAnimationFrame(() => { q = 0; paintStatus(); }); })
        .observe(body, { attributes: true, attributeFilter: ["class"], subtree: true });

    // The table fills the screen down to the status bar (phones).
    function oaFit() {
        const wrap = $("oaTableWrap");
        const nav = document.querySelector(".bottom-nav");
        const navR = nav && getComputedStyle(nav).position === "fixed" ? nav.getBoundingClientRect() : null;
        const navH = window.cmNavSpace ? window.cmNavSpace() : (navR && navR.height && navR.top < window.innerHeight ? window.innerHeight - navR.top : 0);
        document.documentElement.style.setProperty("--oa-nav-h", `${Math.round(navH)}px`);
        const st = $("oaStatus");
        const stH = st && getComputedStyle(st).display !== "none" ? st.getBoundingClientRect().height : 0;
        document.documentElement.style.setProperty("--oa-bottom", `${Math.round(navH + stH)}px`);
        // computers too (owner 16/12/2026, like Spot Check): the page does not scroll
        // computers: the edit panel beside the list reaches the status bar too
        const det = $("outAreaDetailScreen");
        if (det) {
            const on = document.body.classList.contains("oa-split") && det.style.display !== "none";
            det.style.height = on ? `${Math.max(240, Math.round(window.innerHeight - det.getBoundingClientRect().top - navH - stH - 10))}px` : "";
        }
        const side = $("oaBranchSide");
        if (side) side.style.height = side.hidden ? "" : `${Math.max(200, Math.round(window.innerHeight - side.getBoundingClientRect().top - navH - stH - 10))}px`;
        if (!wrap || wrap.hidden) { if (wrap) wrap.style.maxHeight = wrap.style.height = ""; return; }
        const top = wrap.getBoundingClientRect().top + window.scrollY;
        const h = `${Math.max(240, Math.round(window.innerHeight - top - navH - stH - 10))}px`;
        wrap.style.maxHeight = h;
        // computers: the box reaches the status bar even with a few rows, so the
        // horizontal scroll bar always sits right above it (owner 19/12/2026)
        wrap.style.height = document.body.classList.contains("cm-rb-on") ? h : "";
    }
    window.oaFit = oaFit;
    ["resize", "orientationchange", "load", "cm-navtoggle"].forEach(ev => window.addEventListener(ev, () => requestAnimationFrame(oaFit)));
    const bn = $("bottomnav-container");
    if (bn) new MutationObserver(() => requestAnimationFrame(oaFit)).observe(bn, { childList: true });
})();

// ========================================
// COMPONENT LOADER (topbar + bottomnav)
// ========================================
let oaLoaded = 0;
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
                titleKey: "masterdata.hub.outArea",
                showBack: true,
                showLogo: false,
                showProfile: false
            });
            // Phones: the page's ⋮ goes on the top bar's right (like Spot Check).
            const menuWrap = document.getElementById("oaMenuWrap");
            const topbarRight = document.querySelector("#topbar-container .topbar-right");
            if (menuWrap && topbarRight) topbarRight.insertBefore(menuWrap, topbarRight.firstChild);
            // Belongs under Master Data — Back goes there, not history.back().
            const backBtn = document.getElementById("topbarBackBtn");
            if (backBtn) {
                backBtn.onclick = () => cmNav.back("/CM_Pro/pages/masterdata/index.html");
            }
        }
    } catch (error) {
        console.error(error);
    } finally {
        oaLoaded++;
        if (oaLoaded >= 2) {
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
