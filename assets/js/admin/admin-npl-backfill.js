/* =====================================================
   admin-npl-backfill.js — Admin › Storage Cleanup › NPL collections
   (owner, 04/12/2026)
   NPL Collect YTD adds up each closed month's NPL collections
   (COLL_PRI_PER of its last saved day). Days saved before 22/11/2026 hold
   none, so those months show as missing in the reports. Here an admin
   picks the NBC Overdue file of such a month's last day: the browser reads
   it and sends only the NPL loans' collection columns; the server keeps
   them for that day. The live NBC Overdue, the reports' data and the
   daily NPL history are not touched, and no notification is sent.
   ===================================================== */
(function () {
  if (!window.CMAdmin) return;
  const box = document.getElementById("nbMonths");
  if (!box) return;

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const auth = () => ({ Authorization: `Bearer ${window.CMAdmin.token}` });
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = v => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const dmy = k => (k ? `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}` : "");
  const MONTHS_KM = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];
  const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthName = m => {
    const i = Number(m.slice(5, 7)) - 1;
    const km = window.CMI18n && typeof CMI18n.lang === "function" ? CMI18n.lang() !== "en" : true;
    return `${(km ? MONTHS_KM : MONTHS_EN)[i]} ${m.slice(0, 4)}`;
  };

  // ---- NBC Overdue columns (A = 0), as the VBA upload's B..CG ----
  const COL = {
    loanNumber: 2, cif: 3, ccy: 7, cls: 26, reportDate: 30, coId: 35,
    collPriPer: 37, collIntPer: 38, collPenPer: 39, collPriEnd: 40, collIntEnd: 41, collPenEnd: 42,
    branch: 77, product: 78, team: 81, coName: 82, address: 83
  };
  // The order the server reads (lib/credit-intelligence/npl.js BACKFILL_FIELDS).
  const FIELDS = ["loanNumber", "cif", "cls", "branch", "coId", "coName", "product", "address", "team", "ccy",
    "collPriPer", "collIntPer", "collPenPer", "collPriEnd", "collIntEnd", "collPenEnd", "reportDate"];
  const NPL = ["Sub-Standard", "Doubtful", "Loss"];

  // ---- the months ----
  let year = null;
  async function load() {
    try {
      const res = await fetch(`${API_BASE}/api/admin/npl-collect-months${year ? `?year=${year}` : ""}`, { headers: auth() });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.message || res.status);
      year = d.year;
      render(d);
    } catch (e) {
      console.error("npl-collect-months failed:", e);
      box.innerHTML = `<div class="adm-render-setup">${esc(t("admin.nplBackfill.loadFailed"))}</div>`;
    }
  }

  function render(d) {
    const y = Number(d.year), liveYear = Number(d.liveMonth.slice(0, 4));
    document.getElementById("nbYear").innerHTML =
      `<button type="button" class="adm-btn nb-yr" data-yr="${y - 1}" aria-label="${y - 1}">‹</button><b>${y}</b>` +
      (y < liveYear ? `<button type="button" class="adm-btn nb-yr" data-yr="${y + 1}" aria-label="${y + 1}">›</button>` : "");
    const missing = d.months.filter(m => !m.date).length;
    const tab = document.getElementById("nbTabState");
    if (tab) { tab.textContent = missing ? String(missing) : ""; tab.className = `sa-tab-state${missing ? " is-warn" : ""}`; }
    if (!d.months.length) { box.innerHTML = `<div class="adm-render-setup">${esc(t("admin.nplBackfill.noClosed"))}</div>`; return; }
    box.innerHTML = d.months.map(m => {
      const state = !m.date
        ? `<span class="nb-badge is-miss">⚠ ${esc(t("admin.nplBackfill.missing"))}</span>`
        : `<span class="nb-badge is-ok">✓ ${esc(t(m.source === "upload" ? "admin.nplBackfill.fromUpload" : "admin.nplBackfill.fromDaily", { date: dmy(m.date) }))}</span>`;
      const fig = m.date ? `<span class="nb-fig">$${money(m.prn)} · ${money(m.loans)} LD</span>` : `<span class="nb-fig nb-hint">${esc(t("admin.nplBackfill.needFile", { month: monthName(m.month) }))}</span>`;
      const rm = m.source === "upload" ? `<button type="button" class="adm-btn adm-btn-danger nb-rm" data-rm="${esc(m.date)}">${esc(t("admin.nplBackfill.remove"))}</button>` : "";
      const by = m.source === "upload" && m.by ? `<span class="nb-by">${esc(t("admin.nplBackfill.by", { user: m.by }))}</span>` : "";
      return `<div class="nb-month${m.date ? "" : " is-miss"}"><div class="nb-m">${esc(monthName(m.month))}</div><div class="nb-s">${state}${fig}${by}</div>${rm}</div>`;
    }).join("");
  }

  document.getElementById("nbYear").addEventListener("click", e => {
    const b = e.target.closest("[data-yr]");
    if (b) { year = b.dataset.yr; load(); }
  });
  box.addEventListener("click", async e => {
    const b = e.target.closest("[data-rm]");
    if (!b) return;
    const ok = await AdminUI.confirm({ title: t("admin.nplBackfill.removeTitle"), message: t("admin.nplBackfill.removeMsg", { date: dmy(b.dataset.rm) }), confirmLabel: t("admin.nplBackfill.remove"), danger: true });
    if (!ok) return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/npl-collect-backfill/remove`, { method: "POST", headers: { ...auth(), "Content-Type": "application/json" }, body: JSON.stringify({ date: b.dataset.rm }) });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.message || res.status);
      AdminUI.toast(t("admin.nplBackfill.removed"), "success");
      load();
    } catch (err) {
      AdminUI.toast(t("admin.nplBackfill.saveFailed"), "error");
    }
  });

  // ---- reading a file ----
  let xlsxLoading = null;
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve();
    if (!xlsxLoading) {
      xlsxLoading = new Promise((ok, fail) => {
        const sc = document.createElement("script");
        sc.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
        sc.onload = ok;
        sc.onerror = () => { xlsxLoading = null; fail(new Error("xlsx")); };
        document.head.appendChild(sc);
      });
    }
    return xlsxLoading;
  }

  // A report date (Excel serial, dd/mm/yyyy or yyyy-mm-dd) → YYYY-MM-DD.
  function dayKey(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (typeof v === "number" || (Number.isFinite(n) && n > 20000 && n < 80000)) {
      const dt = new Date(Math.round((n - 25569) * 86400000));
      return dt.toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (x) return `${x[1]}-${x[2].padStart(2, "0")}-${x[3].padStart(2, "0")}`;
    x = s.replace(/\//g, "-").match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})/);
    if (!x) return null;
    const y = x[3].length === 2 ? `20${x[3]}` : x[3];
    return `${y}-${x[2].padStart(2, "0")}-${x[1].padStart(2, "0")}`;
  }

  // file → { name, date, rows (NPL loans, FIELDS order), loans, prn } or { name, error }
  async function readFile(file) {
    await loadXlsx();
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false, cellStyles: false, cellHTML: false });
    const sheetName = wb.SheetNames.find(n => /overdue/i.test(n)) || wb.SheetNames[0];
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: "", blankrows: false });
    // The header row names COLL_PRI_PER (column AL); else the VBA's layout
    // (data from row 6). A shifted header shifts every column with it.
    let start = 5, shift = 0;
    for (let r = 0; r < Math.min(grid.length, 15); r++) {
      const c = (grid[r] || []).findIndex(v => /COLL.?PRI.?PER/i.test(String(v)));
      if (c >= 0) { start = r + 1; shift = c - COL.collPriPer; break; }
    }
    const at = (row, k) => row[COL[k] + shift];
    const rows = [];
    let date = null, prn = 0;
    const loans = new Set();
    for (let r = start; r < grid.length; r++) {
      const row = grid[r] || [];
      const cls = String(at(row, "cls") ?? "").trim();
      if (!NPL.includes(cls) || !String(at(row, "loanNumber") ?? "").trim()) continue;
      const k = dayKey(at(row, "reportDate"));
      if (k && (!date || k > date)) date = k;
      const out = FIELDS.map(f => { const v = at(row, f); return v === undefined || v === null ? "" : v; });
      rows.push(out);
      const p = Number(String(at(row, "collPriPer") ?? "").replace(/,/g, "")) || 0;
      if (p) { prn += String(at(row, "ccy")).trim().toUpperCase() === "KHR" ? p / 4000 : p; loans.add(String(at(row, "loanNumber")).trim()); }
    }
    if (!rows.length) return { name: file.name, error: t("admin.nplBackfill.errNoNpl") };
    if (!date) return { name: file.name, error: t("admin.nplBackfill.errNoDate") };
    return { name: file.name, date, rows, loans: loans.size, prn };
  }

  // ---- choose → check → save ----
  const preview = document.getElementById("nbPreview");
  let picked = [];
  document.getElementById("nbFiles").addEventListener("change", async e => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    picked = [];
    preview.hidden = false;
    preview.innerHTML = `<div class="adm-render-loading">${esc(t("admin.nplBackfill.reading", { n: files.length }))}</div>`;
    for (const f of files) {
      try { picked.push(await readFile(f)); } catch (err) {
        console.error("npl backfill read failed:", err);
        picked.push({ name: f.name, error: t("admin.nplBackfill.errRead") });
      }
    }
    // One file a day: the last one picked wins.
    const byDate = new Map();
    picked.forEach(p => { if (!p.error) byDate.set(p.date, p); });
    picked = [...picked.filter(p => p.error), ...[...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))];
    drawPreview();
  });

  function drawPreview() {
    const good = picked.filter(p => !p.error);
    preview.innerHTML = `<div class="nb-files-head">${esc(t("admin.nplBackfill.checkHead"))}</div>` +
      picked.map(p => p.error
        ? `<div class="nb-file is-bad"><b>${esc(p.name)}</b><span>⚠ ${esc(p.error)}</span></div>`
        : `<div class="nb-file"><b>${esc(p.name)}</b><span>${esc(t("admin.nplBackfill.fileLine", { date: dmy(p.date), loans: money(p.loans), prn: money(p.prn) }))}</span></div>`).join("") +
      `<p class="adm-modal-message nb-note">${esc(t("admin.nplBackfill.monthEndNote"))}</p>` +
      `<div class="adm-modal-footer mt-actions"><button type="button" class="adm-btn" id="nbCancel">${esc(t("admin.ui.cancel"))}</button>` +
      `<button type="button" class="adm-btn adm-btn-primary" id="nbSave"${good.length ? "" : " disabled"}>${esc(t("admin.nplBackfill.save", { n: good.length }))}</button></div>`;
    document.getElementById("nbCancel").addEventListener("click", () => { picked = []; preview.hidden = true; preview.innerHTML = ""; });
    document.getElementById("nbSave").addEventListener("click", save);
  }

  async function save() {
    const good = picked.filter(p => !p.error);
    const btn = document.getElementById("nbSave");
    btn.disabled = true;
    let saved = 0;
    const errors = [];
    for (let i = 0; i < good.length; i++) {
      const p = good[i];
      btn.textContent = t("admin.nplBackfill.saving", { i: i + 1, n: good.length });
      try {
        const res = await fetch(`${API_BASE}/api/admin/npl-collect-backfill`, {
          method: "POST",
          headers: { ...auth(), "Content-Type": "application/json" },
          body: JSON.stringify({ fileName: p.name, rows: p.rows, refresh: i === good.length - 1 })
        });
        const d = await res.json();
        if (!res.ok || !d.ok) {
          errors.push(`${p.name}: ${d.code === "not_closed" ? t("admin.nplBackfill.errOpenMonth", { date: dmy(p.date) }) : (d.message || res.status)}`);
        } else saved++;
      } catch (err) {
        errors.push(`${p.name}: ${t("admin.nplBackfill.saveFailed")}`);
      }
    }
    if (saved) AdminUI.toast(t("admin.nplBackfill.saved", { n: saved }), "success");
    if (errors.length) AdminUI.toast(errors.join(" · "), "error");
    picked = [];
    preview.hidden = true;
    preview.innerHTML = "";
    load();
  }

  load();
  window.addEventListener("cm-language-changed", () => load());
})();
