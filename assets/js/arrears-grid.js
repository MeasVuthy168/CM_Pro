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

    table.tabIndex = 0;
    table.classList.add("ag-grid");

    const n = () => currentRows.length;
    const busy = () => document.body.classList.contains("arx-selecting");
    // -1 = the header row (the column names)
    const clampR = r => Math.max(-1, Math.min(n() - 1, r));
    const clampC = c => Math.max(0, Math.min(NC - 1, c));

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
        if (cells[0]) cells[0].classList.toggle("ag-rowhd", !!inRows);
    }

    function paint() {
        const R = rect();
        for (const el of tbody.children) {
            if (!el.dataset.index) continue;
            paintRow(el, Number(el.dataset.index), R);
        }
        heads.forEach((th, c) => {
            const inCols = !!R && c >= R.c0 && c <= R.c1;
            th.classList.toggle("ag-colhd", inCols);
            th.classList.toggle("ag-in", inCols && R.r0 < 0);
            th.classList.toggle("ag-act", !!act && act.r < 0 && act.c === c);
        });
        table.classList.toggle("ag-has", !!R);
        paintBar(R);
    }

    // Rows the virtual list builds later pick up the marks.
    const build = ldVirtual.build;
    ldVirtual.build = i => {
        const el = build(i);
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
    function show(r, c) {
        if (r < 0) {   // the header is sticky: only sideways
            if (c < 2) return;
            const b = box.getBoundingClientRect();
            const frozen = heads[1].getBoundingClientRect().right;
            const h = heads[c].getBoundingClientRect();
            const right = b.left + box.clientWidth;
            if (h.left < frozen) box.scrollLeft -= frozen - h.left;
            else if (h.right > right) box.scrollLeft += Math.min(h.right - right, h.left - frozen);
            return;
        }
        if (!ldVirtual.rendered(r)) ldVirtual.reveal(r);
        let el = rowEl(r);
        if (!el) return;
        const headH = headRow.getBoundingClientRect().height;
        const b = box.getBoundingClientRect();
        const top = Math.max(b.top, 0) + headH;
        const bottom = Math.min(b.bottom, window.innerHeight) - (box.offsetHeight - box.clientHeight);
        let rr = el.getBoundingClientRect();
        if (rr.top < top) box.scrollTop -= top - rr.top;
        else if (rr.bottom > bottom) box.scrollTop += rr.bottom - bottom;
        ldVirtual.render();
        el = rowEl(r);
        if (!el || c < 2) return;
        const td = el.children[c];
        const frozen = el.children[1].getBoundingClientRect().right;
        const tr2 = td.getBoundingClientRect();
        const right = b.left + box.clientWidth;
        if (tr2.left < frozen) box.scrollLeft -= frozen - tr2.left;
        else if (tr2.right > right) box.scrollLeft += Math.min(tr2.right - right, tr2.left - frozen);
    }

    function go(r, c, extend) {
        if (!n()) return;
        r = clampR(r);
        c = clampC(c);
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
            tbody.querySelectorAll(".ag-rowhd").forEach(td => td.classList.remove("ag-rowhd"));
            heads.forEach(th => th.classList.remove("ag-colhd", "ag-in", "ag-act"));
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

    function selectRows(r0, r1) {
        anc = { r: Math.max(0, r0), c: 0 };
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
        return Math.max(1, Math.floor((box.clientHeight - headRow.getBoundingClientRect().height) / (ldVirtual.heightOf(0) || 33)) - 1);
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
            case "ArrowLeft": to = [r, mod ? 0 : c - 1]; break;
            case "ArrowRight": to = [r, mod ? NC - 1 : c + 1]; break;
            case "Home": to = mod ? [0, 0] : [r, 0]; break;
            case "End": to = mod ? [n() - 1, NC - 1] : [r, NC - 1]; break;
            case "PageUp": to = [Math.max(Math.min(r, 0), r - pageRows()), c]; break;
            case "PageDown": to = [r + pageRows(), c]; break;
            case "Tab": {
                e.preventDefault();
                let nr = r, nc = c + (sh ? -1 : 1);
                if (nc >= NC) { nc = 0; nr = Math.min(n() - 1, r + 1); }
                if (nc < 0) { nc = NC - 1; nr = Math.max(0, r - 1); }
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
        if (to[1] < 2) box.scrollLeft = 0;   // back to the first columns, like Excel
    });

    // Ctrl/⌘+C: the range as TSV, read from the data (rows not in the page too).
    document.addEventListener("copy", e => {
        if (document.activeElement !== table || !act || busy()) return;
        const R = rect();
        const lines = [];
        for (let r = R.r0; r <= R.r1; r++) {
            const cells = [];
            for (let c = R.c0; c <= R.c1; c++) cells.push(cellText(r, c).replace(/[\t\r\n]+/g, " "));
            lines.push(cells.join("\t"));
        }
        e.clipboardData.setData("text/plain", lines.join("\r\n"));
        e.preventDefault();
        const cells = (R.r1 - R.r0 + 1) * (R.c1 - R.c0 + 1);
        toast(tr("arrears.grid.copied", { n: cells.toLocaleString("en-US") }));
    });

    function toast(msg) {
        if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type: "success", title: msg, message: "", duration: 1800 });
        else if (typeof showToast === "function") showToast(msg, "success");
    }

    // ---------- mouse ----------
    function cellAt(target) {
        const th = target.closest && target.closest("#arrearsHeadRow > th");
        if (th) return { r: -1, c: heads.indexOf(th) };
        const td = target.closest && target.closest("#tbodyArrears tr[data-index] > td");
        if (!td) return null;
        return { r: Number(td.parentElement.dataset.index), c: [...td.parentElement.children].indexOf(td) };
    }

    // The ↕ / ▲ / ▼ at a header's right edge (its ::after) is where a
    // mouse click sorts; the rest of the header selects the column.
    const SORT_ZONE_PX = 22;
    const inSortZone = (th, x) => !!th.dataset.sortKey && x >= th.getBoundingClientRect().right - SORT_ZONE_PX;

    // The column / row the range started from, when the range is whole
    // columns / rows (so Shift+click extends it).
    const wholeCols = () => { const R = rect(); return !!R && R.r0 < 0 && R.r1 === n() - 1; };
    const wholeRows = () => { const R = rect(); return !!R && R.c0 === 0 && R.c1 === NC - 1; };

    let swallowHeadClick = false;

    headRow.addEventListener("pointerdown", e => {
        swallowHeadClick = false;
        mouse = e.pointerType === "mouse";
        if (!mouse || e.button !== 0 || busy() || !n()) return;
        if (e.target.closest(".arr-colf-btn")) return;      // its filter
        const th = e.target.closest("th");
        if (!th || inSortZone(th, e.clientX)) return;       // a sort
        e.preventDefault();
        table.focus({ preventScroll: true });
        swallowHeadClick = true;
        const c = heads.indexOf(th);
        if (c === 0) { selectAll(); return; }               // "No": everything, like Excel's corner
        if (e.shiftKey && act) {
            const from = wholeCols() ? anc.c : act.c;
            anc = { r: -1, c: from };
            act = { r: n() - 1, c };
            paint();
        } else selectCols(c, c);
        drag = "col";
    });

    // Its click must not sort when the press selected a column.
    headRow.addEventListener("click", e => {
        if (!swallowHeadClick) return;
        swallowHeadClick = false;
        e.stopImmediatePropagation();
        e.preventDefault();
    }, true);

    tbody.addEventListener("pointerdown", e => {
        mouse = e.pointerType === "mouse";
        if (!mouse || e.button !== 0 || busy()) return;
        if (e.target.closest(".arr-gps-link")) return;
        const at = cellAt(e.target);
        if (!at) return;
        e.preventDefault();               // no text selection while dragging
        table.focus({ preventScroll: true });
        if (at.c === 0) {                 // the row number: whole rows
            if (e.shiftKey && act) {
                const from = wholeRows() ? anc.r : act.r;
                anc = { r: Math.max(0, from), c: 0 };
                act = { r: at.r, c: NC - 1 };
                paint();
            } else selectRows(at.r, at.r);
            drag = "row";
            return;
        }
        if (e.shiftKey && act) {
            if (!anc) anc = { ...act };
            act = at;
        } else {
            anc = null;
            act = at;
        }
        drag = "cell";
        paint();
        hint();
    });

    document.addEventListener("pointermove", e => {
        if (!drag || e.pointerType !== "mouse") return;
        if (!(e.buttons & 1)) { drag = false; return; }
        const at = cellAt(document.elementFromPoint(e.clientX, e.clientY) || e.target);
        if (!at || at.c < 0) return;
        if (drag === "row") {
            const r = Math.max(0, at.r);
            if (act.r === r) return;
            act = { r, c: NC - 1 };
        } else if (drag === "col") {
            const c = Math.max(1, at.c);
            if (act.c === c) return;
            act = { r: n() - 1, c };
        } else {
            if (at.r === act.r && at.c === act.c) return;
            if (!anc) anc = { ...act };
            act = at;
        }
        paint();
    });
    document.addEventListener("pointerup", () => { drag = false; });

    tbody.addEventListener("dblclick", e => {
        if (!mouse || busy() || e.target.closest(".arr-gps-link")) return;
        const at = cellAt(e.target);
        if (at && at.c > 0) open(at.r);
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

    // arrears.js's tbody click asks first: a mouse click selects, it
    // doesn't open the actions (Enter / double-click does).
    window.ArrGrid = {
        takesClick: () => mouse && !busy(),
        clear: () => clear(),
        get active() { return act ? { ...act } : null; },
        get range() { return rect(); },
    };
})();
