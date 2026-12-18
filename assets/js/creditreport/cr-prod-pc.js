// =========================================================
// cr-prod-pc.js — computers: Branch / Officer Productivity as a
// 2-column dashboard (owner 12/2026). A small ribbon (Refresh the
// figures, Close all cards); the header, the Comparison switch and the
// 3 figures sit on top; the 5 cards are a 2-column grid and the card
// that is open takes the whole width. Phones: nothing changes.
// Styles: assets/css/creditreport/cr-prod-pc.css.
//   <script src=".../cr-prod-pc.js" data-prefix="bp" data-reload="bpReloadSummary">
// =========================================================
(function () {
    const me = document.currentScript;
    if (!window.CMRibbon || !me) return;
    const pre = me.dataset.prefix;           // "bp" | "op"
    const reload = me.dataset.reload;        // the page's own "update the figures"
    const $ = id => document.getElementById(id);
    const host = document.querySelector(".page-container");
    const cards = $(`${pre}Cards`);
    if (!host || !cards) return;
    document.body.classList.add("cpp-page");

    const hold = document.createElement("div");
    hold.id = "cppRbHold";
    hold.hidden = true;
    hold.innerHTML =
        '<button type="button" id="cppRbRefresh"><span data-i18n="creditreport.menu.refreshData">Refresh Data</span></button>' +
        '<button type="button" id="cppRbCollapse"><span data-i18n="creditreport.productivity.pc.closeAll">Close all</span></button>';
    host.appendChild(hold);

    $("cppRbRefresh").addEventListener("click", () => {
        const fn = window[reload];
        if (typeof fn === "function") fn();
    });
    $("cppRbCollapse").addEventListener("click", () => {
        cards.querySelectorAll(".op-card.open").forEach(c => {
            c.classList.remove("open");
            const h = c.querySelector(".op-card-head");
            if (h) h.setAttribute("aria-expanded", "false");
        });
    });
    // the card just opened comes into view (it takes the whole width)
    cards.addEventListener("click", e => {
        if (!document.body.classList.contains("cm-rb-on")) return;
        const head = e.target.closest(".op-card-head");
        if (!head) return;
        requestAnimationFrame(() => {
            const card = head.closest(".op-card");
            if (card && card.classList.contains("open")) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
        });
    });

    const XL = {
        cppRbRefresh: '<path d="M16.5 10a6.5 6.5 0 1 1-2-4.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round"/><path d="M15 2.5v3.6h-3.6" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
        cppRbCollapse: '<rect x="2.5" y="2.5" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><rect x="11" y="2.5" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><rect x="2.5" y="11" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="11" y="11" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/>'
    };
    Object.entries(XL).forEach(([id, svg]) => {
        $(id).insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
    });

    CMRibbon.create({
        id: "cppRibbon",
        host,
        storageKey: "cpp_ribbon",
        qatKey: "cpp_ribbon_qat",
        qatDefaults: ["cppRbRefresh"],
        qatVersion: "1",
        tabs: [
            { id: "data", key: "ribbon.data", groups: [
                { key: "ribbon.gUpdate", els: () => [$("cppRbRefresh")] }
            ] },
            { id: "view", key: "ribbon.view", groups: [
                { key: "ribbon.gShow", els: () => [$("cppRbCollapse")] }
            ] }
        ],
        tips: { cppRbRefresh: "creditreport.menu.refreshData", cppRbCollapse: "creditreport.productivity.pc.closeAll" }
    });
})();
