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
  const money2 = v => Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

  // file → { grid, start, at(row, field) }
  async function sheetOf(file) {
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
    return { grid, start, at: (row, k) => row[COL[k] + shift] };
  }
  const num = v => Number(String(v ?? "").replace(/,/g, "")) || 0;

  // file → { name, date, rows (NPL loans, FIELDS order), loans, prn } or { name, error }
  async function readFile(file) {
    const { grid, start, at } = await sheetOf(file);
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

  // ---- check against HQ (nothing is saved) ----
  // One month-end file, counted four ways, so the numbers can be set next
  // to HQ's NPL collections row: A = NPL class in this file (what the app
  // counts now), B = NPL in this file or at the previous month-end, D = NPL
  // at the previous month-end only, C = every loan with a collection.
  const checkBox = document.getElementById("nbCheck");
  let lastCheck = null;
  document.getElementById("nbCheckFile").addEventListener("change", async e => {
    const file = (e.target.files || [])[0];
    e.target.value = "";
    if (!file) return;
    checkBox.hidden = false;
    checkBox.innerHTML = `<div class="adm-render-loading">${esc(t("admin.nplBackfill.reading", { n: 1 }))}</div>`;
    try {
      const { grid, start, at } = await sheetOf(file);
      const loans = new Map();
      let date = null;
      // Breakdown by every AA value as written, to match an Excel filter
      // row for row: rows, AL / AM by currency (KHR / 4000), and the rows
      // the counting can't use (empty LD, other currency, text amounts).
      const diag = { cls: new Map(), blankLd: { rows: 0, prn: 0, int: 0 }, otherCcy: new Map(), badNum: 0 };
      for (let r = start; r < grid.length; r++) {
        const row = grid[r] || [];
        const rawCls = String(at(row, "cls") ?? "");
        const ccyRaw = String(at(row, "ccy") ?? "").trim().toUpperCase();
        const fxD = ccyRaw === "KHR" ? 4000 : 1;
        const al = at(row, "collPriPer"), am = at(row, "collIntPer");
        [al, am].forEach(v => { if (v !== "" && v !== null && v !== undefined && !Number.isFinite(Number(String(v).replace(/,/g, "")))) diag.badNum++; });
        const c = diag.cls.get(rawCls) || { rows: 0, prnUsd: 0, prnKhr: 0, intUsd: 0, intKhr: 0 };
        c.rows++;
        if (ccyRaw === "KHR") { c.prnKhr += num(al) / 4000; c.intKhr += num(am) / 4000; } else { c.prnUsd += num(al); c.intUsd += num(am); }
        diag.cls.set(rawCls, c);
        const nplLike = NPL.some(n => n.toLowerCase() === rawCls.trim().toLowerCase());
        if (nplLike && ccyRaw !== "USD" && ccyRaw !== "KHR") {
          const o = diag.otherCcy.get(ccyRaw || "-") || { rows: 0 };
          o.rows++; diag.otherCcy.set(ccyRaw || "-", o);
        }
        const ld = String(at(row, "loanNumber") ?? "").trim();
        if (!ld) {
          if (nplLike) { diag.blankLd.rows++; diag.blankLd.prn += num(al) / fxD; diag.blankLd.int += num(am) / fxD; }
          continue;
        }
        const k = dayKey(at(row, "reportDate"));
        if (k && (!date || k > date)) date = k;
        const fx = String(at(row, "ccy") ?? "").trim().toUpperCase() === "KHR" ? 4000 : 1;
        const x = loans.get(ld) || { ld, cif: String(at(row, "cif") ?? "").trim(), cls: String(at(row, "cls") ?? "").trim(), prn: 0, int: 0, pen: 0 };
        x.prn += num(at(row, "collPriPer")) / fx;
        x.int += num(at(row, "collIntPer")) / fx;
        x.pen += num(at(row, "collPenPer")) / fx;
        loans.set(ld, x);
      }
      if (!date) throw new Error(t("admin.nplBackfill.errNoDate"));
      const res = await fetch(`${API_BASE}/api/admin/npl-collect-prev-npl?month=${date.slice(0, 7)}`, { headers: auth() });
      const prev = await res.json();
      if (!res.ok || !prev.ok) throw new Error(prev.message || res.status);
      lastCheck = { name: file.name, date, loans: [...loans.values()], prev, diag };
      drawCheck();
    } catch (err) {
      console.error("npl check failed:", err);
      checkBox.innerHTML = `<div class="nb-file is-bad"><b>${esc(file.name)}</b><span>⚠ ${esc(err.message || t("admin.nplBackfill.errRead"))}</span></div>`;
    }
  });

  function drawCheck() {
    if (!lastCheck) return;
    const { name, date, loans, prev } = lastCheck;
    const wasNpl = new Set(prev.lds);
    const isNpl = l => NPL.includes(l.cls);
    const paid = l => l.prn + l.int + l.pen > 0;
    const rules = [
      ["A", l => isNpl(l)],
      ["B", l => isNpl(l) || wasNpl.has(l.ld)],
      ["D", l => wasNpl.has(l.ld)],
      ["C", () => true]
    ];
    const rowsHtml = rules.map(([k, f]) => {
      const set = loans.filter(l => f(l) && paid(l));
      const prn = set.reduce((a, l) => a + l.prn, 0), int = set.reduce((a, l) => a + l.int, 0);
      return `<tr${k === "A" ? ' class="is-now"' : ""}><td><b>${k}</b> ${esc(t(`admin.nplBackfill.rule${k}`))}</td><td>$${money(prn)}</td><td>$${money(int)}</td><td>${money(set.length)}</td><td>${money(new Set(set.map(l => l.cif)).size)}</td></tr>`;
    }).join("");
    // Loans B adds to A: what class they are in this file.
    const extra = {};
    loans.filter(l => !isNpl(l) && wasNpl.has(l.ld) && paid(l)).forEach(l => {
      const c = l.cls || "—";
      extra[c] = extra[c] || { n: 0, prn: 0 };
      extra[c].n++; extra[c].prn += l.prn;
    });
    const extraTxt = Object.entries(extra).sort((a, b) => b[1].prn - a[1].prn).map(([c, v]) => `${esc(c)}: ${money(v.n)} LD · $${money(v.prn)}`).join(" · ");
    const gone = prev.lds.filter(ld => !loans.some(l => l.ld === ld)).length;
    checkBox.innerHTML = `<div class="nb-files-head">${esc(t("admin.nplBackfill.checkResult", { file: name, date: dmy(date) }))}</div>` +
      `<p class="adm-modal-message nb-note">${esc(prev.date ? t("admin.nplBackfill.checkPrev", { date: dmy(prev.date), n: money(prev.lds.length) }) : t("admin.nplBackfill.checkNoPrev"))}</p>` +
      `<div class="nb-check-wrap"><table class="nb-check"><thead><tr><th>${esc(t("admin.nplBackfill.checkRule"))}</th><th>${esc(t("admin.nplBackfill.checkPrn"))}</th><th>${esc(t("admin.nplBackfill.checkInt"))}</th><th>#LD</th><th>#CIF</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>` +
      (extraTxt ? `<p class="adm-modal-message nb-note">${esc(t("admin.nplBackfill.checkExtra"))} ${extraTxt}</p>` : "") +
      (prev.date ? `<p class="adm-modal-message nb-note">${esc(t("admin.nplBackfill.checkGone", { n: money(gone) }))}</p>` : "") +
      `<p class="adm-modal-message nb-note">${esc(t("admin.nplBackfill.checkNote"))}</p>` +
      diagHtml(lastCheck.diag);
  }

  function diagHtml(diag) {
    if (!diag) return "";
    const isNpl = c => NPL.includes(c.trim());
    const nplLike = c => NPL.some(n => n.toLowerCase() === c.trim().toLowerCase());
    const rows = [...diag.cls.entries()].sort((a, b) => (nplLike(b[0]) - nplLike(a[0])) || b[1].rows - a[1].rows);
    const tot = { rows: 0, prnUsd: 0, prnKhr: 0, intUsd: 0, intKhr: 0 };
    const cells = v => `<td>${money(v.rows)}</td><td>$${money2(v.prnUsd)}</td><td>$${money2(v.prnKhr)}</td><td>$${money2(v.intUsd)}</td><td>$${money2(v.intKhr)}</td>`;
    const body = rows.map(([c, v]) => {
      if (isNpl(c)) Object.keys(tot).forEach(k => { tot[k] += v[k]; });
      const flag = nplLike(c) && !isNpl(c) ? ` <small class="nb-warn">⚠ ${esc(t("admin.nplBackfill.diagSpelling"))}</small>` : "";
      return `<tr${isNpl(c) ? ' class="is-now"' : ""}><td><code>"${esc(c)}"</code>${flag}</td>${cells(v)}</tr>`;
    }).join("");
    const totRow = `<tr class="is-now"><td><b>${esc(t("admin.nplBackfill.diagNplTotal"))}</b></td>${cells(tot)}</tr>` +
      `<tr class="is-now"><td colspan="2"></td><td colspan="2"><b>${esc(t("admin.nplBackfill.checkPrn"))} $${money2(tot.prnUsd + tot.prnKhr)}</b></td><td colspan="2"><b>${esc(t("admin.nplBackfill.checkInt"))} $${money2(tot.intUsd + tot.intKhr)}</b></td></tr>`;
    const other = [...diag.otherCcy.entries()].map(([k, v]) => `${k}: ${money(v.rows)}`).join(" · ");
    const notes = [
      t("admin.nplBackfill.diagBlankLd", { n: money(diag.blankLd.rows), prn: money2(diag.blankLd.prn), int: money2(diag.blankLd.int) }),
      other ? t("admin.nplBackfill.diagOtherCcy", { list: other }) : "",
      diag.badNum ? t("admin.nplBackfill.diagBadNum", { n: money(diag.badNum) }) : ""
    ].filter(Boolean).map(x => `<p class="adm-modal-message nb-note">${esc(x)}</p>`).join("");
    return `<div class="nb-files-head nb-diag-head">${esc(t("admin.nplBackfill.diagHead"))}</div>` +
      `<div class="nb-check-wrap"><table class="nb-check"><thead><tr><th>AA (CLASS)</th><th>${esc(t("admin.nplBackfill.diagRows"))}</th><th>AL USD</th><th>AL KHR÷4000</th><th>AM USD</th><th>AM KHR÷4000</th></tr></thead><tbody>${body}${totRow}</tbody></table></div>` + notes;
  }

  // ---- check with the Loan Payoff Report (nothing is saved) ----
  // NBC Overdue drops a loan once it is paid off, so the payoff of a loan
  // that was NPL at the previous month-end never reaches NPL Collect. Each
  // month: the app's principal, those payoffs, and the two added up — to
  // set next to HQ's NPL collections row. The app's figures are unchanged.
  const payoffBox = document.getElementById("nbPayoff");
  let lastPayoff = null;
  document.getElementById("nbPayoffBtn").addEventListener("click", async () => {
    payoffBox.hidden = false;
    payoffBox.innerHTML = `<div class="adm-render-loading">${esc(t("admin.nplBackfill.loading"))}</div>`;
    try {
      const res = await fetch(`${API_BASE}/api/admin/npl-collect-payoffs${year ? `?year=${year}` : ""}`, { headers: auth() });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.message || res.status);
      lastPayoff = d;
      drawPayoff();
    } catch (err) {
      console.error("npl-collect-payoffs failed:", err);
      payoffBox.innerHTML = `<div class="nb-file is-bad"><span>⚠ ${esc(t("admin.nplBackfill.payoffFailed"))}</span></div>`;
    }
  });

  function drawPayoff() {
    const d = lastPayoff;
    if (!d) return;
    const tot = { app: 0, appN: 0, po: 0, poN: 0, all: 0, allN: 0 };
    const cell = (v, n, bold) => `<td>${bold ? "<b>" : ""}$${money(v)}${bold ? "</b>" : ""}<small>${money(n)} LD</small></td>`;
    const rowsHtml = d.months.map(m => {
      if (!m.live) {
        tot.app += m.app.prn; tot.appN += m.app.loans; tot.po += m.payoffNpl.prn; tot.poN += m.payoffNpl.loans;
        tot.all += m.payoffAll.prn; tot.allN += m.payoffAll.loans;
      }
      const label = esc(monthName(m.month)) + (m.live ? ` <small>(${esc(t("admin.nplBackfill.payoffLive"))})</small>` : "") +
        (!m.prevDate ? ` <small class="nb-warn">⚠ ${esc(t("admin.nplBackfill.payoffNoPrev"))}</small>` : "");
      return `<tr${m.live ? ' class="is-live"' : ""}><td>${label}</td>${cell(m.app.prn, m.app.loans)}${cell(m.payoffNpl.prn, m.payoffNpl.loans)}` +
        `${cell(m.app.prn + m.payoffNpl.prn, m.app.loans + m.payoffNpl.loans, true)}${cell(m.payoffAll.prn, m.payoffAll.loans)}</tr>`;
    }).join("");
    const totHtml = `<tr class="is-now"><td><b>${esc(t("admin.nplBackfill.payoffTotal"))}</b></td>${cell(tot.app, tot.appN)}${cell(tot.po, tot.poN)}` +
      `${cell(tot.app + tot.po, tot.appN + tot.poN, true)}${cell(tot.all, tot.allN)}</tr>`;
    payoffBox.innerHTML = `<div class="nb-files-head">${esc(t("admin.nplBackfill.payoffHead", { year: d.year, n: money(d.rows) }))}</div>` +
      `<div class="nb-check-wrap"><table class="nb-check nb-payoff"><thead><tr><th>${esc(t("admin.nplBackfill.payoffMonth"))}</th><th>${esc(t("admin.nplBackfill.payoffApp"))}</th>` +
      `<th>${esc(t("admin.nplBackfill.payoffNpl"))}</th><th>${esc(t("admin.nplBackfill.payoffSum"))}</th><th>${esc(t("admin.nplBackfill.payoffAll"))}</th></tr></thead>` +
      `<tbody>${rowsHtml}${totHtml}</tbody></table></div>` +
      `<p class="adm-modal-message nb-note">${esc(t("admin.nplBackfill.payoffNote"))}</p>`;
  }

  load();
  window.addEventListener("cm-language-changed", () => { load(); drawCheck(); drawPayoff(); });
})();
