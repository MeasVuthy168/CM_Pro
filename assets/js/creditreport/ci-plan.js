// ========================================
// Credit Portfolio Intelligence — Plan vs actual (shared)
// The Monthly Plan the Daily Monitoring reports already use, read from
// the same endpoints (nothing recalculated here):
//   GET /api/creditreport/plan-vs-actual          branch plan, month to date
//   GET /api/creditreport/officer-plan-vs-actual  officer plan (Own figures)
// For several branches the rows are added up the way the server's Total
// is: counts and amounts summed, a % weighted by Loan Outstanding (actual
// by actual OS, plan by planned OS); a plan only when every row has it.
//   CIPlan.branch(branches)  → { month, toDate, daysDone, daysInMonth, hasPlan, metrics } | null
//   CIPlan.officers()        → { month, rows: [{ id, metrics }] } | null
//   CIPlan.table(p, opts)    → <table> inner HTML (Actual | Plan | Achievement)
// ========================================
(function () {
    const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
    const token = () => localStorage.getItem("token") || sessionStorage.getItem("token");
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const num = n => (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
    const money = n => (Number(n) < 0 ? "−$" : "$") + num(Math.abs(Number(n) || 0));

    // Shown in this order; kind: amount | count | pct (0-100, lower is better)
    const METRICS = [
        { key: "osAmount", kind: "amount", label: "creditreport.plan.m.osAmount" },
        { key: "osCount", kind: "count", label: "creditreport.plan.m.osCount" },
        { key: "osClients", kind: "count", label: "creditreport.plan.m.osClients" },
        // KHR loans / loans ≤ $50,000: outstanding (USD) of those loans.
        { key: "osKhr", kind: "amount", label: "creditreport.plan.khr" },
        { key: "osSmall", kind: "amount", label: "creditreport.plan.small" },
        { key: "disbAmount", kind: "amount", label: "creditreport.plan.m.disbAmount", toDate: true },
        { key: "disbCount", kind: "count", label: "creditreport.plan.m.disbCount", toDate: true },
        // Loan Disburse by LOS: a yearly plan against the year to date.
        { key: "losCount", kind: "count", label: "creditreport.plan.m.losCount", yearly: true },
        { key: "nbcOverduePct", kind: "pct", label: "creditreport.plan.m.parPct" },
        { key: "nplPct", kind: "pct", label: "creditreport.plan.m.nplPct" },
        { key: "woCollected", kind: "amount", label: "creditreport.plan.m.woCollected", yearly: true },
        // WO Collected This Period: interest + principal, month to date —
        // no plan of its own (approved 23/11/2026).
        { key: "woCollectedPeriod", kind: "amount", label: "creditreport.plan.m.woCollectedPeriod", period: true },
        // WO YTD $ (branch plan): write-offs' principal from 1 January — a
        // yearly ceiling, at or under the plan is good.
        { key: "woYtd", kind: "amount", label: "creditreport.plan.m.woYtd", yearly: true, lowerBetter: true }
    ];

    const cache = new Map();
    async function get(path) {
        if (cache.has(path)) return cache.get(path);
        const p = (async () => {
            try {
                const res = await fetch(`${API.BASE_URL}${path}`, { headers: { Authorization: `Bearer ${token()}` } });
                const body = await res.json().catch(() => ({}));
                return res.ok && body.ok ? body : null;
            } catch (e) {
                console.error("plan load failed:", e);
                return null;
            }
        })();
        cache.set(path, p);
        return p;
    }

    function combine(rows) {
        const out = {};
        const os = r => (r.metrics.osAmount || {}).actual || 0;
        const osPlan = r => (r.metrics.osAmount || {}).plan;
        for (const m of METRICS) {
            const cells = rows.map(r => r.metrics[m.key] || {});
            let actual = null, plan = null, expected = null;
            if (m.kind === "pct") {
                const w = rows.reduce((s, r) => s + os(r), 0);
                if (w && cells.every(c => c.actual !== null && c.actual !== undefined)) actual = rows.reduce((s, r, i) => s + cells[i].actual * os(r), 0) / w;
                const wp = rows.reduce((s, r) => s + (osPlan(r) || 0), 0);
                if (wp && cells.every((c, i) => c.plan !== null && c.plan !== undefined && osPlan(rows[i]))) plan = rows.reduce((s, r, i) => s + cells[i].plan * osPlan(r), 0) / wp;
            } else {
                if (cells.some(c => c.actual !== null && c.actual !== undefined)) actual = cells.reduce((s, c) => s + (Number(c.actual) || 0), 0);
                if (cells.every(c => c.plan !== null && c.plan !== undefined)) plan = cells.reduce((s, c) => s + Number(c.plan), 0);
                if (m.toDate && cells.every(c => c.expected !== null && c.expected !== undefined)) expected = cells.reduce((s, c) => s + Number(c.expected), 0);
            }
            out[m.key] = { actual, plan, expected, ach: plan && actual !== null ? actual / plan : null };
            // PRN / INT of a figure that carries them (WO Collected This Period).
            const details = cells.map(c => c.detail).filter(Boolean);
            if (details.length) out[m.key].detail = { prn: details.reduce((s, d) => s + (Number(d.prn) || 0), 0), int: details.reduce((s, d) => s + (Number(d.int) || 0), 0) };
        }
        return out;
    }

    // branches: [] / null = every branch the user may see (the Total).
    // asOf (optional, YYYY-MM-DD): a saved Daily History day against the
    // plan of its month (Branch Meeting Report of a past date).
    const q = asOf => (asOf ? `?asOf=${encodeURIComponent(asOf)}` : "");
    async function branch(branches, asOf) {
        const d = await get(`/api/creditreport/plan-vs-actual${q(asOf)}`);
        if (!d) return null;
        const pick = (branches || []).filter(Boolean);
        let metrics;
        if (!pick.length) metrics = d.total ? combine([d.total]) : null;
        else {
            const rows = (d.rows || []).filter(r => pick.includes(r.branch));
            metrics = rows.length ? combine(rows) : null;
        }
        return { month: d.month, fromDate: d.fromDate, toDate: d.toDate, daysDone: d.daysDone, daysInMonth: d.daysInMonth, hasPlan: !!d.hasPlan, metrics };
    }

    // Every branch's own plan row (for a by-branch table).
    async function branchRows(asOf) {
        const d = await get(`/api/creditreport/plan-vs-actual${q(asOf)}`);
        if (!d) return null;
        return { month: d.month, toDate: d.toDate, hasPlan: !!d.hasPlan, rows: (d.rows || []).map(r => ({ id: r.branch, metrics: combine([r]) })) };
    }

    async function officers(asOf) {
        const d = await get(`/api/creditreport/officer-plan-vs-actual${q(asOf)}`);
        if (!d) return null;
        return { month: d.month, toDate: d.toDate, hasPlan: !!d.hasPlan, rows: (d.rows || []).map(r => ({ id: String(r.branch), metrics: combine([r]) })) };
    }

    function fmt(kind, v) {
        if (v === null || v === undefined) return "—";
        if (kind === "pct") return `${Number(v).toFixed(2)}%`;
        return kind === "amount" ? money(v) : num(v);
    }
    // Achievement cell: for a % ceiling, at or under the plan is good.
    function achCell(m, c) {
        if (!c || c.plan === null || c.plan === undefined || c.actual === null) return `<span class="ci-plan-na">—</span>`;
        if (m.kind === "pct") {
            const ok = c.actual <= c.plan;
            return `<span class="${ok ? "ci-plan-ok" : "ci-plan-bad"}">${ok ? "✓" : "▲"} ${(c.actual - c.plan > 0 ? "+" : "")}${(c.actual - c.plan).toFixed(2)} ${esc(t("creditreport.pi.pts"))}</span>`;
        }
        const target = m.toDate && c.expected ? c.actual / c.expected : c.ach;
        const pct = Math.round((c.ach || 0) * 100);
        // An amount ceiling (WO YTD): within the plan is good, up to 10% over amber.
        const tone = m.lowerBetter ? (target <= 1 ? "ok" : target <= 1.1 ? "warn" : "bad")
            : target >= 1 ? "ok" : target >= 0.9 ? "warn" : "bad";
        return `<span class="ci-plan-bar"><span class="ci-plan-${tone}-bg" style="width:${Math.min(100, pct)}%"></span></span><span class="ci-plan-${tone}">${pct}%</span>`;
    }

    // opts.lastMonth: { key: value } (same units) adds a Last month column.
    function table(p, opts = {}) {
        if (!p || !p.metrics) return "";
        const lm = opts.lastMonth || null;
        const rows = METRICS.filter(m => opts.keys ? opts.keys.includes(m.key) : true).map(m => {
            const c = p.metrics[m.key] || {};
            const note = m.toDate && c.expected ? `<div class="ci-plan-sub">${esc(t("creditreport.plan.expected", { v: fmt(m.kind, c.expected) }))}</div>`
                : m.yearly ? `<div class="ci-plan-sub">${esc(t("creditreport.plan.ytd"))}</div>`
                : m.period && c.detail ? `<div class="ci-plan-sub">${esc(t("creditreport.plan.woPeriodSub", { prn: money(c.detail.prn), int: money(c.detail.int) }))}</div>` : "";
            return `<tr data-key="${m.key}"><td>${esc(t(m.label))}${note}</td><td class="num"><b>${fmt(m.kind, c.actual)}</b></td>${lm ? `<td class="num">${fmt(m.kind, lm[m.key])}</td>` : ""}<td class="num">${fmt(m.kind, c.plan)}</td><td class="num ci-plan-ach">${achCell(m, c)}</td></tr>`;
        }).join("");
        return `<thead><tr><th>${esc(t("creditreport.plan.metric"))}</th><th class="num">${esc(t("creditreport.plan.actual"))}</th>${lm ? `<th class="num">${esc(t(opts.lmLabel || "creditreport.plan.lastMonth"))}</th>` : ""}<th class="num">${esc(t("creditreport.plan.plan"))}</th><th class="num">${esc(t("creditreport.plan.ach"))}</th></tr></thead><tbody>${rows}</tbody>`;
    }

    // NPL Collect YTD as HQ counts it, for a table() above: the principal
    // collected on the NPL loans, each month's NBC Overdue COLL_PRI_PER
    // added up (HQ "NPL COLLECT Y2D_PRN"; since 01/11/2026) against the
    // yearly PLAN-BP; this month's PRN / INT (COLL_*_PER) in its own row.
    // c: /api/credit-intelligence/recovery?ytd=1's `collected`.
    function nplCollectedOf(c) {
        return c && c.available ? { actual: c.ytd.prn, plan: c.target || null, period: c.period || {}, ytd: c.ytd || {} } : null;
    }
    // ["2026-01","2026-02","2026-04"] → "01–02, 04/2026" (runs, by year).
    function monthRuns(list) {
        const byYear = new Map();
        [...new Set(list || [])].sort().forEach(m => {
            const y = m.slice(0, 4), n = Number(m.slice(5, 7));
            if (!byYear.has(y)) byYear.set(y, []);
            const runs = byYear.get(y), last = runs[runs.length - 1];
            if (last && last[1] === n - 1) last[1] = n; else runs.push([n, n]);
        });
        const p2 = n => String(n).padStart(2, "0");
        return [...byYear].map(([y, runs]) => `${runs.map(([a, b]) => (a === b ? p2(a) : `${p2(a)}–${p2(b)}`)).join(", ")}/${y}`).join("; ");
    }
    function nplCollectedSub(npl, emptyKey) {
        if (!npl) return t(emptyKey || "creditreport.mr.nplNoData");
        const p = npl.period, y = npl.ytd;
        const mm = m => (m ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : "");
        // How the year to date is made: the monthly COLL_PRI_PER the app
        // kept, from January (approved 04/12/2026); months not kept listed.
        const how = y.since
            ? t("creditreport.mr.nplY2dSince", { date: `01/${mm(y.since)}` })
            : t("creditreport.mr.nplY2dNoBase");
        const missing = (y.missing || []).length ? ` · ${t("creditreport.mr.nplY2dMissing", { months: monthRuns(y.missing) })}` : "";
        // #LD / #CIF of the year to date (since 24/11/2026; older days have none).
        const counts = y.loans !== undefined ? `${num(y.loans)} LD · ${num(y.cifs || 0)} CIF · ` : "";
        return `${counts}${how}${missing}`;
    }
    // lmC (optional): the comparison day's /recovery?ytd=1&toDate= `collected`,
    // for the Last month column ("—" when that day has none).
    const lmCollected = lmC => (lmC && lmC.available ? lmC : null);
    function nplCollectedRow(c, withLm, emptyKey, lmC) {
        const npl = nplCollectedOf(c);
        const lmNpl = lmCollected(lmC);
        const cell = npl ? { actual: npl.actual, plan: npl.plan, ach: npl.plan ? npl.actual / npl.plan : null } : null;
        return `<tr><td>${esc(t("creditreport.mr.k.nplCollected"))}<div class="ci-plan-sub">${esc(nplCollectedSub(npl, emptyKey))}</div></td><td class="num"><b>${npl ? money(npl.actual) : "—"}</b></td>${withLm ? `<td class="num">${lmNpl ? money((lmNpl.ytd || {}).prn) : "—"}</td>` : ""}<td class="num">${npl && npl.plan ? money(npl.plan) : "—"}</td><td class="num ci-plan-ach">${achCell({ kind: "amount" }, cell)}</td></tr>`;
    }
    // HQ's "NPL COLLECT THIS PERIOD_PRN-INT": this month's principal +
    // interest collected on the NPL loans (COLL_PRI_PER + COLL_INT_PER),
    // with #LD and #CIF like HQ's columns. No plan.
    function nplPeriodRow(c, withLm, lmC) {
        const p = c && c.available ? c.period || {} : null;
        const lp = lmCollected(lmC) ? lmC.period || {} : null;
        const sub = p ? t("creditreport.mr.nplPeriodCounts", { ld: num(p.loans || 0), cif: num(p.cifs || 0) }) : "";
        // Principal and interest on their own rows (owner, 09/12/2026).
        const row = (labelKey, k, withSub) => `<tr><td>${esc(t(labelKey))}${withSub && sub ? `<div class="ci-plan-sub">${esc(sub)}</div>` : ""}</td><td class="num"><b>${p ? money(p[k] || 0) : "—"}</b></td>${withLm ? `<td class="num">${lp ? money(lp[k] || 0) : "—"}</td>` : ""}<td class="num">—</td><td class="num ci-plan-ach"><span class="ci-plan-na">—</span></td></tr>`;
        return row("creditreport.mr.nplPeriodPrn", "prn", true) + row("creditreport.mr.nplPeriodInt", "int", false);
    }
    // Adds both rows to a table() string, in the reports' order (approved
    // 23/11/2026): NPL % → NPL Collect YTD → NPL Collect This Period
    // → WO collected → WO YTD $. Right before WO collected (or the first WO
    // row), else after NPL %, else at the end.
    function withNplCollected(html, c, withLm, emptyKey, lmC) {
        if (!html) return html;
        const rows = `${nplCollectedRow(c, withLm, emptyKey, lmC)}${nplPeriodRow(c, withLm, lmC)}`;
        for (const k of ["woCollected", "woYtd"]) {
            const at = html.indexOf(`<tr data-key="${k}">`);
            if (at >= 0) return html.slice(0, at) + rows + html.slice(at);
        }
        const npl = html.indexOf(`<tr data-key="nplPct">`);
        if (npl >= 0) {
            const end = html.indexOf("</tr>", npl) + "</tr>".length;
            return html.slice(0, end) + rows + html.slice(end);
        }
        return html.replace(/<\/tbody>$/, `${rows}</tbody>`);
    }

    // The Last month column: the comparison day's own actuals (a saved
    // Daily History day, from branch(…, date)); `known` (the page's KPI
    // comparison) wins where it has a figure. A metric the saved day
    // doesn't keep (WO Collected This Period) stays null → "—".
    function lastMonth(saved, known) {
        const out = {};
        const m = (saved && saved.metrics) || {};
        for (const x of METRICS) {
            const k = known && known[x.key];
            const a = m[x.key] && m[x.key].actual;
            out[x.key] = k !== null && k !== undefined ? k : a !== null && a !== undefined ? a : null;
        }
        return out;
    }

    window.CIPlan = { branch, branchRows, officers, table, combine, fmt, achCell, METRICS, nplCollectedOf, nplCollectedSub, nplCollectedRow, nplPeriodRow, withNplCollected, lastMonth };
})();
