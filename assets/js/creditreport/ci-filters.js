// ========================================
// Credit Portfolio Intelligence — shared filter context
// Every module page (Overview, NPL Management, Risk Intelligence, …)
// mounts the same header card from here — laid out like the Daily
// Monitoring reports' filter card: the report's dates as icon rows
// (tap the disbursement period to change it), then label / select rows —
//  so the filters mean the same thing everywhere and follow the
// user from one module to the next: they live in the address bar
// (replaceState, so Back returns to the same view) and in sessionStorage
// (so opening another module keeps them). The server enforces scope; the
// locks here only mirror it.
//
//   CI.mountFilters({ onChange })    header card into #ciFilters
//   CI.query()                       URLSearchParams of the filters
//   CI.fillOptions(options, scope, period)
//   CI.renderAsOf(_, data)           fills the card's date rows
//   CI.get(path, params)             GET an /api/credit-intelligence/* body
// ========================================

(function () {
    const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
    const token = () => localStorage.getItem("token") || sessionStorage.getItem("token");
    const MULTI = { ciClass: "cls", ciBranch: "branch", ciOfficer: "officer", ciProduct: "product" };
    const FOCUS = ["ciOfficer", "ciProduct"];
    const KEYS = ["fromDate", "toDate", "compare", "compareDate", "cls", "branch", "officer", "product", "district", "side"];
    // NPL classes for the class filter (NPL Management only).
    const NPL_CLASSES = [["Sub-Standard", "creditreport.detail.classSubStandardHyphen"], ["Doubtful", "creditreport.detail.classDoubtful"], ["Loss", "creditreport.detail.classLoss"]];
    const STORE = "ci_filters";

    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const num = n => (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
    const money = n => (Number(n) < 0 ? "−$" : "$") + num(Math.abs(Number(n) || 0));
    const pct = (n, d = 2) => (n === null || n === undefined ? "—" : ((Number(n) || 0) * 100).toFixed(d) + "%");
    const signedPct = (n, d = 1) => (n === null || n === undefined ? "—" : `${n >= 0 ? "+" : ""}${(n * 100).toFixed(d)}%`);
    const pts = n => (n === null || n === undefined ? "—" : `${n >= 0 ? "+" : ""}${(n * 100).toFixed(2)} ${t("creditreport.pi.pts")}`);
    const dmy = k => {
        if (!k) return "—";
        const [y, m, d] = String(k).split("-");
        return `${d}/${m}/${y}`;
    };
    const short = k => {
        const [y, m, d] = String(k).split("-");
        return `${d}/${m}/${y.slice(2)}`;
    };

    let onChange = () => {};
    let pending = {};
    let compareShown = true;
    let datesShown = true;
    let scope = null;
    let debounce = null;
    // Officer side, like the Daily Report: "own" (officer ID, default) or
    // "area" (the officer's name on the loan). Kept even on pages that
    // don't show it, so it follows the user back.
    let side = "own";
    // Latest OS day (YYYY-MM-DD), from the last response — the quick
    // period buttons count back from it.
    let lastOs = null;
    let shownPeriod = null;

    function picks(id) {
        const el = document.getElementById(id);
        return el && window.MultiSelect && el._msBtn ? MultiSelect.values(el) : [];
    }

    // URL first; else what the last module used in this session.
    function initialParams() {
        const url = new URLSearchParams(location.search);
        if (KEYS.some(k => url.has(k))) return url;
        try {
            return new URLSearchParams(sessionStorage.getItem(STORE) || "");
        } catch (e) {
            return new URLSearchParams();
        }
    }

    function query() {
        const p = new URLSearchParams();
        // Before the card is mounted (module switcher first) nothing is set.
        const v = id => (document.getElementById(id) || {}).value || "";
        if (v("ciFrom")) p.set("fromDate", v("ciFrom"));
        if (v("ciTo")) p.set("toDate", v("ciTo"));
        p.set("compare", v("ciCompare") || "month");
        if (v("ciCompare") === "date" && v("ciCompareDate")) p.set("compareDate", v("ciCompareDate"));
        Object.entries(MULTI).forEach(([id, key]) => {
            const vals = picks(id).length ? picks(id) : (pending[id] || []);
            vals.forEach(x => p.append(key, x));
        });
        if (side === "area") p.set("side", "area");
        return p;
    }

    // Keeps the address bar, the session and the module links in step.
    function persist() {
        const q = query();
        const keep = new URLSearchParams(location.search);
        KEYS.forEach(k => keep.delete(k));
        for (const [k, v] of q) keep.append(k, v);
        history.replaceState(null, "", `${location.pathname}?${keep.toString()}`);
        try { sessionStorage.setItem(STORE, q.toString()); } catch (e) { /* private mode */ }
        updateNav();
        renderChips();
    }

    // ---------- active filters: chips (✕ removes one) + phone summary ----------
    function chipList() {
        const out = [];
        const labelOf = (id, v) => {
            const el = document.getElementById(id);
            const o = el && [...el.options].find(x => x.value === v);
            return o ? o.textContent : v;
        };
        Object.keys(MULTI).forEach(id => {
            if (!document.getElementById(id)) return;
            const vals = picks(id).length ? picks(id) : (pending[id] || []);
            vals.forEach(v => out.push({ id, v, label: labelOf(id, v) }));
        });
        if (side === "area" && document.getElementById("ciSide") && out.some(c => c.id === "ciOfficer")) {
            out.push({ id: "side", v: "area", label: `${t("creditreport.ci.officerSide")}: ${t("creditreport.ci.sideArea")}` });
        }
        return out;
    }
    function renderChips() {
        const box = document.getElementById("ciChips");
        if (!box) return;
        const chips = chipList();
        box.hidden = !chips.length;
        box.innerHTML = chips.map(c => `<button type="button" class="ci-chip-x" data-id="${esc(c.id)}" data-v="${esc(c.v)}" aria-label="${esc(t("creditreport.ci.removeFilter", { name: c.label }))}">${esc(c.label)} <span aria-hidden="true">✕</span></button>`).join("");
        const sum = document.getElementById("ciFilterSumText");
        if (sum) {
            // Who · period · compared with — in words, not a count.
            const sc = scope && scope.type;
            const who = chips.length ? chips.map(c => c.label).join(", ")
                : sc === "branch" ? scope.branch : sc === "officer" ? t("creditreport.ci.myLoans") : t("creditreport.pi.allBranches");
            const per = datesShown && shownPeriod ? t("creditreport.detail.dateRange", { from: dash(shownPeriod.fromDate), to: dash(shownPeriod.toDate) }) : "";
            const cmpEl = document.getElementById("ciCompare");
            const cmp = compareShown && cmpEl ? `${t("creditreport.ci.vs")} ${cmpEl.options[cmpEl.selectedIndex].textContent}` : "";
            sum.textContent = [who, per, cmp].filter(Boolean).join(" · ");
        }
    }
    function removeChip(id, v) {
        if (id === "side") {
            side = "own";
            syncSide();
        } else {
            const el = document.getElementById(id);
            const left = (picks(id).length ? picks(id) : (pending[id] || [])).filter(x => x !== v);
            pending[id] = [];
            if (el && window.MultiSelect && el._msBtn) MultiSelect.setValues(el, left);
            if (FOCUS.includes(id)) focusLock();
            if (id === "ciOfficer") syncSide();
        }
        changed();
    }

    // Sets one filter from code (e.g. a table row opens its officer's
    // loans). Officer and product are one-at-a-time: the other is cleared.
    function setFilter(id, values) {
        const el = document.getElementById(id);
        if (!el || !window.MultiSelect || !el._msBtn) return;
        if (FOCUS.includes(id)) FOCUS.filter(o => o !== id).forEach(o => {
            const other = document.getElementById(o);
            pending[o] = [];
            if (other && other._msBtn) MultiSelect.setValues(other, []);
        });
        pending[id] = [];
        MultiSelect.setValues(el, values);
        focusLock();
        syncSide();
        changed();
    }

    function changed() {
        clearTimeout(debounce);
        debounce = setTimeout(() => { persist(); onChange(); }, 250);
    }

    function setDisabled(id, on) {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = on;
        if (el._msBtn) el._msBtn.disabled = on;
        el.closest(".cr-select-row").classList.toggle("is-disabled", on);
    }

    // Area / Own only means something once an officer is picked.
    function syncSide() {
        const box = document.getElementById("ciSide");
        if (!box) return;
        const officerPicked = picks("ciOfficer").length || (pending.ciOfficer || []).length;
        const off = !officerPicked || (scope && scope.type === "officer");
        box.closest(".cr-select-row").classList.toggle("is-disabled", !!off);
        box.querySelectorAll("[data-side]").forEach(b => {
            const on = b.dataset.side === side;
            b.disabled = !!off;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
        });
    }

    // One of Officer / Product / District at a time.
    function focusLock() {
        if (scope && scope.type === "officer") return;
        const active = FOCUS.find(id => picks(id).length || (pending[id] || []).length);
        FOCUS.forEach(id => setDisabled(id, !!active && id !== active));
    }

    function fillSelect(id, items) {
        const el = document.getElementById(id);
        const keep = (pending[id] || []).length ? pending[id] : picks(id);
        const all = el.options[0];
        el.innerHTML = "";
        el.appendChild(all);
        items.forEach(({ value, label }) => {
            const o = document.createElement("option");
            o.value = value;
            o.textContent = label;
            el.appendChild(o);
        });
        const have = new Set(items.map(i => i.value));
        if (window.MultiSelect && el._msBtn) MultiSelect.setValues(el, keep.filter(v => have.has(v)));
        pending[id] = [];
    }

    function fillOptions(opt, sc, period) {
        scope = sc || null;
        opt = opt || {};
        fillSelect("ciBranch", (opt.branches || []).map(b => ({ value: b, label: b })));
        fillSelect("ciOfficer", (opt.officers || []).map(o => ({ value: o.id, label: `${o.name || o.id} · ${o.branch}` })));
        fillSelect("ciProduct", (opt.products || []).map(p => ({ value: p, label: p })));
        setDisabled("ciBranch", !!scope && scope.type !== "all");
        FOCUS.forEach(id => setDisabled(id, !!scope && scope.type === "officer"));
        focusLock();
        syncSide();
        if (period) {
            if (!document.getElementById("ciFrom").value) document.getElementById("ciFrom").value = period.fromDate || "";
            if (!document.getElementById("ciTo").value) document.getElementById("ciTo").value = period.toDate || "";
            showPeriod(period);
        }
        persist();
    }

    const dash = k => {
        if (!k) return "-";
        const [y, m, d] = String(k).split("-");
        return `${d}-${m}-${y}`;
    };
    function showPeriod(period) {
        const btn = document.getElementById("ciPeriodText");
        if (btn && period) btn.textContent = t("creditreport.detail.dateRange", { from: dash(period.fromDate), to: dash(period.toDate) });
        if (!period) return;
        shownPeriod = period;
        const one = document.getElementById("ciOneDay");
        if (one) one.hidden = !(period.fromDate && period.fromDate === period.toDate);
        document.querySelectorAll("#ciQuick [data-range]").forEach(b => {
            const r = quickRange(b.dataset.range);
            const on = !!r && r.from === period.fromDate && r.to === period.toDate;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        renderChips();
    }

    // Quick periods, counted back from the latest OS day.
    const keyOf = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    function quickRange(kind) {
        if (!lastOs) return null;
        const os = new Date(`${lastOs}T00:00:00Z`);
        const y = os.getUTCFullYear(), m = os.getUTCMonth();
        if (kind === "mtd") return { from: keyOf(new Date(Date.UTC(y, m, 1))), to: lastOs };
        // This year: 1 January to the latest OS day (NPL Management, 28/11/2026).
        if (kind === "ytd") return { from: `${y}-01-01`, to: lastOs };
        if (kind === "lastMonth") return { from: keyOf(new Date(Date.UTC(y, m - 1, 1))), to: keyOf(new Date(Date.UTC(y, m, 0))) };
        if (kind === "week") return { from: keyOf(new Date(Date.UTC(y, m, os.getUTCDate() - 6))), to: lastOs };
        if (kind === "day") return { from: lastOs, to: lastOs };
        return null;
    }
    const icon = name => `<span class="cr-info-icon cr-ico cr-ico-${name}" aria-hidden="true"></span>`;
    const selectRow = (id, label, all) =>
        `<div class="cr-select-row"><label for="${id}" class="cr-select-label">${esc(t(label))}</label><select id="${id}" class="cr-select"><option value="">${esc(t(all))}</option></select></div>`;

    // opts.dates / opts.compare (default true): show the disbursement
    // period and the comparison only on pages whose figures use them.
    function mountFilters(opts) {
        onChange = opts.onChange || onChange;
        const showDates = opts.dates !== false;
        const showCompare = opts.compare !== false;
        const box = document.getElementById("ciFilters");
        box.className = "pi-card ci-head";
        // Two lines when closed (owner's ask, 31/10/2026): which day the
        // data is from, and one button that says what the figures are for
        // (who · period · compared with). Tapping it opens the choices,
        // grouped and explained.
        box.innerHTML = `
<div class="ci-data-line">
<span class="ci-data-item" title="${esc(t("creditreport.detail.osGridMerge"))}">${icon("barchart")}<span>${esc(t("creditreport.ci.dataOs"))}</span><b id="ciInfoOs">-</b></span>
<span class="ci-data-item" title="${esc(t("creditreport.detail.overdueGridMerge"))}">${icon("warning")}<span>${esc(t("creditreport.ci.dataOd"))}</span><b id="ciInfoOd">-</b></span>
<span class="ci-data-item" id="ciStatusRow" hidden><span id="ciInfoStatus"></span></span>
</div>
<button type="button" class="ci-filter-sum" id="ciFilterSum" aria-expanded="false" aria-controls="ciFilterBody"><span class="ci-filter-ico" aria-hidden="true">⚙</span><span class="ci-filter-sum-txt"><small>${esc(t("creditreport.ci.showing"))}</small><span id="ciFilterSumText"></span></span><span class="ci-filter-edit">${esc(t("creditreport.ci.change"))} <span class="ci-filter-caret" aria-hidden="true">▾</span></span></button>
<div class="ci-chips" id="ciChips" hidden></div>
<div id="ciFilterBody">
<p class="pi-note ci-filter-help">${esc(t("creditreport.ci.filterHelp"))}</p>
<h3 class="ci-fgroup">${esc(t("creditreport.ci.gWho"))}</h3>
<div class="ci-selects">
${opts.classes ? selectRow("ciClass", "creditreport.ci.nplClass", "creditreport.ci.allNplClasses") : ""}
${selectRow("ciBranch", "creditreport.pi.branch", "creditreport.pi.allBranches")}
${selectRow("ciOfficer", "creditreport.pi.officer", "creditreport.pi.allOfficers")}
${opts.side ? `<div class="cr-select-row ci-side-row"><span class="cr-select-label">${esc(t("creditreport.ci.officerSide"))}</span>
<span class="ci-seg" id="ciSide" role="group" aria-label="${esc(t("creditreport.ci.officerSide"))}">
<button type="button" data-side="area">${esc(t("creditreport.ci.sideArea"))}</button>
<button type="button" data-side="own">${esc(t("creditreport.ci.sideOwn"))}</button>
</span></div>` : ""}
${selectRow("ciProduct", "creditreport.pi.product", "creditreport.pi.allProducts")}
<p class="pi-note ci-fnote">${esc(t("creditreport.pi.focusNote"))}</p>
</div>
<div class="ci-fsec"${showDates ? "" : " hidden"}>
<h3 class="ci-fgroup">${esc(t(opts.periodGroup || "creditreport.ci.gPeriod"))}</h3>
<div class="ci-quick" id="ciQuick" role="group" aria-label="${esc(t("creditreport.ci.quickPeriod"))}">
<button type="button" data-range="mtd">${esc(t("creditreport.ci.qMtd"))}</button>
${opts.ytd ? `<button type="button" data-range="ytd">${esc(t("creditreport.ci.qYtd"))}</button>` : ""}
<button type="button" data-range="lastMonth">${esc(t("creditreport.ci.qLastMonth"))}</button>
<button type="button" data-range="week">${esc(t("creditreport.ci.qWeek"))}</button>
<button type="button" data-range="day">${esc(t("creditreport.ci.qDay"))}</button>
<span class="ci-oneday" id="ciOneDay" hidden>⚠ ${esc(t("creditreport.ci.oneDay"))}</span>
</div>
<div class="ci-period-line"><span id="ciPeriodLabel">${esc(t(opts.periodLabel || "creditreport.detail.loanDisbFrom"))}</span>
<button type="button" class="ci-period-btn" id="ciPeriodBtn" aria-expanded="false" aria-controls="ciPeriodEdit" title="${esc(t("creditreport.ci.changePeriod"))}"><span id="ciPeriodText">-</span><span class="ci-edit-ico" aria-hidden="true">✎</span></button></div>
<div class="ci-period-edit" id="ciPeriodEdit" hidden>
<div class="cr-select-row"><label for="ciFrom" class="cr-select-label">${esc(t("creditreport.pi.fromDate"))}</label><input type="date" id="ciFrom" class="cr-select"></div>
<div class="cr-select-row"><label for="ciTo" class="cr-select-label">${esc(t("creditreport.pi.toDate"))}</label><input type="date" id="ciTo" class="cr-select"></div>
<p class="pi-note ci-dates-pending" id="ciDatesPending" hidden>${esc(t("creditreport.ci.datesPending"))}</p>
</div>
</div>
<div class="ci-fsec"${showCompare ? "" : " hidden"}>
<h3 class="ci-fgroup">${esc(t("creditreport.ci.gCompare"))}</h3>
<div class="cr-select-row"><label for="ciCompare" class="cr-select-label">${esc(t("creditreport.pi.compare"))}</label>
<select id="ciCompare" class="cr-select">
<option value="month">${esc(t("creditreport.pi.compareMonth"))}</option>
<option value="prev">${esc(t("creditreport.pi.comparePrev"))}</option>
<option value="year">${esc(t("creditreport.pi.compareYear"))}</option>
<option value="date">${esc(t("creditreport.pi.compareDate"))}</option>
</select></div>
<div class="cr-select-row" id="ciCompareDateWrap" hidden><label for="ciCompareDate" class="cr-select-label">${esc(t("creditreport.ci.compareDay"))}</label><input type="date" id="ciCompareDate" class="cr-select"></div>
<p class="pi-note ci-cmp-note" id="ciCmpNote" data-show-compare="${showCompare ? "1" : "0"}" hidden></p>
</div>
<div class="ci-head-foot">
<button type="button" class="pi-btn-ghost" id="ciReset">${esc(t("creditreport.pi.reset"))}</button>
<button type="button" class="ci-done" id="ciDone">${esc(t("creditreport.ci.done"))}</button>
</div>
</div>`;
        compareShown = showCompare;
        datesShown = showDates;

        const p = initialParams();
        if (p.get("fromDate")) document.getElementById("ciFrom").value = p.get("fromDate");
        if (p.get("toDate")) document.getElementById("ciTo").value = p.get("toDate");
        if (p.get("compare")) document.getElementById("ciCompare").value = p.get("compare");
        if (p.get("compareDate")) document.getElementById("ciCompareDate").value = p.get("compareDate");
        if (p.get("fromDate") && p.get("toDate")) showPeriod({ fromDate: p.get("fromDate"), toDate: p.get("toDate") });
        Object.entries(MULTI).forEach(([id, key]) => { pending[id] = p.getAll(key).filter(Boolean); });
        side = p.get("side") === "area" ? "area" : "own";
        const present = Object.keys(MULTI).filter(id => document.getElementById(id));
        const cls = document.getElementById("ciClass");
        if (cls) {
            cls.insertAdjacentHTML("beforeend", NPL_CLASSES.map(([v, label]) => `<option value="${esc(v)}">${esc(t(label))}</option>`).join(""));
        }

        if (window.MultiSelect) present.forEach(id => MultiSelect.enhance(document.getElementById(id), { copyClass: true }));
        if (cls && window.MultiSelect && cls._msBtn) {
            MultiSelect.setValues(cls, pending.ciClass.filter(v => NPL_CLASSES.some(([c]) => c === v)));
            pending.ciClass = [];
        }
        const sideBox = document.getElementById("ciSide");
        if (sideBox) sideBox.addEventListener("click", e => {
            const b = e.target.closest("[data-side]");
            if (!b || b.disabled || b.dataset.side === side) return;
            side = b.dataset.side;
            syncSide();
            changed();
        });
        syncSide();
        const periodBtn = document.getElementById("ciPeriodBtn");
        const periodEdit = document.getElementById("ciPeriodEdit");
        periodBtn.addEventListener("click", () => {
            periodEdit.hidden = !periodEdit.hidden;
            periodBtn.setAttribute("aria-expanded", String(!periodEdit.hidden));
        });
        const cmp = document.getElementById("ciCompare");
        const syncCmp = () => { document.getElementById("ciCompareDateWrap").hidden = !showCompare || cmp.value !== "date"; };
        syncCmp();
        cmp.addEventListener("change", () => { syncCmp(); if (cmp.value !== "date" || document.getElementById("ciCompareDate").value) changed(); });
        // From / To Date (owner, 28/11/2026): picking a day doesn't load the
        // report yet — pick both, then Done loads it (the report used to
        // reload after each pick).
        let datesPending = false;
        const pendingNote = document.getElementById("ciDatesPending");
        const doneBtn = document.getElementById("ciDone");
        const setPending = on => {
            datesPending = on;
            pendingNote.hidden = !on;
            doneBtn.classList.toggle("is-pending", on);
        };
        const applyDates = () => { if (datesPending) { setPending(false); changed(); } };
        ["ciFrom", "ciTo"].forEach(id => document.getElementById(id).addEventListener("change", () => {
            const f = document.getElementById("ciFrom").value;
            const to = document.getElementById("ciTo").value;
            if (f && to) showPeriod({ fromDate: f, toDate: to });
            setPending(true);
        }));
        document.getElementById("ciCompareDate").addEventListener("change", changed);
        // Back to the default period: the 1st of the month to the latest OS
        // day (the server fills it in when no dates are sent).
        // Quick periods. Month to date sends no dates: the server's default.
        document.getElementById("ciQuick").addEventListener("click", e => {
            const b = e.target.closest("[data-range]");
            if (!b) return;
            const r = b.dataset.range === "mtd" ? { from: "", to: "" } : quickRange(b.dataset.range);
            if (!r) return;
            document.getElementById("ciFrom").value = r.from;
            document.getElementById("ciTo").value = r.to;
            setPending(false);
            periodEdit.hidden = true;
            periodBtn.setAttribute("aria-expanded", "false");
            changed();
        });
        // The choices fold into one summary line (open by tapping it).
        const sumBtn = document.getElementById("ciFilterSum");
        const setOpen = open => {
            box.classList.toggle("is-open", open);
            sumBtn.setAttribute("aria-expanded", String(open));
        };
        // Closing the choices applies dates picked but not loaded yet.
        sumBtn.addEventListener("click", () => {
            const open = !box.classList.contains("is-open");
            if (!open) applyDates();
            setOpen(open);
        });
        // Done: loads the report for the dates picked (if any), then closes.
        doneBtn.addEventListener("click", () => {
            applyDates();
            periodEdit.hidden = true;
            periodBtn.setAttribute("aria-expanded", "false");
            setOpen(false);
            sumBtn.scrollIntoView({ block: "nearest" });
        });
        document.getElementById("ciChips").addEventListener("click", e => {
            const c = e.target.closest("[data-id]");
            if (c) removeChip(c.dataset.id, c.dataset.v);
        });
        present.forEach(id => document.getElementById(id).addEventListener("change", () => {
            pending[id] = [];
            if (FOCUS.includes(id)) focusLock();
            if (id === "ciOfficer") syncSide();
            changed();
        }));
        document.getElementById("ciReset").addEventListener("click", () => {
            ["ciFrom", "ciTo", "ciCompareDate"].forEach(id => { document.getElementById(id).value = ""; });
            setPending(false);
            periodEdit.hidden = true;
            periodBtn.setAttribute("aria-expanded", "false");
            cmp.value = "month";
            syncCmp();
            Object.keys(MULTI).forEach(id => {
                pending[id] = [];
                const el = document.getElementById(id);
                if (el && window.MultiSelect && el._msBtn) MultiSelect.setValues(el, []);
            });
            side = "own";
            focusLock();
            syncSide();
            persist();
            onChange();
        });
        persist();
    }

    // A page with tabs names the period after the tab shown.
    function setPeriodLabel(key) {
        const el = document.getElementById("ciPeriodLabel");
        if (el) el.textContent = t(key);
    }

    // ---------- section navigation ----------
    // The section is 4 groups (+ the meeting report) instead of 9 tiles;
    // every page shows the groups on top and its own group's pages below
    // them (owner, 31/10/2026).
    const GROUPS = [
        { key: "overview", label: "creditreport.ci.g.overview", pages: [
            { key: "overview", href: "PortfolioIntelligence.html", label: "creditreport.ci.navOverview" }] },
        { key: "risk", label: "creditreport.ci.g.risk", pages: [
            { key: "npl", href: "NplIntelligence.html", label: "creditreport.ci.navNpl" },
            { key: "risk", href: "RiskIntelligence.html", label: "creditreport.ci.navRisk" },
            // Customers at risk (UX phase 2, approved 24/11/2026): one entry,
            // three views of today's overdue loans — who to follow up (rules),
            // ranking / concentration, likely to roll (model).
            { key: "customers", href: "EarlyWarning.html", label: "creditreport.ci.navAtRisk", views: [
                { key: "warning", href: "EarlyWarning.html", label: "creditreport.ci.viewFollowUp" },
                { key: "ranking", href: "CustomerRisk.html", label: "creditreport.ci.viewRanking" },
                { key: "prediction", href: "CustomerPrediction.html", label: "creditreport.ci.viewRoll" }] }] },
        { key: "action", label: "creditreport.ci.g.action", pages: [
            { key: "causes", href: "RootCause.html", label: "creditreport.ci.navCauses" },
            { key: "actions", href: "RecoveryActions.html", label: "creditreport.ci.navActions" }] },
        { key: "forecast", label: "creditreport.ci.g.forecast", pages: [
            { key: "forecast", href: "ParForecast.html", label: "creditreport.ci.navForecast" }] },
        { key: "meeting", label: "creditreport.ci.g.meeting", pages: [
            { key: "meeting", href: "MeetingReport.html", label: "creditreport.ci.g.meeting" }] }
    ];
    const pageFile = () => (location.pathname.split("/").pop() || "").toLowerCase();

    function mountNav() {
        const file = pageFile();
        const isFile = p => p.href.toLowerCase() === file || (p.views || []).some(v => v.href.toLowerCase() === file);
        const group = GROUPS.find(g => g.pages.some(isFile));
        const host = document.querySelector(".pi-page");
        if (!group || !host || document.getElementById("ciNav")) return;
        const page = group.pages.find(isFile);
        const nav = document.createElement("nav");
        nav.id = "ciNav";
        nav.className = "ci-gnav";
        nav.setAttribute("aria-label", t("creditreport.ci.modules"));
        const link = (p, cls, on) => `<a class="${cls}${on ? " is-active" : ""}" data-base="${p.href}"${on ? ' aria-current="page"' : ""}>${esc(t(p.label))}</a>`;
        nav.innerHTML = `<div class="ci-gnav-groups">${GROUPS.map(g => link({ href: g.pages[0].href, label: g.label }, "ci-gnav-group", g === group)).join("")}</div>` +
            (group.pages.length > 1 ? `<div class="ci-gnav-pages">${group.pages.map(p => link(p, "ci-gnav-page", p === page)).join("")}</div>` : "") +
            (page && page.views ? `<div class="ci-gnav-views" role="tablist">${page.views.map(v => link(v, "ci-gnav-view", v.href.toLowerCase() === file)).join("")}</div>` : "");
        host.insertBefore(nav, host.firstChild);
        updateNav();
        const active = nav.querySelector(".ci-gnav-group.is-active");
        if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest", inline: "center" });
    }

    function updateNav() {
        const q = query().toString();
        document.querySelectorAll("#ciNav [data-base], a[data-ci-link]").forEach(a => {
            if (!a.dataset.base) a.dataset.base = a.dataset.ciLink;
            const base = a.dataset.base;
            a.href = q ? `${base}${base.includes("?") ? "&" : "?"}${q}` : base;
        });
    }

    // ---------- who may use the section ----------
    // admin and user only (owner, 31/10/2026). The server refuses every
    // other role (403); this only replaces the page with a clear notice.
    function role() {
        try {
            const u = JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}");
            return String(u.role || "").trim().toLowerCase();
        } catch (e) {
            return "";
        }
    }
    const allowed = () => ["admin", "user"].includes(role());
    function gate() {
        if (allowed()) return true;
        const host = document.querySelector(".pi-page");
        if (host && !host.querySelector(".ci-denied")) {
            // The page's own elements stay (hidden), so its script runs
            // without errors; CI.get() fetches nothing.
            host.classList.add("ci-is-denied");
            const box = document.createElement("section");
            box.className = "pi-card ci-denied";
            box.setAttribute("role", "alert");
            box.innerHTML = `<div class="ci-denied-icon" aria-hidden="true">🔒</div><h2 class="pi-card-title">${esc(t("creditreport.ci.deniedTitle"))}</h2><p class="pi-note">${esc(t("creditreport.ci.deniedText"))}</p><a class="pi-btn-ghost" href="index.html">${esc(t("creditreport.ci.backHub"))}</a>`;
            host.insertBefore(box, host.firstChild);
        }
        return false;
    }

    // ---------- data-as-of: the header card's date rows ----------
    function renderAsOf(_el, d) {
        const a = d.asOf;
        const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
        if (a && a.osDate) lastOs = a.osDate;
        if (d.period && d.period.fromDate) showPeriod(d.period);
        if (!a) return;
        set("ciInfoOs", esc(a.osText));
        set("ciInfoOd", esc(a.overdueText));
        // Data status only speaks up when the data is late; up to date is
        // the normal case and the date rows above already show the day.
        const statusRow = document.getElementById("ciStatusRow");
        if (statusRow) statusRow.hidden = !a.outdated;
        set("ciInfoStatus", a.outdated
            ? `<span class="pi-badge pi-badge-bad"><span aria-hidden="true">⚠</span> ${esc(t("creditreport.pi.outdated", { days: a.businessDaysBehind }))}</span>`
            : "");
        // The "Compare with" select names the comparison; only say so when
        // the chosen comparison has no saved day to compare against.
        const c = d.comparison;
        const note = document.getElementById("ciCmpNote");
        if (note) {
            const off = !!c && !c.available;
            note.hidden = !off || note.dataset.showCompare === "0";
            note.textContent = off ? t(`creditreport.pi.cmpReason.${c.reason || "no_snapshot"}`) : "";
        }
    }

    // ---------- fetch ----------
    let seq = 0;
    async function get(path, extra) {
        if (!allowed()) return null;
        const mine = ++seq;
        const q = query();
        Object.entries(extra || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") q.set(k, v); });
        if (typeof showAppLoading === "function") showAppLoading(t("creditreport.pi.loading"), { progress: true, key: `ci-${path}` });
        try {
            const res = await fetch(`${API.BASE_URL}/api/credit-intelligence/${path}?${q.toString()}`, {
                headers: { Authorization: `Bearer ${token()}` }
            });
            const data = await res.json();
            if (mine !== seq) return null;
            if (!data.ok) {
                toast(data.code === "focus_conflict" ? t("creditreport.pi.focusNote") : (data.message || t("creditreport.pi.loadFailed")), "error");
                return null;
            }
            return data;
        } catch (e) {
            console.error(e);
            if (mine === seq) toast(t("creditreport.pi.loadFailed"), "error");
            return null;
        } finally {
            if (mine === seq && typeof hideAppLoading === "function") hideAppLoading();
        }
    }

    function toast(message, type) {
        if (typeof CMToast !== "undefined" && typeof CMToast.show === "function") {
            CMToast.show({ type, title: message, message: "", duration: 3500 });
        }
    }

    // Validated (dataviz palette check) per surface: navy + gold steps
    // that keep 3:1 contrast and stay apart for colour-blind readers.
    function chartColors() {
        const dark = ["dark", "darkgray"].includes(document.documentElement.getAttribute("data-theme"));
        const css = getComputedStyle(document.documentElement);
        return dark
            ? { a: "#4C7FD9", b: "#B8891A", good: "#4ADE80", bad: "#F87171", grid: "rgba(255,255,255,.08)", text: css.getPropertyValue("--cr-text-muted").trim() || "#8FA0C7", surface: css.getPropertyValue("--cr-card-bg").trim() || "#131C2E" }
            : { a: "#2456A8", b: "#B8860B", good: "#15803D", bad: "#B91C1C", grid: "rgba(0,0,0,.06)", text: css.getPropertyValue("--cr-text-muted").trim() || "#6B7280", surface: css.getPropertyValue("--cr-card-bg").trim() || "#FFFFFF" };
    }

    // An NBC Overdue class as the data spells it ("Special Mention") → its
    // label in the user's language (Khmer: ឃ្លាំមើល …).
    const CLS_KEYS = {
        "normal": "creditreport.detail.classNormal", "special mention": "creditreport.detail.classSpecialMention",
        "sub-standard": "creditreport.detail.classSubStandardHyphen", "substandard": "creditreport.detail.classSubStandardHyphen",
        "sub standard": "creditreport.detail.classSubStandardHyphen", "doubtful": "creditreport.detail.classDoubtful", "loss": "creditreport.detail.classLoss"
    };
    const clsName = c => {
        const k = CLS_KEYS[String(c || "").trim().toLowerCase()];
        return k ? t(k) : (c || "—");
    };

    // ⓘ next to a term opens its one-line meaning in place (inside the
    // same .ci-step, .pi-kpi or .ci-age card).
    const infoBtn = () => ` <button type="button" class="ci-info" aria-expanded="false" aria-label="${esc(t("creditreport.npl.whatIs"))}">ⓘ</button>`;
    const tip = key => `<div class="ci-tip" hidden>${esc(t(key))}</div>`;
    document.addEventListener("click", e => {
        const b = e.target.closest(".ci-info");
        if (!b) return;
        const box = b.closest(".ci-step, .pi-kpi, .ci-age");
        const el = box && box.querySelector(".ci-tip");
        if (!el) return;
        el.hidden = !el.hidden;
        b.setAttribute("aria-expanded", String(!el.hidden));
    });

    // "💬 Explain": a fold under a summary card with plain sentences about
    // the figures (assets/js/ci-explain.js — rule-based, no new numbers).
    function explain(box, lines) {
        if (!box || !lines || !lines.length) return;
        const d = document.createElement("details");
        d.className = "ci-explain";
        d.innerHTML = `<summary>${esc(t("ex.button"))}</summary><ul>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul><p class="ci-explain-note">${esc(t("ex.note"))}</p>`;
        box.appendChild(d);
    }

    // /recovery?ytd=1 (NPL Collect YTD: year to date + this month) with the
    // page's filters. Fetched on its own, not via get(), so it never
    // cancels (or is cancelled by) the page's own loads. liveDay: the live
    // data's day — an end day on or after it means the live NBC Overdue
    // (its day can be later than the OS day); only a past end day picks a
    // saved day.
    // toDate (optional): that day instead of the page's own (the comparison
    // day, for a Last month column).
    async function collected(liveDay, toDate) {
        try {
            const q = query();
            q.delete("fromDate");
            if (toDate) q.set("toDate", toDate);
            if (!q.get("toDate") || (liveDay && q.get("toDate") >= liveDay)) q.delete("toDate");
            q.set("dim", "branch");
            q.set("ytd", "1");
            const res = await fetch(`${API.BASE_URL}/api/credit-intelligence/recovery?${q.toString()}`, {
                headers: { Authorization: `Bearer ${token()}` }
            });
            const body = await res.json();
            return body && body.ok !== false ? body : null;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    window.CI = {
        t, esc, num, money, pct, signedPct, pts, dmy, short,
        mountFilters, setPeriodLabel, setFilter, query, infoBtn, tip, explain, clsName, fillOptions, renderAsOf, mountNav, get, toast, chartColors,
        allowed, scope: () => scope, collected
    };

    // Every page of the section: the role gate first, then the navigation.
    // Pages read CI.allowed() before they load anything.
    function boot() {
        if (gate()) mountNav();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
    else boot();
})();
