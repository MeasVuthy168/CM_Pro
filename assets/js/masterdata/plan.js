// ========================================
// Master Data > Monthly Plan — ផែនការប្រចាំខែ (admin only)
// The targets the Daily Monitoring reports by Branch / Officer are
// measured against, one month at a time:
//   GET|PUT /api/admin/monthly-plan?month=YYYY-MM&dim=branch|officer
// The table is filled from the server's list of branches / officers
// (plus any planned key no longer in it), edited in place, and
// saved for the whole tab at once. "Copy from last month" and Excel
// import only fill the table — nothing is saved until Save.
// ========================================

const mpUser = (() => {
    try {
        return JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}");
    } catch (e) {
        return {};
    }
})();
if (String(mpUser.role || "").toLowerCase() !== "admin") location.replace("/CM_Pro/pages/masterdata/index.html");

const t = (key, vars) => {
    let s = window.CMI18n ? CMI18n.t(key) : key;
    for (const [k, v] of Object.entries(vars || {})) s = s.replace(`{${k}}`, v);
    return s;
};

const MP_EP = API.BASE_URL + "/api/admin/monthly-plan";

// Column groups, in table order. A metric the tab doesn't have is skipped.
const MP_GROUPS = [
    {
        label: "masterdata.plan.grpOs",
        metrics: [
            ["osCount", "masterdata.plan.colLoans"],
            ["osClients", "masterdata.plan.colClients"],
            ["osKhr", "masterdata.plan.colKhr"],
            ["osSmall", "masterdata.plan.colSmall"],
            ["osAmount", "masterdata.plan.colOsAmount"]
        ]
    },
    { label: "masterdata.plan.grpDisb", metrics: [["disbCount", "masterdata.plan.colLoans"], ["disbAmount", "masterdata.plan.colAmount"]] },
    { label: "masterdata.plan.grpLos", metrics: [["losCount"]] },
    // Balance At Risk (owner, 27-28/11/2026): PAR Value $ — the month's
    // projection of the NBC Overdue balance, used only by Daily
    // Monitoring's "Projection vs Actual" — then the PAR % plan. The 3rd
    // item: a hint under the column head.
    { label: "masterdata.plan.colNbc", metrics: [["nbcOverdueValue", "masterdata.plan.colParValue", "masterdata.plan.hintParValue"], ["nbcOverduePct", "masterdata.plan.colParPct"]] },
    { label: "masterdata.plan.colNpl", metrics: [["nplPct"]] },
    // "NPL Collect YTD": the yearly plan of NPL principal collected (HQ PLAN-BP).
    { label: "masterdata.plan.colRecovery", metrics: [["nplRecovery"]] },
    { label: "masterdata.plan.colWo", metrics: [["woCollected"]] },
    { label: "masterdata.plan.colWoYtd", metrics: [["woYtd"]] }
];
// Officer rows are compared with their branch plan on these.
const MP_COMPARE = ["osAmount", "disbAmount"];

const mp = {
    month: "",
    dim: "branch",
    metrics: [],          // [{ key, kind }]
    options: [],          // [{ key, label, id?, branch? }]
    saved: {},            // key -> { metric: number }
    values: {},           // key -> { metric: string } (what the inputs hold)
    branchPlan: {},       // officer tab: the branch plan, for the comparison
    loading: false
};

function mpEsc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function mpNotify(message, type = "info") {
    if (typeof CMToast !== "undefined" && CMToast.show) CMToast.show({ type, title: message, message: "", duration: 3000 });
    else alert(message);
}

function mpHeaders(json) {
    const h = { Authorization: `Bearer ${API.getToken()}` };
    if (json) h["Content-Type"] = "application/json";
    return h;
}

function mpKind(metric) {
    return (mp.metrics.find(m => m.key === metric) || {}).kind || "amount";
}

// "1,200.5" / "$1200" / "2.5%" -> number, "" -> null
function mpParse(v) {
    const s = String(v ?? "").replace(/[,\s$%]/g, "");
    if (s === "") return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
}

function mpFormat(kind, n) {
    if (n === null || n === undefined || n === "" || Number.isNaN(n)) return "";
    if (kind === "pct") return String(n);
    return Number(n).toLocaleString("en-US", { maximumFractionDigits: kind === "count" ? 0 : 2 });
}

function mpShort(n) {
    if (!Number.isFinite(n)) return "-";
    const a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
    if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    return mpFormat("amount", n);
}

function mpThisMonth() {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);
}

function mpPrevMonth(month) {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 2, 1));
    return d.toISOString().slice(0, 7);
}

function mpMonthText(month) {
    const [y, m] = month.split("-");
    return `${m}-${y}`;
}

// ---------- dirty state ----------
function mpRowsFromValues() {
    const out = {};
    for (const [key, row] of Object.entries(mp.values)) {
        const clean = {};
        for (const m of mp.metrics) {
            const n = mpParse(row[m.key]);
            if (n !== null && !Number.isNaN(n)) clean[m.key] = n;
        }
        if (Object.keys(clean).length) out[key] = clean;
    }
    return out;
}

function mpChangedCount() {
    const now = mpRowsFromValues();
    const keys = new Set([...Object.keys(now), ...Object.keys(mp.saved)]);
    let n = 0;
    for (const k of keys) {
        const a = now[k] || {};
        const b = mp.saved[k] || {};
        if (mp.metrics.some(m => (a[m.key] ?? null) !== (b[m.key] ?? null))) n++;
    }
    return n;
}

function mpInvalidCount() {
    let n = 0;
    for (const row of Object.values(mp.values)) {
        for (const m of mp.metrics) {
            const v = mpParse(row[m.key]);
            if (v === null) continue;
            if (Number.isNaN(v) || v < 0 || (m.kind === "pct" && v > 100)) n++;
        }
    }
    return n;
}

function mpIsDirty() {
    return mpChangedCount() > 0;
}

function mpPaintSaveBar() {
    const n = mpChangedCount();
    const bar = document.getElementById("mpSaveBar");
    bar.hidden = n === 0;
    document.getElementById("mpDirtyText").textContent = t("masterdata.plan.unsavedCount", { n });
}

function mpConfirmDiscard() {
    return !mpIsDirty() || window.confirm(t("masterdata.plan.discardConfirm"));
}

// ---------- load ----------
async function mpFetch(month, dim, withOptions) {
    const url = `${MP_EP}?month=${encodeURIComponent(month)}&dim=${dim}${withOptions ? "" : "&options=0"}`;
    const res = await fetch(url, { headers: mpHeaders() });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) throw new Error(body.message || `HTTP ${res.status}`);
    return body;
}

async function mpLoad() {
    mp.loading = true;
    mpState("");
    mpSkeleton(true);
    document.getElementById("mpTable").innerHTML = "";
    try {
        const [data, branch] = await Promise.all([
            mpFetch(mp.month, mp.dim, true),
            mp.dim === "officer" ? mpFetch(mp.month, "branch", false) : Promise.resolve(null)
        ]);
        mp.metrics = data.metrics || [];
        mp.options = data.options || [];
        mp.saved = data.rows || {};
        mp.branchPlan = branch ? branch.rows || {} : {};
        mp.values = {};
        for (const [key, row] of Object.entries(mp.saved)) {
            mp.values[key] = {};
            for (const m of mp.metrics) {
                if (row[m.key] !== undefined) mp.values[key][m.key] = mpFormat(m.kind, row[m.key]);
            }
        }
        const by = data.updatedBy ? t("masterdata.plan.updatedBy", {
            user: data.updatedBy,
            at: data.updatedAt ? new Date(data.updatedAt).toLocaleString("en-GB", { timeZone: "Asia/Phnom_Penh", hour12: false }).slice(0, 17) : ""
        }) : t("masterdata.plan.notSetYet");
        document.getElementById("mpUpdated").textContent = by;
        mpState("");
        mpSkeleton(false);
        mpPaintFilters();
        mpRender();
    } catch (e) {
        console.error("monthly plan load failed:", e);
        mpSkeleton(false);
        document.getElementById("mpTitle").textContent = "";
        document.getElementById("mpUpdated").textContent = "";
        mpState(t("masterdata.plan.loadFailed"));
    } finally {
        mp.loading = false;
        mpPaintSaveBar();
    }
}

// Loading: shimmering placeholder rows, like the Daily Monitoring reports.
function mpSkeleton(on) {
    document.getElementById("mpSkeleton").hidden = !on;
    document.querySelector(".mp-table-wrap").hidden = on;
    const title = document.getElementById("mpTitle");
    if (on) title.innerHTML = '<span class="mp-skel mp-skel-title"></span>';
    if (on) document.getElementById("mpUpdated").innerHTML = '<span class="mp-skel mp-skel-sub"></span>';
}

function mpState(text) {
    const el = document.getElementById("mpState");
    el.hidden = !text;
    el.textContent = text || "";
}

// ---------- render ----------
function mpGroups() {
    return MP_GROUPS
        .map(g => ({ ...g, metrics: g.metrics.filter(([k]) => mp.metrics.some(m => m.key === k)) }))
        .filter(g => g.metrics.length);
}

// Options plus any planned key the reports no longer list (kept visible
// so its plan isn't silently lost on the next save).
// Officers moved to "Stop Disburse" run no portfolio of their own, so
// they get no plan (same rule as Smart Alerts). One that already has a
// plan this month stays listed, so that plan can still be seen / cleared.
function mpStopped(o) {
    return mp.dim === "officer" && String(o.branch || "").trim().toLowerCase() === "stop disburse";
}
function mpHasPlan(key) {
    return Object.values(mp.values[key] || {}).some(v => String(v ?? "").trim() !== "");
}

function mpAllRows() {
    const known = new Set(mp.options.map(o => o.key));
    const extra = Object.keys(mp.values).filter(k => !known.has(k))
        .map(k => ({ key: k, label: k, missing: true }));
    return mp.options.filter(o => !mpStopped(o) || mpHasPlan(o.key)).concat(extra);
}

function mpVisibleRows() {
    let rows = mpAllRows();
    if (mp.dim !== "officer") return rows;
    const branch = document.getElementById("mpBranchFilter").value;
    const team = document.getElementById("mpTeamFilter").value;
    const q = document.getElementById("mpSearch").value.trim().toLowerCase();
    if (branch) rows = rows.filter(r => (r.branch || "") === branch);
    if (team) rows = rows.filter(r => r.team === team);
    if (q) rows = rows.filter(r => `${r.label} ${r.id || r.key}`.toLowerCase().includes(q));
    return rows;
}

function mpInputCell(key, metric) {
    const kind = mpKind(metric);
    const v = (mp.values[key] || {})[metric] ?? "";
    const n = mpParse(v);
    const bad = n !== null && (Number.isNaN(n) || n < 0 || (kind === "pct" && n > 100));
    return `<td><input class="mp-in${bad ? " mp-bad" : ""}" data-key="${mpEsc(key)}" data-metric="${metric}" value="${mpEsc(v)}" inputmode="${kind === "count" ? "numeric" : "decimal"}" autocomplete="off" placeholder="—"></td>`;
}

function mpSum(rows, metric) {
    let s = 0, any = false;
    for (const r of rows) {
        const n = mpParse((mp.values[r.key] || {})[metric]);
        if (n !== null && !Number.isNaN(n)) { s += n; any = true; }
    }
    return any ? s : null;
}

// The Total row's figure for one column. Counts and amounts add up. A %
// can't: it is weighted by each row's Loan Outstanding plan —
// Σ(% × outstanding) ÷ Σ outstanding — and only when every row shown has
// both, so a partial total never reads as the whole one.
function mpTotal(rows, metric) {
    if (mpKind(metric) !== "pct") return mpSum(rows, metric);
    if (!rows.length) return null;
    let weighted = 0, os = 0;
    for (const r of rows) {
        const v = mp.values[r.key] || {};
        const pct = mpParse(v[metric]);
        const amt = mpParse(v.osAmount);
        if (pct === null || Number.isNaN(pct) || amt === null || Number.isNaN(amt)) return null;
        weighted += pct * amt;
        os += amt;
    }
    return os > 0 ? Math.round((weighted / os) * 100) / 100 : null;
}

// Officer tab: each branch's officers added up next to its branch plan —
// all of them, whatever the team / search filter shows.
function mpBranchOfficers(branch) {
    return mpAllRows().filter(r => (r.branch || "—") === branch);
}

function mpCompareChips(branch, rows = mpBranchOfficers(branch)) {
    return MP_COMPARE.filter(k => mp.metrics.some(m => m.key === k)).map(k => {
        const sum = mpSum(rows, k);
        const plan = (mp.branchPlan[branch] || {})[k];
        const label = t(k === "osAmount" ? "masterdata.plan.grpOs" : "masterdata.plan.grpDisb");
        if (plan === undefined) return `<span class="mp-chip">${mpEsc(label)}: ${mpShort(sum ?? 0)} · ${mpEsc(t("masterdata.plan.noBranchPlan"))}</span>`;
        const same = Math.abs((sum ?? 0) - plan) < 0.005;
        return `<span class="mp-chip ${same ? "mp-chip-ok" : "mp-chip-warn"}">${same ? "✓" : "⚠"} ${mpEsc(label)}: ${mpShort(sum ?? 0)} / ${mpShort(plan)}</span>`;
    }).join("");
}

function mpRender() {
    const groups = mpGroups();
    const cols = groups.flatMap(g => g.metrics.map(([k]) => k));
    const two = groups.some(g => g.metrics.length > 1);
    const nameHead = t(mp.dim === "branch" ? "masterdata.plan.tabBranch" : "masterdata.plan.tabOfficer");

    let head = `<thead><tr><th class="mp-name" ${two ? 'rowspan="2"' : ""}>${mpEsc(nameHead)}</th>`;
    head += groups.map(g => g.metrics.length > 1
        ? `<th class="mp-grp" colspan="${g.metrics.length}"><span>${mpEsc(t(g.label))}</span></th>`
        : `<th class="mp-wrap" ${two ? 'rowspan="2"' : ""}>${mpEsc(t(g.label))}</th>`).join("");
    head += "</tr>";
    if (two) {
        head += "<tr>" + groups.filter(g => g.metrics.length > 1)
            .flatMap(g => g.metrics.map(([, l, hint]) => `<th>${mpEsc(t(l))}${hint ? `<small class="mp-th-hint">${mpEsc(t(hint))}</small>` : ""}</th>`)).join("") + "</tr>";
    }
    head += "</thead>";

    const rows = mpVisibleRows();
    const rowHtml = r => {
        const sub = mp.dim === "officer" ? `<small>${mpEsc(r.id || r.key)}${r.branch ? ` · ${mpEsc(r.branch)}` : ""}</small>` : "";
        const miss = r.missing ? `<small class="mp-missing">${mpEsc(t("masterdata.plan.notInReport"))}</small>` : "";
        return `<tr><td class="mp-name"><b>${mpEsc(r.label)}</b>${sub}${miss}</td>${cols.map(c => mpInputCell(r.key, c)).join("")}</tr>`;
    };

    let body = "";
    if (mp.dim === "officer") {
        const byBranch = new Map();
        rows.forEach(r => {
            const b = r.branch || "—";
            if (!byBranch.has(b)) byBranch.set(b, []);
            byBranch.get(b).push(r);
        });
        for (const [b, list] of byBranch) {
            // The cell spans the row; its content stays in view while the
            // table scrolls sideways.
            body += `<tr class="mp-group"><td colspan="${cols.length + 1}"><div class="mp-group-in"><b>${mpEsc(b)}</b> <span class="mp-group-n">${list.length}</span><div class="mp-chips">${mpCompareChips(b)}</div></div></td></tr>`;
            body += list.map(rowHtml).join("");
        }
    } else {
        body = rows.map(rowHtml).join("");
    }

    const totals = cols.map(c => {
        const s = mpTotal(rows, c);
        return `<td>${s === null ? "—" : mpEsc(mpFormat(mpKind(c), s))}</td>`;
    }).join("");
    const foot = rows.length ? `<tfoot><tr><td class="mp-name"><b>${mpEsc(t("masterdata.plan.total"))}</b></td>${totals}</tr></tfoot>` : "";

    const table = document.getElementById("mpTable");
    table.innerHTML = head + `<tbody>${body}</tbody>` + foot;
    mpStickHead();
    document.getElementById("mpTitle").textContent = `${nameHead} · ${t("masterdata.plan.heroTitle")} ${mpMonthText(mp.month)}`;
    if (!rows.length) mpState(t("masterdata.plan.noRows"));
    document.getElementById("mpNoteDim").textContent = t(`masterdata.plan.note_${mp.dim}`);
    if (typeof mpPaintStatus === "function") { mpPaintStatus(); requestAnimationFrame(mpFit); }
}

function mpPaintFilters() {
    const box = document.getElementById("mpOfficerFilters");
    box.hidden = mp.dim !== "officer";
    if (mp.dim !== "officer") return;
    const sel = document.getElementById("mpBranchFilter");
    const keep = sel.value;
    const branches = [...new Set(mpAllRows().map(o => o.branch).filter(Boolean))].sort();
    sel.innerHTML = `<option value="">${mpEsc(t("masterdata.plan.allBranches"))}</option>` +
        branches.map(b => `<option value="${mpEsc(b)}">${mpEsc(b)}</option>`).join("");
    if (branches.includes(keep)) sel.value = keep;
    const team = document.getElementById("mpTeamFilter");
    const keepTeam = team.value;
    team.innerHTML = [["", "masterdata.plan.allTeams"], ["co", "masterdata.plan.teamCo"], ["fsro", "masterdata.plan.teamFsro"]]
        .map(([v, k]) => `<option value="${v}">${mpEsc(t(k))}</option>`).join("");
    team.value = keepTeam;
}

// ---------- editing ----------
document.getElementById("mpTable").addEventListener("input", e => {
    const el = e.target.closest("input.mp-in");
    if (!el) return;
    const { key, metric } = el.dataset;
    if (!mp.values[key]) mp.values[key] = {};
    mp.values[key][metric] = el.value;
    const n = mpParse(el.value);
    const kind = mpKind(metric);
    el.classList.toggle("mp-bad", n !== null && (Number.isNaN(n) || n < 0 || (kind === "pct" && n > 100)));
    mpPaintSaveBar();
    mpPaintTotals();
});

// Thousands separators once the field is left; plain digits while typing.
document.getElementById("mpTable").addEventListener("focusout", e => {
    const el = e.target.closest("input.mp-in");
    if (!el) return;
    const n = mpParse(el.value);
    if (n === null || Number.isNaN(n)) return;
    el.value = mpFormat(mpKind(el.dataset.metric), n);
    mp.values[el.dataset.key][el.dataset.metric] = el.value;
    if (mp.dim === "officer") mpRepaintChips();
});

document.getElementById("mpTable").addEventListener("focusin", e => {
    const el = e.target.closest("input.mp-in");
    if (!el) return;
    el.value = el.value.replace(/,/g, "");
});

// Total row (and the officer chips) without rebuilding the inputs.
function mpPaintTotals() {
    const foot = document.querySelector("#mpTable tfoot tr");
    if (!foot) return;
    const rows = mpVisibleRows();
    const cols = mpGroups().flatMap(g => g.metrics.map(([k]) => k));
    cols.forEach((c, i) => {
        const s = mpTotal(rows, c);
        foot.children[i + 1].textContent = s === null ? "—" : mpFormat(mpKind(c), s);
    });
}

function mpRepaintChips() {
    document.querySelectorAll("#mpTable tr.mp-group").forEach(tr => {
        const b = tr.querySelector("b").textContent;
        tr.querySelector(".mp-chips").innerHTML = mpCompareChips(b);
    });
}

// ---------- save ----------
async function mpSave() {
    if (mpInvalidCount()) {
        mpNotify(t("masterdata.plan.invalid"), "error");
        return;
    }
    const btn = document.getElementById("mpSave");
    btn.disabled = true;
    if (typeof showAppLoading === "function") showAppLoading(t("masterdata.plan.saving"));
    try {
        const res = await fetch(MP_EP, {
            method: "PUT",
            headers: mpHeaders(true),
            body: JSON.stringify({ month: mp.month, dim: mp.dim, rows: mpRowsFromValues() })
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.ok) throw new Error(body.message || `HTTP ${res.status}`);
        mpNotify(t("masterdata.plan.saved"), "success");
        await mpLoad();
    } catch (e) {
        console.error("monthly plan save failed:", e);
        mpNotify(`${t("masterdata.plan.saveFailed")} ${e.message || ""}`, "error");
    } finally {
        btn.disabled = false;
        if (typeof hideAppLoading === "function") hideAppLoading();
    }
}

// ---------- copy from last month ----------
async function mpCopyPrev() {
    const prev = mpPrevMonth(mp.month);
    try {
        const data = await mpFetch(prev, mp.dim, false);
        const rows = data.rows || {};
        if (!Object.keys(rows).length) {
            mpNotify(t("masterdata.plan.prevEmpty", { month: mpMonthText(prev) }), "info");
            return;
        }
        if (Object.keys(mpRowsFromValues()).length && !window.confirm(t("masterdata.plan.copyConfirm", { month: mpMonthText(prev) }))) return;
        mp.values = {};
        for (const [key, row] of Object.entries(rows)) {
            mp.values[key] = {};
            for (const m of mp.metrics) if (row[m.key] !== undefined) mp.values[key][m.key] = mpFormat(m.kind, row[m.key]);
        }
        mpRender();
        mpPaintSaveBar();
        mpNotify(t("masterdata.plan.copied", { month: mpMonthText(prev) }), "success");
    } catch (e) {
        console.error(e);
        mpNotify(t("masterdata.plan.loadFailed"), "error");
    }
}

// ---------- Excel ----------
// Columns: ID/key, name, (branch), then one per metric headed
// "<label> [metricKey]" — the [key] is what import matches on.
function mpMetricLabel(metric) {
    for (const g of MP_GROUPS) {
        for (const [k, l] of g.metrics) {
            if (k === metric) return l ? `${t(g.label)} · ${t(l)}` : t(g.label);
        }
    }
    return metric;
}

async function mpExport() {
    try {
        const wb = await ArrExport.workbook();
        const ws = wb.addWorksheet(mp.dim);
        const metrics = mpGroups().flatMap(g => g.metrics.map(([k]) => k));
        const head = ["ID", t("masterdata.plan.colName")]
            .concat(mp.dim === "officer" ? [t("masterdata.plan.tabBranch")] : [])
            .concat(metrics.map(k => `${mpMetricLabel(k)} [${k}]`));
        ws.addRow([`${t("masterdata.plan.heroTitle")} ${mpMonthText(mp.month)} · ${mp.dim}`]);
        ws.addRow(head);
        const hr = ws.getRow(2);
        hr.font = { bold: true };
        hr.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
        hr.eachCell(c => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE7ECF5" } }; });
        mpAllRows().forEach(r => {
            const v = mp.values[r.key] || {};
            ws.addRow([r.key, r.label].concat(mp.dim === "officer" ? [r.branch || ""] : [])
                .concat(metrics.map(k => { const n = mpParse(v[k]); return n === null || Number.isNaN(n) ? null : n; })));
        });
        ws.columns.forEach((c, i) => { c.width = i === 1 ? 26 : i === 0 ? 14 : 16; });
        ws.views = [{ state: "frozen", xSplit: 2, ySplit: 2 }];
        await ArrExport.save(wb, `MonthlyPlan_${mp.month.replace("-", "")}_${mp.dim}.xlsx`);
    } catch (e) {
        console.error(e);
        mpNotify(t("masterdata.plan.excelFailed"), "error");
    }
}

async function mpImport(file) {
    try {
        await ArrExport.workbook();
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await file.arrayBuffer());
        const ws = wb.worksheets[0];
        if (!ws) throw new Error("empty");
        // Header row: the first with "[metricKey]" cells.
        let headRow = null, cols = {};
        ws.eachRow((row, n) => {
            if (headRow) return;
            const found = {};
            row.eachCell((cell, c) => {
                const m = /\[([a-zA-Z]+)\]\s*$/.exec(String(cell.text || ""));
                if (m && mp.metrics.some(x => x.key === m[1])) found[m[1]] = c;
            });
            if (Object.keys(found).length) { headRow = n; cols = found; }
        });
        if (!headRow) throw new Error(t("masterdata.plan.importNoHeader"));

        const known = new Map(mpAllRows().map(r => [String(r.key), r.key]));
        const norm = k => mp.dim === "officer" ? String(k).replace(/^0+/, "") : String(k);
        let matched = 0;
        const unknown = [];
        ws.eachRow((row, n) => {
            if (n <= headRow) return;
            const raw = String(row.getCell(1).text || "").trim();
            if (!raw) return;
            const key = known.get(norm(raw));
            if (!key) { unknown.push(raw); return; }
            mp.values[key] = mp.values[key] || {};
            for (const [metric, c] of Object.entries(cols)) {
                const cell = row.getCell(c);
                const v = cell.value && typeof cell.value === "object" && "result" in cell.value ? cell.value.result : cell.value;
                mp.values[key][metric] = v === null || v === undefined || v === "" ? "" : mpFormat(mpKind(metric), mpParse(v));
            }
            matched++;
        });
        mpRender();
        mpPaintSaveBar();
        mpNotify(t("masterdata.plan.imported", { n: matched }) + (unknown.length ? " " + t("masterdata.plan.importUnknown", { n: unknown.length, list: unknown.slice(0, 5).join(", ") }) : ""), unknown.length ? "warning" : "success");
    } catch (e) {
        console.error(e);
        mpNotify(`${t("masterdata.plan.importFailed")} ${e.message || ""}`, "error");
    }
}

// ---------- wiring ----------
document.getElementById("mpMonth").value = mp.month = mpThisMonth();
document.getElementById("mpMonth").addEventListener("change", e => {
    if (!e.target.value) { e.target.value = mp.month; return; }
    if (!mpConfirmDiscard()) { e.target.value = mp.month; return; }
    mp.month = e.target.value;
    mpLoad();
});
document.querySelectorAll(".mp-tab").forEach(btn => btn.addEventListener("click", () => {
    if (btn.dataset.dim === mp.dim || mp.loading || !mpConfirmDiscard()) return;
    document.querySelectorAll(".mp-tab").forEach(b => b.classList.toggle("active", b === btn));
    mp.dim = btn.dataset.dim;
    mpLoad();
}));
document.getElementById("mpBranchFilter").addEventListener("change", mpRender);
document.getElementById("mpTeamFilter").addEventListener("change", mpRender);
document.getElementById("mpSearch").addEventListener("input", mpRender);
document.getElementById("mpSave").addEventListener("click", mpSave);
document.getElementById("mpCancel").addEventListener("click", () => { if (mpConfirmDiscard()) mpLoad(); });
document.getElementById("mpCopyPrev").addEventListener("click", mpCopyPrev);
document.getElementById("mpExport").addEventListener("click", mpExport);
document.getElementById("mpImportBtn").addEventListener("click", () => document.getElementById("mpImport").click());
document.getElementById("mpImport").addEventListener("change", e => {
    const f = e.target.files[0];
    e.target.value = "";
    if (f) mpImport(f);
});
window.addEventListener("beforeunload", e => {
    if (mpIsDirty()) { e.preventDefault(); e.returnValue = ""; }
});
window.addEventListener("cm-language-changed", () => { mpPaintFilters(); mpRender(); });

// ========================================
// Entering figures like Excel (owner 18/12/2026) — every screen, but
// made for computers: ↑ ↓ (Enter / Shift+Enter) move between the cells,
// ← → too once the whole value is selected or the caret is at its edge,
// a cell's value is selected on entering it (typing replaces it), Esc
// puts back what it held, Ctrl+S saves. A block copied in Excel pastes
// from the cell in use (right and down). Computers also get a slim
// toolbar (Discard / Save / More) and a status bar (rows, changes, the column's sum).
// ========================================
function mpIsPc() { return document.body.classList.contains("cm-rb-on"); }
// the inputs as a grid: rows (not the branch headings) × columns
function mpGrid() {
    return [...document.querySelectorAll("#mpTable tbody tr:not(.mp-group)")]
        .map(tr => [...tr.querySelectorAll("input.mp-in")]).filter(r => r.length);
}
function mpPos(el) {
    const g = mpGrid();
    for (let r = 0; r < g.length; r++) { const c = g[r].indexOf(el); if (c >= 0) return { g, r, c }; }
    return null;
}
function mpGo(el) {
    if (!el) return;
    el.focus();
    try { el.select(); } catch (e) {}
    // keep it in view under the sticky head / name column
    const wrap = document.querySelector(".mp-table-wrap");
    const td = el.closest("td"), name = el.closest("tr").querySelector(".mp-name");
    const w = wrap.getBoundingClientRect(), r = td.getBoundingClientRect();
    const headH = document.querySelector("#mpTable thead").getBoundingClientRect().height;
    const footH = (document.querySelector("#mpTable tfoot") || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height;
    const nameW = name ? name.getBoundingClientRect().width : 0;
    if (r.top < w.top + headH) wrap.scrollTop -= w.top + headH - r.top + 4;
    else if (r.bottom > w.bottom - footH) wrap.scrollTop += r.bottom - (w.bottom - footH) + 4;
    if (r.left < w.left + nameW) wrap.scrollLeft -= w.left + nameW - r.left + 4;
    else if (r.right > w.right) wrap.scrollLeft += r.right - w.right + 4;
}
let mpFocusVal = "";
document.getElementById("mpTable").addEventListener("focusin", e => {
    const el = e.target.closest("input.mp-in");
    if (!el) return;
    mpFocusVal = el.value;
    try { el.select(); } catch (x) {}
    mpJustIn = el;
    mpPaintStatus(el);
});
// a click into a cell selects its value (the mouseup would drop it);
// a second click puts the caret
let mpJustIn = null;
document.getElementById("mpTable").addEventListener("mouseup", e => {
    if (mpJustIn && e.target === mpJustIn) e.preventDefault();
    mpJustIn = null;
});
document.getElementById("mpTable").addEventListener("keydown", e => {
    const el = e.target.closest("input.mp-in");
    if (!el || e.altKey || e.metaKey || (e.ctrlKey && e.key !== "Enter")) return;
    const p = mpPos(el);
    if (!p) return;
    const all = el.selectionStart === 0 && el.selectionEnd === el.value.length;
    let r = p.r, c = p.c;
    if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) r++;
    else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) r--;
    else if (e.key === "ArrowRight" && (all || el.selectionEnd === el.value.length)) c++;
    else if (e.key === "ArrowLeft" && (all || el.selectionStart === 0)) c--;
    else if (e.key === "Escape") {
        if (el.value !== mpFocusVal) { el.value = mpFocusVal; el.dispatchEvent(new Event("input", { bubbles: true })); el.select(); }
        e.preventDefault();
        return;
    } else return;
    e.preventDefault();
    const row = p.g[Math.max(0, Math.min(p.g.length - 1, r))];
    mpGo(row[Math.max(0, Math.min(row.length - 1, c))]);
});
document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        // the cell in use first takes its formatting (focusout)
        if (document.activeElement && document.activeElement.matches("input.mp-in")) document.activeElement.blur();
        if (mpIsDirty() && !mp.loading) mpSave();
    }
});
// a block copied from Excel: tab between cells, a new line between rows
document.getElementById("mpTable").addEventListener("paste", e => {
    const el = e.target.closest("input.mp-in");
    if (!el) return;
    const text = (e.clipboardData || window.clipboardData).getData("text");
    if (!/[\t\n]/.test(String(text || "").replace(/\r?\n$/, ""))) return;   // one value: the input's own paste
    e.preventDefault();
    const p = mpPos(el);
    if (!p) return;
    const lines = String(text).replace(/\r/g, "").replace(/\n$/, "").split("\n").map(l => l.split("\t"));
    let n = 0, cut = 0;
    lines.forEach((cells, i) => {
        const row = p.g[p.r + i];
        cells.forEach((v, j) => {
            const inp = row && row[p.c + j];
            if (!inp) { cut++; return; }
            const num = mpParse(v);
            inp.value = num === null || Number.isNaN(num) ? String(v).trim() : mpFormat(mpKind(inp.dataset.metric), num);
            inp.dispatchEvent(new Event("input", { bubbles: true }));
            n++;
        });
    });
    if (mp.dim === "officer") mpRepaintChips();
    mpNotify(cut ? t("masterdata.plan.pc.pasteCut", { n, m: cut }) : t("masterdata.plan.pc.pasted", { n }), cut ? "warning" : "success");
    // the pasted block stays in view: the last cell
    const lastRow = p.g[Math.min(p.g.length - 1, p.r + lines.length - 1)];
    mpGo(lastRow[Math.min(lastRow.length - 1, p.c + Math.max(...lines.map(l => l.length)) - 1)]);
});

// ---------- the status bar ----------
let mpStatusEl = null;   // the input the column figure follows
function mpPaintStatus(el) {
    if (el) mpStatusEl = el;
    const rows = mpVisibleRows();
    document.getElementById("mpStRows").textContent = rows.length.toLocaleString();
    document.getElementById("mpStChanged").textContent = mpChangedCount().toLocaleString();
    const bad = mpInvalidCount();
    document.getElementById("mpStBadWrap").hidden = !bad;
    document.getElementById("mpStBad").textContent = bad.toLocaleString();
    const col = document.getElementById("mpStCol");
    const cur = mpStatusEl && document.contains(mpStatusEl) ? mpStatusEl : null;
    if (!cur) { col.textContent = ""; return; }
    const metric = cur.dataset.metric, kind = mpKind(metric);
    const filled = rows.filter(r => { const n = mpParse((mp.values[r.key] || {})[metric]); return n !== null && !Number.isNaN(n); }).length;
    const tot = mpTotal(rows, metric);
    col.innerHTML = `<span>${mpEsc(mpMetricLabel(metric))}</span> · ${mpEsc(t(kind === "pct" ? "masterdata.plan.pc.stAvg" : "masterdata.plan.pc.stSum"))} <b>${tot === null ? "—" : mpEsc(mpFormat(kind, tot))}</b> · ${mpEsc(t("masterdata.plan.pc.stFilled"))} <b>${filled.toLocaleString()} / ${rows.length.toLocaleString()}</b>`;
}
document.getElementById("mpTable").addEventListener("input", () => mpPaintStatus());

// Wrapped headings make the first header row taller: the second row
// sticks right under it (again after a zoom).
function mpStickHead() {
    const table = document.getElementById("mpTable");
    const r1 = table.querySelector("thead tr");
    const top = r1 ? r1.getBoundingClientRect().height : 0;
    table.querySelectorAll("thead tr:nth-child(2) th").forEach(th => { th.style.top = `${top}px`; });
}

// ---------- zoom (computers), like Daily Arrears: the status bar's
// slider, − / +, the % resets; Ctrl + wheel over the table, Ctrl + / − / 0.
// The table's text, cells and inputs scale (--mp-zoom); kept per computer.
const MP_ZKEY = "mp_zoom", MP_ZMIN = 0.7, MP_ZMAX = 1.5;
let mpZoom = 1;
try { const z = Number(localStorage.getItem(MP_ZKEY)); if (z >= MP_ZMIN && z <= MP_ZMAX) mpZoom = z; } catch (e) {}
const mpZoomBadge = document.createElement("div");
mpZoomBadge.className = "mp-zoom-badge";
mpZoomBadge.hidden = true;
document.body.appendChild(mpZoomBadge);
let mpZoomBadgeTimer = 0;
function mpApplyZoom() {
    document.documentElement.style.setProperty("--mp-zoom", String(mpZoom));
    const pct = `${Math.round(mpZoom * 100)}%`;
    document.getElementById("mpZoomRange").value = String(Math.round(mpZoom * 100));
    document.getElementById("mpZoomPct").textContent = pct;
    requestAnimationFrame(() => { mpStickHead(); if (typeof mpFit === "function") mpFit(); });
}
function mpSetZoom(z) {
    z = Math.round(Math.min(MP_ZMAX, Math.max(MP_ZMIN, z)) * 10) / 10;
    if (z !== mpZoom) {
        mpZoom = z;
        try { if (z === 1) localStorage.removeItem(MP_ZKEY); else localStorage.setItem(MP_ZKEY, String(z)); } catch (e) {}
        mpApplyZoom();
    }
    mpZoomBadge.textContent = `${Math.round(mpZoom * 100)}%`;
    mpZoomBadge.hidden = false;
    clearTimeout(mpZoomBadgeTimer);
    mpZoomBadgeTimer = setTimeout(() => { mpZoomBadge.hidden = true; }, 1200);
}
document.getElementById("mpZoomRange").addEventListener("input", e => mpSetZoom(Number(e.target.value) / 100));
document.querySelectorAll(".mp-st-zbtn").forEach(b => b.addEventListener("click", () => mpSetZoom(mpZoom + 0.1 * Number(b.dataset.z))));
document.getElementById("mpZoomPct").addEventListener("click", () => mpSetZoom(1));
document.querySelector(".mp-table-wrap").addEventListener("wheel", e => {
    if (!mpIsPc() || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    mpSetZoom(mpZoom + (e.deltaY < 0 ? 0.1 : -0.1));
}, { passive: false });
document.addEventListener("keydown", e => {
    if (!mpIsPc() || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === "+" || e.key === "=") { e.preventDefault(); mpSetZoom(mpZoom + 0.1); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); mpSetZoom(mpZoom - 0.1); }
    else if (e.key === "0") { e.preventDefault(); mpSetZoom(1); }
});

// ---------- the toolbar (computers) ----------
const MP_NOTES_KEY = "mp_pc_notes";
function mpPaintRbButtons() {
    const n = mpChangedCount();
    document.getElementById("mpRbSave").disabled = !n;
    document.getElementById("mpRbCancel").disabled = !n;
    document.getElementById("mpRbSaveText").textContent = t("common.save") + (n ? ` (${n})` : "");
    document.getElementById("mpPcDirty").textContent = n ? t("masterdata.plan.unsavedCount", { n }) : "";
    let notes = false;
    try { notes = localStorage.getItem(MP_NOTES_KEY) === "1"; } catch (e) {}
    document.body.classList.toggle("mp-notes-on", notes);
    document.getElementById("mpRbNotes").setAttribute("aria-checked", String(notes));
}
document.getElementById("mpRbSave").addEventListener("click", () => document.getElementById("mpSave").click());
document.getElementById("mpRbCancel").addEventListener("click", () => document.getElementById("mpCancel").click());
document.getElementById("mpRbNotes").addEventListener("click", () => {
    try { localStorage.setItem(MP_NOTES_KEY, document.body.classList.contains("mp-notes-on") ? "0" : "1"); } catch (e) {}
    mpMenu(false);
    mpPaintRbButtons();
    requestAnimationFrame(mpFit);
});
// "More": Copy last month, Excel export / import (the page's own buttons
// do the work), Notes.
function mpMenu(open) {
    const menu = document.getElementById("mpMenu");
    menu.hidden = !open;
    document.getElementById("mpMoreBtn").setAttribute("aria-expanded", String(open));
}
document.getElementById("mpMoreBtn").addEventListener("click", e => {
    e.stopPropagation();
    mpMenu(document.getElementById("mpMenu").hidden);
});
document.getElementById("mpMenu").addEventListener("click", e => {
    const item = e.target.closest("[data-do]");
    if (!item) return;
    mpMenu(false);
    document.getElementById(item.dataset.do).click();
});
document.addEventListener("click", e => { if (!e.target.closest(".mp-more")) mpMenu(false); });
document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !document.getElementById("mpMenu").hidden) { mpMenu(false); document.getElementById("mpMoreBtn").focus(); }
});
// Save / Cancel / changes follow the save bar
new MutationObserver(() => { mpPaintRbButtons(); mpPaintStatus(); })
    .observe(document.getElementById("mpSaveBar"), { attributes: true, childList: true, subtree: true, characterData: true });

// the table fills the screen down to the status bar
function mpFit() {
    const wrap = document.querySelector(".mp-table-wrap");
    if (!mpIsPc()) { wrap.style.height = ""; wrap.style.maxHeight = ""; return; }
    const st = document.getElementById("mpStatus");
    const stH = st ? Math.round(st.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--mp-st-h", `${stH}px`);
    if (wrap.hidden) return;
    const top = wrap.getBoundingClientRect().top + window.scrollY;
    wrap.style.maxHeight = "none";
    wrap.style.height = `${Math.max(240, window.innerHeight - top - stH - 10)}px`;
}
window.addEventListener("resize", mpFit);
if (window.ResizeObserver) new ResizeObserver(mpFit).observe(document.querySelector(".mp-card-head"));

// Computers: the toolbar at the end of the month line; phones keep the
// buttons under the month and the floating save bar.
const MP_WIDE = window.matchMedia ? matchMedia("(hover:hover) and (pointer:fine) and (min-width:1024px)") : { matches: false };
function mpPlace() {
    const pc = !!MP_WIDE.matches;
    document.body.classList.toggle("cm-rb-on", pc);
    const bar = document.getElementById("mpPcBar");
    bar.hidden = !pc;
    // Excel's scrollbars on the table (shared/xl-grid.css), like Daily Arrears
    document.querySelector(".mp-table-wrap").classList.toggle("lg-xlscroll", pc);
    if (pc && bar.parentElement !== document.querySelector(".mp-hero")) document.querySelector(".mp-hero").appendChild(bar);
    mpMenu(false);
    mpPaintRbButtons();
    mpPaintStatus();
    requestAnimationFrame(mpFit);
}
MP_WIDE.addEventListener?.("change", mpPlace);
mpPlace();
mpApplyZoom();
mpPaintRbButtons();

mpLoad();

// ========================================
// COMPONENT LOADER (topbar + bottomnav)
// ========================================
let mpLoaded = 0;
async function loadComponent(id, file) {
    try {
        const useCache = id !== "topbar-container";
        const cached = useCache ? sessionStorage.getItem("comp_" + id) : null;
        if (cached) {
            document.getElementById(id).innerHTML = cached;
        } else {
            const response = await fetch(file);
            const html = await response.text();
            document.getElementById(id).innerHTML = html;
            if (useCache) sessionStorage.setItem("comp_" + id, html);
        }
        if (id === "topbar-container") {
            initTopbar({ titleKey: "masterdata.hub.plan", showBack: true, showLogo: false, showProfile: false });
            const backBtn = document.getElementById("topbarBackBtn");
            if (backBtn) {
                backBtn.onclick = () => {
                    if (mpConfirmDiscard()) cmNav.back("/CM_Pro/pages/masterdata/index.html");
                };
            }
        }
    } catch (error) {
        console.error(error);
    } finally {
        mpLoaded++;
        if (mpLoaded >= 2) {
            setTimeout(() => {
                if (typeof hideGlobalSplash === "function") hideGlobalSplash();
            }, 300);
        }
    }
}
loadComponent("topbar-container", "/CM_Pro/components/topbar.html");
loadComponent("bottomnav-container", "/CM_Pro/components/bottomnav.html");

// ========================================
// OFFLINE DETECT
// ========================================
function mpUpdateOnline() {
    const el = document.getElementById("offlineBanner");
    if (el) el.style.display = navigator.onLine ? "none" : "block";
}
window.addEventListener("online", mpUpdateOnline);
window.addEventListener("offline", mpUpdateOnline);
mpUpdateOnline();

setTimeout(() => {
    if (typeof loadNotificationBadge === "function") loadNotificationBadge();
}, 500);
