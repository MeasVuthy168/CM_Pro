// =========================================================
// lc-grid.js — Loan Completed's table works like Excel (owner, 12/2026),
// like Daily Arrear's (arrears-grid.js), on the page's own table:
//
//   mouse   click a cell = the active cell (gold box); Shift+click or
//           drag = a range; click / drag the row numbers = whole rows
//   keys    ↑ ↓ ← →, Tab, Shift+arrow (range), Ctrl+arrow (to the edge),
//           Home / End, Ctrl+Home / End, PageUp / PageDown,
//           Ctrl+A (every row shown), Ctrl+C (copy, pastes into Excel),
//           Esc (clear), Shift+F10 / the menu key (the right-click menu)
//   right-click   copy (with headers), sort, hide / show columns,
//           export the selection to Excel, delete the selected loans (admin)
//   phones  tap a row number to pick / unpick that row (admin delete)
//
// The selection is kept as row indexes (the <tr data-i>) and column
// indexes, so the ▾ column filters (rows with .cr-colf-hide) and the
// hidden columns are skipped, and left out of copy.
//
//   LCGrid.create({
//     table, body, head,          the <table>, its <tbody> and <thead>
//     colCount, colLabel(c), colKey(c), colHidden(c), canHide(c),
//     text(i, c),                 a cell's value for copy (i = data-i)
//     sort(key, dir), hide(cols), hiddenCount(), showAll(),
//     exportRows(rows),           Export selection (rows = data-i list)
//     canDelete, deleteRows(rows) admin
//     onChange(n),                after each change: n = rows picked
//     t(key, vars), toast(msg, type)
//   })  →  { reset(), rows() }
// =========================================================
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function create(cfg) {
    const { table, body, head, t } = cfg;
    const fine = !!(window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches);
    let act = null;        // { i, c } the active cell (i = data-i)
    let anc = null;        // { i, c } the range's other corner
    let drag = null;       // "cell" | "row" while the mouse is down
    const tapped = new Set();   // phones: rows picked by tapping their number
    let painted = [];
    let ctxC = null;       // the column right-clicked (sort / hide there)

    table.tabIndex = 0;
    table.classList.add("lg-grid");

    // the rows shown (not filtered out by the ▾ column filters)
    const rowsShown = () => [...body.rows].filter(tr => !tr.classList.contains("cr-colf-hide") && tr.dataset.i != null);
    const posOf = (list, i) => list.findIndex(tr => Number(tr.dataset.i) === i);
    const visible = c => !cfg.colHidden(c);
    const firstCol = () => { for (let c = 0; c < cfg.colCount; c++) if (visible(c)) return c; return 0; };
    const lastCol = () => { for (let c = cfg.colCount - 1; c >= 0; c--) if (visible(c)) return c; return 0; };
    function stepC(c, d) {
      for (let x = c + d; x >= 0 && x < cfg.colCount; x += d) if (visible(x)) return x;
      return c;
    }

    // the range, as positions in the rows shown: { list, p0, p1, c0, c1 }
    function rect() {
      if (!act) return null;
      const list = rowsShown();
      const pa = posOf(list, act.i);
      if (pa < 0) return null;
      const a = anc || act;
      let pb = posOf(list, a.i);
      if (pb < 0) pb = pa;
      return { list, p0: Math.min(pa, pb), p1: Math.max(pa, pb), c0: Math.min(act.c, a.c), c1: Math.max(act.c, a.c) };
    }
    const rangeRows = () => { const R = rect(); return R ? R.list.slice(R.p0, R.p1 + 1).map(tr => Number(tr.dataset.i)) : []; };
    // the loans picked: the tapped rows (phones), else the range's rows
    const picked = () => (tapped.size ? [...tapped] : rangeRows());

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
      const R = rect();
      if (R) {
        const ths = head.rows[0] ? head.rows[0].cells : [];
        for (let c = R.c0; c <= R.c1; c++) if (visible(c)) mark(ths[c], "lg-colhd");
        for (let p = R.p0; p <= R.p1; p++) {
          const tr = R.list[p];
          mark(tr.cells[0], "lg-rowhd");
          if (R.p0 === R.p1 && R.c0 === R.c1) continue;   // one cell: the box only
          for (let c = R.c0; c <= R.c1; c++) if (visible(c)) mark(tr.cells[c], "lg-in");
        }
        const tr = R.list[posOf(R.list, act.i)];
        mark(tr && tr.cells[act.c], "lg-act");
      }
      if (cfg.onChange) cfg.onChange(picked().length);
    }

    function cellOf(el) {
      const td = el && el.closest && el.closest("td");
      if (!td || td.parentElement.parentElement !== body) return null;
      const tr = td.parentElement;
      if (tr.dataset.i == null) return null;
      return { i: Number(tr.dataset.i), c: td.cellIndex, td, rank: !!el.closest(".cr-rank") };
    }
    function show() {
      const R = rect();
      if (!R) return;
      const tr = R.list[posOf(R.list, act.i)];
      const td = tr && tr.cells[act.c];
      if (td) td.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    function go(i, c, extend) {
      if (!extend) anc = null;
      else if (!anc) anc = act;
      act = { i, c };
      paint();
      show();
    }
    function clear() {
      act = anc = null;
      tapped.clear();
      paint();
    }

    // ---------- mouse ----------
    table.addEventListener("pointerdown", e => {
      const hit = cellOf(e.target);
      if (!hit) return;
      if (e.pointerType !== "mouse") {
        // phones: a tap on the row number picks / unpicks the row
        if (hit.rank && cfg.canDelete) {
          if (tapped.has(hit.i)) tapped.delete(hit.i); else tapped.add(hit.i);
          act = anc = null;
          paint();
        }
        return;
      }
      if (e.button === 2) {
        ctxC = hit.c;
        // right-click inside the range keeps it; outside moves the cell
        const R = rect();
        const p = R ? posOf(R.list, hit.i) : -1;
        if (!(R && p >= R.p0 && p <= R.p1 && hit.c >= R.c0 && hit.c <= R.c1)) { tapped.clear(); go(hit.i, hit.c, false); }
        return;
      }
      if (e.button !== 0) return;
      e.preventDefault();   // no text selection while dragging
      table.focus({ preventScroll: true });
      tapped.clear();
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
      const hit = cellOf(document.elementFromPoint(e.clientX, e.clientY));
      if (!hit) return;
      if (drag === "row") { if (act.i !== hit.i) { act = { i: hit.i, c: lastCol() }; paint(); } }
      else if (act.i !== hit.i || act.c !== hit.c) { if (!anc) anc = act; act = { i: hit.i, c: hit.c }; paint(); }
    });
    document.addEventListener("pointerup", () => { if (drag) { drag = null; table.classList.remove("lg-dragging"); } });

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
        paint();
        return;
      }
      if (mod && (k === "c" || k === "C")) { if (act || tapped.size) { e.preventDefault(); copy(false); } return; }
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
      if (p < 0) return;
      let c = act.c;
      const page = Math.max(1, Math.floor((table.parentElement.clientHeight || 400) / 40) - 1);
      switch (k) {
        case "ArrowUp": p = mod ? 0 : Math.max(0, p - 1); break;
        case "ArrowDown": p = mod ? list.length - 1 : Math.min(list.length - 1, p + 1); break;
        case "ArrowLeft": c = mod ? firstCol() : stepC(c, -1); break;
        case "ArrowRight": c = mod ? lastCol() : stepC(c, 1); break;
        case "Tab": c = e.shiftKey ? stepC(c, -1) : stepC(c, 1); break;
        case "Home": c = firstCol(); if (mod) p = 0; break;
        case "End": c = lastCol(); if (mod) p = list.length - 1; break;
        case "PageUp": p = Math.max(0, p - page); break;
        case "PageDown": p = Math.min(list.length - 1, p + page); break;
        default: return;
      }
      e.preventDefault();
      go(Number(list[p].dataset.i), c, e.shiftKey && k !== "Tab");
    });

    // ---------- copy ----------
    function tsv(withHead) {
      const R = rect();
      const cols = [];
      let rows;
      if (tapped.size) {
        for (let c = 0; c < cfg.colCount; c++) if (visible(c)) cols.push(c);
        rows = rowsShown().map(tr => Number(tr.dataset.i)).filter(i => tapped.has(i));
      } else if (R) {
        for (let c = R.c0; c <= R.c1; c++) if (visible(c)) cols.push(c);
        rows = rangeRows();
      } else return { text: "", n: 0 };
      const clean = v => String(v ?? "").replace(/[\t\r\n]+/g, " ");
      const lines = rows.map(i => cols.map(c => clean(cfg.text(i, c))).join("\t"));
      if (withHead) lines.unshift(cols.map(c => clean(cfg.colLabel(c))).join("\t"));
      return { text: lines.join("\r\n"), n: rows.length * cols.length };
    }
    async function copy(withHead) {
      const { text, n } = tsv(withHead);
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
      cfg.toast(ok ? t("completion.lc.grid.copied", { n: n.toLocaleString() }) : t("completion.lc.grid.copyFailed"), ok ? "success" : "error");
    }

    // ---------- the right-click menu ----------
    const menu = document.createElement("div");
    menu.className = "lg-ctx";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    document.body.appendChild(menu);
    const menuOpen = () => !menu.hidden;
    function closeMenu() { if (!menu.hidden) { menu.hidden = true; table.focus({ preventScroll: true }); } }
    function buildMenu() {
      const R = rect();
      const items = [];
      const add = (id, label, ico, kbd, off, danger) => items.push({ id, label, ico, kbd, off, danger });
      const sep = () => items.push(null);
      add("copy", t("completion.lc.grid.copy"), "⧉", "Ctrl+C");
      add("copyHead", t("completion.lc.grid.copyHead"), "⧉");
      const cc = ctxC != null ? ctxC : act ? act.c : null;
      menu.dataset.col = cc == null ? "" : String(cc);
      if (cc != null && cfg.colKey(cc)) {
        const col = cfg.colLabel(cc);
        sep();
        add("sortAsc", t("completion.lc.grid.sortAsc", { col }), "↑");
        add("sortDesc", t("completion.lc.grid.sortDesc", { col }), "↓");
      }
      sep();
      const hideable = [];
      // whole rows picked: only the column right-clicked, not all of them
      const wholeRows = R && R.c0 === firstCol() && R.c1 === lastCol() && R.c0 !== R.c1;
      if (R && !tapped.size && !wholeRows) { for (let c = R.c0; c <= R.c1; c++) if (visible(c) && cfg.canHide(c)) hideable.push(c); }
      else if (cc != null && visible(cc) && cfg.canHide(cc)) hideable.push(cc);
      add("hide", t("completion.lc.grid.hide", { n: hideable.length }), "◫", "", !hideable.length);
      if (cfg.hiddenCount()) add("showAll", t("completion.lc.grid.showAll"), "▦");
      const n = picked().length;
      sep();
      add("exportSel", t("completion.lc.grid.exportSel", { n: n.toLocaleString() }), "⤓", "", !n);
      if (cfg.canDelete) {
        sep();
        add("delete", t("completion.lc.grid.delete", { n: n.toLocaleString() }), "🗑", "", !n, true);
      }
      menu.dataset.hide = hideable.join(",");
      let html = items.map(it => (it
        ? `<button type="button" role="menuitem" data-id="${it.id}"${it.off ? " disabled" : ""}${it.danger ? ' class="lg-danger"' : ""}><span class="lg-ctx-ico" aria-hidden="true">${it.ico}</span><span class="lg-ctx-lbl">${esc(it.label)}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ""}</button>`
        : '<div class="lg-ctx-sep" role="separator"></div>')).join("");
      const SEP = '<div class="lg-ctx-sep" role="separator"></div>';
      while (html.includes(SEP + SEP)) html = html.replace(SEP + SEP, SEP);
      menu.innerHTML = html;
    }
    function openMenu(x, y) {
      buildMenu();
      menu.hidden = false;
      const w = menu.offsetWidth, h = menu.offsetHeight;
      menu.style.left = `${Math.max(4, Math.min(x, innerWidth - w - 4))}px`;
      menu.style.top = `${Math.max(4, y + h > innerHeight - 4 ? y - h : y)}px`;
      menu.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
    }
    table.addEventListener("contextmenu", e => {
      if (!fine || !cellOf(e.target)) return;
      e.preventDefault();
      openMenu(e.clientX, e.clientY);
    });
    menu.addEventListener("click", e => {
      const b = e.target.closest("button[data-id]");
      if (!b || b.disabled) return;
      const id = b.dataset.id;
      const hide = (menu.dataset.hide || "").split(",").filter(Boolean).map(Number);
      const rows = picked();
      closeMenu();
      if (id === "copy") copy(false);
      else if (id === "copyHead") copy(true);
      else if (id === "sortAsc" || id === "sortDesc") cfg.sort(cfg.colKey(Number(menu.dataset.col)), id === "sortAsc" ? 1 : -1);
      else if (id === "hide") { cfg.hide(hide); paint(); }
      else if (id === "showAll") { cfg.showAll(); paint(); }
      else if (id === "exportSel") cfg.exportRows(rows);
      else if (id === "delete") cfg.deleteRows(rows);
    });
    menu.addEventListener("keydown", e => {
      const btns = [...menu.querySelectorAll("button:not([disabled])")];
      const i = btns.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); closeMenu(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
    });
    document.addEventListener("pointerdown", e => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
    window.addEventListener("scroll", () => { if (!menu.hidden) menu.hidden = true; }, true);
    window.addEventListener("resize", () => { if (!menu.hidden) menu.hidden = true; });

    return {
      // new rows / order / filters: the selection goes
      reset() { act = anc = null; tapped.clear(); painted = []; if (cfg.onChange) cfg.onChange(0); },
      refresh: paint,
      rows: picked,
    };
  }

  window.LCGrid = { create };
})();
