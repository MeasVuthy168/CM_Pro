/* =====================================================
   loan-completed.js — Completion › Loan Completed (owner, 06/12/2026)
   Loans that were in the previous OS and are gone from the new one
   (GET /api/completion/loans): KPI, filters by month / branch / officer,
   search by LD / CIF / name, a table like Daily Arrear (sort and
   Excel-style ▾ filter in each header, cr-colfilter.js) and an Excel
   export in the ⋮ menu. Loan Size / Last OS are USD (OS K / N). The OS
   comparison runs on the server by itself after each OS upload.
   ===================================================== */
(function () {
  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const token = localStorage.getItem("token") || sessionStorage.getItem("token") || "";

  const $ = id => document.getElementById(id);
  const el = {
    month: $("cpMonth"), branch: $("cpBranch"), co: $("cpCo"), resp: $("cpResp"), cls: $("cpClass"), product: $("cpProduct"), renewSel: $("cpRenew"), search: $("cpSearch"),
    list: $("cpList"), head: $("crThead"), body: $("crTbody"), wrap: $("cpTableWrap"), exp: $("btnExport"),
    menuBtn: $("btnArrearsMenu"), menu: $("arrearsMenuDropdown"),
    delPicked: $("btnDelPicked"), delMonth: $("btnDelMonth"), delCount: $("cpDelCount"),
    count: $("cpKpiCount"), size: $("cpKpiSize"), os: $("cpKpiOs"), wo: $("cpKpiWo"), renew: $("cpKpiRenew"),
    // layout like Daily Arrear (12/2026)
    searchX: $("cpSearchClear"), filterBtn: $("cpFilterBtn"), filterCount: $("cpFilterCount"), refresh: $("cpRefresh"),
    chips: $("cpChipList"), clearAll: $("cpClearAll"),
    sheet: $("cpFilterSheet"), dim: $("cpFilterDim"), sheetClose: $("cpFilterClose"), sheetDone: $("cpFilterDone"), result: $("cpFilterResult"),
    status: $("cpStatus"), pop: $("cpStatusPop"),
    colsBtn: $("cpColsBtn"), colsPop: $("cpColsPop"), colsList: $("cpColsList"), colsAll: $("cpColsAll"), fsBtn: $("cpFsBtn"),
    menuCols: $("cpMenuCols"), menuFs: $("cpMenuFs"),
    popCount: $("cpPopCount"), popSize: $("cpPopSize"), popOs: $("cpPopOs"), popRenew: $("cpPopRenew"), popWo: $("cpPopWo"), popWoRow: $("cpPopWoRow")
  };
  // toast.js's CMToast is a top-level const (not on window).
  function toast(message, type) {
    try { if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type, title: message, message: "", duration: 3500 }); } catch (e) { /* ignore */ }
  }
  let last = null;
  let reqSeq = 0;
  let shown = [];   // the table's rows, in its order (Export PDF / Print)
  let sortState = { key: "completedOn", type: "date", dir: -1 };
  // Admin: delete picked loans or a whole month by hand (owner, 07/12/2026).
  let user = {};
  try { user = JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}"); } catch (e) { /* ignore */ }
  const isAdmin = String(user.role || "").toLowerCase() === "admin";
  let grid = null;   // xl-grid.js: cell selection, copy, right-click menu

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = v => "$" + Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const usd2 = v => "$" + Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dmy = k => (/^\d{4}-\d{2}-\d{2}$/.test(k || "") ? `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}` : (k || "—"));
  const monthLabel = m => (/^\d{4}-\d{2}$/.test(m || "") ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : m);
  const dayLabel = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d);
  // the period shown: the months picked whole, then the single days
  const periodList = () => (last ? (last.pickedMonths || []).map(monthLabel).concat((last.pickedDays || []).map(dayLabel)) : []);

  const statusText = r => t(r.status === "Written off" ? "completion.lc.writtenOff" : "completion.lc.paidOff");
  // Renew (owner, 08/12/2026): the same CIF has a new LD disbursed within
  // 30 days after the payoff date; once Yes it stays Yes (the server keeps
  // it). null = Written off / not known.
  const renewText = r => (r.renew ? t(r.renew.yes ? "completion.lc.renewYes" : "completion.lc.renewNo") : "—");
  const renewFirst = r => (r.renew && r.renew.yes && r.renew.loans && r.renew.loans[0]) || null;
  function renewHtml(r) {
    if (!r.renew) return "—";
    if (!r.renew.yes) return `<span class="cp-chip is-norenew">${esc(renewText(r))}</span>`;
    const loans = r.renew.loans || [];
    const tip = loans.map(l => `${l.ld || l.key} · ${dmy(l.disbDate)} · ${usd(l.loanSize)}`).join("\n");
    return `<span class="cp-chip is-renew" title="${esc(tip)}">${esc(renewText(r))}</span>`;
  }
  // The new loan(s) after Renew (owner, 12/2026), as in the Excel export:
  // every new LD; disbursed and loan size of the first one.
  const newLds = r => (renewFirst(r) ? r.renew.loans.map(l => l.ld || l.key).join(", ") : "");
  const newDisb = r => (renewFirst(r) ? renewFirst(r).disbDate || "" : "");
  const newSize = r => (renewFirst(r) ? renewFirst(r).loanSize || 0 : null);
  // Table columns: [sort key, type, i18n label, cell value for sorting, cell HTML]
  const COLS = [
    // No (owner, 12/2026): its own column, like Daily Arrear — the row
    // header (click / drag it: whole rows; phones: tap it to pick the row)
    ["_no", "int", "completion.lc.colNo", () => 0, (r, i) => String(i + 1)],
    // phones: a Renew dot before the name (green Yes, grey ring No; hidden on computers)
    ["_name", "text", "completion.lc.colName", r => r.name || r.nameEn || "", r => (r.renew ? `<i class="cp-rn-dot ${r.renew.yes ? "is-yes" : "is-no"}" aria-hidden="true"></i>` : "") + esc(r.name || r.nameEn || "—")],
    ["key", "text", "completion.lc.colKey", r => r.key, r => esc(r.key)],
    ["co", "text", "completion.lc.co", r => r.coName || r.coId || "", r => esc(r.coName || r.coId || "—")],
    ["coResp", "text", "completion.lc.coResp", r => r.coRespName || "", r => esc(r.coRespName || "—")],
    ["branch", "text", "completion.lc.branch", r => r.branch || "", r => esc(r.branch || "—")],
    ["location", "text", "completion.lc.location", r => r.location || "", r => esc(r.location || "—")],
    ["product", "text", "completion.lc.colProduct", r => r.product || "", r => esc(r.product || "—")],
    ["cls", "text", "completion.lc.class", r => r.loanClass || "", r => (r.loanClass ? `<span class="cp-chip is-class">${esc(r.loanClass)}</span>` : "—")],
    ["ccy", "text", "completion.lc.colCcy", r => r.ccy || "", r => esc(r.ccy || "—")],
    ["loanSize", "number", "completion.lc.loanSizeUsd", r => r.loanSize || 0, r => usd(r.loanSize)],
    ["osUsd", "number", "completion.lc.lastOsUsd", r => r.osUsd || 0, r => usd2(r.osUsd)],
    ["disbDate", "date", "completion.lc.disbursed", r => r.disbDate || "", r => dmy(r.disbDate)],
    ["maturity", "date", "completion.lc.maturity", r => r.maturity || "", r => dmy(r.maturity)],
    ["completedOn", "date", "completion.lc.completedOn", r => r.completedOn || "", r => dmy(r.completedOn)],
    ["status", "text", "completion.lc.colStatus", r => statusText(r), r => `<span class="cp-chip ${r.status === "Written off" ? "is-wo" : "is-paid"}">${esc(statusText(r))}</span>`],
    ["renew", "text", "completion.lc.colRenew", r => renewText(r), r => renewHtml(r)],
    ["newLd", "text", "completion.lc.xNewLd", r => newLds(r), r => esc(newLds(r) || "—")],
    ["newDisb", "date", "completion.lc.xNewDisb", r => newDisb(r), r => (newDisb(r) ? dmy(newDisb(r)) : "—")],
    ["newSize", "number", "completion.lc.xNewSize", r => newSize(r) ?? -1, r => (newSize(r) == null ? "—" : usd(newSize(r)))]
  ];

  function sortedRows(rows) {
    const col = COLS.find(c => c[0] === sortState.key);
    if (!col) return rows;
    const val = col[3], dir = sortState.dir;
    const cmp = col[1] === "number" ? (a, b) => val(a) - val(b)
      : (a, b) => String(val(a)).localeCompare(String(val(b)), undefined, { numeric: true, sensitivity: "base" });
    return rows.slice().sort((a, b) => cmp(a, b) * dir);
  }

  function renderHead() {
    el.head.innerHTML = `<tr>${COLS.map(([key, type, label]) => {
      if (key === "_no") return `<th class="cp-no">${esc(t(label))}</th>`;
      const on = sortState.key === key ? (sortState.dir > 0 ? " cp-sort-asc" : " cp-sort-desc") : "";
      const num = type === "number" ? " cp-num" : "";
      return `<th data-sort-key="${key}" data-sort-type="${type}" class="${(on + num).trim()}${key === "_name" ? " cr-name-col" : ""}">${esc(t(label))}</th>`;
    }).join("")}</tr>`;
  }

  function renderTable(rows) {
    renderHead();
    // every row (the ▾ column filters work on the rows in the table)
    shown = sortedRows(rows);
    el.body.innerHTML = shown.map((r, i) =>
      `<tr data-i="${i}">${COLS.map(([key, type, , , html]) => `<td class="${key === "_no" ? "cp-no lg-rh" : type === "number" ? "cp-num" : ""}${key === "_name" ? " cr-name-col" : ""}">${html(r, i)}</td>`).join("")}</tr>`).join("");
    if (grid) grid.reset();
    paintAdmin(0);
  }

  // ---- Admin delete: the rows selected in the table (xl-grid.js: the
  // mouse on computers, a tap on the row number on phones) ----
  function paintAdmin(n) {
    if (!isAdmin) return;
    el.delCount.textContent = n ? ` (${n.toLocaleString()})` : "";
    el.delPicked.disabled = !n;
    el.delMonth.disabled = !(last && last.rows.length && (last.pickedMonths || []).length);
  }

  async function del(body, question) {
    if (!window.confirm(question)) return;
    try {
      const res = await fetch(`${API_BASE}/api/completion/delete`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "delete failed");
      toast(t("completion.lc.deleted", { n: (data.deleted || 0).toLocaleString() }), "success");
      return true;
    } catch (e) {
      console.error("loan completed delete failed:", e);
      toast(t("completion.lc.deleteFailed") + (e.message ? `: ${e.message}` : ""), "error");
      return false;
    }
  }

  async function deleteRows(idx) {
    const keys = [...new Set(idx.map(i => shown[i] && shown[i].key).filter(Boolean))];
    if (!keys.length) return;
    if (await del({ keys }, t("completion.lc.confirmDelPicked", { n: keys.length.toLocaleString() }))) load();
  }

  // A whole month: every loan completed in it, whatever the branch / CO /
  // class filters or the search show. Asked twice.
  async function deleteMonths() {
    if (!last || !last.rows.length) return;
    const months = last.pickedMonths || [];
    if (!months.length) return;   // only single days picked: no whole month
    if (!window.confirm(t("completion.lc.confirmDelMonth", { month: months.map(monthLabel).join(", ") }))) return;
    for (const m of months) await del({ month: m }, t("completion.lc.confirmDelMonthAgain", { month: monthLabel(m) }));
    load();
  }

  // Every filter picks several values (multi-select.js); none = all.
  const MS = window.MultiSelect;
  const picks = sel => (MS ? MS.values(sel) : [sel.value].filter(Boolean));
  function fillSelect(sel, items, values, allLabel) {
    sel.innerHTML = (allLabel ? `<option value="">${esc(allLabel)}</option>` : "") +
      items.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
    const keep = values.filter(v => items.some(o => o.value === v));
    if (MS) MS.setValues(sel, keep); else sel.value = keep[0] || "";
  }

  async function load(opts) {
    const seq = ++reqSeq;
    const big = !!(opts && opts.overlay) && typeof showAppLoading === "function";
    if (big) showAppLoading(t("completion.lc.loadingData"), { progress: true, key: "completion:loans" });
    const qs = new URLSearchParams();
    [["month", el.month], ["branch", el.branch], ["co", el.co], ["resp", el.resp], ["cls", el.cls], ["product", el.product], ["renew", el.renewSel]]
      .forEach(([name, sel]) => picks(sel).forEach(v => qs.append(name, v)));
    // the days picked of months not picked whole (the Month picker's tree)
    if (MS && MS.kids) MS.kids(el.month).forEach(v => qs.append("day", v));
    if (el.search.value.trim()) qs.set("q", el.search.value.trim());
    el.list.classList.add("is-loading");
    el.wrap.classList.add("is-loading");
    el.refresh.classList.add("is-busy");
    try {
      const res = await fetch(`${API_BASE}/api/completion/loans?${qs}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (res.status === 401) { location.replace("/CM_Pro/login.html"); return; }
      const data = await res.json();
      if (seq !== reqSeq) return;
      if (!res.ok || !data.ok) throw new Error(data.message || "load failed");
      last = data;
      render(data);
    } catch (e) {
      console.error("loan completed load failed:", e);
      if (seq === reqSeq) { el.wrap.hidden = true; el.list.innerHTML = `<div class="cp-empty">${esc(t("completion.lc.loadFailed"))}</div>`; }
    } finally {
      if (seq === reqSeq) { el.list.classList.remove("is-loading"); el.wrap.classList.remove("is-loading"); el.refresh.classList.remove("is-busy"); fitTable(); }
      if (big && typeof hideAppLoading === "function") hideAppLoading();
    }
  }

  function render(d) {
    fillSelect(el.month, d.months.map(m => ({ value: m, label: monthLabel(m) })), d.pickedMonths || (d.month ? [d.month] : []), "");
    // Month -> its completion days, like Excel's date filter (owner 17/12/2026)
    if (MS && MS.setTree && d.monthDays) {
      const tree = {};
      d.months.forEach(m => {
        tree[m] = Object.entries(d.monthDays[m] || {}).sort(([a], [b]) => a.localeCompare(b))
          .map(([day, n]) => ({ v: day, label: day.slice(8, 10), title: dayLabel(day), n }));
      });
      MS.setTree(el.month, tree, d.pickedDays || []);
    }
    fillSelect(el.branch, d.branches.map(b => ({ value: b, label: b })), picks(el.branch), t("completion.lc.all"));
    fillSelect(el.co, d.cos.map(c => ({ value: c.id, label: c.name && c.name !== c.id ? `${c.name} (${c.id})` : c.id })), picks(el.co), t("completion.lc.all"));
    fillSelect(el.resp, (d.resps || []).map(n => ({ value: n, label: n })), picks(el.resp), t("completion.lc.all"));
    fillSelect(el.cls, (d.classes || []).map(c => ({ value: c, label: c })), picks(el.cls), t("completion.lc.all"));
    // Product Type (owner 17/12/2026), like Project Completion
    fillSelect(el.product, (d.products || []).map(p => ({ value: p, label: p })), picks(el.product), t("completion.lc.all"));
    // Renew (owner, 12/2026): Yes / No — the server filters (renew=yes|no)
    fillSelect(el.renewSel, [{ value: "yes", label: t("completion.lc.renewYes") }, { value: "no", label: t("completion.lc.renewNo") }], picks(el.renewSel), t("completion.lc.all"));
    el.month.disabled = !d.months.length;

    el.count.textContent = d.totals.count.toLocaleString();
    el.size.textContent = usd(d.totals.loanSize);
    el.os.textContent = usd(d.totals.osUsd);
    el.wo.textContent = d.totals.writtenOff ? t("completion.lc.kpiWo", { n: d.totals.writtenOff.toLocaleString() }) : "";
    // Renew rate: renewed / paid off (Written off has no Renew).
    const po = d.totals.paidOff;
    // (phones show only the renewed count big — owner 17/12/2026: .cp-rn-of is hidden there)
    el.renew.innerHTML = po ? `${(d.totals.renewed || 0).toLocaleString()}<span class="cp-rn-of"> / ${po.toLocaleString()} (${Math.round((d.totals.renewed || 0) / po * 100)}%)</span>` : "—";
    el.exp.disabled = !d.rows.length;
    $("btnExportPdf").disabled = $("btnPrint").disabled = !d.rows.length;
    // the status bar's details
    el.popCount.textContent = el.count.textContent;
    el.popSize.textContent = el.size.textContent;
    el.popOs.textContent = el.os.textContent;
    el.popRenew.textContent = el.renew.textContent;
    el.popWo.textContent = (d.totals.writtenOff || 0).toLocaleString();
    el.popWoRow.hidden = !d.totals.writtenOff;
    el.result.textContent = t("completion.lc.showN", { n: d.totals.count.toLocaleString() });
    paintChips();

    const msg = !d.months.length ? "completion.lc.noData" : (!d.rows.length ? "completion.lc.empty" : "");
    el.wrap.hidden = !!msg;
    if (msg) {
      el.head.innerHTML = el.body.innerHTML = "";
      el.list.innerHTML = `<div class="cp-empty">${esc(t(msg))}</div>`;
      return;
    }
    renderTable(d.rows);
    el.list.innerHTML = "";
  }

  // ---- Excel export (every row of the current selection) ----
  let excelLib = null;
  function loadExcelJs() {
    if (window.ExcelJS) return Promise.resolve();
    if (!excelLib) {
      excelLib = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js";
        if (window.cmSri) cmSri(s, s.src);
        s.onload = resolve;
        s.onerror = () => { excelLib = null; reject(new Error("ExcelJS failed to load")); };
        document.head.appendChild(s);
      });
    }
    return excelLib;
  }

  // every row (the table's order), or the rows given (Export selection)
  async function exportExcel(only) {
    if (!last || !last.rows.length) return;
    el.exp.disabled = true;
    try {
      await loadExcelJs();
      const rows = only && only.length ? only : sortedRows(last.rows);
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Loan Completed", { views: [{ state: "frozen", ySplit: 2 }] });
      const headers = [
        t("completion.lc.colNo"), t("completion.lc.colKey"), "CIF", t("completion.lc.colName"), "Name (EN)",
        t("completion.lc.co"), "CO ID", t("completion.lc.coResp"), t("completion.lc.branch"), t("completion.lc.location"), t("completion.lc.colProduct"), t("completion.lc.class"), "CCY",
        t("completion.lc.loanSizeUsd"), t("completion.lc.lastOsUsd"), t("completion.lc.disbursed"), t("completion.lc.maturity"), t("completion.lc.completedOn"), t("completion.lc.colStatus"),
        t("completion.lc.colRenew"), t("completion.lc.xNewLd"), t("completion.lc.xNewDisb"), t("completion.lc.xNewSize")
      ];
      ws.columns = [6, 22, 12, 26, 26, 22, 10, 22, 14, 30, 16, 14, 7, 13, 13, 12, 12, 12, 13, 10, 22, 12, 14].map(width => ({ width }));
      ws.mergeCells(1, 1, 1, headers.length);
      const title = ws.getCell(1, 1);
      title.value = t("completion.lc.exportTitle", { month: periodList().join(", "), n: rows.length.toLocaleString() });
      title.font = { bold: true, size: 13 };
      const thin = { style: "thin", color: { argb: "FFBFBFBF" } };
      const border = { top: thin, left: thin, bottom: thin, right: thin };
      ws.addRow(headers).eachCell(c => {
        c.font = { bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A2E57" } };
        c.border = border;
        c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      });
      rows.forEach((r, i) => {
        const row = ws.addRow([i + 1, r.key, r.cif, r.name, r.nameEn, r.coName, r.coId, r.coRespName, r.branch, r.location, r.product, r.loanClass, r.ccy,
          r.loanSize || 0, r.osUsd || 0, dmy(r.disbDate), dmy(r.maturity), dmy(r.completedOn),
          statusText(r), renewText(r),
          newLds(r),
          renewFirst(r) ? dmy(newDisb(r)) : "",
          newSize(r) ?? ""]);
        row.eachCell({ includeEmpty: true }, (c, col) => {
          c.border = border;
          if (col === 14 || col === 15 || col === 23) c.numFmt = "#,##0.00";
        });
      });
      const sum = ws.addRow(["", "", "", "", "", "", "", "", "", "", "", "", "", rows.reduce((s, r) => s + (r.loanSize || 0), 0), rows.reduce((s, r) => s + (r.osUsd || 0), 0)]);
      sum.font = { bold: true };
      [14, 15].forEach(c => { sum.getCell(c).numFmt = "#,##0.00"; });
      ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: headers.length } };
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `LoanCompleted_${(last.pickedMonths || []).concat(last.pickedDays || []).map(m => String(m || "").replace(/-/g, "")).join("_")}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      console.error("loan completed export failed:", e);
      toast(t("completion.lc.exportFailed"), "error");
    } finally {
      el.exp.disabled = !(last && last.rows.length);
    }
  }

  // ---- Export PDF / Print (owner, 12/2026): the Daily Arrear engine
  // (arrears-export.js) — A4 landscape, the same title / info / colours /
  // footer / page numbers. The rows and columns shown: the table's order,
  // the ▾ column filters and the hidden columns are followed. Print sends
  // the same PDF to the print dialog.
  const PDF_STYLE = {
    status: r => (r.status === "Written off" ? { fill: "#FEE2E2", color: "#B91C1C", bold: true } : { color: "#0F766E" }),
    renew: r => (r.renew && r.renew.yes ? { color: "#15803D", bold: true } : null),
  };
  const PDF_COL = {
    _name: { value: r => r.name || r.nameEn || "", maxPx: 190 },
    key: { maxPx: 150 },
    location: { maxPx: 220 },
    loanSize: { type: "num", align: "right", value: r => r.loanSize || 0, text: r => usd(r.loanSize) },
    osUsd: { type: "num", align: "right", value: r => r.osUsd || 0, text: r => usd2(r.osUsd) },
    disbDate: { align: "center" }, maturity: { align: "center" }, completedOn: { align: "center" },
    status: { align: "center" }, renew: { align: "center" }, ccy: { align: "center" }, cls: { align: "center" },
    newLd: { maxPx: 150 }, newDisb: { align: "center" },
    newSize: { type: "num", align: "right", value: r => newSize(r) ?? "", text: r => (newSize(r) == null ? "" : usd(newSize(r))) },
  };
  function pdfCols() {
    const cols = [{ label: "No", type: "int", align: "center", value: (r, i) => i + 1 }];
    COLS.forEach(([key, , label, val]) => {
      if (hiddenCols.has(key) || key === "_no") return;
      const o = PDF_COL[key] || {};
      cols.push({
        label: t(label), type: o.type || "text", align: o.align || "left", maxPx: o.maxPx,
        value: o.value || (r => {
          if (key === "disbDate" || key === "maturity" || key === "completedOn") return r[key] ? dmy(r[key]) : "";
          if (key === "newDisb") return newDisb(r) ? dmy(newDisb(r)) : "";
          return val(r);
        }),
        text: o.text,
        style: PDF_STYLE[key],
      });
    });
    return cols;
  }
  function pdfRows() {
    const keep = new Set([...el.body.rows].filter(tr => !tr.classList.contains("cr-colf-hide")).map(tr => Number(tr.dataset.i)));
    return shown.filter((r, i) => keep.has(i));
  }
  function pdfInfo(rows) {
    const months = periodList().join(", ");
    const picked = CHIP_FILTERS.map(([k, label]) => { const v = picks(el[k]).map(x => optText(el[k], x)); return v.length ? `${t(label)}: ${v.join(", ")}` : ""; }).filter(Boolean);
    if (el.search.value.trim()) picked.push(`${t("completion.lc.pdfSearch")}: ${el.search.value.trim()}`);
    const size = rows.reduce((s, r) => s + (r.loanSize || 0), 0);
    const os = rows.reduce((s, r) => s + (r.osUsd || 0), 0);
    const wo = rows.filter(r => r.status === "Written off").length;
    const po = rows.length - wo;
    const ren = rows.filter(r => r.renew && r.renew.yes).length;
    return [
      `${t("completion.lc.month")}: ${months}`,
      `${t("completion.lc.kpiCount")}: ${rows.length.toLocaleString()}${wo ? ` (${t("completion.lc.writtenOff")}: ${wo.toLocaleString()})` : ""} · ${t("completion.lc.kpiLoanSize")}: ${usd(size)} · ${t("completion.lc.kpiOs")}: ${usd(os)}` +
        (po ? ` · Renew: ${ren.toLocaleString()} / ${po.toLocaleString()} (${Math.round(ren / po * 100)}%)` : ""),
      ...(picked.length ? [`${t("completion.lc.pdfFilters")} — ${picked.join(" · ")}`] : []),
    ];
  }
  function pdfFooter() {
    const d = new Date(Date.now() + 7 * 3600 * 1000);   // Cambodia time
    const pad = n => String(n).padStart(2, "0");
    const when = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return `CM_Pro · ${t("completion.lc.pdfExported")} ${when}${user.username ? " · " + user.username : ""}`;
  }
  async function exportPdf(print) {
    if (!last || !last.rows.length || !window.ArrExport) return;
    el.menu.classList.remove("show");
    const rows = pdfRows();
    if (!rows.length) { toast(t("completion.lc.empty"), "warning"); return; }
    const months = (last.pickedMonths || []);
    if (typeof showAppLoading === "function") showAppLoading(t(print ? "completion.lc.makingPrint" : "completion.lc.makingPdf"), { progress: true, key: "completion:pdf" });
    try {
      await ArrExport.pdf({
        filename: `LoanCompleted_${months.concat(last.pickedDays || []).map(m => String(m || "").replace(/-/g, "")).join("_")}.pdf`,
        title: t("completion.lc.pdfTitle", { month: periodList().join(", ") }),
        info: pdfInfo(rows),
        footer: pdfFooter(),
        cols: pdfCols(),
        rows,
        print: !!print,
        onProgress: f => window.setAppLoadingProgress?.(f * 100, t("completion.lc.wait")),
      });
    } catch (e) {
      console.error("loan completed pdf failed:", e);
      toast(t("completion.lc.pdfFailed"), "error");
    } finally {
      if (typeof hideAppLoading === "function") hideAppLoading();
    }
  }
  $("btnExportPdf").addEventListener("click", () => exportPdf(false));
  $("btnPrint").addEventListener("click", () => exportPdf(true));

  let searchTimer = null;
  el.search.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 350); });
  [el.month, el.branch, el.co, el.resp, el.cls, el.product, el.renewSel].forEach(sel => {
    if (MS) MS.enhance(sel);
    sel.addEventListener("change", load);
  });
  el.exp.addEventListener("click", () => exportExcel());

  if (isAdmin) {
    el.delPicked.hidden = el.delMonth.hidden = false;
    el.delPicked.addEventListener("click", () => { if (grid) deleteRows(grid.rows()); });
    el.delMonth.addEventListener("click", deleteMonths);
  }

  // Header click: sort (▲ / ▼); the ▾ button opens the column filter instead.
  el.head.addEventListener("click", e => {
    const th = e.target.closest("th[data-sort-key]");
    if (!th || e.target.closest(".cr-colf-btn") || !last) return;
    const key = th.dataset.sortKey;
    sortState = { key, type: th.dataset.sortType, dir: sortState.key === key ? -sortState.dir : (th.dataset.sortType === "text" ? 1 : -1) };
    renderTable(last.rows);
  });
  if (window.CRColFilter) {
    CRColFilter.init({ sort: (key, type, dir) => { sortState = { key, type, dir }; if (last) renderTable(last.rows); }, items: () => null });
  }

  // ⋮ menu (moved into the topbar by completion-loader.js)
  if (el.menuBtn && el.menu) {
    el.menuBtn.addEventListener("click", e => { e.stopPropagation(); el.menu.classList.toggle("show"); });
    el.menu.addEventListener("click", e => { if (e.target.closest("button")) el.menu.classList.remove("show"); });
    document.addEventListener("click", e => { if (!el.menu.contains(e.target) && e.target !== el.menuBtn) el.menu.classList.remove("show"); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") el.menu.classList.remove("show"); });
  }
  window.addEventListener("cm-language-changed", () => { if (last) render(last); });

  // ---- Layout like Daily Arrear (owner, 12/2026) ----
  // Chips: the month always (tap: the filter sheet), then each other
  // filter picked, with x to clear it. The Filter button counts those.
  const CHIP_FILTERS = [["branch", "completion.lc.branch"], ["co", "completion.lc.co"], ["resp", "completion.lc.coRespFilter"], ["cls", "completion.lc.class"], ["product", "completion.pc.productType"], ["renewSel", "completion.lc.colRenew"]];
  const optText = (sel, v) => { const o = [...sel.options].find(x => x.value === v); return o ? o.textContent : v; };
  function chipText(sel) {
    const vals = picks(sel);
    if (!vals.length) return "";
    const first = optText(sel, vals[0]);
    return vals.length > 1 ? `${first} +${vals.length - 1}` : first;
  }
  function paintChips() {
    let html = "";
    // the month chip: the months picked whole, then the single days
    const mvals = picks(el.month).map(v => optText(el.month, v)).concat(MS && MS.kids ? MS.kids(el.month).map(dayLabel) : []);
    const month = mvals.length ? (mvals.length > 1 ? `${mvals[0]} +${mvals.length - 1}` : mvals[0]) : "";
    if (month) html += `<button type="button" class="cp-fchip is-month" data-open="1"><span class="cp-fchip-k">${esc(t("completion.lc.month"))}:</span> <span class="cp-fchip-v">${esc(month)}</span></button>`;
    let n = 0;
    CHIP_FILTERS.forEach(([k, label]) => {
      const v = chipText(el[k]);
      if (!v) return;
      n++;
      html += `<button type="button" class="cp-fchip" data-clear="${k}"><span class="cp-fchip-k">${esc(t(label))}:</span> <span class="cp-fchip-v">${esc(v)}</span><span class="cp-fchip-x" aria-hidden="true">✕</span></button>`;
    });
    el.chips.innerHTML = html;
    el.clearAll.hidden = !n && !el.search.value.trim();
    el.filterCount.textContent = n;
    el.filterCount.hidden = !n;
    fitTable();
  }
  function setFilter(sel, vals) {
    if (MS) MS.setValues(sel, vals); else sel.value = vals[0] || "";
  }
  el.chips.addEventListener("click", e => {
    const b = e.target.closest(".cp-fchip");
    if (!b) return;
    if (b.dataset.open) { openSheet(); return; }
    setFilter(el[b.dataset.clear], []);
    load();
  });
  el.clearAll.addEventListener("click", () => {
    CHIP_FILTERS.forEach(([k]) => setFilter(el[k], []));
    el.search.value = "";
    syncSearchX();
    load();
  });

  // Search: x clears it.
  function syncSearchX() { el.searchX.hidden = !el.search.value; }
  el.search.addEventListener("input", syncSearchX);
  el.searchX.addEventListener("click", () => {
    el.search.value = "";
    syncSearchX();
    el.search.focus();
    load();
  });
  el.refresh.addEventListener("click", () => load({ overlay: true }));

  // Filter sheet (bottom sheet on phones, a panel on computers).
  function openSheet() {
    el.sheet.hidden = el.dim.hidden = false;
    el.filterBtn.setAttribute("aria-expanded", "true");
    document.body.classList.add("cp-fsheet-open");
    setTimeout(() => el.sheetClose.focus(), 0);
  }
  function closeSheet() {
    if (el.sheet.hidden) return;
    el.sheet.hidden = el.dim.hidden = true;
    el.filterBtn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("cp-fsheet-open");
    el.filterBtn.focus();
  }
  el.filterBtn.addEventListener("click", openSheet);
  [el.dim, el.sheetClose, el.sheetDone].forEach(b => b.addEventListener("click", closeSheet));

  // Status bar: tap for the four figures in full.
  function togglePop(force) {
    const show = force ?? el.pop.hidden;
    el.pop.hidden = !show;
    el.status.setAttribute("aria-expanded", String(show));
  }
  el.status.addEventListener("click", e => { e.stopPropagation(); togglePop(); });
  el.status.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); togglePop(); } });
  document.addEventListener("click", e => { if (!el.pop.hidden && !el.pop.contains(e.target)) togglePop(false); });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!el.sheet.hidden) closeSheet();
    togglePop(false);
  });

  // ---- Columns: show / hide (owner, 12/2026), kept on this device.
  // The name column (with No) always shows. Excel keeps every column.
  const HIDE_KEY = "cp_hidden_cols";
  let hiddenCols = new Set();
  try { const v = JSON.parse(localStorage.getItem(HIDE_KEY) || "[]"); if (Array.isArray(v)) hiddenCols = new Set(v.filter(k => COLS.some(c => c[0] === k && k !== "_name" && k !== "_no"))); } catch (e) { /* none */ }
  const colStyle = document.createElement("style");
  document.head.appendChild(colStyle);
  function applyHiddenCols() {
    colStyle.textContent = COLS.map((c, i) => (hiddenCols.has(c[0]) ? `#crTable tr > :nth-child(${i + 1}){display:none}` : "")).join("\n");
    try { localStorage.setItem(HIDE_KEY, JSON.stringify([...hiddenCols])); } catch (e) { /* not kept */ }
    if (grid) requestAnimationFrame(grid.layout);   // frozen columns move
  }
  function paintColsList() {
    el.colsList.innerHTML = COLS.filter(c => c[0] !== "_name" && c[0] !== "_no").map(([key, , label]) =>
      `<label class="cp-cols-item"><input type="checkbox" data-col="${key}"${hiddenCols.has(key) ? "" : " checked"}><span>${esc(t(label))}</span></label>`).join("");
    el.colsAll.hidden = !hiddenCols.size;
  }
  function toggleCols(force, anchor) {
    const show = force ?? el.colsPop.hidden;
    el.colsPop.hidden = !show;
    el.colsBtn.setAttribute("aria-expanded", String(show));
    if (!show) return;
    paintColsList();
    // under the Columns button on computers, centred on phones (from the ⋮ menu)
    const b = anchor && anchor.offsetParent ? anchor.getBoundingClientRect() : null;
    el.colsPop.classList.toggle("is-centred", !b);
    // kept inside the window (the ribbon's button can be at the left)
    const w = el.colsPop.offsetWidth;
    el.colsPop.style.top = b ? `${Math.round(b.bottom + 6)}px` : "";
    el.colsPop.style.left = b ? `${Math.round(Math.max(8, Math.min(b.right - w, window.innerWidth - w - 8)))}px` : "";
    el.colsPop.style.right = "";
  }
  el.colsList.addEventListener("change", e => {
    const c = e.target.closest("input[data-col]");
    if (!c) return;
    if (c.checked) hiddenCols.delete(c.dataset.col); else hiddenCols.add(c.dataset.col);
    el.colsAll.hidden = !hiddenCols.size;
    applyHiddenCols();
  });
  el.colsAll.addEventListener("click", () => { hiddenCols.clear(); applyHiddenCols(); paintColsList(); });
  el.colsBtn.addEventListener("click", e => { e.stopPropagation(); toggleCols(undefined, el.colsBtn); });
  el.menuCols.addEventListener("click", e => { e.stopPropagation(); toggleCols(true, null); });
  document.addEventListener("click", e => { if (!el.colsPop.hidden && !el.colsPop.contains(e.target)) toggleCols(false); });
  applyHiddenCols();

  // ---- Phones (owner, 12/2026): a tap on a row opens a sheet with every
  // field of the loan (no sideways scrolling) ----
  function closeDetail() {
    $("cpDetailDim")?.remove();
    $("cpDetailSheet")?.remove();
    if (el.sheet.hidden) document.body.classList.remove("cp-fsheet-open");
  }
  function openDetail(r) {
    closeDetail();
    const dim = document.createElement("div");
    dim.className = "cp-fsheet-dim"; dim.id = "cpDetailDim";
    const sh = document.createElement("div");
    sh.className = "cp-fsheet cp-dsheet"; sh.id = "cpDetailSheet";
    sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true"); sh.setAttribute("aria-labelledby", "cpDetailTitle");
    const rows = COLS.filter(c => c[0] !== "_no" && c[0] !== "_name" && c[0] !== "key")
      .map(([, , label, , html]) => `<div class="cp-drow"><span class="cp-dk">${esc(t(label))}</span><span class="cp-dv">${html(r, 0)}</span></div>`).join("");
    sh.innerHTML = `<div class="cp-fsheet-grab" aria-hidden="true"></div>
      <div class="cp-fsheet-head cp-dhead"><div class="cp-dtitle"><span id="cpDetailTitle">${esc(r.name || r.nameEn || "—")}</span><small>${esc(r.key || "")}</small></div>
        <button type="button" class="cp-fsheet-x" aria-label="${esc(t("completion.lc.detailClose"))}">✕</button></div>
      <div class="cp-fsheet-body cp-dbody">${rows}</div>`;
    document.body.append(dim, sh);
    document.body.classList.add("cp-fsheet-open");
    dim.addEventListener("click", closeDetail);
    sh.querySelector(".cp-fsheet-x").addEventListener("click", closeDetail);
    sh.querySelector(".cp-fsheet-x").focus({ preventScroll: true });
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && $("cpDetailSheet")) closeDetail(); });

  // ---- The table like Excel (xl-grid.js): select, copy, right-click ----
  if (window.XLGrid) {
    const cellValue = (r, c) => {
      const [key, type, , val] = COLS[c];
      if (key === "_name") return r.name || r.nameEn || "";
      if (key === "newSize") return newSize(r) ?? "";
      if (type === "number") return val(r);
      if (type === "date") return val(r) ? dmy(val(r)) : "";
      return val(r);
    };
    grid = XLGrid.create({
      statusEl: el.status,   // the status bar: Ready, figures, zoom (computers)
      table: $("crTable"), body: el.body, head: el.head,
      colCount: COLS.length,
      colLabel: c => t(COLS[c][2]),
      colKey: c => (COLS[c][0] === "_no" ? "" : COLS[c][0]),   // No: no sort
      colHidden: c => hiddenCols.has(COLS[c][0]),
      canHide: c => COLS[c][0] !== "_name" && COLS[c][0] !== "_no",
      text: (i, c) => (COLS[c][0] === "_no" ? i + 1 : shown[i] ? cellValue(shown[i], c) : ""),
      sort: (key, dir) => { const col = COLS.find(c => c[0] === key); sortState = { key, type: col ? col[1] : "text", dir }; if (last) renderTable(last.rows); },
      hide: cols => { cols.forEach(c => hiddenCols.add(COLS[c][0])); applyHiddenCols(); if (!el.colsPop.hidden) paintColsList(); },
      hiddenCount: () => hiddenCols.size,
      showAll: () => { hiddenCols.clear(); applyHiddenCols(); if (!el.colsPop.hidden) paintColsList(); },
      wrap: el.wrap,
      onLayout: paintViewBtns,
      exportRows: idx => exportExcel(idx.map(i => shown[i]).filter(Boolean)),
      canDelete: isAdmin,
      deleteRows,
      onChange: paintAdmin,
      tap: i => { if (shown[i]) openDetail(shown[i]); },   // phones: the row's details
      msgs: { delete: "completion.lc.grid.delete" },
      t, toast,
    });
  }

  // ---- View tab (computers, owner 12/2026): Headings, Reset widths,
  // Freeze / Unfreeze Panes (xl-grid.js), Saved views ----
  function paintViewBtns(st) {
    const h = $("cpRbHeadings"), u = $("cpRbUnfreeze");
    if (h) h.setAttribute("aria-pressed", String(!!(st ? st.headings : grid && grid.headings)));
    if (u) u.hidden = !(st ? st.frozen : grid && grid.frozen);
  }
  if (grid) {
    grid.layout();
    paintViewBtns();
    $("cpRbHeadings").addEventListener("click", () => grid.setHeadings(!grid.headings));
    $("cpRbResetWidths").addEventListener("click", () => grid.resetWidths());
    $("cpRbFreeze").addEventListener("click", () => grid.freezeHere());
    $("cpRbUnfreeze").addEventListener("click", () => grid.unfreeze());
  }
  // Saved views (shared/xl-views.js): hidden columns, sort, widths, frozen
  // panes, Headings — on this device ("cp_views"), newest first.
  const DEFAULT_SORT_VIEW = { key: "completedOn", type: "date", dir: -1 };
  function applyView(v) {
    v = v || { hidden: [], sort: null, grid: { headings: false, widths: {}, freeze: null } };   // the default layout
    hiddenCols = new Set((v.hidden || []).filter(k => COLS.some(c => c[0] === k && k !== "_name" && k !== "_no")));
    applyHiddenCols();
    if (!el.colsPop.hidden) paintColsList();
    if (grid) grid.restore(v.grid || { headings: false, widths: {}, freeze: null });
    const col = v.sort && COLS.find(c => c[0] === v.sort.key);
    sortState = col ? { key: col[0], type: col[1], dir: v.sort.dir === 1 ? 1 : -1 } : { ...DEFAULT_SORT_VIEW };
    if (last) renderTable(last.rows);
  }
  const views = window.XLViews && XLViews.create({
    prefix: "cp", key: "cp_views",
    current: () => ({ hidden: [...hiddenCols], sort: { ...sortState }, grid: grid ? grid.snapshot() : null }),
    apply: applyView,
    summary: v => {
      const bits = [];
      if (v.hidden && v.hidden.length) bits.push(t("grid.views.hiddenN", { n: v.hidden.length }));
      const sc = v.sort && COLS.find(c => c[0] === v.sort.key);
      if (sc) bits.push(`${t(sc[2])} ${v.sort.dir === 1 ? "▲" : "▼"}`);
      const f = v.grid && v.grid.freeze;
      if (f && (f.cols !== (f.v ? 2 : 1) || f.rows)) bits.push("❄");
      return bits;
    },
    t, toast,
  });
  if (views) $("cpRbViews").addEventListener("click", views.open);

  // ---- Fullscreen: only the toolbar, the table and the status bar.
  function setFullscreen(on) {
    if (document.body.classList.contains("cp-full") === on) return;
    document.body.classList.toggle("cp-full", on);
    const label = t(on ? "completion.lc.exitFullscreen" : "completion.lc.fullscreen");
    el.fsBtn.title = label;
    el.fsBtn.setAttribute("aria-label", label);
    el.fsBtn.setAttribute("aria-pressed", String(on));
    const root = document.documentElement;
    try {
      if (on && !document.fullscreenElement && root.requestFullscreen) root.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
      if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    } catch (e) { /* the page's own fullscreen still works */ }
    requestAnimationFrame(fitTable);
  }
  el.fsBtn.addEventListener("click", () => setFullscreen(!document.body.classList.contains("cp-full")));
  el.menuFs.addEventListener("click", () => setFullscreen(!document.body.classList.contains("cp-full")));
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) setFullscreen(false); });
  // capture: runs before the sheet's own Esc, so one Esc closes one thing
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!el.colsPop.hidden) { toggleCols(false); return; }
    if (el.sheet.hidden && el.pop.hidden && !document.querySelector(".ms-dim:not([hidden]), .cr-colf-wrap:not([hidden])") && document.body.classList.contains("cp-full")) setFullscreen(false);
  }, true);

  // The status bar sits on the bottom nav; the table fills the screen
  // down to it (its own scroll, header stuck at the top).
  function fitTable() {
    const nav = document.querySelector(".bottom-nav");
    // space from the nav top to the screen bottom (the phone nav floats above it)
    const navH = window.cmNavSpace ? window.cmNavSpace() : nav ? (r => r.height ? Math.max(0, Math.round(window.innerHeight - r.top)) : 0)(nav.getBoundingClientRect()) : 0;
    const stH = Math.round(el.status.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--cp-nav-h", `${navH}px`);
    document.documentElement.style.setProperty("--cp-bottom", `${navH + stH}px`);
    if (el.wrap.hidden) return;
    const top = el.wrap.getBoundingClientRect().top + window.scrollY;
    const listH = el.list.offsetHeight ? el.list.offsetHeight + 12 : 0;   // "first 300" note under the table
    el.wrap.style.height = `${Math.max(240, window.innerHeight - top - navH - stH - listH - 14)}px`;
  }
  window.addEventListener("resize", fitTable);
  window.addEventListener("cm-navtoggle", fitTable); // bottom nav auto-hid / came back
  new MutationObserver(fitTable).observe($("bottomnav-container"), { childList: true });
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(fitTable);
    ro.observe(el.status);
    // the filter line above the table (chips, fonts arriving): refit too
    if ($("cpChips")) ro.observe($("cpChips"));
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTable);

  // ---- Ribbon on computers (shared/ribbon.js, owner 12/2026), like Daily Arrear ----
  // Tabs: File · Data · Admin (admins) · View. Search + Filter on the tab
  // line; the ⋮ menu is hidden there (its items are in the ribbon).
  const DEFAULT_SORT = { key: "completedOn", type: "date", dir: -1 };
  $("cpRbFind").addEventListener("click", () => { el.search.focus(); el.search.select(); });
  // the filter sheet's Clear all (like Daily Arrear's): the same — the month stays
  $("cpFilterClear").addEventListener("click", () => $("cpRbClearFilters").click());
  $("cpRbClearFilters").addEventListener("click", () => {
    CHIP_FILTERS.forEach(([k]) => setFilter(el[k], []));
    el.search.value = "";
    syncSearchX();
    if (window.CRColFilter) CRColFilter.clear();
    load();
  });
  $("cpRbClearSort").addEventListener("click", () => { sortState = { ...DEFAULT_SORT }; if (last) renderTable(last.rows); });
  // Phones (no ribbon): Saved views and Clear sort in the ⋮ menu too.
  $("cpMenuViews").addEventListener("click", () => $("cpRbViews").click());
  $("cpMenuClearSort").addEventListener("click", () => $("cpRbClearSort").click());
  const XL = {
    btnExport: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    btnExportPdf: '<path d="M4.5 2.5h7l4 4v11h-11z" fill="var(--rb-xl-bg)" stroke="currentColor" stroke-linejoin="round"/><path d="M11.5 2.5v4h4" fill="none" stroke="currentColor" stroke-linejoin="round"/><rect x="2" y="10" width="12" height="6" rx="1" fill="#D93025"/><text x="8" y="14.7" text-anchor="middle" font-size="4.6" font-weight="700" font-family="Arial,sans-serif" fill="#fff">PDF</text>',
    btnPrint: '<rect x="5.5" y="2.5" width="9" height="5" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="7.5" width="15" height="7" rx="1.5" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><rect x="5.5" y="12" width="9" height="5.5" fill="var(--rb-xl-bg)" stroke="currentColor"/><circle cx="15" cy="10" r=".9" fill="var(--rb-xl-blue)"/>',
    cpRbFind: '<rect x="2.5" y="3.5" width="12" height="11" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11h12M6.5 3.5v11" stroke="currentColor" opacity=".45"/><circle cx="13" cy="12.5" r="3.3" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M15.4 14.9l2.6 2.6" stroke="var(--rb-xl-blue)" stroke-width="1.9" stroke-linecap="round"/>',
    cpRbClearFilters: '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    cpRbClearSort: '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    cpRefresh: '<path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.7h-3.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    cpColsBtn: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="8" y="3.5" width="4" height="13" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M2.5 7.5h15M2.5 11.5h15" stroke="currentColor" opacity=".55"/><path d="M11.5 16.2c1.3-2 2.6-3 4-3s2.7 1 4 3c-1.3 2-2.6 3-4 3s-2.7-1-4-3z" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.2"/><circle cx="15.5" cy="16.2" r="1.2" fill="var(--rb-xl-blue)"/>',
    cpFsBtn: '<path d="M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    btnDelPicked: '<rect x="2.5" y="3.5" width="11" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 7.5l1.5 1.5 3-3M5 12.5h6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" opacity=".6"/><path d="M12 9.5h6M13 9.5v7.5h4V9.5M14.5 8h1" fill="none" stroke="#D93025" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
    cpRbViews: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="3.5" width="15" height="3.5" rx="1" fill="var(--rb-xl-blue)"/><path d="M2.5 10.5h15M2.5 13.5h15M7.5 7v9.5M12.5 7v9.5" stroke="currentColor" opacity=".55"/>',
    cpRbResetWidths: '<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
    cpRbFreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
    cpRbUnfreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
    btnDelMonth: '<rect x="2.5" y="4" width="12" height="12" rx="1.5" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M6 2.5v3M11 2.5v3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M12 10.5h6M13 10.5v7h4v-7M14.5 9h1" fill="none" stroke="#D93025" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  };
  Object.entries(XL).forEach(([id, svg]) => {
    const b = $(id);
    if (b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
  });
  if (window.CMRibbon) {
    CMRibbon.create({
      id: "cpRibbon",
      host: document.querySelector(".cp-card"),
      storageKey: "cp_ribbon",
      qatKey: "cp_ribbon_qat",
      qatDefaults: ["cpRefresh", "cpFsBtn", "btnExport"],
      qatVersion: "1",
      tabs: [
        { id: "file", key: "ribbon.file", groups: [{ key: "ribbon.gExport", els: () => [el.exp, $("btnExportPdf"), $("btnPrint")] }] },
        { id: "data", key: "ribbon.data", groups: [
          { key: "ribbon.gSortFilter", els: () => [$("cpRbFind"), $("cpRbClearFilters"), $("cpRbClearSort")] },
          { key: "ribbon.gUpdate", els: () => [el.refresh] },
        ] },
        { id: "admin", key: "ribbon.admin", show: () => isAdmin, groups: [{ key: "ribbon.gDelete", els: () => [el.delPicked, el.delMonth] }] },
        { id: "view", key: "ribbon.view", groups: [
          { key: "ribbon.gShow", els: () => [el.colsBtn, $("cpRbViews"), grid && $("cpRbHeadings")] },
          { key: "completion.lc.grid.gGrid", els: () => (grid ? [$("cpRbResetWidths"), $("cpRbFreeze"), $("cpRbUnfreeze")] : []) },
          { key: "ribbon.gWindow", els: () => [el.fsBtn] },
        ] },
      ],
      search: () => $("cpTbSearch"),
      tips: {
        btnExport: "completion.lc.tip.excel", btnExportPdf: "completion.lc.tip.pdf", btnPrint: "completion.lc.tip.print", cpRbFind: "completion.lc.tip.find", cpRbClearFilters: "completion.lc.tip.clearFilters",
        cpRbClearSort: "completion.lc.tip.clearSort", cpRefresh: "completion.lc.tip.refresh", cpColsBtn: "completion.lc.tip.columns",
        cpFsBtn: "completion.lc.tip.fullscreen", cpFilterBtn: "completion.lc.tip.filters", btnDelPicked: "completion.lc.tip.delPicked", btnDelMonth: "completion.lc.tip.delMonth",
        cpRbViews: "completion.lc.tip.views", cpRbHeadings: "completion.lc.tip.headings", cpRbResetWidths: "completion.lc.tip.resetWidths",
        cpRbFreeze: "completion.lc.tip.freeze", cpRbUnfreeze: "completion.lc.tip.unfreeze",
      },
      onPlace: () => { el.menu.classList.remove("show"); requestAnimationFrame(fitTable); },
    });
  }

  load({ overlay: true });
})();
