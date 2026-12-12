// ========================================
// Daily Arrears — the LD table works like Excel on computers
// Mouse (pointerType "mouse") only; phones / touch keep tap = actions.
//
//   click a cell              active cell (gold box); its column header
//                             and row number light up
//   ↑ ↓ ← →, Tab / Shift+Tab  move           Ctrl/⌘ + arrow  to the edge
//   Home / End                start / end of the row
//   Ctrl+Home / Ctrl+End      first / last cell
//   PageUp / PageDown         one screen     Esc  clear
//   Enter / double-click      the row's actions (Reason Arrear …)
//   Shift+click, Shift+arrow, drag      a range
//   click / drag the No cells whole rows     click / drag headers  columns
//   (Shift+click extends; the "No" header = everything; ↕ at a header's
//   right edge sorts)
//   Shift+Space / Ctrl+Space  row / column of the active cell
//   Ctrl/⌘+A                  every row shown (after search / filters)
//   the header row is row "−1", like Excel's row 1: ↑ from the first
//   row or drag onto it, and Ctrl+C copies the column names with the data
//   Ctrl/⌘+C                  the range as tab-separated text (pastes into Excel)
//   a bar shows Count · Sum · Average · Min · Max of the range
//   Headings (⋮ menu, ticked per device): letters A… over the columns
//   (No = A), Excel's row numbers in a grey gutter left of No (1 = the
//   column names, 2 = the first loan), the corner ◢ = everything; No is
//   then a column like the others. Drag a column's edge to resize it
//   (double-click: auto)
//   right-click             Excel's menu: copy (with headers), sort,
//                           hide / show columns, open the actions,
//                           Freeze Panes
//   Hidden columns (លាក់/បង្ហាញជួរឈរ) are skipped, and left out of copy
//   and the totals.
//
// The selection is kept as indexes into currentRows, not elements: the
// virtual list (arrears-virtual.js) drops and rebuilds rows as the
// table scrolls, and each row it builds is painted again here. Copy
// and the totals read the data, so rows not in the page count too.
// One engine, two tables: makeGrid(model) runs for the LD table and for
// the CIF table (a customer row, then its LDs when opened). The model
// says how rows map to the page: LD rows are currentRows indexes; CIF
// rows are counted down the table as it shows (customer, its open LDs,
// next customer …), so row r of the CIF grid is what you see on line r.
//
// Uses arrears.js globals: currentRows, ldVirtual, cifVirtual, arrGroups,
// arrExpandedGroups, buildGroupTbody, toggleGroup, arrRowTap, setLdSort,
// setCifSort, hiddenColumns, formatRowDateDMY, formatRowDateTime12h,
// formatPhone, balanceDgText.
// ========================================

(function () {
const tr = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
const fine = !!(window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches);
const busy = () => document.body.classList.contains("arx-selecting");
const HKEY = "arr_grid_headings";
// Headings are on unless turned off on this computer (default on, 12/2026).
let headingsOn = false;
try { headingsOn = fine && localStorage.getItem(HKEY) !== "0"; } catch (_) { headingsOn = fine; }
const grids = [];
const ZKEY = "arr_grid_zoom", ZOOM_MIN = 0.7, ZOOM_MAX = 1.5;
let zoom = 1, zoomTimer = 0;
try { const z = Number(localStorage.getItem(ZKEY)); if (fine && z >= ZOOM_MIN && z <= ZOOM_MAX) zoom = z; } catch (_) {}

// ---------- the status bar (computers): Excel's strip at the foot ----------
// Left: Ready, or the size of the selected range (3R x 2C). Right: the
// figures of the selection, in Excel's order (Average, Count, Sum by
// default; right-click picks them, like "Customize Status Bar"), a click
// on one copies it; then the zoom slider. arrears-scroll.js leaves room
// for it above the bottom nav.
const SKEY = "arr_grid_stats";
const STATS = ["avg", "count", "numCount", "min", "max", "sum"];
const STAT_LABEL = { avg: "arrears.grid.avg", count: "arrears.grid.count", numCount: "arrears.grid.numCount", min: "arrears.grid.min", max: "arrears.grid.max", sum: "arrears.grid.sum" };
const status = { el: null, owner: null, data: null, on: new Set(["avg", "count", "sum"]) };
try { const v = JSON.parse(localStorage.getItem(SKEY) || "null"); if (Array.isArray(v)) status.on = new Set(v.filter(k => STATS.includes(k))); } catch (_) {}
const escHtml = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const statFmt = x => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
function statValue(k, d) {
    if (k === "count") return d.count;
    if (k === "numCount") return d.nums;
    if (!d.nums) return null;
    return k === "sum" ? d.sum : k === "avg" ? d.sum / d.nums : k === "min" ? d.min : d.max;
}
function statusBuild() {
    if (status.el) return status.el;
    const el = document.createElement("div");
    el.id = "agStatus";
    // Touch screens: a slim bar with the counts and Prn.OS only.
    el.className = fine ? "ag-status" : "ag-status ag-status-lite";
    el.innerHTML =
        `<span class="ag-st-mode" aria-live="polite"></span>` +
        `<span class="ag-st-stats"></span>` +
        `<span class="ag-st-zoom">` +
        `<button type="button" class="ag-st-zbtn" data-z="-1" aria-label="Zoom out">−</button>` +
        `<input type="range" class="ag-st-range" min="${ZOOM_MIN * 100}" max="${ZOOM_MAX * 100}" step="10" aria-label="Zoom">` +
        `<button type="button" class="ag-st-zbtn" data-z="1" aria-label="Zoom in">+</button>` +
        `<button type="button" class="ag-st-pct"></button>` +
        `</span>`;
    document.body.appendChild(el);
    status.el = el;
    const range = el.querySelector(".ag-st-range");
    range.addEventListener("input", () => setZoom(Number(range.value) / 100));
    el.querySelectorAll(".ag-st-zbtn").forEach(b => b.addEventListener("click", () => setZoom(zoom + 0.1 * Number(b.dataset.z))));
    el.querySelector(".ag-st-pct").addEventListener("click", () => setZoom(1));
    el.addEventListener("click", e => {
        const b = fine && e.target.closest("[data-v]");
        if (!b) return;
        const text = b.dataset.v;
        const done = () => statusToast(tr("arrears.grid.copiedValue", { v: text }));
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => {});
    });
    if (fine) el.addEventListener("contextmenu", e => { e.preventDefault(); statusMenu(e.clientX, e.clientY); });
    window.addEventListener("cm-language-changed", statusPaint);
    statusPaint();
    return el;
}
function statusToast(msg) {
    if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type: "success", title: msg, message: "", duration: 1800 });
    else if (typeof showToast === "function") showToast(msg, "success");
}
// A grid hands over its selection's figures (null: nothing selected).
function statusSet(table, data) {
    if (!statusBuild()) return;
    if (!data && status.owner && status.owner !== table) return;   // the other table's
    status.owner = data ? table : null;
    status.data = data;
    statusPaint();
}
function statusPaint() {
    const el = status.el;
    if (!el) return;
    const d = status.data;
    // Left: Ready, the rows shown (and customers in CIF), their OS in USD
    // and the Gov / Worker / Other split (arrears.js arrStatusTotals), the
    // selected range's size.
    const T = typeof arrStatusTotals !== "undefined" ? arrStatusTotals : null;
    const isCif = typeof arrGroupMode !== "undefined" && arrGroupMode === "cif";
    const fig = (text, raw) => fine
        ? `<button type="button" class="ag-st-stat ag-st-fig" data-v="${escHtml(raw)}" title="${escHtml(tr("arrears.grid.copyStat"))}"><b>${escHtml(text)}</b></button>`
        : `<b>${escHtml(text)}</b>`;
    let left = fine ? `<span class="ag-st-ready">${escHtml(tr("arrears.grid.ready"))}</span>` : "";
    if (T) {
        const n = x => x.toLocaleString("en-US");
        left += `<span class="ag-st-count"><b>${isCif ? `${n(T.cif)} CIF · ` : ""}${n(T.ld)} LD</b></span>`;
        // OS: every currency as USD (osUsd), short on phones
        if (typeof T.os === "number") {
            const full = T.os.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const text = !fine && typeof formatShortAmount === "function" ? formatShortAmount(T.os) : full;
            left += `<span class="ag-st-os">${escHtml(tr("arrears.grid.osApprox"))} ${fig(`${text} USD`, String(Math.round(T.os * 100) / 100))}</span>`;
        }
        if (fine && T.split) left += `<span class="ag-st-split">` + [["gov", "Gov"], ["worker", "Worker"], ["other", "Other"]].map(([k, label]) =>
            `<span><i class="arr-split-dot arr-split-${k}" aria-hidden="true"></i>${label} <b>${n(T.split[k])}</b></span>`).join("") + `</span>`;
    }
    if (d) left += `<span class="ag-st-size">${d.rows.toLocaleString("en-US")}R × ${d.cols}C</span>`;
    el.querySelector(".ag-st-mode").innerHTML = left;
    el.querySelector(".ag-st-stats").innerHTML = !d ? "" : STATS.filter(k => status.on.has(k)).map(k => {
        const v = statValue(k, d);
        if (v === null) return "";
        const shown = k === "count" || k === "numCount" ? v.toLocaleString("en-US") : statFmt(v);
        const raw = k === "count" || k === "numCount" ? String(v) : String(Math.round(v * 100) / 100);
        return `<button type="button" class="ag-st-stat" data-v="${raw}" title="${escHtml(tr("arrears.grid.copyStat"))}">${escHtml(tr(STAT_LABEL[k]))}: <b${k === "sum" ? ' data-ag="sum"' : ""}>${shown}</b></button>`;
    }).join("");
    el.querySelector(".ag-st-range").value = String(Math.round(zoom * 100));
    el.querySelector(".ag-st-pct").textContent = `${Math.round(zoom * 100)}%`;
}
// Right-click: tick which figures show (this computer).
let statusMenuEl = null;
function statusMenu(x, y) {
    if (!statusMenuEl) {
        statusMenuEl = document.createElement("div");
        statusMenuEl.className = "ag-st-menu";
        statusMenuEl.setAttribute("role", "menu");
        document.body.appendChild(statusMenuEl);
        statusMenuEl.addEventListener("click", e => {
            const b = e.target.closest("[data-k]");
            if (!b) return;
            const k = b.dataset.k;
            if (status.on.has(k)) status.on.delete(k); else status.on.add(k);
            try { localStorage.setItem(SKEY, JSON.stringify([...status.on])); } catch (_) {}
            b.setAttribute("aria-checked", String(status.on.has(k)));
            statusPaint();
        });
        const close = e => { if (!statusMenuEl.hidden && !(e.target.closest && e.target.closest(".ag-st-menu"))) statusMenuEl.hidden = true; };
        document.addEventListener("pointerdown", close, true);
        document.addEventListener("keydown", e => { if (e.key === "Escape") statusMenuEl.hidden = true; });
        window.addEventListener("resize", () => { statusMenuEl.hidden = true; });
    }
    const d = status.data;
    statusMenuEl.innerHTML = `<div class="ag-st-menu-title">${escHtml(tr("arrears.grid.statusMenu"))}</div>` + STATS.map(k => {
        const v = d ? statValue(k, d) : null;
        const val = v === null ? "" : (k === "count" || k === "numCount" ? v.toLocaleString("en-US") : statFmt(v));
        return `<button type="button" role="menuitemcheckbox" data-k="${k}" aria-checked="${status.on.has(k)}"><span class="ag-st-tick">✓</span><span>${escHtml(tr(STAT_LABEL[k]))}</span><span class="ag-st-val">${val}</span></button>`;
    }).join("");
    statusMenuEl.hidden = false;
    const r = statusMenuEl.getBoundingClientRect();
    statusMenuEl.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    statusMenuEl.style.top = `${Math.max(8, y - r.height - 6)}px`;
}

function makeGrid(M) {
    const table = M.table;
    const headRow = M.headRow;
    const V = M.virtual;
    const T = `#${table.id}`;
    const box = V.box;
    const heads = [...headRow.children];
    const NC = heads.length;
    const keys = heads.map(th => th.dataset.sortKey || "");
    // Money / count columns: the only ones summed (an LD, CIF or phone
    // number is digits too, but adding them up means nothing).
    const NUM_KEYS = new Set(["osUsd", "prnOS", "intOS", "prnDue", "intDue", "penalty", "arreas", "day", "balance", "balanceDg"]);

    let act = null;      // {r, c} — the active cell
    let anc = null;      // {r, c} — the other corner of the range
    let mouse = false;   // the last pointer on the table was a mouse
    let drag = false;
    let letters = null;  // the A, B, C… row while Headings are on
    let frzCols = 2;     // frozen columns (No + Customer, the page's own CSS)
    let frzRows = 0;     // frozen data rows (Freeze Panes)

    table.tabIndex = 0;
    table.classList.add("ag-grid");

    const n = () => M.n();
    const shown = () => !!table.offsetParent;
    // -1 = the header row (the column names)
    const clampR = r => Math.max(-1, Math.min(n() - 1, r));
    const clampC = c => Math.max(0, Math.min(NC - 1, c));
    // Hidden columns (the column picker) take no space.
    const visible = c => c === 0 || heads[c].offsetWidth > 0;
    function stepC(c, d) {           // the next shown column that way, or c
        for (let x = c + d; x >= 0 && x < NC; x += d) if (visible(x)) return x;
        return c;
    }
    const lastC = () => stepC(NC, -1);
    const nearC = c => (visible(c) ? c : stepC(c, 1) !== c ? stepC(c, 1) : stepC(c, -1));

    function rect() {
        if (!act) return null;
        const a = anc || act;
        return {
            r0: Math.min(a.r, act.r), r1: Math.max(a.r, act.r),
            c0: Math.min(a.c, act.c), c1: Math.max(a.c, act.c),
        };
    }

    // What the cell shows (the same formatting as buildRowElement).
    // A header's own text, without its filter / sort buttons.
    const headText = th => [...th.childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join("").trim();

    function cellText(r, c) {
        if (r < 0) return headText(heads[c]);
        return M.cellText(r, c, keys[c]);
    }

    function cellNum(r, c) {
        if (r < 0 || !NUM_KEYS.has(keys[c])) return null;
        const t = cellText(r, c).replace(/[,\s$]/g, "");
        if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
        return Number(t);
    }

    // ---------- painting ----------
    function paintRow(el, r, R) {
        const cells = el.children;
        const inRows = R && r >= R.r0 && r <= R.r1;
        for (let c = 0; c < cells.length; c++) {
            const td = cells[c];
            const inR = inRows && c >= R.c0 && c <= R.c1;
            if (inR) td.classList.add("ag-in"); else if (td.classList.contains("ag-in")) td.classList.remove("ag-in");
            const isAct = !!act && act.r === r && act.c === c;
            if (isAct) td.classList.add("ag-act"); else if (td.classList.contains("ag-act")) td.classList.remove("ag-act");
        }
        if (cells[0]) {
            cells[0].classList.toggle("ag-rowhd", !!inRows);
            cells[0].classList.toggle("ag-rhfull", !!inRows && R.c0 === 0 && R.c1 === NC - 1);
        }
    }

    function paint() {
        const R = rect();
        for (const el of M.trs()) {
            const r = M.rowOf(el);
            if (r >= 0) paintRow(el, r, R);
        }
        // Headings on: the names row's own row number (1), in the gutter.
        heads[0].classList.toggle("ag-rowhd", !!letters && !!R && R.r0 < 0);
        heads[0].classList.toggle("ag-rhfull", !!letters && !!R && R.r0 < 0 && R.c0 === 0 && R.c1 === NC - 1);
        heads.forEach((th, c) => {
            const inCols = !!R && c >= R.c0 && c <= R.c1;
            th.classList.toggle("ag-colhd", inCols);
            th.classList.toggle("ag-in", inCols && R.r0 < 0);
            th.classList.toggle("ag-act", !!act && act.r < 0 && act.c === c);
        });
        if (letters) {
            const whole = !!R && R.r0 < 0 && R.r1 === n() - 1;
            [...letters.children].forEach((th, c) => {
                const inCols = !!R && c >= R.c0 && c <= R.c1;
                th.classList.toggle("ag-colhd", inCols);
                th.classList.toggle("ag-full", inCols && whole);
            });
        }
        table.classList.toggle("ag-has", !!R);
        paintBar(R);
    }

    // Rows the virtual list builds later pick up the marks.
    // Excel's row number (1 = the names) on the No cell, and the marks.
    function decorate(el) {
        const R = act ? rect() : null;
        for (const row of (el.tagName === "TBODY" ? el.rows : [el])) {
            const r = M.rowOf(row);
            if (!(r >= 0)) continue;
            if (row.cells[0]) row.cells[0].dataset.rh = r + 2;
            if (R) paintRow(row, r, R);
        }
    }
    const build = V.build;
    V.build = i => {
        const el = build(i);
        decorate(el);
        return el;
    };
    // Rows put in the page outside the virtual list (a CIF customer opened
    // or redrawn after a save) are numbered and marked too.
    if (M.watch) {
        new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(el => { if (el.nodeType === 1 && el.tagName === "TBODY") decorate(el); })))
            .observe(table, { childList: true });
    }
    const clampAct = () => {
        if (!act) return;
        if (!n()) { clear(true); return; }
        act = { r: Math.min(act.r, n() - 1), c: act.c };
        if (anc) anc = { r: Math.min(anc.r, n() - 1), c: anc.c };
    };
    // New data (search, filter, sort, a save): keep the place if it still exists.
    const reset = V.reset.bind(V);
    V.reset = count => {
        M.dirty?.();
        reset(count);
        clampAct();
        if (frzRows) paintFreeze();
        if (act) paint();
    };

    // ---------- summary: the Excel status bar (computers), else a pill ----------
    // Touch-first screens keep the small floating pill; with a mouse the
    // figures go to the status bar at the foot of the screen (#agStatus).
    const bar = fine ? null : document.createElement("div");
    if (bar) {
        bar.className = "ag-bar";
        bar.hidden = true;
        document.body.appendChild(bar);
    }
    const hideBar = () => { if (bar) bar.hidden = true; else if (status.owner === table) statusSet(table, null); };

    const fmt = x => x.toLocaleString("en-US", { maximumFractionDigits: 2 });

    function paintBar(R) {
        if (!R || !shown() || (R.r0 === R.r1 && R.c0 === R.c1)) { hideBar(); return; }
        let count = 0, nums = 0, sum = 0, min = Infinity, max = -Infinity, cols = 0;
        for (let c = R.c0; c <= R.c1; c++) if (visible(c)) cols++;
        for (let r = R.r0; r <= R.r1; r++) {
            for (let c = R.c0; c <= R.c1; c++) {
                if (!visible(c)) continue;
                if (r >= 0 && cellText(r, c) !== "") count++;
                const x = cellNum(r, c);
                if (x === null) continue;
                nums++;
                sum += x;
                if (x < min) min = x;
                if (x > max) max = x;
            }
        }
        const rows = R.r1 - Math.max(0, R.r0) + 1;
        if (!bar) { statusSet(table, { count, nums, sum, min, max, rows, cols }); return; }
        const parts = [`<span>${tr("arrears.grid.count")}: <b>${count.toLocaleString("en-US")}</b></span>`];
        if (nums) {
            parts.push(
                `<span>${tr("arrears.grid.sum")}: <b data-ag="sum">${fmt(sum)}</b></span>`,
                `<span>${tr("arrears.grid.avg")}: <b>${fmt(sum / nums)}</b></span>`,
                `<span>${tr("arrears.grid.min")}: <b>${fmt(min)}</b></span>`,
                `<span>${tr("arrears.grid.max")}: <b>${fmt(max)}</b></span>`);
        }
        bar.innerHTML = parts.join("");
        const nav = document.querySelector(".bottom-nav");
        bar.style.bottom = `${(nav ? nav.getBoundingClientRect().height : 0) + 12}px`;
        bar.hidden = false;
    }

    // ---------- moving ----------
    const rowEl = r => M.rowEl(r);

    // Scroll so the active cell is on screen — not under the sticky
    // header or the frozen No / Customer columns.
    // Right edge of the frozen columns (x), from a row's cells.
    function frozenRight(cells) {
        let x = cells[0].getBoundingClientRect().right;
        for (let i = 1; i < frzCols; i++) if (visible(i)) x = Math.max(x, cells[i].getBoundingClientRect().right);
        return x;
    }

    function show(r, c) {
        if (r < 0) {   // the header is sticky: only sideways
            if (c < frzCols) return;
            const b = box.getBoundingClientRect();
            const frozen = frozenRight(headRow.cells);
            const h = heads[c].getBoundingClientRect();
            const right = b.left + box.clientWidth;
            if (h.left < frozen) box.scrollLeft -= frozen - h.left;
            else if (h.right > right) box.scrollLeft += Math.min(h.right - right, h.left - frozen);
            return;
        }
        if (!V.rendered(M.item(r))) V.reveal(M.item(r));
        let el = rowEl(r);
        if (!el) return;
        const b = box.getBoundingClientRect();
        if (M.item(r) >= frzRowsNow()) {   // frozen rows never scroll
            const headH = table.tHead.getBoundingClientRect().height + (frzRowsNow() ? pinH : 0);
            const top = Math.max(b.top, 0) + headH;
            const bottom = Math.min(b.bottom, window.innerHeight) - (box.offsetHeight - box.clientHeight);
            const rr = el.getBoundingClientRect();
            if (rr.top < top) box.scrollTop -= top - rr.top;
            else if (rr.bottom > bottom) box.scrollTop += rr.bottom - bottom;
            V.render();
            el = rowEl(r);
        }
        if (!el || c < frzCols) return;
        const td = el.children[c];
        const frozen = frozenRight(el.children);
        const tr2 = td.getBoundingClientRect();
        const right = b.left + box.clientWidth;
        if (tr2.left < frozen) box.scrollLeft -= frozen - tr2.left;
        else if (tr2.right > right) box.scrollLeft += Math.min(tr2.right - right, tr2.left - frozen);
    }

    function go(r, c, extend) {
        if (!n()) return;
        r = clampR(r);
        c = nearC(clampC(c));
        if (extend) { if (!anc) anc = act ? { ...act } : { r, c }; }
        else anc = null;
        act = { r, c };
        show(r, c);
        paint();
    }

    function clear(quiet) {
        act = anc = null;
        if (!quiet) paint();
        else {
            table.querySelectorAll("tbody .ag-in, tbody .ag-act").forEach(td => td.classList.remove("ag-in", "ag-act"));
            table.querySelectorAll("tbody .ag-rowhd").forEach(td => td.classList.remove("ag-rowhd", "ag-rhfull"));
            heads.forEach(th => th.classList.remove("ag-colhd", "ag-in", "ag-act", "ag-rowhd", "ag-rhfull"));
            if (letters) [...letters.children].forEach(th => th.classList.remove("ag-colhd", "ag-full"));
            table.classList.remove("ag-has");
            hideBar();
        }
    }

    function selectAll() {
        if (!n()) return;
        anc = { r: -1, c: 0 };
        act = { r: n() - 1, c: NC - 1 };
        paint();
    }

    // Whole rows may take in the names row (-1) while Headings are on.
    const minRow = () => (letters ? -1 : 0);

    function selectRows(r0, r1) {
        anc = { r: Math.max(minRow(), r0), c: 0 };
        act = { r: r1, c: NC - 1 };
        paint();
    }

    function selectCols(c0, c1) {
        if (!n()) return;
        anc = { r: -1, c: c0 };
        act = { r: n() - 1, c: c1 };
        paint();
    }

    function pageRows() {
        return Math.max(1, Math.floor((box.clientHeight - table.tHead.getBoundingClientRect().height) / (M.rowH() || 33)) - 1);
    }

    // Opening a row (double-click, Enter, menu) shows the user already
    // knows how: the first-click hint waiting below is then dropped.
    let hintTimer = 0;
    const open = r => { clearTimeout(hintTimer); hintTimer = 0; markHinted(); M.open(r); };

    // ---------- keyboard (only while the table has focus) ----------
    table.addEventListener("keydown", e => {
        if (busy() || !n()) return;
        const mod = e.ctrlKey || e.metaKey;
        const k = e.key;
        if (mod && (k === "a" || k === "A")) { e.preventDefault(); selectAll(); return; }
        if (!act) {
            if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Enter"].includes(k)) {
                e.preventDefault();
                go(0, 1);
            }
            return;
        }
        const { r, c } = act;
        const sh = e.shiftKey;
        let to = null;
        switch (k) {
            case "ArrowUp": to = [mod ? (r > 0 ? 0 : -1) : r - 1, c]; break;
            case "ArrowDown": to = [mod ? n() - 1 : r + 1, c]; break;
            case "ArrowLeft": to = [r, mod ? 0 : stepC(c, -1)]; break;
            case "ArrowRight": to = [r, mod ? lastC() : stepC(c, 1)]; break;
            case "Home": to = mod ? [0, 0] : [r, 0]; break;
            case "End": to = mod ? [n() - 1, lastC()] : [r, lastC()]; break;
            case "PageUp": to = [Math.max(Math.min(r, 0), r - pageRows()), c]; break;
            case "PageDown": to = [r + pageRows(), c]; break;
            case "Tab": {
                e.preventDefault();
                let nr = r, nc = stepC(c, sh ? -1 : 1);
                if (!sh && nc === c) { nc = 0; nr = Math.min(n() - 1, r + 1); }
                else if (sh && nc === c) { nc = lastC(); nr = Math.max(0, r - 1); }
                go(nr, nc, false);
                return;
            }
            case "Enter": e.preventDefault(); if (r >= 0) open(r); return;
            case "Escape": if (anc) { anc = null; paint(); } else clear(); e.preventDefault(); return;
            case " ":
                if (sh) { e.preventDefault(); selectRows(rect().r0, Math.max(0, rect().r1)); return; }
                if (mod) { e.preventDefault(); selectCols(rect().c0, rect().c1); return; }
                return;
            default: return;
        }
        e.preventDefault();
        go(to[0], to[1], sh);
        if (to[1] < frzCols) box.scrollLeft = 0;   // back to the first columns, like Excel
    });

    // Ctrl/⌘+C: the range as TSV, read from the data (rows not in the page too).
    // withHead: the column names first (unless the range already has them).
    function rangeTsv(withHead) {
        const R = rect();
        const lines = [];
        const r0 = withHead ? Math.min(R.r0, -1) : R.r0;
        for (let r = r0; r <= R.r1; r++) {
            const cells = [];
            for (let c = R.c0; c <= R.c1; c++) if (visible(c)) cells.push(cellText(r, c).replace(/[\t\r\n]+/g, " "));
            lines.push(cells.join("\t"));
        }
        let shown = 0;
        for (let c = R.c0; c <= R.c1; c++) if (visible(c)) shown++;
        return { text: lines.join("\r\n"), cells: lines.length * shown };
    }
    const copiedToast = n => toast(tr("arrears.grid.copied", { n: n.toLocaleString("en-US") }));

    document.addEventListener("copy", e => {
        if (document.activeElement !== table || !act || busy()) return;
        const out = rangeTsv(copyHead);
        copyHead = false;
        e.clipboardData.setData("text/plain", out.text);
        e.preventDefault();
        copiedToast(out.cells);
    });
    let copyHead = false;   // the menu's "Copy with headers" (execCommand fallback)

    function toast(msg, type) {
        if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type: type || "success", title: msg, message: "", duration: type ? 3000 : 1800 });
        else if (typeof showToast === "function") showToast(msg, type || "success");
    }

    // ---------- mouse ----------
    // Headings on, the row numbers are drawn left of the No cells (their
    // ::before), so a point there hits the No cell: x tells them apart.
    const inGutter = (cell, x) => !!letters && x != null && x < cell.getBoundingClientRect().left;

    function cellAt(target, x) {
        const cell = target && target.closest && target.closest("th, td");
        if (!cell || cell.closest("table") !== table) return null;
        const row = cell.parentElement;
        const c = [...row.children].indexOf(cell);
        if (letters && row === letters) return { r: -2, c, rh: c === 0 && inGutter(cell, x) };
        if (row === headRow) return { r: -1, c, rh: c === 0 && inGutter(cell, x) };
        if (cell.tagName !== "TD") return null;
        const r = M.rowOf(row);
        if (!(r >= 0)) return null;
        return { r, c, rh: c === 0 && inGutter(cell, x) };
    }
    // A press on the row numbers: No itself without Headings, the gutter with.
    const rowHead = at => at.c === 0 && (letters ? at.rh : true);

    // The ↕ / ▲ / ▼ at a header's right edge (its ::after) is where a
    // mouse click sorts; the rest of the header selects the column.
    const SORT_ZONE_PX = 22;
    const inSortZone = (th, x) => !!th.dataset.sortKey && x >= th.getBoundingClientRect().right - SORT_ZONE_PX;

    // The column / row the range started from, when the range is whole
    // columns / rows (so Shift+click extends it).
    const wholeCols = () => { const R = rect(); return !!R && R.r0 < 0 && R.r1 === n() - 1; };
    const wholeRows = () => { const R = rect(); return !!R && R.c0 === 0 && R.c1 === NC - 1; };

    let swallowHeadClick = false;
    let sizing = null;     // {c, x0, w0, moved} while a column edge is dragged

    // ---------- column widths (drag a header's edge) ----------
    const WKEY = M.key("arr_col_widths");
    const EDGE_PX = 6;
    const MIN_W = 40;
    let widths = {};
    try { widths = JSON.parse(localStorage.getItem(WKEY) || "{}") || {}; } catch (_) { widths = {}; }
    // A dragged width may be under / over the CSS min / max of a column
    // (DateBackUp 160px, Sync Date 110px …): lift those for that column.
    const widthStyle = document.createElement("style");
    widthStyle.id = M.id("agWidthsStyle");
    document.head.appendChild(widthStyle);
    function paintWidthRules() {
        widthStyle.textContent = keys.map((k, c) => (k && widths[k]
            ? `${T} th:nth-child(${c + 1}),${T} td:nth-child(${c + 1}){min-width:0 !important;max-width:none !important;}`
            : "")).join("");
    }
    paintWidthRules();
    const saveWidths = () => {
        paintWidthRules();
        try { localStorage.setItem(WKEY, JSON.stringify(widths)); } catch (_) {}
    };
    const thIndex = th => [...th.parentElement.children].indexOf(th);

    // The column whose right edge is under x (this header's, or the
    // shown one before it at its left edge); -1 = none. No is fixed.
    function edgeCol(th, x) {
        if (!fine) return -1;
        const r = th.getBoundingClientRect();
        const c = thIndex(th);
        if (x >= r.right - EDGE_PX) return c >= 1 ? c : -1;
        if (x <= r.left + EDGE_PX) { const p = stepC(c, -1); return p >= 1 && p < c ? p : -1; }
        return -1;
    }

    function setColWidth(c, w) {
        if (keys[c] && !widths[keys[c]]) { widths[keys[c]] = w; paintWidthRules(); }
        [...table.tHead.rows].forEach(row => {
            const cell = row.cells[c];
            if (!cell) return;
            cell.style.width = `${w}px`;
            cell.style.maxWidth = "none";
        });
        let sum = 0;
        [...headRow.cells].forEach((th, i) => { if (visible(i)) sum += i === c ? w : th.getBoundingClientRect().width; });
        table.style.tableLayout = "fixed";
        table.style.width = `${Math.round(sum)}px`;
    }

    const relock = () => window.ArrScroll?.lockSoon(table);

    table.tHead.addEventListener("pointermove", e => {
        if (sizing || e.buttons) return;
        const th = e.target.closest && e.target.closest("th");
        table.tHead.classList.toggle("ag-edge", !!th && e.pointerType === "mouse" && edgeCol(th, e.clientX) >= 0);
    });
    table.tHead.addEventListener("pointerleave", () => table.tHead.classList.remove("ag-edge"));

    table.tHead.addEventListener("pointerdown", e => {
        swallowHeadClick = false;
        mouse = e.pointerType === "mouse";
        if (!mouse || e.button !== 0 || busy()) return;
        if (e.target.closest(".arr-colf-btn")) return;      // its filter
        const th = e.target.closest("th");
        if (!th) return;
        const edge = edgeCol(th, e.clientX);
        if (edge >= 0) {                                     // resize
            e.preventDefault();
            swallowHeadClick = true;
            sizing = { c: edge, x0: e.clientX, w0: headRow.cells[edge].getBoundingClientRect().width, moved: false };
            document.body.classList.add("ag-resizing");
            return;
        }
        if (!n()) return;
        const isLetter = !!letters && th.parentElement === letters;
        if (!isLetter && inSortZone(th, e.clientX)) return;  // a sort
        e.preventDefault();
        table.focus({ preventScroll: true });
        swallowHeadClick = true;
        const c = thIndex(th);
        const gut = c === 0 && inGutter(th, e.clientX);
        if (gut && isLetter) { selectAll(); return; }           // the corner ◢
        if (letters && !isLetter) {
            // Headings on: the letters pick columns, so the column names
            // are a row like any other — a click picks the cell (No too).
            // The gutter's "1" is the names row's row number: click,
            // Shift+click and drag like the row numbers below it.
            if (gut) {
                if (e.shiftKey && act) {
                    const from = wholeRows() ? anc.r : act.r;
                    anc = { r: from, c: 0 };
                    act = { r: -1, c: NC - 1 };
                    paint();
                } else selectRows(-1, -1);
                drag = "row";
                return;
            }
            if (e.shiftKey && act) { if (!anc) anc = { ...act }; act = { r: -1, c }; }
            else { anc = null; act = { r: -1, c }; }
            drag = "cell";
            paint();
            return;
        }
        if (c === 0 && !letters) { selectAll(); return; }   // "No": everything (letter A = the No column)
        if (e.shiftKey && act) {
            const from = wholeCols() ? anc.c : act.c;
            anc = { r: -1, c: from };
            act = { r: n() - 1, c };
            paint();
        } else selectCols(c, c);
        drag = "col";
    });

    document.addEventListener("pointermove", e => {
        if (!sizing) return;
        const dx = e.clientX - sizing.x0;
        if (!sizing.moved && Math.abs(dx) < 2) return;
        sizing.moved = true;
        setColWidth(sizing.c, Math.max(MIN_W, Math.round(sizing.w0 + dx)));
    });
    document.addEventListener("pointerup", () => {
        if (!sizing) return;
        if (sizing.moved) {
            widths[keys[sizing.c]] = Math.round(headRow.cells[sizing.c].getBoundingClientRect().width);
            saveWidths();
        }
        sizing = null;
        document.body.classList.remove("ag-resizing");
    });
    // Double-click an edge: back to the width that fits.
    table.tHead.addEventListener("dblclick", e => {
        const th = e.target.closest && e.target.closest("th");
        if (!th) return;
        const c = edgeCol(th, e.clientX);
        if (c < 0) return;
        e.preventDefault();
        delete widths[keys[c]];
        saveWidths();
        relock();
    });

    // Its click must not sort when the press selected or resized.
    table.tHead.addEventListener("click", e => {
        if (!swallowHeadClick) return;
        swallowHeadClick = false;
        e.stopImmediatePropagation();
        e.preventDefault();
    }, true);

    table.addEventListener("pointerdown", e => {
        if (!e.target.closest("tbody")) return;
        mouse = e.pointerType === "mouse";
        if (!mouse || e.button !== 0 || busy()) return;
        if (e.target.closest(".arr-gps-link")) return;
        if (M.chevron && e.target.closest(M.chevron)) return;   // opens / closes a customer
        const at = cellAt(e.target, e.clientX);
        if (!at) return;
        e.preventDefault();               // no text selection while dragging
        table.focus({ preventScroll: true });
        if (rowHead(at)) {                // the row number: whole rows
            if (e.shiftKey && act) {
                const from = wholeRows() ? anc.r : act.r;
                anc = { r: Math.max(minRow(), from), c: 0 };
                act = { r: at.r, c: NC - 1 };
                paint();
            } else selectRows(at.r, at.r);
            drag = "row";
            return;
        }
        if (e.shiftKey && act) {
            if (!anc) anc = { ...act };
        } else anc = null;
        act = { r: at.r, c: at.c };
        drag = "cell";
        paint();
        hint();
    });

    document.addEventListener("pointermove", e => {
        if (!drag || e.pointerType !== "mouse") return;
        if (sizing || !(e.buttons & 1)) { drag = false; return; }
        const at = cellAt(document.elementFromPoint(e.clientX, e.clientY) || e.target, e.clientX);
        if (!at || at.c < 0) return;
        if (drag === "row") {
            const r = Math.max(minRow(), at.r);
            if (act.r === r) return;
            act = { r, c: NC - 1 };
        } else if (drag === "col") {
            const c = Math.max(letters ? 0 : 1, at.c);
            if (act.c === c) return;
            act = { r: n() - 1, c };
        } else {
            const to = { r: Math.max(-1, at.r), c: at.c };
            if (to.r === act.r && to.c === act.c) return;
            if (!anc) anc = { ...act };
            act = to;
        }
        paint();
    });
    document.addEventListener("pointerup", () => { drag = false; });

    table.addEventListener("dblclick", e => {
        if (!e.target.closest("tbody")) return;
        if (!mouse || busy() || e.target.closest(".arr-gps-link")) return;
        if (M.chevron && e.target.closest(M.chevron)) return;
        const at = cellAt(e.target, e.clientX);
        if (at && !rowHead(at)) open(at.r);
    });

    // Header tooltips (computers): how to sort now.
    if (window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches) {
        const tip = () => heads.forEach(th => { if (th.dataset.sortKey) th.title = tr("arrears.grid.sortTip"); });
        tip();
        window.addEventListener("cm-language-changed", tip);
    }

    // The first mouse click: tell how the actions open now. It waits a
    // moment, so a double-click that opens the panel cancels it rather
    // than the toast landing on top of the panel.
    const hinted = () => { try { return !!localStorage.getItem("arr_grid_hint"); } catch (_) { return true; } };
    function markHinted() { try { localStorage.setItem("arr_grid_hint", "1"); } catch (_) {} }
    function hint() {
        if (hintTimer || hinted()) return;
        hintTimer = setTimeout(() => {
            hintTimer = 0;
            if (hinted()) return;
            const pick = document.getElementById("arxPick");
            if (pick && !pick.hidden) return;          // a panel is up: wait for a later click
            markHinted();
            if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type: "info", title: tr("arrears.grid.hint"), message: "", duration: 5000 });
            else toast(tr("arrears.grid.hint"));
        }, 700);
    }

    // Long press started selecting loans: the cell selection steps aside.
    // LD <-> CIF: the hidden table's bar and menu step aside.
    new MutationObserver(() => {
        if (busy() && act) clear();
        statusPaint();   // LD <-> CIF: its counts
        if (!shown()) { hideBar(); closeMenu(); }
        else { if (act) paint(); syncUnfreeze(); }
    }).observe(document.body, { attributes: true, attributeFilter: ["class"] });

    // ---------- headings (A, B, C… over the columns, 1, 2, 3… in a gutter) ----------
    // 0 -> A … 25 -> Z, 26 -> AA
    function colLetter(i) {
        let out = "";
        for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
        return out;
    }
    const lettersObs = new ResizeObserver(() => {
        if (letters) table.style.setProperty("--ag-letters-h", `${letters.getBoundingClientRect().height}px`);
    });

    function setHeadings(on) {
        on = !!on && fine;
        if (on && !letters) {
            letters = document.createElement("tr");
            letters.id = M.id("agLetters");
            letters.className = "ag-letters";
            // No = A; the corner ◢ (select all) sits in the gutter left of it.
            letters.innerHTML = heads.map((th, c) => (c === 0
                ? `<th class="ag-corner">${colLetter(0)}<span aria-hidden="true" title="${tr("arrears.grid.selectAll")}"></span></th>`
                : `<th>${colLetter(c)}</th>`)).join("");
            // Same widths as the header row below it.
            [...headRow.cells].forEach((th, c) => { if (th.style.width) letters.cells[c].style.width = th.style.width; });
            table.tHead.prepend(letters);
            lettersObs.observe(letters);
        } else if (!on && letters) {
            lettersObs.disconnect();
            letters.remove();
            letters = null;
            table.style.removeProperty("--ag-letters-h");
        }
        table.classList.toggle("ag-headings", on);
        heads[0].dataset.rh = "1";
        if (frzCols !== 2 || frzRows) paintFreeze();
        relock();
        paint();
    }

    document.getElementById("btnResetWidths")?.addEventListener("click", () => {
        if (!shown()) return;
        widths = {};
        saveWidths();
        relock();
    });
    if (headingsOn) setHeadings(true);

    // ---------- Freeze Panes (⋮ menu, computers) ----------
    // Like Excel: the rows above and the columns left of the active cell
    // stay put. Columns: sticky left (No + Customer are the default, in
    // the page's CSS). Rows: the virtual list keeps the first k rows in
    // the page (setPin), sticky under the header.
    const FKEY = M.key("arr_grid_freeze");
    const frzStyle = document.createElement("style");
    frzStyle.id = M.id("agFreezeStyle");
    document.head.appendChild(frzStyle);
    // frozen rows are the virtual list's first items (LD: rows, CIF: customers)
    const frzRowsNow = () => Math.min(frzRows, V.n);
    let pinH = 0;        // height of the frozen rows (px)
    const SHADOW = "2px 0 4px rgba(0,0,0,.12)";
    const RH_W = 46;   // the row-number gutter (--ag-rh-w in arrears.css)

    // What shows through a row with no background of its own: the first
    // opaque background behind the table (the card; it differs by theme).
    function underBg() {
        for (let el = table; el && el.nodeType === 1; el = el.parentElement) {
            const bg = getComputedStyle(el).backgroundColor;
            const m = bg.match(/rgba?\(([^)]+)\)/);
            if (m && (m[1].split(",").length < 4 || parseFloat(m[1].split(",")[3]) > 0.95)) return bg;
        }
        return "#fff";
    }

    function paintFreeze() {
        const css = [];
        const BG = underBg();
        if (frzCols !== 2) {
            css.push(`${T} th:nth-child(2),${T} td:nth-child(2){box-shadow:none}`);
            if (frzCols < 2) css.push(`${T} tbody td:nth-child(2){position:static}${T}${T} thead th:nth-child(2){left:auto}`);
        }
        // Left offsets from the column widths (hidden columns take none).
        let left = letters ? RH_W : 0, last = 0;   // after the row-number gutter
        for (let c = 0; c < frzCols; c++) {
            if (!visible(c)) continue;
            const k = c + 1;
            if (c >= 2) {
                css.push(`${T} th:nth-child(${k}),${T} td:nth-child(${k}){position:sticky;left:${left}px}` +
                    `${T} tbody td:nth-child(${k}){z-index:2}${T} thead th:nth-child(${k}),${T} thead #${M.id("agLetters")} th:nth-child(${k}){z-index:3}` +
                    `:where(${T} tbody td:nth-child(${k})){background-color:inherit}`);
            }
            last = k;
            left += headRow.cells[c].getBoundingClientRect().width;
        }
        if (frzCols > 2 && last) css.push(`${T} th:nth-child(${last}),${T} td:nth-child(${last}){box-shadow:${SHADOW}}`);
        const rows = frzRowsNow();
        // Frozen cells take the row's background (inherit), so the row must
        // have an opaque one — else the columns scrolling under show through.
        // A picked / pressed row's own is see-through gold: an opaque mix.
        const TINT = `linear-gradient(rgba(212,175,55,.25),rgba(212,175,55,.25)),${BG}`;
        if (frzCols > 2 || rows) css.push(`:where(${T} tbody tr){background-color:${BG}}`, M.opaqueRows ? M.opaqueRows(BG) : "");
        for (let c = 2; c < frzCols; c++) {
            if (!visible(c)) continue;
            css.push(`${T} tbody tr.row-selected>td:nth-child(${c + 1}),${T} tbody tr:active>td:nth-child(${c + 1}){background:${TINT}}`);
        }
        // Frozen rows: sticky under the header, the frozen columns' cells on
        // top; each one's top = the heights of the frozen rows above it.
        pinH = 0;
        if (rows) {
            const list = M.pinRows(rows);
            for (const { sel, el } of list) {
                css.push(`${sel}>td{position:sticky;top:calc(var(--ag-thead-h,0px) + ${Math.round(pinH)}px);z-index:2}` +
                    `${sel}>td:nth-child(-n+${Math.max(frzCols, 1)}){z-index:4}` +
                    `:where(${sel}>td){background-color:inherit}` +
                    `${sel}.row-selected>td:nth-child(n+3),${sel}:active>td:nth-child(n+3){background:${TINT}}`);
                pinH += el ? el.getBoundingClientRect().height : (M.rowH() || 33);
            }
            if (list.length) css.push(`${list[list.length - 1].sel}>td{box-shadow:inset 0 -2px 0 #8a93a3}`);
        }
        frzStyle.textContent = css.join("");
    }

    function setFreeze(cols, rows, save) {
        frzCols = Math.max(1, Math.min(NC - 1, cols | 0));
        frzRows = Math.max(0, rows | 0);
        if (save) { try { localStorage.setItem(FKEY, JSON.stringify({ cols: frzCols, rows: frzRows })); } catch (_) {} }
        if (V.pin !== frzRows) V.setPin(frzRows);
        paintFreeze();
        if (act) paint();
        syncUnfreeze();
    }
    function syncUnfreeze() {
        const un = document.getElementById("btnUnfreeze");
        if (un && shown()) un.hidden = frzCols === 2 && frzRows === 0;
    }

    // Row heights measured again (a CIF customer opened / closed): the
    // row numbers below it and the frozen rows' offsets follow.
    const relayout = V.relayout.bind(V);
    V.relayout = () => {
        M.dirty?.();
        relayout();
        for (const el of M.items()) decorate(el);
        clampAct();
        if (frzRows) paintFreeze();
        if (act) paint();
    };

    // Theme switched: the colour behind the table changed.
    new MutationObserver(() => { if (frzCols !== 2 || frzRows) paintFreeze(); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    // Header height (the letters row too) for the frozen rows' top.
    new ResizeObserver(() => {
        table.style.setProperty("--ag-thead-h", `${table.tHead.getBoundingClientRect().height}px`);
    }).observe(table.tHead);
    // Widths changed (dragged, hidden columns, a new lock): new offsets.
    new ResizeObserver(() => { if (frzCols !== 2 || frzRows) paintFreeze(); }).observe(headRow);

    document.getElementById("btnFreeze")?.addEventListener("click", () => { if (shown()) freezeHere(); });
    function freezeHere() {
        if (!act) { toast(tr("arrears.grid.freezePick"), "warning"); return; }
        const cols = Math.max(1, act.c);
        const rows = act.r < 0 ? 0 : M.item(act.r);   // the items above the active cell's
        // Room must be left to scroll (Excel lets you; here it would only confuse).
        let w = 0;
        for (let c = 0; c < cols; c++) if (visible(c)) w += headRow.cells[c].getBoundingClientRect().width;
        const h = V.off[Math.min(rows, V.n)] || 0;
        if (w > box.clientWidth * 0.7 || h > (box.clientHeight - table.tHead.getBoundingClientRect().height) * 0.6) {
            toast(tr("arrears.grid.freezeTooBig"), "warning");
            return;
        }
        setFreeze(cols, rows, true);
        toast(tr("arrears.grid.frozen", { rows: M.rowsBefore(rows), cols: cols }));
    }
    document.getElementById("btnUnfreeze")?.addEventListener("click", () => { if (shown()) setFreeze(2, 0, true); });

    if (fine) {
        let f = null;
        try { f = JSON.parse(localStorage.getItem(FKEY) || "null"); } catch (_) {}
        if (f && (f.cols !== 2 || f.rows)) setFreeze(f.cols, f.rows);
        else syncUnfreeze();
    }

    // ---------- right-click menu (computers) ----------
    // Like Excel: a right-click outside the selection selects that cell
    // (row number → the row, letter → the column) first; inside it keeps
    // the range. The table is read-only, so no cut / paste / insert.
    const menu = document.createElement("div");
    menu.className = "ag-ctx";
    menu.id = M.id("agCtx");
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    document.body.appendChild(menu);

    const esc = v => String(v).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    const inRange = (r, c) => { const R = rect(); return !!R && r >= R.r0 && r <= R.r1 && c >= R.c0 && c <= R.c1; };
    const lockedCols = typeof LOCKED_COLUMN_INDEXES !== "undefined" ? LOCKED_COLUMN_INDEXES : [1, 2];
    // The column picker's number for column c (1-based, LD order), or 0
    // when it can't be hidden (No, Customer, the CIF table's OS (USD)).
    const pickerCol = c => { const k = M.pickerCol(c); return k && !lockedCols.includes(k) ? k : 0; };

    function closeMenu() {
        if (menu.hidden) return;
        menu.hidden = true;
    }

    async function copyOut(withHead) {
        const out = rangeTsv(withHead);
        try {
            await navigator.clipboard.writeText(out.text);
            copiedToast(out.cells);
        } catch (_) {           // no clipboard API: the copy event above
            copyHead = withHead;
            table.focus({ preventScroll: true });
            document.execCommand("copy");
            copyHead = false;
        }
    }

    function hideCols(list) {
        if (typeof hiddenColumns === "undefined" || !list.length) return;
        list.forEach(c => { if (pickerCol(c)) hiddenColumns.add(pickerCol(c)); });
        saveHiddenColumns(hiddenColumns);
        applyHiddenColumns();
        if (act && !visible(act.c)) { act = { r: act.r, c: nearC(act.c) }; anc = null; }
        setTimeout(() => { if (act) paint(); }, 0);
    }

    // Export to Excel: the selected rows, and the selected columns (all of
    // them when whole rows are selected). CIF: the customers the range
    // touches, plus their LDs.
    function exportSel() {
        const R = rect();
        if (!R || typeof arrExportSelection !== "function") return;
        const items = [];
        const seen = new Set();
        for (let r = Math.max(0, R.r0); r <= R.r1; r++) {
            const i = M.item(r);
            if (i >= 0 && !seen.has(i)) { seen.add(i); items.push(i); }
        }
        const allCols = R.c0 === 0 && R.c1 === NC - 1;
        const cols = [];
        if (!allCols) for (let c = R.c0; c <= R.c1; c++) if (visible(c)) cols.push(c);
        arrExportSelection(M.exportKind, items, allCols ? null : cols);
    }

    function buildMenu() {
        const R = rect();
        const c = act.c, r = act.r;
        const key = keys[c];
        const th = heads[c];
        const col = headText(th) || "No";
        const items = [];
        const add = (id, label, ico, kbd, off) => items.push({ id, label, ico, kbd, off });
        const sep = () => items.push(null);
        add("copy", tr("arrears.grid.ctx.copy"), "⧉", "Ctrl+C");
        add("copyHead", tr("arrears.grid.ctx.copyHead"), "⧉");
        if (key && M.sort) {
            sep();
            add("sortAsc", tr("arrears.grid.ctx.sortAsc", { col }), "↑");
            add("sortDesc", tr("arrears.grid.ctx.sortDesc", { col }), "↓");
            // not when this column is already the only level (it would just flip it)
            const lv = M.sortState && typeof sortLevels === "function" ? sortLevels(M.sortState()) : [];
            if (M.sortThen && lv.length && !(lv.length === 1 && lv[0].key === key)) add("sortThen", tr("arrears.grid.ctx.sortThen", { col }), "⇅", "Shift+↕");
        }
        sep();
        const hideable = [];
        for (let x = R.c0; x <= R.c1; x++) if (visible(x) && pickerCol(x)) hideable.push(x);
        add("hide", tr("arrears.grid.ctx.hide", { n: hideable.length }), "◫", "", !hideable.length);
        if (typeof hiddenColumns !== "undefined" && hiddenColumns.size) add("showAll", tr("arrears.grid.ctx.showAll"), "▦");
        sep();
        if (typeof arrExportSelection === "function") add("exportSel", tr("arrears.grid.ctx.exportSel"), "⤓");
        sep();
        if (r >= 0) add("open", M.openLabel ? M.openLabel(r) : tr("arrears.grid.ctx.open"), "✎", "Enter");
        if (fine) {
            add("freeze", tr("arrears.grid.freeze"), "❄");
            if (frzCols !== 2 || frzRows) add("unfreeze", tr("arrears.grid.unfreeze"), "☀");
            if (zoom !== 1) add("zoomReset", tr("arrears.grid.ctx.zoomReset", { pct: Math.round(zoom * 100) }), "⌕", "Ctrl+0");
        }
        menu.innerHTML = items.map(it => (it
            ? `<button type="button" role="menuitem" data-id="${it.id}"${it.off ? " disabled" : ""}><span class="ag-ctx-ico" aria-hidden="true">${it.ico}</span><span class="ag-ctx-lbl">${esc(it.label)}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ""}</button>`
            : `<div class="ag-ctx-sep" role="separator"></div>`)).join("")
            .replace(/^(<div class="ag-ctx-sep"[^>]*><\/div>)+|(<div class="ag-ctx-sep"[^>]*><\/div>)+$/g, "")
            .replace(/(<div class="ag-ctx-sep"[^>]*><\/div>){2,}/g, '<div class="ag-ctx-sep" role="separator"></div>');
        menu.dataset.hide = hideable.join(",");
    }

    function openMenu(x, y) {
        buildMenu();
        menu.hidden = false;
        const w = menu.offsetWidth, h = menu.offsetHeight;
        menu.style.left = `${Math.max(4, Math.min(x, innerWidth - w - 4))}px`;
        menu.style.top = `${Math.max(4, y + h > innerHeight - 4 ? y - h : y)}px`;
        menu.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
    }

    function runItem(id) {
        const key = keys[act ? act.c : 0];
        const th = heads[act ? act.c : 0];
        const r = act ? act.r : -1;
        closeMenu();
        table.focus({ preventScroll: true });
        switch (id) {
            case "copy": copyOut(false); break;
            case "copyHead": copyOut(true); break;
            case "sortAsc":
            case "sortDesc":
                M.sort({ key, type: th.dataset.sortType || "text", dir: id === "sortAsc" ? 1 : -1 });
                break;
            case "hide": hideCols((menu.dataset.hide || "").split(",").filter(Boolean).map(Number)); break;
            case "showAll":
                hiddenColumns.clear();
                saveHiddenColumns(hiddenColumns);
                applyHiddenColumns();
                break;
            case "sortThen": M.sortThen(key, th.dataset.sortType || "text"); break;
            case "exportSel": exportSel(); break;
            case "zoomReset": setZoom(1); break;
            case "open": open(r); break;
            case "freeze": freezeHere(); break;
            case "unfreeze": setFreeze(2, 0, true); break;
        }
    }

    table.addEventListener("contextmenu", e => {
        if (!fine || busy() || !n()) return;
        if (e.target.closest(".arr-colf-btn, .arr-gps-link, a")) return;
        let x = e.clientX, y = e.clientY;
        const keyboard = !x && !y;            // the menu key / Shift+F10
        if (!keyboard) {
            const at = cellAt(e.target, x);
            if (!at) return;
            if (at.r === -2) {                  // a letter
                if (at.rh) selectAll();
                else if (!(wholeCols() && at.c >= rect().c0 && at.c <= rect().c1)) selectCols(at.c, at.c);
            } else if (rowHead(at)) {
                if (!(wholeRows() && at.r >= rect().r0 && at.r <= rect().r1)) selectRows(at.r, at.r);
            } else if (!inRange(at.r, at.c)) {
                anc = null;
                act = { r: at.r, c: at.c };
                paint();
            }
        } else if (act) {
            const cell = act.r < 0 ? heads[act.c] : rowEl(act.r)?.children[act.c];
            const b = (cell || table).getBoundingClientRect();
            x = b.left + 8; y = b.bottom - 4;
        }
        if (!act) return;
        e.preventDefault();
        table.focus({ preventScroll: true });
        openMenu(x, y);
    });

    menu.addEventListener("click", e => {
        const b = e.target.closest("button[data-id]");
        if (b && !b.disabled) runItem(b.dataset.id);
    });
    menu.addEventListener("contextmenu", e => e.preventDefault());
    menu.addEventListener("keydown", e => {
        const btns = [...menu.querySelectorAll("button:not([disabled])")];
        const i = btns.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const d = e.key === "ArrowDown" ? 1 : -1;
            btns[(i + d + btns.length) % btns.length]?.focus();
        } else if (e.key === "Escape" || e.key === "Tab") {
            e.preventDefault();
            closeMenu();
            table.focus({ preventScroll: true });
        }
    });
    document.addEventListener("pointerdown", e => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
    box.addEventListener("scroll", closeMenu, { passive: true });
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);

    const g = {
        table,
        takesClick: () => mouse && !busy(),
        // a width the user dragged (px), or 0 — arrears-scroll.js keeps it
        colWidth: key => (key && widths[key]) || 0,
        setHeadings,
        get freeze() { return { cols: frzCols, rows: frzRows }; },
        clear: () => clear(),
        get active() { return act ? { ...act } : null; },
        get range() { return rect(); },
        shown,
        // Ctrl+F: every shown cell whose text has q (case-insensitive),
        // top to bottom, left to right — at most `cap` of them.
        find(q, cap) {
            const out = [];
            if (!q) return out;
            const cols = [];
            for (let c = 0; c < NC; c++) if (visible(c)) cols.push(c);
            const N = n();
            for (let r = 0; r < N && out.length < cap; r++) {
                for (const c of cols) {
                    if (cellText(r, c).toLowerCase().includes(q)) { out.push({ r, c }); if (out.length >= cap) break; }
                }
            }
            return out;
        },
        goTo(r, c) { go(r, c); },
        reveal: () => { if (act) show(act.r, act.c); },
        // Saved views (arrears.js): this table's widths and frozen panes.
        get layout() { return { widths: { ...widths }, freeze: { cols: frzCols, rows: frzRows } }; },
        setLayout(l) {
            widths = l && l.widths && typeof l.widths === "object" ? { ...l.widths } : {};
            saveWidths();
            relock();
            const f = (l && l.freeze) || {};
            setFreeze(f.cols || 2, f.rows || 0, true);
        },
        focus: () => table.focus({ preventScroll: true }),
    };
    grids.push(g);
    return g;
}


// ---------- the LD table: one row per loan, row r = currentRows[r] ----------
function ldModel() {
    const table = document.getElementById("arrearsTable");
    const tbody = document.getElementById("tbodyArrears");
    const headRow = document.getElementById("arrearsHeadRow");
    if (!table || !tbody || !headRow || typeof ldVirtual === "undefined") return null;
    const rowEl = r => tbody.querySelector(`tr[data-index="${r}"]`);
    return {
        table, headRow, virtual: ldVirtual,
        key: k => k,                       // its localStorage keys as before
        id: k => k,
        n: () => currentRows.length,
        rowOf: el => (el.parentElement === tbody || !el.parentElement) && el.dataset.index ? Number(el.dataset.index) : NaN,
        rowEl,
        trs: () => tbody.children,
        items: () => tbody.querySelectorAll("tr[data-index]"),
        item: r => r,
        rowsBefore: i => i,
        rowH: () => ldVirtual.heightOf(0),
        cellText(r, c, k) {
            if (c === 0) return String(r + 1);
            const row = currentRows[r];
            if (!row) return "";
            const v = row[k];
            switch (k) {
                case "disDate":
                case "alFollowup": return formatRowDateDMY(v);
                case "dateBackup": return formatRowDateTime12h(v);
                case "tell": return formatPhone(v);
                case "balanceDg": return balanceDgText(v);
                case "gps": {
                    const g = window.ReasonKit && v ? ReasonKit.parseGps(v) : null;
                    return g ? `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}` : String(v || "");
                }
                default: return v == null ? "" : String(v);
            }
        },
        open(r) {
            const row = currentRows[r];
            if (!row || typeof arrRowTap !== "function") return;
            tbody.querySelectorAll("tr").forEach(x => x.classList.remove("row-selected"));
            rowEl(r)?.classList.add("row-selected");
            arrRowTap(row);
        },
        sort: typeof setLdSort === "function" ? s => setLdSort(s) : null,
        sortThen: typeof setLdSort === "function" ? (key, type) => setLdSort(nextSortState(arrearsSortState, key, type, true)) : null,
        exportKind: "ld",
        sortState: () => arrearsSortState,
        pickerCol: c => c + 1,
        pinRows: k => Array.from({ length: k }, (_, i) => ({ sel: `#tbodyArrears tr[data-index="${i}"]`, el: rowEl(i) })),
    };
}

// ---------- the CIF table: per customer a <tbody> (its row, then its LDs
// when opened); rows are counted as shown, top to bottom ----------
function cifModel() {
    const table = document.getElementById("arrCifTable");
    const headRow = document.getElementById("arrCifHeadRow");
    if (!table || !headRow || typeof cifVirtual === "undefined") return null;
    // start[i] = the row of customer i; start[groups] = all rows
    let start = [0];
    let stale = true;
    const groups = () => (typeof arrGroups !== "undefined" ? arrGroups : []);
    const isOpen = g => typeof arrExpandedGroups !== "undefined" && arrExpandedGroups.has(g.key);
    function flat() {
        if (!stale) return start;
        const gs = groups();
        start = new Array(gs.length + 1);
        start[0] = 0;
        for (let i = 0; i < gs.length; i++) start[i + 1] = start[i] + 1 + (isOpen(gs[i]) ? gs[i].rows.length : 0);
        stale = false;
        return start;
    }
    // row r -> {i: customer, j: -1 its own row, else its j-th LD}
    function loc(r) {
        const st = flat();
        let lo = 0, hi = st.length - 2;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (st[mid] <= r) lo = mid; else hi = mid - 1;
        }
        return { i: lo, j: r - st[lo] - 1 };
    }
    const tbodyOf = i => table.querySelector(`tbody.arr-group[data-no="${i}"]`);
    // What each cell shows, per customer (built once, read for copy / totals).
    const texts = new WeakMap();
    const clean = (td, c) => {
        let t = (td.textContent || "").replace(/\s+/g, " ").trim();
        if (c === 1) t = t.replace(/^›\s*/, "");
        return t;
    };
    function textsOf(i) {
        const g = groups()[i];
        if (!g) return null;
        const open = isOpen(g);
        const hit = texts.get(g);
        if (hit && hit.open === open) return hit.rows;
        const tb = tbodyOf(i)?.classList.contains("is-open") === open ? tbodyOf(i) : buildGroupTbody(g, i);
        const rows = [...tb.rows].map((row, j) => [...row.cells].map((td, c) =>
            (j > 0 && c === 1 ? (g.rows[j - 1]?.customer || "") : clean(td, c))));   // an LD's "↳" = its customer
        texts.set(g, { open, rows });
        return rows;
    }
    return {
        table, headRow, virtual: cifVirtual,
        watch: true,                       // customers redrawn outside the virtual list
        chevron: ".arr-group-chevron",
        key: k => k.replace(/^arr_/, "arr_cif_"),
        id: k => `${k}Cif`,
        dirty: () => { stale = true; },
        n: () => flat()[groups().length] || 0,
        rowOf(el) {
            const tb = el.parentElement;
            if (!tb || !tb.classList.contains("arr-group")) return NaN;
            const i = Number(tb.dataset.no);
            const st = flat();
            if (!(i >= 0) || i >= st.length - 1) return NaN;
            return st[i] + [...tb.rows].indexOf(el);
        },
        rowEl(r) {
            const { i, j } = loc(r);
            return tbodyOf(i)?.rows[j + 1] || null;
        },
        trs: () => table.querySelectorAll("tbody.arr-group > tr"),
        items: () => table.querySelectorAll("tbody.arr-group"),
        item: r => loc(r).i,
        rowsBefore: i => flat()[Math.min(i, groups().length)] || 0,
        rowH: () => 38,
        cellText(r, c) {
            const { i, j } = loc(r);
            const rows = textsOf(i);
            return (rows && rows[j + 1] && rows[j + 1][c]) || "";
        },
        open(r) {
            const { i, j } = loc(r);
            const g = groups()[i];
            const tb = tbodyOf(i);
            if (!g) return;
            if (j < 0) { if (tb && typeof toggleGroup === "function") toggleGroup(tb); return; }
            const idx = g.indexes[j];
            const row = currentRows[idx];
            if (!row || typeof arrRowTap !== "function") return;
            table.querySelectorAll(".row-selected").forEach(x => x.classList.remove("row-selected"));
            tb?.rows[j + 1]?.classList.add("row-selected");
            arrRowTap(row, g.rows);
        },
        openLabel(r) {
            const { i, j } = loc(r);
            const g = groups()[i];
            if (j >= 0) return tr("arrears.grid.ctx.open");
            return tr(g && isOpen(g) ? "arrears.grid.ctx.collapse" : "arrears.grid.ctx.expand");
        },
        sort: typeof setCifSort === "function" ? s => setCifSort(s) : null,
        sortThen: typeof setCifSort === "function" ? (key, type) => setCifSort(nextSortState(cifSortState, key, type, true)) : null,
        exportKind: "cif",
        sortState: () => cifSortState,
        // CIF column k (1-based) is LD column k, or k-1 after OS (USD) (k = 4)
        pickerCol: c => (c + 1 === 4 ? 0 : c + 1 > 4 ? c : c + 1),
        // A customer's LD rows have a see-through tint of their own.
        opaqueRows: BG => `#arrCifTable tbody tr.arr-cif-ld{background-color:${BG}}`,
        pinRows(k) {
            const out = [];
            for (let i = 0; i < k; i++) {
                const tb = tbodyOf(i);
                const count = tb ? tb.rows.length : 1;
                for (let j = 0; j < count; j++) out.push({ sel: `#arrCifTable tbody.arr-group[data-no="${i}"]>tr:nth-child(${j + 1})`, el: tb?.rows[j] });
            }
            return out;
        },
    };
}

const ld = ldModel() && makeGrid(ldModel());
const cif = cifModel() && makeGrid(cifModel());
const cur = () => (typeof arrGroupMode !== "undefined" && arrGroupMode === "cif" && cif ? cif : ld);
const of = table => grids.find(g => g.table === table) || ld;

// Headings: one tick for both tables (⋮ menu, this computer).
function syncHeadingsBtn() {
    const btn = document.getElementById("btnHeadings");
    if (btn) btn.setAttribute("aria-pressed", headingsOn ? "true" : "false");
}
document.getElementById("btnHeadings")?.addEventListener("click", () => {
    headingsOn = fine && !headingsOn;
    try { localStorage.setItem(HKEY, headingsOn ? "1" : "0"); } catch (_) {}
    grids.forEach(g => g.setHeadings(headingsOn));
    syncHeadingsBtn();
});
syncHeadingsBtn();

// ---------- Zoom (computers): Ctrl + mouse wheel over a table, or
// Ctrl + / Ctrl − / Ctrl 0 while it has the keys. Only the tables' text
// and cell padding scale (--ag-zoom); kept per computer.
// ----------
function setZoom(z) {
    z = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 10) / 10;
    if (z === zoom) { zoomBadge(); return; }
    zoom = z;
    try { if (z === 1) localStorage.removeItem(ZKEY); else localStorage.setItem(ZKEY, String(z)); } catch (_) {}
    applyZoom(true);
    zoomBadge();
    statusPaint();
}
function applyZoom(rerender) {
    document.documentElement.style.setProperty("--ag-zoom", String(zoom));
    document.body.classList.toggle("ag-zoomed", zoom !== 1);
    if (!rerender) return;
    // Row heights are measured once per render: draw the table again,
    // keeping the place in it.
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => {
        const g = cur();
        const box = g && g.table.closest(".table-scroll, .arr-cif-table-wrap");
        const at = box ? box.scrollTop / Math.max(1, box.scrollHeight) : 0;
        if (typeof renderTable === "function" && typeof currentRows !== "undefined") renderTable(currentRows);
        requestAnimationFrame(() => {
            if (box) box.scrollTop = at * box.scrollHeight;
            requestAnimationFrame(() => g && g.reveal());
        });
    }, 180);
}
const zoomBadgeEl = document.createElement("div");
zoomBadgeEl.className = "ag-zoom-badge";
zoomBadgeEl.hidden = true;
document.body.appendChild(zoomBadgeEl);
let zoomBadgeTimer = 0;
function zoomBadge() {
    zoomBadgeEl.textContent = `${Math.round(zoom * 100)}%`;
    zoomBadgeEl.hidden = false;
    clearTimeout(zoomBadgeTimer);
    zoomBadgeTimer = setTimeout(() => { zoomBadgeEl.hidden = true; }, 1200);
}
if (fine) {
    applyZoom(false);   // the first render measures with it
    statusBuild();
    document.addEventListener("wheel", e => {
        if (!e.ctrlKey) return;
        const g = cur();
        if (!g || !g.shown() || !e.target.closest || !e.target.closest(".table-scroll, .arr-cif-table-wrap")) return;
        e.preventDefault();
        setZoom(zoom + (e.deltaY < 0 ? 0.1 : -0.1));
    }, { passive: false });
    document.addEventListener("keydown", e => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const g = cur();
        if (!g || document.activeElement !== g.table) return;
        if (e.key === "+" || e.key === "=") { e.preventDefault(); setZoom(zoom + 0.1); }
        else if (e.key === "-" || e.key === "_") { e.preventDefault(); setZoom(zoom - 0.1); }
        else if (e.key === "0") { e.preventDefault(); setZoom(1); }
    });
}

// ---------- Ctrl+F: find in the table ----------
// The rows are virtual (only those near the screen are in the page), so
// the browser's own Find can't see most of them: this one reads the
// data. Enter / ↓ next, Shift+Enter / ↑ previous, Esc closes.
const FIND_CAP = 5000;
const findBar = document.createElement("div");
findBar.className = "ag-find";
findBar.id = "agFind";
findBar.hidden = true;
findBar.setAttribute("role", "search");
findBar.innerHTML = `<input type="search" class="ag-find-in" id="agFindIn" autocomplete="off" spellcheck="false">
<span class="ag-find-n" id="agFindN" aria-live="polite"></span>
<button type="button" class="ag-find-btn" data-find="-1" aria-label="Previous">↑</button>
<button type="button" class="ag-find-btn" data-find="1" aria-label="Next">↓</button>
<button type="button" class="ag-find-btn ag-find-x" data-find="x" aria-label="Close">✕</button>`;
document.body.appendChild(findBar);
const findIn = findBar.querySelector("#agFindIn");
const findN = findBar.querySelector("#agFindN");
let hits = [], hitAt = -1, findGrid = null, findTimer = 0;
function paintFindText() {
    findIn.placeholder = tr("arrears.grid.findPh");
    findBar.querySelector('[data-find="-1"]').title = tr("arrears.grid.findPrev");
    findBar.querySelector('[data-find="1"]').title = tr("arrears.grid.findNext");
    findBar.querySelector('[data-find="x"]').title = tr("arrears.grid.findClose");
}
paintFindText();
window.addEventListener("cm-language-changed", paintFindText);
function paintFindN() {
    const q = findIn.value.trim();
    findN.textContent = !q ? "" : hits.length ? `${hitAt + 1}/${hits.length >= FIND_CAP ? FIND_CAP + "+" : hits.length}` : tr("arrears.grid.findNone");
    findBar.classList.toggle("ag-find-none", !!q && !hits.length);
}
function runFind(keep) {
    findGrid = cur();
    const q = findIn.value.trim().toLowerCase();
    hits = findGrid && findGrid.shown() ? findGrid.find(q, FIND_CAP) : [];
    if (!hits.length) hitAt = -1;
    else {
        // the first hit at or after the active cell (Excel finds onward)
        const a = keep ? null : findGrid.active;
        hitAt = a ? hits.findIndex(h => h.r > a.r || (h.r === a.r && h.c >= a.c)) : 0;
        if (hitAt < 0) hitAt = 0;
        findGrid.goTo(hits[hitAt].r, hits[hitAt].c);
    }
    paintFindN();
}
function stepFind(d) {
    if (!findIn.value.trim()) return;
    if (!hits.length || findGrid !== cur()) { runFind(); return; }
    hitAt = (hitAt + d + hits.length) % hits.length;
    findGrid.goTo(hits[hitAt].r, hits[hitAt].c);
    paintFindN();
}
function openFind() {
    findBar.hidden = false;
    findIn.focus();
    findIn.select();
}
function closeFind() {
    if (findBar.hidden) return;
    findBar.hidden = true;
    clearTimeout(findTimer);
    cur()?.focus();
}
findIn.addEventListener("input", () => {
    clearTimeout(findTimer);
    findTimer = setTimeout(() => runFind(), 160);
});
findIn.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); clearTimeout(findTimer); if (findGrid !== cur() || !hits.length) runFind(); else stepFind(e.shiftKey ? -1 : 1); }
    else if (e.key === "ArrowDown") { e.preventDefault(); stepFind(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); stepFind(-1); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeFind(); }
});
findBar.addEventListener("click", e => {
    const b = e.target.closest("[data-find]");
    if (!b) return;
    if (b.dataset.find === "x") closeFind();
    else stepFind(Number(b.dataset.find));
});
// Ctrl+F / ⌘F while the Daily Arrears table is on screen and no dialog
// or other text box has the keys; the browser's Find otherwise.
document.addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.key !== "f" && e.key !== "F")) return;
    const g = cur();
    if (!g || !g.shown()) return;
    const t = e.target;
    if (t !== findIn && t && t.closest && t.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='dialog']")) return;
    if ([...document.querySelectorAll(".arx-dim")].some(d => !d.hidden && getComputedStyle(d).pointerEvents !== "none")) return;
    e.preventDefault();
    openFind();
});
// Another table (LD ⇄ CIF), new data or filters: the hits are stale.
window.addEventListener("arr-rendered", () => { hits = []; hitAt = -1; if (!findBar.hidden) paintFindN(); });

// arrears.js's table clicks ask first: a mouse click selects, it
// doesn't open the actions (Enter / double-click does).
statusBuild();   // computers and phones (lite)

// ---------- computers: an Excel-style ribbon ----------
// Tabs (Data / Export / Analysis / View) with their commands in groups, on the
// (sticky) results bar, Fullscreen + LD / CIF at the right of the tab line. All the
// "..." menu's items move into it (the "..." is hidden on computers),
// and the last-upload line goes to the status bar left of the zoom.
// ^ folds it to the tab names only (Excel's "Show Tabs"): a tab then
// opens its commands over the table. Phones / narrow windows keep
// Search + Filter on the LD / CIF line and the "..." menu; everything
// goes back home when the window narrows.
(function toolbarRow() {
    const bar = document.querySelector(".arr-results-bar");
    const tools = bar && bar.querySelector(".arr-results-tools");
    const [search, actions, refresh] = [".arr-toolbar", ".arr-actions", "#btnRefresh"].map(q => document.querySelector(q));
    const meta = document.querySelector(".arr-meta");
    if (!bar || !tools || !search || !window.matchMedia) return;
    const $ = id => document.getElementById(id);
    // Sort & Filter commands: ribbon only (built here, live in the ribbon)
    const SVG = inner => `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${inner}</svg></span>`;
    function mkCmd(id, key, svg, run) {
        const b = document.createElement("button");
        b.type = "button";
        b.id = id;
        b.innerHTML = `${SVG(svg)}<span data-i18n="${key}">${escHtml(tr(key))}</span>`;
        b.addEventListener("click", run);
        return b;
    }
    const sortCmds = [
        mkCmd("rbFind", "arrears.ribbon.find",
            '<rect x="2.5" y="3.5" width="12" height="11" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11h12M6.5 3.5v11" stroke="currentColor" opacity=".45"/><circle cx="13" cy="12.5" r="3.3" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M15.4 14.9l2.6 2.6" stroke="var(--rb-xl-blue)" stroke-width="1.9" stroke-linecap="round"/>',
            () => openFind()),
        mkCmd("rbClearFilters", "arrears.ribbon.clearFilters",
            '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
            () => $("btnClear")?.click()),   // arrears.js clearFilters(): search, sheet and column filters
        mkCmd("rbClearSort", "arrears.ribbon.clearSort",
            '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
            () => {
                const cif = typeof arrGroupMode !== "undefined" && arrGroupMode === "cif";
                if (cif && typeof setCifSort === "function") setCifSort(null);
                else if (!cif && typeof setLdSort === "function") setLdSort(null);
            }),
    ];
    // LD / CIF switch: a View-tab command (and a default shortcut)
    const sw = tools.querySelector(".arr-group-switch");
    if (sw && !sw.id) sw.id = "arrGroupSwitch";
    // Refresh gets its name on the ribbon (an icon elsewhere)
    if (refresh && !refresh.querySelector(".rb-lbl")) refresh.insertAdjacentHTML("beforeend", `<span class="rb-lbl" data-i18n="common.refresh">${escHtml(tr("common.refresh"))}</span>`);
    const RB = [
        { id: "file", key: "arrears.ribbon.file", groups: [
            { key: "arrears.ribbon.gExport", ids: ["btnExport", "btnExportPdf", "btnPrint"] },
        ] },
        { id: "home", key: "arrears.ribbon.home", groups: [
            { key: "arrears.ribbon.gSortFilter", els: () => sortCmds },
            { key: "arrears.ribbon.gUpdate", els: () => [refresh] },
        ] },
        { id: "tasks", key: "arrears.ribbon.tasks", groups: [
            { key: "arrears.ribbon.gWork", els: () => [actions] },
        ] },
        { id: "analysis", key: "arrears.ribbon.analysis", groups: [
            { key: "arrears.ribbon.gChart", ids: ["btnArrChart"] },
        ] },
        { id: "view", key: "arrears.ribbon.view", groups: [
            { key: "arrears.ribbon.gViewBy", els: () => [sw] },
            { key: "arrears.ribbon.gShow", ids: ["btnColumns", "btnViews", "btnHeadings"] },
            { key: "arrears.ribbon.gGrid", ids: ["btnResetWidths", "btnFreeze", "btnUnfreeze"] },
            { key: "arrears.ribbon.gWindow", els: () => [fsBtn] },
        ] },
    ];
    // Fullscreen: an icon on the tab line, left of LD / CIF
    const fsBtn = $("btnFullscreen");
    const menuEls = [...RB.flatMap(t => t.groups.flatMap(g => (g.ids || []).map($))), fsBtn].filter(Boolean);
    // shorter names on the ribbon (the menu keeps the long ones)
    const SHORT = { btnHeadings: "arrears.ribbon.headings", btnResetWidths: "arrears.ribbon.resetWidths",
        btnFreeze: "arrears.ribbon.freeze", btnUnfreeze: "arrears.ribbon.unfreeze" };
    Object.entries(SHORT).forEach(([id, key]) => {
        const b = $(id);
        const long = b && b.querySelector("span[data-i18n]");
        if (!long) return;
        long.classList.add("rb-long");
        const s = document.createElement("span");
        s.className = "rb-short";
        s.setAttribute("data-i18n", key);
        s.textContent = tr(key);
        long.after(s);
    });
    // Excel-style icons on the ribbon (the menu keeps its own); Headings
    // is a checkbox there, like Excel's View > Show > Headings.
    const XL = {
        btnColumns: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="8" y="3.5" width="4" height="13" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M2.5 7.5h15M2.5 11.5h15" stroke="currentColor" opacity=".55"/><path d="M11.5 16.2c1.3-2 2.6-3 4-3s2.7 1 4 3c-1.3 2-2.6 3-4 3s-2.7-1-4-3z" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.2"/><circle cx="15.5" cy="16.2" r="1.2" fill="var(--rb-xl-blue)"/>',
        btnViews: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="3.5" width="15" height="3.5" rx="1" fill="var(--rb-xl-blue)"/><path d="M2.5 10.5h15M2.5 13.5h15M7.5 7v9.5M12.5 7v9.5" stroke="currentColor" opacity=".55"/>',
        btnResetWidths: '<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
        btnFreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
        btnUnfreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
        btnFullscreen: '<path d="M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    };
    Object.entries(XL).forEach(([id, svg]) => {
        const b = $(id);
        if (b) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
    });
    if (fsBtn) {
        const k = "arrears.fullscreen";
        fsBtn.dataset.i18nTitle = k;
        fsBtn.title = tr(k);
    }

    // where each one lives, to go back to
    const homes = new Map([search, actions, refresh, meta, tools, sw, ...menuEls].filter(Boolean).map(el => {
        const mark = document.createComment("arr-home");
        el.before(mark);
        return [el, mark];
    }));
    const left = document.createElement("div");
    left.className = "arr-results-left";
    const wide = matchMedia("(hover:hover) and (pointer:fine) and (min-width:1024px)");

    // ribbon state: the tab on top, folded or not
    const KEY = "arr_ribbon";
    const st = { tab: "home", min: false };
    try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) {}
    if (!RB.some(t => t.id === st.tab)) st.tab = "home";
    st.min = st.min === true;
    st.user = st.user === true;   // folded / unfolded by the person (^, double-click, Ctrl+F1)
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ tab: st.tab, min: st.min, user: st.user })); } catch (_) {} };
    // Until the person chooses, short windows (laptops) start folded so
    // the table keeps its height.
    const SHORT_H = 700;
    const autoMin = () => { if (!st.user) st.min = window.innerHeight < SHORT_H; };
    let open = false;   // folded: the tab's commands shown over the table
    let ribbon = null, toolSlot = null, minBtn = null, searchSlot = null, qatEl = null;
    const slots = [];   // [group's command box, group]

    function build() {
        ribbon = document.createElement("div");
        ribbon.id = "arrRibbon";
        ribbon.className = "arr-ribbon";
        const tabs = document.createElement("div");
        tabs.className = "rb-tabs";
        tabs.setAttribute("role", "tablist");
        const body = document.createElement("div");
        body.className = "rb-body";
        RB.forEach(t => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "rb-tab";
            b.dataset.tab = t.id;
            b.id = "rbTab-" + t.id;
            b.setAttribute("role", "tab");
            b.setAttribute("data-i18n", t.key);
            b.textContent = tr(t.key);
            tabs.appendChild(b);
            const p = document.createElement("div");
            p.className = "rb-panel";
            p.dataset.tab = t.id;
            p.setAttribute("role", "tabpanel");
            p.setAttribute("aria-labelledby", b.id);
            t.groups.forEach(g => {
                const grp = document.createElement("div");
                grp.className = "rb-group";
                const cmds = document.createElement("div");
                cmds.className = "rb-cmds";
                const name = document.createElement("div");
                name.className = "rb-gname";
                name.setAttribute("data-i18n", g.key);
                name.textContent = tr(g.key);
                grp.append(cmds, name);
                p.appendChild(grp);
                slots.push([cmds, g]);
            });
            body.appendChild(p);
        });
        // Search + Filter right of the last tab (like Excel's search box)
        searchSlot = document.createElement("div");
        searchSlot.className = "rb-search";
        const spacer = document.createElement("span");
        spacer.className = "rb-spacer";
        toolSlot = document.createElement("div");
        toolSlot.className = "rb-tools";
        minBtn = document.createElement("button");
        minBtn.type = "button";
        minBtn.className = "rb-min-btn";
        minBtn.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        // shortcuts (Quick Access), right of Search + Filter
        qatEl = document.createElement("div");
        qatEl.className = "rb-qat";
        tabs.append(searchSlot, qatEl, spacer, toolSlot, minBtn);
        ribbon.append(tabs, body);

        tabs.addEventListener("click", e => {
            const b = e.target.closest(".rb-tab");
            if (!b) return;
            if (st.min) open = !(open && st.tab === b.dataset.tab);
            st.tab = b.dataset.tab;
            save();
            paint();
        });
        tabs.addEventListener("dblclick", e => {
            if (e.target.closest(".rb-tab")) setMin(!st.min, true);
        });
        minBtn.setAttribute("aria-haspopup", "menu");
        minBtn.addEventListener("click", () => {
            if (menuClosedBy && minBtn.contains(menuClosedBy)) { menuClosedBy = null; return; }   // the same click closed it
            const r = minBtn.getBoundingClientRect();
            openMenu([
                { key: "arrears.ribbon.optShow", desc: "arrears.ribbon.optShowDesc", on: !st.min, run: () => setMin(false, true) },
                { key: "arrears.ribbon.optAuto", desc: "arrears.ribbon.optAutoDesc", on: st.min, run: () => setMin(true, true) },
            ], r.right, r.bottom + 4, true);
        });
        // folded: a command picked, a click outside or Esc closes it
        body.addEventListener("click", e => {
            if (st.min && open && e.target.closest("button, a")) { open = false; paint(); }
        });
        document.addEventListener("click", e => {
            if (st.min && open && !ribbon.contains(e.target)) { open = false; paint(); }
        });
        document.addEventListener("keydown", e => {
            if (e.key === "Escape" && st.min && open) { open = false; paint(); }
        });
    }
    function setMin(v, byUser) {
        if (byUser) st.user = true;
        st.min = v;
        open = false;
        save();
        paint();
        window.dispatchEvent(new Event("resize"));   // the bar's height changed
    }
    function paint() {
        if (!ribbon) return;
        ribbon.classList.toggle("rb-min", st.min);
        ribbon.classList.toggle("rb-open", st.min && open);
        bar.classList.toggle("rb-float", st.min && open);
        ribbon.querySelectorAll(".rb-tab").forEach(b => {
            const on = b.dataset.tab === st.tab && (!st.min || open);
            b.classList.toggle("on", on);
            b.setAttribute("aria-selected", on ? "true" : "false");
        });
        ribbon.querySelectorAll(".rb-panel").forEach(p => { p.hidden = p.dataset.tab !== st.tab; });
        minBtn.setAttribute("aria-label", tr("arrears.ribbon.displayOpts"));
        minBtn.setAttribute("aria-expanded", st.min ? "false" : "true");
    }

    // Computers: the ribbon. Phones: Search + Filter on the LD / CIF
    // line, Refresh beside Account blocking / Work to complete, the last
    // upload on the slim status bar. Each time: all back home, then place.
    function place() {
        document.querySelectorAll("[data-rb-drag]").forEach(el => { el.draggable = false; delete el.dataset.rbDrag; });
        homes.forEach((mark, el) => mark.after(el));
        left.remove();
        if (ribbon) ribbon.remove();
        bar.classList.remove("rb-float");
        open = false;
        const pc = wide.matches && !!status.el;
        const phone = !pc && !!status.el;
        document.body.classList.toggle("arr-tb-row", pc);
        document.body.classList.toggle("arr-tb-phone", phone);
        if (pc) {
            autoMin();
            if (!ribbon) build();
            bar.insertBefore(ribbon, bar.firstChild);
            slots.forEach(([box, g]) => (g.els ? g.els() : g.ids.map($)).filter(Boolean).forEach(el => box.appendChild(el)));
            toolSlot.appendChild(tools);
            searchSlot.appendChild(search);
            cmdEls().forEach(el => { el.draggable = true; el.dataset.rbDrag = "1"; });
            renderQat();
            paint();
        } else if (phone) {
            bar.insertBefore(left, tools);
            left.appendChild(search);
            if (actions && refresh) actions.appendChild(refresh);
        }
        if (pc || phone) {
            const slot = status.el.querySelector(".ag-st-zoom");
            if (meta && slot) slot.before(meta);
        }
        window.dispatchEvent(new Event("resize"));   // arrears-scroll.js re-measures the bar
    }
    // ---------- shortcuts (like Excel's Quick Access Toolbar) ----------
    // Any ribbon command can be dragged onto the bar right of Search +
    // Filter, or added from its right-click menu; a shortcut clicks the
    // command itself, so every handler stays the same. Drag shortcuts to
    // reorder them, drag one off the bar (or right-click it) to remove it.
    // Remembered per device ("arr_ribbon_qat").
    const QKEY = "arr_ribbon_qat";
    const cmdEls = () => [
        ...slots.flatMap(([, g]) => (g.els ? g.els() : g.ids.map($)))
            .flatMap(el => el && el.classList && el.classList.contains("arr-actions") ? [...el.children] : [el]),
        $("btnFilters"), refresh, fsBtn,
    ].filter(el => el && el.id && (/^(BUTTON|A)$/.test(el.tagName) || el === sw));
    const isCmd = id => cmdEls().some(el => el.id === id);
    const effOf = id => $(id) || sortCmds.find(b => b.id === id);
    function labelOf(el) {
        if (!el) return "";
        const s = el.querySelector(".rb-short") || el.querySelector("span[data-i18n]:not(.rb-long)") || el.querySelector("[data-arx-t]");
        return ((s && s.textContent) || el.getAttribute("aria-label") || el.dataset.rbTitle || el.title || el.textContent || "").trim();
    }
    let drag = null;   // { id, fromQat, dropped } while a command / shortcut is dragged
    let qat = [];
    try { qat = JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch (_) {}
    if (!Array.isArray(qat)) qat = [];
    qat = [...new Set(qat.filter(x => typeof x === "string"))];
    const saveQat = () => { try { localStorage.setItem(QKEY, JSON.stringify(qat)); } catch (_) {} };
    // LD / CIF, Refresh and Fullscreen are shortcuts by default (once per device)
    try {
        if (localStorage.getItem(QKEY + "_v") !== "2") {
            qat = [...["arrGroupSwitch", "btnRefresh", "btnFullscreen"].filter(x => !qat.includes(x)), ...qat];
            saveQat();
            localStorage.setItem(QKEY + "_v", "2");
        }
    } catch (_) {}
    function renderQat() {
        if (!qatEl) return;
        qatEl.textContent = "";
        const ids = qat.filter(isCmd);
        ids.forEach(id => {
            const src = effOf(id);
            if (!src) return;
            if (src === sw) {   // LD | CIF as a small switch
                const g = document.createElement("div");
                g.className = "rb-qa rb-qa-seg";
                g.dataset.for = id;
                g.draggable = true;
                g.setAttribute("role", "group");
                g.setAttribute("aria-label", "LD / CIF");
                ["arrGroupLdBtn", "arrGroupCifBtn"].forEach(bid => {
                    const o = $(bid);
                    if (!o) return;
                    const x = document.createElement("button");
                    x.type = "button";
                    x.dataset.for = id;
                    x.textContent = o.textContent.trim();
                    x.classList.toggle("on", o.classList.contains("active"));
                    x.setAttribute("aria-pressed", o.classList.contains("active") ? "true" : "false");
                    x.addEventListener("click", () => o.click());
                    g.appendChild(x);
                });
                qatEl.appendChild(g);
                return;
            }
            const b = document.createElement("button");
            b.type = "button";
            b.className = "rb-qa";
            b.dataset.for = id;
            b.draggable = true;
            b.setAttribute("aria-label", labelOf(src));
            const ico = src.querySelector(".rb-xl, .ag-tick, img.menu-icon, .arx-btn-ico, .ui-ico, svg");
            if (ico) b.appendChild(ico.cloneNode(true));
            else b.textContent = labelOf(src).charAt(0);
            if (src.hasAttribute("aria-pressed")) b.setAttribute("aria-pressed", src.getAttribute("aria-pressed"));
            b.hidden = !!src.hidden;   // e.g. Unfreeze while nothing is frozen
            b.classList.toggle("dim", src.classList.contains("arx-role-blocked"));
            b.addEventListener("click", () => effOf(id)?.click());
            qatEl.appendChild(b);
        });
        if (!ids.length) {
            const e = document.createElement("span");
            e.className = "rb-qat-empty";
            e.setAttribute("data-i18n-title", "arrears.ribbon.qatHint");
            e.title = tr("arrears.ribbon.qatHint");
            e.textContent = "☆";
            qatEl.appendChild(e);
        }
    }
    // keep shortcuts in step with their commands (Unfreeze shown, Headings ✓, dimmed)
    let qatRaf = 0;
    // never mid-drag: a shortcut rebuilt under the pointer loses its dragend
    let qatStale = false;
    const qatSync = () => {
        if (drag) { qatStale = true; return; }
        if (!qatRaf) qatRaf = requestAnimationFrame(() => { qatRaf = 0; if (drag) { qatStale = true; return; } if (ribbon && ribbon.isConnected) renderQat(); });
    };
    const mo = new MutationObserver(qatSync);
    [...menuEls, ...sortCmds, $("btnArrBlocking"), $("btnNoReasonSummary"), $("btnFilters"), refresh, $("arrGroupLdBtn"), $("arrGroupCifBtn")]
        .filter(Boolean).forEach(el => mo.observe(el, { attributes: true, attributeFilter: ["hidden", "aria-pressed", "class"] }));
    function qatAdd(id, at) {
        if (!isCmd(id)) return;
        const i = qat.indexOf(id);
        if (i >= 0) { qat.splice(i, 1); if (at != null && at > i) at--; }
        qat.splice(at == null ? qat.length : Math.max(0, Math.min(at, qat.length)), 0, id);
        saveQat(); renderQat();
    }
    function qatRemove(id) {
        qat = qat.filter(x => x !== id);
        saveQat(); renderQat();
    }
    const dropIndex = x => {
        const items = [...qatEl.querySelectorAll(".rb-qa")];
        const i = items.findIndex(b => { const r = b.getBoundingClientRect(); return x < r.left + r.width / 2; });
        return i < 0 ? items.length : i;
    };
    function showMark(x) {
        let m = qatEl.querySelector(".rb-qat-mark");
        if (!m) { m = document.createElement("span"); m.className = "rb-qat-mark"; }
        const items = [...qatEl.querySelectorAll(".rb-qa")];
        const i = dropIndex(x);
        if (items[i]) items[i].before(m); else qatEl.appendChild(m);
    }
    const clearMark = () => qatEl?.querySelector(".rb-qat-mark")?.remove();
    document.addEventListener("dragstart", e => {
        if (!ribbon || !ribbon.isConnected) return;
        const qa = e.target.closest && e.target.closest(".rb-qa");
        const cmd = !qa && e.target.closest && e.target.closest("[data-rb-drag]");
        if (!qa && !cmd) return;
        hideTip();
        drag = { id: qa ? qa.dataset.for : cmd.id, fromQat: !!qa, dropped: false };
        e.dataTransfer.setData("text/x-rb", drag.id);
        e.dataTransfer.effectAllowed = qa ? "move" : "copy";
        document.body.classList.add("rb-dragging");
    });
    function endDrag() {
        drag = null;
        clearMark();
        qatEl?.classList.remove("drop");
        document.body.classList.remove("rb-dragging");
    }
    document.addEventListener("dragend", () => {
        const d = drag;
        endDrag();
        if (d && d.fromQat && !d.dropped) qatRemove(d.id);   // dragged off the bar
        else if (qatStale) renderQat();
        qatStale = false;
    });
    document.addEventListener("dragover", e => {
        if (!drag || !qatEl || !qatEl.contains(e.target)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = drag.fromQat ? "move" : "copy";
        qatEl.classList.add("drop");
        showMark(e.clientX);
    });
    document.addEventListener("dragleave", e => {
        if (qatEl && drag && !qatEl.contains(e.relatedTarget)) { qatEl.classList.remove("drop"); clearMark(); }
    });
    document.addEventListener("drop", e => {
        if (!drag || !qatEl || !qatEl.contains(e.target)) return;
        e.preventDefault();
        const id = drag.id, at = dropIndex(e.clientX);
        drag.dropped = true;
        // the bar is rebuilt below, so the dragged shortcut may never get
        // its dragend: finish the drag here
        endDrag();
        qatStale = false;
        qatAdd(id, at);
    });
    // right-click: add to / remove from the shortcuts
    const ctx = document.createElement("div");
    ctx.className = "rb-ctx";
    ctx.setAttribute("role", "menu");
    ctx.hidden = true;
    document.body.appendChild(ctx);
    const closeCtx = () => { ctx.hidden = true; };
    let menuClosedBy = null;
    // items: { key, desc?, on? (✓), run }; alignRight: x is the menu's right edge
    function openMenu(items, x, y, alignRight) {
        hideTip();
        ctx.textContent = "";
        ctx.classList.toggle("rb-ctx-opts", items.some(i => i.desc));
        items.forEach(i => {
            const it = document.createElement("button");
            it.type = "button";
            it.setAttribute("role", i.on == null ? "menuitem" : "menuitemradio");
            if (i.on != null) it.setAttribute("aria-checked", i.on ? "true" : "false");
            const t = document.createElement("span");
            t.className = "rb-ctx-t";
            t.textContent = tr(i.key);
            it.appendChild(t);
            if (i.desc) { const d = document.createElement("span"); d.className = "rb-ctx-d"; d.textContent = tr(i.desc); it.appendChild(d); }
            it.addEventListener("click", () => { closeCtx(); i.run(); });
            ctx.appendChild(it);
        });
        ctx.hidden = false;
        const w = ctx.offsetWidth, h = ctx.offsetHeight;
        ctx.style.left = Math.max(8, Math.min(alignRight ? x - w : x, window.innerWidth - w - 8)) + "px";
        ctx.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + "px";
    }
    document.addEventListener("contextmenu", e => {
        if (!ribbon || !ribbon.isConnected) return;
        const qa = e.target.closest && e.target.closest(".rb-qa");
        const cmd = !qa && e.target.closest && e.target.closest("[data-rb-drag]");
        if (!qa && !cmd) return;
        e.preventDefault();
        hideTip();
        const id = qa ? qa.dataset.for : cmd.id;
        const has = qat.includes(id);
        openMenu([{ key: has ? "arrears.ribbon.qatRemove" : "arrears.ribbon.qatAdd", run: () => (has ? qatRemove(id) : qatAdd(id)) }], e.clientX, e.clientY);
    });
    document.addEventListener("mousedown", e => {
        menuClosedBy = null;
        if (!ctx.hidden && !ctx.contains(e.target)) { menuClosedBy = e.target; closeCtx(); }
    }, true);
    document.addEventListener("keydown", e => { if (e.key === "Escape") closeCtx(); });
    window.addEventListener("scroll", closeCtx, true);

    // Ctrl+F1 folds / unfolds the ribbon (as in Excel)
    document.addEventListener("keydown", e => {
        if (e.key !== "F1" || !(e.ctrlKey || e.metaKey) || !ribbon || !ribbon.isConnected) return;
        e.preventDefault();
        setMin(!st.min, true);
    });
    // a window made shorter / taller: fold or unfold, until the person chooses
    let rsz = 0;
    window.addEventListener("resize", () => {
        clearTimeout(rsz);
        rsz = setTimeout(() => {
            if (!ribbon || !ribbon.isConnected || st.user) return;
            const was = st.min;
            autoMin();
            if (st.min !== was) { open = false; paint(); window.dispatchEvent(new Event("resize")); }
        }, 150);
    });

    // ---------- ScreenTips (Excel-style tooltips on the ribbon) ----------
    // Name, one line on what it does, and the shortcut where there is one.
    const TIP = {
        btnArrBlocking: "arrears.ribbon.tip.blocking", btnNoReasonSummary: "arrears.ribbon.tip.work",
        btnExport: "arrears.ribbon.tip.excel", btnExportPdf: "arrears.ribbon.tip.pdf", btnPrint: "arrears.ribbon.tip.print",
        btnArrChart: "arrears.ribbon.tip.chart", btnColumns: "arrears.ribbon.tip.columns", btnViews: "arrears.ribbon.tip.views",
        btnHeadings: "arrears.ribbon.tip.headings", btnResetWidths: "arrears.ribbon.tip.resetWidths",
        btnFreeze: "arrears.ribbon.tip.freeze", btnUnfreeze: "arrears.ribbon.tip.unfreeze",
        rbFind: "arrears.ribbon.tip.find", rbClearFilters: "arrears.ribbon.tip.clearFilters", rbClearSort: "arrears.ribbon.tip.clearSort",
        arrGroupSwitch: "arrears.ribbon.tip.viewBy",
        btnFilters: "arrears.ribbon.tip.filters", btnRefresh: "arrears.ribbon.tip.refresh", btnFullscreen: "arrears.ribbon.tip.fullscreen",
    };
    const tip = document.createElement("div");
    tip.className = "rb-tip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    document.body.appendChild(tip);
    let tipTimer = 0, tipFor = null;
    const KEYS = { rbFind: "Ctrl+F" };
    const tipTarget = el => {
        const b = el && el.closest && el.closest("#arrRibbon button, #arrRibbon a");
        if (!b || b.classList.contains("rb-tab")) return null;
        if (sw && sw.contains(b)) return sw;   // LD / CIF on the View tab: one tip
        return (TIP[b.id] || TIP[b.dataset.for] || b === minBtn) ? b : null;
    };
    function hideTip() {
        clearTimeout(tipTimer); tipTimer = 0; tipFor = null;
        tip.hidden = true;
    }
    function showTip(b) {
        const src = b.dataset.for ? effOf(b.dataset.for) : b;   // a shortcut: its command's tip
        const label = b === minBtn ? b.getAttribute("aria-label") : labelOf(src);
        const desc = b === minBtn ? "" : tr(TIP[src.id]);
        const key = b === minBtn ? "Ctrl+F1" : (KEYS[src.id] || "");
        tip.innerHTML = "";
        const nm = document.createElement("b");
        nm.textContent = label;
        tip.appendChild(nm);
        if (desc) { const d = document.createElement("div"); d.className = "rb-tip-desc"; d.textContent = desc; tip.appendChild(d); }
        if (key) { const k = document.createElement("kbd"); k.textContent = key; tip.appendChild(k); }
        tip.hidden = false;
        const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
        const x = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
        const y = r.bottom + 6 + h > window.innerHeight ? r.top - h - 6 : r.bottom + 6;
        tip.style.left = x + "px";
        tip.style.top = y + "px";
    }
    document.addEventListener("mouseover", e => {
        const b = tipTarget(e.target);
        if (b === tipFor) return;
        hideTip();
        if (!b) return;
        tipFor = b;
        // the browser's own tooltip would show on top of ours
        if (b.title) { b.dataset.rbTitle = b.title; b.removeAttribute("title"); }
        tipTimer = setTimeout(() => { if (tipFor === b) showTip(b); }, 500);
    });
    ["mousedown", "scroll", "wheel"].forEach(ev => document.addEventListener(ev, hideTip, true));
    document.addEventListener("keydown", e => { if (e.key === "Escape") hideTip(); });
    // back home (phone / narrow window): give the titles back
    function restoreTitles() {
        hideTip();
        document.querySelectorAll("[data-rb-title]").forEach(b => { b.title = b.dataset.rbTitle; delete b.dataset.rbTitle; });
    }
    wide.addEventListener?.("change", () => { if (!wide.matches) restoreTitles(); });
    place();
    wide.addEventListener?.("change", place);
})();
window.ArrGrid = {
    paintStatus: () => statusPaint(),
    takesClick: table => !!of(table)?.takesClick(),
    // a width the user dragged (px), or 0 — arrears-scroll.js keeps it
    colWidth: (key, table) => of(table)?.colWidth(key) || 0,
    get headings() { return headingsOn; },
    get freeze() { return cur()?.freeze; },
    clear: () => cur()?.clear(),
    get active() { return cur()?.active || null; },
    get range() { return cur()?.range || null; },
    // Saved views: Headings + each table's widths / frozen panes.
    snapshot: () => ({ headings: headingsOn, ld: ld?.layout || null, cif: cif?.layout || null }),
    restore(v) {
        if (!v) return;
        if (fine && typeof v.headings === "boolean" && v.headings !== headingsOn) {
            headingsOn = v.headings;
            try { localStorage.setItem(HKEY, headingsOn ? "1" : "0"); } catch (_) {}
            grids.forEach(g => g.setHeadings(headingsOn));
            syncHeadingsBtn();
        }
        if (ld) ld.setLayout(v.ld);
        if (cif) cif.setLayout(v.cif);
    },
};
})();
