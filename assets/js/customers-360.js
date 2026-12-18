// =========================================================
// Search Customer – "Customer 360" on computers (owner, 18/12/2026)
// Left: the customers found, one row per CIF (its records' sources as
// badges). Right: the customer picked — name, CIF, the records (one per
// OS / Payroll / WO line, each with its own balance) and the contact
// details. No balance total: the records carry no currency.
// The Excel-like table is still there: Ribbon → View → Table.
// Phones are not touched (customers.js keeps the cards / list).
// =========================================================
(function () {
    "use strict";
    const tr = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const $ = id => document.getElementById(id);
    const KEY = "cst_pc_view";
    const pc = $("cstPc");
    if (!pc) return;

    const box = document.createElement("div");
    box.className = "c3";
    box.innerHTML = '<div class="c3-list" id="c3List" role="listbox" tabindex="0"></div><div class="c3-prof" id="c3Prof"></div>';
    pc.prepend(box);

    let groups = [];
    let cur = null;   // the CIF shown
    let view = "360";
    try { if (localStorage.getItem(KEY) === "table") view = "table"; } catch (e) { /* ignore */ }

    const srcKey = s => String(s || "").toLowerCase();
    const srcCls = s => (typeof sourceClass === "function" ? sourceClass(s) : "");
    const bal = v => (typeof formatBalance === "function" ? formatBalance(v) : String(v ?? "-"));
    const first = (rows, k) => { for (const r of rows) { const v = String(r[k] ?? "").trim(); if (v) return v; } return ""; };
    const icon = n => (typeof ico === "function" ? ico(n) : "");

    function group(list) {
        const map = new Map();
        list.forEach((r, i) => {
            const k = String(r.cif || "").trim() || "#" + i;
            if (!map.has(k)) map.set(k, { key: k, cif: String(r.cif || "").trim(), rows: [] });
            map.get(k).rows.push(r);
        });
        return [...map.values()].map(g => {
            const rs = g.rows;
            const n = s => rs.filter(r => srcKey(r.source) === s).length;
            return Object.assign(g, {
                khName: first(rs, "khName"), engName: first(rs, "engName"),
                telephone: first(rs, "telephone"), dob: first(rs, "dob"), legalId: first(rs, "legalId"),
                address: first(rs, "address"), coBorrower: first(rs, "coBorrower"),
                count: { os: n("os"), payroll: n("payroll"), wo: n("wo") }
            });
        });
    }

    function badges(g) {
        const out = [];
        [["os", "OS"], ["payroll", "Payroll"], ["wo", "WO"]].forEach(([k, label]) => {
            const c = g.count[k];
            if (c) out.push(`<span class="cst-source ${srcCls(label)}">${label}${c > 1 ? " ×" + c : ""}</span>`);
        });
        return out.join(" ");
    }
    const initial = g => esc((g.khName || g.engName || "?").trim().charAt(0).toUpperCase());

    function paintList() {
        const list = $("c3List");
        list.innerHTML = `<div class="c3-sum">${esc(tr("customers.pc360.found", { n: groups.length.toLocaleString(), r: groups.reduce((a, g) => a + g.rows.length, 0).toLocaleString() }))}</div>` +
            groups.map((g, i) => {
                const one = g.rows.length === 1;
                const right = one ? `<b class="c3-bal">${esc(bal(g.rows[0].balance))}</b>` : `<span class="c3-n">${esc(tr("customers.pc360.records", { n: g.rows.length }))}</span>`;
                return `<div class="c3-li${g.key === cur ? " on" : ""}" role="option" aria-selected="${g.key === cur}" data-i="${i}">
                    <span class="c3-av">${initial(g)}</span>
                    <div class="c3-tx"><div class="c3-nm">${esc(g.khName || g.engName || "-")}</div>
                    <div class="c3-sub">${esc(g.khName ? g.engName : "")}${g.khName && g.engName ? " · " : ""}CIF ${esc(g.cif || "-")}</div>
                    <div class="c3-bd">${badges(g)}</div></div>
                    <div class="c3-rt">${right}</div></div>`;
            }).join("");
    }

    function kv(label, value, extra) {
        return `<div class="c3-k">${esc(label)}</div><div class="c3-v">${value ? esc(value) : "-"}</div><div class="c3-x">${extra || ""}</div>`;
    }

    function paintProf() {
        const p = $("c3Prof");
        const g = groups.find(x => x.key === cur);
        if (!g) {
            p.innerHTML = `<div class="c3-empty">${icon("users")}<span>${esc(tr("customers.pc360.pick"))}</span></div>`;
            return;
        }
        const tel = g.telephone && typeof telLink === "function" ? telLink(g.telephone) : "";
        const call = tel ? `<a class="c3-ib" href="${esc(tel)}" title="${esc(tr("customers.telephoneLabel"))}">${icon("phone")}</a>` : "";
        const copy = v => (v ? `<button type="button" class="c3-ib" data-copy="${esc(v)}" title="${esc(tr("customers.pc360.copy"))}">${icon("copy")}</button>` : "");
        const co = g.coBorrower ? `<button type="button" class="c3-ib" data-find="${esc(g.coBorrower)}" title="${esc(tr("customers.pc360.findCo"))}">${icon("search")}</button>` : "";
        p.innerHTML = `
            <div class="c3-head">
                <span class="c3-av c3-av-lg">${initial(g)}</span>
                <div class="c3-who"><div class="c3-name">${esc(g.khName || g.engName || "-")}</div>
                <div class="c3-sub">${esc(g.khName ? g.engName : "")}${g.khName && g.engName ? " · " : ""}CIF ${esc(g.cif || "-")} ${copy(g.cif)}</div></div>
                <div class="c3-acts">
                    ${tel ? `<a class="c3-btn" href="${esc(tel)}">${icon("phone")}<span>${esc(tr("customers.pc360.call"))}</span></a>` : ""}
                    <button type="button" class="c3-btn" data-copyall="1">${icon("copy")}<span>${esc(tr("customers.pc360.copyInfo"))}</span></button>
                </div>
            </div>
            <div class="c3-kpis">
                <div class="c3-kpi"><span>${esc(tr("customers.pc360.recordsTitle"))}</span><b>${g.rows.length.toLocaleString()}</b></div>
                <div class="c3-kpi"><span>OS</span><b>${g.count.os}</b></div>
                <div class="c3-kpi"><span>Payroll</span><b>${g.count.payroll}</b></div>
                <div class="c3-kpi${g.count.wo ? " c3-wo" : ""}"><span>Write-off</span><b>${g.count.wo}</b></div>
            </div>
            <div class="c3-two">
                <section class="c3-card"><h3>${esc(tr("customers.pc360.recordsTitle"))}</h3>
                    <table class="c3-tb"><thead><tr><th>${esc(tr("customers.colSource"))}</th><th>${esc(tr("customers.legalIdLabel"))}</th><th>${esc(tr("customers.coBorrowerLabel"))}</th><th class="r">${esc(tr("customers.colBalance"))}</th></tr></thead>
                    <tbody>${g.rows.map(r => `<tr><td><span class="cst-source ${srcCls(r.source)}">${esc(r.source)}</span></td><td>${esc(r.legalId || "-")}</td><td>${esc(r.coBorrower || "-")}</td><td class="r">${esc(bal(r.balance))}</td></tr>`).join("")}</tbody></table>
                </section>
                <section class="c3-card"><h3>${esc(tr("customers.pc360.contact"))}</h3>
                    <div class="c3-kv">
                        ${kv(tr("customers.telephoneLabel"), g.telephone, call)}
                        ${kv(tr("customers.dobLabel"), g.dob, "")}
                        ${kv(tr("customers.legalIdLabel"), g.legalId, copy(g.legalId))}
                        ${kv(tr("customers.addressLabel"), g.address, "")}
                        ${kv(tr("customers.coBorrowerLabel"), g.coBorrower, co)}
                    </div>
                </section>
            </div>`;
    }

    function pick(key, scroll) {
        if (!groups.some(g => g.key === key)) return;
        cur = key;
        paintList();
        paintProf();
        if (scroll) { const el = $("c3List").querySelector(".c3-li.on"); if (el) el.scrollIntoView({ block: "nearest" }); }
    }

    function applyView() {
        pc.classList.toggle("cst-v360", view === "360");
        const a = $("cstRbV360"), b = $("cstRbVTable");
        if (a) a.setAttribute("aria-pressed", String(view === "360"));
        if (b) b.setAttribute("aria-pressed", String(view === "table"));
        window.dispatchEvent(new Event("resize"));
    }
    function setView(v) {
        view = v;
        try { localStorage.setItem(KEY, v); } catch (e) { /* ignore */ }
        applyView();
    }

    function fit() {
        if (!document.body.classList.contains("cm-rb-on")) { box.style.height = ""; return; }
        const st = $("cstStatus");
        const stH = st ? Math.round(st.getBoundingClientRect().height) : 0;
        const top = box.getBoundingClientRect().top + window.scrollY;
        box.style.height = `${Math.max(260, window.innerHeight - top - stH - 8)}px`;
    }

    // customers.js calls this each time the results are painted (computers)
    function render(list) {
        groups = group(list || []);
        if (!groups.some(g => g.key === cur)) cur = groups.length ? groups[0].key : null;
        paintList();
        paintProf();
        applyView();
        requestAnimationFrame(fit);
    }

    $("c3List").addEventListener("click", e => {
        const li = e.target.closest(".c3-li");
        if (li) pick(groups[Number(li.dataset.i)].key);
    });
    $("c3List").addEventListener("keydown", e => {
        const i = groups.findIndex(g => g.key === cur);
        let n = -1;
        if (e.key === "ArrowDown") n = Math.min(groups.length - 1, i + 1);
        else if (e.key === "ArrowUp") n = Math.max(0, i - 1);
        else if (e.key === "Home") n = 0;
        else if (e.key === "End") n = groups.length - 1;
        if (n < 0) return;
        e.preventDefault();
        pick(groups[n].key, true);
    });
    $("c3Prof").addEventListener("click", async e => {
        const c = e.target.closest("[data-copy]");
        const all = e.target.closest("[data-copyall]");
        const find = e.target.closest("[data-find]");
        let text = "";
        if (c) text = c.dataset.copy;
        if (all) {
            const g = groups.find(x => x.key === cur);
            if (g) text = [
                [g.khName, g.engName].filter(Boolean).join(" / "), "CIF: " + (g.cif || "-"),
                tr("customers.telephoneLabel") + ": " + (g.telephone || "-"), tr("customers.dobLabel") + ": " + (g.dob || "-"),
                tr("customers.legalIdLabel") + ": " + (g.legalId || "-"), tr("customers.addressLabel") + ": " + (g.address || "-"),
                ...g.rows.map(r => `${r.source}: ${bal(r.balance)}`)
            ].join("\n");
        }
        if (text) {
            try { await navigator.clipboard.writeText(text); if (typeof notify === "function") notify(tr("customers.pc360.copied"), "success"); } catch (err) { /* ignore */ }
            return;
        }
        if (find && typeof runCustomerSearch === "function") {
            const inp = $("inputKeyword");
            inp.value = find.dataset.find;
            const clr = $("btnClearKeyword");
            if (clr) clr.hidden = false;
            runCustomerSearch();
        }
    });
    ["cstRbV360", "cstRbVTable"].forEach(id => {
        const b = $(id);
        if (b) b.addEventListener("click", () => setView(id === "cstRbV360" ? "360" : "table"));
    });
    window.addEventListener("resize", fit);
    document.addEventListener("cm-language-changed", () => { if (groups.length) { paintList(); paintProf(); } });

    applyView();
    window.CST360 = { render };
})();
