// ========================================
// Daily Arrears — what a tapped loan can do
// Tap a loan (card, table row, or an LD inside a CIF group): one sheet
// with the loan's details (CO Response, product, occupation, ministry
// too) and its Reason Arrear form, saved as on Work to complete
// (18/12/2026; it used to offer Reason Arrear / Account Blocking).
// Long press starts multi-select: the bar docked at the bottom opens the
// same sheet on the first picked loan, ‹ › walking only the picked ones.
// (19/12/2026: its Account Blocking button and totals went; the top
// Account Blocking link stays.)
// Uses arrears.js globals: currentRows, allRows, tbodyArrears,
// arrCifTable, applyPendingReasonsToRows, renderTable.
// ========================================

(function () {
    const tr = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const ACT_CLASS = { "Block": "block", "Unblock": "unblock", "Update": "update", "Update&Unblock": "updunblock" };
    const BLOCK_ROLES = ["admin"];
    const ROW_SEL = "#tbodyArrears tr[data-index], tr.arr-cif-ld[data-index]";

    // The signed-in user sits in localStorage ("stay signed in") or
    // sessionStorage. The server has the final say (canEdit on the
    // Account Blocking list); the role is only the guess until it answers.
    function role() {
        try { return String(JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").role || "").toLowerCase(); }
        catch (e) { return ""; }
    }
    let blockAllowed = null;
    const canBlock = () => (blockAllowed !== null ? blockAllowed : BLOCK_ROLES.includes(role()));
    fetch(`${API.BASE_URL}/api/accblocking/list`, { headers: { Authorization: `Bearer ${API.getToken()}` } })
        .then(res => res.json())
        .then(data => {
            if (data && data.ok) {
                blockAllowed = !!data.canEdit;
                setBlocked(data.rows);
                if (sel) mark();
                paintTopBlockBtn();
            }
        })
        .catch(() => {});

    // The app's toast (toast.js); this page has no global showToast().
    function toast(msg, type, duration) {
        if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type: type || "success", title: msg, message: "", duration: duration || 3000 });
        else if (typeof showToast === "function") showToast(msg, type || "success");
    }

    // ---------- sheets ----------
    const host = document.createElement("div");
    host.innerHTML = `
<div class="arx-dim" id="arxPick" hidden>
  <div class="arx-sheet" role="dialog" aria-modal="true" aria-labelledby="arxPickTitle">
    <div class="arx-info arx-wk">
      <button type="button" class="arx-wk-back" data-arx-close><span class="arx-wk-arrow" aria-hidden="true">←</span> <span data-arx-t="arrears.act.wBack"></span> <span id="arxNavPos"></span></button>
      <div class="arx-card">
        <div class="arx-card-top">
          <div class="arx-card-who"><div class="arx-wk-name" id="arxPickTitle">-</div><div class="arx-wk-sub" id="arxPickSub"></div></div>
          <div class="arx-card-amt" id="arxPickAmt"></div>
        </div>
        <div class="arx-card-tags"><span id="arxPickTags"></span><span class="wk-status-chip" id="arxStatus" hidden></span></div>
        <div class="arx-fold" id="arxFold">
          <span class="arx-fold-sum" id="arxFoldSum"></span>
          <span class="arx-fold-title" data-arx-t="arrears.act.wInfoTitle"></span>
          <button type="button" class="arx-fold-btn" id="arxFoldBtn" aria-controls="arxWkInfo"></button>
        </div>
        <dl class="arx-kv" id="arxWkInfo"></dl>
      </div>
    </div>
    <form class="arx-form" id="arxForm" autocomplete="off" novalidate>
        <div class="reason-group"><label for="arxOccLoan" data-arx-t="arrears.reasonOccLoanLabel"></label><input type="text" id="arxOccLoan" data-part="occupationLoan" placeholder="..."></div>
        <div class="reason-group"><label for="arxOccNow" data-arx-t="arrears.reasonOccNowLabel"></label><input type="text" id="arxOccNow" data-part="occupationNow" placeholder="..."></div>
        <div class="reason-group"><label for="arxPurpose" data-arx-t="arrears.reasonPurposeLabel"></label><input type="text" id="arxPurpose" data-part="purpose" placeholder="..."></div>
        <div class="reason-group"><label for="arxAL" data-arx-t="arrears.reasonPromiseDateLabel"></label><input type="date" id="arxAL"></div>
      <div class="reason-group"><label for="arxReason" data-arx-t="arrears.reasonReasonLabel"></label><textarea id="arxReason" class="reason-text" data-part="reason" placeholder="..."></textarea></div>
      <div class="reason-group"><label for="arxSolution" data-arx-t="arrears.reasonSolutionOnlyLabel"></label><textarea id="arxSolution" class="reason-text" data-part="solution" placeholder="..."></textarea></div>
      <div class="reason-group">
        <label for="arxGps" data-arx-t="arrears.reasonGpsLabel"></label>
        <input type="text" id="arxGps" inputmode="decimal" data-arx-ph="arrears.gpsNotSetPlaceholder">
        <div class="reason-gps-row">
          <button type="button" class="reason-gps-btn" id="arxGpsHere"><span class="ui-ico ui-ico-pin" aria-hidden="true"></span> <span data-arx-t="arrears.gpsCurrentBtn"></span></button>
          <button type="button" class="reason-gps-btn" id="arxGpsPick"><span class="ui-ico ui-ico-map" aria-hidden="true"></span> <span data-arx-t="arrears.gpsPickBtn"></span></button>
          <button type="button" class="reason-gps-btn" id="arxGpsOpen"><span class="ui-ico ui-ico-compass" aria-hidden="true"></span> <span data-arx-t="arrears.gpsViewBtn"></span></button>
        </div>
        <div class="reason-gps-hint" id="arxGpsHint"></div>
      </div>
      <label class="reason-apply-all arx-apply-all" id="arxApplyAllWrap" hidden><input type="checkbox" id="arxApplyAll"> <span id="arxApplyAllText"></span></label>
    </form>
    <div class="arx-foot">
      <button type="button" class="arx-foot-nav" id="arxPrev" aria-label="Previous">‹</button>
      <button type="button" class="arx-foot-save" id="arxFormSave"><span class="arx-btn-text"></span></button>
      <button type="button" class="arx-foot-submit" id="arxSubmit"><span class="arx-btn-text"></span></button>
      <button type="button" class="arx-foot-nav" id="arxNext" aria-label="Next">›</button>
    </div>
  </div>
</div>
<div class="arx-selbar" id="arxSelBar" hidden>
  <span class="arx-seln" id="arxSelN">0</span>
  <span class="arx-selbar-tools">
    <button type="button" class="arx-selbtn arx-selbtn-all" id="arxSelAll"></button>
    <button type="button" class="arx-selbtn" id="arxSelCancel" data-arx-t="common.cancel"></button>
    <button type="button" class="arx-selbtn arx-selbtn-main" id="arxSelReason"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M5 4h10l4 4v12H5z M14 4v5h5 M8 13h8 M8 17h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg><span data-arx-t="arrears.act.reason"></span></button>
  </span>
</div></div>`;
    document.body.append(...host.children);

    function paintText() {
        document.querySelectorAll("[data-arx-t]").forEach(el => { el.textContent = tr(el.dataset.arxT); });
        document.querySelectorAll("[data-arx-ph]").forEach(el => { el.placeholder = tr(el.dataset.arxPh); });
    }
    paintText();
    window.addEventListener("cm-language-changed", () => paintText);

    function openSheet(id) { document.getElementById(id).hidden = false; }
    function closeSheet(id) { document.getElementById(id).hidden = true; }
    // The loan sheet holds a form: closing it with unsaved edits asks first.
    function closePick() {
        if (!document.getElementById("arxPick").hidden && formDirty() && !window.confirm(tr("arrears.act.unsaved"))) return false;
        closeSheet("arxPick");
        pickRow = null;
        return true;
    }
    const pickEl = document.getElementById("arxPick");
    pickEl.addEventListener("click", e => {
        if (e.target === pickEl || e.target.closest("[data-arx-close]")) closePick();
    });
    document.addEventListener("keydown", e => {
        if (e.key !== "Escape") return;
        if (document.getElementById("mapBackdrop")?.classList.contains("show")) return;   // Esc closes the map first
        closePick();
    });

    // ---------- tap: pick Reason Arrear or Account Blocking ----------
    let pickRow = null;
    let pickNav = null;

    function tap(row, navRows) {
        if (sel) { toggle(currentRows.indexOf(row)); return; }
        if (row === pickRow && !document.getElementById("arxPick").hidden) return;
        if (pickRow && !closePick()) return;   // unsaved edits on another loan: kept unless the person says drop them
        pickNav = navRows || null;
        openRow(row);
    }
    function openRow(row) {
        pickRow = row;
        paintPick(row);
        fillForm(row);
        openSheet("arxPick");
        document.querySelector("#arxPick .arx-sheet").scrollTop = 0;
    }

    // ---------- the loan's details, as on Work to complete ----------
    const amount = v => (typeof arrFormatAmount === "function" ? arrFormatAmount(v) : String(v ?? "-"));
    const phoneOf = v => (typeof formatPhone === "function" ? formatPhone(v) : String(v || "").trim());
    // Loan class colour, the same scale as Work to complete.
    const classCss = v => ({ normal: "normal", specialmention: "sm", substandard: "ss", doubtful: "doubtful", loss: "loss" }[String(v || "").trim().toLowerCase().replace(/[\s-]+/g, "")] || "");
    const clean = v => { const t = String(v ?? "").trim(); return t && t !== "-" ? t : ""; };
    function kvRow(label, value, html) {
        return clean(value) ? `<dt>${esc(label)}</dt><dd>${html || esc(clean(value))}</dd>` : "";
    }

    // The details fold under one line (phone · officer response); open or
    // closed is remembered on this device for the next loan.
    const FOLD_KEY = "arx_details_open";
    const foldOpen = () => { try { return localStorage.getItem(FOLD_KEY) === "1"; } catch (e) { return false; } };
    function setFold(open) {
        const info = document.getElementById("arxWkInfo");
        info.classList.toggle("arx-kv-closed", !open);
        document.getElementById("arxFold").classList.toggle("arx-fold-open", open);
        const btn = document.getElementById("arxFoldBtn");
        btn.textContent = `${tr(open ? "arrears.act.wLess" : "arrears.act.wMore")} ${open ? "▴" : "▾"}`;
        btn.setAttribute("aria-expanded", String(open));
    }
    document.getElementById("arxFoldBtn").addEventListener("click", () => {
        const open = !foldOpen();
        try { localStorage.setItem(FOLD_KEY, open ? "1" : "0"); } catch (e) {}
        setFold(open);
    });

    // One card: the loan's header and its details as label–value rows.
    function paintPick(row) {
        document.getElementById("arxPickTitle").textContent = row.customer || "-";
        const day = parseInt(row.day, 10);
        const cc = classCss(row.class);
        document.getElementById("arxPickSub").textContent =
            `${row.loanNumber || row.concate || ""}${row.cif ? ` · CIF ${row.cif}` : ""}`;
        const arr = clean(row.arreas);
        document.getElementById("arxPickAmt").innerHTML = arr
            ? `<b${/\d/.test(arr) ? "" : ' class="arx-card-amt-text"'}>${esc(amount(arr))}</b><small>Arrears${row.ccy ? ` ${esc(row.ccy)}` : ""}</small>` : "";
        document.getElementById("arxPickTags").innerHTML =
            (Number.isFinite(day) ? `<span class="arr-day-badge">${esc(day.toLocaleString())} <small>${esc(tr("arrears.act.d.dayShort"))}</small></span>` : "") +
            (row.class ? `<span class="arx-class${cc ? ` arx-class-${cc}` : ""}">${esc(row.class)}</span>` : "");
        const phone = phoneOf(row.tell);
        const tel = phone ? `<a class="arx-wk-tel" href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">${esc(phone)}</a>` : "";
        const officer = clean(row.coId);
        const info = document.getElementById("arxWkInfo");
        const paint = officerLabel => {
            info.innerHTML =
                kvRow(tr("arrears.act.d.address"), row.location) +
                kvRow(tr("arrears.act.wPhone"), phone, tel) +
                kvRow(tr("arrears.act.d.coCif"), row.cifCoborrower) +
                kvRow(tr("arrears.act.d.occu"), row.occu) +
                kvRow(tr("arrears.act.d.ministry"), row.ministry) +
                kvRow(tr("arrears.act.d.account"), row.accountLoan) +
                kvRow(tr("arrears.act.wProduct"), row.product) +
                kvRow(tr("arrears.act.wOfficer"), officerLabel) +
                kvRow(tr("arrears.act.wOfficerResponse"), row.coResponse);
        };
        paint(officer);
        const sum = document.getElementById("arxFoldSum");
        sum.innerHTML = [tel ? `<span class="arx-fold-tel">📞 ${tel}</span>` : "", clean(row.coResponse) ? esc(clean(row.coResponse)) : ""].filter(Boolean).join(" · ");
        setFold(foldOpen());
        document.getElementById("arxFold").hidden = !info.innerHTML.trim();
        // the officer's List Staff name, as "Name-ID"
        if (officer) submitterLabel(officer).then(label => { if (pickRow === row && label !== officer) paint(label); });
    }

    // ---------- Reason Arrear, in the sheet itself ----------
    // The same fields and the same Save as Master Data > Work to complete:
    // Save writes the local draft (ReasonKit.setPending), "Submit all" on
    // this page (or Work to complete) sends it. Nothing new on the server.
    const fEl = id => document.getElementById(id);
    const partEls = {};
    document.querySelectorAll("#arxForm [data-part]").forEach(el => { partEls[el.dataset.part] = el; });
    const alEl = fEl("arxAL");
    const gpsEl = fEl("arxGps");
    let baseline = null;
    let gpsEdited = false;

    // The row's promise date may still be the upload's own format until a
    // reload overlays it: formatRowDateDMY (arrears.js) reads any of them.
    const dmyToIso = v => { const m = String(typeof formatRowDateDMY === "function" ? formatRowDateDMY(v) : v || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };
    function tidyGps(text) {
        const v = String(text || "").trim();
        const g = ReasonKit.parseGps(v);
        if (!g) return v;
        if (g.kind === "coords") return v.replace(/^[(\[]\s*|\s*[)\]]$/g, "").split(/\s*(?:[,;/，]\s*|\s+)/).join(", ");
        return `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}`;
    }
    function formValues() {
        const v = {};
        ReasonKit.PARTS.forEach(k => { v[k] = partEls[k].value.trim(); });
        v.al = alEl.value ? `${alEl.value}T00:00:00.000Z` : "";
        v.gps = tidyGps(gpsEl.value);
        return v;
    }
    function formDirty() {
        if (!baseline || !pickRow) return false;
        const now = formValues();
        return [...ReasonKit.PARTS, "al", "gps"].some(k => now[k] !== baseline[k]) || gpsEdited;
    }
    function siblingsOf(row) {
        const all = typeof allRows !== "undefined" ? allRows : currentRows;
        return row.cif ? all.filter(r => r.concate && r.cif === row.cif) : [row];
    }
    function setGpsHint(msg, kind) {
        const el = fEl("arxGpsHint");
        el.textContent = msg || "";
        el.className = "reason-gps-hint" + (kind ? " " + kind : "");
    }
    function paintGpsOpen() { fEl("arxGpsOpen").style.display = ReasonKit.parseGps(gpsEl.value) ? "" : "none"; }

    // The five parts as the table shows them (arrears.js setReasonParts
    // splits the saved texts into rOccLoan..rSolution). Not partsOf() on
    // { aj, ak, purpose }: a purpose key makes it read the parts and drop
    // the texts.
    function rowParts(r) {
        if (typeof r.rOccLoan !== "string") return ReasonKit.partsOf({ aj: r.ajReason || "", ak: r.akSolution || "" });
        return { occupationLoan: r.rOccLoan || "", occupationNow: r.rOccNow || "", purpose: r.rPurpose || "", reason: r.rReason || "", solution: r.rSolution || "" };
    }

    function fillForm(row) {
        const pending = row.concate ? ReasonKit.getPending()[row.concate] : null;
        const p = pending ? ReasonKit.partsOf(pending) : rowParts(row);
        ReasonKit.PARTS.forEach(k => { partEls[k].value = p[k] || ""; });
        // A blank purpose takes the product's, as Work to complete does; that
        // counts as a change to save.
        autoFill = false;
        if (!partEls.purpose.value.trim()) {
            partEls.purpose.value = ReasonKit.purposeForProduct(row.product);
            autoFill = !!partEls.purpose.value;
        }
        alEl.value = pending ? String(pending.al || "").slice(0, 10) : dmyToIso(row.alFollowup);
        gpsEl.value = pending ? pending.gps || "" : row.gps || "";
        setGpsHint("", "");
        paintGpsOpen();
        const n = siblingsOf(row).length;
        fEl("arxApplyAllWrap").hidden = n < 2;
        fEl("arxApplyAllText").textContent = tr("arrears.applyAllLd").replace("{n}", n.toLocaleString());
        fEl("arxApplyAll").checked = n > 1 && typeof arrGroupMode !== "undefined" && arrGroupMode === "cif";
        syncDateClear();
        baseline = formValues();
        gpsEdited = false;
        refreshActions();
    }

    // "Last submitted by Name-ID date" under the form, as on Work to complete:
    // the row's User / DateBackUp (the saved record's uploadedBy / uploadedAt).
    let staffP = null;
    function staffNames() {
        if (!staffP) {
            staffP = fetch(`${API.BASE_URL}/api/creditofficer/list`, { headers: { Authorization: `Bearer ${API.getToken()}` } })
                .then(res => res.json())
                .then(data => new Map(((data && data.items) || [])
                    .map(o => [String(o.officerId || "").trim().replace(/^0+(?=.)/, ""), String(o.name || "").trim()])
                    .filter(([id, name]) => id && name)))
                .catch(() => { staffP = null; return new Map(); });
        }
        return staffP;
    }
    // "05210" -> "Meas Vuthy-05210" once List Staff has answered; a name stays as it is.
    const staffLabels = new Map();
    async function submitterLabel(by) {
        const id = String(by || "").trim();
        if (!/^\d+$/.test(id)) return id;
        const name = (await staffNames()).get(id.replace(/^0+(?=.)/, ""));
        return name ? `${name}-${id}` : id;
    }

    // ---------- Save / Submit / ‹ ›, as on Work to complete ----------
    let autoFill = false;
    let busy = false;
    const isPc = () => document.documentElement.classList.contains("cm-shell");
    const navList = () => (pickNav || currentRows).filter(r => r && r.concate);
    function nextRow() {
        const nav = navList();
        const i = nav.indexOf(pickRow);
        if (i < 0) return null;
        // "same reason for every LD of the CIF" ticked: the next CIF
        const allLd = fEl("arxApplyAll").checked && !fEl("arxApplyAllWrap").hidden;
        for (let j = i + 1; j < nav.length; j++) if (!allLd || !pickRow.cif || nav[j].cif !== pickRow.cif) return nav[j];
        return null;
    }
    function reviewSet() {
        try { return new Set(JSON.parse(sessionStorage.getItem("cm_work_review_v1") || "[]")); } catch (e) { return new Set(); }
    }
    function setBtnText(btn, text) { btn.querySelector(".arx-btn-text").textContent = text; }
    function refreshActions() {
        const row = pickRow;
        if (!row) return;
        const save = fEl("arxFormSave"), submit = fEl("arxSubmit");
        const pending = !!(row.concate && ReasonKit.getPending()[row.concate]);
        const changed = formDirty() || autoFill;
        // on the server already: who saved it, or (rows from the upload) any field filled
        const stored = !!(row.user || row.dateBackup) || Object.values(rowParts(row)).some(v => String(v).trim());
        save.disabled = busy || !changed || !row.concate;
        setBtnText(save, !changed && pending ? `✓ ${tr("arrears.act.wSaved")}` : tr("common.save"));
        save.classList.toggle("arx-done", !changed && pending);
        submit.dataset.mode = "submit";
        submit.classList.remove("arx-done");
        if (busy) {
            submit.disabled = true;
            setBtnText(submit, tr("arrears.act.wSubmitting"));
        } else if (changed || pending) {
            submit.disabled = !row.concate;
            setBtnText(submit, tr("arrears.act.wSubmit"));
        } else if (stored) {
            const next = nextRow();
            submit.dataset.mode = next ? "next" : "done";
            submit.disabled = false;
            setBtnText(submit, next ? `${tr("arrears.act.wNext")} ›` : `✓ ${tr("arrears.act.wDone")}`);
            submit.classList.toggle("arx-done", !next);
        } else {
            submit.disabled = true;
            setBtnText(submit, tr("arrears.act.wSubmit"));
        }
        // the loan's stage, under its name
        const chip = fEl("arxStatus");
        let cls, text;
        if (changed) { cls = "unsaved"; text = tr("arrears.act.wStUnsaved"); }
        else if (pending) { cls = "draft"; text = tr("arrears.act.wStDraft"); }
        else if (reviewSet().has(row.concate)) { cls = "review"; text = tr("arrears.act.wStReview"); }
        else if (stored) {
            cls = "done";
            const at = row.dateBackup ? (typeof formatRowDateTime12h === "function" ? formatRowDateTime12h(row.dateBackup) : row.dateBackup) : "";
            const by = String(row.user || "").trim();
            const label = by ? (staffLabels.get(by) || by) : "";
            text = by ? tr("arrears.act.wStSubmittedBy", { by: label, at }).trim() : tr("arrears.act.wStSubmitted", { at }).trim();
            // the staff ID becomes "Name-ID" once List Staff answers
            if (by && !staffLabels.has(by)) submitterLabel(by).then(l => {
                staffLabels.set(by, l);
                if (pickRow === row && l !== by && chip.classList.contains("wk-st-done")) chip.textContent = tr("arrears.act.wStSubmittedBy", { by: l, at }).trim();
            });
        } else { cls = "empty"; text = tr("arrears.act.wStEmpty"); }
        chip.className = `wk-status-chip wk-st-${cls}`;
        chip.textContent = text;
        chip.hidden = false;
        // ‹ ›: the loans on screen (or the CIF's LDs it was opened from)
        const nav = navList();
        const i = nav.indexOf(row);
        fEl("arxNavPos").textContent = i >= 0 ? `· ${(i + 1).toLocaleString()} / ${nav.length.toLocaleString()}` : "";
        fEl("arxPrev").disabled = i <= 0;
        fEl("arxNext").disabled = i < 0 || i >= nav.length - 1;
    }
    function okToLeave() { return !formDirty() || window.confirm(tr("arrears.act.unsaved")); }
    function step(delta) {
        const nav = navList();
        const target = nav[nav.indexOf(pickRow) + delta];
        if (target && okToLeave()) openRow(target);
    }

    // A × inside each field that empties it (as on Work to complete); CSS
    // hides it while the field is empty (the date via syncDateClear).
    function syncDateClear() { alEl.parentElement.classList.toggle("arx-empty", !alEl.value); }
    [...Object.values(partEls), alEl, gpsEl].forEach(field => {
        const wrap = document.createElement("div");
        wrap.className = "arx-clear-wrap";
        field.before(wrap);
        wrap.appendChild(field);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "arx-clear";
        btn.textContent = "×";
        btn.setAttribute("aria-label", tr("arrears.act.wClear"));
        btn.addEventListener("mousedown", e => e.preventDefault());
        btn.addEventListener("click", () => {
            field.value = "";
            field.dispatchEvent(new Event("input", { bubbles: true }));
            field.dispatchEvent(new Event("change", { bubbles: true }));
        });
        wrap.appendChild(btn);
    });
    ["input", "change"].forEach(ev => fEl("arxForm").addEventListener(ev, () => { syncDateClear(); refreshActions(); }));

    // Answers used on other loans, as on Work to complete.
    const PART_FIELD = { occupationLoan: "rOccLoan", occupationNow: "rOccNow", purpose: "rPurpose", reason: "rReason", solution: "rSolution" };
    const sugCache = {};
    function distinctPart(k) {
        const all = typeof allRows !== "undefined" ? allRows : currentRows;
        if (sugCache[k] && sugCache[k].n === all.length) return sugCache[k].list;
        const set = new Set();
        all.forEach(r => { const v = String(r[PART_FIELD[k]] || "").trim(); if (v) set.add(v); });
        const list = [...set].sort((a, b) => a.localeCompare(b)).slice(0, 2000);
        sugCache[k] = { n: all.length, list };
        return list;
    }
    ReasonKit.PARTS.forEach(k => ReasonKit.attachSuggestions(partEls[k], () => distinctPart(k)));

    gpsEl.addEventListener("input", () => { gpsEdited = true; paintGpsOpen(); setGpsHint("", ""); });
    fEl("arxGpsHere").addEventListener("click", () => {
        setGpsHint(tr("arrears.act.gpsLocating"), "");
        ReasonKit.locateHere(
            (lat, lng, acc) => {
                gpsEl.value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
                gpsEdited = true;
                paintGpsOpen();
                setGpsHint(`±${Math.round(acc)}m`, "ok");
            },
            err => setGpsHint(err && err.code === 1 ? tr("arrears.act.gpsDenied") : tr("arrears.act.gpsFailed"), "bad")
        );
    });
    // Leaflet only for the map picker: loaded the first time it opens.
    let leafletP = null;
    function loadLeaflet() {
        if (typeof L !== "undefined") return Promise.resolve();
        if (leafletP) return leafletP;
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
        css.integrity = "sha512-h9FcoyWjHcOcmEVkxOfTLnmZFWIH0iZhZT1H2TbOq55xssQGEJHEaIm+PgoUaZbRvQTNTluNOEfb1ZRy6D3BOw==";
        css.crossOrigin = "anonymous";
        document.head.appendChild(css);
        leafletP = new Promise(resolve => {
            const js = document.createElement("script");
            js.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
            js.integrity = "sha512-puJW3E/qXDqYp9IfhAI54BJEaWIfloJ7JWs7OeD5i6ruC9JZL1gERT1wjtwXFlh7CjE7ZJ+/vcRZRkIYIb6p4g==";
            js.crossOrigin = "anonymous";
            js.onload = resolve;
            js.onerror = () => { leafletP = null; resolve(); };   // openMapPicker says the map couldn't load
            document.head.appendChild(js);
        });
        return leafletP;
    }
    fEl("arxGpsPick").addEventListener("click", async () => {
        await loadLeaflet();
        ReasonKit.openMapPicker({
            initial: gpsEl.value,
            notify: (m, type) => toast(m, type),
            confirm: (lat, lng) => {
                gpsEl.value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
                gpsEdited = true;
                paintGpsOpen();
                setGpsHint(tr("arrears.act.gpsFromMap"), "ok");
            }
        });
    });
    fEl("arxGpsOpen").addEventListener("click", () => {
        const g = ReasonKit.parseGps(gpsEl.value);
        if (g) ReasonKit.openInMaps(g.lat, g.lng);
    });

    fEl("arxForm").addEventListener("submit", e => e.preventDefault());
    // Writes the form as drafts (ReasonKit.setPending, as Work to
    // complete's Save). Returns the rows saved, or null when it can't.
    function saveForm() {
        const row = pickRow;
        if (!row || !row.concate) return null;
        const v = formValues();
        if (v.gps && !ReasonKit.parseGps(v.gps)) {
            setGpsHint(tr("arrears.act.badGps"), "bad");
            gpsEl.focus();
            return null;
        }
        const targets = fEl("arxApplyAll").checked && !fEl("arxApplyAllWrap").hidden ? siblingsOf(row) : [row];
        targets.forEach(r => ReasonKit.setPending(r.concate, v, v.al, v.gps));
        // the rows show the draft at once, as after a reload
        if (typeof applyPendingReasonsToRows === "function") applyPendingReasonsToRows(targets);
        baseline = formValues();
        gpsEdited = false;
        autoFill = false;
        repaintTable();
        return targets;
    }
    function repaintTable() {
        if (typeof renderTable !== "function") return;
        const sc = [...document.querySelectorAll(".table-wrapper, .arr-table-wrap, #arrTableWrap")].map(el => [el, el.scrollTop, el.scrollLeft]);
        renderTable(currentRows);
        sc.forEach(([el, t, l]) => { el.scrollTop = t; el.scrollLeft = l; });
    }

    fEl("arxFormSave").addEventListener("click", () => {
        const targets = saveForm();
        if (!targets) return;
        toast(targets.length > 1 ? tr("arrears.act.wSavedToastN", { n: targets.length }) : tr("arrears.act.wSavedToast"), "success", 3200);
        // computers: the table shows it, and the sheet moves on (as Work to complete)
        if (isPc()) {
            const next = nextRow();
            if (next) return openRow(next);
        }
        refreshActions();
    });

    // Submit sends every draft (as Work to complete's Submit and «ដាក់ស្នើទាំងអស់»);
    // once this loan is submitted the button moves on to the next client.
    fEl("arxSubmit").addEventListener("click", async () => {
        const btn = fEl("arxSubmit");
        const row = pickRow;
        if (!row || busy || btn.disabled) return;
        if (btn.dataset.mode === "next") {
            const next = nextRow();
            if (next && okToLeave()) openRow(next);
            return;
        }
        if (btn.dataset.mode === "done") { closePick(); return; }
        if ((formDirty() || autoFill) && !saveForm()) return;
        if (typeof submitAllPendingReasons !== "function") return;
        busy = true;
        refreshActions();
        try { await submitAllPendingReasons(); } finally { busy = false; }
        // sent: show what the server now holds
        if (pickRow === row) {
            if (!ReasonKit.getPending()[row.concate]) openRow(row);
            else refreshActions();
        }
    });
    fEl("arxPrev").addEventListener("click", () => step(-1));
    fEl("arxNext").addEventListener("click", () => step(1));

    // ---------- long press: multi-select ----------
    let sel = null;          // Set of currentRows indexes
    let timer = null;
    let start = null;
    let longFired = false;
    let skipUntil = 0;

    function selectedRows() {
        return [...(sel || [])].sort((a, b) => a - b).map(i => currentRows[i]).filter(Boolean);
    }

    // the bottom nav auto-hid / came back: move the bar with it
    window.addEventListener("cm-navtoggle", () => { if (sel) mark(); });

    function mark() {
        document.body.classList.toggle("arx-selecting", !!sel);
        document.querySelectorAll(ROW_SEL).forEach(el => {
            const on = !!sel && sel.has(Number(el.dataset.index));
            el.classList.toggle("arx-sel", on);
        });
        const bar = document.getElementById("arxSelBar");
        bar.hidden = !sel;
        if (!sel) return;
        // Docked above the status bar (PC) or the bottom tabs (phone).
        const status = document.getElementById("agStatus");
        const sb = status && getComputedStyle(status).display !== "none" ? status.getBoundingClientRect() : null;
        const nav = document.querySelector(".bottom-nav");
        bar.style.left = sb ? `${Math.round(sb.left)}px` : "0px";
        // Phones: from the nav's resting space (0 while it auto-hides), so
        // the bar follows the status bar as it slides instead of reading
        // its position mid-slide.
        const navSpace = !document.documentElement.classList.contains("cm-shell") && window.cmNavSpace ? window.cmNavSpace() : null;
        const below = navSpace != null
            ? navSpace + (sb ? sb.height : 0)
            : (sb ? window.innerHeight - sb.top : (nav ? nav.getBoundingClientRect().height : 0));
        bar.style.bottom = `${Math.round(below)}px`;
        const rows = selectedRows();
        document.getElementById("arxSelN").textContent = tr("arrears.act.selectedN", { n: rows.length });
        // Select all = every row on screen now (the current filters / search).
        const total = currentRows.length;
        const allOn = rows.length >= total;
        const allBtn = document.getElementById("arxSelAll");
        allBtn.textContent = allOn ? tr("arrears.act.unselectAll") : tr("arrears.act.selectAll", { n: total.toLocaleString() });
        allBtn.classList.toggle("on", allOn);
        document.getElementById("arxSelReason").disabled = !rows.some(r => r.concate);
    }

    function toggle(idx) {
        if (!sel || idx < 0) return;
        if (sel.has(idx)) sel.delete(idx); else sel.add(idx);
        if (!sel.size) sel = null;
        mark();
    }

    function endSelect() {
        sel = null;
        mark();
    }

    document.addEventListener("pointerdown", e => {
        const el = e.target.closest(ROW_SEL);
        if (!el || sel || e.target.closest("[data-stop]")) return;
        start = { x: e.clientX, y: e.clientY };
        clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            longFired = true;
            if (navigator.vibrate) navigator.vibrate(15);
            sel = new Set([Number(el.dataset.index)]);
            mark();
        }, 450);
    });
    document.addEventListener("pointermove", e => {
        if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
            clearTimeout(timer);
            timer = null;
        }
    });
    ["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, () => {
        clearTimeout(timer);
        timer = null;
        // A click may follow a long press (phones differ): ignore only that one.
        if (longFired) { longFired = false; skipUntil = Date.now() + 250; }
    }));
    // Runs before arrears.js's list handlers: swallow the long press's
    // click, and while selecting a tap only toggles the loan.
    document.addEventListener("click", e => {
        const el = e.target.closest(ROW_SEL);
        if (!el) return;
        if (Date.now() < skipUntil) { e.stopPropagation(); e.preventDefault(); return; }
        if (sel && !e.target.closest("[data-stop]")) {
            e.stopPropagation();
            e.preventDefault();
            toggle(Number(el.dataset.index));
        }
    }, true);
    document.addEventListener("contextmenu", e => { if (e.target.closest(ROW_SEL)) e.preventDefault(); });

    // Cards / rows rendered later (scrolling, CIF groups opening) pick up the marks.
    // ---------- tags: what's already done for each loan ----------
    // "Reason Arrear" when the loan has one (or one waiting to be sent),
    // and the action when its CIF is on today's blocking list.
    let blockedByCif = new Map();
    const cifKey = c => String(c || "").trim().replace(/^0+/, "").toUpperCase();

    function setBlocked(rows) {
        if (!Array.isArray(rows)) return;
        blockedByCif = new Map(rows.filter(r => r && r.cif).map(r => [cifKey(r.cif), r.action || "Block"]));
        tagAll();
    }

    function tagsHtml(row, compact) {
        const tags = [];
        const pending = !!row.__pendingSubmit;
        if (pending) tags.push(`<span class="arx-tag arx-tag-pending" title="${esc(tr("arrears.act.tagPending"))}">⏳${compact ? "" : ` ${esc(tr("arrears.act.tagPending"))}`}</span>`);
        else if (row.ajReason || row.akSolution || row.alFollowup) tags.push(`<span class="arx-tag arx-tag-reason" title="${esc(tr("arrears.act.tagReason"))}">✓${compact ? "" : ` ${esc(tr("arrears.act.tagReason"))}`}</span>`);
        const action = row.cif ? blockedByCif.get(cifKey(row.cif)) : "";
        if (action) tags.push(`<span class="arx-tag arx-tag-block arx-tag-${ACT_CLASS[action] || "block"}" title="${esc(tr("arrears.act.tagBlock"))} · ${esc(action)}">🔒${compact ? "" : ` ${esc(tr("arrears.act.tagBlock"))} · ${esc(action)}`}</span>`);
        return tags.join("");
    }

    function tagOne(el) {
        const row = currentRows[Number(el.dataset.index)];
        if (!row) return;
        const compact = el.tagName === "TR";
        const html = tagsHtml(row, compact);
        if (el.dataset.arxTags === html && (!html || el.querySelector(".arx-tags"))) return;
        el.dataset.arxTags = html;
        el.querySelectorAll(":scope .arx-tags").forEach(x => x.remove());
        if (!html) return;
        const box = document.createElement(compact ? "span" : "div");
        box.className = "arx-tags";
        box.innerHTML = html;
        // Table (LD rows and a CIF group's LDs): two small round icons
        // on the right of the frozen No cell, stacked beside the number.
        box.classList.add("arx-tags-corner");
        if (el.cells[0]) el.cells[0].append(box);
    }

    let tagQueued = false;
    function tagAll() {
        if (tagQueued) return;
        tagQueued = true;
        requestAnimationFrame(() => {
            tagQueued = false;
            document.querySelectorAll(ROW_SEL).forEach(tagOne);
        });
    }

    // Only the rows that were added or changed (more loaded on scroll, a
    // cell rewritten) — not every row on each change, which made long
    // lists stutter while more loaded. Our own tag boxes are skipped.
    const pending = new Set();
    let pendingQueued = false;
    const observer = new MutationObserver(records => {
        for (const r of records) {
            const ownOnly = r.addedNodes.length && [...r.addedNodes].every(n => n.nodeType === 1 && n.classList.contains("arx-tags"));
            if (ownOnly && !r.removedNodes.length) continue;
            const host = r.target.nodeType === 1 ? r.target.closest(ROW_SEL) : null;
            if (host) pending.add(host);
            r.addedNodes.forEach(n => {
                if (n.nodeType !== 1 || n.classList.contains("arx-tags")) return;
                if (n.matches(ROW_SEL)) pending.add(n);
                n.querySelectorAll(ROW_SEL).forEach(e => pending.add(e));
            });
        }
        if (!pending.size || pendingQueued) return;
        pendingQueued = true;
        requestAnimationFrame(() => {
            pendingQueued = false;
            const els = [...pending];
            pending.clear();
            els.forEach(el => {
                if (!el.isConnected) return;
                tagOne(el);
                if (sel) el.classList.toggle("arx-sel", sel.has(Number(el.dataset.index)));
            });
        });
    });
    [typeof tbodyArrears !== "undefined" ? tbodyArrears : null, typeof arrCifTable !== "undefined" ? arrCifTable : null]
        .filter(Boolean).forEach(el => observer.observe(el, { childList: true, subtree: true }));

    document.getElementById("arxSelCancel").addEventListener("click", endSelect);
    document.getElementById("arxSelAll").addEventListener("click", () => {
        if (!sel) return;
        if (sel.size >= currentRows.length) return endSelect();   // all on -> clear
        sel = new Set(currentRows.map((_, i) => i));
        mark();
    });
    document.getElementById("arxSelReason").addEventListener("click", () => {
        const rows = selectedRows();
        // the first picked loan in the sheet; ‹ › walk only the picked ones
        const nav = rows.filter(r => r.concate);
        if (!nav.length || (pickRow && !closePick())) return;
        endSelect();
        pickNav = nav;
        openRow(nav[0]);
    });
    window.addEventListener("resize", () => { if (sel) mark(); });

    // ---------- Account Blocking button (left of Work to complete) ----------
    // Shown to every role; dimmed and non-navigating for anyone who isn't
    // admin, same as the pick sheet's and the multi-select bar's options.
    const workBtn = document.getElementById("btnNoReasonSummary");
    let topBlockBtn = null;
    if (workBtn) {
        topBlockBtn = document.createElement("a");
        topBlockBtn.id = "btnArrBlocking";
        topBlockBtn.className = "arr-work-btn arr-blocking-btn";
        topBlockBtn.href = "/CM_Pro/pages/masterdata/accblocking.html";
        topBlockBtn.innerHTML = `<span class="arx-btn-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15"><rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.2"/></svg></span> <span data-arx-t="arrears.act.blockingBtn">${esc(tr("arrears.act.blockingBtn"))}</span>`;
        topBlockBtn.addEventListener("click", e => {
            if (canBlock()) return;
            e.preventDefault();
            toast(tr("arrears.act.blockAdminOnly"), "warning");
        });
        workBtn.before(topBlockBtn);
        paintTopBlockBtn();
    }

    function paintTopBlockBtn() {
        if (topBlockBtn) topBlockBtn.classList.toggle("arx-role-blocked", !canBlock());
    }

    window.arrRowTap = tap;
})();
