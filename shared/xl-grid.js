// =========================================================
// xl-grid.js — a page's table works like Excel (owner, 12/2026), like
// Daily Arrear's (arrears-grid.js). First Loan Completed's (lc-grid.js),
// shared since with Spot Check:
//
//   mouse   click a cell = the active cell (gold box); Shift+click or
//           drag = a range; click / drag the row numbers (No) = whole rows;
//           Ctrl+click / Ctrl+drag adds more cells, ranges or rows, as in
//           Excel (12/2026)
//   keys    ↑ ↓ ← →, Tab, Shift+arrow (range), Ctrl+arrow (to the edge),
//           Home / End, Ctrl+Home / End, PageUp / PageDown,
//           Ctrl+A (every row shown), Ctrl+C (copy, pastes into Excel),
//           Esc (clear), Shift+F10 / the menu key (the right-click menu)
//   right-click   copy (with headers), sort, hide / show columns,
//           export the selection to Excel, delete the selected loans (admin)
//   phones  hold a row = pick it + the same menu; then tap rows to add /
//           remove them (a tap on No always does); no text selection
//
// The selection is kept as row indexes (the <tr data-i>) and column
// indexes, so the ▾ column filters (rows with .cr-colf-hide) and the
// hidden columns are skipped, and left out of copy.
//
//   XLGrid.create({              (LCGrid: the same, its first name)
//     table, body, head,          the <table>, its <tbody> and <thead>
//     colCount, colLabel(c), colKey(c), colHidden(c), canHide(c),
//     text(i, c),                 a cell's value for copy (i = data-i)
//     sort(key, dir), hide(cols), hiddenCount(), showAll(),
//     exportRows(rows),           Export selection (rows = data-i list)
//     canDelete, deleteRows(rows) admin
//     onChange(n),                after each change: n = rows picked
//     t(key, vars), toast(msg, type)
//     wrap,                       the scrolling box (Freeze Panes)
//     onLayout(state)             Headings / widths / freeze changed
//     store: { headings, widths, freeze }   localStorage keys (cp_grid_*)
//     freeze0: { cols, rows }     the page's own frozen part (No + Name)
//     ownFreeze                   that part stays the page's CSS (none here)
//     headingsDefault             Headings on at first (false — off by default, owner 18/12/2026)
//     bg, line                    the frozen cells' background / edge colours
//     msgs: { id: i18nKey }       the page's own words (else grid.<id>)
//     tap(i)                      phones: a plain tap on row i (not the No cell)
//     touch: false                phones: the page picks rows itself (no hold
//                                 here); picked() = its rows (data-i), unpick()
//     open(i)                     double-click / Enter / Open = open the row
//     items(n) → [{ id, label, ico, off }], onItem(id, rows)   more menu items
//   })  →  { reset(), refresh(), rows(), layout(), setHeadings(on),
//            resetWidths(), freezeHere(), unfreeze(), snapshot(), restore(v),
//            openMenu(x, y, fromHold, col), eatTap() }
//
// Computers also get (step 3, owner 12/2026), like Daily Arrear's View tab:
//   Headings      letters A, B, C… over the columns, the row numbers as a
//                 grey gutter (on by default, kept per device)
//   widths        drag a column header's right edge (double-click: auto);
//                 Reset widths puts them back
//   Freeze Panes  the rows above and the columns left of the active cell
//                 stay in view; Unfreeze = the name column only
// =========================================================
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function create(cfg) {
    const { table, body, head } = cfg;
    const t = (k, v) => cfg.t((cfg.msgs && cfg.msgs[k]) || `grid.${k}`, v);
    const touch = cfg.touch !== false;
    const fine = !!(window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches);
    let act = null;        // { i, c } the active cell (i = data-i)
    let anc = null;        // { i, c } the range's other corner
    let extra = [];        // Ctrl+click: the earlier ranges, [{ a, b }]
    let drag = null;       // "cell" | "row" while the mouse is down
    const tapped = new Set();   // phones: rows picked by tapping their number
    let painted = [];
    let ctxC = null;       // the column right-clicked (sort / hide there)
    let stEl = null;       // the status bar's parts (computers, cfg.statusEl)
    let zoom = 1;          // the status bar's zoom (the table's CSS zoom)
    const zm = () => zoom || 1;   // sizes read on screen ÷ zm = the table's own px

    table.tabIndex = 0;
    table.classList.add("lg-grid");

    // the rows shown (not filtered out by the ▾ column filters)
    const rowsShown = () => [...body.rows].filter(tr => !tr.classList.contains("cr-colf-hide") && !tr.classList.contains("lg-rowhide") && tr.dataset.i != null);
    // Hide rows (right-click, owner 16/12/2026), like Excel: kept by the
    // row's key (cfg.rowKey(i), else its data-i) across sorts / filters
    // until "Show hidden rows" or the page reloads. Nothing is deleted.
    const hiddenRows = new Set();
    const rowKeyOf = tr => String(cfg.rowKey ? cfg.rowKey(Number(tr.dataset.i)) : tr.dataset.i);
    function applyHiddenRows() {
      for (const tr of body.rows) {
        if (tr.dataset.i == null) continue;
        const h = hiddenRows.size > 0 && hiddenRows.has(rowKeyOf(tr));
        if (tr.classList.contains("lg-rowhide") !== h) tr.classList.toggle("lg-rowhide", h);
      }
    }
    // The header row is row H (Excel's row 1, owner 16/12/2026, like Daily
    // Arrear): a range may take it in (drag onto it, ↑ from the first row,
    // Shift+click a name, the letters / the "1" in Headings). Its position
    // in the rows shown is -1; a row not shown is NOPE.
    const H = -1, NOPE = -9;
    const posOf = (list, i) => { if (i === H) return -1; const p = list.findIndex(tr => Number(tr.dataset.i) === i); return p < 0 ? NOPE : p; };
    const visible = c => !cfg.colHidden(c);
    const firstCol = () => { for (let c = 0; c < cfg.colCount; c++) if (visible(c)) return c; return 0; };
    const lastCol = () => { for (let c = cfg.colCount - 1; c >= 0; c--) if (visible(c)) return c; return 0; };
    function stepC(c, d) {
      for (let x = c + d; x >= 0 && x < cfg.colCount; x += d) if (visible(x)) return x;
      return c;
    }

    // the range, as positions in the rows shown: { list, p0, p1, c0, c1 }
    function rectOf(x, a, list) {
      const pa = posOf(list, x.i);
      if (pa === NOPE) return null;
      let pb = posOf(list, a.i);
      if (pb === NOPE) pb = pa;
      return { list, p0: Math.min(pa, pb), p1: Math.max(pa, pb), c0: Math.min(x.c, a.c), c1: Math.max(x.c, a.c) };
    }
    function rect() { return act ? rectOf(act, anc || act, rowsShown()) : null; }
    // every range: the earlier Ctrl+click ones, then the current one
    function rects() {
      const list = rowsShown();
      const out = extra.map(r => rectOf(r.a, r.b, list)).filter(Boolean);
      const cur = act ? rectOf(act, anc || act, list) : null;
      if (cur) out.push(cur);
      return out;
    }
    const inAny = (i, c) => rects().some(R => { const p = posOf(R.list, i); return p >= R.p0 && p <= R.p1 && c >= R.c0 && c <= R.c1; });
    // the rows of all the ranges, in the table's order
    function rangeRows() {
      const rs = rects();
      if (!rs.length) return [];
      const on = new Set();
      rs.forEach(R => { for (let p = Math.max(0, R.p0); p <= R.p1; p++) on.add(p); });
      return [...on].sort((x, y) => x - y).map(p => Number(rs[0].list[p].dataset.i));
    }
    // the loans picked: the tapped rows (phones), else the range's rows
    // (touch: false) the rows the page picked itself, else none
    const ext = () => { const r = !touch && cfg.picked ? cfg.picked() : null; return r && r.length ? r : null; };
    const rowMode = () => tapped.size > 0 || !!ext();
    const picked = () => (tapped.size ? [...tapped] : ext() || rangeRows());

    function clearPaint() {
      painted.forEach(el => el.classList.remove("lg-in", "lg-act", "lg-colhd", "lg-rowhd"));
      painted = [];
    }
    function mark(el, cls) { if (el) { el.classList.add(cls); painted.push(el); } }
    function paint() {
      clearPaint();
      // phones: whole rows picked by tapping
      if (tapped.size) {
        [...body.rows].forEach(tr => {
          if (!tapped.has(Number(tr.dataset.i))) return;
          [...tr.cells].forEach(td => mark(td, "lg-in"));
          mark(tr.cells[0], "lg-rowhd");
        });
      }
      const rs = rects();
      if (rs.length) {
        const ths = head.rows[head.rows.length - 1] ? head.rows[head.rows.length - 1].cells : [];
        const many = rs.length > 1;
        rs.forEach(R => {
          for (let c = R.c0; c <= R.c1; c++) if (visible(c)) mark(ths[c], "lg-colhd");
          if (R.p0 < 0) {
            mark(ths[0], "lg-rowhd");   // the "1" in the gutter
            if (many || R.p1 > R.p0 || R.c1 > R.c0) for (let c = R.c0; c <= R.c1; c++) if (visible(c)) mark(ths[c], "lg-in");
          }
          for (let p = Math.max(0, R.p0); p <= R.p1; p++) {
            const tr = R.list[p];
            mark(tr.cells[0], "lg-rowhd");
            if (!many && R.p0 === R.p1 && R.c0 === R.c1) continue;   // one cell alone: the box only
            for (let c = R.c0; c <= R.c1; c++) if (visible(c)) mark(tr.cells[c], "lg-in");
          }
        });
        const R = rs[rs.length - 1];
        if (act && act.i === H) mark(ths[act.c], "lg-act");
        else { const tr = act && R.list[posOf(R.list, act.i)]; mark(tr && tr.cells[act.c], "lg-act"); }
      }
      statusPaint(rs);
      if (cfg.onChange) cfg.onChange(picked().length);
    }

    // Headings on (computers), the row numbers are a grey gutter drawn left
    // of the No cells (their ::before), as on Daily Arrear: a press there
    // picks the row; on No itself, the cell. Headings off: No picks the row.
    const gutterOn = () => fine && headings;
    function cellOf(el, x) {
      const td = el && el.closest && el.closest("td");
      if (!td || td.parentElement.parentElement !== body) return null;
      const tr = td.parentElement;
      if (tr.dataset.i == null) return null;
      const rh = td.classList.contains("lg-rh");
      const rank = rh ? (!gutterOn() || (x != null && x < td.getBoundingClientRect().left)) : !!el.closest(".cr-rank");
      return { i: Number(tr.dataset.i), c: td.cellIndex, td, rank };
    }
    // a header cell (the column names row) under the pointer, for a drag
    function headOf(el) {
      const th = el && el.closest && el.closest("th");
      return th && headRow() && th.parentElement === headRow() ? { i: H, c: th.cellIndex, th } : null;
    }
    function show() {
      const R = rect();
      if (!R) return;
      if (act.i === H) { const th = headRow() && headRow().cells[act.c]; if (th) th.scrollIntoView({ block: "nearest", inline: "nearest" }); return; }
      const tr = R.list[posOf(R.list, act.i)];
      if (tr) reveal(tr);
      const td = tr && tr.cells[act.c];
      if (td) td.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    function go(i, c, extend, noScroll) {
      if (!extend) anc = null;
      else if (!anc) anc = act;
      act = { i, c };
      paint();
      if (!noScroll) show();   // a right-click: no scroll (it would close the menu)
    }
    function clear() {
      act = anc = null;
      extra = [];
      tapped.clear();
      paint();
    }

    // ---------- mouse ----------
    table.addEventListener("pointerdown", e => {
      const hit = cellOf(e.target, e.clientX);
      if (!hit || e.target.closest("[data-stop]")) return;
      lastType = e.pointerType;
      if (e.pointerType !== "mouse") {
        if (!touch) return;
        // phones: hold a row = pick it (taps: below)
        clearTimeout(lp && lp.timer);
        const x = e.clientX, y = e.clientY;
        lp = { x, y, timer: setTimeout(() => { lp = null; longPress(hit, x, y); }, LONG_MS) };
        return;
      }
      if (e.button === 2) {
        ctxC = hit.c;
        // right-click inside the selection keeps it; outside moves the cell
        if (!inAny(hit.i, hit.c)) { tapped.clear(); extra = []; go(hit.i, hit.c, false, true); }
        return;
      }
      if (e.button !== 0) return;
      e.preventDefault();   // no text selection while dragging
      table.focus({ preventScroll: true });
      tapped.clear();
      // Ctrl+click: keep what is selected and start another range;
      // a plain click starts over; Shift+click stretches the current one
      const add = (e.ctrlKey || e.metaKey) && !e.shiftKey && !!act;
      if (add) { extra.push({ a: act, b: anc || act }); anc = null; }
      else if (!e.shiftKey) extra = [];
      if (hit.rank) {
        drag = "row";
        if (e.shiftKey && act) { anc = anc ? { i: anc.i, c: firstCol() } : { i: act.i, c: firstCol() }; act = { i: hit.i, c: lastCol() }; }
        else { anc = { i: hit.i, c: firstCol() }; act = { i: hit.i, c: lastCol() }; }
        paint();
      } else {
        drag = "cell";
        go(hit.i, hit.c, e.shiftKey && !!act);
      }
      table.classList.add("lg-dragging");
    });
    document.addEventListener("pointermove", e => {
      if (!drag) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      if (drag === "col") return;
      const hit = cellOf(under, e.clientX) || headOf(under);
      if (!hit) return;
      if (drag === "row") { if (act.i !== hit.i) { act = { i: hit.i, c: lastCol() }; paint(); } }
      else if (act.i !== hit.i || act.c !== hit.c) { if (!anc) anc = act; act = { i: hit.i, c: hit.c }; paint(); }
    });
    document.addEventListener("pointerup", () => { if (drag) { drag = null; table.classList.remove("lg-dragging"); } });

    // ---------- touch (phones / tablets) ----------
    // Hold a row (owner, 12/2026): it is picked (no menu: owner, 12/2026).
    // While rows are picked a tap on any row picks / unpicks it; a tap on
    // the row number (No) always does.
    const LONG_MS = 480;
    let lp = null;         // the hold being timed: { x, y, timer }
    let lastType = "";     // the last pointer on the table
    let eatNext = false;   // the click of a hold's lift / of the tap closing the menu: not a pick
    let held = false;      // a hold fired: its finger is still down
    const stopHold = () => { if (lp) { clearTimeout(lp.timer); lp = null; } };
    document.addEventListener("pointermove", e => {
      if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) stopHold();
    });
    document.addEventListener("pointerup", () => { stopHold(); if (held) { held = false; eatNext = true; } });
    document.addEventListener("pointercancel", stopHold);   // a scroll took over
    function longPress(hit, x, y) {
      held = true;
      tapped.add(hit.i);
      act = anc = null;
      extra = [];
      ctxC = hit.c;
      paint();
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) {}
      // no menu on a hold any more (owner, 12/2026): it only picks
    }
    table.addEventListener("click", e => {
      if (eatNext) { eatNext = false; return; }
      if (lastType === "mouse" || !touch) return;
      const hit = cellOf(e.target);
      // a plain tap on a row (nothing picked, not the row number): the
      // page's own action, e.g. a details sheet (cfg.tap, owner 12/2026)
      if (hit && !hit.rank && !tapped.size && hit.i >= 0 && cfg.tap && !e.target.closest("[data-stop]")) { cfg.tap(hit.i); return; }
      if (!hit || !(hit.rank || tapped.size)) return;
      if (tapped.has(hit.i)) tapped.delete(hit.i); else tapped.add(hit.i);
      act = anc = null;
      extra = [];
      paint();
    });

    // double-click a cell: open its row (cfg.open)
    table.addEventListener("dblclick", e => {
      const hit = cellOf(e.target, e.clientX);
      if (!hit || hit.rank || !cfg.open || e.target.closest("[data-stop]") || lastType !== "mouse") return;
      e.preventDefault();
      cfg.open(hit.i);
    });

    // ---------- keys ----------
    table.addEventListener("keydown", e => {
      if (menuOpen()) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key;
      if (mod && (k === "a" || k === "A")) {
        e.preventDefault();
        const list = rowsShown();
        if (!list.length) return;
        anc = { i: Number(list[0].dataset.i), c: firstCol() };
        act = { i: Number(list[list.length - 1].dataset.i), c: lastCol() };
        tapped.clear();
        extra = [];
        paint();
        return;
      }
      if (mod && (k === "c" || k === "C")) { if (act || rowMode()) { e.preventDefault(); copy(false); } return; }
      if (k === "Control" || k === "Meta" || k === "Shift") return;
      if (k === "Enter" && cfg.open && act && act.i !== H && !mod) { e.preventDefault(); cfg.open(act.i); return; }
      if (k === "Escape") { if (act || tapped.size) { e.preventDefault(); clear(); } return; }
      if ((k === "F10" && e.shiftKey) || k === "ContextMenu") {
        const R = rect();
        const tr = R && R.list[posOf(R.list, act.i)];
        const td = tr && tr.cells[act.c];
        if (!td) return;
        e.preventDefault();
        const b = td.getBoundingClientRect();
        ctxC = act.c;
        openMenu(b.left + 10, b.bottom);
        return;
      }
      if (!act) return;
      const list = rowsShown();
      let p = posOf(list, act.i);
      if (p === NOPE) return;
      let c = act.c;
      const page = Math.max(1, Math.floor((table.parentElement.clientHeight || 400) / 40) - 1);
      switch (k) {
        case "ArrowUp": p = mod ? -1 : Math.max(-1, p - 1); break;   // up to the names row (Excel's row 1)
        case "ArrowDown": p = mod ? list.length - 1 : Math.min(list.length - 1, p + 1); break;
        case "ArrowLeft": c = mod ? firstCol() : stepC(c, -1); break;
        case "ArrowRight": c = mod ? lastCol() : stepC(c, 1); break;
        case "Tab": c = e.shiftKey ? stepC(c, -1) : stepC(c, 1); break;
        case "Home": c = firstCol(); if (mod) p = -1; break;
        case "End": c = lastCol(); if (mod) p = list.length - 1; break;
        case "PageUp": p = Math.max(p < 0 ? -1 : 0, p - page); break;
        case "PageDown": p = Math.min(list.length - 1, p + page); break;
        default: return;
      }
      e.preventDefault();
      extra = [];   // the keys move one range, as in Excel
      go(p < 0 ? H : Number(list[p].dataset.i), c, e.shiftKey && k !== "Tab");
    });

    // ---------- copy ----------
    function tsv(withHead) {
      const rs = rects();
      let cols = [];
      let rows;
      if (rowMode()) {
        for (let c = 0; c < cfg.colCount; c++) if (visible(c)) cols.push(c);
        const on = new Set(picked());
        rows = rowsShown().map(tr => Number(tr.dataset.i)).filter(i => on.has(i));
      } else if (rs.length) {
        // several ranges (Ctrl+click), as in Excel: the same columns (rows
        // stacked in table order) or the same rows (columns side by side)
        const sameCols = rs.every(R => R.c0 === rs[0].c0 && R.c1 === rs[0].c1);
        const sameRows = rs.every(R => R.p0 === rs[0].p0 && R.p1 === rs[0].p1);
        if (sameCols) {
          for (let c = rs[0].c0; c <= rs[0].c1; c++) if (visible(c)) cols.push(c);
          rows = rangeRows();
          if (rs.some(R => R.p0 < 0)) withHead = true;
        } else if (sameRows) {
          const on = new Set();
          rs.forEach(R => { for (let c = R.c0; c <= R.c1; c++) if (visible(c)) on.add(c); });
          cols = [...on].sort((x, y) => x - y);
          rows = rs[0].list.slice(Math.max(0, rs[0].p0), rs[0].p1 + 1).map(tr => Number(tr.dataset.i));
          if (rs[0].p0 < 0) withHead = true;
        } else return { text: "", n: 0, multi: true };
      } else return { text: "", n: 0 };
      const clean = v => String(v ?? "").replace(/[\t\r\n]+/g, " ");
      const lines = rows.map(i => cols.map(c => clean(cfg.text(i, c))).join("\t"));
      if (withHead) lines.unshift(cols.map(c => clean(cfg.colLabel(c))).join("\t"));
      return { text: lines.join("\r\n"), n: (rows.length + (withHead ? 1 : 0)) * cols.length };
    }
    async function copy(withHead) {
      const { text, n, multi } = tsv(withHead);
      if (multi) { cfg.toast(t("multiCopy"), "warning"); return; }
      if (!n) return;
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0";
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
        ta.remove();
        table.focus({ preventScroll: true });
      }
      cfg.toast(ok ? t("copied", { n: n.toLocaleString() }) : t("copyFailed"), ok ? "success" : "error");
    }

    // ---------- the right-click menu ----------
    const menu = document.createElement("div");
    menu.className = "lg-ctx";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    document.body.appendChild(menu);
    const menuOpen = () => !menu.hidden;
    function closeMenu() { if (!menu.hidden) { menu.hidden = true; if (fine) table.focus({ preventScroll: true }); } }
    function buildMenu() {
      const R = rect();
      const items = [];
      const add = (id, label, ico, kbd, off, danger) => items.push({ id, label, ico, kbd, off, danger });
      const sep = () => items.push(null);
      // Open: one row only (owner, 16/12/2026 — with several picked it
      // opened just the active one)
      if (cfg.open && fine && act && !rowMode() && picked().length <= 1) { add("open", t("open"), "↗", "Enter"); sep(); }
      add("copy", t("copy"), "⧉", "Ctrl+C");
      add("copyHead", t("copyHead"), "⧉");
      const cc = ctxC != null ? ctxC : act ? act.c : null;
      menu.dataset.col = cc == null ? "" : String(cc);
      // (no Sort here — owner, 16/12/2026: the column header's ↕ sorts)
      sep();
      const hideable = [];
      // whole rows picked: only the column right-clicked, not all of them
      const rs = rowMode() ? [] : rects();
      const whole = Q => Q.c0 === firstCol() && Q.c1 === lastCol() && Q.c0 !== Q.c1;
      if (rs.length && !rs.some(whole)) {
        const on = new Set();
        rs.forEach(Q => { for (let c = Q.c0; c <= Q.c1; c++) if (visible(c) && cfg.canHide(c)) on.add(c); });
        hideable.push(...[...on].sort((x, y) => x - y));
      } else if (cc != null && visible(cc) && cfg.canHide(cc)) hideable.push(cc);
      add("hide", t("hide", { n: hideable.length }), "◫", "", !hideable.length);
      if (cfg.hiddenCount()) add("showAll", t("showAll"), "▦");
      const n = picked().length;
      add("hideRows", t("hideRows", { n: n.toLocaleString() }), "▭", "", !n);
      if (hiddenRows.size) add("showRows", t("showRows", { n: hiddenRows.size.toLocaleString() }), "▤");
      sep();
      add("exportSel", t("exportSel", { n: n.toLocaleString() }), "⤓", "", !n);
      (cfg.items ? cfg.items(n) : []).forEach(it => add(it.id, it.label, it.ico, it.kbd || "", it.off));
      if (fine) {
        sep();
        add("freeze", t("freeze"), "❄");
        if (!isDefaultFreeze()) add("unfreeze", t("unfreeze"), "☀");
      }
      if (rowMode() && !fine) add("unpick", t("unpick"), "✕");
      if (cfg.canDelete) {
        sep();
        add("delete", t("delete", { n: n.toLocaleString() }), "🗑", "", !n, true);
      }
      menu.dataset.hide = hideable.join(",");
      let html = items.map(it => (it
        ? `<button type="button" role="menuitem" data-id="${it.id}"${it.off ? " disabled" : ""}${it.danger ? ' class="lg-danger"' : ""}><span class="lg-ctx-ico" aria-hidden="true">${it.ico}</span><span class="lg-ctx-lbl">${esc(it.label)}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ""}</button>`
        : '<div class="lg-ctx-sep" role="separator"></div>')).join("");
      const SEP = '<div class="lg-ctx-sep" role="separator"></div>';
      while (html.includes(SEP + SEP)) html = html.replace(SEP + SEP, SEP);
      menu.innerHTML = html;
    }
    let openedAt = 0;
    function openMenu(x, y) {
      openedAt = Date.now();
      buildMenu();
      menu.hidden = false;
      const w = menu.offsetWidth, h = menu.offsetHeight;
      menu.style.left = `${Math.max(4, Math.min(x, innerWidth - w - 4))}px`;
      menu.style.top = `${Math.max(4, y + h > innerHeight - 4 ? y - h : y)}px`;
      menu.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
    }
    table.addEventListener("contextmenu", e => {
      if (!cellOf(e.target)) return;
      e.preventDefault();             // Android's own hold menu: the hold above opens ours
      if (!fine && lastType !== "mouse") return;
      openMenu(e.clientX, e.clientY);
    });
    menu.addEventListener("click", e => {
      const b = e.target.closest("button[data-id]");
      if (!b || b.disabled) return;
      if (held || eatNext) { eatNext = false; return; }   // the lift of the hold that opened it (a tall menu can be under the finger)
      const id = b.dataset.id;
      const hide = (menu.dataset.hide || "").split(",").filter(Boolean).map(Number);
      const rows = picked();
      closeMenu();
      if (id === "copy") copy(false);
      else if (id === "copyHead") copy(true);
      else if (id === "sortAsc" || id === "sortDesc") cfg.sort(cfg.colKey(Number(menu.dataset.col)), id === "sortAsc" ? 1 : -1);
      else if (id === "hide") { cfg.hide(hide); paint(); }
      else if (id === "showAll") { cfg.showAll(); paint(); }
      else if (id === "hideRows" || id === "showRows") {
        if (id === "hideRows") rows.forEach(i => { const tr = body.querySelector(`tr[data-i="${i}"]`); if (tr) hiddenRows.add(rowKeyOf(tr)); });
        else hiddenRows.clear();
        applyHiddenRows();
        clear();
        if (cfg.unpick) cfg.unpick();
        win = ""; windowRows(); paintFreeze(); paint();
        if (cfg.onRowsHidden) cfg.onRowsHidden(hiddenRows.size);
      }
      else if (id === "exportSel") cfg.exportRows(rows);
      else if (id === "delete") cfg.deleteRows(rows);
      else if (id === "freeze") freezeHere();
      else if (id === "unfreeze") unfreeze();
      else if (id === "unpick") { clear(); if (cfg.unpick) cfg.unpick(); }
      else if (id === "open") cfg.open(act ? act.i : rows[0]);
      else if (cfg.onItem) cfg.onItem(id, rows);
    });
    menu.addEventListener("keydown", e => {
      const btns = [...menu.querySelectorAll("button:not([disabled])")];
      const i = btns.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); closeMenu(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
    });
    document.addEventListener("pointerdown", e => {
      eatNext = false;                // a new press: its own click counts
      if (menu.hidden || menu.contains(e.target)) return;
      if (e.pointerType !== "mouse") eatNext = true;   // the tap that closes it picks nothing
      closeMenu();
    }, true);
    // a scroll closes it (not the one still settling as it opened)
    window.addEventListener("scroll", () => { if (!menu.hidden && Date.now() - openedAt > 150) menu.hidden = true; }, true);
    window.addEventListener("resize", () => { if (!menu.hidden) menu.hidden = true; });

    // ---------- Headings, column widths, Freeze Panes (computers) ----------
    const ST = cfg.store || {};
    const HKEY = ST.headings || "cp_grid_headings", WKEY = ST.widths || "cp_col_widths", FKEY = ST.freeze || "cp_grid_freeze";
    const FREEZE0 = cfg.freeze0 || { cols: 2, rows: 0 };   // No + Name, as the page's CSS has it (No column 12/2026)
    const BG = cfg.bg || "var(--cr-card-bg, #fff)", LINE = cfg.line || "var(--cr-border)";
    const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch (_) { return d; } };
    const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
    let headings = fine && load(HKEY, cfg.headingsDefault === true) !== false;
    let widths = load(WKEY, {});
    if (!widths || typeof widths !== "object") widths = {};
    let freeze = load(FKEY, { ...FREEZE0, v: 2 });
    if (!freeze || !(freeze.cols >= 1) || !(freeze.rows >= 0)) freeze = { ...FREEZE0 };
    if (!freeze.v) freeze = { cols: freeze.cols + 1, rows: freeze.rows };   // saved before the No column
    freeze.v = 2;
    const isDefaultFreeze = () => freeze.cols === FREEZE0.cols && !freeze.rows;
    const wStyle = document.createElement("style");
    const fStyle = document.createElement("style");
    document.head.append(wStyle, fStyle);
    const GW = 46;   // the Headings gutter's width (xl-grid.css --lg-gw)
    const letter = c => { let s = ""; c++; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
    const headRow = () => head.rows[head.rows.length - 1];
    const notify = () => { if (cfg.onLayout) cfg.onLayout({ headings, freeze: { ...freeze }, frozen: !isDefaultFreeze(), widths: { ...widths } }); };

    // Headings like Daily Arrear (owner, 16/12/2026): Excel's row numbers
    // in a grey gutter left of the No column (the No cells' ::before: "1"
    // by the names, then a row's data-i + 2); No is column A, a column like
    // the others (1, 2, 3 … in the order shown). Headings off: no gutter,
    // No picks whole rows.
    const gutter = () => { const r = body.rows[0]; return !!(r && r.cells[0] && r.cells[0].classList.contains("lg-rh")) || !!(headRow() && headRow().cells[0] && /(^|\s)(cp-no|sc-col-no)(\s|$)/.test(headRow().cells[0].className)); };
    function numberRows() {
      for (const tr of body.rows) {
        const td = tr.cells[0];
        if (td && td.classList.contains("lg-rh") && tr.dataset.i != null) {
          const rn = String(Number(tr.dataset.i) + 2);
          if (td.dataset.rn !== rn) td.dataset.rn = rn;
        }
      }
    }
    function paintHeadings() {
      table.classList.toggle("lg-headings", headings);
      const ths = headRow() ? headRow().cells : [];
      const g = gutter();
      [...ths].forEach((th, c) => {
        th.dataset.letter = letter(c);
        th.classList.toggle("lg-rhhead", g && c === 0);
      });
      if (g) numberRows();
    }
    function paintWidths() {
      wStyle.textContent = Object.entries(widths).map(([key, w]) => {
        let c = -1;
        for (let x = 0; x < cfg.colCount; x++) if (cfg.colKey(x) === key) c = x;
        return c < 0 ? "" : `#${table.id} tr > :nth-child(${c + 1}){width:${w}px;min-width:${w}px;max-width:${w}px;overflow:hidden;text-overflow:ellipsis}`;
      }).join("\n");
    }
    // Freeze Panes: sticky cells, measured from the table as it is now
    function paintFreeze() {
      if (!fine || (cfg.ownFreeze && isDefaultFreeze())) { fStyle.textContent = ""; windowRows(); return; }
      windowRows();   // the frozen rows are laid out before they are measured
      const T = `#${table.id}`;
      const ths = headRow() ? [...headRow().cells] : [];
      const out = [`${T} thead th{z-index:5}`];
      // columns: left offsets of the shown ones (after the Headings gutter)
      let left = headings && gutter() ? GW : 0, lastC = -1;
      for (let c = 0; c < Math.min(freeze.cols, cfg.colCount); c++) {
        if (!visible(c) || !ths[c]) continue;
        const n = c + 1;
        out.push(`${T} tr > :nth-child(${n}){position:sticky;left:${left}px}`,
          `${T} tbody td:nth-child(${n}){z-index:3;background-color:${BG}}`,
          `${T} tbody tr:nth-child(even) td:nth-child(${n}){box-shadow:inset 0 0 0 999px rgba(26,46,87,.035)}`,
          `${T} tbody tr:hover td:nth-child(${n}){box-shadow:inset 0 0 0 999px rgba(212,175,55,.10)}`,
          `${T} thead th:nth-child(${n}){z-index:6}`);
        left += ths[c].getBoundingClientRect().width / zm();
        lastC = n;
      }
      if (lastC > 0) out.push(`${T} tr > :nth-child(${lastC}){box-shadow:2px 0 0 ${LINE}}`,
        `${T} tbody tr:nth-child(even) td:nth-child(${lastC}){box-shadow:inset 0 0 0 999px rgba(26,46,87,.035),2px 0 0 ${LINE}}`,
        `${T} tbody tr:hover td:nth-child(${lastC}){box-shadow:inset 0 0 0 999px rgba(212,175,55,.10),2px 0 0 ${LINE}}`);
      // rows: the first ones shown, under the header
      if (freeze.rows) {
        let top = headRow() ? headRow().getBoundingClientRect().height / zm() : 0;
        const list = rowsShown().slice(0, freeze.rows);
        list.forEach((tr, k) => {
          const sel = `${T} tbody tr[data-i="${tr.dataset.i}"]`;
          const lastRow = k === list.length - 1;
          out.push(`${sel} > td{position:sticky;top:${top}px;z-index:2;background-color:${BG}}`,
            `${sel} > td:nth-child(-n+${Math.max(lastC, 0)}), ${sel} > td:last-child{z-index:4}`);   // (last: a sticky Actions column)
          if (lastRow) out.push(`${sel} > td{border-bottom:2px solid #9AA6BC}`);
          top += tr.getBoundingClientRect().height / zm();
        });
      }
      fStyle.textContent = out.join("\n");
    }
    function layout() { paintHeadings(); paintWidths(); paintFreeze(); }
    function setHeadings(on) {
      headings = !!on && fine;
      store(HKEY, headings);
      paintHeadings();
      requestAnimationFrame(paintFreeze);   // the header's height changed
      notify();
    }
    function resetWidths() { widths = {}; store(WKEY, widths); paintWidths(); requestAnimationFrame(paintFreeze); notify(); }
    function setFreeze(f, save) {
      freeze = { cols: Math.max(FREEZE0.cols, f.cols | 0), rows: Math.max(0, f.rows | 0), v: 2 };
      if (save) store(FKEY, freeze);
      paintFreeze();
      notify();
    }
    function freezeHere() {
      if (!act) { cfg.toast(t("freezePick"), "warning"); return; }
      const list = rowsShown();
      const rows = Math.max(0, posOf(list, act.i));   // (the names row / a row not shown: 0)
      const cols = Math.max(FREEZE0.cols, act.c);
      const ths = headRow() ? [...headRow().cells] : [];
      let w = 0, h = 0;
      for (let c = 0; c < cols; c++) if (visible(c) && ths[c]) w += ths[c].getBoundingClientRect().width;
      for (let p = 0; p < rows; p++) h += list[p].getBoundingClientRect().height || rowH;   // (rows off screen: not laid out)
      const box = cfg.wrap || table.parentElement;
      const headH = headRow() ? headRow().getBoundingClientRect().height : 0;
      if (w > box.clientWidth * 0.7 || h > (box.clientHeight - headH) * 0.6) { cfg.toast(t("freezeTooBig"), "warning"); return; }
      setFreeze({ cols, rows }, true);
      cfg.toast(t("frozen", { rows, cols }), "success");
    }
    const unfreeze = () => setFreeze(FREEZE0, true);

    // drag a column's border in the header (the A B C letters sit in the
    // same cell) to resize; double-click it: auto. Either side of the
    // border grabs, and the cursor shows ↔ there (as on Daily Arrear —
    // the th's own pointer cursor hid it before).
    const EDGE = 6, MIN_W = 40;
    let rz = null, eatClick = false;
    const edgeCol = e => {
      const th = e.target.closest && e.target.closest("th");
      if (!th || th.parentElement !== headRow()) return -1;
      const r = th.getBoundingClientRect();
      const c = th.cellIndex;
      if (e.clientX >= r.right - EDGE) return c >= 1 ? c : -1;
      if (e.clientX <= r.left + EDGE) {
        let p = c - 1;
        while (p >= 1 && !visible(p)) p--;
        return p >= 1 ? p : -1;
      }
      return -1;
    };
    head.addEventListener("pointermove", e => {
      if (!fine || rz || e.pointerType !== "mouse") return;
      head.classList.toggle("xg-edge", edgeCol(e) >= 0);
    });
    head.addEventListener("pointerleave", () => { if (!rz) head.classList.remove("xg-edge"); });
    head.addEventListener("pointerdown", e => {
      if (!fine || e.pointerType !== "mouse" || e.button !== 0) return;
      const c = edgeCol(e);
      if (c < 0) return;
      e.preventDefault();
      e.stopPropagation();
      rz = { c, x0: e.clientX, w0: headRow().cells[c].getBoundingClientRect().width, key: cfg.colKey(c) };
      document.body.classList.add("xg-resizing");
    }, true);
    document.addEventListener("pointermove", e => {
      if (!rz) return;
      widths[rz.key] = Math.max(MIN_W, Math.round(rz.w0 + e.clientX - rz.x0));
      paintWidths();
    });
    document.addEventListener("pointerup", () => {
      if (!rz) return;
      const moved = widths[rz.key] != null && Math.abs(widths[rz.key] - rz.w0) > 1;
      if (!moved) delete widths[rz.key];
      store(WKEY, widths);
      rz = null;
      eatClick = true;   // not a sort
      setTimeout(() => { eatClick = false; }, 0);
      document.body.classList.remove("xg-resizing");
      head.classList.remove("xg-edge");
      paintWidths();
      paintFreeze();
      notify();
    });
    head.addEventListener("click", e => { if (eatClick || (fine && e.pointerType === "mouse" && edgeCol(e) >= 0)) { e.stopPropagation(); e.preventDefault(); eatClick = false; } }, true);
    head.addEventListener("dblclick", e => {
      const c = edgeCol(e);
      if (c < 0) return;
      e.stopPropagation();
      delete widths[cfg.colKey(c)];
      store(WKEY, widths);
      paintWidths();
      paintFreeze();
      notify();
    }, true);

    // ---------- the names row: pick it like Daily Arrear (computers) ----------
    // Headings on: the "1" left of the names picks the names row, a letter
    // the whole column (drag along the letters: several), the corner
    // every cell. Shift+click a name stretches the range up to it. A
    // plain click on a name still sorts (and its cell is where a drag up
    // from the rows ends). These clicks do not sort.
    const lastRowI = () => { const l = rowsShown(); return l.length ? Number(l[l.length - 1].dataset.i) : H; };
    head.addEventListener("pointerdown", e => {
      if (!fine || e.pointerType !== "mouse" || e.button !== 0 || rz) return;
      const th = e.target.closest && e.target.closest("th");
      if (!th || th.parentElement !== headRow() || e.target.closest("button, input, select, a, [data-stop]")) return;
      const r = th.getBoundingClientRect();
      const inGut = headings && th.cellIndex === 0 && gutter() && e.clientX < r.left;
      const inBand = headings && e.clientY < r.top + 20;
      const c = th.cellIndex;
      const add = (e.ctrlKey || e.metaKey) && !e.shiftKey && !!act;
      const pick = (a, b) => {
        e.preventDefault();
        table.focus({ preventScroll: true });
        tapped.clear();
        if (add) extra.push({ a: act, b: anc || act }); else if (!e.shiftKey) extra = [];
        anc = a; act = b;
        paint();
        eatClick = true;
      };
      if (inGut && inBand) pick({ i: H, c: firstCol() }, { i: lastRowI(), c: lastCol() });
      else if (inGut) { pick(e.shiftKey && act ? { i: (anc || act).i, c: firstCol() } : { i: H, c: firstCol() }, { i: H, c: lastCol() }); drag = "row"; }
      else if (inBand) { pick({ i: H, c: e.shiftKey && act ? (anc || act).c : c }, { i: lastRowI(), c }); drag = "col"; }
      else if (e.shiftKey && act) { pick(anc || act, { i: H, c }); }
      else {
        // a name: its cell (a drag goes on into the rows); the click sorts
        if (add) extra.push({ a: act, b: anc || act }); else extra = [];
        tapped.clear();
        table.focus({ preventScroll: true });
        anc = null; act = { i: H, c };
        paint();
        drag = "cell";
        return;
      }
      table.classList.add("lg-dragging");
    }, true);
    // drag along the letters: more columns
    document.addEventListener("pointermove", e => {
      if (drag !== "col") return;
      const th = headOf(document.elementFromPoint(e.clientX, e.clientY)) || (cellOf(document.elementFromPoint(e.clientX, e.clientY)) || null);
      if (th && th.c !== act.c) { act = { i: act.i, c: th.c }; paint(); }
    });
    document.addEventListener("pointerup", () => { if (eatClick) setTimeout(() => { eatClick = false; }, 0); });

    // ---------- windowed rows: smooth scroll (owner, 12/2026) ----------
    // Every row stays in the table (the ▾ column filters, the selection,
    // copy and PDF read them), but only the rows near the screen are laid
    // out: the others are .lg-far (display: none) and two spacer rows keep
    // the height. ~1,000 rows with sticky No / Name made phones stutter
    // (57 ms a frame; 17 ms laid out like this), as Daily Arrear's
    // virtual list never did. The frozen rows (Freeze Panes) always show.
    const box = cfg.wrap || table.parentElement;
    if (fine) box.classList.add("lg-xlscroll");   // Excel's scrollbars (xl-grid.css, owner 16/12/2026)
    const WIN_MIN = 150;   // fewer rows: all laid out
    const BUF = 40;        // rows kept above / below the screen
    // each spacer is a <tbody> of its own around the rows' one, so that
    // keeps only the rows (its :nth-child, .rows and the column filters as before)
    const spacer = () => { const tb = document.createElement("tbody"); tb.className = "lg-spacer"; tb.setAttribute("aria-hidden", "true"); tb.innerHTML = '<tr><td colspan="99"></td></tr>'; return tb; };
    const spTop = spacer(), spBot = spacer();
    let rowH = 33, win = "", wraf = 0, wStart = 0, wEnd = 0;
    const setH = (sp, h) => { sp.rows[0].cells[0].style.height = `${h / zm()}px`; };   // (rowH: on screen, zoom and all)
    function windowRows() {
      wraf = 0;
      const list = rowsShown();
      const n = list.length;
      if (n <= WIN_MIN) {
        if (win !== "all") { list.forEach(tr => tr.classList.remove("lg-far")); spTop.remove(); spBot.remove(); win = "all"; }
        return;
      }
      const k = fine ? Math.min(freeze.rows || 0, n) : 0;
      const base = `${n}:${k}`;
      if (!win) {
        // new rows: hide the far ones before anything is measured (reading
        // the scroll would lay the whole table out: ~300 ms for 900 rows);
        // the spacer keeps the height, so the scroll position holds
        const end0 = Math.min(n, k + WIN_MIN);
        list.forEach((tr, p) => {
          const far = p >= end0;
          if (tr.classList.contains("lg-far") !== far) tr.classList.toggle("lg-far", far);
        });
        if (spTop.nextSibling !== body) body.parentNode.insertBefore(spTop, body);
        if (body.nextSibling !== spBot) body.parentNode.insertBefore(spBot, body.nextSibling);
        setH(spTop, 0);
        setH(spBot, (n - end0) * rowH);
        win = base;
        wStart = k;
        wEnd = end0;
      }
      const seen = list.find((tr, p) => p >= k && !tr.classList.contains("lg-far"));
      const h = seen && seen.getBoundingClientRect().height;
      if (h > 4) rowH = h;
      // in blocks (as Daily Arrear builds its rows): nothing changes while
      // the screen is 10+ rows inside the laid-out part; then one step of
      // ~40 rows. A step every frame = the whole table laid out each frame.
      const vTop = Math.floor(box.scrollTop / rowH);
      // (the box before its height is set is as tall as the table: the screen, at most)
      const vBot = vTop + Math.ceil(Math.min(box.clientHeight || innerHeight, innerHeight) / rowH);
      if (win === base && vTop - wStart >= 10 && wEnd - vBot >= 10) return;
      if (win === base && wStart <= k && vTop - k >= 0 && wEnd - vBot >= 10) return;   // at the top
      if (win === base && wEnd >= n && wEnd - vBot >= 0 && vTop - wStart >= 10) return;   // at the end
      const start = Math.max(k, Math.min(vTop - BUF, n - 1));
      const end = Math.min(n, Math.max(start, vBot + BUF));
      win = base;
      wStart = start;
      wEnd = end;
      list.forEach((tr, p) => {
        const far = p >= k && (p < start || p >= end);
        if (tr.classList.contains("lg-far") !== far) tr.classList.toggle("lg-far", far);
      });
      // the spacers sit before and after the rows and never move (moving a
      // row would renumber the others: :nth-child zebra = every cell restyled).
      // The frozen rows come after the top one: sticky, they stay on top.
      if (spTop.nextSibling !== body) body.parentNode.insertBefore(spTop, body);
      if (body.nextSibling !== spBot) body.parentNode.insertBefore(spBot, body.nextSibling);
      setH(spTop, (start - k) * rowH);
      setH(spBot, (n - end) * rowH);
    }
    // a row about to be shown (keys, menu): lay its part of the list out first
    function reveal(tr) {
      if (!tr.classList.contains("lg-far")) return;
      const p = rowsShown().indexOf(tr);
      if (p < 0) return;
      box.scrollTop = Math.max(0, p * rowH - box.clientHeight / 2);
      windowRows();
    }
    box.addEventListener("scroll", () => { if (!wraf) wraf = requestAnimationFrame(windowRows); }, { passive: true });

    // rows filtered by the ▾ column filters: the frozen rows / range / window change
    // (not the rows this file lays out or not: .lg-far)
    let lraf = 0;
    const colf = v => /(^|\s)cr-colf-hide(\s|$)/.test(v || "");
    new MutationObserver(() => { numberRows(); if (hiddenRows.size) applyHiddenRows(); }).observe(body, { childList: true });
    new MutationObserver(ms => {
      if (!ms.some(m => m.target.tagName === "TR" && colf(m.oldValue) !== colf(m.target.className))) return;
      if (!lraf) lraf = requestAnimationFrame(() => { lraf = 0; win = ""; windowRows(); paintFreeze(); paint(); });
    }).observe(body, { attributes: true, attributeFilter: ["class"], subtree: true, attributeOldValue: true });
    window.addEventListener("resize", () => requestAnimationFrame(paintFreeze));

    // ---------- the status bar (computers), like Daily Arrear ----------
    // In the page's own bar (cfg.statusEl, at the foot of the screen):
    // Ready, the selected range's size (3R × 2C), then the selection's
    // figures in Excel's order (Average, Count, Sum; right-click picks
    // them, a click copies one) and the zoom slider (kept per device).
    const SKEY = "lg_grid_stats";
    const STATS = ["avg", "count", "numCount", "min", "max", "sum"];
    let statsOn = new Set(["avg", "count", "sum"]);
    { const v = load(SKEY, null); if (Array.isArray(v)) statsOn = new Set(v.filter(k => STATS.includes(k))); }
    const ZKEY = ST.zoom || `${HKEY}_zoom`, ZMIN = 0.7, ZMAX = 1.5;
    { const z = Number(load(ZKEY, 1)); if (fine && z >= ZMIN && z <= ZMAX) zoom = z; }
    let stData = null;
    const fmtN = x => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
    // a figure: amounts, counts ($ 1,234.50 / 12% / (300) …); not the No
    // column, nor ids / phones / dates (their key says so)
    const NOT_NUM = /(^|_)(cif|ld|loanid|id|phone|tel|mobile|date|at|no|cycle|code|acc|account)$|date|phone|cif/i;
    const numCol = c => { const k = cfg.colKey(c); return !!k && !NOT_NUM.test(k) && !(c === 0 && gutter()); };
    function numOf(v) {
      if (typeof v === "number") return isFinite(v) ? v : null;
      let s = String(v ?? "").trim();
      if (!s) return null;
      const neg = /^\(.*\)$/.test(s);
      s = s.replace(/^\(|\)$/g, "").replace(/[$,%\s]|USD|KHR|៛/gi, "");
      if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
      const x = Number(s);
      return neg ? -x : x;
    }
    function statValue(k, d) {
      if (k === "count") return d.count;
      if (k === "numCount") return d.nums;
      if (!d.nums) return null;
      return k === "sum" ? d.sum : k === "avg" ? d.sum / d.nums : k === "min" ? d.min : d.max;
    }
    function statusPaint(rs) {
      if (!stEl) return;
      if (rs) {
        // one cell alone / nothing: no figures (Excel shows none)
        const one = rs.length === 1 && rs[0].p0 === rs[0].p1 && rs[0].c0 === rs[0].c1;
        if (!rs.length || one) stData = null;
        else {
          let count = 0, nums = 0, sum = 0, min = Infinity, max = -Infinity;
          const seen = rs.length > 1 ? new Set() : null;
          const rowSet = new Set(), colSet = new Set();
          for (const R of rs) {
            for (let c = R.c0; c <= R.c1; c++) if (visible(c)) colSet.add(c);
            for (let p = R.p0; p <= R.p1; p++) {
              rowSet.add(p);
              const i = p < 0 ? H : Number(R.list[p].dataset.i);
              for (let c = R.c0; c <= R.c1; c++) {
                if (!visible(c)) continue;
                if (seen) { const key = `${p}:${c}`; if (seen.has(key)) continue; seen.add(key); }
                const v = p < 0 ? cfg.colLabel(c) : cfg.text(i, c);
                if (String(v ?? "").trim() !== "") count++;
                if (p < 0 || !numCol(c)) continue;
                const x = numOf(v);
                if (x === null) continue;
                nums++; sum += x;
                if (x < min) min = x;
                if (x > max) max = x;
              }
            }
          }
          const R = rs.length === 1 ? rs[0] : null;
          stData = { count, nums, sum, min, max, rows: R ? rowSet.size : 0, cols: R ? colSet.size : 0 };
        }
      }
      const d = stData;
      stEl.mode.innerHTML = `<span class="lg-st-ready">${esc(t("ready"))}</span>` + (d && d.rows ? `<span class="lg-st-size">${d.rows.toLocaleString("en-US")}R × ${d.cols}C</span>` : "");
      stEl.stats.innerHTML = !d ? "" : STATS.filter(k => statsOn.has(k)).map(k => {
        const v = statValue(k, d);
        if (v === null) return "";
        const cnt = k === "count" || k === "numCount";
        const raw = cnt ? String(v) : String(Math.round(v * 100) / 100);
        return `<button type="button" class="lg-st-stat" data-v="${raw}" title="${esc(t("copyStat"))}">${esc(t(k))}: <b>${cnt ? v.toLocaleString("en-US") : fmtN(v)}</b></button>`;
      }).join("");
      stEl.range.value = String(Math.round(zoom * 100));
      stEl.pct.textContent = `${Math.round(zoom * 100)}%`;
    }
    function applyZoom() {
      table.style.zoom = zoom === 1 ? "" : String(zoom);
      win = ""; windowRows(); paintFreeze();
    }
    function setZoom(z) {
      zoom = Math.round(Math.max(ZMIN, Math.min(ZMAX, z)) * 10) / 10;
      store(ZKEY, zoom);
      applyZoom();
      statusPaint();
    }
    let stMenu = null;
    function statusMenu(x, y) {
      if (!stMenu) {
        stMenu = document.createElement("div");
        stMenu.className = "lg-st-menu";
        stMenu.setAttribute("role", "menu");
        document.body.appendChild(stMenu);
        stMenu.addEventListener("click", e => {
          const b = e.target.closest("[data-k]");
          if (!b) return;
          const k = b.dataset.k;
          if (statsOn.has(k)) statsOn.delete(k); else statsOn.add(k);
          store(SKEY, [...statsOn]);
          b.setAttribute("aria-checked", String(statsOn.has(k)));
          statusPaint();
        });
        document.addEventListener("pointerdown", e => { if (!stMenu.hidden && !(e.target.closest && e.target.closest(".lg-st-menu"))) stMenu.hidden = true; }, true);
        document.addEventListener("keydown", e => { if (e.key === "Escape") stMenu.hidden = true; });
        window.addEventListener("resize", () => { stMenu.hidden = true; });
      }
      const d = stData;
      stMenu.innerHTML = `<div class="lg-st-menu-title">${esc(t("statusMenu"))}</div>` + STATS.map(k => {
        const v = d ? statValue(k, d) : null;
        const val = v === null ? "" : (k === "count" || k === "numCount" ? v.toLocaleString("en-US") : fmtN(v));
        return `<button type="button" role="menuitemcheckbox" data-k="${k}" aria-checked="${statsOn.has(k)}"><span class="lg-st-tick">✓</span><span>${esc(t(k))}</span><span class="lg-st-val">${val}</span></button>`;
      }).join("");
      stMenu.hidden = false;
      const r = stMenu.getBoundingClientRect();
      stMenu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
      stMenu.style.top = `${Math.max(8, y - r.height - 6)}px`;
    }
    if (fine && cfg.statusEl) {
      const host = cfg.statusEl;
      host.classList.add("lg-status-host");
      const mode = document.createElement("span");
      mode.className = "lg-st-mode";
      mode.setAttribute("aria-live", "polite");
      host.insertBefore(mode, host.firstChild);
      const right = document.createElement("span");
      right.className = "lg-st-right";
      right.innerHTML = `<span class="lg-st-stats"></span><span class="lg-st-zoom">` +
        `<button type="button" class="lg-st-zbtn" data-z="-1" aria-label="Zoom out">−</button>` +
        `<input type="range" class="lg-st-range" min="${ZMIN * 100}" max="${ZMAX * 100}" step="10" aria-label="Zoom">` +
        `<button type="button" class="lg-st-zbtn" data-z="1" aria-label="Zoom in">+</button>` +
        `<button type="button" class="lg-st-pct"></button></span>`;
      host.appendChild(right);
      stEl = { mode, stats: right.querySelector(".lg-st-stats"), range: right.querySelector(".lg-st-range"), pct: right.querySelector(".lg-st-pct") };
      // its clicks stay here (Loan Completed's bar opens its details on a click)
      ["click", "keydown", "pointerdown"].forEach(ev => right.addEventListener(ev, e => e.stopPropagation()));
      mode.addEventListener("click", e => e.stopPropagation());
      stEl.range.addEventListener("input", () => setZoom(Number(stEl.range.value) / 100));
      right.querySelectorAll(".lg-st-zbtn").forEach(b => b.addEventListener("click", () => setZoom(zoom + 0.1 * Number(b.dataset.z))));
      stEl.pct.addEventListener("click", () => setZoom(1));
      right.addEventListener("click", e => {
        const b = e.target.closest("[data-v]");
        if (!b) return;
        const text = b.dataset.v;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => cfg.toast(t("copiedValue", { v: text }), "success"), () => {});
      });
      host.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); statusMenu(e.clientX, e.clientY); });
      window.addEventListener("cm-language-changed", () => statusPaint());
      if (zoom !== 1) requestAnimationFrame(applyZoom);
      statusPaint();
    }

    return {
      // new rows / order / filters: the selection goes
      // (clearPaint: the rows may still be on screen, e.g. «Cancel» of the picked rows)
      reset() { act = anc = null; extra = []; tapped.clear(); clearPaint(); win = ""; applyHiddenRows(); windowRows(); statusPaint([]); if (cfg.onChange) cfg.onChange(0); requestAnimationFrame(layout); },
      refresh: paint,
      rows: picked,
      // pick these rows (data-i) as whole rows, like tapping their numbers; [] = none
      pickRows(list) { tapped.clear(); act = anc = null; extra = []; (list || []).forEach(i => tapped.add(Number(i))); paint(); },
      layout,
      setHeadings,
      get headings() { return headings; },
      get hiddenRows() { return hiddenRows.size; },
      showRows() { hiddenRows.clear(); applyHiddenRows(); win = ""; windowRows(); paintFreeze(); paint(); },
      get frozen() { return !isDefaultFreeze(); },
      resetWidths,
      freezeHere,
      unfreeze,
      openMenu(x, y, fromHold, c) { if (fromHold) held = true; if (c != null) ctxC = c; openMenu(x, y); },
      // (touch: false) the tap that closed the menu / ended a hold: not a pick
      eatTap() { const v = eatNext; eatNext = false; return v; },
      snapshot: () => ({ headings, widths: { ...widths }, freeze: { ...freeze, v: 2 } }),
      restore(v) {
        if (!v) return;
        headings = fine && (v.headings == null ? cfg.headingsDefault === true : v.headings !== false);
        store(HKEY, headings);
        widths = v.widths && typeof v.widths === "object" ? { ...v.widths } : {};
        store(WKEY, widths);
        freeze = v.freeze && v.freeze.cols >= 1 ? { cols: v.freeze.cols + (v.freeze.v ? 0 : 1), rows: v.freeze.rows || 0, v: 2 } : { ...FREEZE0, v: 2 };
        store(FKEY, freeze);
        paintHeadings(); paintWidths();
        requestAnimationFrame(paintFreeze);
        notify();
      },
    };
  }

  window.XLGrid = window.LCGrid = { create };
})();
