// ========================================
// NPL Collect This Period — the loans behind a cell (owner, 09/12/2026)
// A click on a by-Branch NPL Collect This Period figure (#LD · #CIF ·
// Prn · Int, a branch, CO / FSRO / Digital or Total row, live data only)
// lists the loans the server counted for it — GET
// /api/creditreport/npl-collect-loans — with where each one comes from:
// the NBC Overdue's COLL_PRI_PER / COLL_INT_PER, or a paid-off NPL loan
// (Loan Completed: Prn = its last OS, Int 0). The list adds up to the cell.
//
//   CRNplLoans.isField(field)      → true for the four period columns
//   CRNplLoans.link(html, ctx)     → the figure wrapped in a link button
//                                    (ctx: { branch, team }; null = plain)
//   CRNplLoans.open({ branch, team, query })
// ========================================
(function () {
    const KEY = /^nplCollect\.period\.(ld|cif|prn|int)$/;
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const money = n => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dmy = s => (/^\d{4}-\d{2}-\d{2}/.test(s || "") ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s || "");
    let state = null; // { title, items, total, search }

    function isField(field) {
        return !!(field && KEY.test(field.key || ""));
    }

    function link(cellHtml, ctx) {
        if (!ctx) return cellHtml;
        // <td class="…">figure</td> → the figure inside a button.
        return cellHtml.replace(/^(<td[^>]*>)([\s\S]*)(<\/td>)$/, (m, open, inner, close) =>
            `${open}<button type="button" class="cr-npl-loans-link" data-npl-branch="${esc(ctx.branch)}" data-npl-team="${esc(ctx.team || "")}" title="${esc(t("creditreport.nplLoans.open"))}">${inner}</button>${close}`);
    }

    function overlay() {
        let el = document.getElementById("crNplLoansOverlay");
        if (el) return el;
        el = document.createElement("div");
        el.className = "cr-chart-overlay cr-npl-loans";
        el.id = "crNplLoansOverlay";
        el.hidden = true;
        el.innerHTML = `
            <div class="cr-chart-panel" role="dialog" aria-modal="true" aria-labelledby="crNplLoansTitle">
              <div class="cr-chart-header">
                <div class="cr-chart-title" id="crNplLoansTitle"></div>
                <button type="button" class="cr-chart-close" id="crNplLoansClose" aria-label="${esc(t("creditreport.nplLoans.close"))}">✕</button>
              </div>
              <div class="cr-npl-loans-bar">
                <input type="search" id="crNplLoansSearch" class="cr-npl-loans-search" placeholder="${esc(t("creditreport.nplLoans.search"))}">
                <button type="button" id="crNplLoansExcel" class="cr-npl-loans-excel">${esc(t("creditreport.nplLoans.excel"))}</button>
              </div>
              <div class="cr-npl-loans-note" id="crNplLoansNote"></div>
              <div class="cr-npl-loans-wrap" id="crNplLoansBody"></div>
            </div>`;
        document.body.appendChild(el);
        el.addEventListener("click", e => { if (e.target === el) close(); });
        el.querySelector("#crNplLoansClose").addEventListener("click", close);
        el.querySelector("#crNplLoansSearch").addEventListener("input", e => { if (state) { state.search = e.target.value; render(); } });
        el.querySelector("#crNplLoansExcel").addEventListener("click", exportExcel);
        document.addEventListener("keydown", e => { if (e.key === "Escape" && !el.hidden) close(); });
        return el;
    }

    function close() {
        const el = document.getElementById("crNplLoansOverlay");
        if (el) el.hidden = true;
        document.body.style.overflow = "";
        state = null;
    }

    function shown() {
        const q = (state.search || "").trim().toLowerCase();
        return q ? state.items.filter(a => [a.ld, a.cif, a.name, a.officerName].some(v => String(v || "").toLowerCase().includes(q))) : state.items;
    }

    function sourceText(a) {
        return a.source === "payoff"
            ? `${t("creditreport.nplLoans.srcPayoff")}${a.completedOn ? ` ${dmy(a.completedOn)}` : ""}`
            : t("creditreport.nplLoans.srcOverdue");
    }

    function render() {
        const body = document.getElementById("crNplLoansBody");
        const list = shown();
        const sum = list.reduce((s, a) => ({ prn: s.prn + (Number(a.prn) || 0), int: s.int + (Number(a.int) || 0) }), { prn: 0, int: 0 });
        const payoffs = state.items.filter(a => a.source === "payoff").length;
        document.getElementById("crNplLoansNote").textContent = t("creditreport.nplLoans.note", {
            ld: state.total.ld, cif: state.total.cif, prn: money(state.total.prn), int: money(state.total.int), payoff: payoffs
        });
        body.innerHTML = !state.items.length
            ? `<div class="cr-npl-loans-empty">${esc(t("creditreport.nplLoans.empty"))}</div>`
            : `<table class="cr-npl-loans-table">
                <thead><tr>
                  <th>#</th><th>LD</th><th>CIF</th><th>${esc(t("creditreport.nplLoans.colName"))}</th><th>${esc(t("creditreport.nplLoans.colClass"))}</th>
                  <th>${esc(t("creditreport.nplLoans.colBranch"))}</th><th>${esc(t("creditreport.nplLoans.colCo"))}</th>
                  <th class="num">${esc(t("creditreport.detail.colPrn"))}</th><th class="num">${esc(t("creditreport.detail.colInt"))}</th><th>${esc(t("creditreport.nplLoans.colSource"))}</th>
                </tr></thead>
                <tbody>${list.map((a, i) => `<tr>
                  <td class="num">${i + 1}</td><td>${esc(a.ld)}</td><td>${esc(a.cif)}</td><td>${esc(a.name)}</td><td>${esc(a.cls)}</td>
                  <td>${esc(a.branch)}</td><td>${esc(a.officerName || a.officerId)}</td>
                  <td class="num">${money(a.prn)}</td><td class="num">${money(a.int)}</td>
                  <td><span class="cr-npl-src cr-npl-src-${a.source === "payoff" ? "payoff" : "overdue"}">${esc(sourceText(a))}</span></td>
                </tr>`).join("")}</tbody>
                <tfoot><tr><td colspan="7">${esc(t("common.total"))} · ${list.length} LD</td><td class="num">${money(sum.prn)}</td><td class="num">${money(sum.int)}</td><td></td></tr></tfoot>
              </table>`;
    }

    async function open({ branch, team, query }) {
        const el = overlay();
        const title = `${t("creditreport.mr.k.nplPeriod")} — ${branch || t("common.total")}${team ? ` · ${team.toUpperCase()}` : ""}`;
        el.querySelector("#crNplLoansTitle").textContent = title;
        el.querySelector("#crNplLoansSearch").value = "";
        document.getElementById("crNplLoansNote").textContent = "";
        document.getElementById("crNplLoansBody").innerHTML = `<div class="cr-npl-loans-empty">${esc(t("creditreport.nplLoans.loading"))}</div>`;
        el.hidden = false;
        document.body.style.overflow = "hidden";
        state = null;
        try {
            const params = new URLSearchParams(query || "");
            params.delete("branch");
            if (team) { params.delete("team"); params.append("team", team); }
            if (branch) params.set("branch", branch);
            const res = await fetch(`${API.BASE_URL}/api/creditreport/npl-collect-loans?${params.toString()}`, {
                headers: { Authorization: `Bearer ${localStorage.getItem("token") || sessionStorage.getItem("token") || ""}` }
            });
            const data = await res.json();
            if (!res.ok || !data.ok) throw new Error(data.message || `HTTP ${res.status}`);
            state = { title, items: data.items || [], total: data.total || { ld: 0, cif: 0, prn: 0, int: 0 }, asOf: data.overdueAsOf || "", search: "" };
            render();
        } catch (e) {
            console.error("[npl-loans]", e);
            document.getElementById("crNplLoansBody").innerHTML = `<div class="cr-npl-loans-empty">${esc(t("creditreport.nplLoans.failed"))}</div>`;
        }
    }

    function exportExcel() {
        if (!state || !window.ArrExport) return;
        const cols = [
            { label: "LD", type: "text", value: a => a.ld },
            { label: "CIF", type: "text", value: a => a.cif },
            { label: t("creditreport.nplLoans.colName"), type: "text", value: a => a.name },
            { label: t("creditreport.nplLoans.colClass"), type: "text", value: a => a.cls },
            { label: t("creditreport.nplLoans.colBranch"), type: "text", value: a => a.branch },
            { label: t("creditreport.nplLoans.colCo"), type: "text", value: a => a.officerName || a.officerId },
            { label: t("creditreport.detail.colPrn"), type: "num", value: a => Number(a.prn) || 0 },
            { label: t("creditreport.detail.colInt"), type: "num", value: a => Number(a.int) || 0 },
            { label: t("creditreport.nplLoans.colSource"), type: "text", value: a => sourceText(a) }
        ].map(c => ({ ...c, text: (r, i) => String(c.value(r, i) ?? "") }));
        window.ArrExport.excel({
            filename: `NPL_Collect_This_Period_${(state.title.split(" — ")[1] || "").replace(/[^\w]+/g, "_")}.xlsx`,
            freezeCols: 1,
            sheets: [{ name: "NPL Collect This Period", title: state.title, info: state.asOf, cols, rows: shown() }]
        }).catch(e => console.error("[npl-loans] excel", e));
    }

    window.CRNplLoans = { isField, link, open, close };
})();
