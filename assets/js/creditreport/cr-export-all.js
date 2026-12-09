// ========================================
// Credit Report hub — "Export All (Excel)"
// One workbook, one sheet per report, straight from each report's own
// endpoint (no page needs to be open) — every branch/officer/product/
// location/customer/loan row, not just what's on screen. Reuses the
// same multi-sheet engine the 4 Daily Monitoring reports already use
// (ArrExport.excel, see arrears-export.js) rather than reinventing a
// workbook writer; "limit"/"top"/"cause" params that narrow a report's
// own default view are all overridden here for full detail, per each
// page's own JS (cpExport/rcExport/crkExport/nplExport…). Early
// Warning is left out (owner request — its own export is already big).
// The 4 Daily Monitoring sheets (Branch/Officer/Product/Location) are
// titled and dated like the report itself and carry last month (and,
// for Branch/Officer, the Monthly Plan) merged into every section as
// extra columns, "like in app" (owner request 01/11/2026) — Arrear T24
// is left out of them, a live-only figure that doesn't belong in a
// downloaded file.
//
// Admin and user only (owner, 31/10/2026) — same gate as Credit
// Portfolio Intelligence (crHubIsAdmin / crHubAllowed in
// creditreport-hub.js); Daily Monitoring data is included too since
// it's open to every role, but the button itself only shows for the
// roles that may also see the Portfolio data, so there's one combined
// control rather than two overlapping ones.
//
// Pattern: each report is a small async "sheet builder" —
// () => Promise<Sheet|null> — returning null (not throwing) when its
// own fetch fails, so one broken endpoint doesn't block the rest. Run
// with limited concurrency (creditreport-hub.js's Snapshot All fires
// everything at once; this fires ~25 requests, so a small pool is
// kinder to the backend), then one ArrExport.excel() call with every
// sheet collected.
// ========================================
(function () {
    const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
    const token = () => localStorage.getItem("token") || sessionStorage.getItem("token");

    function toast(message, type) {
        if (typeof CMToast !== "undefined" && typeof CMToast.show === "function") {
            CMToast.show({ type, title: message, message: "", duration: 3500 });
        }
    }

    async function get(path, params) {
        const q = new URLSearchParams();
        Object.entries(params || {}).forEach(([k, v]) => {
            if (v === undefined || v === null || v === "") return;
            if (Array.isArray(v)) v.forEach(x => q.append(k, x)); else q.set(k, v);
        });
        const qs = [...q.keys()].length ? `?${q}` : "";
        try {
            const res = await fetch(`${API.BASE_URL}${path}${qs}`, { headers: { Authorization: `Bearer ${token()}` } });
            const data = await res.json().catch(() => null);
            return data && data.ok ? data : null;
        } catch (e) {
            console.error(`[export all] ${path} failed:`, e);
            return null;
        }
    }

    function getPath(obj, path) {
        // NPL Collect This Period = principal + interest (approved 05/12/2026).
        if (/\.period\.total$/.test(path)) {
            const p = getPath(obj, path.slice(0, -6));
            return p ? Math.round(((Number(p.prn) || 0) + (Number(p.int) || 0)) * 100) / 100 : undefined;
        }
        return path.split(".").reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
    }

    // No cap — every page's own "top"/"limit" default narrows its view
    // for on-screen paging; the export wants everything.
    const ALL = 100000;

    // ---------- column helpers (ArrExport's col shape) ----------
    // Every getter runs through a safe wrapper: a getter that throws
    // (an unexpectedly-shaped real row — the mocked data this was
    // tested against can't cover every production edge case) or
    // returns something ExcelJS can't write (an object/array instead
    // of a primitive, NaN) blanks that one cell instead of failing the
    // whole workbook. A single bad cell is a small loss; a whole
    // failed export over one bad row is not.
    function safeNum(get) {
        return r => {
            let v;
            try { v = get(r); } catch (e) { return null; }
            if (v === null || v === undefined || v === "") return null;
            if (v instanceof Date) return null;
            const n = Number(v);
            return Number.isFinite(n) ? n : null;
        };
    }
    function safeText(get) {
        return r => {
            let v;
            try { v = get(r); } catch (e) { return ""; }
            if (v === null || v === undefined) return "";
            if (typeof v === "object") { try { return JSON.stringify(v); } catch (e) { return String(v); } }
            return String(v);
        };
    }
    // Same wrapper as safeNum/safeText, for a column's `style` getter: a
    // thrown error (or no style to give) just means no colour, never a
    // failed cell.
    function safeStyle(get) {
        return r => { try { return get(r) || null; } catch (e) { return null; } };
    }
    // Excel reads `value` and applies `numFmt` itself; the PDF export
    // (ArrExport.pdf(), via cellText()) has no cell format of its own —
    // it prints `text` verbatim, falling back to the raw `value` when a
    // column has none — so these also give it the same formatted text
    // Excel would show (thousands separators, 2-decimal %).
    const fmtInt = n => (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
    const fmtPct = n => (Number(n) * 100).toFixed(2) + "%";
    // The Last Month lane's label while a sheet is built ("" = "Last Month").
    let lmLaneLabel = "";
    const textCol = (label, get) => ({ label, type: "text", value: safeText(get) });
    const intCol = (label, get) => { const v = safeNum(get); return { label, type: "int", numFmt: "#,##0", value: v, text: r => { const n = v(r); return n === null ? "" : fmtInt(n); } }; };
    const moneyCol = (label, get) => { const v = safeNum(get); return { label, type: "num", numFmt: "#,##0", value: v, text: r => { const n = v(r); return n === null ? "" : fmtInt(n); } }; };
    const pctCol = (label, get) => { const v = safeNum(get); return { label, type: "num", numFmt: "0.00%", value: v, text: r => { const n = v(r); return n === null ? "" : fmtPct(n); } }; };

    // Same fields CRLastMonth.cell() (cr-last-month.js) treats as "risk"
    // figures, where a (+/-) going DOWN is the good direction — kept as
    // its own copy here since cr-last-month.js doesn't export it and
    // this file builds plain Excel columns, not live table cells.
    const RISK = /^(parT24|parT24Area|parT24ByClass|parT24AreaByClass|nbcOverdue|nbcOverdueArea|writeOff\.(balanceWO|wo)\.|writeOffOwn\.(balanceWO|wo)\.|writeOffArea\.(balanceWO|wo)\.)/;
    // Same green/amber/red the on-screen table uses for Achieved % / the
    // (+/-) columns (cr-table.js's planCell, cr-last-month.js's cell).
    const GOOD = "#0A7A35", WARN = "#B26A00", BAD = "#C0392B";
    // The Total row's own fill, same convention cr-export.js's own
    // single-page Excel export already uses for it.
    const TOTAL_FILL = "#FFF4C2";
    const SECTION_COLORS = ["#1F3A5F", "#0F6E6E", "#5B3A8C", "#8A5A12", "#2E6B3A", "#8C2F39", "#275D9E", "#5C6B1F", "#7B2D63", "#3F4E5E"];

    // A Daily-Monitoring-style field: {key, label, money|pct, planKey?,
    // ceiling?} against an item object (crSections()'s own field shape,
    // reused as-is from each report page rather than redefined).
    // planKey, where set, names the matching Monthly Plan metric
    // (ci-plan.js's own METRICS keys); ceiling marks a figure whose
    // plan is a maximum (PAR %/NPL %), compared as actual-minus-plan
    // rather than an achieved %.
    function fieldCol(f) {
        const get = r => getPath(r, f.key);
        if (f.pct) return pctCol(f.label, get);
        if (f.money) return moneyCol(f.label, get);
        return intCol(f.label, get);
    }

    // One section's fields, "like in app" (the on-screen report's own
    // Plan-vs-Actual and Last Month tables: a lane per comparison, that
    // lane's own fields underneath it — crBuildThead()/crPlanFields()/
    // CRLastMonth.expand() laid out the same way, just always-on rather
    // than a mode to switch between). Lane order: Plan, Last Month
    // (its own value), Actual, Achieved (or ± for a ceiling figure —
    // PAR %/NPL %, where the plan is a maximum), (+/-) vs Last Month —
    // Plan and Achieved only for the fields in this section that have a
    // planKey (not every field does; Product/Location sections have
    // none). Comparison data rides on the row itself (`row.lastMonth`,
    // `row.planVs`), attached once per sheet in sheetDailyMonitoring()
    // below, not refetched per field.
    function sectionCols(fields) {
        const cols = [];
        const lanes = [];
        const planFields = fields.filter(f => f.planKey);
        const anyCeiling = planFields.some(f => f.ceiling);

        // ---- Plan ----
        if (planFields.length) {
            const planCols = planFields.map(f => {
                const kindCol = f.ceiling ? pctCol : (f.money ? moneyCol : intCol);
                // A ceiling's plan (PAR % / NPL %) is in percent points
                // (4.00 = 4%); the sheet's % columns take fractions.
                return kindCol(f.label, r => {
                    const p = ((r.planVs || {})[f.planKey] || {}).plan;
                    return f.ceiling && p !== null && p !== undefined ? p / 100 : p;
                });
            });
            cols.push(...planCols);
            lanes.push({ label: t(anyCeiling ? "creditreport.plan.planMax" : "creditreport.plan.plan"), span: planCols.length });
        }

        // ---- Last Month (its own value) — a light-blue tint, same as
        // the on-screen table's own cr-lm-value, so it reads as "the
        // other" comparison next to Actual's gold. ----
        const lmCols = fields.map(f => {
            const kindCol = f.pct ? pctCol : f.money ? moneyCol : intCol;
            return { ...kindCol(f.label, r => getPath(r.lastMonth, f.key)), tone: "past" };
        });
        cols.push(...lmCols);
        lanes.push({ label: lmLaneLabel || t("creditreport.lastMonth.col"), span: lmCols.length, tone: "past" });

        // ---- Actual — the figure that matters most on this sheet,
        // tinted gold in its header and data cells, same highlight the
        // on-screen table gives its own Actual / Last-Month "now" lane
        // (cr-pv-cur / cr-lm-cur in cr-table.css). ----
        const actualCols = fields.map(f => ({ ...fieldCol(f), tone: "cur" }));
        cols.push(...actualCols);
        lanes.push({ label: t("creditreport.plan.actual"), span: actualCols.length, tone: "cur" });

        // ---- Achieved (vs Plan) — green / amber / red, same
        // thresholds as the on-screen table's own planCell(). ----
        if (planFields.length) {
            const achCols = planFields.map(f => {
                // ± of a ceiling = actual − plan, both in percent points
                // (the plan vs actual figures), as a fraction for the %
                // column — it was the report's fraction minus the plan's
                // points (14.55% − 4.00 → −385.45%).
                const raw = f.ceiling
                    ? r => {
                        const m = (r.planVs || {})[f.planKey] || {};
                        if (m.plan === null || m.plan === undefined) return null;
                        const a = m.actual !== null && m.actual !== undefined ? m.actual : (getPath(r, f.key) == null ? null : getPath(r, f.key) * 100);
                        return a === null ? null : (a - m.plan) / 100;
                    }
                    : r => {
                        const m = (r.planVs || {})[f.planKey] || {};
                        return (m.plan && m.actual !== null && m.actual !== undefined) ? m.actual / m.plan : null;
                    };
                const style = f.ceiling
                    ? safeStyle(r => { const v = raw(r); return v === null ? null : { color: v < 0 ? GOOD : BAD }; })
                    : safeStyle(r => {
                        const v = raw(r);
                        if (v === null) return null;
                        // A ceiling in $ (PAR Value): within the plan is good, up to 10% over amber.
                        if (f.lowerBetter) return { color: v <= 1 ? GOOD : v <= 1.1 ? WARN : BAD };
                        const redBelow = String(f.planKey).startsWith("disb") ? 0.7 : 0.8;
                        return { color: v >= 1 ? GOOD : v >= redBelow ? WARN : BAD };
                    });
                return { ...pctCol(f.label, raw), style };
            });
            cols.push(...achCols);
            // "% / ±" when a ceiling in $ (PAR Value: a %) sits with a % ceiling (±), as on screen.
            const allCeiling = planFields.every(f => f.ceiling);
            lanes.push({ label: allCeiling ? "±" : anyCeiling ? `${t("creditreport.plan.ach")} / ±` : t("creditreport.plan.ach"), span: achCols.length });
        }

        // ---- (+/-) vs Last Month — green when it moved the good way,
        // red the other, same risk-aware direction as the on-screen
        // table's own CRLastMonth.cell(). ----
        const diffCols = fields.map(f => {
            const raw = r => {
                const a = getPath(r, f.key), lm = getPath(r.lastMonth, f.key);
                return (a === null || a === undefined || lm === null || lm === undefined) ? null : a - lm;
            };
            const kindCol = f.pct ? pctCol : f.money ? moneyCol : intCol;
            const style = safeStyle(r => {
                const v = raw(r);
                if (!v) return null;
                const good = RISK.test(f.key) ? v < 0 : v > 0;
                return { color: good ? GOOD : BAD };
            });
            return { ...kindCol(f.label, raw), style };
        });
        cols.push(...diffCols);
        lanes.push({ label: "(+/-)", span: diffCols.length });

        return { cols, lanes };
    }

    // Identity column + groups of fields -> {cols, groups} for
    // ArrExport (a leading, ungrouped identity column, then each
    // section under its own spanning header, each with its own lane
    // row — Plan/Last Month/Actual/Achieved/(+/-) — underneath).
    // isTotal(row), where given, gold-fills and bolds the Total row
    // across every column, same convention cr-export.js's single-page
    // export already uses — a column's own conditional colour (Achieved
    // / (+/-)) still shows through on top of it.
    // extraCols: more text columns right after the identity one (the
    // officer sheet's Branch and Position).
    function groupedCols(identityLabel, identityGet, groups, isTotal, extraCols = []) {
        const cols = [textCol(identityLabel, identityGet), ...extraCols];
        // One unlabelled group per column, so each label runs down every header row.
        const colGroups = [{ span: 1 }, ...extraCols.map(() => ({ span: 1 }))];
        groups.forEach((g, i) => {
            const { cols: gcols, lanes } = sectionCols(g.fields);
            cols.push(...gcols);
            // Each section its own header colour (owner, 24/11/2026), the
            // same order of colours as the on-screen table (cr-multi.js).
            colGroups.push({ label: g.label, span: gcols.length, groups: lanes, fill: SECTION_COLORS[i % SECTION_COLORS.length] });
        });
        const withTotal = isTotal ? cols.map(c => ({
            ...c,
            style: (row, i) => {
                const own = c.style ? c.style(row, i) : null;
                let total; try { total = isTotal(row); } catch (e) { total = false; }
                return total ? { fill: TOTAL_FILL, bold: true, color: own && own.color } : own;
            }
        })) : cols;
        return { cols: withTotal, groups: colGroups };
    }

    // planKey set only on the "total" (PAR %) and "nonPerformingLoan"
    // (NPL %) rows, and only when `withPlan` (Branch and Officer's Own
    // figures; Product, Location and Officer's Area have no plan).
    // valuePlanKey: Balance At Risk · PAR Value $ on the total (a ceiling).
    function crGroupPct(prefix, label, planKey, valuePlanKey) {
        return { label, fields: [
            { key: `${prefix}.count`, label: "#" },
            valuePlanKey
                ? { key: `${prefix}.value`, label: t("creditreport.detail.colValue"), money: true, planKey: valuePlanKey, lowerBetter: true }
                : { key: `${prefix}.value`, label: t("creditreport.detail.colValue") },
            { key: `${prefix}.parPct`, label: t("creditreport.detail.colParPct"), pct: true, planKey, ceiling: true }
        ] };
    }

    // ========================================
    // 1-4: Daily Monitoring (Branch / Officer / Product / Location) —
    // the same /api/creditreport/{summary,byco,byproduct,bylocation}
    // endpoints and column layout as RepDetailby{Branch,CO,Product,
    // Location}.js's own crSections(), fetched directly instead of read
    // off that page's on-screen table. Arrear T24 ("Balance Loan at
    // Risk") is left out — owner: it only ever reflects whatever the
    // live T24 feed showed, never a true historical or planned figure,
    // so it doesn't belong in a downloaded file.
    // ========================================
    // which: "area" / "own" — the officer sheet names each group's side
    // ("…_តំបន់" / "…_ផ្ទាល់ខ្លួន"), as the on-screen table does.
    const sideLabel = (label, which) => (which ? `${label}_${t(`creditreport.detail.${which}`)}` : label);
    // collect: the rows' NPL Collect field (nplCollect / nplCollectOwn /
    // nplCollectArea) — NPL Collect YTD and This Period follow the NPL
    // class, as on screen (owner, 24/11/2026).
    function nbcOverdueGroups(prefix, totalKey, withPlan, which, collect = "nplCollect") {
        const pk = key => (withPlan ? key : undefined);
        const nplCollect = [
            { label: t("creditreport.mr.k.nplCollected"), fields: [
                { key: `${collect}.ytd.ld`, label: "#LD" },
                { key: `${collect}.ytd.cif`, label: "#CIF" },
                { key: `${collect}.ytd.value`, label: t("creditreport.detail.colValue"), money: true, planKey: pk("nplRecovery") }
            ] },
            { label: t("creditreport.mr.k.nplPeriod"), fields: [
                { key: `${collect}.period.ld`, label: "#LD" },
                { key: `${collect}.period.cif`, label: "#CIF" },
                { key: `${collect}.period.prn`, label: t("creditreport.detail.colPrn"), money: true },
                { key: `${collect}.period.int`, label: t("creditreport.detail.colInt"), money: true }
            ] }
        ];
        return [
            crGroupPct(`${prefix}.minor`, t("creditreport.detail.classMinorDefault")),
            crGroupPct(`${prefix}.specialMention`, t("creditreport.detail.classSpecialMention")),
            crGroupPct(`${prefix}.subStandard`, t("creditreport.detail.classSubStandardHyphen")),
            crGroupPct(`${prefix}.doubtful`, t("creditreport.detail.classDoubtful")),
            crGroupPct(`${prefix}.loss`, t("creditreport.detail.classLoss")),
            crGroupPct(`${prefix}.majorDefault`, t("creditreport.detail.classMajorDefault")),
            crGroupPct(`${prefix}.nonPerformingLoan`, t("creditreport.detail.classNonPerformingLoan"), pk("nplPct")),
            ...nplCollect,
            crGroupPct(`${prefix}.${totalKey}`, t("creditreport.detail.classTotalNbcOverdue"), pk("nbcOverduePct"))
        ].map(g => ({ ...g, label: sideLabel(g.label, which) }));
    }
    function writeOffGroups(prefix, which) {
        return [
            { label: t("creditreport.detail.woBalanceWO"), fields: [
                { key: `${prefix}.balanceWO.cif`, label: t("creditreport.detail.colCifHash") },
                { key: `${prefix}.balanceWO.int`, label: t("creditreport.detail.colInt"), money: true },
                { key: `${prefix}.balanceWO.prn`, label: t("creditreport.detail.colPrn"), money: true }
            ] },
            { label: t("creditreport.detail.woWO"), fields: [
                { key: `${prefix}.wo.count`, label: "#" },
                { key: `${prefix}.wo.prn`, label: t("creditreport.detail.colPrn"), money: true }
            ] },
            { label: t("creditreport.detail.woCollected"), fields: [
                { key: `${prefix}.woCollected.int`, label: t("creditreport.detail.colInt"), money: true },
                { key: `${prefix}.woCollected.prn`, label: t("creditreport.detail.colPrn"), money: true }
            ] },
            { label: t("creditreport.detail.woCollectedPeriod"), fields: [
                { key: `${prefix}.woCollectedPeriod.ld`, label: "#LD" },
                { key: `${prefix}.woCollectedPeriod.cif`, label: "#CIF" },
                { key: `${prefix}.woCollectedPeriod.value`, label: t("creditreport.detail.colValue"), money: true }
            ] }
        ].map(g => ({ ...g, label: sideLabel(g.label, which) }));
    }

    // Loan Payoff (owner, 07/12/2026): Loan Completed "Paid off" loans whose
    // payoff date is in the report's period — #LD, #CIF, Value (last OS
    // USD). No plan. A day saved before it existed leaves the cells blank.
    function payoffGroup(prefix, which) {
        const label = t("creditreport.detail.sectionPayoff");
        return { label: which ? sideLabel(label, which) : label, fields: [
            { key: `${prefix}.ld`, label: t("creditreport.detail.colLoanHash") },
            { key: `${prefix}.cif`, label: t("creditreport.detail.colCifHash") },
            { key: `${prefix}.renew`, label: t("creditreport.detail.colRenew") },
            { key: `${prefix}.value`, label: t("creditreport.detail.colValue"), money: true }
        ] };
    }

    function branchGroups() {
        return [
            { label: t("creditreport.detail.sectionOutstanding"), fields: [
                { key: "loanOutstanding.loan", label: t("creditreport.detail.colLoanHash"), planKey: "osCount" },
                { key: "loanOutstanding.client", label: t("creditreport.detail.colClient"), planKey: "osClients" },
                { key: "loanOutstanding.value", label: t("creditreport.detail.colValue"), money: true, planKey: "osAmount" }
            ] },
            { label: t("creditreport.detail.sectionKhr"), fields: [{ key: "osMix.khr", label: t("creditreport.detail.colValue"), money: true }] },
            { label: t("creditreport.detail.sectionSmall"), fields: [{ key: "osMix.small", label: t("creditreport.detail.colValue"), money: true }] },
            { label: t("creditreport.detail.sectionDisburse"), fields: [
                { key: "loanDisburse.loan", label: t("creditreport.detail.colLoanHash"), planKey: "disbCount" },
                { key: "loanDisburse.value", label: t("creditreport.detail.colValue"), money: true, planKey: "disbAmount" }
            ] },
            { label: t("creditreport.detail.sectionLos"), fields: [{ key: "loanLos.loan", label: t("creditreport.detail.colLoanHash") }] },
            payoffGroup("loanPayoff"),
            ...nbcOverdueGroups("nbcOverdue", "total", true),
            ...writeOffGroups("writeOff")
        ];
    }
    function productLikeGroups() {
        return [
            { label: t("creditreport.detail.sectionOutstanding"), fields: [
                { key: "loanOutstanding.loan", label: t("creditreport.detail.colLoanHash") },
                { key: "loanOutstanding.client", label: t("creditreport.detail.colClient") },
                { key: "loanOutstanding.value", label: t("creditreport.detail.colValue"), money: true }
            ] },
            { label: t("creditreport.detail.sectionDisburse"), fields: [
                { key: "loanDisburse.loan", label: t("creditreport.detail.colLoanHash") },
                { key: "loanDisburse.value", label: t("creditreport.detail.colValue"), money: true }
            ] },
            payoffGroup("loanPayoff"),
            ...nbcOverdueGroups("nbcOverdue", "total", false),
            ...writeOffGroups("writeOff")
        ];
    }
    function officerGroups() {
        return [
            { label: sideLabel(t("creditreport.detail.sectionOutstanding"), "area"), fields: [
                { key: "loanOutstandingArea.loan", label: t("creditreport.detail.colLoanHash") },
                { key: "loanOutstandingArea.client", label: t("creditreport.detail.colClient") },
                { key: "loanOutstandingArea.value", label: t("creditreport.detail.colValue"), money: true }
            ] },
            { label: sideLabel(t("creditreport.detail.sectionOutstanding"), "own"), fields: [
                { key: "loanOutstanding.loan", label: t("creditreport.detail.colLoanHash"), planKey: "osCount" },
                { key: "loanOutstanding.client", label: t("creditreport.detail.colClient"), planKey: "osClients" },
                { key: "loanOutstanding.value", label: t("creditreport.detail.colValue"), money: true, planKey: "osAmount" }
            ] },
            { label: sideLabel(t("creditreport.detail.sectionDisburse"), "area"), fields: [
                { key: "loanDisburseArea.loan", label: t("creditreport.detail.colLoanHash") },
                { key: "loanDisburseArea.value", label: t("creditreport.detail.colValue"), money: true }
            ] },
            { label: sideLabel(t("creditreport.detail.sectionDisburse"), "own"), fields: [
                { key: "loanDisburse.loan", label: t("creditreport.detail.colLoanHash"), planKey: "disbCount" },
                { key: "loanDisburse.value", label: t("creditreport.detail.colValue"), money: true, planKey: "disbAmount" }
            ] },
            payoffGroup("loanPayoffArea", "area"),
            payoffGroup("loanPayoff", "own"),
            ...nbcOverdueGroups("nbcOverdueArea", "total", false, "area", "nplCollectArea"),
            ...nbcOverdueGroups("nbcOverdue", "totalOwn", true, "own", "nplCollectOwn"),
            ...writeOffGroups("writeOffArea", "area"),
            ...writeOffGroups("writeOffOwn", "own")
        ];
    }

    // The last saved Daily History day on or before last month's end
    // (cr-last-month.js's own CRLastMonth.load(), shared with the 4
    // Daily Monitoring reports' own "Comparison: Last Month" — same
    // cutoff rule, same cache), unfiltered (every branch/officer/
    // product/location at once, matching the live sheet). `day.items`
    // / `day.total` are the same shape as the live {items,total}.
    // at: a picked saved date (the page's Comparison "Saved date…").
    async function lastMonthDay(historyPath, toDate, at) {
        if (!toDate || typeof window.CRLastMonth === "undefined") return null;
        try {
            const info = await CRLastMonth.load({ endpoint: historyPath, token: token(), toDate, at: at || undefined });
            return info && info.day ? info : null;
        } catch (e) {
            console.error(`[export all] last month ${historyPath} failed:`, e);
            return null;
        }
    }

    const dmy = iso => { const [y, m, d] = String(iso || "").split("-"); return y && m && d ? `${d}-${m}-${y}` : ""; };

    // One Daily Monitoring report, "like in app": a single sheet,
    // titled and dated the way the report's own page is, with last
    // month (and, for Branch/Officer, the Monthly Plan) merged into
    // every section as extra columns rather than separate sheets —
    // owner request 01/11/2026.
    //   planPath        /plan-vs-actual or /officer-plan-vs-actual, or
    //                    null for Product/Location (no plan exists)
    //   planMatchField   the live row's own field to match the plan
    //                    response's rows by — "branch" for Branch,
    //                    "id" for Officer (officer-plan-vs-actual's own
    //                    rows name their match field "branch" too, but
    //                    it holds the officer id there — ci-plan.js's
    //                    quirk, not this file's)
    //   asOf             a saved Daily History date (YYYY-MM-DD) to build
    //                    the sheet from instead of the live report — that
    //                    day's own snapshot, T24 read from its NBC Overdue
    //                    like Daily History shows it; no Monthly Plan (it
    //                    only exists against the live figures).
    async function sheetDailyMonitoring(opts) {
        const { path, historyPath, planPath, planMatchField, name, title, identityKey, identityLabel, groups, otherLabel, asOf, staffCols } = opts;
        const noFilter = { t24Class: [], t24Product: [], nbcProduct: [] };
        let d;
        if (asOf) {
            const h = await get(historyPath, { dateFrom: asOf, dateTo: asOf });
            const day = h && Array.isArray(h.days) ? h.days.find(x => x && x.date === asOf) : null;
            if (!day || !Array.isArray(day.items) || typeof window.CRLastMonth === "undefined") return [];
            d = {
                toDate: asOf,
                items: day.items.map(r => CRLastMonth.scopeSaved(r, noFilter)),
                total: day.total ? CRLastMonth.scopeSaved(day.total, noFilter) : null
            };
        } else {
            d = await get(path, {});
        }
        if (!d || !Array.isArray(d.items)) return [];
        const totalLabel = t("common.total");
        const toRows = (items, total) => (total && typeof total === "object" ? [...items, { ...total, [identityKey]: totalLabel }] : items);
        // Officer sheet: Branch + Position (List Staff) after the name,
        // and only the staff the report itself shows (crStaffInReport).
        let extraCols = [];
        let items = d.items;
        if (staffCols) {
            const positions = await staffPositions();
            const posOf = r => positions.get(String(r.id ?? "").trim().replace(/^0+(?=.)/, "")) || "";
            if (positions.size) items = items.filter(r => crStaffInReport(r, posOf(r)));
            const isTot = r => r[identityKey] === totalLabel;
            extraCols = [
                textCol(t("creditreport.pi.branch"), r => (isTot(r) ? "" : r.branch)),
                textCol(t("creditreport.export.position"), r => (isTot(r) ? "" : posOf(r)))
            ];
        }
        let rows = toRows(items, d.total);

        // The page's own Comparison "Saved date…" (none from Export All).
        const cmpAt = window.CRLastMonth && CRLastMonth.compareAt ? CRLastMonth.compareAt() : "";
        const lm = await lastMonthDay(historyPath, d.toDate, cmpAt);
        lmLaneLabel = cmpAt && lm && lm.date ? dmy(lm.date) : "";
        if (lm && lm.day) {
            const lmByKey = new Map(toRows(lm.day.items || [], lm.day.total).map(r => [String(r[identityKey]), r]));
            // Saved rows read like the reports' own Last Month: T24 from NBC.
            rows = rows.map(r => {
                const saved = lmByKey.get(String(r[identityKey]));
                return { ...r, lastMonth: saved ? CRLastMonth.scopeSaved(saved, noFilter) : null };
            });
        }

        let planInfo = null;
        if (planPath && !asOf) {
            const pd = await get(planPath, {});
            if (pd && Array.isArray(pd.rows)) {
                planInfo = pd;
                const byMatch = new Map(pd.rows.filter(r => r && r.branch !== undefined).map(r => [String(r.branch), r.metrics]));
                const totalMetrics = pd.total && pd.total.metrics ? pd.total.metrics : null;
                rows = rows.map(r => {
                    if (r[identityKey] === totalLabel) return { ...r, planVs: totalMetrics };
                    const key = r[planMatchField];
                    return { ...r, planVs: key !== undefined ? byMatch.get(String(key)) || null : null };
                });
            }
        }

        const { cols, groups: colGroups } = groupedCols(
            identityLabel || t("creditreport.detail.branch"),
            r => r[identityKey] || (otherLabel || "—"),
            groups,
            r => r[identityKey] === totalLabel,
            extraCols
        );
        const info = [
            d.toDate ? t("creditreport.tblhead.asOf", { date: dmy(d.toDate) }) : "",
            lm && lm.date ? `${cmpAt ? t("creditreport.saved.compareWith") : t("creditreport.lastMonth.col")}: ${dmy(lm.date)}` : "",
            asOf ? t("creditreport.hub.exportFromHistory") : "",
            planInfo && planInfo.month ? t("creditreport.plan.noteMonth", { month: planInfo.month.split("-").reverse().join("-"), from: dmy(planInfo.fromDate), to: dmy(planInfo.toDate), done: planInfo.daysDone, days: planInfo.daysInMonth }) : ""
        ].filter(Boolean);
        return [{ name, title, info, cols, groups: colGroups, rows, freezeCols: 1 + extraCols.length }];
    }

    // List Staff positions, officerId (no leading zeros) -> position.
    async function staffPositions() {
        const d = await get("/api/creditofficer/list", {});
        return new Map(((d && d.items) || []).map(o => [String(o.officerId ?? "").trim().replace(/^0+(?=.)/, ""), String(o.position || "").trim()]));
    }
    // Same rule as the By-CO page (RepDetailbyCO.js crInReport): a row
    // with any figure, or an active Credit Officer / FSRO.
    function crStaffInReport(r, position) {
        const has = (v, k) => (k === "parPct" ? false : typeof v === "number" ? Number.isFinite(v) && v !== 0
            : v && typeof v === "object" ? Object.entries(v).some(([kk, x]) => has(x, kk)) : false);
        if (has(r)) return true;
        const branch = String(r.branch || "").trim().toLowerCase();
        return ["credit officer", "financial service relation officer"].includes(position.toLowerCase()) && !!branch && branch !== "stop disburse";
    }

    // ========================================
    // 5: Customer Risk — GET /api/credit-intelligence/customers
    // (crkExport's own row shape, CustomerRisk.js)
    // ========================================
    async function sheetCustomerRisk() {
        const d = await get("/api/credit-intelligence/customers", { unit: "customer", sort: "par", top: ALL });
        if (!d || !Array.isArray(d.rows)) return null;
        const cols = [
            textCol("CIF", r => r.cif || ""),
            textCol(t("creditreport.npl.colCustomer"), r => r.name || ""),
            intCol(t("creditreport.crk.colLoans"), r => r.loans),
            moneyCol(t("creditreport.crk.colPar"), r => r.par),
            pctCol(t("creditreport.crk.colShare"), r => r.share),
            moneyCol(t("creditreport.crk.colOs"), r => r.os),
            intCol(t("creditreport.crk.colDpd"), r => r.day),
            textCol(t("creditreport.crk.hClass"), r => r.cls),
            intCol(t("creditreport.ews.score"), r => r.score),
            textCol(t("creditreport.crk.colStatus"), r => r.status ? t(`creditreport.crk.st.${r.status}`) : ""),
            moneyCol(t("creditreport.crk.colChange"), r => r.change),
            textCol(t("creditreport.pi.officer"), r => (r.officers || []).map(o => o.name).join(", ")),
            textCol(t("creditreport.pi.branch"), r => (r.branches || []).join(", "))
        ];
        return { name: "CustomerRisk", title: `${t("creditreport.hub.gRisk")} — ${t("creditreport.crk.title")}`, info: [], cols, rows: d.rows, freezeCols: 1 };
    }

    // ========================================
    // 7: Customer Prediction — GET /api/credit-intelligence/customers/prediction
    // ========================================
    async function sheetCustomerPrediction() {
        const d = await get("/api/credit-intelligence/customers/prediction", { unit: "customer", sort: "par", top: ALL, all: "1" });
        if (!d || !Array.isArray(d.rows)) return null;
        const cols = [
            textCol("CIF", r => r.cif || ""),
            textCol(t("creditreport.npl.colCustomer"), r => r.name),
            intCol(t("creditreport.crk.colLoans"), r => r.loans),
            textCol(t("creditreport.pi.branch"), r => (r.branches || []).join(", ")),
            textCol(t("creditreport.pi.officer"), r => (r.officers || []).join(", ")),
            intCol(t("creditreport.crk.colDpd"), r => r.day),
            moneyCol(t("creditreport.crk.colPar"), r => r.par),
            pctCol("Probability", r => r.p),
            moneyCol("Expected rolling", r => r.expected)
        ];
        return { name: "CustomerPrediction", title: t("creditreport.hub.gForecast") + " — Customer Prediction", info: [], cols, rows: d.rows, freezeCols: 1 };
    }

    // ========================================
    // 8: Root Cause — GET /api/credit-intelligence/causes
    // (cause:"" for every cause, not just unclassified; rcExport's row shape)
    // ========================================
    async function sheetRootCause() {
        const d = await get("/api/credit-intelligence/causes", { dim: "branch", cause: "", limit: ALL });
        if (!d || !Array.isArray(d.accounts)) return null;
        const cols = [
            textCol(t("creditreport.npl.colLoan"), r => r.ld),
            textCol("CIF", r => r.cif || ""),
            textCol(t("creditreport.npl.colCustomer"), r => r.name),
            moneyCol("PAR", r => r.par),
            intCol(t("creditreport.crk.colDpd"), r => r.day),
            textCol(t("creditreport.crk.hClass"), r => r.cls),
            textCol(t("creditreport.pi.officer"), r => r.officerName || r.officerId),
            textCol(t("creditreport.pi.branch"), r => r.branch),
            textCol(t("creditreport.pi.product"), r => r.product),
            textCol(t("creditreport.rc.causeCol"), r => r.category ? t(`creditreport.rc.c.${r.category}`) : t("creditreport.rc.unclassified")),
            textCol(t("creditreport.rc.officerText") || "Officer's note", r => r.reason || ""),
            textCol(t("creditreport.rc.byCol"), r => r.classifiedBy || ""),
            textCol(t("creditreport.rc.atCol"), r => r.classifiedAt || "")
        ];
        return { name: "RootCause", title: t("creditreport.hub.gAction") + " — Root Cause", info: [], cols, rows: d.accounts, freezeCols: 1 };
    }

    // ========================================
    // 9: Recovery Actions — GET /api/credit-intelligence/actions?view=all
    // ========================================
    async function sheetRecoveryActions() {
        const d = await get("/api/credit-intelligence/actions", { view: "all", limit: ALL });
        if (!d || !Array.isArray(d.rows)) return null;
        const cols = [
            textCol(t("creditreport.npl.colLoan"), r => r.ld),
            textCol(t("creditreport.npl.colCustomer"), r => r.name),
            textCol("CIF", r => r.cif || ""),
            moneyCol("PAR", r => r.par),
            intCol(t("creditreport.crk.colDpd"), r => r.day),
            textCol(t("creditreport.crk.hClass"), r => r.cls),
            textCol(t("creditreport.pi.officer"), r => r.officerName || r.officerId),
            textCol(t("creditreport.pi.branch"), r => r.branch),
            textCol(t("creditreport.pi.product"), r => r.product),
            textCol("Stage", r => (r.state || {}).stage || ""),
            textCol("Follow-up overdue", r => ((r.state || {}).followUpOverdue ? "Y" : "")),
            textCol("PTP broken", r => ((r.state || {}).ptpBroken ? "Y" : "")),
            textCol("PTP due", r => ((r.state || {}).ptpDue ? "Y" : "")),
            textCol("Assignee", r => ((r.latest || {}).assignee || {}).name || ""),
            textCol("Last contact", r => (r.latest || {}).contact || ""),
            textCol("Last visit", r => (r.latest || {}).visit || ""),
            textCol("Follow-up date", r => (r.latest || {}).followUp || ""),
            moneyCol("PTP amount", r => ((r.latest || {}).ptp || {}).amount),
            textCol("PTP date", r => ((r.latest || {}).ptp || {}).date || ""),
            textCol("Outcome", r => ((r.latest || {}).outcome || {}).status || ""),
            moneyCol("Outcome amount", r => ((r.latest || {}).outcome || {}).amount),
            textCol("Next step", r => (r.latest || {}).next || ""),
            textCol("By", r => (r.latest || {}).by || ""),
            textCol("At", r => (r.latest || {}).at || "")
        ];
        return { name: "RecoveryActions", title: t("creditreport.hub.gAction") + " — Recovery Actions", info: [], cols, rows: d.rows, freezeCols: 1 };
    }

    // ========================================
    // 10-14: NPL movement — GET /api/credit-intelligence/npl (one fetch,
    // 5 sheets split client-side exactly as nplRowsOfTab() does)
    // ========================================
    const NPL_TABS = [
        ["new", "New"], ["balance", "Continuing (balance changed)"], ["writeoff", "Written off"],
        ["moved", "Class changed"], ["recovered", "Recovered"]
    ];
    function nplRowsOfTab(accounts, tab) {
        if (tab === "balance") return accounts.filter(a => a.category === "continuing" && a.change !== 0);
        // The WO sheet's own rows when the server sends them (option A).
        if (tab === "writeoff") return accounts.some(a => a.category === "wo") ? accounts.filter(a => a.category === "wo") : accounts.filter(a => a.category === "recovered" && a.exit === "written_off");
        if (tab === "moved") return accounts.filter(a => a.category === "recovered" && a.exit === "class_changed");
        if (tab === "recovered") return accounts.filter(a => a.category === "recovered" && a.exit !== "written_off" && a.exit !== "class_changed");
        return accounts.filter(a => a.category === tab);
    }
    function nplCols() {
        return [
            textCol(t("creditreport.npl.colLoan"), r => r.ld),
            textCol(t("creditreport.npl.colCustomer"), r => r.name),
            textCol(t("creditreport.pi.branch"), r => r.branch),
            textCol(t("creditreport.list.colAreaOfficer"), r => r.areaOfficer),
            textCol(t("creditreport.list.colOwnOfficer"), r => r.ownOfficer),
            textCol(t("creditreport.pi.product"), r => r.product),
            textCol(t("creditreport.npl.colLocation"), r => r.district || r.location),
            textCol(t("creditreport.npl.colPrev"), r => r.prevCls),
            textCol(t("creditreport.npl.colCur"), r => r.curCls),
            textCol(t("creditreport.npl.colWoDate"), r => (r.woDate ? r.woDate.split("-").reverse().join("/") : "")),
            moneyCol(t("creditreport.npl.colWoPrn"), r => r.woPrn),
            moneyCol(t("creditreport.npl.colOpening"), r => r.openBal),
            moneyCol(t("creditreport.npl.colClosing"), r => r.closeBal),
            moneyCol(t("creditreport.npl.colChange"), r => r.change),
            intCol(t("creditreport.list.colDays"), r => r.day),
            textCol(t("creditreport.npl.colReason"), r => r.reason)
        ];
    }
    async function sheetsNplMovement() {
        const d = await get("/api/credit-intelligence/npl", {});
        if (!d || !Array.isArray(d.accounts)) return [];
        return NPL_TABS.map(([tab, label]) => ({
            name: `NPL_${tab}`.slice(0, 31),
            title: `${t("creditreport.hub.gRisk")} — NPL ${label}`,
            info: [],
            cols: nplCols(),
            rows: nplRowsOfTab(d.accounts, tab),
            freezeCols: 1
        }));
    }

    // ========================================
    // 15-19: NPL Recovery — GET /api/credit-intelligence/recovery?dim=
    // (aggregate rows per dim bucket, NplRecovery.js)
    // ========================================
    const RECOVERY_DIMS = [
        ["officer", "Officer"], ["branch", "Branch"], ["product", "Product"], ["location", "District"], ["aging", "Days bucket"]
    ];
    async function sheetRecovery(dim, label) {
        const d = await get("/api/credit-intelligence/recovery", { dim });
        if (!d || !Array.isArray(d.byDim)) return null;
        const cols = [
            textCol(label, r => r.name || r.key),
            ...(dim === "officer" ? [textCol(t("creditreport.pi.branch"), r => r.branch)] : []),
            moneyCol("Opening", r => r.opening),
            moneyCol("Left (value)", r => (r.left || {}).value),
            intCol("Left (count)", r => (r.left || {}).count),
            pctCol("Recovery rate", r => r.recoveryRate),
            moneyCol("Reduction (value)", r => (r.reduction || {}).value),
            intCol("Reduction (count)", r => (r.reduction || {}).count),
            moneyCol("New NPL", r => (r.newNpl || {}).value),
            moneyCol("Net", r => r.net),
            ...(dim === "branch" || dim === "officer" ? [moneyCol("Target", r => r.target)] : [])
        ];
        return { name: `Recovery_${dim}`.slice(0, 31), title: `${t("creditreport.hub.gAction")} — Recovery by ${label}`, info: [], cols, rows: d.byDim, freezeCols: 1 };
    }

    // ========================================
    // 20-23: Top Risk Contributors — GET /api/credit-intelligence/risk?dim=
    // (every row for the dim, not just the Top 10 the page itself shows)
    // ========================================
    const RISK_DIMS = [["branch", "Branch"], ["officer", "Officer"], ["product", "Product"], ["location", "District"]];
    async function sheetRisk(dim, label) {
        const d = await get("/api/credit-intelligence/risk", { dim });
        if (!d || !Array.isArray(d.rows)) return null;
        const cols = [
            textCol(t("creditreport.risk.colName"), r => r.name || r.key),
            ...(dim === "officer" ? [textCol(t("creditreport.pi.branch"), r => r.branch)] : []),
            moneyCol(t("creditreport.pi.kOutstanding"), r => r.os),
            moneyCol(t("creditreport.pi.kNplValue"), r => r.nplValue),
            intCol(t("creditreport.pi.kNplAccounts"), r => r.npl),
            pctCol(t("creditreport.pi.kNplPct"), r => r.nplPct),
            pctCol(t("creditreport.pi.kParPct"), r => r.parPct),
            pctCol(t("creditreport.risk.colNplGrowth"), r => r.nplGrowth),
            moneyCol(t("creditreport.risk.colNewNpl"), r => r.newNpl ? r.newNpl.value : null),
            pctCol(t("creditreport.risk.contribution"), r => r.contribution)
        ];
        return { name: `RiskContrib_${dim}`.slice(0, 31), title: `${t("creditreport.hub.gRisk")} — Top Risk Contributors (${label})`, info: [], cols, rows: d.rows, freezeCols: 1 };
    }

    // ========================================
    // 24: Meeting Report's CO/FSRO/Digital team split (with WO balance)
    // — GET /api/creditreport/branch-productivity-summary, branch="All
    // Branch" (the server's own magic value for every branch combined).
    // The only figure on the Meeting Report unique to it (everything
    // else there is already covered by the Daily Monitoring / Risk
    // Contributor sheets above).
    // ========================================
    async function sheetMeetingTeamSplit() {
        const d = await get("/api/creditreport/branch-productivity-summary", { branch: "All Branch" });
        if (!d) return null;
        const buckets = [
            ["co", t("creditreport.byBranch.teamCo")], ["fsro", t("creditreport.byCO.fsro")],
            ["digital", t("creditreport.byBranch.teamDigital")], ["total", t("creditreport.risk.total")]
        ].map(([key, label]) => ({ label, ...(d[key] || {}) }));
        const cols = [
            textCol(t("creditreport.mr.byTeam"), r => r.label),
            moneyCol(t("creditreport.mr.k.os"), r => (r.loanOutstanding || {}).value),
            moneyCol(t("creditreport.mr.k.disb"), r => (r.loanDisburse || {}).value),
            // Loan Payoff (Loan Completed "Paid off" in the period, value =
            // last OS); blank when the server has none.
            moneyCol(t("creditreport.mr.k.payoff"), r => r.loanPayoff ? r.loanPayoff.value : null),
            intCol(`${t("creditreport.mr.k.payoff")} #LD`, r => r.loanPayoff ? r.loanPayoff.ld : null),
            intCol(`${t("creditreport.mr.k.payoff")} #CIF`, r => r.loanPayoff ? r.loanPayoff.cif : null),
            intCol(`${t("creditreport.mr.k.payoff")} #Renew`, r => r.loanPayoff && r.loanPayoff.renew != null ? r.loanPayoff.renew : null),
            pctCol("PAR %", r => (r.parT24 || {}).parPct),
            pctCol("NPL %", r => (r.nbcOverdue && r.nbcOverdue.nonPerformingLoan || {}).parPct),
            moneyCol(t("creditreport.detail.woBalanceWO"), r => (r.writeOff && r.writeOff.balanceWO || {}).prn),
            intCol(t("creditreport.detail.colCifHash"), r => (r.writeOff && r.writeOff.balanceWO || {}).cif)
        ];
        return { name: "MeetingReport_Team", title: `${t("creditreport.hub.meeting")} — CO / FSRO / Digital`, info: [], cols, rows: buckets, freezeCols: 1 };
    }

    // ========================================
    // 25: Portfolio composition — GET /api/credit-intelligence/overview
    // (branch/product/location tabs, each row's share of the portfolio)
    // ========================================
    async function sheetPortfolioComposition() {
        const d = await get("/api/credit-intelligence/overview", {});
        if (!d || !d.composition) return null;
        const dims = [["branch", t("creditreport.pi.byBranch")], ["product", t("creditreport.pi.byProduct")], ["location", t("creditreport.pi.byDistrict")]];
        const rows = [];
        dims.forEach(([key, label]) => (d.composition[key] || []).forEach(r => rows.push({ ...r, dim: label })));
        const cols = [
            textCol(t("creditreport.hub.sectionPortfolio"), r => r.dim),
            textCol(t("creditreport.risk.colName"), r => r.name || t("creditreport.pi.otherAddress")),
            moneyCol(t("creditreport.pi.kOutstanding"), r => r.os),
            pctCol(t("creditreport.crk.colShare"), r => r.share),
            pctCol(t("creditreport.pi.kNplPct"), r => r.nplPct),
            pctCol(t("creditreport.pi.kParPct"), r => r.parPct)
        ];
        return { name: "Portfolio_Composition", title: `${t("creditreport.hub.gOverview")} — Composition`, info: [], cols, rows, freezeCols: 1 };
    }

    // ========================================
    // 26: Forecast — GET /api/credit-intelligence/forecast?dim=
    // One row per (dimension group, month): history actual, then
    // Best/Base/Stress for the forecast months.
    // ========================================
    async function sheetForecast() {
        const rows = [];
        for (const [dim, label] of [["portfolio", "Portfolio"], ["branch", "Branch"], ["product", "Product"]]) {
            const d = await get("/api/credit-intelligence/forecast", { dim, horizon: 3 });
            if (!d || !Array.isArray(d.groups)) continue;
            d.groups.forEach(g => {
                if (!g.available) return;
                (g.history || []).forEach(h => rows.push({ dim: label, group: g.label || g.key, month: h.month, kind: "History", parPct: h.parPct, par: h.par, os: h.os }));
                (g.forecast && g.forecast.base || []).forEach((b, i) => {
                    const best = g.forecast.best[i], stress = g.forecast.stress[i];
                    rows.push({ dim: label, group: g.label || g.key, month: b.month, kind: "Forecast", parPct: b.parPct, par: b.par, best: best && best.parPct, stress: stress && stress.parPct });
                });
            });
        }
        if (!rows.length) return null;
        const cols = [
            textCol("Dimension", r => r.dim),
            textCol(t("creditreport.risk.colName"), r => r.group),
            textCol(t("creditreport.mr.month"), r => r.month),
            textCol("History / forecast", r => r.kind),
            pctCol("PAR % (base)", r => r.parPct),
            moneyCol("PAR", r => r.par),
            pctCol("PAR % (best)", r => r.best),
            pctCol("PAR % (stress)", r => r.stress)
        ];
        return { name: "ParForecast", title: `${t("creditreport.hub.gForecast")}`, info: [], cols, rows, freezeCols: 1 };
    }

    // ========================================
    // Orchestrator — a pool of 3 concurrent sheet builders (25+ fetches
    // in total; firing them all at once the way Snapshot All does its 4
    // would be unkind to the backend), one progress bar, one workbook.
    // ========================================
    const dmTitle = tile => `${t("creditreport.hub.sectionDaily")} — ${t(tile)}`;
    // Named individually (not just inline in SHEET_JOBS below) so each
    // one can also be called on its own — the 4 Daily Monitoring pages'
    // own "Export Excel"/"Export PDF" buttons (cr-export.js) reuse these
    // exact builders via window.crExportDailyMonitoring, so a single-page
    // export is the same section/lane/field, colour-coded report as
    // Export All gives that page, not just whatever the on-screen
    // Comparison dropdown happens to be showing.
    const sheetDmBranch = asOf => sheetDailyMonitoring({
        asOf,
        path: "/api/creditreport/summary", historyPath: "/api/creditreport/summary/history",
        planPath: "/api/creditreport/plan-vs-actual", planMatchField: "branch",
        name: "DailyMonitoring_Branch", title: dmTitle("creditreport.hub.tileBranch"), identityKey: "branch", groups: branchGroups()
    });
    const sheetDmOfficer = asOf => sheetDailyMonitoring({
        asOf,
        path: "/api/creditreport/byco", historyPath: "/api/creditreport/byco/history",
        planPath: "/api/creditreport/officer-plan-vs-actual", planMatchField: "id",
        name: "DailyMonitoring_Officer", title: dmTitle("creditreport.hub.tileOfficer"), identityKey: "name", groups: officerGroups(),
        identityLabel: t("creditreport.compare.colName"), staffCols: true
    });
    const sheetDmProduct = asOf => sheetDailyMonitoring({
        asOf,
        path: "/api/creditreport/byproduct", historyPath: "/api/creditreport/byproduct/history",
        planPath: null, planMatchField: null,
        name: "DailyMonitoring_Product", title: dmTitle("creditreport.hub.tileProduct"), identityKey: "product", groups: productLikeGroups()
    });
    const sheetDmLocation = asOf => sheetDailyMonitoring({
        asOf,
        path: "/api/creditreport/bylocation", historyPath: "/api/creditreport/bylocation/history",
        planPath: null, planMatchField: null,
        name: "DailyMonitoring_Location", title: dmTitle("creditreport.hub.tileLocation"), identityKey: "location", groups: productLikeGroups(), otherLabel: t("creditreport.pi.otherAddress")
    });
    window.crExportDailyMonitoring = { branch: sheetDmBranch, officer: sheetDmOfficer, product: sheetDmProduct, location: sheetDmLocation };

    const SHEET_JOBS = [
        sheetDmBranch,
        sheetDmOfficer,
        sheetDmProduct,
        sheetDmLocation,
        sheetCustomerRisk,
        sheetCustomerPrediction,
        sheetRootCause,
        sheetRecoveryActions,
        sheetsNplMovement, // returns an array of 5 sheets
        ...RECOVERY_DIMS.map(([dim, label]) => () => sheetRecovery(dim, label)),
        ...RISK_DIMS.map(([dim, label]) => () => sheetRisk(dim, label)),
        sheetMeetingTeamSplit,
        sheetPortfolioComposition,
        sheetForecast
    ];

    async function runPool(jobs, size, onProgress) {
        const sheets = [];
        let next = 0, done = 0;
        async function worker() {
            while (next < jobs.length) {
                const i = next++;
                try {
                    const result = await jobs[i]();
                    if (Array.isArray(result)) sheets.push(...result.filter(Boolean));
                    else if (result) sheets.push(result);
                } catch (e) {
                    console.error("[export all] sheet failed:", e);
                }
                done++;
                onProgress && onProgress(done, jobs.length);
            }
        }
        await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, worker));
        return sheets;
    }

    function fileName(asOf) {
        if (asOf) return `CreditReport_DailyMonitoring_${asOf.replace(/-/g, "")}.xlsx`;
        const d = new Date();
        const pad = n => String(n).padStart(2, "0");
        return `CreditReport_All_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.xlsx`;
    }

    // Asks what to export: the latest data (every sheet, as before) or a
    // saved Daily History date (the 4 Daily Monitoring sheets only — the
    // other reports aren't saved per day). Resolves { asOf: null | date },
    // or null when cancelled.
    // opts (all optional): title, latestHint, dateHint, okLabel — the
    // Branch Meeting Report button reuses this dialog with its own words.
    function askExportDate(opts = {}) {
        return new Promise(resolve => {
            const pad = n => String(n).padStart(2, "0");
            const now = new Date(Date.now() + 7 * 3600 * 1000); // Phnom Penh
            const max = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
            const wrap = document.createElement("div");
            wrap.className = "cr-xd-backdrop";
            wrap.innerHTML = `
              <div class="cr-xd" role="dialog" aria-modal="true" aria-labelledby="crXdTitle">
                <div class="cr-xd-title" id="crXdTitle">${opts.title || t("creditreport.hub.exportAll")}</div>
                <label class="cr-xd-opt"><input type="radio" name="crXdMode" value="latest" checked>
                  <span><b>${t("creditreport.hub.exportLatest")}</b><small>${opts.latestHint || t("creditreport.hub.exportLatestHint")}</small></span></label>
                <label class="cr-xd-opt"><input type="radio" name="crXdMode" value="date">
                  <span><b>${t("creditreport.hub.exportByDate")}</b><small>${opts.dateHint || t("creditreport.hub.exportByDateHint")}</small></span></label>
                <input type="date" class="cr-xd-date" max="${max}" disabled aria-label="${t("creditreport.hub.exportByDate")}">
                <div class="cr-xd-err" role="alert"></div>
                <div class="cr-xd-actions">
                  <button type="button" class="cr-xd-cancel">${t("common.cancel")}</button>
                  <button type="button" class="cr-xd-ok">${opts.okLabel || t("creditreport.hub.exportGo")}</button>
                </div>
              </div>`;
            document.body.appendChild(wrap);
            const date = wrap.querySelector(".cr-xd-date");
            const err = wrap.querySelector(".cr-xd-err");
            const mode = () => wrap.querySelector("input[name=crXdMode]:checked").value;
            wrap.querySelectorAll("input[name=crXdMode]").forEach(r => r.addEventListener("change", () => {
                date.disabled = mode() !== "date";
                err.textContent = "";
                if (!date.disabled) date.focus();
            }));
            date.addEventListener("input", () => { err.textContent = ""; });
            const close = v => { document.removeEventListener("keydown", onKey); wrap.remove(); resolve(v); };
            const onKey = e => { if (e.key === "Escape") close(null); };
            document.addEventListener("keydown", onKey);
            wrap.addEventListener("click", e => { if (e.target === wrap) close(null); });
            wrap.querySelector(".cr-xd-cancel").addEventListener("click", () => close(null));
            wrap.querySelector(".cr-xd-ok").addEventListener("click", () => {
                if (mode() === "latest") return close({ asOf: null });
                if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || date.value > max) {
                    err.textContent = t("creditreport.hub.exportPickDate");
                    return;
                }
                close({ asOf: date.value });
            });
            wrap.querySelector(".cr-xd-ok").focus();
        });
    }

    // The message the user actually sees on a failure — on a phone
    // there's no console to check, so the real error (CDN blocked,
    // a backend 500, …) rides along in the toast itself rather than
    // only going to console.error.
    function failToast(reason, e) {
        const detail = e && e.message ? ` (${reason}: ${e.message})` : reason ? ` (${reason})` : "";
        toast(`${t("creditreport.export.failed")}${detail}`, "error");
    }

    // onStart: called once the user has confirmed (not while the date
    // dialog is open) — the hub flips its button to "running" then.
    async function exportAll({ onStart } = {}) {
        if (typeof window.ArrExport === "undefined") { failToast("ArrExport"); return; }
        const choice = await askExportDate();
        if (!choice) return;
        if (typeof onStart === "function") onStart();
        const asOf = choice.asOf;
        const jobs = asOf
            ? [sheetDmBranch, sheetDmOfficer, sheetDmProduct, sheetDmLocation].map(f => () => f(asOf))
            : SHEET_JOBS.map(f => () => f());
        if (typeof showAppLoading === "function") showAppLoading(t("creditreport.hub.exportAllRunning"), { progress: true, key: "cr:export-all" });

        // Two phases, reported separately: gathering every report's own
        // data (each sheet builder already swallows its own fetch
        // errors — see runPool — so this only catches something truly
        // unexpected), then handing it all to ArrExport/ExcelJS to
        // actually write the file (loaded from a CDN the first time
        // it's used — a network/CDN block shows up here, the same way
        // it would on any of the 4 Daily Monitoring reports' own Excel
        // export).
        let sheets;
        try {
            sheets = await runPool(jobs, 3, (done, total) => {
                window.setAppLoadingProgress && window.setAppLoadingProgress((done / total) * 70, t("creditreport.hub.exportAllRunning"));
            });
        } catch (e) {
            console.error("[export all] gathering report data failed:", e);
            failToast("data", e);
            if (typeof hideAppLoading === "function") hideAppLoading();
            return;
        }
        if (!sheets.length) {
            if (asOf) toast(t("creditreport.hub.exportNoSnapshot", { date: dmy(asOf) }), "error");
            else failToast("no data");
            if (typeof hideAppLoading === "function") hideAppLoading();
            return;
        }
        try {
            window.setAppLoadingProgress && window.setAppLoadingProgress(75, t("creditreport.export.creatingExcel"));
            await window.ArrExport.excel({
                filename: fileName(asOf),
                freezeCols: 1,
                sheets,
                onProgress: f => window.setAppLoadingProgress && window.setAppLoadingProgress(75 + f * 25, t("creditreport.export.wait"))
            });
            toast(t("creditreport.hub.exportAllDone", { n: sheets.length }), "success");
        } catch (e) {
            console.error("[export all] workbook build failed:", e);
            failToast("xlsx", e);
        } finally {
            if (typeof hideAppLoading === "function") hideAppLoading();
        }
    }

    window.crExportAll = exportAll;
    window.crAskReportDate = askExportDate;
})();
