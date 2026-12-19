// =========================================================
// SPOT CHECK — list tools (owner, 09/12/2026), like Daily Arrears:
// 1. Header sort: tap a column header → ▲ A→Z, again ▼ Z→A, again off
//    (the Filters sheet's Sort then applies again).
// 2. Column filters: the ▾ button on a header opens a sheet with that
//    column's values (only those left by the other filters), a search,
//    Select all and A→Z / Z→A. Kept in sessionStorage.
// 3. Long press a row (table) or card → multi-select. The bar at the
//    bottom: Edit (the picked checks one after another, ‹ › in the form),
//    Download Word, Export Excel, Export PDF — for the picked checks only.
// Uses spotcheck.js globals: scCurrentRows, scBaseRows, scColText,
// scColType, scRenderList, scOpenForm, scExportExcel, scExportPdf,
// scExportWordBatch, scExportForm, scAllRecords, scRecordToObj, SC_COLS.
// =========================================================
(function () {
    const STORE = "sc_colfilters_v1", SORT_STORE = "sc_headsort_v1";
    const MAX_LIST = 500;
    const t = (k, vars) => {
        let s = window.CMI18n ? CMI18n.t(k) : k;
        Object.entries(vars || {}).forEach(([n, v]) => { s = s.split(`{${n}}`).join(v); });
        return s;
    };
    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const rerender = () => { if (typeof scRenderList === "function") scRenderList(); };

    // ---------- state ----------
    let filters = new Map();      // key -> Set of shown values kept
    let sort = null;              // { key, dir }
    try {
        const raw = JSON.parse(sessionStorage.getItem(STORE) || "{}");
        Object.entries(raw).forEach(([k, v]) => { if (Array.isArray(v)) filters.set(k, new Set(v)); });
        const s = JSON.parse(sessionStorage.getItem(SORT_STORE) || "null");
        if (s && s.key && (s.dir === 1 || s.dir === -1)) sort = s;
    } catch (e) {}
    function save() {
        try {
            const out = {};
            filters.forEach((set, k) => { out[k] = [...set]; });
            sessionStorage.setItem(STORE, JSON.stringify(out));
            sessionStorage.setItem(SORT_STORE, JSON.stringify(sort));
        } catch (e) {}
    }
    const valueOf = (rec, key) => (typeof scColText === "function" ? scColText(rec, key) : String(rec[key] ?? "").trim());
    function match(rec, exceptKey) {
        for (const [key, set] of filters) {
            if (key === exceptKey) continue;
            if (!set.has(valueOf(rec, key))) return false;
        }
        return true;
    }
    const labelOf = key => {
        const c = (window.SC_COLS || (typeof SC_COLS !== "undefined" ? SC_COLS : [])).find(x => x.key === key);
        return c ? t(c.label) : key;
    };

    // ---------- header: sort + filter buttons ----------
    function decorate() {
        document.querySelectorAll("#scTableWrap th[data-sort-key]").forEach(th => {
            let btn = th.querySelector(".sc-colf-btn");
            if (!btn) {
                btn = document.createElement("button");
                btn.type = "button";
                btn.className = "sc-colf-btn";
                btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg>';
                th.appendChild(btn);
            }
            const on = filters.has(th.dataset.sortKey);
            btn.classList.toggle("on", on);
            btn.title = t("spotcheck.colf.open");
            btn.setAttribute("aria-label", t("spotcheck.colf.open"));
            th.classList.toggle("sc-colf-active", on);
        });
    }

    function setSort(state) {
        sort = state;
        save();
        rerender();
    }

    document.addEventListener("click", e => {
        const btn = e.target.closest("#scTableWrap .sc-colf-btn");
        if (btn) { e.preventDefault(); e.stopPropagation(); openSheet(btn.closest("th")); return; }
        const th = e.target.closest("#scTableWrap th[data-sort-key]");
        if (!th) return;
        const key = th.dataset.sortKey;
        if (!sort || sort.key !== key) setSort({ key, dir: 1 });
        else if (sort.dir === 1) setSort({ key, dir: -1 });
        else setSort(null);
    });

    // ---------- the filter sheet ----------
    let sheet = null, cur = null;
    function sortValues(vals, type) {
        const num = v => parseFloat(String(v).replace(/,/g, ""));
        const iso = v => (typeof scStoredToIso === "function" ? scStoredToIso(v) : v) || "";
        return vals.sort((a, b) => {
            if (a === "") return 1;
            if (b === "") return -1;
            if (type === "number" && !isNaN(num(a)) && !isNaN(num(b))) return num(a) - num(b);
            if (type === "date") return iso(a).localeCompare(iso(b));
            return a.localeCompare(b);
        });
    }
    function ensureSheet() {
        if (sheet) return sheet;
        sheet = document.createElement("div");
        sheet.className = "sc-colf-wrap";
        sheet.hidden = true;
        sheet.innerHTML = `
            <div class="sc-colf-dim" data-colf-close></div>
            <div class="sc-colf-sheet" role="dialog" aria-modal="true">
                <div class="sc-colf-head"><b class="sc-colf-title"></b><button type="button" class="sc-colf-x" data-colf-close aria-label="close">✕</button></div>
                <div class="sc-colf-sort"><button type="button" data-colf-sort="1"></button><button type="button" data-colf-sort="-1"></button></div>
                <input type="search" class="sc-colf-search" autocomplete="off">
                <label class="sc-colf-all"><input type="checkbox"> <span></span></label>
                <div class="sc-colf-list"></div>
                <div class="sc-colf-more"></div>
                <div class="sc-colf-actions"><button type="button" class="sc-colf-clear"></button><button type="button" class="sc-colf-ok"></button></div>
            </div>`;
        document.body.appendChild(sheet);
        sheet.addEventListener("click", e => {
            if (e.target.closest("[data-colf-close]")) return closeSheet();
            const s = e.target.closest("[data-colf-sort]");
            if (s) { closeSheet(); return setSort({ key: cur.key, dir: Number(s.dataset.colfSort) }); }
            if (e.target.closest(".sc-colf-clear")) { filters.delete(cur.key); return applySheet(); }
            if (e.target.closest(".sc-colf-ok")) {
                if (!cur.checked.size) return;
                if (cur.all.every(x => cur.checked.has(x.v))) filters.delete(cur.key);
                else filters.set(cur.key, new Set(cur.checked));
                return applySheet();
            }
        });
        sheet.querySelector(".sc-colf-list").addEventListener("change", e => {
            const cb = e.target.closest("input[data-v]");
            if (!cb) return;
            if (cb.checked) cur.checked.add(cb.dataset.v); else cur.checked.delete(cb.dataset.v);
            syncAll();
        });
        sheet.querySelector(".sc-colf-all input").addEventListener("change", e => {
            visible().forEach(x => { if (e.target.checked) cur.checked.add(x.v); else cur.checked.delete(x.v); });
            renderSheet();
        });
        sheet.querySelector(".sc-colf-search").addEventListener("input", e => { cur.q = e.target.value.trim().toLowerCase(); renderSheet(); });
        document.addEventListener("keydown", e => { if (e.key === "Escape" && sheet && !sheet.hidden) closeSheet(); });
        return sheet;
    }
    const visible = () => (cur.q ? cur.all.filter(x => (x.v || t("spotcheck.colf.blank")).toLowerCase().includes(cur.q)) : cur.all);
    function syncAll() {
        const vis = visible();
        const box = sheet.querySelector(".sc-colf-all input");
        const n = vis.filter(x => cur.checked.has(x.v)).length;
        box.checked = vis.length > 0 && n === vis.length;
        box.indeterminate = n > 0 && n < vis.length;
        sheet.querySelector(".sc-colf-ok").disabled = cur.checked.size === 0;
    }
    function renderSheet() {
        const vis = visible();
        sheet.querySelector(".sc-colf-all span").textContent = t(cur.q ? "spotcheck.colf.selectAllResults" : "spotcheck.colf.selectAll");
        sheet.querySelector(".sc-colf-list").innerHTML = vis.length ? vis.slice(0, MAX_LIST).map(x => `
            <label class="sc-colf-item"><input type="checkbox" data-v="${esc(x.v)}" ${cur.checked.has(x.v) ? "checked" : ""}>
            <span class="sc-colf-v${x.v ? "" : " blank"}">${esc(x.v || t("spotcheck.colf.blank"))}</span><small>${x.n.toLocaleString()}</small></label>`).join("")
            : `<div class="sc-colf-none">${esc(t("spotcheck.colf.none"))}</div>`;
        sheet.querySelector(".sc-colf-more").textContent = vis.length > MAX_LIST ? t("spotcheck.colf.more", { n: (vis.length - MAX_LIST).toLocaleString() }) : "";
        syncAll();
    }
    function openSheet(th) {
        ensureSheet();
        const key = th.dataset.sortKey;
        const type = th.dataset.sortType || "text";
        const base = typeof scBaseRows !== "undefined" ? scBaseRows : [];
        const counts = new Map();
        base.forEach(r => { if (!match(r, key)) return; const v = valueOf(r, key); counts.set(v, (counts.get(v) || 0) + 1); });
        const active = filters.get(key);
        if (active) active.forEach(v => { if (!counts.has(v)) counts.set(v, 0); });
        const all = sortValues([...counts.keys()], type).map(v => ({ v, n: counts.get(v) }));
        cur = { key, type, all, q: "", checked: new Set(active ? [...active] : all.map(x => x.v)) };
        sheet.querySelector(".sc-colf-title").textContent = labelOf(key);
        sheet.querySelector('[data-colf-sort="1"]').textContent = t(type === "text" ? "spotcheck.colf.sortAZ" : "spotcheck.colf.sortAsc");
        sheet.querySelector('[data-colf-sort="-1"]').textContent = t(type === "text" ? "spotcheck.colf.sortZA" : "spotcheck.colf.sortDesc");
        sheet.querySelector(".sc-colf-clear").textContent = t("spotcheck.colf.clear");
        sheet.querySelector(".sc-colf-clear").disabled = !active;
        sheet.querySelector(".sc-colf-ok").textContent = t("spotcheck.colf.ok");
        const search = sheet.querySelector(".sc-colf-search");
        search.value = "";
        search.placeholder = t("spotcheck.colf.search");
        renderSheet();
        sheet.hidden = false;
    }
    function closeSheet() { if (sheet) sheet.hidden = true; }
    function applySheet() { save(); closeSheet(); rerender(); }

    // ---------- long press: multi-select ----------
    const ROW_SEL = "#scTableWrap tbody tr[data-index]";
    let sel = null;   // Set of CIFs (survives a re-render / re-sort)
    let timer = null, start = null, longFired = false, skipUntil = 0;

    const host = document.createElement("div");
    host.innerHTML = `
<div class="sc-selbar" id="scSelBar" hidden>
  <div class="sc-selbar-top">
    <span class="sc-seln" id="scSelN">0</span>
    <span class="sc-selbar-tools">
      <button type="button" class="sc-selbtn" id="scSelAll"></button>
      <button type="button" class="sc-selbtn" id="scSelCancel" data-sc-t="common.cancel"></button>
    </span>
  </div>
  <div class="sc-selbar-acts">
    <button type="button" class="sc-selbtn sc-selbtn-main" id="scSelEdit"><span class="ui-ico ui-ico-edit" aria-hidden="true"></span><span data-sc-t="spotcheck.sel.edit"></span></button>
    <button type="button" class="sc-selbtn" id="scSelWord" data-sc-title="spotcheck.sel.word"><img src="/CM_Pro/assets/icons/arrear/export_word.svg" alt=""><span data-sc-t="spotcheck.sel.wordShort"></span></button>
    <button type="button" class="sc-selbtn sc-selbtn-danger" id="scSelDelete"><span class="ui-ico ui-ico-trash" aria-hidden="true"></span><span data-sc-t="spotcheck.sel.delete"></span></button>
  </div>
</div>`;
    document.body.append(...host.children);
    const paintText = () => {
        document.querySelectorAll("[data-sc-t]").forEach(el => { el.textContent = t(el.dataset.scT); });
        document.querySelectorAll("[data-sc-title]").forEach(el => { el.title = t(el.dataset.scTitle); el.setAttribute("aria-label", el.title); });
    };
    paintText();
    window.addEventListener("cm-language-changed", () => { paintText(); decorate(); mark(); });

    const rows = () => (typeof scCurrentRows !== "undefined" ? scCurrentRows : []);
    const cifOf = el => { const r = rows()[Number(el.dataset.index)]; return r ? r.cif : null; };
    // The picked checks, in the list's order (those still on screen).
    const selectedRows = () => rows().filter(r => sel && sel.has(r.cif));

    // the bottom nav auto-hid / came back: move the bar with it
    window.addEventListener("cm-navtoggle", () => { if (sel) requestAnimationFrame(mark); });

    function mark() {
        paintMenu();
        document.body.classList.toggle("sc-selecting", !!sel);
        document.querySelectorAll(ROW_SEL).forEach(el => el.classList.toggle("sc-sel", !!sel && sel.has(cifOf(el))));
        const bar = document.getElementById("scSelBar");
        bar.hidden = !sel;
        if (!sel) return;
        bar.style.bottom = `${bottomH() + 10}px`;
        const picked = selectedRows();
        document.getElementById("scSelN").textContent = t("spotcheck.sel.n", { n: picked.length });
        const total = rows().length;
        const allOn = picked.length >= total;
        const allBtn = document.getElementById("scSelAll");
        allBtn.textContent = allOn ? t("spotcheck.sel.none") : t("spotcheck.sel.all", { n: total.toLocaleString() });
        allBtn.classList.toggle("on", allOn);
        ["scSelEdit", "scSelWord", "scSelDelete"].forEach(id => { document.getElementById(id).disabled = !picked.length; });
    }
    // ⋮ menu: say whether the exports cover the picked checks or the list.
    function paintMenu() {
        const MENU = [["btnScExportExcel", "spotcheck.exportExcel", "spotcheck.menu.reportHint"],
                      ["btnScExportPdf", "spotcheck.exportPdf", "spotcheck.menu.reportHint"],
                      ["btnScExportWordAll", "spotcheck.wordBatch", "spotcheck.menu.formsHint"]];
        const n = sel ? selectedRows().length : 0;
        MENU.forEach(([id, key, hint]) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            const label = btn.querySelector(".sc-menu-txt > span");
            const sub = btn.querySelector(".sc-menu-sub");
            if (label) label.textContent = n && id === "btnScExportWordAll" ? t("spotcheck.menu.wordSel", { n }) : t(key);
            if (sub) sub.textContent = n ? t("spotcheck.menu.selHint", { n }) : t(hint);
            btn.classList.toggle("sc-menu-sel", !!n);
        });
    }
    function toggle(cif) {
        if (!sel || !cif) return;
        if (sel.has(cif)) sel.delete(cif); else sel.add(cif);
        if (!sel.size) sel = null;
        mark();
    }
    function endSelect() { sel = null; mark(); }

    document.addEventListener("pointerdown", e => {
        const el = e.target.closest(ROW_SEL);
        if (!el || e.target.closest("[data-stop]")) return;
        // computers: the table works like Excel (right-click menu), no hold
        const inTable = el.tagName === "TR" && !!window.scGrid;
        if (e.pointerType === "mouse" && inTable) return;
        if (sel && !inTable) return;
        start = { x: e.clientX, y: e.clientY };
        clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            longFired = true;
            if (navigator.vibrate) navigator.vibrate(15);
            const cif = cifOf(el);
            if (!cif) return;
            try { window.getSelection().removeAllRanges(); } catch (err) { /* ignore */ }
            if (!sel) sel = new Set();
            sel.add(cif);
            mark();
            tipDone();
            // phones: only the selection bar, no menu (owner, 12/2026)
        }, 450);
    });
    document.addEventListener("pointermove", e => {
        if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) { clearTimeout(timer); timer = null; }
    });
    ["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, () => {
        clearTimeout(timer);
        timer = null;
        if (longFired) { longFired = false; skipUntil = Date.now() + 250; }
    }));
    // Before the list's own handlers: swallow the long press's click; while
    // selecting, a tap only picks / unpicks.
    document.addEventListener("click", e => {
        // the click of the hold's lift, wherever it lands (the bar or the
        // grid's menu can come up under the finger)
        if (Date.now() < skipUntil) { e.stopPropagation(); e.preventDefault(); return; }
        const el = e.target.closest(ROW_SEL);
        if (!el) return;
        // the tap that closed the grid's menu picks nothing
        if (el.tagName === "TR" && window.scGrid && window.scGrid.eatTap()) { e.stopPropagation(); e.preventDefault(); return; }
        if (sel && !e.target.closest("[data-stop]")) { e.stopPropagation(); e.preventDefault(); toggle(cifOf(el)); }
    }, true);
    document.addEventListener("contextmenu", e => { if (e.target.closest(ROW_SEL)) e.preventDefault(); });
    // A long press on a row must select the row, never its text.
    document.addEventListener("selectstart", e => {
        const n = e.target.nodeType === 3 ? e.target.parentElement : e.target;
        if (n && n.closest && n.closest(ROW_SEL)) e.preventDefault();
    });

    document.getElementById("scSelCancel").addEventListener("click", endSelect);
    document.getElementById("scSelAll").addEventListener("click", () => {
        const all = rows();
        if (selectedRows().length >= all.length) return endSelect();
        sel = new Set(all.map(r => r.cif));
        mark();
    });
    // Reports (Excel / PDF) live in the ⋮ menu; the bar keeps Edit,
    // Download form and Delete (owner, 10/12/2026).
    document.getElementById("scSelDelete").addEventListener("click", () => {
        const r = selectedRows();
        if (r.length) scOpenDeleteMany(r.map(x => x.cif), endSelect);
    });
    document.getElementById("scSelWord").addEventListener("click", e => {
        const r = selectedRows();
        if (!r.length) return;
        // One check: its form straight away; several: one .zip.
        if (r.length === 1) scExportForm(r[0], e.currentTarget);
        else scExportWordBatch(r);
    });

    // ---------- Edit the picked checks one after another ----------
    let queue = null, qi = 0, hold = false;
    document.getElementById("scSelEdit").addEventListener("click", () => {
        const r = selectedRows();
        if (!r.length) return;
        queue = r.map(x => x.cif);
        qi = 0;
        endSelect();
        openAt(0);
    });
    function recOf(cif) {
        const raw = (typeof scAllRecords !== "undefined" ? scAllRecords : []).find(x => x.k === cif);
        return raw && typeof scRecordToObj === "function" ? scRecordToObj(raw) : null;
    }
    function openAt(i) {
        if (!queue || i < 0 || i >= queue.length) return;
        const rec = recOf(queue[i]);
        if (!rec) return;
        qi = i;
        hold = true;          // scOpenForm → formOpened keeps the queue
        scOpenForm(rec);
        hold = false;
    }
    function navEl() {
        let nav = document.getElementById("scFormNav");
        if (nav) return nav;
        const title = document.getElementById("formPanelTitle");
        if (!title) return null;
        nav = document.createElement("div");
        nav.className = "sc-form-nav";
        nav.id = "scFormNav";
        nav.hidden = true;
        nav.innerHTML = `<button type="button" class="sc-form-nav-btn" data-nav="-1" aria-label="prev">‹</button><span class="sc-form-nav-n"></span><button type="button" class="sc-form-nav-btn" data-nav="1" aria-label="next">›</button>`;
        title.after(nav);
        nav.addEventListener("click", e => {
            const b = e.target.closest("[data-nav]");
            if (!b) return;
            // Unsaved changes: ask before moving on (audit 09/12/2026).
            if (dirty() && !window.confirm(t("spotcheck.sel.unsaved"))) return;
            openAt(qi + Number(b.dataset.nav));
        });
        return nav;
    }
    // The form as it opened, to tell whether it was changed since.
    let snapshot = null;
    // scFormToArray stamps "now" into the timestamp field — blank it so an
    // untouched form compares equal to its snapshot.
    const formState = () => {
        try {
            const a = scFormToArray();
            const ts = SC_FIELD_ORDER.indexOf("timestamp");
            if (ts >= 0) a[ts] = "";
            return JSON.stringify(a);
        } catch (e) { return null; }
    };
    const dirty = () => snapshot !== null && formState() !== snapshot;
    function formOpened(rec) {
        snapshot = null;
        setTimeout(() => { snapshot = formState(); }, 0);
        const nav = navEl();
        if (!nav) return;
        if (!queue || !rec || queue[qi] !== rec.cif) { if (!hold) queue = null; }
        nav.hidden = !queue || queue.length < 2;
        if (nav.hidden) return;
        nav.querySelector(".sc-form-nav-n").textContent = `${qi + 1} / ${queue.length}`;
        nav.querySelector('[data-nav="-1"]').disabled = qi === 0;
        nav.querySelector('[data-nav="1"]').disabled = qi >= queue.length - 1;
    }
    let saving = false;
    function formClosed() {
        if (saving || hold) return;
        queue = null;
        const nav = document.getElementById("scFormNav");
        if (nav) nav.hidden = true;
    }
    function holdQueue() { saving = true; }
    function afterSave(cif) {
        saving = false;
        if (!queue) return;
        const i = queue.indexOf(cif);
        if (i >= 0 && i < queue.length - 1) openAt(i + 1);
        else queue = null;
    }

    // "N checks" bar freezes under the top bar when the page scrolls up
    // (owner, 10/12/2026); the table then fills the space between that
    // bar and the bottom nav, so its own header row stays in view too.
    // Phones (no ribbon): the search / filter / + card is the bar that
    // pins (the "N checks" bar is gone, owner 12/2026).
    const pinBar = () => document.querySelector(document.body.classList.contains("cm-rb-on") ? ".sc-results-bar" : ".sc-head-card");
    // the bottom nav plus the phone status bar sitting on it
    function bottomH() {
        const nav = document.querySelector(".bottom-nav");
        const navR = nav && getComputedStyle(nav).position === "fixed" && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
        const navH = window.cmNavSpace ? window.cmNavSpace() : (navR && navR.height && navR.top < window.innerHeight ? window.innerHeight - navR.top : 0);
        document.documentElement.style.setProperty("--sc-nav-h", Math.round(navH) + "px");
        const st = document.getElementById("scStatus");
        const stH = st && getComputedStyle(st).display !== "none" ? st.getBoundingClientRect().height : 0;
        return navH + stH;
    }
    // Computers (ribbon on, owner 16/12/2026), like Daily Arrear: the page
    // itself does not scroll — the ribbon on top, the table filling the
    // rest down to the status bar, so there is one scrollbar (the table's)
    // and its horizontal one sits just above the status bar.
    function fitPc() {
        const wrap = document.getElementById("scTableWrap");
        const main = document.querySelector(".sc-main");
        const below = bottomH();
        if (main) main.style.paddingBottom = Math.round(below) + "px";
        if (!wrap) return;
        const sc = document.scrollingElement;
        if (sc && sc.scrollTop) sc.scrollTop = 0;
        const h = window.innerHeight - wrap.getBoundingClientRect().top - below - 8;
        // a fixed height, not just a cap: the box reaches the status bar
        // even with a few rows, so the horizontal scrollbar always sits
        // right above it (like Daily Arrears, owner 19/12/2026)
        wrap.style.maxHeight = wrap.style.height = Math.max(200, Math.round(h)) + "px";
    }
    function fitTable() {
        if (document.body.classList.contains("cm-rb-on")) { fitPc(); return; }
        const main = document.querySelector(".sc-main");
        if (main && main.style.paddingBottom) main.style.paddingBottom = "";
        const wrap0 = document.getElementById("scTableWrap");
        if (wrap0 && wrap0.style.height) wrap0.style.height = "";
        const bar = pinBar();
        const top = document.querySelector(".topbar");
        const topH = top && getComputedStyle(top).position === "fixed" ? top.getBoundingClientRect().bottom : 0;
        document.documentElement.style.setProperty("--sc-stick-top", Math.max(0, Math.round(topH)) + "px");
        const wrap = document.getElementById("scTableWrap");
        const below = bottomH();  // also places the phone status bar
        if (!bar || !wrap) return;
        const barH = bar.getBoundingClientRect().height + parseFloat(getComputedStyle(bar).marginBottom || 0);
        const h = window.innerHeight - topH - barH - below - 10;
        wrap.style.maxHeight = Math.max(240, Math.round(h)) + "px";
    }
    // The top bar / bottom nav are injected by the page loader, maybe after
    // the first render: measure again on load and (once a frame) on scroll.
    let fitQueued = false;
    const fitSoon = () => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitTable(); }); };
    ["resize", "orientationchange", "load", "cm-navtoggle"].forEach(ev => window.addEventListener(ev, fitSoon));
    // what sits above the table changes height (ribbon collapsed, filter
    // chips, the tip): fit again
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(fitSoon);
        const watch = () => document.querySelectorAll(".sc-head-card, .sc-sel-tip, .sc-hint, .sc-status").forEach(el => { if (!el.dataset.scFit) { el.dataset.scFit = "1"; ro.observe(el); } });
        watch();
        new MutationObserver(() => { watch(); fitSoon(); }).observe(document.querySelector(".sc-main") || document.body, { childList: true });
    }
    document.addEventListener("scroll", fitSoon, { capture: true, passive: true });

    // Like Daily Arrears (arrears-scroll.js onBoxScroll): scrolling the
    // table down first scrolls the page so the "N checks" bar pins.
    let tableTop = 0;
    document.addEventListener("scroll", e => {
        const box = e.target;
        if (!box || box.id !== "scTableWrap") return;
        const prev = tableTop;
        tableTop = box.scrollTop;
        if (tableTop <= prev) return;
        const bar = pinBar();
        if (!bar) return;
        const stick = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sc-stick-top")) || 0;
        const by = bar.getBoundingClientRect().top - stick;
        if (by <= 1) return;
        const scroller = document.body.scrollHeight > window.innerHeight + 2 ? document.body : document.scrollingElement;
        scroller.scrollBy({ top: by, behavior: "smooth" });
    }, { capture: true, passive: true });

    // ---------- one-time tip: long-press to pick several (owner, 10/12/2026) ----------
    const TIP_STORE = "sc_tip_select";
    const tipSeen = () => { try { return localStorage.getItem(TIP_STORE) === "1"; } catch (e) { return false; } };
    function tipDone() {
        try { localStorage.setItem(TIP_STORE, "1"); } catch (e) {}
        document.getElementById("scSelTip")?.remove();
    }
    function showTip() {
        if (tipSeen() || document.getElementById("scSelTip") || !rows().length) return;
        const bar = document.querySelector(".sc-results-bar");
        if (!bar) return;
        const tip = document.createElement("div");
        tip.className = "sc-sel-tip";
        tip.id = "scSelTip";
        tip.setAttribute("role", "note");
        tip.innerHTML = `<span class="sc-sel-tip-ico" aria-hidden="true">☝</span><span class="sc-sel-tip-txt"></span><button type="button" class="sc-sel-tip-x"></button>`;
        const paint = () => {
            // computers: the table works like Excel (no hold)
            const pc = window.scGrid && window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches;
            tip.querySelector(".sc-sel-tip-txt").textContent = t(pc ? "spotcheck.tip.selectPc" : "spotcheck.tip.select");
            const x = tip.querySelector(".sc-sel-tip-x");
            x.textContent = t("spotcheck.tip.ok");
        };
        paint();
        window.addEventListener("cm-language-changed", paint);
        tip.querySelector(".sc-sel-tip-x").addEventListener("click", tipDone);
        bar.after(tip);
    }

    function afterRender() {
        showTip();
        fitTable();
        decorate();
        if (sel) {
            // Drop picks no longer on screen (a filter / search changed).
            const on = new Set(rows().map(r => r.cif));
            sel = new Set([...sel].filter(c => on.has(c)));
            if (!sel.size) sel = null;
        }
        mark();
    }

    // ---------- ☰ Columns: show / hide table columns (owner, 10/12/2026) ----------
    let openCols = null;
    (function columns() {
        const bar = document.querySelector(".sc-results-bar");
        const toggle = document.getElementById("scViewToggle");
        if (!bar || !toggle || typeof scVisibleCols !== "function") return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sc-cols-btn";
        btn.id = "scColsBtn";
        btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="15" y1="4" x2="15" y2="20"/></svg><span class="sc-cols-txt"></span>';
        toggle.before(btn);
        const pop = document.createElement("div");
        pop.className = "sc-cols-pop";
        pop.hidden = true;
        pop.setAttribute("role", "dialog");
        document.body.appendChild(pop);

        const paint = () => {
            btn.querySelector(".sc-cols-txt").textContent = t("spotcheck.cols.btn");
            btn.title = t("spotcheck.cols.title");
            btn.setAttribute("aria-label", btn.title);
        };
        const build = () => {
            const shown = new Set(scVisibleCols().map(c => c.key));
            pop.innerHTML = `<div class="sc-cols-head"><b>${esc(t("spotcheck.cols.title"))}</b><button type="button" class="sc-cols-reset">${esc(t("spotcheck.cols.reset"))}</button></div>`
                + SC_COLS.map(c => {
                    const fixed = c.key === SC_FROZEN_COL;
                    return `<label class="sc-cols-item${fixed ? " fixed" : ""}"><input type="checkbox" value="${esc(c.key)}"${shown.has(c.key) ? " checked" : ""}${fixed ? " disabled" : ""}><span>${esc(t(c.label))}</span></label>`;
                }).join("");
        };
        let anchor = btn;
        const place = () => {
            const r = anchor.getBoundingClientRect();
            pop.style.top = `${Math.round(r.bottom + 6)}px`;
            pop.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
        };
        const open = (from) => { anchor = from && from.getBoundingClientRect ? from : btn; build(); pop.hidden = false; place(); btn.classList.add("on"); };
        const close = () => { pop.hidden = true; btn.classList.remove("on"); };
        btn.addEventListener("click", e => { e.stopPropagation(); if (pop.hidden) open(); else close(); });
        openCols = open;
        pop.addEventListener("change", e => {
            const box = e.target.closest("input[type=checkbox]");
            if (!box) return;
            const hidden = new Set(SC_COLS.filter(c => c.key !== SC_FROZEN_COL && !pop.querySelector(`input[value="${c.key}"]`).checked).map(c => c.key));
            scSetHiddenCols(hidden);
            rerender();
        });
        pop.addEventListener("click", e => {
            if (!e.target.closest(".sc-cols-reset")) return;
            scSetHiddenCols(new Set(SC_COLS_DEFAULT_HIDDEN));
            build();
            rerender();
        });
        document.addEventListener("click", e => { if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) close(); });
        document.addEventListener("keydown", e => { if (e.key === "Escape" && !pop.hidden) close(); });
        window.addEventListener("resize", () => { if (!pop.hidden) place(); });
        window.addEventListener("scroll", () => { if (!pop.hidden) place(); }, { capture: true, passive: true });
        window.addEventListener("cm-language-changed", () => { paint(); if (!pop.hidden) build(); });
        paint();
    })();

    window.SCList = {
        openCols: from => openCols && openCols(from),
        match: rec => match(rec),
        sortState: () => sort,
        clearSort() { sort = null; save(); },
        active: () => [...filters.keys()],
        label: labelOf,
        values: key => [...(filters.get(key) || [])],
        remove(key) { filters.delete(key); save(); rerender(); },
        clear() { filters = new Map(); save(); },
        sortBy(key, dir) { setSort(key ? { key, dir: dir === -1 ? -1 : 1 } : null); },
        endSelect,
        afterRender, formOpened, formClosed, holdQueue, afterSave,
        selected: () => (sel ? selectedRows() : null),
        // Edit (N) from the computer's right-click menu: the same one-by-one
        // queue as the phone bar's Edit (Save opens the next one).
        editQueue(cifs) { if (!cifs || !cifs.length) return; queue = cifs.slice(); qi = 0; endSelect(); openAt(0); },
        // A chunk of rows / cards was added: mark picks, header buttons.
        refresh() { decorate(); mark(); },
        isDirty: () => dirty()
    };
})();
