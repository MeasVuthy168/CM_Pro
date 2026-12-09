// ========================================
// Credit Report — Productivity / Performance dashboard pieces (design
// "គ on top + ខ below"): the Comparison switch (Actual Only | Last
// Month | Plan), the 3-figure strip at the top, and each section card's
// comparison table (CO / FSRO / Digital / Total, or the plan metrics).
// Pure HTML builders — each page supplies its own figures.
// ========================================

window.CRPerf = (() => {
    const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
    const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const num = v => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const fmtNum = n => (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
    const compact = n => (window.CRTable ? CRTable.compact(n) : fmtNum(n));
    // Money carries "$" (UX phase 1), like Meeting Report / Portfolio.
    const usd = s => `$${s}`;

    // A figure as shown: % (fraction) as "8.55%", money as K / M when
    // asked, else the whole number.
    function fmt(v, f, short) {
        if (num(v) === null) return "—";
        if (f.pct) return `${(v * 100).toFixed(2)}%`;
        return f.money ? usd(short ? compact(v) : fmtNum(v)) : fmtNum(v);
    }

    // ▲ / ▼ now − last month: { html, cls } ("" when either is missing).
    // A % moves in points; risk = a rise is bad news (red).
    function delta(cur, prev, f, { withPct = false } = {}) {
        if (num(cur) === null || num(prev) === null) return { html: "", cls: "" };
        const d = cur - prev;
        const shown = f.pct ? Math.round(d * 10000) / 100 : Math.round(d);
        if (!shown) return { html: "0", cls: "" };
        const good = f.risk ? shown < 0 : shown > 0;
        const amount = f.pct ? Math.abs(shown).toFixed(2) : f.money ? usd(compact(Math.abs(d))) : fmtNum(Math.abs(shown));
        const rel = withPct && !f.pct && prev ? ` · ${Math.abs(d / prev * 100).toFixed(1)}%` : "";
        return { html: `<span class="cp-arrow">${shown > 0 ? "▲" : "▼"}</span>${amount}${rel}`, cls: good ? "good" : "bad" };
    }

    const chip = (html, cls) => (html ? `<span class="cp-chip${cls ? ` cp-${cls}` : ""}">${html}</span>` : "");

    // Achievement colour: green from 100%, amber from 80% (70% for
    // Disburse), red below.
    function achCls(ach, disb) {
        if (num(ach) === null) return "";
        return ach >= 1 ? "good" : ach >= (disb ? 0.7 : 0.8) ? "warn" : "bad";
    }

    function bar(ach, cls) {
        const w = Math.max(0, Math.min(100, (Number(ach) || 0) * 100));
        return `<div class="cp-prog"><i class="cp-${cls || "muted"}" style="width:${w.toFixed(0)}%"></i></div>`;
    }

    function ring(ach, cls) {
        const r = 15, c = 2 * Math.PI * r;
        const w = Math.max(0, Math.min(1, Number(ach) || 0));
        return `<svg class="cp-ring cp-${cls || "muted"}" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="${r}" class="cp-ring-bg"/>
          <circle cx="18" cy="18" r="${r}" class="cp-ring-fg" stroke-dasharray="${(w * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 18 18)"/>
          <text x="18" y="21" text-anchor="middle">${num(ach) === null ? "—" : Math.round(ach * 100) + "%"}</text></svg>`;
    }

    // The Comparison switch. modes: [{ key, label }]
    function switcher(modes, active) {
        return `<div class="cp-seg" role="tablist">${modes.map(m =>
            `<button type="button" role="tab" class="cp-seg-btn${m.key === active ? " on" : ""}" data-compare="${m.key}" aria-selected="${m.key === active}">${esc(m.label)}</button>`
        ).join("")}</div>`;
    }

    // The strip: [{ label, value (html), sub (html), ring (html) }]
    function strip(kpis) {
        return `<div class="cp-strip">${kpis.map(k => `
          <div class="cp-kpi">
            <div class="cp-kpi-label">${esc(k.label)}</div>
            ${k.ring || `<div class="cp-kpi-value">${k.value}</div>`}
            <div class="cp-kpi-sub">${k.sub || ""}</div>
          </div>`).join("")}</div>`;
    }

    // A row's class: bold for a total, indented for a part of the row above.
    const trCls = r => (r.total ? ' class="cp-total"' : r.sub ? ' class="cp-sub"' : "");

    // Actual Only: rows × fields. rows: [{ label, data, total }]
    function actualTable(rows, fields) {
        return `<table class="cp-table"><thead><tr><th></th>${fields.map(f => `<th>${esc(f.label)}</th>`).join("")}</tr></thead><tbody>
          ${rows.map(r => `<tr${trCls(r)}><td>${esc(r.label)}</td>${fields.map(f => {
              const v = get(r.data, f.k);
              return `<td>${f.pct && num(v) !== null && window.CRTable ? CRTable.parPill(v) : fmt(v, f)}</td>`;
          }).join("")}</tr>`).join("")}
        </tbody></table>`;
    }

    // Last Month: rows × (last | now | ±) of one field, then the other
    // fields' totals with their own ± under the table.
    // rows: [{ label, data, last, total }]
    function lastMonthTable(rows, field, { lastLabel, nowLabel }) {
        const body = rows.map(r => {
            const cur = get(r.data, field.k), prev = r.last ? get(r.last, field.k) : undefined;
            const d = delta(cur, prev, field);
            return `<tr${trCls(r)}><td>${esc(r.label)}</td><td>${fmt(prev, field, true)}</td><td class="cp-now">${fmt(cur, field, true)}</td><td class="cp-${d.cls}">${d.html || "—"}</td></tr>`;
        }).join("");
        return `<table class="cp-table"><thead><tr><th>${esc(field.label)}</th><th>${esc(lastLabel)}</th><th class="cp-now">${esc(nowLabel)}</th><th>±</th></tr></thead><tbody>${body}</tbody></table>`;
    }

    // "Loans 10,354 (▲ 212) · Clients 5,814 (▲ 98)" for the Total row.
    function lastMonthFoot(total, fields) {
        return fields.map(f => {
            const cur = get(total.data, f.k), prev = total.last ? get(total.last, f.k) : undefined;
            const d = delta(cur, prev, f);
            return `<span>${esc(f.label)} <b>${fmt(cur, f)}</b>${d.html ? ` <span class="cp-${d.cls}">(${d.html})</span>` : ""}</span>`;
        }).join("");
    }

    // Plan: one row per planned metric — Plan | Actual | % (a ceiling:
    // ± in points, ▼ = under it, good).
    // metrics: [{ label, m: { plan, actual, ach }, money, pctPts, lowerBetter, disb }]
    function planTable(metrics) {
        const v = (x, mt) => (num(x) === null ? "—" : mt.pctPts ? `${Number(x).toFixed(2)}%` : mt.money ? usd(compact(x)) : fmtNum(x));
        const body = metrics.map(mt => {
            const m = mt.m || {};
            let last;
            if (mt.lowerBetter) {
                const d = num(m.plan) !== null && num(m.actual) !== null ? Math.round((m.actual - m.plan) * 100) / 100 : null;
                const dv = d === null ? "" : mt.money ? usd(compact(Math.abs(d))) : Math.abs(d).toFixed(2);
                last = d === null ? "<td>—</td>" : `<td class="cp-${d <= 0 ? "good" : "bad"}"><span class="cp-arrow">${d > 0 ? "▲" : d < 0 ? "▼" : ""}</span>${dv}</td>`;
            } else {
                const cls = achCls(m.ach, mt.disb);
                last = num(m.ach) === null ? "<td>—</td>" : `<td class="cp-${cls}">${Math.round(m.ach * 100)}%</td>`;
            }
            // counts: #LD / #CIF of the figure (NPL Collect YTD).
            const sub = m.counts ? `<div class="cp-cnt">${fmtNum(m.counts.ld)} LD · ${fmtNum(m.counts.cif)} CIF</div>` : "";
            return `<tr><td>${esc(mt.label)}${sub}</td><td>${v(m.plan, mt)}</td><td class="cp-now">${v(m.actual, mt)}</td>${last}</tr>`;
        }).join("");
        return `<table class="cp-table"><thead><tr><th></th><th>${esc(t("creditreport.plan.plan"))}</th><th class="cp-now">${esc(t("creditreport.plan.actual"))}</th><th>%</th></tr></thead><tbody>${body}</tbody></table>`;
    }

    // ---- The page controller ----
    // One page's Comparison: the switch, the note under it, the strip
    // and every card's figures, re-drawn on each change. o:
    //   ids        { compare, note, strip, cards } element ids
    //   cats()     the cards: { key, fields: [{ k, label, money, pct,
    //              main }], risk, plan: [{ key, label, money, pctPts,
    //              lowerBetter, disb, head }] | null }
    //   rows(cat, last)  the card's table rows: [{ label, data, last,
    //              total, head }] — head = the row the big figure shows;
    //              last = last month's saved row (null = not loaded)
    //   current()  the figures the strip shows; strip: [{ label, k,
    //              money, pct, risk, plan, ring, sub(cur) }]
    //   toDate()   the report's OS date ("yyyy-mm-dd")
    //   loadLastMonth()  -> { info, row } (CRLastMonth info, saved row)
    //   loadPlan()  -> { data, metrics } (Plan vs Actual response, this
    //              page's metrics) — omit when the page has no plan
    //   planNote   the plan's scope, as a sentence
    //   lastMonthNote  anything more to say about last month, as a sentence
    function controller(o) {
        const st = { mode: "actual", lm: { state: "" }, plan: { state: "" } };
        const modes = [
            { key: "actual", label: t("creditreport.plan.compareActual") },
            { key: "lastMonth", label: t("creditreport.plan.compareLastMonth") }
        ];
        if (o.loadPlan) modes.push({ key: "plan", label: t("creditreport.plan.plan") });
        const fmtDate = d => {
            const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
            return m ? `${m[3]}-${m[2]}-${m[1]}` : "-";
        };
        const lmRow = () => (st.lm.state === "done" ? st.lm.row : null);
        const planOk = () => st.plan.state === "done" && st.plan.metrics;
        const planMetric = key => {
            const m = planOk() && st.plan.metrics[key];
            return m && num(m.plan) !== null ? m : null;
        };
        const loading = () => `<div class="cp-empty">${esc(t("common.loading"))}</div>`;

        async function ensure(kind) {
            const slot = st[kind];
            if (slot.state) return;
            slot.state = "loading";
            try {
                Object.assign(slot, kind === "lm" ? await o.loadLastMonth() : await o.loadPlan());
                slot.state = "done";
            } catch (e) {
                console.error(`${kind} failed:`, e);
                slot.state = "error";
            }
            render();
        }

        function headFigs(cat) {
            const rows = o.rows(cat, lmRow());
            const row = rows.find(r => r.head) || rows[rows.length - 1];
            const main = { ...cat.fields.find(f => f.main), risk: cat.risk };
            const parField = cat.fields.find(f => f.pct);
            const parV = parField ? get(row.data, parField.k) : null;
            const pill = parField && window.CRTable ? CRTable.parPill(parV) : "";
            const big = `<span class="cp-big">${fmt(get(row.data, main.k), main, true)}</span>`;
            if (st.mode === "lastMonth" && row.last) {
                const d = delta(get(row.data, main.k), get(row.last, main.k), main, { withPct: true });
                return big + pill + chip(d.html, d.cls);
            }
            if (st.mode === "plan" && planOk()) {
                const head = cat.plan && cat.plan.find(p => p.head);
                if (!head) return big + pill + chip(esc(t("creditreport.perf.noPlanSection")), "muted");
                const m = planMetric(head.key);
                if (!m) return big + pill;
                if (head.lowerBetter) {
                    // The PAR % shown (the page's own figure) against the ceiling.
                    const d = Math.round(((Number(parV) || 0) * 100 - m.plan) * 100) / 100;
                    return `${big}${pill}<span class="cp-of">${esc(t("creditreport.plan.planMax"))} ${Number(m.plan).toFixed(2)}%</span>${chip(`<span class="cp-arrow">${d > 0 ? "▲" : "▼"}</span>${Math.abs(d).toFixed(2)}`, d <= 0 ? "good" : "bad")}`;
                }
                return `<span class="cp-big">${fmt(m.actual, head, true)}</span><span class="cp-of">/ ${fmt(m.plan, head, true)}</span>${chip(num(m.ach) === null ? "" : `${Math.round(m.ach * 100)}%`, achCls(m.ach, head.disb))}`;
            }
            return big + pill;
        }

        function body(cat) {
            const rows = o.rows(cat, lmRow());
            // actualTitle: a title over the card's own figures (Write Off:
            // "Balance WO"), in every view.
            const title = cat.actualTitle ? `<div class="cp-subhead">${esc(cat.actualTitle)}</div>` : "";
            const actual = () => title + actualTable(rows, cat.fields);
            if (st.mode === "lastMonth") {
                if (st.lm.state !== "done" && st.lm.state !== "error") return loading();
                if (!lmRow()) return actual();
                const main = { ...cat.fields.find(f => f.main), risk: cat.risk };
                const others = cat.fields.filter(f => !f.main).map(f => ({ ...f, risk: cat.risk }));
                const head = rows.find(r => r.head) || rows[rows.length - 1];
                return title + lastMonthTable(rows, main, { lastLabel: CRLastMonth.shortDate(st.lm.info.date), nowLabel: CRLastMonth.shortDate(o.toDate()) })
                    + (others.length ? `<div class="cp-foot">${lastMonthFoot(head, others)}</div>` : "");
            }
            if (st.mode === "plan") {
                if (st.plan.state !== "done" && st.plan.state !== "error") return loading();
                if (!cat.plan) return `<div class="cp-empty">${esc(t("creditreport.perf.noPlanSection"))}</div>${actual()}`;
                // actualOnly: a figure with no plan of its own (WO Collected
                // This Period) — shown beside the planned ones, plan "—".
                const actualOf = key => {
                    const m = planOk() && st.plan.metrics[key];
                    return m && num(m.actual) !== null ? m : null;
                };
                const metrics = cat.plan.map(p => ({ ...p, m: planMetric(p.key) || (p.actualOnly ? actualOf(p.key) : null) })).filter(p => p.m);
                // No plan at all: the note at the top says so once.
                if (!metrics.some(p => !p.actualOnly)) return planOk() ? `<div class="cp-empty">${esc(t("creditreport.plan.noPlan"))}</div>${actual()}` : actual();
                const head = metrics.find(p => p.head && !p.lowerBetter);
                const cls = head && achCls(head.m.ach, head.disb);
                const top = head && num(head.m.ach) !== null
                    ? `<div class="cp-ach cp-${cls}">${bar(head.m.ach, cls)}<span>${Math.round(head.m.ach * 100)}%</span></div>`
                    : "";
                // planActual: the card's own figures (titled) under the plan
                // too (Write Off: Balance WO — approved 24/11/2026).
                const extra = cat.planActual ? actual() : "";
                return top + planTable(metrics) + extra;
            }
            return actual();
        }

        function stripHtml() {
            const cur = o.current();
            const last = st.mode === "lastMonth" ? lmRow() : null;
            const pl = st.mode === "plan" && planOk();
            return strip(o.strip.map(k => {
                const v = get(cur, k.k);
                const m = pl && k.plan ? planMetric(k.plan) : null;
                let sub = k.sub ? k.sub(cur) : "";
                if (last) {
                    const d = delta(v, get(last, k.k), k, { withPct: true });
                    sub = chip(d.html, d.cls);
                } else if (m && k.pct) {
                    sub = chip(`${esc(t("creditreport.plan.planMax"))} ${Number(m.plan).toFixed(2)}%`, (Number(v) || 0) * 100 <= m.plan ? "good" : "bad");
                } else if (m && k.ring) {
                    sub = `<span class="cp-muted">${fmt(m.actual, k, true)} / ${fmt(m.plan, k, true)}</span>`;
                } else if (m) {
                    sub = chip(`${Math.round(m.ach * 100)}% · ${fmt(m.plan, k, true)}`, achCls(m.ach));
                }
                return {
                    label: k.label,
                    value: k.pct && window.CRTable ? CRTable.parPill(v) : fmt(v, k, true),
                    ring: m && k.ring ? ring(m.ach, achCls(m.ach, true)) : "",
                    sub
                };
            }));
        }

        function note() {
            if (st.mode === "lastMonth") {
                if (st.lm.state === "error") return t("creditreport.lastMonth.loadFailed");
                if (st.lm.state !== "done") return t("common.loading");
                const info = st.lm.info;
                if (!info || !info.date || !st.lm.row) return t("creditreport.lastMonth.noSnapshot", { date: fmtDate(info && info.cutoff) });
                return [t("creditreport.perf.lmNote", { date: fmtDate(info.date) }), o.lastMonthNote || ""].join(" ").trim();
            }
            if (st.mode === "plan") {
                if (st.plan.state === "error") return t("creditreport.plan.loadFailed");
                if (st.plan.state !== "done") return t("creditreport.plan.loading");
                const d = st.plan.data;
                if (!st.plan.metrics || !d.hasPlan) return t("creditreport.plan.noPlan");
                const [y, m] = String(d.month || "").split("-");
                return [
                    t("creditreport.plan.noteMonth", { month: `${m}-${y}`, from: fmtDate(d.fromDate), to: fmtDate(d.toDate), done: d.daysDone, days: d.daysInMonth }),
                    o.planNote || "",
                    t("creditreport.perf.planRules")
                ].join(" ");
            }
            return "";
        }

        function render() {
            const box = document.getElementById(o.ids.compare);
            box.innerHTML = switcher(modes, st.mode);
            box.style.display = "";
            document.getElementById(o.ids.note).textContent = note();
            const stripEl = document.getElementById(o.ids.strip);
            stripEl.innerHTML = stripHtml();
            stripEl.style.display = "";
            const cats = o.cats();
            document.querySelectorAll(`#${o.ids.cards} .op-card`).forEach(card => {
                const cat = cats.find(c => c.key === card.dataset.key);
                if (!cat) return;
                card.querySelector(".cp-head-figs").innerHTML = headFigs(cat);
                card.querySelector(".cp-body").innerHTML = body(cat);
            });
        }

        // mode: "actual" | "lastMonth" | "plan"; kept in the URL (compare=).
        function set(mode) {
            st.mode = modes.some(m => m.key === mode) ? mode : "actual";
            const params = new URLSearchParams(location.search);
            if (st.mode === "actual") params.delete("compare"); else params.set("compare", st.mode);
            history.replaceState(history.state, "", `${location.pathname}?${params}`);
            if (st.mode === "lastMonth") ensure("lm");
            if (st.mode === "plan") ensure("plan");
            render();
        }

        document.getElementById(o.ids.compare).addEventListener("click", e => {
            const btn = e.target.closest("[data-compare]");
            if (btn) set(btn.dataset.compare);
        });

        // reset(): another officer / branch — what was loaded is not theirs.
        const reset = () => { st.lm = { state: "" }; st.plan = { state: "" }; };
        return { set, render, reset, start: () => set(new URLSearchParams(location.search).get("compare")) };
    }

    // The empty spots a card needs (cp-head-figs under its label, cp-body
    // under its head), filled by the controller.
    const headSlot = '<div class="cp-head-figs"></div>';
    const bodySlot = '<div class="cp-body"></div>';


    // ---- Page helpers shared by Branch / Officer Productivity and
    // Location / Product Performance (phase 3b, approved 24/11/2026): one
    // copy here instead of four; each page keeps its own names as one-line
    // wrappers (bpFmtNum → CRPerf.kit.fmtNum …).
    const kit = (() => {
        function escapeHtml(text) {
            const div = document.createElement("div");
            div.textContent = text == null ? "" : String(text);
            return div.innerHTML;
        }
        function fmtNum(n) {
            n = Number(n) || 0;
            return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
        }
        function fmtDateDMY(s) {
            if (!s) return "-";
            const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
            if (!m) return s;
            return `${m[3]}-${m[2]}-${m[1]}`;
        }
        function fmtDateDDMMYY(s) {
            if (!s) return "-";
            const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
            if (!m) return s;
            return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
        }
        function get(obj, path) {
            return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
        }
        function heatBucket(value, maxValue) {
            if (!value || value <= 0 || !maxValue) return 0;
            const pct = value / maxValue;
            if (pct > 0.7) return 4;
            if (pct > 0.45) return 3;
            if (pct > 0.2) return 2;
            return 1;
        }
        function heatDow() {
            return [
                t("creditreport.compare.dowSun"), t("creditreport.compare.dowMon"), t("creditreport.compare.dowTue"),
                t("creditreport.compare.dowWed"), t("creditreport.compare.dowThu"), t("creditreport.compare.dowFri"),
                t("creditreport.compare.dowSat")
            ];
        }
        function shiftMonthKey(anchorKey, delta) {
            const [y, m] = anchorKey.split("-").map(Number);
            const d = new Date(y, m - 1 + delta, 1);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
        }
        function skeletonHtml() {
            return `<div class="op-skel-line" style="width:90%"></div>
                     <div class="op-skel-line" style="width:75%"></div>
                     <div class="op-skel-line" style="width:82%"></div>`;
        }
        function toDMY(yyyymmdd) {
            const [y, m, d] = yyyymmdd.split("-");
            return `${d}-${m}-${y}`;
        }
        function wireDisburseNav(container, onNavigate) {
            container.querySelectorAll(".op-heat-nav-btn").forEach(btn => {
                btn.addEventListener("click", e => {
                    e.stopPropagation();
                    onNavigate(btn.dataset.dir === "next" ? 1 : -1);
                });
            });
        }
        function tableThHtml(col) {
            return `<th data-sort-key="${col.key}" data-sort-type="${col.type}">${escapeHtml(col.label)}</th>`;
        }
        function tableTdHtml(col, row) {
            const v = row[col.key];
            if (v === "" || v == null) return "<td></td>";
            if (col.type === "number") return `<td>${escapeHtml(fmtNum(v))}</td>`;
            if (col.type === "date") return `<td>${escapeHtml(fmtDateDMY(v))}</td>`;
            // Name is a frozen, width-capped column: the full name on hover.
            if (col.key === "name") return `<td title="${escapeHtml(v)}">${escapeHtml(v)}</td>`;
            return `<td>${escapeHtml(v)}</td>`;
        }
        function errorHtml(err) {
            return `<div class="op-state op-state-error">${escapeHtml((err && err.message) || t("voice.genericError"))}</div>`;
        }
        function exportRowsToExcel(rows, cols, filenamePrefix) {
            if (typeof XLSX === "undefined") {
                if (typeof showToast === "function") showToast(t("creditreport.detail.excelLibFailed"), "error");
                return;
            }
            if (!rows.length) {
                if (typeof showToast === "function") showToast(t("creditreport.detail.nothingToExport"), "warning");
                return;
            }
            const sheetData = rows.map((r, i) => {
                const out = { [t("creditreport.productivity.colNo")]: i + 1 };
                cols.forEach(c => {
                    const v = r[c.key];
                    out[c.label] = c.type === "date" ? fmtDateDMY(v) : (v === "" || v == null ? "" : v);
                });
                return out;
            });
            const ws = XLSX.utils.json_to_sheet(sheetData);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Clients");
            const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "");
            XLSX.writeFile(wb, `${filenamePrefix}_${stamp}.xlsx`);
        }
        function showHeatTooltip(cell, tooltip) {
            const date = cell.dataset.date;
            const value = Number(cell.dataset.value);
            const count = Number(cell.dataset.count);
            const [, mm, dd] = date.split("-");
            tooltip.innerHTML = `<span class="op-heat-tt-date">${dd}-${mm}:</span> ` + (
                value > 0 ? `${fmtNum(value)} · ${t("creditreport.productivity.loanCount", { count })}` : t("creditreport.productivity.noDisbursement")
            );
            tooltip.classList.add("show");
        }
        // ---- Client-list column filters (owner, 10/12/2026) ----
        // A funnel in each sortable header of a client list opens the same
        // sheet as the Daily Monitoring reports (cr-colf-* styles in
        // cr-table.css): the column's values among the rows the other
        // filters keep, search, Select all, sort. Filters work on the rows'
        // data as the table shows it; a bar with Reset shows while any is on.
        //   const lf = kit.listFilter({ cols, onChange(), onSort(key, type, dir) });
        //   lf.apply(rows)        — the rows kept (.filtered = true when any filter is on)
        //   lf.decorate(container) — funnels into the container's header
        //   lf.barHtml(shown, total) / lf.paintBar(container, shown, total)
        function cellText(col, row) {
            const v = row[col.key];
            if (v === "" || v == null) return "";
            if (col.type === "number") return fmtNum(v);
            if (col.type === "date") return fmtDateDMY(v);
            return String(v).trim();
        }
        function noMatchRow(span) {
            return `<tr class="cr-lf-nomatch"><td colspan="${span}">${escapeHtml(t("creditreport.lf.noMatch"))}</td></tr>`;
        }
        const LF_MAX = 500;
        let lfSheet = null, lfCur = null;
        function lfEnsureSheet() {
            if (lfSheet) return lfSheet;
            lfSheet = document.createElement("div");
            lfSheet.className = "cr-colf-wrap cr-lf-wrap";
            lfSheet.hidden = true;
            lfSheet.innerHTML = `
                <div class="cr-colf-dim" data-lf-close></div>
                <div class="cr-colf-sheet" role="dialog" aria-modal="true">
                    <div class="cr-colf-head"><b class="cr-colf-title"></b><button type="button" class="cr-colf-x" data-lf-close aria-label="Close">✕</button></div>
                    <div class="cr-colf-sort"><button type="button" data-lf-sort="1"></button><button type="button" data-lf-sort="-1"></button></div>
                    <input type="search" class="cr-colf-search" autocomplete="off">
                    <label class="cr-colf-all"><input type="checkbox"> <span></span></label>
                    <div class="cr-colf-list"></div>
                    <div class="cr-colf-more"></div>
                    <div class="cr-colf-actions"><button type="button" class="cr-colf-clear"></button><button type="button" class="cr-colf-ok"></button></div>
                </div>`;
            document.body.appendChild(lfSheet);
            const close = () => { lfSheet.hidden = true; document.body.classList.remove("cr-colf-open"); };
            const done = () => { close(); lfCur.lf._changed(); };
            lfSheet.addEventListener("click", e => {
                if (e.target.closest("[data-lf-close]")) return close();
                const s = e.target.closest("[data-lf-sort]");
                if (s) { close(); return lfCur.lf._sort(lfCur.col, Number(s.dataset.lfSort)); }
                if (e.target.closest(".cr-colf-clear")) { lfCur.lf._filters.delete(lfCur.col.key); return done(); }
                if (e.target.closest(".cr-colf-ok")) {
                    if (!lfCur.checked.size) return;
                    if (lfCur.all.every(x => lfCur.checked.has(x.v))) lfCur.lf._filters.delete(lfCur.col.key);
                    else lfCur.lf._filters.set(lfCur.col.key, new Set(lfCur.checked));
                    return done();
                }
            });
            lfSheet.querySelector(".cr-colf-list").addEventListener("change", e => {
                const cb = e.target.closest("input[data-v]");
                if (!cb) return;
                if (cb.checked) lfCur.checked.add(cb.dataset.v); else lfCur.checked.delete(cb.dataset.v);
                lfSyncAll();
            });
            lfSheet.querySelector(".cr-colf-all input").addEventListener("change", e => {
                lfVisible().forEach(x => { if (e.target.checked) lfCur.checked.add(x.v); else lfCur.checked.delete(x.v); });
                lfRenderList();
            });
            lfSheet.querySelector(".cr-colf-search").addEventListener("input", e => { lfCur.q = e.target.value.trim().toLowerCase(); lfRenderList(); });
            document.addEventListener("keydown", e => { if (e.key === "Escape" && !lfSheet.hidden) close(); });
            return lfSheet;
        }
        const lfVisible = () => (lfCur.q ? lfCur.all.filter(x => (x.v || t("creditreport.colf.blank")).toLowerCase().includes(lfCur.q)) : lfCur.all);
        function lfSyncAll() {
            const vis = lfVisible();
            const box = lfSheet.querySelector(".cr-colf-all input");
            const n = vis.filter(x => lfCur.checked.has(x.v)).length;
            box.checked = vis.length > 0 && n === vis.length;
            box.indeterminate = n > 0 && n < vis.length;
            lfSheet.querySelector(".cr-colf-ok").disabled = lfCur.checked.size === 0;
        }
        function lfRenderList() {
            const vis = lfVisible();
            lfSheet.querySelector(".cr-colf-all span").textContent = t(lfCur.q ? "creditreport.colf.selectAllResults" : "creditreport.colf.selectAll");
            lfSheet.querySelector(".cr-colf-list").innerHTML = vis.length ? vis.slice(0, LF_MAX).map(x => `
                <label class="cr-colf-item"><input type="checkbox" data-v="${escapeHtml(x.v)}" ${lfCur.checked.has(x.v) ? "checked" : ""}>
                    <span class="cr-colf-v${x.v ? "" : " blank"}">${escapeHtml(x.v || t("creditreport.colf.blank"))}</span><small>${x.n.toLocaleString()}</small></label>`).join("")
                : `<div class="cr-colf-none">${escapeHtml(t("creditreport.colf.none"))}</div>`;
            lfSheet.querySelector(".cr-colf-more").textContent = vis.length > LF_MAX ? `… +${(vis.length - LF_MAX).toLocaleString()}` : "";
            lfSyncAll();
        }
        function listFilter({ cols, rows, onChange, onSort }) {
            const filters = new Map();   // key -> Set of cell texts kept
            const colOf = key => cols.find(c => c.key === key);
            const keeps = (row, exceptKey) => {
                for (const [key, set] of filters) {
                    if (key === exceptKey) continue;
                    const col = colOf(key);
                    if (col && !set.has(cellText(col, row))) return false;
                }
                return true;
            };
            const lf = {
                _filters: filters,
                _changed() { onChange && onChange(); },
                _sort(col, dir) { onSort && onSort(col.key, col.type, dir); },
                active: () => filters.size > 0,
                apply(list) {
                    if (!filters.size) return list;
                    const out = list.filter(r => keeps(r, null));
                    out.filtered = true;
                    if (list.overdueAsOf !== undefined) out.overdueAsOf = list.overdueAsOf;
                    return out;
                },
                reset() { filters.clear(); onChange && onChange(); },
                open(key) {
                    const col = colOf(key);
                    if (!col) return;
                    lfEnsureSheet();
                    const counts = new Map();
                    rows.forEach(r => { if (!keeps(r, key)) return; const v = cellText(col, r); counts.set(v, (counts.get(v) || 0) + 1); });
                    const active = filters.get(key);
                    if (active) active.forEach(v => { if (!counts.has(v)) counts.set(v, 0); });
                    const all = [...counts.keys()].sort((a, b) => {
                        if (a === "") return 1;
                        if (b === "") return -1;
                        if (col.type === "number") { const x = parseFloat(a.replace(/[^0-9.\-]/g, "")), y = parseFloat(b.replace(/[^0-9.\-]/g, "")); if (!isNaN(x) && !isNaN(y)) return x - y; }
                        if (col.type === "date") { const k = v => v.split(/[-/]/).reverse().join(""); return k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0; }
                        return a.localeCompare(b);
                    }).map(v => ({ v, n: counts.get(v) }));
                    lfCur = { lf, col, all, q: "", checked: new Set(active ? [...active] : all.map(x => x.v)) };
                    lfSheet.querySelector(".cr-colf-title").textContent = col.label;
                    lfSheet.querySelector('[data-lf-sort="1"]').textContent = t(col.type === "text" ? "creditreport.colf.sortAZ" : "creditreport.colf.sortAsc");
                    lfSheet.querySelector('[data-lf-sort="-1"]').textContent = t(col.type === "text" ? "creditreport.colf.sortZA" : "creditreport.colf.sortDesc");
                    lfSheet.querySelector(".cr-colf-sort").hidden = !onSort;
                    const clear = lfSheet.querySelector(".cr-colf-clear");
                    clear.textContent = t("creditreport.colf.clear");
                    clear.disabled = !active;
                    lfSheet.querySelector(".cr-colf-ok").textContent = t("creditreport.colf.ok");
                    const search = lfSheet.querySelector(".cr-colf-search");
                    search.value = "";
                    search.placeholder = t("creditreport.colf.search");
                    lfRenderList();
                    lfSheet.hidden = false;
                    document.body.classList.add("cr-colf-open");
                },
                decorate(container) {
                    container.querySelectorAll("thead th[data-sort-key]").forEach(th => {
                        let btn = th.querySelector(":scope > .cr-lf-btn");
                        if (!btn) {
                            btn = document.createElement("button");
                            btn.type = "button";
                            btn.className = "cr-colf-btn cr-lf-btn";
                            btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg>';
                            // the header's own click sorts: the funnel only opens the sheet
                            btn.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); lf.open(th.dataset.sortKey); });
                            th.appendChild(btn);
                        }
                        const on = filters.has(th.dataset.sortKey);
                        btn.classList.toggle("on", on);
                        btn.title = t("creditreport.colf.open");
                        btn.setAttribute("aria-label", t("creditreport.colf.open"));
                        th.classList.toggle("cr-colf-active", on);
                    });
                },
                barHtml(shown, total) {
                    return `<span class="cr-lf-bar"${filters.size ? "" : " hidden"}>${filters.size ? lf._barInner(shown, total) : ""}</span>`;
                },
                _barInner(shown, total) {
                    return `<span class="cr-lf-count">${escapeHtml(t("creditreport.lf.filtered", { shown: shown.toLocaleString(), total: total.toLocaleString() }))}</span>`
                        + `<button type="button" class="cr-lf-reset"><span aria-hidden="true">⟲</span> ${escapeHtml(t("creditreport.lf.reset"))}</button>`;
                },
                paintBar(container, shown, total) {
                    const bar = container.querySelector(".cr-lf-bar");
                    if (!bar) return;
                    bar.hidden = !filters.size;
                    bar.innerHTML = filters.size ? lf._barInner(shown, total) : "";
                },
                // Reset clicks inside the container go to its current list
                // (the container is re-used when the list is drawn again).
                wire(container) {
                    container._lf = lf;
                    if (container._lfWired) return;
                    container._lfWired = true;
                    container.addEventListener("click", e => { if (e.target.closest(".cr-lf-reset") && container._lf) container._lf.reset(); });
                }
            };
            return lf;
        }
        return { escapeHtml, fmtNum, fmtDateDMY, fmtDateDDMMYY, get, heatBucket, heatDow, shiftMonthKey, skeletonHtml, toDMY, wireDisburseNav, tableThHtml, tableTdHtml, errorHtml, exportRowsToExcel, showHeatTooltip, listFilter, noMatchRow };
    })();
    return { fmt, delta, chip, achCls, bar, ring, switcher, strip, actualTable, lastMonthTable, lastMonthFoot, planTable, compact, controller, headSlot, bodySlot, kit };
})();
