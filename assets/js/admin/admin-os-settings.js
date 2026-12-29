/* =====================================================
   admin-os-settings.js — Admin → OS Settings
   The Setting Up tables (Excel CreditMonitoring V 8.1.6) that Upload OS
   needs, kept in CM so OS can later be uploaded from CM (owner,
   29/12/2026). Admin only; nothing is stored in the browser.
     GET /api/os-settings              current settings + version
     PUT /api/admin/os-settings        { settings, baseVersion, pin }
   Tables:  branches    MIS code | branch | default CO  (W / T / Y)
            products    code | product type            (E18:F55)
            collaterals code | collateral type         (B25:C35)
   Rules:   blank CO value, CO codes merged into one, branches that take
            Branch-OK from Address column K.
   Cells are only ever written with .value / textContent.
   ===================================================== */
(function () {
  if (!window.CMAdmin) return; // admin-loader.js already redirected away

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const $ = id => document.getElementById(id);
  const toast = (m, type) => (window.AdminUI ? AdminUI.toast(m, type) : null);

  const TABLES = {
    branches: { key: "mis", fields: ["mis", "branch", "defaultCo"], required: ["mis", "branch"], max: 30 },
    products: { key: "code", fields: ["code", "name"], required: ["code", "name"], max: 150 },
    collaterals: { key: "code", fields: ["code", "name"], required: ["code", "name"], max: 50 }
  };
  // Header cells to skip when they are pasted with the data.
  const HEADER_WORDS = new Set(["mis", "t24_sys", "branch", "branch2", "co_respone_gd", "product_p", "product", "t24_type_collateral", "code", "name", "collateral"]);

  let saved = null;   // settings as on the server
  let draft = null;   // what the page shows
  let busy = false;
  let serverErrors = []; // last 400 from the server

  const clone = o => JSON.parse(JSON.stringify(o));
  const clean = v => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  const authHeaders = extra => Object.assign({ Authorization: `Bearer ${window.CMAdmin.token}` }, extra || {});

  function fmtWhen(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const p = n => String(n).padStart(2, "0");
    const k = new Date(d.getTime() + 7 * 3600 * 1000); // Cambodia time
    return `${p(k.getUTCDate())}/${p(k.getUTCMonth() + 1)}/${k.getUTCFullYear()} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
  }

  // ---------- client checks (the server checks again) ----------
  function cellProblem(s) {
    if (s.length > 100) return "tooLong";
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(s)) return "badChar";
    if (/^[=+@]/.test(s) || /^-[^0-9.]/.test(s)) return "formula";
    return "";
  }
  function localErrors(s) {
    const errs = [];
    for (const [name, spec] of Object.entries(TABLES)) {
      const seen = new Map();
      s[name].forEach((r, i) => {
        for (const f of spec.fields) {
          const v = clean(r[f]);
          const p = v ? cellProblem(v) : "";
          if (p) errs.push({ table: name, row: i + 1, field: f, code: p });
        }
        for (const f of spec.required) if (!clean(r[f])) errs.push({ table: name, row: i + 1, field: f, code: "required" });
        const k = clean(r[spec.key]).toLowerCase();
        if (k) {
          if (seen.has(k)) errs.push({ table: name, row: i + 1, field: spec.key, code: "duplicate", firstRow: seen.get(k) });
          else seen.set(k, i + 1);
        }
      });
      if (s[name].length > spec.max) errs.push({ table: name, row: null, field: null, code: "tooMany" });
    }
    for (const f of ["coBlankValue", "coMergeTo", "hubBranch"]) if (!clean(s.rules[f])) errs.push({ table: "rules", row: null, field: f, code: "required" });
    const names = new Set(s.branches.map(b => clean(b.branch)));
    for (const b of s.rules.addressBranches) if (!names.has(b)) errs.push({ table: "rules", row: null, field: "addressBranches", code: "unknownBranch", value: b });
    if (s.rules.coMergeFrom.includes(clean(s.rules.coMergeTo))) errs.push({ table: "rules", row: null, field: "coMergeFrom", code: "mergeIntoSelf" });
    return errs;
  }

  function errorText(e) {
    const where = e.table === "rules"
      ? t("admin.osSettings.rules.title")
      : `${t(`admin.osSettings.${e.table}.title`)}${e.row ? " · " + t("admin.osSettings.rowN", { n: e.row }) : ""}`;
    return `${where}: ${t(`admin.osSettings.err.${e.code}`, { first: e.firstRow || "", value: e.value || "" })}`;
  }

  // ---------- rendering ----------
  function renderTable(name) {
    const spec = TABLES[name];
    const tbody = $(`ossRows-${name}`);
    tbody.replaceChildren();
    draft[name].forEach((row, i) => {
      const tr = document.createElement("tr");
      const num = document.createElement("td");
      num.className = "oss-num";
      num.textContent = String(i + 1);
      tr.appendChild(num);
      for (const f of spec.fields) {
        const td = document.createElement("td");
        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = 100;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.value = row[f] || "";
        input.dataset.table = name;
        input.dataset.row = String(i);
        input.dataset.field = f;
        input.setAttribute("aria-label", `${t(`admin.osSettings.col.${f === "name" ? (name === "products" ? "product" : "collateral") : f}`)} ${i + 1}`);
        td.appendChild(input);
        tr.appendChild(td);
      }
      const act = document.createElement("td");
      act.className = "oss-act";
      const del = document.createElement("button");
      del.type = "button";
      del.className = "adm-icon-btn adm-icon-btn-danger";
      del.title = t("admin.osSettings.deleteRow");
      del.setAttribute("aria-label", t("admin.osSettings.deleteRow"));
      del.dataset.del = name;
      del.dataset.row = String(i);
      const ico = document.createElement("span");
      ico.className = "adm-ico adm-ico-trash";
      del.appendChild(ico);
      act.appendChild(del);
      tr.appendChild(act);
      tbody.appendChild(tr);
    });
    $(`ossEmpty-${name}`).hidden = draft[name].length > 0;
  }

  function renderRules() {
    $("ossRuleBlank").value = draft.rules.coBlankValue || "";
    $("ossRuleFrom").value = (draft.rules.coMergeFrom || []).join(", ");
    $("ossRuleTo").value = draft.rules.coMergeTo || "";
    $("ossRuleHub").value = draft.rules.hubBranch || "";
    $("ossRuleAddrK").value = (draft.rules.addressKBranches || []).join(", ");
    $("ossRuleCoJ").value = (draft.rules.officerJBranches || []).join(", ");
    renderAddressChecks();
  }
  // Branch names hold spaces, so these lists are split on commas only.
  const nameList = v => String(v || "").split(",").map(clean).filter(Boolean);

  function renderAddressChecks() {
    const box = $("ossRuleAddr");
    box.replaceChildren();
    const names = [...new Set(draft.branches.map(b => clean(b.branch)).filter(Boolean))];
    // a name chosen before but no longer in the table stays visible (and is flagged on save)
    for (const n of draft.rules.addressBranches) if (!names.includes(n)) names.push(n);
    if (!names.length) {
      const s = document.createElement("small");
      s.textContent = t("admin.osSettings.rules.noBranches");
      box.appendChild(s);
      return;
    }
    for (const n of names) {
      const lab = document.createElement("label");
      lab.className = "oss-check";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = draft.rules.addressBranches.includes(n);
      cb.dataset.branch = n;
      const sp = document.createElement("span");
      sp.textContent = n;
      lab.append(cb, sp);
      box.appendChild(lab);
    }
  }

  function renderAll() {
    Object.keys(TABLES).forEach(renderTable);
    renderRules();
    refreshState();
  }

  function comparable(s) {
    const out = { rules: {} };
    for (const [name, spec] of Object.entries(TABLES)) out[name] = s[name].map(r => spec.fields.map(f => clean(r[f])));
    out.rules = {
      coBlankValue: clean(s.rules.coBlankValue), coMergeTo: clean(s.rules.coMergeTo),
      coMergeFrom: s.rules.coMergeFrom.map(clean), addressBranches: [...s.rules.addressBranches].sort(),
      hubBranch: clean(s.rules.hubBranch), addressKBranches: (s.rules.addressKBranches || []).map(clean),
      officerJBranches: (s.rules.officerJBranches || []).map(clean)
    };
    return JSON.stringify(out);
  }
  const isDirty = () => saved && draft && comparable(saved) !== comparable(draft);

  function refreshState() {
    const errs = draft ? localErrors(draft) : [];
    document.querySelectorAll(".oss-table input.oss-bad").forEach(i => i.classList.remove("oss-bad"));
    document.querySelectorAll(".oss-rule input.oss-bad").forEach(i => i.classList.remove("oss-bad"));
    const shown = errs.length ? errs : serverErrors;
    for (const e of shown) {
      if (e.table === "rules") {
        const id = { coBlankValue: "ossRuleBlank", coMergeFrom: "ossRuleFrom", coMergeTo: "ossRuleTo", hubBranch: "ossRuleHub", addressKBranches: "ossRuleAddrK", officerJBranches: "ossRuleCoJ" }[e.field];
        if (id) $(id).classList.add("oss-bad");
      } else if (e.row) {
        const inp = document.querySelector(`.oss-table input[data-table="${e.table}"][data-row="${e.row - 1}"][data-field="${e.field}"]`);
        if (inp) inp.classList.add("oss-bad");
      }
    }
    const box = $("ossErrors");
    if (shown.length) {
      box.replaceChildren();
      const ul = document.createElement("ul");
      for (const e of shown.slice(0, 12)) {
        const li = document.createElement("li");
        li.textContent = errorText(e);
        ul.appendChild(li);
      }
      if (shown.length > 12) {
        const li = document.createElement("li");
        li.textContent = t("admin.osSettings.moreErrors", { n: shown.length - 12 });
        ul.appendChild(li);
      }
      box.appendChild(ul);
      box.hidden = false;
    } else {
      box.hidden = true;
    }
    const dirty = isDirty();
    $("ossDirty").hidden = !dirty;
    $("ossBtnSave").disabled = busy || !dirty || errs.length > 0;
  }

  function renderStatus() {
    const line = $("ossStatusLine");
    const sub = $("ossStatusSub");
    if (!saved) return;
    if (!saved.version) {
      line.textContent = t("admin.osSettings.neverSaved");
      sub.textContent = t("admin.osSettings.neverSavedSub");
    } else {
      line.textContent = t("admin.osSettings.savedLine", { v: saved.version, by: saved.updatedBy || "—", when: fmtWhen(saved.updatedAt) });
      sub.textContent = t("admin.osSettings.counts", { b: saved.branches.length, p: saved.products.length, c: saved.collaterals.length });
    }
  }

  // ---------- load / save ----------
  async function load() {
    busy = true;
    $("ossStatusLine").textContent = t("admin.osSettings.loading");
    try {
      const r = await fetch(`${API_BASE}/api/os-settings`, { headers: authHeaders(), cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.message || `HTTP ${r.status}`);
      saved = normalize(j.settings);
      draft = clone(saved);
      serverErrors = [];
      renderStatus();
      renderAll();
    } catch (e) {
      $("ossStatusLine").textContent = t("admin.osSettings.loadFailed");
      $("ossStatusSub").textContent = String(e.message || e);
    } finally {
      busy = false;
      refreshState();
    }
  }

  function normalize(s) {
    const out = { version: Number(s && s.version) || 0, updatedBy: (s && s.updatedBy) || "", updatedAt: (s && s.updatedAt) || null, rules: {} };
    for (const [name, spec] of Object.entries(TABLES)) {
      out[name] = (Array.isArray(s && s[name]) ? s[name] : []).map(r => Object.fromEntries(spec.fields.map(f => [f, clean(r && r[f])])));
    }
    const r = (s && s.rules) || {};
    out.rules = {
      coBlankValue: clean(r.coBlankValue), coMergeTo: clean(r.coMergeTo),
      coMergeFrom: Array.isArray(r.coMergeFrom) ? r.coMergeFrom.map(clean).filter(Boolean) : [],
      addressBranches: Array.isArray(r.addressBranches) ? r.addressBranches.map(clean).filter(Boolean) : [],
      hubBranch: clean(r.hubBranch),
      addressKBranches: Array.isArray(r.addressKBranches) ? r.addressKBranches.map(clean).filter(Boolean) : [],
      officerJBranches: Array.isArray(r.officerJBranches) ? r.officerJBranches.map(clean).filter(Boolean) : []
    };
    return out;
  }

  function payload() {
    const s = { rules: {} };
    for (const [name, spec] of Object.entries(TABLES)) s[name] = draft[name].map(r => Object.fromEntries(spec.fields.map(f => [f, clean(r[f])])));
    s.rules = {
      coBlankValue: clean(draft.rules.coBlankValue), coMergeTo: clean(draft.rules.coMergeTo),
      coMergeFrom: draft.rules.coMergeFrom.map(clean).filter(Boolean),
      addressBranches: draft.rules.addressBranches.slice(),
      hubBranch: clean(draft.rules.hubBranch),
      addressKBranches: (draft.rules.addressKBranches || []).map(clean).filter(Boolean),
      officerJBranches: (draft.rules.officerJBranches || []).map(clean).filter(Boolean)
    };
    return s;
  }

  async function save() {
    if (busy || !isDirty() || localErrors(draft).length) return;
    const pin = await AdminUI.prompt({
      title: t("admin.osSettings.pinTitle"),
      message: t("admin.osSettings.pinMessage"),
      label: t("admin.osSettings.pinLabel"),
      inputType: "password",
      confirmLabel: t("admin.osSettings.save")
    });
    if (!pin) return;
    busy = true;
    refreshState();
    try {
      const r = await fetch(`${API_BASE}/api/admin/os-settings`, {
        method: "PUT",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ settings: payload(), baseVersion: saved.version, pin })
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        saved = normalize(j.settings);
        draft = clone(saved);
        serverErrors = [];
        renderStatus();
        renderAll();
        toast(t("admin.osSettings.savedToast"), "success");
        return;
      }
      if (r.status === 401 && j.code === "badPin") toast(t("admin.osSettings.badPin", { n: j.attemptsRemaining ?? "" }), "error");
      else if (r.status === 423) toast(t("admin.osSettings.pinLocked"), "error");
      else if (r.status === 400 && j.code === "noPin") toast(t("admin.osSettings.noPin"), "error");
      else if (r.status === 409) toast(t("admin.osSettings.stale"), "error");
      else if (r.status === 400 && Array.isArray(j.errors)) { serverErrors = j.errors; toast(t("admin.osSettings.invalid"), "error"); }
      else toast(t("admin.osSettings.saveFailed", { msg: j.message || `HTTP ${r.status}` }), "error");
    } catch (e) {
      toast(t("admin.osSettings.saveFailed", { msg: String(e.message || e) }), "error");
    } finally {
      busy = false;
      refreshState();
    }
  }

  // ---------- paste from Excel ----------
  // Excel copies cells as tab-separated lines; a cell holding a line break
  // or a quote is wrapped in quotes.
  function parseTsv(text) {
    const rows = [];
    let row = [];
    let cur = "";
    let q = false;
    const s = String(text || "").replace(/\r\n?/g, "\n");
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"' && cur === "") q = true;
      else if (c === "\t") { row.push(cur); cur = ""; }
      else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
      else cur += c;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.map(r => r.map(clean));
  }

  // Map pasted rows to table rows. Branches accept 3 columns
  // (MIS | branch | default CO) or Excel T:Y (branch, T24, Click Loan,
  // MIS, Level, CO_Respone_GD).
  function mapPaste(name, cells) {
    const out = [];
    let skipped = 0;
    let layout = "";
    for (const r of cells) {
      if (!r.some(Boolean)) continue;
      if (name === "branches") {
        let row;
        if (r.length >= 6) { layout = "T:Y"; row = { mis: r[3], branch: r[0], defaultCo: r[5] }; }
        else { layout = layout || "3"; row = { mis: r[0] || "", branch: r[1] || "", defaultCo: r[2] || "" }; }
        if (HEADER_WORDS.has(row.mis.toLowerCase())) { skipped++; continue; } // the header row
        if (!row.mis) { skipped++; continue; } // Excel rows with no MIS code are never looked up
        out.push(row);
      } else {
        if (!r[0] && !r[1]) continue;
        if (HEADER_WORDS.has((r[0] || "").toLowerCase())) { skipped++; continue; } // the header row
        out.push({ code: r[0] || "", name: r[1] || "" });
      }
    }
    return { rows: out, skipped, layout };
  }

  function openPaste(name) {
    const body = document.createElement("div");
    body.className = "oss-paste";
    const p = document.createElement("p");
    p.className = "oss-hint";
    p.textContent = t(`admin.osSettings.${name}.pasteHint`);
    const ta = document.createElement("textarea");
    ta.className = "oss-paste-input";
    ta.rows = 8;
    ta.spellcheck = false;
    ta.setAttribute("aria-label", t("admin.osSettings.pasteBtn"));
    ta.placeholder = t("admin.osSettings.pastePlaceholder");
    const info = document.createElement("p");
    info.className = "oss-paste-info";
    const wrap = document.createElement("div");
    wrap.className = "oss-table-scroll oss-paste-preview";
    const footer = document.createElement("div");
    footer.className = "adm-modal-footer";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "adm-btn";
    cancel.textContent = t("admin.ui.cancel");
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "adm-btn adm-btn-primary";
    apply.textContent = t("admin.osSettings.pasteReplace");
    apply.disabled = true;
    footer.append(cancel, apply);
    body.append(p, ta, info, wrap, footer);

    let mapped = { rows: [] };
    const preview = () => {
      mapped = mapPaste(name, parseTsv(ta.value));
      info.textContent = ta.value.trim()
        ? t("admin.osSettings.pasteCount", { n: mapped.rows.length, s: mapped.skipped, now: draft[name].length })
        : "";
      wrap.replaceChildren();
      if (mapped.rows.length) {
        const table = document.createElement("table");
        table.className = "adm-table oss-table";
        const fields = TABLES[name].fields;
        const thr = document.createElement("tr");
        for (const f of ["#", ...fields]) {
          const th = document.createElement("th");
          th.textContent = f === "#" ? "#" : t(`admin.osSettings.col.${f === "name" ? (name === "products" ? "product" : "collateral") : f}`);
          thr.appendChild(th);
        }
        const thead = document.createElement("thead");
        thead.appendChild(thr);
        const tb = document.createElement("tbody");
        mapped.rows.slice(0, 60).forEach((r, i) => {
          const tr = document.createElement("tr");
          const n = document.createElement("td");
          n.textContent = String(i + 1);
          tr.appendChild(n);
          for (const f of fields) {
            const td = document.createElement("td");
            td.textContent = r[f];
            tr.appendChild(td);
          }
          tb.appendChild(tr);
        });
        table.append(thead, tb);
        wrap.appendChild(table);
      }
      apply.disabled = mapped.rows.length === 0 || mapped.rows.length > TABLES[name].max;
    };
    ta.addEventListener("input", preview);

    AdminUI.openModal({ title: `${t("admin.osSettings.pasteBtn")} — ${t(`admin.osSettings.${name}.title`)}`, bodyNode: body, wide: true, onClose: () => { ta.value = ""; } });
    const close = () => AdminUI.closeModal(null);
    cancel.addEventListener("click", close);
    apply.addEventListener("click", () => {
      draft[name] = mapped.rows;
      ta.value = ""; // do not keep the pasted text around
      serverErrors = [];
      renderAll();
      close();
    });
    setTimeout(() => ta.focus(), 50);
  }

  // ---------- events ----------
  document.addEventListener("input", e => {
    const el = e.target;
    if (!draft || !(el instanceof HTMLInputElement)) return;
    if (el.dataset.table && el.dataset.field) {
      const row = draft[el.dataset.table][Number(el.dataset.row)];
      if (row) row[el.dataset.field] = el.value;
      if (el.dataset.table === "branches" && el.dataset.field === "branch") renderAddressChecks();
    } else if (el.id === "ossRuleBlank") draft.rules.coBlankValue = el.value;
    else if (el.id === "ossRuleTo") draft.rules.coMergeTo = el.value;
    else if (el.id === "ossRuleFrom") draft.rules.coMergeFrom = el.value.split(/[,\s]+/).map(clean).filter(Boolean);
    else if (el.id === "ossRuleHub") draft.rules.hubBranch = el.value;
    else if (el.id === "ossRuleAddrK") draft.rules.addressKBranches = nameList(el.value);
    else if (el.id === "ossRuleCoJ") draft.rules.officerJBranches = nameList(el.value);
    else return;
    serverErrors = [];
    refreshState();
  });

  document.addEventListener("change", e => {
    const el = e.target;
    if (!draft || !(el instanceof HTMLInputElement) || !el.dataset.branch) return;
    const n = el.dataset.branch;
    const list = draft.rules.addressBranches.filter(x => x !== n);
    if (el.checked) list.push(n);
    draft.rules.addressBranches = list;
    serverErrors = [];
    refreshState();
  });

  document.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || !draft) return;
    if (b.dataset.del) {
      draft[b.dataset.del].splice(Number(b.dataset.row), 1);
      serverErrors = [];
      renderTable(b.dataset.del);
      if (b.dataset.del === "branches") renderAddressChecks();
      refreshState();
    } else if (b.dataset.ossAdd) {
      const name = b.dataset.ossAdd;
      if (draft[name].length >= TABLES[name].max) { toast(t("admin.osSettings.err.tooMany"), "error"); return; }
      draft[name].push(Object.fromEntries(TABLES[name].fields.map(f => [f, ""])));
      renderTable(name);
      refreshState();
      const inputs = document.querySelectorAll(`#ossRows-${name} input`);
      inputs[inputs.length - TABLES[name].fields.length]?.focus();
    } else if (b.dataset.ossPaste) {
      openPaste(b.dataset.ossPaste);
    }
  });

  $("ossBtnSave").addEventListener("click", save);
  $("ossBtnReload").addEventListener("click", async () => {
    if (isDirty()) {
      const ok = await AdminUI.confirm({ title: t("admin.osSettings.reloadTitle"), message: t("admin.osSettings.reloadMessage"), danger: true });
      if (!ok) return;
    }
    load();
  });
  window.addEventListener("beforeunload", e => {
    if (isDirty()) { e.preventDefault(); e.returnValue = ""; }
  });

  load();
})();
