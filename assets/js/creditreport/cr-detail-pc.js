// =========================================================
// cr-detail-pc.js — computers: the ribbon for the 4 Daily Monitoring
// tables (RepDetailbyBranch / ByCO / ByLocation / ByProduct), owner 12/2026.
// The ⋮ menu's own buttons move into the ribbon (their handlers stay the
// same), Latest / Daily History sit at the right of the tab line, the
// filters become one line over the table and the table fills the screen.
// Phones: nothing changes, everything goes back home.
// Styles: assets/css/creditreport/cr-detail-pc.css.
// =========================================================
(function () {
    if (!window.CMRibbon) return;
    const $ = id => document.getElementById(id);
    const host = document.querySelector(".page-container");
    if (!host || !$("crTableCard")) return;

    // Clear filters: ribbon-only command (hidden on phones)
    const hold = document.createElement("div");
    hold.id = "crdRbHold";
    hold.hidden = true;
    hold.innerHTML = '<button type="button" id="crdRbClearFilters"><span data-i18n="ribbon.clearFilters">Clear filters</span></button>';
    host.appendChild(hold);
    if (window.CMI18n && CMI18n.apply) { try { CMI18n.apply(hold); } catch (_) {} }
    $("crdRbClearFilters").addEventListener("click", () => { if (window.CRColFilter) CRColFilter.clear(); });

    const XL = {
        btnCrExport: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
        btnCrExportPdf: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="8" y="9" width="10.5" height="8" rx="1.5" fill="#C8372D"/><text x="13.25" y="15.2" text-anchor="middle" font-size="5" font-weight="700" font-family="Arial,sans-serif" fill="#fff">PDF</text>',
        btnCrPrint: '<rect x="5.5" y="2.5" width="9" height="5" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="7.5" width="15" height="7" rx="1.5" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><rect x="5.5" y="12" width="9" height="5.5" fill="var(--rb-xl-bg)" stroke="currentColor"/><circle cx="14.5" cy="10" r=".9" fill="var(--rb-xl-blue)"/>',
        btnCrSnapshot: '<path d="M2.5 6.5h3l1.5-2h6l1.5 2h3v10h-15z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><circle cx="10" cy="11" r="3" fill="var(--rb-xl-bg)" stroke="currentColor" stroke-width="1.3"/>',
        btnCrRefreshData: '<path d="M16.5 10a6.5 6.5 0 1 1-2-4.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round"/><path d="M15 2.5v3.6h-3.6" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
        crdRbClearFilters: '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
        btnCrFullscreen: '<path d="M2.5 7V2.5H7M13 2.5h4.5V7M17.5 13v4.5H13M7 17.5H2.5V13" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><rect x="6" y="6" width="8" height="8" rx="1" fill="var(--rb-xl-fill)" stroke="currentColor"/>'
    };
    Object.entries(XL).forEach(([id, svg]) => {
        const b = $(id);
        if (b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
    });

    // the table fills the screen down to the window's bottom edge
    function fit() {
        const sc = $("crTableScroll");
        if (!sc) return;
        if (!document.body.classList.contains("cm-rb-on")) { sc.style.maxHeight = ""; return; }
        const card = $("crTableCard");
        const below = card ? Math.max(0, card.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom) : 0;
        const h = window.innerHeight - (sc.getBoundingClientRect().top + window.scrollY) - below - 10;
        sc.style.maxHeight = `${Math.max(220, Math.round(h))}px`;
    }
    window.addEventListener("resize", fit);
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => fit());
        const fc = document.querySelector(".filter-card");
        if (fc) ro.observe(fc);
        ["crTblHead", "crTableCard"].forEach(id => { if ($(id)) ro.observe($(id)); });
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

    const btns = ids => () => ids.map($).filter(Boolean);
    CMRibbon.create({
        id: "crdRibbon",
        host,
        storageKey: "crd_ribbon",
        qatKey: "crd_ribbon_qat",
        qatDefaults: ["btnCrRefreshData", "btnCrExport"],
        qatVersion: "1",
        tabs: [
            { id: "file", key: "ribbon.file", groups: [
                { key: "ribbon.gExport", els: btns(["btnCrExport", "btnCrExportPdf", "btnCrPrint"]) },
                { key: "ribbon.admin", els: btns(["btnCrSnapshot"]) }
            ] },
            { id: "data", key: "ribbon.data", groups: [
                { key: "ribbon.gUpdate", els: btns(["btnCrRefreshData"]) },
                { key: "ribbon.gSortFilter", els: btns(["crdRbClearFilters"]) }
            ] },
            { id: "view", key: "ribbon.view", groups: [
                { key: "ribbon.gWindow", els: btns(["btnCrFullscreen"]) }
            ] }
        ],
        tools: () => document.querySelector(".cr-mode-row"),
        tips: {
            btnCrExport: "creditreport.menu.exportExcel", btnCrExportPdf: "creditreport.menu.exportPdf",
            btnCrPrint: "creditreport.menu.print", btnCrSnapshot: "creditreport.menu.snapshot",
            btnCrRefreshData: "creditreport.menu.refreshData", crdRbClearFilters: "ribbon.clearFilters",
            btnCrFullscreen: "creditreport.menu.fullscreen"
        },
        onPlace: () => requestAnimationFrame(fit)
    });
})();
