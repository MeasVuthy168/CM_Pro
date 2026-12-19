// ========================================
// Daily Arrears — what a tapped loan can do
// Tap a loan (card, table row, or an LD inside a CIF group): one sheet
// with the loan's details (CO Response, product, occupation, ministry
// too) and its Reason Arrear form, saved as on Work to complete
// (18/12/2026; it used to offer Reason Arrear / Account Blocking).
// Long press starts multi-select: the bar docked at the bottom opens the
// same sheet with one Reason Arrear form for all the picked loans (an
// empty box keeps each loan's own value). (19/12/2026: its Account
// Blocking button and totals went; the top Account Blocking link stays.)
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
    <div class="arx-bulk" id="arxBulk" hidden>
      <div class="arx-head">
        <div class="arx-pick-who"><div class="arx-title" id="arxBulkTitle">-</div><div class="arx-sub" data-arx-t="arrears.act.bulkHint"></div></div>
        <button type="button" class="arx-x" data-arx-close aria-label="Close">×</button>
      </div>
      <div class="arx-bulk-list" id="arxBulkList"></div>
    </div>
    <div class="arx-info">
      <div class="arx-sum">
        <div class="arx-head">
          <div class="arx-pick-who"><button type="button" class="arx-title arx-name" id="arxPickTitle" data-copy="">-</button><div class="arx-sub" id="arxPickSub">-</div></div>
          <button type="button" class="arx-x" data-arx-close aria-label="Close">×</button>
        </div>
        <div id="arxPickStats"></div>
      </div>
      <div class="arx-more" id="arxPickMore"></div>
      <div class="arx-ids" id="arxPickIds"></div>
    </div>
    <form class="arx-form" id="arxForm" autocomplete="off" novalidate>
      <div class="arx-form-h" data-arx-t="arrears.act.formTitle"></div>
      <div class="arx-f2">
        <div class="reason-group"><label for="arxOccLoan" data-arx-t="arrears.reasonOccLoanLabel"></label><input type="text" id="arxOccLoan" data-part="occupationLoan" placeholder="..."></div>
        <div class="reason-group"><label for="arxOccNow" data-arx-t="arrears.reasonOccNowLabel"></label><input type="text" id="arxOccNow" data-part="occupationNow" placeholder="..."></div>
        <div class="reason-group"><label for="arxPurpose" data-arx-t="arrears.reasonPurposeLabel"></label><input type="text" id="arxPurpose" data-part="purpose" placeholder="..."></div>
        <div class="reason-group"><label for="arxAL" data-arx-t="arrears.reasonPromiseDateLabel"></label><input type="date" id="arxAL"></div>
      </div>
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
      <div class="arx-draft-note" id="arxDraftNote" hidden></div>
    </form>
    <div class="arx-foot">
      <button type="button" class="arx-foot-cancel" id="arxFormCancel" data-arx-t="common.cancel"></button>
      <button type="button" class="arx-foot-save" id="arxFormSave" data-arx-t="common.save"></button>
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
        if (bulkRows) { bulkRows = null; setBulk(false); mark(); }   // back to the selection bar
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
        pickRow = row;
        pickNav = navRows || null;
        setBulk(false);
        paintPick(row);
        fillForm(row);
        openSheet("arxPick");
        document.querySelector("#arxPick .arx-sheet").scrollTop = 0;
    }

    // ---------- the loan's details on the pick sheet ----------
    const COPY_ICO = `<svg class="arx-cp-ico" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    const amount = v => (typeof arrFormatAmount === "function" ? arrFormatAmount(v) : String(v ?? "-"));
    const phoneOf = v => (typeof formatPhone === "function" ? formatPhone(v) : String(v || "").trim());
    const hasAmount = v => String(v ?? "").trim() !== "";

    function paintPick(row) {
        const title = document.getElementById("arxPickTitle");
        title.textContent = row.customer || "-";
        title.dataset.copy = row.customer || "";
        title.dataset.copyLabel = tr("arrears.act.d.name");
        const day = parseInt(row.day, 10);
        document.getElementById("arxPickSub").innerHTML = [
            Number.isFinite(day) ? `<span class="arx-day">${esc(day.toLocaleString())} ${esc(tr("arrears.act.d.days"))}</span>` : "",
            row.class ? `<span class="arx-chip">${esc(row.class)}</span>` : "",
            row.ccy ? `<span class="arx-chip">${esc(row.ccy)}</span>` : "",
            row.coId ? `<span class="arx-chip">CO ${esc(row.coId)}</span>` : ""
        ].filter(Boolean).join("");

        const phone = phoneOf(row.tell);
        const copy = (label, value, extra) => value ? `
            <div class="arx-cp-row">
              <button type="button" class="arx-cp" data-copy="${esc(value)}" data-copy-label="${esc(label)}">
                <span class="arx-k">${esc(label)}</span><span class="arx-v">${esc(value)}</span>${COPY_ICO}
              </button>${extra || ""}
            </div>` : "";
        const call = phone ? `<a class="arx-call" href="tel:${esc(phone.replace(/[^\d+]/g, ""))}" aria-label="${esc(tr("arrears.act.d.call"))}"><span class="ui-ico ui-ico-phone" aria-hidden="true"></span></a>` : "";
        const ids = [
            copy("LD", row.loanNumber),
            copy("CIF", row.cif),
            copy(tr("arrears.act.d.phone"), phone, call),
            copy(tr("arrears.act.d.account"), row.accountLoan),
            copy(tr("arrears.act.d.coCif"), row.cifCoborrower)
        ].join("");
        const arrears = parseFloat(String(row.arreas ?? "").replace(/,/g, "")) || 0;
        const stats = [
            [tr("arrears.act.d.arrear"), hasAmount(row.arreas) ? amount(row.arreas) : "", arrears > 0 ? "bad" : ""],
            [tr("arrears.act.d.prnOs"), hasAmount(row.prnOS) ? amount(row.prnOS) : ""]
        ].filter(x => x[1]).map(([k, v, cls]) => `<div class="arx-stat${cls ? ` arx-stat-${cls}` : ""}"><span class="arx-k">${esc(k)}</span><b>${esc(v)}</b></div>`).join("");
        // GPS saved with the loan's Reason Arrear; an unsent local edit wins.
        const pending = window.ReasonKit && row.concate ? ReasonKit.getPending()[row.concate] : null;
        const gpsText = pending && pending.gps !== undefined ? pending.gps : row.gps;
        const gps = window.ReasonKit ? ReasonKit.parseGps(gpsText) : null;
        const gpsBtn = gps
            ? `<button type="button" class="arx-gps" data-gps="${gps.lat},${gps.lng}" aria-label="${esc(tr("arrears.act.d.openMap"))}"><span class="ui-ico ui-ico-pin" aria-hidden="true"></span>GPS</button>`
            : `<span class="arx-gps arx-gps-none">${esc(tr("arrears.act.d.noGps"))}</span>`;
        const address = (row.location || gps) ? `<div class="arx-addr"><span class="ui-ico ui-ico-pin" aria-hidden="true"></span><span class="arx-addr-txt"><span class="arx-k">${esc(tr("arrears.act.d.address"))}</span>${esc(row.location || "-")}${gps ? `<small class="arx-gps-xy">${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}</small>` : ""}</span>${gpsBtn}</div>` : "";
        // one card for who the loan is, one for what can be copied
        document.getElementById("arxPickStats").innerHTML = (stats ? `<div class="arx-stats">${stats}</div>` : "") + address;
        // CO Response, product, occupation, ministry: each only when it has a value.
        const noCo = /^no\s*co\s*respon/i.test(String(row.coResponse || "").trim());
        const more = [
            [tr("arrears.act.d.coResponse"), row.coResponse, noCo ? "bad" : ""],
            [tr("arrears.act.d.product"), row.product],
            [tr("arrears.act.d.occu"), row.occu],
            [tr("arrears.act.d.ministry"), row.ministry]
        ].filter(x => String(x[1] || "").trim()).map(([k, v, cls]) => `<span class="arx-mchip${cls ? ` arx-mchip-${cls}` : ""}"><span class="arx-k">${esc(k)}</span><b>${esc(v)}</b></span>`).join("");
        const moreBox = document.getElementById("arxPickMore");
        moreBox.innerHTML = more;
        moreBox.hidden = !more;
        const idsBox = document.getElementById("arxPickIds");
        idsBox.innerHTML = ids;
        idsBox.hidden = !ids;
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
        if (!partEls.purpose.value.trim()) partEls.purpose.value = ReasonKit.purposeForProduct(row.product);
        alEl.value = pending ? String(pending.al || "").slice(0, 10) : dmyToIso(row.alFollowup);
        gpsEl.value = pending ? pending.gps || "" : row.gps || "";
        setGpsHint("", "");
        paintGpsOpen();
        const n = siblingsOf(row).length;
        fEl("arxApplyAllWrap").hidden = n < 2;
        fEl("arxApplyAllText").textContent = tr("arrears.applyAllLd").replace("{n}", n.toLocaleString());
        fEl("arxApplyAll").checked = n > 1 && typeof arrGroupMode !== "undefined" && arrGroupMode === "cif";
        const note = fEl("arxDraftNote");
        note.hidden = !pending;
        note.textContent = pending ? tr("arrears.act.draftNote", { at: new Date(pending.savedAt).toLocaleString() }) : "";
        // the auto-filled purpose isn't an edit of the person's
        baseline = formValues();
        gpsEdited = false;
        fEl("arxFormSave").disabled = !row.concate;
    }

    // A loan's Reason Arrear as it stands: its unsent draft, else the table's.
    function currentOf(r) {
        const pending = r.concate ? ReasonKit.getPending()[r.concate] : null;
        const p = pending ? ReasonKit.partsOf(pending) : rowParts(r);
        const iso = dmyToIso(r.alFollowup);
        return {
            ...p,
            al: pending ? String(pending.al || "") : (iso ? `${iso}T00:00:00.000Z` : ""),
            gps: pending ? String(pending.gps || "") : String(r.gps || "")
        };
    }

    // ---------- several loans: one form for all of them ----------
    let bulkRows = null;
    function setBulk(on) {
        fEl("arxBulk").hidden = !on;
        document.querySelector("#arxPick .arx-info").hidden = on;
        document.body.classList.toggle("arx-bulk-open", on);
    }
    function openBulk(rows) {
        if (pickRow && !closePick()) return;
        bulkRows = rows;
        pickRow = rows[0];
        setBulk(true);
        fEl("arxBulkTitle").textContent = tr("arrears.act.bulkTitle", { n: rows.length.toLocaleString() });
        fEl("arxBulkList").innerHTML = rows.map(r => `<div class="arx-bulk-row"><b>${esc(r.customer || "-")}</b><span>${esc(r.loanNumber || "")}</span><span class="arx-bulk-day">${esc(r.day || "")}</span></div>`).join("");
        ReasonKit.PARTS.forEach(k => { partEls[k].value = ""; });
        alEl.value = "";
        gpsEl.value = "";
        setGpsHint("", "");
        paintGpsOpen();
        fEl("arxApplyAllWrap").hidden = true;
        fEl("arxDraftNote").hidden = true;
        fEl("arxFormSave").disabled = !rows.some(r => r.concate);
        baseline = formValues();
        gpsEdited = false;
        fEl("arxSelBar").hidden = true;
        openSheet("arxPick");
        document.querySelector("#arxPick .arx-sheet").scrollTop = 0;
    }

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

    fEl("arxFormCancel").addEventListener("click", closePick);
    fEl("arxForm").addEventListener("submit", e => e.preventDefault());
    fEl("arxFormSave").addEventListener("click", () => {
        const row = pickRow;
        if (!row || !row.concate) return;
        const v = formValues();
        if (v.gps && !ReasonKit.parseGps(v.gps)) {
            setGpsHint(tr("arrears.act.badGps"), "bad");
            gpsEl.focus();
            return;
        }
        let targets;
        if (bulkRows) {
            // Several loans: only the boxes filled in replace; an empty box
            // keeps each loan's own value (owner, 19/12/2026).
            targets = bulkRows.filter(r => r.concate);
            const filled = [...ReasonKit.PARTS, "al", "gps"].filter(k => v[k] !== "");
            if (!filled.length) { toast(tr("arrears.act.bulkEmpty"), "warning"); return; }
            targets.forEach(r => {
                const cur = currentOf(r);
                filled.forEach(k => { cur[k] = v[k]; });
                ReasonKit.setPending(r.concate, cur, cur.al, cur.gps);
            });
        } else {
            targets = fEl("arxApplyAll").checked && !fEl("arxApplyAllWrap").hidden ? siblingsOf(row) : [row];
            targets.forEach(r => ReasonKit.setPending(r.concate, v, v.al, v.gps));
        }
        // the rows show the draft at once, as after a reload
        if (typeof applyPendingReasonsToRows === "function") applyPendingReasonsToRows(targets);
        baseline = formValues();
        gpsEdited = false;
        closeSheet("arxPick");
        pickRow = null;
        if (bulkRows) { bulkRows = null; setBulk(false); endSelect(); }
        if (typeof renderTable === "function") {
            const sc = [...document.querySelectorAll(".table-wrapper, .arr-table-wrap, #arrTableWrap")].map(el => [el, el.scrollTop, el.scrollLeft]);
            renderTable(currentRows);
            sc.forEach(([el, t, l]) => { el.scrollTop = t; el.scrollLeft = l; });
        }
        toast(targets.length > 1 ? tr("arrears.act.savedDraftN", { n: targets.length }) : tr("arrears.act.savedDraft"), "success", 3200);
    });

    async function copyText(text) {
        try {
            if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
        } catch (e) { /* fall back below */ }
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;";
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
        ta.remove();
        return ok;
    }

    document.getElementById("arxPick").addEventListener("click", async e => {
        const gpsBtn = e.target.closest("[data-gps]");
        if (gpsBtn) {
            const [lat, lng] = gpsBtn.dataset.gps.split(",").map(Number);
            ReasonKit.openInMaps(lat, lng);
            return;
        }
        const btn = e.target.closest("[data-copy]");
        if (!btn || !btn.dataset.copy) return;
        const ok = await copyText(btn.dataset.copy);
        if (!ok) { toast(tr("arrears.act.copyFailed"), "error"); return; }
        btn.classList.add("arx-copied");
        setTimeout(() => btn.classList.remove("arx-copied"), 1100);
        toast(tr("arrears.act.copied", { what: btn.dataset.copyLabel || "", value: btn.dataset.copy }), "success", 1800);
    });


    // ---------- long press: multi-select ----------
    let sel = null;          // Set of currentRows indexes
    let timer = null;
    let start = null;
    let longFired = false;
    let skipUntil = 0;

    function selectedRows() {
        return [...(sel || [])].sort((a, b) => a - b).map(i => currentRows[i]).filter(Boolean);
    }

    function mark() {
        document.body.classList.toggle("arx-selecting", !!sel);
        document.querySelectorAll(ROW_SEL).forEach(el => {
            const on = !!sel && sel.has(Number(el.dataset.index));
            el.classList.toggle("arx-sel", on);
        });
        const bar = document.getElementById("arxSelBar");
        bar.hidden = !sel || !!bulkRows;
        if (!sel) return;
        // Docked above the status bar (PC) or the bottom tabs (phone).
        const status = document.getElementById("agStatus");
        const sb = status && getComputedStyle(status).display !== "none" ? status.getBoundingClientRect() : null;
        const nav = document.querySelector(".bottom-nav");
        bar.style.left = sb ? `${Math.round(sb.left)}px` : "0px";
        bar.style.bottom = `${Math.round(sb ? window.innerHeight - sb.top : (nav ? nav.getBoundingClientRect().height : 0))}px`;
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
        if (!sel || idx < 0 || bulkRows) return;   // the bulk form works on the loans it opened with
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
        if (rows.length) openBulk(rows);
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
