/* =====================================================
   arrears-chart.js — Daily Arrears › ⋮ › "Chart" (owner, 29/11/2026)
   A comparison of the rows the page shows now (every filter, the search
   and the column filters — currentRows), grouped by one of the filter
   fields: Branch, Responsible Officer, Deputy / FSRO, Own Officer (ID),
   Credit Classification, Promise Status, or one of the "Other" ones.
   Measured as # LD, # CIF or OS $; each bar can be split by Credit
   Classification or Promise Status. Horizontal bars, biggest first (the
   fixed-order fields keep their order); past 15 groups the rest are one
   "Others" bar until "Show all". A tap opens the group's figures and
   "Filter the table to this". Screenshot → clipboard (CRShot).
   Uses arrears.js's globals: currentRows, filterEls, filterVals,
   filterLabel, optionText, setFilterValues, FILTER_CHIP_KEYS.
   ===================================================== */
(function () {
    const sheet = document.getElementById("arrChartSheet");
    const dim = document.getElementById("arrChartDim");
    if (!sheet || !dim) return;
    const $ = id => document.getElementById(id);
    const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const TOP = 15;
    const NOT_YET = "មិនទាន់សន្យា";
    const CLASS_ORDER = ["Normal", "Special Mention", "Sub Standard", "Doubtful", "Loss"];
    const PROMISE_ORDER = [NOT_YET, "Today_Payment", "Upcoming_left", "Expired"];
    const normClass = c => (c === "Sub-Standard" ? "Sub Standard" : c);
    // "Upcoming_left: 3 Days" / "Expired: 2 Days" → its status (the
    // filter matches the same way, by "contains").
    const promiseOf = r => {
        if (!r.akSolution) return NOT_YET;
        const v = String(r.promiseStatus || "").toLowerCase();
        return PROMISE_ORDER.slice(1).find(o => v.includes(o.toLowerCase())) || r.promiseStatus || "";
    };

    // Compare-by fields: the row value, and the filter it maps to.
    const DIMS = [
        { key: "branch", of: r => r.branch },
        { key: "officerResponse", of: r => r.coResponse },
        { key: "teamLeader", of: r => r.teamLeader },
        { key: "officerOwner", of: r => r.coId },
        { key: "class", of: r => normClass(r.class), order: CLASS_ORDER },
        { key: "promiseStatus", of: promiseOf, order: PROMISE_ORDER },
        { key: "currency", of: r => r.ccy, other: true },
        { key: "osClassify", of: r => r.osClassify, other: true },
        { key: "pd", of: r => r.pd, other: true },
        { key: "occupation", of: r => r.occu, other: true },
        { key: "productType", of: r => r.product, other: true }
    ];
    const STACKS = {
        class: { of: r => normClass(r.class), order: CLASS_ORDER, colors: ["#2E9E5B", "#E0B21B", "#EF8A2B", "#D94848", "#8E1F2F"] },
        promiseStatus: { of: promiseOf, order: PROMISE_ORDER, colors: ["#8A94A6", "#3987E5", "#22A39A", "#D94848"] }
    };
    const MEASURES = ["ld", "cif", "os"];
    const state = { dim: "branch", measure: "ld", stack: "", all: false, open: -1, other: false };

    const blank = () => t("arrears.chart.blank");
    const valueText = (dimKey, v) => {
        if (!v) return blank();
        const el = filterEls[dimKey];
        const txt = el && typeof optionText === "function" ? optionText(el, v) : v;
        return txt || v;
    };
    const fmtMeasure = (m, n) => (m === "os" ? `$${compact(n)}` : Math.round(n).toLocaleString());
    function compact(n) {
        const a = Math.abs(n);
        if (a >= 1e6) return (n / 1e6).toFixed(2) + "M";
        if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
        return Math.round(n).toLocaleString();
    }
    const money = n => `$${Math.round(n).toLocaleString()}`;

    // { ld, cif:Set, os } per key
    function tally(rows, of) {
        const m = new Map();
        for (const r of rows) {
            const k = of(r) || "";
            let g = m.get(k);
            if (!g) m.set(k, (g = { ld: 0, cif: new Set(), os: 0, rows: [] }));
            g.ld++;
            if (r.cif) g.cif.add(r.cif);
            g.os += parseFloat(r.osUsd) || 0;
            g.rows.push(r);
        }
        return m;
    }
    const measureOf = (g, m) => (m === "cif" ? g.cif.size : g[m]);

    function groups() {
        const d = DIMS.find(x => x.key === state.dim);
        const rows = typeof currentRows !== "undefined" ? currentRows : [];
        const m = tally(rows, d.of);
        let list = [...m.entries()].map(([k, g]) => ({ key: k, label: valueText(d.key, k), g }));
        if (d.order) {
            const idx = k => { const i = d.order.indexOf(k); return i < 0 ? 99 : i; };
            list.sort((a, b) => idx(a.key) - idx(b.key) || a.label.localeCompare(b.label));
        } else {
            list.sort((a, b) => measureOf(b.g, state.measure) - measureOf(a.g, state.measure) || a.label.localeCompare(b.label));
        }
        let more = 0;
        if (!d.order && !state.all && list.length > TOP + 1) {
            const rest = list.slice(TOP);
            more = rest.length;
            const g = { ld: 0, cif: new Set(), os: 0, rows: [] };
            for (const x of rest) {
                g.ld += x.g.ld; g.os += x.g.os; g.rows.push(...x.g.rows);
                x.g.cif.forEach(c => g.cif.add(c));
            }
            list = [...list.slice(0, TOP), { key: null, label: t("arrears.chart.others", { n: rest.length }), g, others: true }];
        }
        const total = { ld: rows.length, cif: new Set(rows.map(r => r.cif).filter(Boolean)).size, os: rows.reduce((s, r) => s + (parseFloat(r.osUsd) || 0), 0) };
        return { list, more, total, d };
    }

    function segments(g) {
        const s = STACKS[state.stack];
        if (!s) return null;
        const m = tally(g.rows, s.of);
        const out = s.order.map((k, i) => ({ key: k, color: s.colors[i], g: m.get(k) })).filter(x => x.g);
        const rest = [...m.keys()].filter(k => !s.order.includes(k));
        if (rest.length) {
            const r = { ld: 0, cif: new Set(), os: 0, rows: [] };
            rest.forEach(k => { const x = m.get(k); r.ld += x.ld; r.os += x.os; x.cif.forEach(c => r.cif.add(c)); });
            out.push({ key: "", color: "#B8C0CF", g: r });
        }
        return out;
    }

    // ---------- render ----------
    function renderControls() {
        const chip = (attr, v, label, on) => `<button type="button" class="arr-fchip${on ? " on" : ""}" ${attr}="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
        const main = DIMS.filter(d => !d.other);
        const other = DIMS.filter(d => d.other);
        const otherOn = other.some(d => d.key === state.dim);
        $("arrChartDims").innerHTML = main.map(d => chip("data-dim", d.key, filterLabel(d.key), d.key === state.dim)).join("")
            + `<button type="button" class="arr-fchip arr-chart-more${otherOn ? " on" : ""}" data-other="1" aria-expanded="${state.other || otherOn}">${esc(t("arrears.chart.other"))} ${state.other || otherOn ? "▴" : "▾"}</button>`;
        const ot = $("arrChartOther");
        ot.hidden = !(state.other || otherOn);
        ot.innerHTML = other.map(d => chip("data-dim", d.key, filterLabel(d.key), d.key === state.dim)).join("");
        $("arrChartMeasure").innerHTML = MEASURES.map(m => `<button type="button" class="arr-chart-tab${m === state.measure ? " on" : ""}" data-measure="${m}" role="tab" aria-selected="${m === state.measure}">${esc(t(`arrears.chart.m_${m}`))}</button>`).join("");
        const stacks = ["", "class", "promiseStatus"].filter(k => k !== state.dim);
        if (!stacks.includes(state.stack)) state.stack = "";
        $("arrChartStack").innerHTML = stacks.map(k => chip("data-stack", k, k ? filterLabel(k) : t("arrears.chart.none"), k === state.stack)).join("");
    }

    function renderFilters(total) {
        const keys = (typeof FILTER_CHIP_KEYS !== "undefined" ? FILTER_CHIP_KEYS : []).filter(k => filterVals(k).length);
        const chips = keys.map(k => {
            const v = filterVals(k);
            return `<span class="arr-chart-fchip"><b>${esc(filterLabel(k))}:</b> ${esc(valueText(k, v[0]))}${v.length > 1 ? ` +${v.length - 1}` : ""}</span>`;
        });
        const kw = filterEls.keyword && filterEls.keyword.value.trim();
        if (kw) chips.push(`<span class="arr-chart-fchip">🔍 ${esc(kw)}</span>`);
        const col = window.ArrColFilter ? ArrColFilter.active() : [];
        col.forEach(k => chips.push(`<span class="arr-chart-fchip"><b>${esc(ArrColFilter.label(k))}</b> ▾</span>`));
        $("arrChartBasis").innerHTML = `
            <div class="arr-chart-total">${esc(t("arrears.chart.basis"))} <b>${total.ld.toLocaleString()} LD</b> · <b>${total.cif.toLocaleString()} CIF</b> · <b>$${compact(total.os)}</b></div>
            <div class="arr-chart-fchips">${chips.length ? chips.join("") : `<span class="arr-chart-fchip">${esc(t("arrears.chart.noFilter"))}</span>`}</div>`;
    }

    function render() {
        renderControls();
        const { list, more, total, d } = groups();
        renderFilters(total);
        const asOf = document.getElementById("lastUploadAt");
        $("arrChartShotSub").textContent = `${t("arrears.chart.compareBy")}: ${filterLabel(state.dim)} · ${t(`arrears.chart.m_${state.measure}`)}${state.stack ? ` · ${t("arrears.chart.splitBy")}: ${filterLabel(state.stack)}` : ""}`;
        $("arrChartAsOf").textContent = asOf && asOf.textContent.trim() !== "-" ? `· ${asOf.textContent.trim()}` : "";
        const m = state.measure;
        const max = Math.max(1, ...list.map(x => measureOf(x.g, m)));
        const whole = Math.max(1, total[m]);
        const legend = STACKS[state.stack];
        $("arrChartLegend").innerHTML = legend ? legend.order.map((k, i) => `<span><i style="background:${legend.colors[i]}"></i>${esc(valueText(state.stack, k))}</span>`).join("") : "";
        $("arrChartLegend").hidden = !legend;
        $("arrChartBars").innerHTML = list.length ? list.map((x, i) => {
            const v = measureOf(x.g, m);
            const segs = segments(x.g);
            const inner = segs
                ? segs.map(s => `<i style="flex-grow:${measureOf(s.g, m)};background:${s.color}"></i>`).join("")
                : `<i class="arr-chart-fill"></i>`;
            const open = state.open === i;
            return `
            <li class="arr-chart-row${open ? " open" : ""}${x.others ? " others" : ""}">
                <button type="button" class="arr-chart-hit" data-i="${i}" aria-expanded="${open}">
                    <span class="arr-chart-name">${esc(x.label)}</span>
                    <span class="arr-chart-val">${fmtMeasure(m, v)} <small>${((v / whole) * 100).toFixed(1)}%</small></span>
                    <span class="arr-chart-track"><span class="arr-chart-bar" style="width:${Math.max(1.5, (v / max) * 100)}%">${inner}</span></span>
                </button>
                ${open ? detail(x, segs, d) : ""}
            </li>`;
        }).join("") : `<li class="arr-chart-empty">${esc(t("arrears.chart.empty"))}</li>`;
        $("arrChartShowAll").hidden = !more && !state.all;
        $("arrChartShowAll").textContent = state.all ? t("arrears.chart.showTop", { n: TOP }) : t("arrears.chart.showAll", { n: more + TOP });
        // the table: every group's three figures
        $("arrChartTable").innerHTML = `
            <thead><tr><th>${esc(filterLabel(d.key))}</th><th>LD</th><th>CIF</th><th>OS $</th><th>%</th></tr></thead>
            <tbody>${list.map(x => `<tr${x.others ? ' class="others"' : ""}><td>${esc(x.label)}</td><td>${x.g.ld.toLocaleString()}</td><td>${x.g.cif.size.toLocaleString()}</td><td>${money(x.g.os)}</td><td>${((measureOf(x.g, m) / whole) * 100).toFixed(1)}%</td></tr>`).join("")}</tbody>
            <tfoot><tr><td>${esc(t("arrears.chart.total"))}</td><td>${total.ld.toLocaleString()}</td><td>${total.cif.toLocaleString()}</td><td>${money(total.os)}</td><td>100%</td></tr></tfoot>`;
    }

    function detail(x, segs, d) {
        const canFilter = !x.others && x.key;
        const split = segs ? `<ul class="arr-chart-split">${segs.map(s => `<li><i style="background:${s.color}"></i>${esc(s.key ? valueText(state.stack, s.key) : blank())}<b>${fmtMeasure(state.measure, measureOf(s.g, state.measure))}</b></li>`).join("")}</ul>` : "";
        return `<div class="arr-chart-detail">
            <div class="arr-chart-figs"><span>LD <b>${x.g.ld.toLocaleString()}</b></span><span>CIF <b>${x.g.cif.size.toLocaleString()}</b></span><span>OS <b>${money(x.g.os)}</b></span></div>
            ${split}
            ${canFilter ? `<button type="button" class="arr-chart-apply" data-filter="${esc(x.key)}">${esc(t("arrears.chart.filterTo", { v: x.label }))}</button>` : ""}
        </div>`;
    }

    // ---------- actions ----------
    function setOpen(open) {
        sheet.hidden = !open;
        dim.hidden = !open;
        document.body.classList.toggle("arr-fsheet-open", open);
        if (open) { state.open = -1; render(); sheet.querySelector(".arr-fsheet-body").scrollTop = 0; }
    }

    function filterTo(value) {
        const key = state.dim;
        const el = filterEls[key];
        if (!el) return;
        setOpen(false);
        // the same path as picking it in the filter sheet
        setFilterValues(key, [value]);
    }

    sheet.addEventListener("click", async e => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.dim) { state.dim = b.dataset.dim; state.all = false; state.open = -1; render(); }
        else if (b.dataset.other) { state.other = !state.other; renderControls(); }
        else if (b.dataset.measure) { state.measure = b.dataset.measure; state.open = -1; render(); }
        else if (b.dataset.stack !== undefined) { state.stack = b.dataset.stack; render(); }
        else if (b.dataset.i !== undefined) { const i = Number(b.dataset.i); state.open = state.open === i ? -1 : i; render(); }
        else if (b.dataset.filter !== undefined) filterTo(b.dataset.filter);
        else if (b.id === "arrChartShowAll") { state.all = !state.all; state.open = -1; render(); }
        else if (b.id === "arrChartClose") setOpen(false);
        else if (b.id === "arrChartShot") shot(b);
    });
    dim.addEventListener("click", () => setOpen(false));
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !sheet.hidden) setOpen(false); });
    document.getElementById("btnArrChart")?.addEventListener("click", () => {
        document.getElementById("arrearsMenuDropdown")?.classList.remove("show");
        setOpen(true);
    });
    window.addEventListener("cm-language-changed", () => { if (!sheet.hidden) render(); });

    async function shot(btn) {
        if (!window.CRShot) return;
        const was = state.open;
        if (was >= 0) { state.open = -1; render(); }
        btn.disabled = true;
        try {
            const name = `arrears-${state.dim}-${state.measure}.png`;
            const how = await CRShot.capture($("arrChartShotArea"), name, { keepWidth: true, ignore: ["arr-chart-noshot"], onclone: () => {} });
            const msg = { copied: "arrears.chart.shotCopied", shared: "arrears.chart.shotShared", saved: "arrears.chart.shotSaved" }[how];
            if (msg && window.CMToast) CMToast.show({ type: "success", title: t(msg), message: "", duration: 2500 });
        } catch (err) {
            console.error("arrears chart screenshot failed:", err);
            if (window.CMToast) CMToast.show({ type: "error", title: t("arrears.chart.shotFailed"), message: "", duration: 3000 });
        } finally {
            btn.disabled = false;
        }
    }

    // for tests
    window.ArrChart = { open: () => setOpen(true), state, groups };
})();
