/* =====================================================
   loan-completed.js — Completion › Loan Completed (owner, 06/12/2026)
   Loans that were in the previous OS and are gone from the new one
   (GET /api/completion/loans): KPI, filters by month / branch / officer,
   search by LD / CIF / name, the list and an Excel export. An admin can
   run the OS comparison now (POST /api/completion/sync, in the background;
   progress from GET /api/completion/sync-status).
   ===================================================== */
(function () {
  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const token = localStorage.getItem("token") || sessionStorage.getItem("token") || "";
  let user = {};
  try { user = JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}"); } catch (e) { /* ignore */ }
  const isAdmin = String(user.role || "").toLowerCase() === "admin";

  const $ = id => document.getElementById(id);
  const el = {
    month: $("cpMonth"), branch: $("cpBranch"), co: $("cpCo"), cls: $("cpClass"), search: $("cpSearch"),
    list: $("cpList"), exp: $("cpExport"), sync: $("cpSync"), syncNote: $("cpSyncNote"),
    count: $("cpKpiCount"), size: $("cpKpiSize"), os: $("cpKpiOs"), wo: $("cpKpiWo")
  };
  const SHOWN = 300;
  // toast.js's CMToast is a top-level const (not on window).
  function toast(message, type) {
    try { if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type, title: message, message: "", duration: 3500 }); } catch (e) { /* ignore */ }
  }
  let last = null;
  let reqSeq = 0;

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = v => "$" + Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const usd2 = v => "$" + Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dmy = k => (/^\d{4}-\d{2}-\d{2}$/.test(k || "") ? `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}` : (k || "—"));
  const monthLabel = m => (/^\d{4}-\d{2}$/.test(m || "") ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : m);

  function fillSelect(sel, items, value, allLabel) {
    sel.innerHTML = (allLabel ? `<option value="">${esc(allLabel)}</option>` : "") +
      items.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
    sel.value = items.some(o => o.value === value) ? value : (allLabel ? "" : (items[0] ? items[0].value : ""));
  }

  async function load() {
    const seq = ++reqSeq;
    const qs = new URLSearchParams();
    if (el.month.value) qs.set("month", el.month.value);
    if (el.branch.value) qs.set("branch", el.branch.value);
    if (el.co.value) qs.set("co", el.co.value);
    if (el.cls.value) qs.set("cls", el.cls.value);
    if (el.search.value.trim()) qs.set("q", el.search.value.trim());
    el.list.classList.add("is-loading");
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
      if (seq === reqSeq) el.list.innerHTML = `<div class="cp-empty">${esc(t("completion.lc.loadFailed"))}</div>`;
    } finally {
      if (seq === reqSeq) el.list.classList.remove("is-loading");
    }
  }

  function render(d) {
    fillSelect(el.month, d.months.map(m => ({ value: m, label: monthLabel(m) })), d.month, "");
    fillSelect(el.branch, d.branches.map(b => ({ value: b, label: b })), el.branch.value, t("completion.lc.all"));
    fillSelect(el.co, d.cos.map(c => ({ value: c.id, label: c.name && c.name !== c.id ? `${c.name} (${c.id})` : c.id })), el.co.value, t("completion.lc.all"));
    fillSelect(el.cls, (d.classes || []).map(c => ({ value: c, label: c })), el.cls.value, t("completion.lc.all"));
    el.month.disabled = !d.months.length;

    el.count.textContent = d.totals.count.toLocaleString();
    el.size.textContent = usd(d.totals.loanSize);
    el.os.textContent = usd(d.totals.osUsd);
    el.wo.textContent = d.totals.writtenOff ? t("completion.lc.kpiWo", { n: d.totals.writtenOff.toLocaleString() }) : "";
    el.exp.disabled = !d.rows.length;

    el.syncNote.textContent = d.sync && d.sync.at
      ? t("completion.lc.syncNote", { at: new Date(d.sync.at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }), n: Number(d.sync.roster || 0).toLocaleString() })
      : "";

    if (!d.months.length) {
      el.list.innerHTML = `<div class="cp-empty">${esc(t("completion.lc.noData"))}</div>`;
      return;
    }
    if (!d.rows.length) {
      el.list.innerHTML = `<div class="cp-empty">${esc(t("completion.lc.empty"))}</div>`;
      return;
    }
    const rows = d.rows.slice(0, SHOWN).map(r => {
      const wo = r.status === "Written off";
      return `<div class="cp-row">
        <div class="cp-row-top">
          <b class="cp-key">${esc(r.key)}</b>
          <span class="cp-chips">${r.loanClass ? `<span class="cp-chip is-class">${esc(r.loanClass)}</span>` : ""}<span class="cp-chip ${wo ? "is-wo" : "is-paid"}">${esc(t(wo ? "completion.lc.writtenOff" : "completion.lc.paidOff"))}</span></span>
        </div>
        <div class="cp-name">${esc(r.name || r.nameEn || "—")}</div>
        <div class="cp-meta">
          <span>${esc(r.coName || r.coId || "—")}${r.branch ? ` · ${esc(r.branch)}` : ""}${r.product ? ` · ${esc(r.product)}` : ""}</span>
        </div>
        ${r.coRespName || r.location ? `<div class="cp-meta">${r.coRespName ? `${esc(t("completion.lc.coResp"))}: ${esc(r.coRespName)}` : ""}${r.coRespName && r.location ? " · " : ""}${esc(r.location || "")}</div>` : ""}
        <div class="cp-figs">
          <span><small>${esc(t("completion.lc.loanSize"))}</small>${usd(r.loanSize)}</span>
          <span><small>${esc(t("completion.lc.lastOs"))}</small>${usd2(r.osUsd)}</span>
          <span><small>${esc(t("completion.lc.disbursed"))}</small>${dmy(r.disbDate)}</span>
          <span><small>${esc(t("completion.lc.completedOn"))}</small>${dmy(r.completedOn)}</span>
        </div>
      </div>`;
    }).join("");
    const more = d.rows.length > SHOWN ? `<div class="cp-more">${esc(t("completion.lc.more", { n: SHOWN }))}</div>` : "";
    el.list.innerHTML = rows + more;
  }

  // ---- Excel export (every row of the current selection) ----
  let excelLib = null;
  function loadExcelJs() {
    if (window.ExcelJS) return Promise.resolve();
    if (!excelLib) {
      excelLib = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js";
        s.onload = resolve;
        s.onerror = () => { excelLib = null; reject(new Error("ExcelJS failed to load")); };
        document.head.appendChild(s);
      });
    }
    return excelLib;
  }

  async function exportExcel() {
    if (!last || !last.rows.length) return;
    el.exp.disabled = true;
    try {
      await loadExcelJs();
      const rows = last.rows;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Loan Completed", { views: [{ state: "frozen", ySplit: 2 }] });
      const headers = [
        t("completion.lc.colNo"), t("completion.lc.colKey"), "CIF", t("completion.lc.colName"), "Name (EN)",
        t("completion.lc.co"), "CO ID", t("completion.lc.coResp"), t("completion.lc.branch"), t("completion.lc.location"), t("completion.lc.colProduct"), t("completion.lc.class"), "CCY",
        t("completion.lc.loanSize"), t("completion.lc.lastOs"), t("completion.lc.disbursed"), t("completion.lc.completedOn"), t("completion.lc.colStatus")
      ];
      ws.columns = [6, 22, 12, 26, 26, 22, 10, 22, 14, 30, 16, 14, 7, 13, 13, 12, 12, 13].map(width => ({ width }));
      ws.mergeCells(1, 1, 1, headers.length);
      const title = ws.getCell(1, 1);
      title.value = t("completion.lc.exportTitle", { month: monthLabel(last.month), n: rows.length.toLocaleString() });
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
          r.loanSize || 0, r.osUsd || 0, dmy(r.disbDate), dmy(r.completedOn),
          t(r.status === "Written off" ? "completion.lc.writtenOff" : "completion.lc.paidOff")]);
        row.eachCell({ includeEmpty: true }, (c, col) => {
          c.border = border;
          if (col === 14 || col === 15) c.numFmt = "#,##0.00";
        });
      });
      const sum = ws.addRow(["", "", "", "", "", "", "", "", "", "", "", "", "", rows.reduce((s, r) => s + (r.loanSize || 0), 0), rows.reduce((s, r) => s + (r.osUsd || 0), 0)]);
      sum.font = { bold: true };
      [14, 15].forEach(c => { sum.getCell(c).numFmt = "#,##0.00"; });
      ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: headers.length } };
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `LoanCompleted_${(last.month || "").replace("-", "")}.xlsx`;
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

  // ---- admin: compare OS now ----
  // The comparison runs on the server in the background (it reads the
  // whole OS: minutes); the button shows its progress from
  // GET /api/completion/sync-status and picks it up again after a reload.
  let pollTimer = null;
  const label = () => el.sync.querySelector("span");
  const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  function showProgress(st) {
    el.sync.disabled = true;
    const took = mmss(Date.now() - new Date(st.startedAt || Date.now()).getTime());
    if (st.phase === "save" || st.phase === "compare") label().textContent = t("completion.lc.syncSaving", { time: took });
    else if (st.total) label().textContent = t("completion.lc.syncProgress", { read: Number(st.read || 0).toLocaleString(), total: Number(st.total).toLocaleString(), time: took });
    else label().textContent = `${t("completion.lc.syncing")} ${took}`;
  }

  function idle() {
    clearTimeout(pollTimer); pollTimer = null;
    el.sync.disabled = false;
    label().textContent = t("completion.lc.sync");
  }

  async function syncStatus() {
    const res = await fetch(`${API_BASE}/api/completion/sync-status`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }

  // startedAt: the run we are waiting for (its result is reported once).
  function poll(startedAt) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      try {
        const st = await syncStatus();
        if (st.running) { showProgress(st); poll(startedAt); return; }
        idle();
        const r = st.lastResult;
        if (r && (!startedAt || new Date(r.at) >= new Date(startedAt))) {
          const msg = r.ok
            ? (r.first ? t("completion.lc.syncFirst", { n: Number(r.roster || 0).toLocaleString() }) : t("completion.lc.syncDone", { added: Number(r.added || 0).toLocaleString() }))
            : t("completion.lc.syncFailed", { msg: r.reason === "os-uploading" ? t("completion.lc.syncUploading") : (r.error || r.reason) });
          toast(msg, r.ok ? "success" : "error");
        }
        load();
      } catch (e) {
        poll(startedAt); // a network blip: keep waiting
      }
    }, 4000);
  }

  async function syncNow() {
    el.sync.disabled = true;
    label().textContent = t("completion.lc.syncing");
    try {
      const res = await fetch(`${API_BASE}/api/completion/sync`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        idle();
        const msg = data.reason === "os-uploading" ? t("completion.lc.syncUploading") : (data.message || data.reason || res.status);
        toast(t("completion.lc.syncFailed", { msg }), "error");
        return;
      }
      showProgress(data);
      poll(data.startedAt);
    } catch (e) {
      idle();
      toast(t("completion.lc.syncFailed", { msg: e.message }), "error");
    }
  }

  // A comparison already running (an OS upload's, or one started before a
  // reload): show it and wait for it.
  async function resumeIfRunning() {
    try {
      const st = await syncStatus();
      if (st.running) { showProgress(st); poll(st.startedAt); }
    } catch (e) { /* the button stays usable */ }
  }

  let searchTimer = null;
  el.search.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 350); });
  el.month.addEventListener("change", () => { el.branch.value = ""; el.co.value = ""; load(); });
  el.branch.addEventListener("change", () => { el.co.value = ""; load(); });
  el.co.addEventListener("change", load);
  el.cls.addEventListener("change", load);
  el.exp.addEventListener("click", exportExcel);
  if (isAdmin) { el.sync.hidden = false; el.sync.addEventListener("click", syncNow); resumeIfRunning(); }
  window.addEventListener("cm-language-changed", () => { if (last) render(last); });

  load();
})();
