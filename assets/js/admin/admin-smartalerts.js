/* =====================================================
   admin-smartalerts.js
   Smart Alerts admin: edit the nightly alert thresholds
   (GET/PUT /api/admin/smart-alerts/settings) and preview what
   today's run would raise and who would receive it
   (POST /api/admin/smart-alerts/run, dryRun) before sending.
   Send Now needs a preview of the same date with no unsaved
   threshold edits, then a confirm. Sending is idempotent per
   date + recipient on the server, so a second send is a no-op.
   ===================================================== */
// A Preview button while its data loads: spinner + "Loading data…",
// then back to its own label.
function saButtonLoading(btn, on) {
  if (!btn) return;
  if (on) {
    if (btn.dataset.label == null) btn.dataset.label = btn.innerHTML;
    btn.innerHTML = `<span class="sa-spinner" aria-hidden="true"></span><span>${window.CMI18n ? CMI18n.t("admin.smartAlerts.loading") : "Loading data…"}</span>`;
    btn.classList.add("is-loading");
    btn.setAttribute("aria-busy", "true");
  } else if (btn.dataset.label != null) {
    btn.innerHTML = btn.dataset.label;
    delete btn.dataset.label;
    btn.classList.remove("is-loading");
    btn.removeAttribute("aria-busy");
  }
  btn.disabled = on;
}

// Send time (owner, 13/12/2026): every alert can go at a time the admin
// picks. o: { row, input, seg?, atValue?, save(patch) -> settings }.
// With a seg (At a time | After OS upload) the time box shows only for
// "At a time". Saved as soon as a new time is picked; a failed save puts
// the old value back. Returns { set({ when, time }), state }.
function saSendTime(o) {
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  const state = { when: o.atValue || null, time: "" };
  function paint() {
    if (o.seg) {
      o.seg.querySelectorAll("button[data-when]").forEach((b) => {
        const on = b.dataset.when === state.when;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", String(on));
      });
    }
    o.input.hidden = !!o.seg && state.when !== o.atValue;
    if (document.activeElement !== o.input || !o.input.value) o.input.value = state.time || "";
  }
  async function commit(patch) {
    const before = { ...state };
    Object.assign(state, patch);
    paint();
    try {
      const s = (await o.save(patch)) || {};
      if (s.when) state.when = s.when;
      if (s.time) state.time = s.time;
      paint();
      AdminUI.toast(state.when === "afterOs" && o.seg
        ? t("admin.sendTime.savedOs")
        : t("admin.sendTime.saved", { time: state.time }), "success");
    } catch (err) {
      Object.assign(state, before);
      o.input.value = state.time || "";
      paint();
      AdminUI.toast(err.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
    }
  }
  if (o.seg) {
    o.seg.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-when]");
      if (!b || b.dataset.when === state.when) return;
      commit({ when: b.dataset.when });
    });
  }
  o.input.addEventListener("change", () => {
    const v = o.input.value;
    if (!TIME.test(v)) { o.input.value = state.time || ""; return; }
    if (v !== state.time) commit({ time: v });
  });
  return {
    state,
    set(s) {
      if (s && s.when) state.when = s.when;
      if (s && s.time) state.time = s.time;
      if (o.row) o.row.hidden = !(s && s.time);   // hidden with an older server
      paint();
    }
  };
}

(function () {
  if (!window.CMAdmin) return; // admin-loader.js already redirected away

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);

  const FIELDS = {
    parRisePct: document.getElementById("saParRisePct"),
    osDropPct: document.getElementById("saOsDropPct"),
    nplRiseCount: document.getElementById("saNplRiseCount")
  };

  const el = {
    lastRun: document.getElementById("saLastRun"),
    btnDefaults: document.getElementById("saBtnDefaults"),
    btnSave: document.getElementById("saBtnSave"),
    btnUndo: document.getElementById("saBtnUndo"),
    saveBar: document.getElementById("saSaveBar"),
    osCompare: document.getElementById("saOsCompare"),
    osCompareDate: document.getElementById("saOsCompareDate"),
    sendAt: document.getElementById("saTime"),
    sendAtRow: document.getElementById("saTimeRow"),
    date: document.getElementById("saDate"),
    btnPreview: document.getElementById("saBtnPreview"),
    btnSend: document.getElementById("saBtnSend"),
    result: document.getElementById("saResult"),
    compare: document.getElementById("saCompare"),
    kpiBranch: document.getElementById("saKpiBranch"),
    kpiOfficer: document.getElementById("saKpiOfficer"),
    kpiRecipients: document.getElementById("saKpiRecipients"),
    alertsWrap: document.getElementById("saAlertsWrap"),
    alertsBody: document.getElementById("saAlertsBody"),
    recipientsWrap: document.getElementById("saRecipientsWrap"),
    recipients: document.getElementById("saRecipients"),
    empty: document.getElementById("saEmpty")
  };

  let saved = null;      // thresholds as stored on the server
  let defaults = null;
  let lastPreview = null; // { date, total } — Send Now only for this date

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function money(n) {
    const v = Number(n) || 0;
    return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }

  async function api(path, opts = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${window.CMAdmin.token}`, "Content-Type": "application/json", ...(opts.headers || {}) }
    });
    if (res.status === 401 || res.status === 403) {
      location.replace(window.CM_ADMIN_CONFIG.loginPage);
      throw new Error("unauthorized");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const err = new Error(data.message || `HTTP ${res.status}`);
      err.serverMessage = data.message;
      throw err;
    }
    return data;
  }

  // ---------- thresholds ----------
  // OS is compared with the previous day, end of last month, end of
  // last year or a fixed date (osCompare) — set with the segmented
  // buttons; the date box shows only for "a fixed date".
  let osMode = "prev";

  function setOsMode(mode, date) {
    osMode = mode || "prev";
    el.osCompare.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("on", b.dataset.mode === osMode);
      b.setAttribute("aria-checked", b.dataset.mode === osMode ? "true" : "false");
    });
    el.osCompareDate.hidden = osMode !== "date";
    if (date !== undefined) el.osCompareDate.value = date || "";
  }

  function fillForm(th) {
    Object.keys(FIELDS).forEach((k) => { FIELDS[k].value = th && th[k] != null ? th[k] : ""; });
    const c = (th && th.osCompare) || { mode: "prev", date: null };
    setOsMode(c.mode, c.date);
    if (el.sendAt) {
      el.sendAt.value = (th && th.sendAt) || "";
      el.sendAtRow.hidden = !(th && th.sendAt);   // hidden with an older server
    }
  }

  function readForm() {
    const out = {};
    Object.keys(FIELDS).forEach((k) => { out[k] = Number(FIELDS[k].value); });
    out.osCompare = { mode: osMode, date: osMode === "date" ? (el.osCompareDate.value || null) : null };
    if (el.sendAt && !el.sendAtRow.hidden) out.sendAt = el.sendAt.value;
    return out;
  }

  function formValid() {
    const v = readForm();
    return v.parRisePct > 0 && v.osDropPct > 0 && v.nplRiseCount >= 1 &&
      (v.osCompare.mode !== "date" || !!v.osCompare.date) &&
      (v.sendAt === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(v.sendAt));
  }

  function isDirty() {
    if (!saved) return false;
    const v = readForm();
    const sc = saved.osCompare || { mode: "prev", date: null };
    return Object.keys(FIELDS).some((k) => Number(saved[k]) !== v[k]) ||
      sc.mode !== v.osCompare.mode || (sc.date || null) !== v.osCompare.date ||
      (v.sendAt !== undefined && (saved.sendAt || "") !== v.sendAt);
  }

  function refreshButtons() {
    const dirty = isDirty();
    el.saveBar.hidden = !dirty;
    el.btnSave.disabled = !formValid();
    el.btnSend.disabled = !lastPreview || lastPreview.total === 0 || dirty || lastPreview.date !== currentDateKey();
  }

  function renderLastRun(date) {
    el.lastRun.textContent = date
      ? t("admin.smartAlerts.lastRun", { date })
      : t("admin.smartAlerts.lastRunNever");
  }

  async function loadSettings() {
    try {
      const data = await api("/api/admin/smart-alerts/settings");
      saved = data.thresholds;
      defaults = data.defaults;
      fillForm(saved);
      renderLastRun(data.lastRunDate);
    } catch (e) {
      if (e.message === "unauthorized") return;
      console.error("smart alerts settings failed:", e);
      AdminUI.toast(t("admin.smartAlerts.loadFailed"), "error");
    }
    refreshButtons();
  }

  async function saveSettings() {
    if (!formValid()) return AdminUI.toast(t("admin.smartAlerts.invalid"), "error");
    el.btnSave.disabled = true;
    try {
      const data = await api("/api/admin/smart-alerts/settings", {
        method: "PUT",
        body: JSON.stringify({ thresholds: readForm() })
      });
      saved = data.thresholds;
      fillForm(saved); // shows the server's rounding (NPL count is a whole number)
      AdminUI.toast(t("admin.smartAlerts.saved"), "success");
      // A preview made with the old thresholds no longer matches.
      if (lastPreview) runPreview();
    } catch (e) {
      if (e.message === "unauthorized") return;
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
    }
    refreshButtons();
  }

  Object.values(FIELDS).forEach((input) => input.addEventListener("input", refreshButtons));

  // − / + steppers next to each threshold
  document.querySelectorAll(".sa-stepper").forEach((wrap) => {
    const input = wrap.querySelector("input");
    const step = Number(wrap.dataset.step) || 1;
    const min = Number(wrap.dataset.min) || step;
    wrap.querySelectorAll(".sa-step").forEach((b) => {
      b.addEventListener("click", () => {
        const cur = Number(input.value) || 0;
        const next = Math.max(min, Math.round((cur + step * Number(b.dataset.dir)) * 100) / 100);
        input.value = next;
        refreshButtons();
      });
    });
  });

  el.osCompare.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-mode]");
    if (!b) return;
    setOsMode(b.dataset.mode);
    if (osMode === "date" && !el.osCompareDate.value) el.osCompareDate.focus();
    refreshButtons();
  });
  el.osCompareDate.addEventListener("input", refreshButtons);
  if (el.sendAt) {
    el.sendAt.addEventListener("input", refreshButtons);
    el.sendAt.addEventListener("change", refreshButtons);
  }
  el.btnUndo.addEventListener("click", () => {
    if (saved) fillForm(saved);
    refreshButtons();
  });
  el.btnSave.addEventListener("click", saveSettings);
  el.btnDefaults.addEventListener("click", () => {
    if (!defaults) return;
    fillForm(defaults);
    refreshButtons();
  });

  // ---------- preview / send ----------
  function currentDateKey() {
    return el.date.value || "";
  }

  function whoLabel(a) {
    if (a.scope === "officer") {
      const name = a.name || a.id || "";
      return `<b>${esc(name)}</b><span class="sa-who-sub">CO ${esc(a.id || "")}${a.branch ? " · " + esc(a.branch) : ""}</span>`;
    }
    return `<b>${esc(a.branch || "")}</b><span class="sa-who-sub">${esc(t("admin.smartAlerts.scopeBranch"))}</span>`;
  }

  function ruleLabel(a) {
    if (a.kind === "par_rise") return `<span class="sa-tag sa-tag-par">${esc(t("admin.smartAlerts.parRise"))}</span>`;
    if (a.kind === "os_drop") return `<span class="sa-tag sa-tag-os">${esc(t("admin.smartAlerts.osDrop"))}</span>`;
    return `<span class="sa-tag sa-tag-npl">${esc(t("admin.smartAlerts.nplRise"))}</span>`;
  }

  function changeLabel(a) {
    if (a.kind === "npl_rise") return `+${a.change} ${esc(t("admin.smartAlerts.accountsUnit"))}`;
    if (a.kind === "os_drop") return `−${a.changePct}%${a.since ? `<span class="sa-who-sub">${esc(t("admin.smartAlerts.vsDate", { date: a.since }))}</span>` : ""}`;
    return `+${a.changePct}%`;
  }

  function valuesLabel(a) {
    if (a.kind === "npl_rise") return `${a.from} → ${a.to}`;
    const extra = a.kind === "par_rise" && a.parPct != null ? ` <span class="sa-who-sub">PAR ${esc(a.parPct)}%</span>` : "";
    return `${money(a.from)} → ${money(a.to)}${extra}`;
  }

  function recipientLabel(key) {
    if (key === "role:admin") return t("admin.smartAlerts.toAdmins");
    return key.replace(/^user:/, "");
  }

  function renderResult(data) {
    const branch = data.branchAlerts || [];
    const officer = data.officerAlerts || [];
    const preview = data.preview || [];
    const recipients = data.recipients || [];
    const all = branch.concat(officer);

    el.result.hidden = false;

    const d = data.dates || {};
    const parts = [t("admin.smartAlerts.compareDate", { date: data.date })];
    if (d.branch && d.branch.prev) parts.push(t("admin.smartAlerts.comparePrev", { date: d.branch.prev }));
    if (d.branch && d.branch.osBase) parts.push(t("admin.smartAlerts.compareOs", { date: d.branch.osBase }));
    if (!d.officer) parts.push(t("admin.smartAlerts.noOfficerSnapshot"));
    el.compare.textContent = parts.join(" · ");

    el.kpiBranch.textContent = branch.length;
    el.kpiOfficer.textContent = officer.length;
    el.kpiRecipients.textContent = recipients.length;

    el.alertsWrap.hidden = all.length === 0;
    el.recipientsWrap.hidden = preview.length === 0;
    el.empty.hidden = all.length > 0;

    el.alertsBody.innerHTML = all.map((a) => `
      <tr>
        <td class="sa-who">${whoLabel(a)}</td>
        <td>${ruleLabel(a)}</td>
        <td class="sa-change sa-change-${a.kind}">${changeLabel(a)}</td>
        <td class="sa-values">${valuesLabel(a)}</td>
      </tr>`).join("");

    el.recipients.innerHTML = preview.map((p, i) => {
      const r = recipients[i] || {};
      const lines = p.lines || [];
      return `
      <details class="sa-recipient"${i === 0 ? " open" : ""}>
        <summary>
          <span class="adm-ico ${r.targetType === "role" ? "adm-ico-users" : "adm-ico-bell"}" aria-hidden="true"></span>
          <span class="sa-recipient-name">${esc(recipientLabel(p.to))}</span>
          <span class="sa-count">${lines.length}</span>
        </summary>
        <div class="sa-message">
          <div class="sa-message-title">ចំណុចត្រូវយកចិត្តទុកដាក់ (${lines.length}) — ${esc(data.date)}</div>
          ${lines.slice(0, 8).map((l) => `<div class="sa-line">• ${esc(l)}</div>`).join("")}
          ${lines.length > 8 ? `<div class="sa-line sa-more">${esc(t("admin.smartAlerts.moreLines", { n: lines.length - 8 }))}</div>` : ""}
        </div>
      </details>`;
    }).join("");
  }

  async function runPreview() {
    saButtonLoading(el.btnPreview, true);
    const dateKey = currentDateKey();
    try {
      const body = { dryRun: true };
      if (dateKey) body.date = dateKey;
      const data = await api("/api/admin/smart-alerts/run", { method: "POST", body: JSON.stringify(body) });
      lastPreview = {
        date: dateKey,
        resolvedDate: data.date,
        total: (data.recipients || []).length,
        alerts: (data.branchAlerts || []).length + (data.officerAlerts || []).length
      };
      renderResult(data);
    } catch (e) {
      if (e.message === "unauthorized") return;
      lastPreview = null;
      el.result.hidden = true;
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.previewFailed"), "error");
    } finally {
      saButtonLoading(el.btnPreview, false);
      refreshButtons();
    }
  }

  async function sendNow() {
    if (isDirty()) return AdminUI.toast(t("admin.smartAlerts.saveFirst"), "error");
    if (!lastPreview || lastPreview.date !== currentDateKey()) return AdminUI.toast(t("admin.smartAlerts.previewFirst"), "error");

    const ok = await AdminUI.confirm({
      title: t("admin.smartAlerts.sendConfirmTitle"),
      message: t("admin.smartAlerts.sendConfirmMessage", { alerts: lastPreview.alerts, recipients: lastPreview.total, date: lastPreview.resolvedDate }),
      confirmLabel: t("admin.smartAlerts.sendNow")
    });
    if (!ok) return;

    el.btnSend.disabled = true;
    try {
      const body = { dryRun: false, date: lastPreview.resolvedDate };
      const data = await api("/api/admin/smart-alerts/run", { method: "POST", body: JSON.stringify(body) });
      AdminUI.toast(
        data.sent > 0
          ? t("admin.smartAlerts.sent", { n: data.sent })
          : t("admin.smartAlerts.alreadySent"),
        data.sent > 0 ? "success" : "info"
      );
    } catch (e) {
      if (e.message === "unauthorized") return;
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.sendFailed"), "error");
    } finally {
      refreshButtons();
    }
  }

  el.btnPreview.addEventListener("click", runPreview);
  el.btnSend.addEventListener("click", sendNow);
  el.date.addEventListener("change", refreshButtons);

  loadSettings();

  // ---------- CM Pro AI default comparison ----------
  const cmp = {
    radios: [...document.querySelectorAll('input[name="saCompare"]')],
    date: document.getElementById("saCompareDate"),
    save: document.getElementById("saBtnSaveCompare")
  };
  let savedCompare = null;

  function readCompare() {
    const mode = (cmp.radios.find((r) => r.checked) || {}).value || "prev";
    return { mode, date: mode === "date" ? cmp.date.value || null : null };
  }

  function refreshCompare() {
    const c = readCompare();
    cmp.date.disabled = c.mode !== "date";
    const valid = c.mode !== "date" || !!c.date;
    const dirty = !savedCompare || savedCompare.mode !== c.mode || (savedCompare.date || null) !== c.date;
    cmp.save.disabled = !valid || !dirty;
  }

  function fillCompare(c) {
    cmp.radios.forEach((r) => { r.checked = r.value === c.mode; });
    cmp.date.value = c.date || "";
    refreshCompare();
  }

  async function loadCompare() {
    try {
      const data = await api("/api/admin/assistant/settings");
      savedCompare = data.compareDefault;
      fillCompare(savedCompare);
    } catch (e) {
      if (e.message === "unauthorized") return;
      AdminUI.toast(t("admin.smartAlerts.loadFailed"), "error");
    }
  }

  cmp.radios.forEach((r) => r.addEventListener("change", refreshCompare));
  cmp.date.addEventListener("input", () => {
    if (cmp.date.value) cmp.radios.forEach((r) => { r.checked = r.value === "date"; });
    refreshCompare();
  });
  cmp.save.addEventListener("click", async () => {
    cmp.save.disabled = true;
    try {
      const data = await api("/api/admin/assistant/settings", {
        method: "PUT",
        body: JSON.stringify({ compareDefault: readCompare() })
      });
      savedCompare = data.compareDefault;
      fillCompare(savedCompare);
      AdminUI.toast(t("admin.smartAlerts.compareSaved"), "success");
    } catch (e) {
      if (e.message === "unauthorized") return;
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
      refreshCompare();
    }
  });

  loadCompare();

  // ---------- Management Alerts (Portfolio Intelligence) ----------
  // Ratios are stored as fractions (0.001 = 0.10 point) and edited in
  // percentage points.
  const MA = {
    nplRatioRisePts: { el: document.getElementById("maNplRise"), pts: true },
    parRisePts: { el: document.getElementById("maParRise"), pts: true },
    branchNplMultiple: { el: document.getElementById("maBranchMultiple"), pts: false },
    branchNplMinGapPts: { el: document.getElementById("maBranchGap"), pts: true },
    staleBusinessDays: { el: document.getElementById("maStale"), pts: false }
  };
  const maSave = document.getElementById("maBtnSave");
  let maSaved = null;
  let maDefaults = null;

  const round4 = (n) => Math.round(n * 10000) / 10000;
  function fillMa(rules) {
    for (const [k, f] of Object.entries(MA)) f.el.value = f.pts ? round4(rules[k] * 100) : rules[k];
    refreshMa();
  }
  function readMa() {
    const out = {};
    for (const [k, f] of Object.entries(MA)) {
      const v = Number(f.el.value);
      out[k] = f.el.value === "" || !Number.isFinite(v) ? null : (f.pts ? round4(v / 100) : v);
    }
    return out;
  }
  function refreshMa() {
    const cur = readMa();
    const valid = Object.values(cur).every((v) => v !== null && v >= 0);
    const dirty = !maSaved || Object.keys(MA).some((k) => cur[k] !== maSaved[k]);
    maSave.disabled = !valid || !dirty;
  }

  async function loadMa() {
    try {
      const data = await api("/api/admin/credit-intelligence/alert-rules");
      maSaved = data.rules;
      maDefaults = data.defaults;
      fillMa(maSaved);
    } catch (e) {
      if (e.message === "unauthorized") return;
      AdminUI.toast(t("admin.smartAlerts.loadFailed"), "error");
    }
  }

  Object.values(MA).forEach((f) => f.el.addEventListener("input", refreshMa));
  // the shared − / + steppers set the value, then the click bubbles here
  document.getElementById("maCard").addEventListener("click", (e) => {
    if (e.target.closest(".sa-step")) refreshMa();
  });
  document.getElementById("maBtnDefaults").addEventListener("click", () => {
    if (maDefaults) fillMa(maDefaults);
  });
  maSave.addEventListener("click", async () => {
    maSave.disabled = true;
    try {
      const data = await api("/api/admin/credit-intelligence/alert-rules", {
        method: "PUT",
        body: JSON.stringify({ rules: readMa() })
      });
      maSaved = data.rules;
      fillMa(maSaved);
      AdminUI.toast(t("admin.mgmtAlerts.saved"), "success");
    } catch (e) {
      if (e.message === "unauthorized") return;
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
      refreshMa();
    }
  });

  loadMa();
})();

/* ---------- Officer Reminders (09:00 / 15:00) ----------
   GET/PUT /api/admin/officer-reminders/settings (on / off) and
   POST /api/admin/officer-reminders/run (preview, or send now —
   once per day per recipient on the server). */
(function () {
  if (!window.CMAdmin) return;

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const el = {
    toggle: $("orToggle"), lastRun: $("orLastRun"),
    preview: $("orBtnPreview"), send: $("orBtnSend"),
    result: $("orResult"), body: $("orBody"), tableWrap: $("orTableWrap"),
    recipients: $("orRecipients"), recipientsTitle: $("orRecipientsTitle"), empty: $("orEmpty"),
    kOfficers: $("orKpiOfficers"), kUnfilled: $("orKpiUnfilled"), kExpired: $("orKpiExpired"), kOutArea: $("orKpiOutArea")
  };
  if (!el.toggle) return;

  let enabled = false;
  let previewCount = 0;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  async function api(path, opts = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${window.CMAdmin.token}`, "Content-Type": "application/json", ...(opts.headers || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const err = new Error(data.message || `HTTP ${res.status}`);
      err.serverMessage = data.message;
      throw err;
    }
    return data;
  }

  function setToggle(on) {
    enabled = on;
    el.toggle.classList.toggle("adm-toggle-on", on);
    el.toggle.setAttribute("aria-checked", on ? "true" : "false");
  }

  function renderLastRun(v) {
    // "2026-12-13:daily" -> "2026-12-13"; older "2026-10-19:09" -> "2026-10-19 9:00"
    const m = String(v || "").match(/^(\d{4}-\d{2}-\d{2}):(\w+)$/);
    const slot = m && (m[2] === "09" ? " 9:00" : m[2] === "15" ? " 15:00" : "");
    el.lastRun.textContent = m
      ? t("admin.officerReminders.lastRun", { when: m[1] + slot })
      : t("admin.officerReminders.neverRun");
  }

  const sendTime = saSendTime({
    row: $("orTimeRow"), input: $("orTime"),
    save: async (patch) => (await api("/api/admin/officer-reminders/settings", { method: "PUT", body: JSON.stringify({ settings: patch }) })).settings
  });

  async function load() {
    try {
      const data = await api("/api/admin/officer-reminders/settings");
      setToggle(!!(data.settings && data.settings.enabled));
      sendTime.set(data.settings);
      renderLastRun(data.lastRun);
      if (data.workDay === false) el.lastRun.textContent += " · " + t("admin.officerReminders.offDay");
    } catch (e) {
      AdminUI.toast(t("admin.smartAlerts.loadFailed"), "error");
    }
  }

  async function flip() {
    const next = !enabled;
    setToggle(next);
    try {
      await api("/api/admin/officer-reminders/settings", { method: "PUT", body: JSON.stringify({ settings: { enabled: next } }) });
      AdminUI.toast(t(next ? "admin.officerReminders.on" : "admin.officerReminders.off"), "success");
    } catch (e) {
      setToggle(!next);
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
    }
  }

  function recipientLabel(key) {
    return key === "role:admin" ? t("admin.smartAlerts.toAdmins") : key.replace(/^user:/, "");
  }

  function render(data) {
    const list = data.reminders || [];
    const preview = data.preview || [];
    const sum = (k) => list.reduce((a, r) => a + (r[k] || 0), 0);
    el.result.hidden = false;
    el.kOfficers.textContent = list.length;
    el.kUnfilled.textContent = sum("unfilled");
    el.kExpired.textContent = sum("expired");
    el.kOutArea.textContent = sum("outArea");
    el.tableWrap.hidden = el.recipientsTitle.hidden = el.recipients.hidden = !list.length;
    el.empty.hidden = list.length > 0;
    const cell = (n) => `<td class="or-n${n ? " or-hot" : ""}">${n || "–"}</td>`;
    el.body.innerHTML = list.map((r) => `
      <tr>
        <td class="sa-who"><b>${esc(r.name || r.id)}</b><span class="sa-who-sub">${esc(r.id)} · ${esc(r.branch)}</span></td>
        ${cell(r.unfilled)}${cell(r.expired)}${cell(r.outArea)}
      </tr>`).join("");
    el.recipients.innerHTML = preview.map((p, i) => `
      <details class="sa-recipient"${i === 0 ? " open" : ""}>
        <summary>
          <span class="adm-ico ${p.to === "role:admin" ? "adm-ico-users" : "adm-ico-bell"}" aria-hidden="true"></span>
          <span class="sa-recipient-name">${esc(recipientLabel(p.to))}</span>
          <span class="sa-count">${p.lines.length}</span>
        </summary>
        <div class="sa-message">
          ${p.lines.slice(0, 10).map((l) => `<div class="sa-line">${p.lines.length > 1 ? "• " : ""}${esc(l)}</div>`).join("")}
          ${p.lines.length > 10 ? `<div class="sa-line sa-more">${esc(t("admin.smartAlerts.moreLines", { n: p.lines.length - 10 }))}</div>` : ""}
        </div>
      </details>`).join("");
  }

  async function runPreview() {
    saButtonLoading(el.preview, true);
    try {
      const data = await api("/api/admin/officer-reminders/run", { method: "POST", body: JSON.stringify({ dryRun: true }) });
      previewCount = (data.recipients || []).length;
      render(data);
    } catch (e) {
      previewCount = 0;
      el.result.hidden = true;
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.previewFailed"), "error");
    } finally {
      saButtonLoading(el.preview, false);
      el.send.disabled = previewCount === 0;
    }
  }

  async function sendNow() {
    const ok = await AdminUI.confirm({
      title: t("admin.officerReminders.sendConfirmTitle"),
      message: t("admin.officerReminders.sendConfirm", { n: previewCount }),
      confirmLabel: t("admin.smartAlerts.sendNow")
    });
    if (!ok) return;
    el.send.disabled = true;
    try {
      const data = await api("/api/admin/officer-reminders/run", { method: "POST", body: JSON.stringify({ dryRun: false }) });
      AdminUI.toast(data.sent > 0 ? t("admin.smartAlerts.sent", { n: data.sent }) : t("admin.smartAlerts.alreadySent"), data.sent > 0 ? "success" : "info");
    } catch (e) {
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.sendFailed"), "error");
    } finally {
      el.send.disabled = previewCount === 0;
    }
  }

  el.toggle.addEventListener("click", flip);
  el.preview.addEventListener("click", runPreview);
  el.send.addEventListener("click", sendNow);
  load();
})();

/* ---------- Loan Completed (after an OS upload, 06/12/2026) ----------
   GET/PUT /api/admin/loan-completed-alert (on / off, the last batch per
   officer and per recipient) and POST .../send (send the last batch again).
   «Compare OS now» (09/12/2026): POST /api/completion/sync runs the OS
   comparison in the background; GET /api/completion/sync-status gives its
   progress and result (the button left the Loan Completed page in #736). */
(function () {
  if (!window.CMAdmin) return;

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const el = {
    toggle: $("lcaToggle"), lastRun: $("lcaLastRun"), preview: $("lcaBtnPreview"), send: $("lcaBtnSend"), compare: $("lcaBtnCompare"),
    result: $("lcaResult"), body: $("lcaBody"), tableWrap: $("lcaTableWrap"),
    recipients: $("lcaRecipients"), recipientsTitle: $("lcaRecipientsTitle"), empty: $("lcaEmpty"),
    kOfficers: $("lcaKpiOfficers"), kLoans: $("lcaKpiLoans"), kPaid: $("lcaKpiPaid"), kPaidValue: $("lcaKpiPaidValue"), kRenew: $("lcaKpiRenew"), kWo: $("lcaKpiWo")
  };
  if (!el.toggle) return;

  let enabled = true;
  let batch = 0;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dmy = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

  async function api(path, opts = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${window.CMAdmin.token}`, "Content-Type": "application/json", ...(opts.headers || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const err = new Error(data.message || `HTTP ${res.status}`);
      err.serverMessage = data.message;
      throw err;
    }
    return data;
  }

  function setToggle(on) {
    enabled = on;
    el.toggle.classList.toggle("adm-toggle-on", on);
    el.toggle.setAttribute("aria-checked", on ? "true" : "false");
  }

  const sendTime = saSendTime({
    row: $("lcaTimeRow"), input: $("lcaTime"), seg: $("lcaWhen"), atValue: "time",
    save: async (patch) => (await api("/api/admin/loan-completed-alert", { method: "PUT", body: JSON.stringify(patch) })).settings
  });

  function renderLast(last) {
    el.lastRun.textContent = last
      ? t("admin.loanCompletedAlert.lastRun", { os: dmy(last.completedOn), sent: last.sent || 0 })
      : t("admin.loanCompletedAlert.neverRun");
  }

  function render(data) {
    const list = data.officers || [];
    const tot = data.totals || {};
    batch = tot.count || 0;
    el.result.hidden = false;
    el.kOfficers.textContent = list.length;
    el.kLoans.textContent = tot.count || 0;
    el.kPaid.textContent = tot.paidOff || 0;
    // Loan Payoff value: last OS (USD) of the paid-off loans ("—" from an older server).
    const usd = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("en-US");
    el.kPaidValue.textContent = tot.paidOffValue == null ? "—" : usd(tot.paidOffValue);
    // Renew: renewed / paid off ("—" from an older server).
    const pct = (a, b) => (b ? ` (${Math.round(a / b * 100)}%)` : "");
    el.kRenew.textContent = tot.renewed == null ? "—" : `${tot.renewed}/${tot.paidOff || 0}${pct(tot.renewed, tot.paidOff)}`;
    el.kWo.textContent = tot.writtenOff || 0;
    el.tableWrap.hidden = el.recipientsTitle.hidden = el.recipients.hidden = !list.length;
    el.empty.hidden = list.length > 0;
    el.body.innerHTML = list.map((r) => `
      <tr>
        <td class="sa-who"><b>${esc(r.name || r.coId || "—")}</b><span class="sa-who-sub">${esc(r.coId)}${r.branch ? " · " + esc(r.branch) : ""}</span></td>
        <td class="or-n or-hot">${r.count}</td>
        <td class="or-n">${r.paidOffValue == null ? "—" : r.paidOffValue ? usd(r.paidOffValue) : "–"}</td>
        <td class="or-n">${r.renewed == null ? "—" : r.paidOff ? `${r.renewed}/${r.paidOff}` : "–"}</td>
        <td class="or-n${r.writtenOff ? " or-hot" : ""}">${r.writtenOff || "–"}</td>
      </tr>`).join("");
    el.recipients.innerHTML = (data.recipients || []).map((p, i) => `
      <details class="sa-recipient"${i === 0 ? " open" : ""}>
        <summary>
          <span class="adm-ico ${p.key === "role:admin" ? "adm-ico-users" : "adm-ico-bell"}" aria-hidden="true"></span>
          <span class="sa-recipient-name">${esc(p.key === "role:admin" ? t("admin.smartAlerts.toAdmins") : p.key.replace(/^user:/, ""))}</span>
          <span class="sa-count">${p.count}</span>
        </summary>
        <div class="sa-message">
          <div class="sa-line"><b>${esc(p.title)}</b></div>
          ${String(p.message || "").split("\n").map((l) => `<div class="sa-line">${esc(l)}</div>`).join("")}
        </div>
      </details>`).join("");
  }

  async function load(show) {
    try {
      const data = await api("/api/admin/loan-completed-alert");
      setToggle(!!(data.settings && data.settings.enabled));
      sendTime.set(data.settings);
      renderLast(data.last);
      if (show) render(data);
      return data;
    } catch (e) {
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.loadFailed"), "error");
      return null;
    }
  }

  async function flip() {
    const next = !enabled;
    setToggle(next);
    try {
      await api("/api/admin/loan-completed-alert", { method: "PUT", body: JSON.stringify({ enabled: next }) });
      AdminUI.toast(t(next ? "admin.loanCompletedAlert.on" : "admin.loanCompletedAlert.off"), "success");
    } catch (e) {
      setToggle(!next);
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
    }
  }

  async function runPreview() {
    if (typeof saButtonLoading === "function") saButtonLoading(el.preview, true);
    try {
      await load(true);
    } finally {
      if (typeof saButtonLoading === "function") saButtonLoading(el.preview, false);
      el.send.disabled = batch === 0;
    }
  }

  async function sendNow() {
    const ok = await AdminUI.confirm({
      title: t("admin.loanCompletedAlert.sendConfirmTitle"),
      message: t("admin.loanCompletedAlert.sendConfirm", { n: batch }),
      confirmLabel: t("admin.smartAlerts.sendNow")
    });
    if (!ok) return;
    el.send.disabled = true;
    try {
      const data = await api("/api/admin/loan-completed-alert/send", { method: "POST", body: "{}" });
      AdminUI.toast(t("admin.smartAlerts.sent", { n: data.sent }), "success");
      load(false);
    } catch (e) {
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.sendFailed"), "error");
    } finally {
      el.send.disabled = batch === 0;
    }
  }

  // ---- Compare OS now ----
  let pollTimer = null;
  const cmpLabel = () => el.compare.querySelector("span[data-i18n]");
  const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  function showProgress(st) {
    el.compare.disabled = true;
    const time = mmss(Date.now() - new Date(st.startedAt || Date.now()).getTime());
    cmpLabel().textContent = st.total && st.phase === "read-os"
      ? t("admin.loanCompletedAlert.compareReading", { read: Number(st.read || 0).toLocaleString(), total: Number(st.total).toLocaleString(), time })
      : t("admin.loanCompletedAlert.comparing", { time });
  }
  function idle() {
    clearTimeout(pollTimer); pollTimer = null;
    el.compare.disabled = false;
    cmpLabel().textContent = t("admin.loanCompletedAlert.compare");
  }
  const failMsg = (reason, msg) => t("admin.loanCompletedAlert.compareFailed", {
    msg: reason === "os-uploading" ? t("admin.loanCompletedAlert.compareUploading") : (msg || reason || "")
  });
  async function syncStatus() {
    const res = await fetch(`${API_BASE}/api/completion/sync-status`, { headers: { Authorization: `Bearer ${window.CMAdmin.token}` } });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }
  // startedAt: the run we wait for (its result is told once).
  function poll(startedAt) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      try {
        const st = await syncStatus();
        if (st.running) { showProgress(st); poll(startedAt); return; }
        idle();
        const r = st.lastResult;
        if (r && (!startedAt || new Date(r.at) >= new Date(startedAt))) {
          if (!r.ok && r.reason !== "up-to-date") AdminUI.toast(failMsg(r.reason, r.error), "error");
          else AdminUI.toast(r.first
            ? t("admin.loanCompletedAlert.compareFirst", { n: Number(r.roster || 0).toLocaleString() })
            : t("admin.loanCompletedAlert.compareDone", { added: Number(r.added || 0).toLocaleString() }), "success");
        }
        load(!el.result.hidden);
      } catch (e) {
        poll(startedAt); // a network blip: keep waiting
      }
    }, 4000);
  }
  async function compareNow() {
    const ok = await AdminUI.confirm({
      title: t("admin.loanCompletedAlert.compareConfirmTitle"),
      message: t("admin.loanCompletedAlert.compareConfirm"),
      confirmLabel: t("admin.loanCompletedAlert.compare")
    });
    if (!ok) return;
    el.compare.disabled = true;
    try {
      const res = await fetch(`${API_BASE}/api/completion/sync`, { method: "POST", headers: { Authorization: `Bearer ${window.CMAdmin.token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) { idle(); AdminUI.toast(failMsg(data.reason, data.message || res.status), "error"); return; }
      showProgress(data);
      poll(data.startedAt);
    } catch (e) {
      idle();
      AdminUI.toast(failMsg("", e.message), "error");
    }
  }
  // A comparison already running (an upload's, or one started before a reload).
  async function resumeIfRunning() {
    try {
      const st = await syncStatus();
      if (st.running) { showProgress(st); poll(st.startedAt); }
    } catch (e) { /* the button stays usable */ }
  }

  el.toggle.addEventListener("click", flip);
  el.preview.addEventListener("click", runPreview);
  el.send.addEventListener("click", sendNow);
  if (el.compare) { el.compare.addEventListener("click", compareNow); resumeIfRunning(); }
  load(false);
})();

/* =====================================================
   Project Completion — before the maturity date (owner, 13/12/2026)
   Every morning at 07:30 the server tells each officer / manager / admin
   their loans maturing within N days (lib/maturity-alert.js). Here: On /
   Off, N (1–30), the last run, today's preview and Send again.
   GET/PUT /api/admin/maturity-alert, POST /api/admin/maturity-alert/send.
   ===================================================== */
(function () {
  if (!window.CMAdmin) return;

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const el = {
    card: $("mtaCard"), toggle: $("mtaToggle"), days: $("mtaDays"), lastRun: $("mtaLastRun"),
    products: $("mtaProducts"), productsRow: $("mtaProductsRow"), classes: $("mtaClasses"), classesRow: $("mtaClassesRow"),
    preview: $("mtaBtnPreview"), send: $("mtaBtnSend"),
    result: $("mtaResult"), body: $("mtaBody"), tableWrap: $("mtaTableWrap"),
    recipients: $("mtaRecipients"), recipientsTitle: $("mtaRecipientsTitle"), empty: $("mtaEmpty"),
    kOfficers: $("mtaKpiOfficers"), kLoans: $("mtaKpiLoans"), kToday: $("mtaKpiToday"), kOs: $("mtaKpiOs")
  };
  if (!el.toggle) return;

  let enabled = true;
  let days = 7;
  let count = 0;
  let last = null;
  // Product Types / Loan Classes picked (none = all) and the choices
  const picked = { products: [], classes: [] };
  let choiceLists = null;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dmy = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
  const usd = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("en-US");
  const clamp = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 30 ? n : null; };

  async function api(path, opts = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${window.CMAdmin.token}`, "Content-Type": "application/json", ...(opts.headers || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const err = new Error(data.message || `HTTP ${res.status}`);
      err.serverMessage = data.message;
      throw err;
    }
    return data;
  }

  function setToggle(on) {
    enabled = on;
    el.toggle.classList.toggle("adm-toggle-on", on);
    el.toggle.setAttribute("aria-checked", on ? "true" : "false");
  }
  function setDays(n) {
    days = n;
    el.days.value = n;
  }

  function renderLast() {
    if (!last || !last.day) { el.lastRun.textContent = t("admin.maturityAlert.neverRun"); return; }
    el.lastRun.textContent = last.disabled
      ? t("admin.maturityAlert.lastRunOff", { day: dmy(last.day) })
      : t("admin.maturityAlert.lastRun", { day: dmy(last.day), n: last.count || 0, sent: last.sent || 0 });
  }

  function render(data) {
    const list = data.officers || [];
    const tot = data.totals || {};
    count = tot.count || 0;
    el.result.hidden = false;
    el.kOfficers.textContent = list.length;
    el.kLoans.textContent = count;
    el.kToday.textContent = tot.today || 0;
    el.kOs.textContent = usd(tot.osUsd);
    el.tableWrap.hidden = el.recipientsTitle.hidden = el.recipients.hidden = !list.length;
    el.empty.hidden = list.length > 0;
    el.empty.textContent = t(data.roster === false ? "admin.maturityAlert.noRoster" : "admin.maturityAlert.none", { days });
    el.body.innerHTML = list.map((r) => `
      <tr>
        <td class="sa-who"><b>${esc(r.name || r.coId || "—")}</b><span class="sa-who-sub">${esc(r.coId)}${r.branch ? " · " + esc(r.branch) : ""}</span></td>
        <td class="or-n or-hot">${r.count}</td>
        <td class="or-n">${usd(r.loanSize)}</td>
        <td class="or-n">${usd(r.osUsd)}</td>
      </tr>`).join("");
    el.recipients.innerHTML = (data.recipients || []).map((p, i) => `
      <details class="sa-recipient"${i === 0 ? " open" : ""}>
        <summary>
          <span class="adm-ico ${p.key === "role:admin" ? "adm-ico-users" : "adm-ico-bell"}" aria-hidden="true"></span>
          <span class="sa-recipient-name">${esc(p.key === "role:admin" ? t("admin.smartAlerts.toAdmins") : p.key.replace(/^user:/, ""))}</span>
          <span class="sa-count">${p.count}</span>
        </summary>
        <div class="sa-message">
          <div class="sa-line"><b>${esc(p.title)}</b></div>
          ${String(p.message || "").split("\n").map((l) => `<div class="sa-line">${esc(l)}</div>`).join("")}
        </div>
      </details>`).join("");
  }

  async function load(show) {
    try {
      const data = await api("/api/admin/maturity-alert");
      setToggle(!!(data.settings && data.settings.enabled));
      setDays((data.settings && data.settings.days) || 7);
      picked.products = (data.settings && data.settings.products) || [];
      picked.classes = (data.settings && data.settings.classes) || [];
      choiceLists = data.choices || null;
      renderPicks();
      sendTime.set(data.settings);
      last = data.last || null;
      renderLast();
      if (show) render(data);
      return data;
    } catch (e) {
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.loadFailed"), "error");
      return null;
    }
  }

  async function save(body) {
    return (await api("/api/admin/maturity-alert", { method: "PUT", body: JSON.stringify(body) })).settings || {};
  }

  async function flip() {
    const next = !enabled;
    setToggle(next);
    try {
      await save({ enabled: next });
      AdminUI.toast(t(next ? "admin.maturityAlert.on" : "admin.maturityAlert.off"), "success");
    } catch (e) {
      setToggle(!next);
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
    }
  }

  // Days: saved a moment after the last change (typing or − / +).
  let daysTimer = null;
  function daysChanged() {
    clearTimeout(daysTimer);
    daysTimer = setTimeout(async () => {
      const n = clamp(el.days.value);
      if (n == null) { el.days.value = days; AdminUI.toast(t("admin.maturityAlert.daysInvalid"), "error"); return; }
      el.days.value = n;
      if (n === days) return;
      const before = days;
      days = n;
      try {
        const s = await save({ days: n });
        setDays(s.days || n);
        AdminUI.toast(t("admin.maturityAlert.daysSaved", { days: s.days || n }), "success");
        if (!el.result.hidden) load(true);
      } catch (e) {
        setDays(before);
        AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
      }
    }, 600);
  }
  el.days.addEventListener("input", daysChanged);

  // ---- Product Type / Loan Class: a small box (what is picked, or All);
  // tap: a list with ticks. Saved a moment after the last tick; none
  // ticked = every one is sent. Hidden with an older server (no choices). ----
  const PICK = {
    products: { btn: $("mtaProductsBtn"), val: $("mtaProductsVal"), pop: $("mtaProductsPop"), list: el.products, row: el.productsRow },
    classes: { btn: $("mtaClassesBtn"), val: $("mtaClassesVal"), pop: $("mtaClassesPop"), list: el.classes, row: el.classesRow }
  };
  const label = (v) => (v === "-" ? t("admin.maturityAlert.none_") : v);
  function renderPick(kind) {
    const p = PICK[kind], on = picked[kind];
    p.row.hidden = !choiceLists;
    if (!choiceLists) return;
    p.val.textContent = on.length ? label(on[0]) + (on.length > 1 ? ` +${on.length - 1}` : "") : t("admin.maturityAlert.allSent");
    p.val.classList.toggle("is-all", !on.length);
    p.btn.title = on.length ? on.map(label).join(", ") : t("admin.maturityAlert.allSent");
    if (p.pop.hidden) return;   // the list is drawn when opened
    p.list.innerHTML = (choiceLists[kind] || []).map((v) => `<label class="sa-pick-item"><input type="checkbox" value="${esc(v)}"${on.includes(v) ? " checked" : ""}><span>${esc(label(v))}</span></label>`).join("");
  }
  function renderPicks() { renderPick("products"); renderPick("classes"); }
  // Phones: the list opens as a sheet from the bottom of the screen (its
  // own scroll, page dimmed behind) so every choice can be reached; on a
  // wide screen it drops down under the box and is scrolled into view.
  const phone = window.matchMedia("(max-width: 520px)");
  let backdrop = null;
  function sheet(on) {
    if (on && !backdrop) {
      backdrop = document.createElement("div");
      backdrop.className = "sa-pick-backdrop";
      document.body.appendChild(backdrop);
    }
    if (backdrop) backdrop.hidden = !on;
    document.body.classList.toggle("sa-pick-sheet-open", on);
  }
  function openPick(kind, open) {
    const p = PICK[kind];
    const show = open ?? p.pop.hidden;
    if (show) Object.keys(PICK).forEach((k) => { if (k !== kind) openPick(k, false); });
    p.pop.hidden = !show;
    p.btn.setAttribute("aria-expanded", String(show));
    if (show) {
      renderPick(kind);
      p.list.scrollTop = 0;
      if (phone.matches) sheet(true);
      else if (p.pop.scrollIntoView) p.pop.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (!Object.values(PICK).some((x) => !x.pop.hidden)) {
      sheet(false);
    }
  }
  const pickTimers = {};
  const pickBefore = {};
  function savePicks(kind) {
    clearTimeout(pickTimers[kind]);
    pickTimers[kind] = setTimeout(async () => {
      const before = pickBefore[kind];
      delete pickBefore[kind];
      try {
        const s = await save({ [kind]: picked[kind] });
        picked[kind] = s[kind] || picked[kind];
        renderPick(kind);
        AdminUI.toast(t(picked[kind].length ? "admin.maturityAlert.picksSaved" : "admin.maturityAlert.picksAll", { n: picked[kind].length }), "success");
        if (!el.result.hidden) load(true);
      } catch (err) {
        picked[kind] = before;
        renderPick(kind);
        AdminUI.toast(err.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
      }
    }, 700);
  }
  function setPicks(kind, next) {
    if (!(kind in pickBefore)) pickBefore[kind] = picked[kind].slice();   // the saved picks
    picked[kind] = next;
    renderPick(kind);
    savePicks(kind);
  }
  Object.entries(PICK).forEach(([kind, p]) => {
    p.btn.addEventListener("click", (e) => { e.stopPropagation(); openPick(kind); });
    p.pop.addEventListener("click", (e) => e.stopPropagation());
    p.list.addEventListener("change", (e) => {
      const c = e.target.closest("input[type=checkbox]");
      if (!c) return;
      const v = c.value, cur = picked[kind];
      setPicks(kind, c.checked ? (cur.includes(v) ? cur : [...cur, v]) : cur.filter((x) => x !== v));
    });
    p.pop.querySelector("[data-pick-all]").addEventListener("click", () => { if (picked[kind].length) setPicks(kind, []); });
    const done = p.pop.querySelector("[data-pick-done]");
    if (done) done.addEventListener("click", () => { openPick(kind, false); p.btn.focus(); });
  });
  document.addEventListener("click", () => Object.keys(PICK).forEach((k) => { if (!PICK[k].pop.hidden) openPick(k, false); }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") Object.keys(PICK).forEach((k) => { if (!PICK[k].pop.hidden) { openPick(k, false); PICK[k].btn.focus(); } }); });

  // ---- Send time: at a time the admin picks (default 07:30), or after
  // the day's first OS upload ----
  const sendTime = saSendTime({
    row: $("mtaWhenRow"), input: $("mtaTime"), seg: $("mtaWhen"), atValue: "morning",
    save: (patch) => save(patch)
  });
  // the shared − / + steppers (min 1) set the value first; 30 is the top
  $("mtaStepper").addEventListener("click", (e) => {
    if (!e.target.closest(".sa-step")) return;
    if (Number(el.days.value) > 30) el.days.value = 30;
    daysChanged();
  });

  async function runPreview() {
    if (typeof saButtonLoading === "function") saButtonLoading(el.preview, true);
    try {
      await load(true);
    } finally {
      if (typeof saButtonLoading === "function") saButtonLoading(el.preview, false);
      el.send.disabled = count === 0;
    }
  }

  async function sendNow() {
    const ok = await AdminUI.confirm({
      title: t("admin.maturityAlert.sendConfirmTitle"),
      message: t("admin.maturityAlert.sendConfirm", { n: count, days }),
      confirmLabel: t("admin.smartAlerts.sendNow")
    });
    if (!ok) return;
    el.send.disabled = true;
    try {
      const data = await api("/api/admin/maturity-alert/send", { method: "POST", body: "{}" });
      AdminUI.toast(t("admin.smartAlerts.sent", { n: data.sent }), "success");
      load(false);
    } catch (e) {
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.sendFailed"), "error");
    } finally {
      el.send.disabled = count === 0;
    }
  }

  el.toggle.addEventListener("click", flip);
  el.preview.addEventListener("click", runPreview);
  el.send.addEventListener("click", sendNow);
  window.addEventListener("cm-language-changed", () => { renderLast(); renderPicks(); });
  load(false);
})();

/* =====================================================
   LGs Loans alert (13/12/2026)
   GET/PUT /api/admin/lgs-alert (on / off, when, time), POST .../send.
   Hidden until the server answers (an older server has no route).
   ===================================================== */
(function () {
  if (!window.CMAdmin) return;

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const el = { card: $("lgaCard"), toggle: $("lgaToggle"), lastRun: $("lgaLastRun"), pending: $("lgaPending"), send: $("lgaBtnSend") };
  if (!el.card) return;

  let enabled = true;
  let last = null;
  let pending = null;

  async function api(path, opts = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${window.CMAdmin.token}`, "Content-Type": "application/json", ...(opts.headers || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const err = new Error(data.message || `HTTP ${res.status}`);
      err.serverMessage = data.message;
      err.status = res.status;
      throw err;
    }
    return data;
  }
  const put = async (patch) => (await api("/api/admin/lgs-alert", { method: "PUT", body: JSON.stringify(patch) })).settings;

  function setToggle(on) {
    enabled = on;
    el.toggle.classList.toggle("adm-toggle-on", on);
    el.toggle.setAttribute("aria-checked", on ? "true" : "false");
  }
  const when = (d) => {
    const x = new Date(d);
    if (isNaN(x)) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}`;
  };
  function renderLast() {
    el.lastRun.textContent = last && last.sentAt
      ? t("admin.lgsAlert.lastRun", { when: when(last.sentAt), title: last.title || "" })
      : t("admin.lgsAlert.neverRun");
    el.pending.hidden = !pending;
    if (pending) el.pending.textContent = t("admin.lgsAlert.pending", { title: pending.title || "", time: sendTime.state.time });
  }

  const sendTime = saSendTime({
    row: $("lgaTimeRow"), input: $("lgaTime"), seg: $("lgaWhen"), atValue: "time",
    save: async (patch) => { const s = await put(patch); setTimeout(renderLast); return s; }
  });

  async function load() {
    try {
      const data = await api("/api/admin/lgs-alert");
      el.card.classList.remove("sa-needs-server");
      setToggle(!!(data.settings && data.settings.enabled));
      sendTime.set(data.settings);
      last = data.last || null;
      pending = data.pending || null;
      renderLast();
    } catch (e) {
      // 404: an older server without the LGs settings — keep the card hidden.
      if (e.status !== 404) AdminUI.toast(e.serverMessage || t("admin.smartAlerts.loadFailed"), "error");
    }
  }

  async function flip() {
    const next = !enabled;
    setToggle(next);
    try {
      await put({ enabled: next });
      AdminUI.toast(t(next ? "admin.lgsAlert.on" : "admin.lgsAlert.off"), "success");
    } catch (e) {
      setToggle(!next);
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.saveFailed"), "error");
    }
  }

  async function sendNow() {
    const ok = await AdminUI.confirm({
      title: t("admin.lgsAlert.sendConfirmTitle"),
      message: t("admin.lgsAlert.sendConfirm"),
      confirmLabel: t("admin.smartAlerts.sendNow")
    });
    if (!ok) return;
    el.send.disabled = true;
    try {
      const data = await api("/api/admin/lgs-alert/send", { method: "POST", body: "{}" });
      AdminUI.toast(t("admin.smartAlerts.sent", { n: data.sent }), "success");
      load();
    } catch (e) {
      AdminUI.toast(e.serverMessage || t("admin.smartAlerts.sendFailed"), "error");
    } finally {
      el.send.disabled = false;
    }
  }

  el.toggle.addEventListener("click", flip);
  el.send.addEventListener("click", sendNow);
  window.addEventListener("cm-language-changed", renderLast);
  load();
})();
