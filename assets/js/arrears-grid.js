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
//   right-click             Excel's menu: copy (with headers), sort, filter
//                           by the value, hide / show columns, open the
//                           actions, Freeze Panes
//   Hidden columns (លាក់/បង្ហាញជួរឈរ) are skipped, and left out of copy
//   and the totals.
//
// The selection is kept as indexes into currentRows, not elements: the
// virtual list (arrears-virtual.js) drops and rebuilds rows as the
// table scrolls, and each row it builds is painted again here. Copy
// and the totals read the data, so rows not in the page count too.
// Uses arrears.js globals: currentRows, ldVirtual, arrRowTap,
// formatRowDateDMY, formatRowDateTime12h, formatPhone, balanceDgText.
// ========================================

(function () {
    const table = document.getElementById("arrearsTable");
    const tbody = document.getElementById("tbodyArrears");
    const headRow = document.getElementById("arrearsHeadRow");
    if (!table || !tbody || !headRow || typeof ldVirtual === "undefined") return;

    const tr = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
    const box = ldVirtual.box;
    const heads = [...headRow.children];
    const NC = heads.length;
    const keys = heads.map(th => th.dataset.sortKey || "");
    // Money / count columns: the only ones summed (an LD, CIF or phone
    // number is digits too, but adding them up means nothing).
    const NUM_KEYS = new Set(["prnOS", "intOS", "prnDue", "intDue", "penalty", "arreas", "day", "balance", "balanceDg"]);

    let act = null;      // {r, c} — the active cell
    let anc = null;      // {r, c} — the other corner of the range
    let mouse = false;   // the last pointer on the table was a mouse
    let drag = false;
    let letters = null;  // the A, B, C… row while Headings are on
    let frzCols = 2;     // frozen columns (No + Customer, the page's own CSS)
    let frzRows = 0;     // frozen data rows (Freeze Panes)

    const fine = !!(window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches);

    table.tabIndex = 0;
    table.classList.add("ag-grid");

    const n = () => currentRows.length;
    const busy = () => document.body.classList.contains("arx-selecting");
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
        if (c === 0) return String(r + 1);
        const row = currentRows[r];
        if (!row) return "";
        const k = keys[c];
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
        for (const el of tbody.children) {
            if (!el.dataset.index) continue;
            paintRow(el, Number(el.dataset.index), R);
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
    const build = ldVirtual.build;
    ldVirtual.build = i => {
        const el = build(i);
        if (el.cells[0]) el.cells[0].dataset.rh = i + 2;   // Excel's row number (1 = the names)
        if (act) paintRow(el, i, rect());
        return el;
    };
    // New data (search, filter, sort, a save): keep the place if it still exists.
    const reset = ldVirtual.reset.bind(ldVirtual);
    ldVirtual.reset = count => {
        if (act && !count) clear(true);
        else if (act) {
            act = { r: Math.min(act.r, count - 1), c: act.c };
            if (anc) anc = { r: Math.min(anc.r, count - 1), c: anc.c };
        }
        reset(count);
        if (frzRows) paintFreeze();
        if (act) paint();
    };

    // ---------- summary bar ----------
    const bar = document.createElement("div");
    bar.className = "ag-bar";
    bar.id = "agBar";
    bar.hidden = true;
    document.body.appendChild(bar);

    const fmt = x => x.toLocaleString("en-US", { maximumFractionDigits: 2 });

    function paintBar(R) {
        if (!R || (R.r0 === R.r1 && R.c0 === R.c1)) { bar.hidden = true; return; }
        let count = 0, nums = 0, sum = 0, min = Infinity, max = -Infinity;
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
    function rowEl(r) {
        return tbody.querySelector(`tr[data-index="${r}"]`);
    }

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
        if (!ldVirtual.rendered(r)) ldVirtual.reveal(r);
        let el = rowEl(r);
        if (!el) return;
        const b = box.getBoundingClientRect();
        if (r >= frzRowsNow()) {   // frozen rows never scroll
            const headH = table.tHead.getBoundingClientRect().height + (ldVirtual.off[frzRowsNow()] || 0);
            const top = Math.max(b.top, 0) + headH;
            const bottom = Math.min(b.bottom, window.innerHeight) - (box.offsetHeight - box.clientHeight);
            const rr = el.getBoundingClientRect();
            if (rr.top < top) box.scrollTop -= top - rr.top;
            else if (rr.bottom > bottom) box.scrollTop += rr.bottom - bottom;
            ldVirtual.render();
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
            tbody.querySelectorAll(".ag-in, .ag-act").forEach(td => td.classList.remove("ag-in", "ag-act"));
            tbody.querySelectorAll(".ag-rowhd").forEach(td => td.classList.remove("ag-rowhd", "ag-rhfull"));
            heads.forEach(th => th.classList.remove("ag-colhd", "ag-in", "ag-act", "ag-rowhd", "ag-rhfull"));
            if (letters) [...letters.children].forEach(th => th.classList.remove("ag-colhd", "ag-full"));
            table.classList.remove("ag-has");
            bar.hidden = true;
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
        return Math.max(1, Math.floor((box.clientHeight - table.tHead.getBoundingClientRect().height) / (ldVirtual.heightOf(0) || 33)) - 1);
    }

    function open(r) {
        const row = currentRows[r];
        if (!row || typeof arrRowTap !== "function") return;
        document.querySelectorAll("#tbodyArrears tr").forEach(x => x.classList.remove("row-selected"));
        rowEl(r)?.classList.add("row-selected");
        arrRowTap(row);
    }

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
        const lt = target.closest && target.closest("#agLetters > th");
        if (lt) {
            const c = [...lt.parentElement.children].indexOf(lt);
            return { r: -2, c, rh: c === 0 && inGutter(lt, x) };
        }
        const th = target.closest && target.closest("#arrearsHeadRow > th");
        if (th) {
            const c = heads.indexOf(th);
            return { r: -1, c, rh: c === 0 && inGutter(th, x) };
        }
        const td = target.closest && target.closest("#tbodyArrears tr[data-index] > td");
        if (!td) return null;
        const c = [...td.parentElement.children].indexOf(td);
        return { r: Number(td.parentElement.dataset.index), c, rh: c === 0 && inGutter(td, x) };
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
    const WKEY = "arr_col_widths";
    const EDGE_PX = 6;
    const MIN_W = 40;
    let widths = {};
    try { widths = JSON.parse(localStorage.getItem(WKEY) || "{}") || {}; } catch (_) { widths = {}; }
    // A dragged width may be under / over the CSS min / max of a column
    // (DateBackUp 160px, Sync Date 110px …): lift those for that column.
    const widthStyle = document.createElement("style");
    widthStyle.id = "agWidthsStyle";
    document.head.appendChild(widthStyle);
    function paintWidthRules() {
        widthStyle.textContent = keys.map((k, c) => (k && widths[k]
            ? `#arrearsTable th:nth-child(${c + 1}),#arrearsTable td:nth-child(${c + 1}){min-width:0 !important;max-width:none !important;}`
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
        const isLetter = th.parentElement.id === "agLetters";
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

    tbody.addEventListener("pointerdown", e => {
        mouse = e.pointerType === "mouse";
        if (!mouse || e.button !== 0 || busy()) return;
        if (e.target.closest(".arr-gps-link")) return;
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

    tbody.addEventListener("dblclick", e => {
        if (!mouse || busy() || e.target.closest(".arr-gps-link")) return;
        const at = cellAt(e.target, e.clientX);
        if (at && !rowHead(at)) open(at.r);
    });

    // Header tooltips (computers): how to sort now.
    if (window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches) {
        const tip = () => heads.forEach(th => { if (th.dataset.sortKey) th.title = tr("arrears.grid.sortTip"); });
        tip();
        window.addEventListener("cm-language-changed", tip);
    }

    // The first mouse click: tell how the actions open now.
    function hint() {
        try {
            if (localStorage.getItem("arr_grid_hint")) return;
            localStorage.setItem("arr_grid_hint", "1");
        } catch (_) { return; }
        if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type: "info", title: tr("arrears.grid.hint"), message: "", duration: 5000 });
        else toast(tr("arrears.grid.hint"));
    }

    // Long press started selecting loans: the cell selection steps aside.
    new MutationObserver(() => { if (busy() && act) clear(); })
        .observe(document.body, { attributes: true, attributeFilter: ["class"] });

    // ---------- headings (A, B, C… over the columns, 1, 2, 3… in a gutter) ----------
    const HKEY = "arr_grid_headings";
    // 0 -> A … 25 -> Z, 26 -> AA
    function colLetter(i) {
        let out = "";
        for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
        return out;
    }
    const lettersObs = new ResizeObserver(() => {
        if (letters) table.style.setProperty("--ag-letters-h", `${letters.getBoundingClientRect().height}px`);
    });

    function setHeadings(on, save) {
        on = !!on && fine;
        if (save) { try { localStorage.setItem(HKEY, on ? "1" : "0"); } catch (_) {} }
        if (on && !letters) {
            letters = document.createElement("tr");
            letters.id = "agLetters";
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
        tbody.querySelectorAll("tr[data-index]").forEach(el => { if (el.cells[0]) el.cells[0].dataset.rh = Number(el.dataset.index) + 2; });
        if (frzCols !== 2 || frzRows) paintFreeze();
        const btn = document.getElementById("btnHeadings");
        if (btn) btn.setAttribute("aria-pressed", on ? "true" : "false");
        relock();
        paint();
    }

    document.getElementById("btnHeadings")?.addEventListener("click", () => setHeadings(!letters, true));
    document.getElementById("btnResetWidths")?.addEventListener("click", () => {
        widths = {};
        saveWidths();
        relock();
    });
    let headOn = false;
    try { headOn = localStorage.getItem(HKEY) === "1"; } catch (_) {}
    if (headOn) setHeadings(true);

    // ---------- Freeze Panes (⋮ menu, computers) ----------
    // Like Excel: the rows above and the columns left of the active cell
    // stay put. Columns: sticky left (No + Customer are the default, in
    // the page's CSS). Rows: the virtual list keeps the first k rows in
    // the page (setPin), sticky under the header.
    const FKEY = "arr_grid_freeze";
    const frzStyle = document.createElement("style");
    frzStyle.id = "agFreezeStyle";
    document.head.appendChild(frzStyle);
    const frzRowsNow = () => Math.min(frzRows, n());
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
            css.push(`#arrearsTable th:nth-child(2),#arrearsTable td:nth-child(2){box-shadow:none}`);
            if (frzCols < 2) css.push(`#arrearsTable tbody td:nth-child(2){position:static}#arrearsTable#arrearsTable thead th:nth-child(2){left:auto}`);
        }
        // Left offsets from the column widths (hidden columns take none).
        let left = letters ? RH_W : 0, last = 0;   // after the row-number gutter
        for (let c = 0; c < frzCols; c++) {
            if (!visible(c)) continue;
            const k = c + 1;
            if (c >= 2) {
                css.push(`#arrearsTable th:nth-child(${k}),#arrearsTable td:nth-child(${k}){position:sticky;left:${left}px}` +
                    `#arrearsTable tbody td:nth-child(${k}){z-index:2}#arrearsTable thead th:nth-child(${k}),#arrearsTable thead #agLetters th:nth-child(${k}){z-index:3}` +
                    `:where(#arrearsTable tbody td:nth-child(${k})){background-color:inherit}`);
            }
            last = k;
            left += headRow.cells[c].getBoundingClientRect().width;
        }
        if (frzCols > 2 && last) css.push(`#arrearsTable th:nth-child(${last}),#arrearsTable td:nth-child(${last}){box-shadow:${SHADOW}}`);
        const rows = frzRowsNow();
        // Frozen cells take the row's background (inherit), so the row must
        // have an opaque one — else the columns scrolling under show through.
        // A picked / pressed row's own is see-through gold: an opaque mix.
        const TINT = `linear-gradient(rgba(212,175,55,.25),rgba(212,175,55,.25)),${BG}`;
        if (frzCols > 2 || rows) css.push(`:where(#arrearsTable tbody tr){background-color:${BG}}`);
        for (let c = 2; c < frzCols; c++) {
            if (!visible(c)) continue;
            css.push(`#arrearsTable tbody tr.row-selected>td:nth-child(${c + 1}),#arrearsTable tbody tr:active>td:nth-child(${c + 1}){background:${TINT}}`);
        }
        // Frozen rows: sticky under the header, the frozen columns' cells on top.
        if (rows) {
            for (let i = 0; i < rows; i++) {
                const sel = `#tbodyArrears tr[data-index="${i}"]`;
                css.push(`${sel}>td{position:sticky;top:calc(var(--ag-thead-h,0px) + ${Math.round(ldVirtual.off[i])}px);z-index:2}` +
                    `${sel}>td:nth-child(-n+${Math.max(frzCols, 1)}){z-index:4}` +
                    `:where(${sel}>td){background-color:inherit}` +
                    `${sel}.row-selected>td:nth-child(n+3),${sel}:active>td:nth-child(n+3){background:${TINT}}`);
            }
            css.push(`#tbodyArrears tr[data-index="${rows - 1}"]>td{box-shadow:inset 0 -2px 0 #8a93a3}`);
        }
        frzStyle.textContent = css.join("");
    }

    function setFreeze(cols, rows, save) {
        frzCols = Math.max(1, Math.min(NC - 1, cols | 0));
        frzRows = Math.max(0, rows | 0);
        if (save) { try { localStorage.setItem(FKEY, JSON.stringify({ cols: frzCols, rows: frzRows })); } catch (_) {} }
        if (ldVirtual.pin !== frzRows) ldVirtual.setPin(frzRows);
        paintFreeze();
        if (act) paint();
        const un = document.getElementById("btnUnfreeze");
        if (un) un.hidden = frzCols === 2 && frzRows === 0;
    }

    // Row heights measured again: the frozen rows' offsets follow.
    const relayout = ldVirtual.relayout.bind(ldVirtual);
    ldVirtual.relayout = () => { relayout(); if (frzRows) paintFreeze(); };

    // Theme switched: the colour behind the table changed.
    new MutationObserver(() => { if (frzCols !== 2 || frzRows) paintFreeze(); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    // Header height (the letters row too) for the frozen rows' top.
    new ResizeObserver(() => {
        table.style.setProperty("--ag-thead-h", `${table.tHead.getBoundingClientRect().height}px`);
    }).observe(table.tHead);
    // Widths changed (dragged, hidden columns, a new lock): new offsets.
    new ResizeObserver(() => { if (frzCols !== 2 || frzRows) paintFreeze(); }).observe(headRow);

    document.getElementById("btnFreeze")?.addEventListener("click", () => freezeHere());
    function freezeHere() {
        if (!act) { toast(tr("arrears.grid.freezePick"), "warning"); return; }
        const cols = Math.max(1, act.c);
        const rows = Math.max(0, act.r);
        // Room must be left to scroll (Excel lets you; here it would only confuse).
        let w = 0;
        for (let c = 0; c < cols; c++) if (visible(c)) w += headRow.cells[c].getBoundingClientRect().width;
        const h = ldVirtual.off[Math.min(rows, n())] || 0;
        if (w > box.clientWidth * 0.7 || h > (box.clientHeight - table.tHead.getBoundingClientRect().height) * 0.6) {
            toast(tr("arrears.grid.freezeTooBig"), "warning");
            return;
        }
        setFreeze(cols, rows, true);
        toast(tr("arrears.grid.frozen", { rows, cols: cols }));
    }
    document.getElementById("btnUnfreeze")?.addEventListener("click", () => setFreeze(2, 0, true));

    if (fine) {
        let f = null;
        try { f = JSON.parse(localStorage.getItem(FKEY) || "null"); } catch (_) {}
        if (f && (f.cols !== 2 || f.rows)) setFreeze(f.cols, f.rows);
        else { const un = document.getElementById("btnUnfreeze"); if (un) un.hidden = true; }
    }

    // ---------- right-click menu (computers) ----------
    // Like Excel: a right-click outside the selection selects that cell
    // (row number → the row, letter → the column) first; inside it keeps
    // the range. The table is read-only, so no cut / paste / insert.
    const menu = document.createElement("div");
    menu.className = "ag-ctx";
    menu.id = "agCtx";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    document.body.appendChild(menu);

    const esc = v => String(v).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    const inRange = (r, c) => { const R = rect(); return !!R && r >= R.r0 && r <= R.r1 && c >= R.c0 && c <= R.c1; };
    const lockedCols = typeof LOCKED_COLUMN_INDEXES !== "undefined" ? LOCKED_COLUMN_INDEXES : [1, 2];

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
        list.forEach(c => hiddenColumns.add(c + 1));
        saveHiddenColumns(hiddenColumns);
        applyHiddenColumns();
        if (act && !visible(act.c)) { act = { r: act.r, c: nearC(act.c) }; anc = null; }
        setTimeout(() => { if (act) paint(); }, 0);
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
        if (key && typeof setLdSort === "function") {
            sep();
            add("sortAsc", tr("arrears.grid.ctx.sortAsc", { col }), "↑");
            add("sortDesc", tr("arrears.grid.ctx.sortDesc", { col }), "↓");
        }
        if (key && window.ArrColFilter) {
            if (r >= 0 && currentRows[r]) {
                const v = cellText(r, c).trim();   // as the cell shows it (the filter keeps its own form)
                const shown = v === "" ? tr("arrears.grid.ctx.blank") : (v.length > 24 ? v.slice(0, 23) + "…" : v);
                add("filterVal", tr("arrears.grid.ctx.filterVal", { v: shown }), "⏷");
            }
            if (ArrColFilter.active().includes(key)) add("clearFilter", tr("arrears.grid.ctx.clearFilter", { col }), "✕");
        }
        sep();
        const hideable = [];
        for (let x = R.c0; x <= R.c1; x++) if (visible(x) && !lockedCols.includes(x + 1)) hideable.push(x);
        add("hide", tr("arrears.grid.ctx.hide", { n: hideable.length }), "◫", "", !hideable.length);
        if (typeof hiddenColumns !== "undefined" && hiddenColumns.size) add("showAll", tr("arrears.grid.ctx.showAll"), "▦");
        sep();
        if (r >= 0) add("open", tr("arrears.grid.ctx.open"), "✎", "Enter");
        if (fine) {
            add("freeze", tr("arrears.grid.freeze"), "❄");
            if (frzCols !== 2 || frzRows) add("unfreeze", tr("arrears.grid.unfreeze"), "☀");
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
                setLdSort({ key, type: th.dataset.sortType || "text", dir: id === "sortAsc" ? 1 : -1 });
                break;
            case "filterVal": if (currentRows[r]) ArrColFilter.only(key, ArrColFilter.valueOf(currentRows[r], key)); break;
            case "clearFilter": ArrColFilter.drop(key); break;
            case "hide": hideCols((menu.dataset.hide || "").split(",").filter(Boolean).map(Number)); break;
            case "showAll":
                hiddenColumns.clear();
                saveHiddenColumns(hiddenColumns);
                applyHiddenColumns();
                break;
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

    // arrears.js's tbody click asks first: a mouse click selects, it
    // doesn't open the actions (Enter / double-click does).
    window.ArrGrid = {
        takesClick: () => mouse && !busy(),
        // a width the user dragged (px), or 0 — arrears-scroll.js keeps it
        colWidth: key => (key && widths[key]) || 0,
        get headings() { return !!letters; },
        get freeze() { return { cols: frzCols, rows: frzRows }; },
        clear: () => clear(),
        get active() { return act ? { ...act } : null; },
        get range() { return rect(); },
    };
})();
