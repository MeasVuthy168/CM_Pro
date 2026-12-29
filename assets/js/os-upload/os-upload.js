// =====================================================
// Upload OS from CM — step 2: dry run, step 3: real upload (owner, 29/12/2026).
// Choose the MIS file -> it is checked and built into OS rows in this
// browser (os-upload-worker.js) with the lookups CM holds -> the rows are
// compared, 500 at a time, with the OS Excel uploaded last
// (POST /api/os-upload/dry-run, which writes nothing). Admin and User only,
// like every upload. Then the real upload (once the file checks out and its
// dry run has run): PIN -> begin, the rows in chunks, commit; the server
// keeps them apart until all are in and checked (lib/os-upload.js), so the
// OS in CM is never left half uploaded.
// Everything from the file or the server is shown with textContent.
// =====================================================
(function () {
  "use strict";

  const CHUNK = 500;
  const MAX_FILE = 100 * 1024 * 1024;
  const MAX_SAMPLES = 20;
  const $ = id => document.getElementById(id);
  const tr = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const fmt = n => Number(n || 0).toLocaleString("en-US");

  let role = "";
  try {
    role = String(JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").role || "").toLowerCase();
  } catch (e) {}

  const state = { lookups: null, built: null, running: false, cancel: false, worker: null, compared: null, lastTotal: null, uploading: false };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  async function api(path, init) {
    const res = await fetch(`${API.BASE_URL}${path}`, {
      ...init,
      cache: "no-store",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${API.getToken()}` }
    });
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && data.message) || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data || {};
      throw err;
    }
    return data;
  }

  // ---------- step 1: what CM holds ----------
  function setLookupLine(key, value) {
    const n = $("osuLk-" + key);
    if (n) n.textContent = value;
  }

  async function loadLookups() {
    $("osuLkState").textContent = tr("osUpload.loading");
    $("osuLkState").className = "osu-state";
    try {
      const d = await api("/api/os-upload/lookups");
      state.lookups = d;
      const s = d.settings || {};
      setLookupLine("os", fmt(d.osRows));
      setLookupLine("address", fmt((d.address || []).length));
      setLookupLine("wrong", fmt((d.wrongAddress || []).length));
      setLookupLine("co", fmt((d.creditOfficer || []).length));
      setLookupLine("settings", s.version ? "v" + s.version : tr("osUpload.notSaved"));
      const ready = !!s.version && (s.branches || []).length > 0;
      $("osuLkState").textContent = ready ? tr("osUpload.lkReady") : tr("osUpload.lkNoSettings");
      $("osuLkState").className = "osu-state " + (ready ? "ok" : "bad");
      if (!ready) state.lookups = null;
    } catch (e) {
      state.lookups = null;
      $("osuLkState").textContent = e.status === 403 ? tr("osUpload.noPermission") : tr("osUpload.lkFail");
      $("osuLkState").className = "osu-state bad";
    }
    refreshButtons();
  }

  // ---------- step 2: the MIS file ----------
  function resetFile() {
    state.built = null;
    state.compared = null;
    hideConfirm();
    $("osuDone").hidden = true;
    $("osuCheck").replaceChildren();
    $("osuCheckCard").hidden = true;
    $("osuResult").hidden = true;
    $("osuProgress").hidden = true;
    refreshButtons();
  }

  function addCheck(ok, label, value) {
    const li = el("li", "osu-check " + (ok === true ? "ok" : ok === false ? "bad" : "warn"));
    li.append(el("span", "osu-check-ico", ok === true ? "✓" : ok === false ? "✕" : "!"));
    li.append(el("span", "osu-check-lbl", label));
    if (value !== undefined && value !== "") li.append(el("b", "osu-check-val", value));
    $("osuCheck").append(li);
  }

  function periodText(p) {
    return /^\d{8}$/.test(p || "") ? `${p.slice(6, 8)}/${p.slice(4, 6)}/${p.slice(0, 4)}` : p || "-";
  }

  function showCheck(check, stats) {
    $("osuCheck").replaceChildren();
    $("osuCheckCard").hidden = false;
    const codes = new Set(check.problems.map(p => p.code));
    addCheck(!codes.has("title"), tr("osUpload.chkTitle"), codes.has("title") ? check.problems.find(p => p.code === "title").value : "NBC_LoanOutstanding(Gird)_Merge");
    addCheck(check.office ? true : null, tr("osUpload.chkOffice"), check.office || "-");
    // Period: older than 3 days is only a warning (a late upload is allowed).
    let pOk = codes.has("period") ? false : true;
    if (pOk) {
      const p = check.period;
      const ms = Date.UTC(+p.slice(0, 4), +p.slice(4, 6) - 1, +p.slice(6, 8));
      if (Date.now() - ms > 3 * 86400000) pOk = null;
    }
    addCheck(pOk, tr("osUpload.chkPeriod"), periodText(check.period));
    const hdr = check.problems.find(p => p.code === "header");
    addCheck(!hdr, tr("osUpload.chkHeader"), hdr ? tr("osUpload.chkHeaderBad", { n: hdr.count }) : tr("osUpload.chkHeaderOk"));
    if (hdr) {
      for (const f of hdr.first) addCheck(false, `${f.col}: ${f.expected}`, f.found || tr("osUpload.blank"));
    }
    addCheck(check.rows >= 20000 ? true : check.rows > 0 ? null : false, tr("osUpload.chkRows"), fmt(check.rows));
    if (stats) {
      addCheck(stats.dateText ? null : true, tr("osUpload.chkDates"), stats.dateText ? tr("osUpload.chkDatesBad", { n: fmt(stats.dateText) }) : tr("osUpload.chkHeaderOk"));
      const info = [
        [tr("osUpload.stFlNoCo"), stats.flNoCo],
        [tr("osUpload.stFkBlank"), stats.fkBlank],
        [tr("osUpload.stFqOther"), stats.fqOther],
        [tr("osUpload.stFmOther"), stats.fmOther],
        [tr("osUpload.stAaBlank"), stats.aaBlank],
        [tr("osUpload.stAaMerged"), stats.aaMerged]
      ];
      const box = $("osuStats");
      box.replaceChildren();
      for (const [k, v] of info) {
        const d = el("div", "osu-stat");
        d.append(el("b", "", fmt(v)), el("span", "", k));
        box.append(d);
      }
      box.hidden = false;
    } else {
      $("osuStats").hidden = true;
    }
  }

  function setProgress(label, pct) {
    $("osuProgress").hidden = false;
    $("osuProgressLbl").textContent = label;
    $("osuProgressBar").style.width = Math.max(0, Math.min(100, pct)) + "%";
  }

  function readFile(file) {
    resetFile();
    $("osuFileName").textContent = file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} MB` : tr("osUpload.noFile");
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) { showError(tr("osUpload.errType")); return; }
    if (file.size > MAX_FILE) { showError(tr("osUpload.errSize")); return; }
    if (!state.lookups) { showError(tr("osUpload.lkNoSettings")); return; }
    showError("");
    if (state.worker) state.worker.terminate();
    const w = new Worker("/CM_Pro/assets/js/os-upload/os-upload-worker.js");
    state.worker = w;
    setProgress(tr("osUpload.reading"), 0);
    refreshButtons(true);
    w.onmessage = ev => {
      const m = ev.data || {};
      if (m.type === "progress") {
        setProgress(tr(m.stage === "build" ? "osUpload.building" : "osUpload.reading"), m.pct);
        return;
      }
      w.terminate();
      state.worker = null;
      $("osuProgress").hidden = true;
      if (m.type === "error") {
        showError(tr(m.code === "tooBig" ? "osUpload.errSize" : "osUpload.errRead"));
      } else {
        showCheck(m.check, m.stats);
        state.built = m.rows && m.rows.length ? { check: m.check, rows: m.rows } : null;
      }
      refreshButtons();
    };
    w.onerror = () => {
      w.terminate();
      state.worker = null;
      $("osuProgress").hidden = true;
      showError(tr("osUpload.errRead"));
      refreshButtons();
    };
    w.postMessage({ file, lookups: state.lookups });
  }

  function showError(msg) {
    const n = $("osuError");
    n.textContent = msg;
    n.hidden = !msg;
  }

  // ---------- step 3: compare ----------
  function mergeInto(total, part) {
    for (const k of ["rows", "equal", "formatOnly", "differ", "missing", "moved", "dupKeys"]) total[k] += part[k] || 0;
    for (const m of part.missingKeys || []) if (total.missingKeys.length < 10) total.missingKeys.push(m);
    for (const [c, v] of Object.entries(part.cols || {})) {
      const slot = total.cols[c] || (total.cols[c] = { value: 0, dateFormat: 0, numberFormat: 0, rounding: 0, spaceFormat: 0 });
      for (const k of Object.keys(slot)) slot[k] += v[k] || 0;
    }
    // One example per column, so the list shows as many columns as it can.
    for (const s of part.samples || []) {
      if (total.samples.length < MAX_SAMPLES && !total.samples.some(x => x.col === s.col)) total.samples.push(s);
    }
  }

  async function runDryRun() {
    if (!state.built || state.running) return;
    state.running = true;
    state.cancel = false;
    refreshButtons();
    showError("");
    $("osuResult").hidden = true;
    const rows = state.built.rows;
    const total = { rows: 0, equal: 0, formatOnly: 0, differ: 0, missing: 0, moved: 0, dupKeys: 0, cols: {}, samples: [], missingKeys: [] };
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        if (state.cancel) throw Object.assign(new Error("cancel"), { cancel: true });
        setProgress(tr("osUpload.comparing", { a: fmt(Math.min(i + CHUNK, rows.length)), b: fmt(rows.length) }), (i / rows.length) * 100);
        const part = await api("/api/os-upload/dry-run", {
          method: "POST",
          body: JSON.stringify({ startRow: 4 + i, cols: OsBuild.OS_COLS, rows: rows.slice(i, i + CHUNK) })
        });
        mergeInto(total, part);
      }
      $("osuProgress").hidden = true;
      showResult(total);
      showMissing(total);
      logResult(total);
      state.compared = state.built;
      state.lastTotal = total;
    } catch (e) {
      $("osuProgress").hidden = true;
      showError(e.cancel ? tr("osUpload.cancelled") : e.status === 403 ? tr("osUpload.noPermission") : tr("osUpload.errCompare", { msg: e.message }));
    } finally {
      state.running = false;
      refreshButtons();
    }
  }

  function topCols(total, n) {
    return Object.entries(total.cols)
      .filter(([, v]) => v.value > 0)
      .sort((a, b) => b[1].value - a[1].value)
      .slice(0, n);
  }

  function showResult(total) {
    $("osuResult").hidden = false;
    const dbRows = (state.lookups && state.lookups.osRows) || 0;
    const extra = Math.max(0, dbRows - (total.rows - total.missing));
    const perfect = total.differ === 0 && total.missing === 0 && extra === 0;
    const head = $("osuVerdict");
    head.className = "osu-verdict " + (perfect ? "ok" : "bad");
    head.textContent = perfect ? tr("osUpload.verdictOk") : tr("osUpload.verdictDiff");

    const tiles = [
      ["", tr("osUpload.tFile"), total.rows],
      ["", tr("osUpload.tCm"), dbRows],
      ["ok", tr("osUpload.tEqual"), total.equal],
      ["warn", tr("osUpload.tFormat"), total.formatOnly],
      [total.differ ? "bad" : "ok", tr("osUpload.tDiffer"), total.differ],
      [total.missing ? "bad" : "ok", tr("osUpload.tMissing"), total.missing],
      [extra ? "bad" : "ok", tr("osUpload.tExtra"), extra],
      [total.moved ? "warn" : "ok", tr("osUpload.tMoved"), total.moved]
    ];
    if (total.dupKeys) tiles.push(["warn", tr("osUpload.tDup"), total.dupKeys]);
    const box = $("osuTiles");
    box.replaceChildren();
    for (const [cls, label, v] of tiles) {
      const d = el("div", "osu-tile " + cls);
      d.append(el("b", "", fmt(v)), el("span", "", label));
      box.append(d);
    }

    const body = $("osuColRows");
    body.replaceChildren();
    const cols = Object.entries(total.cols).sort((a, b) => (b[1].value - a[1].value) || (+a[0] - +b[0]));
    $("osuColEmpty").hidden = cols.length > 0;
    for (const [c, v] of cols) {
      const rowEl = el("tr", v.value ? "bad" : "");
      rowEl.append(
        el("td", "osu-mono", OsBuild.colName(+c)),
        el("td", "", OsBuild.osHeader(+c)),
        el("td", "osu-num", v.value ? fmt(v.value) : "-"),
        el("td", "osu-num", v.dateFormat ? fmt(v.dateFormat) : "-"),
        el("td", "osu-num", v.numberFormat ? fmt(v.numberFormat) : "-"),
        el("td", "osu-num", v.rounding ? fmt(v.rounding) : "-"),
        el("td", "osu-num", v.spaceFormat ? fmt(v.spaceFormat) : "-")
      );
      body.append(rowEl);
    }

    const sb = $("osuSampleRows");
    sb.replaceChildren();
    $("osuSampleCard").hidden = total.samples.length === 0;
    for (const s of total.samples) {
      const rowEl = el("tr");
      rowEl.append(
        el("td", "osu-num", String(s.rowIndex)),
        el("td", "osu-num", s.excelRow ? String(s.excelRow) : "-"),
        el("td", "osu-mono", s.key || ""),
        el("td", "osu-mono", OsBuild.colName(s.col) + " · " + OsBuild.osHeader(s.col)),
        el("td", "osu-val", s.excel === "" ? tr("osUpload.blank") : showSpaces(s.excel)),
        el("td", "osu-val", s.cm === "" ? tr("osUpload.blank") : showSpaces(s.cm))
      );
      sb.append(rowEl);
    }
  }

  // Spaces made visible: "·" a space, "⍽" a no-break space.
  const showSpaces = v => String(v).replace(/ /g, "·").replace(/\u00a0/g, "⍽");

  function showMissing(total) {
    const box = $("osuMissing");
    box.replaceChildren();
    $("osuMissingCard").hidden = total.missingKeys.length === 0;
    for (const m of total.missingKeys) {
      const li = el("li");
      li.append(el("span", "osu-num", String(m.rowIndex)), el("span", "osu-mono", " " + m.key));
      box.append(li);
    }
  }

  function logResult(total) {
    const dbRows = (state.lookups && state.lookups.osRows) || 0;
    const top = topCols(total, 8).map(([c, v]) => `${OsBuild.colName(+c)}:${v.value}`).join(", ");
    api("/api/os-upload/dry-run/log", {
      method: "POST",
      body: JSON.stringify({
        period: state.built.check.period, fileRows: total.rows, dbRows,
        equal: total.equal, formatOnly: total.formatOnly, differ: total.differ, missing: total.missing, topCols: top
      })
    }).catch(() => {});
  }

  // ---------- step 3: the real upload ----------
  // Only a file whose title, period and header check out, and whose dry
  // run has run on this very file.
  function canUpload() {
    const b = state.built;
    if (!b || state.compared !== b || !state.lookups) return false;
    return !b.check.problems.some(p => p.code === "title" || p.code === "period" || p.code === "header");
  }

  function hideConfirm() {
    $("osuConfirm").hidden = true;
    $("osuPin").value = "";
    showConfirmError("");
  }

  function showConfirmError(msg) {
    const n = $("osuConfirmError");
    n.textContent = msg;
    n.hidden = !msg;
  }

  async function openConfirm() {
    if (!canUpload() || state.uploading) return;
    showError("");
    $("osuDone").hidden = true;
    try {
      const st = await api("/api/os-upload/status");
      if (st.busy && st.session) {
        showError(tr("osUpload.busy", { by: st.session.by, rows: fmt(st.session.rows) }));
        return;
      }
    } catch (e) {
      showError(e.status === 403 ? tr("osUpload.noPermission") : tr("osUpload.errUpload", { msg: e.message }));
      return;
    }
    const t = state.lastTotal || {};
    const list = $("osuConfirmList");
    list.replaceChildren();
    const lines = [
      [tr("osUpload.chkPeriod"), periodText(state.built.check.period)],
      [tr("osUpload.tFile"), fmt(state.built.rows.length)],
      [tr("osUpload.tCm"), fmt(state.lookups.osRows)],
      [tr("osUpload.tDiffer"), fmt(t.differ)]
    ];
    for (const [k, v] of lines) {
      const li = el("li");
      li.append(el("span", "", k + ": "), el("b", "", v));
      list.append(li);
    }
    $("osuConfirm").hidden = false;
    $("osuPin").value = "";
    showConfirmError("");
    $("osuPin").focus();
  }

  function pinMessage(e) {
    const d = e.data || {};
    if (e.status === 423) return tr("osUpload.pinLocked");
    if (e.status === 400) return tr("osUpload.pinNotSet");
    if (e.status === 401) return tr("osUpload.pinWrong", { n: d.attemptsRemaining ?? "-" });
    return tr("osUpload.errUpload", { msg: e.message });
  }

  function uploadMessage(e) {
    const d = e.data || {};
    switch (d.code) {
      case "busy": return tr("osUpload.busy", { by: d.by || "-", rows: fmt(d.rows) });
      case "space": return tr("osUpload.noSpace", { used: d.usedMb, plan: d.planMb, short: d.shortMb });
      case "check-count": return tr("osUpload.chkFailCount", { got: fmt(d.got), want: fmt(d.want) });
      case "check-blank-key": return tr("osUpload.chkFailBlank", { n: fmt(d.got) });
      case "check-dup-key": return tr("osUpload.chkFailDup", { n: fmt(d.got) });
      case "check-rows": case "no-session": return tr("osUpload.chkFailRows");
      default: return e.status === 403 ? tr("osUpload.noPermission") : tr("osUpload.errUpload", { msg: e.message });
    }
  }

  async function runUpload() {
    if (!canUpload() || state.uploading) return;
    const pin = $("osuPin").value.trim();
    if (!pin) { showConfirmError(tr("osUpload.pinEmpty")); return; }
    const rows = state.built.rows;
    state.uploading = true;
    state.cancel = false;
    refreshButtons();
    showConfirmError("");
    let id = "";
    try {
      try {
        id = (await api("/api/os-upload/begin", {
          method: "POST",
          body: JSON.stringify({ pin, rows: rows.length, period: state.built.check.period })
        })).id;
      } catch (e) {
        showConfirmError(e.data && e.data.code === "pin" ? pinMessage(e) : uploadMessage(e));
        return;
      }
      $("osuPin").value = "";
      $("osuConfirm").hidden = true;
      for (let i = 0; i < rows.length; i += CHUNK) {
        if (state.cancel) throw Object.assign(new Error("cancel"), { cancel: true });
        setProgress(tr("osUpload.sending", { a: fmt(Math.min(i + CHUNK, rows.length)), b: fmt(rows.length) }), (i / rows.length) * 95);
        await api("/api/os-upload/chunk", {
          method: "POST",
          body: JSON.stringify({ id, startRow: 4 + i, rows: rows.slice(i, i + CHUNK) })
        });
      }
      if (state.cancel) throw Object.assign(new Error("cancel"), { cancel: true });
      setProgress(tr("osUpload.swapping"), 97);
      const r = await api("/api/os-upload/commit", { method: "POST", body: JSON.stringify({ id }) });
      id = "";
      $("osuProgress").hidden = true;
      const done = $("osuDone");
      done.textContent = tr("osUpload.done", { n: fmt(r.rows), p: periodText(r.period) });
      done.hidden = false;
      if (typeof showToast === "function") showToast(tr("osUpload.doneShort"), "success");
      $("osuResult").hidden = true; // the comparison was with the OS just replaced
      state.compared = null; // the OS in CM is now this file: compare again before another upload
      loadLookups();
    } catch (e) {
      $("osuProgress").hidden = true;
      showError(e.cancel ? tr("osUpload.uploadCancelled") : uploadMessage(e));
    } finally {
      // Not committed: drop what was sent; the OS in CM stays as it was.
      if (id) api("/api/os-upload/cancel", { method: "POST", body: JSON.stringify({ id }) }).catch(() => {});
      state.uploading = false;
      refreshButtons();
    }
  }

  function refreshButtons(busy) {
    const reading = busy === true || !!state.worker;
    const working = state.running || state.uploading;
    $("osuFile").disabled = working || reading;
    $("osuBtnRun").disabled = working || reading || !state.built || !state.lookups;
    $("osuBtnCancel").hidden = !working || (state.uploading && !$("osuConfirm").hidden);
    $("osuBtnReload").disabled = working || reading;
    $("osuBtnUpload").disabled = working || reading || !canUpload();
    $("osuBtnConfirm").disabled = state.uploading;
    $("osuUploadHint").hidden = canUpload();
  }

  function init() {
    if (role !== "admin" && role !== "user") {
      $("osuDenied").hidden = false;
      $("osuMain").hidden = true;
      return;
    }
    $("osuFile").addEventListener("change", e => readFile(e.target.files && e.target.files[0]));
    $("osuBtnRun").addEventListener("click", runDryRun);
    $("osuBtnCancel").addEventListener("click", () => { state.cancel = true; });
    $("osuBtnUpload").addEventListener("click", openConfirm);
    $("osuBtnConfirm").addEventListener("click", runUpload);
    $("osuBtnConfirmNo").addEventListener("click", () => { hideConfirm(); refreshButtons(); });
    $("osuPin").addEventListener("keydown", e => { if (e.key === "Enter") runUpload(); });
    $("osuBtnReload").addEventListener("click", () => { resetFile(); $("osuFile").value = ""; $("osuFileName").textContent = tr("osUpload.noFile"); loadLookups(); });
    const drop = $("osuDrop");
    drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", e => {
      e.preventDefault();
      drop.classList.remove("over");
      if (state.running || state.uploading || state.worker) return;
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) readFile(f);
    });
    // The built rows hold customer data: drop them when leaving the page.
    window.addEventListener("pagehide", () => { state.built = null; if (state.worker) state.worker.terminate(); });
    window.addEventListener("beforeunload", e => { if (state.running || state.uploading) { e.preventDefault(); e.returnValue = ""; } });
    loadLookups();
  }

  // ---------- topbar ----------
  let loaded = 0;
  async function loadComponent(id, file) {
    try {
      const useCache = id !== "topbar-container";
      const cached = useCache ? sessionStorage.getItem("comp_" + id) : null;
      if (cached) {
        $(id).innerHTML = cached;
      } else {
        const html = await (await fetch(file)).text();
        $(id).innerHTML = html;
        if (useCache) sessionStorage.setItem("comp_" + id, html);
      }
      if (id === "topbar-container") {
        initTopbar({ titleKey: "osUpload.title", showBack: true, showLogo: false, showProfile: false });
        const backBtn = $("topbarBackBtn");
        if (backBtn) backBtn.onclick = () => cmNav.back("/CM_Pro/pages/masterdata/index.html");
      }
    } catch (error) {
      console.error(error);
    } finally {
      loaded++;
      if (loaded >= 2) setTimeout(() => { if (typeof hideGlobalSplash === "function") hideGlobalSplash(); }, 300);
    }
  }
  loadComponent("topbar-container", "/CM_Pro/components/topbar.html");
  loadComponent("bottomnav-container", "/CM_Pro/components/bottomnav.html");

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
