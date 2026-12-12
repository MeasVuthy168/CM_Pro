// =========================================================
// Spot Check — the ribbon on computers (shared/ribbon.js, owner 12/2026),
// like Daily Arrear and Loan Completed: File (Excel / PDF / Word), Data
// (Find, Clear filters, Clear sort, Refresh, Add new), View (Columns,
// Cards / Table). The page's own buttons move in (their handlers stay)
// and go back home on phones / narrow windows, where the toolbar and the
// ⋮ menu stay as they are.
// =========================================================
(function () {
  if (!window.CMRibbon) return;
  const $ = id => document.getElementById(id);
  const search = $("searchInput");

  $("scRbFind").addEventListener("click", () => { search.focus(); search.select(); });
  // the same as the sheet's Clear all (filters, search, column filters)
  $("scRbClearFilters").addEventListener("click", () => $("btnClearFilter").click());
  $("scRbClearSort").addEventListener("click", () => {
    if (window.SCList) SCList.clearSort();
    const s = $("sortSelect");
    if (s) s.value = "checkdate_desc";
    if (typeof scRenderList === "function") scRenderList();
  });
  $("scRbRefresh").addEventListener("click", async () => {
    const b = $("scRbRefresh");
    if (b.disabled || typeof scRefreshList !== "function") return;
    b.disabled = true;
    if (typeof showAppLoading === "function") showAppLoading(window.CMI18n ? CMI18n.t("spotcheck.rb.loading") : "Loading...");
    try { await scRefreshList(); } finally {
      b.disabled = false;
      if (typeof hideAppLoading === "function") hideAppLoading();
    }
  });
  $("scRbAdd").addEventListener("click", () => $("btnAddNew").click());

  // Excel-style icons (ribbon only; the buttons keep their own elsewhere)
  const XL = {
    btnScExportExcel: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    btnScExportPdf: '<path d="M4.5 2.5h7l4 4v11h-11z" fill="var(--rb-xl-bg)" stroke="currentColor" stroke-linejoin="round"/><path d="M11.5 2.5v4h4" fill="none" stroke="currentColor" stroke-linejoin="round"/><rect x="2" y="10" width="12" height="6" rx="1" fill="#D93025"/><text x="8" y="14.7" text-anchor="middle" font-size="4.6" font-weight="700" font-family="Arial,sans-serif" fill="#fff">PDF</text>',
    scRbFind: '<rect x="2.5" y="3.5" width="12" height="11" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11h12M6.5 3.5v11" stroke="currentColor" opacity=".45"/><circle cx="13" cy="12.5" r="3.3" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M15.4 14.9l2.6 2.6" stroke="var(--rb-xl-blue)" stroke-width="1.9" stroke-linecap="round"/>',
    scRbClearFilters: '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    scRbClearSort: '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    scRbRefresh: '<path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.7h-3.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    scColsBtn: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="8" y="3.5" width="4" height="13" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M2.5 7.5h15M2.5 11.5h15" stroke="currentColor" opacity=".55"/><path d="M11.5 16.2c1.3-2 2.6-3 4-3s2.7 1 4 3c-1.3 2-2.6 3-4 3s-2.7-1-4-3z" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.2"/><circle cx="15.5" cy="16.2" r="1.2" fill="var(--rb-xl-blue)"/>',
    btnScExportWordAll: '<path d="M4.5 2.5h7l4 4v11h-11z" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M11.5 2.5v4h4" fill="none" stroke="currentColor"/><rect x="1.5" y="8" width="10" height="8" rx="1" fill="#2B579A"/><path d="M3.3 10l1 4 1.2-3 1.2 3 1-4" fill="none" stroke="#fff" stroke-width="1.1" stroke-linejoin="round"/>',
    scRbAdd: '<rect x="2.5" y="2.5" width="15" height="15" rx="2" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3"/><path d="M10 6v8M6 10h8" stroke="var(--rb-xl-blue)" stroke-width="2" stroke-linecap="round"/>',
    scViewCardBtn: '<rect x="2.5" y="2.5" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="11" y="2.5" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><rect x="2.5" y="11" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><rect x="11" y="11" width="6.5" height="6.5" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/>',
    scViewListBtn: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="3.5" width="15" height="3.5" rx="1" fill="var(--rb-xl-blue)"/><path d="M2.5 10.5h15M2.5 13.5h15" stroke="currentColor" opacity=".55"/>',
    scRbViews: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="3.5" width="15" height="3.5" rx="1" fill="var(--rb-xl-blue)"/><path d="M2.5 10.5h15M2.5 13.5h15M7.5 7v9.5M12.5 7v9.5" stroke="currentColor" opacity=".55"/>',
    scRbResetWidths: '<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
    scRbFreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
    scRbUnfreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  };
  Object.entries(XL).forEach(([id, svg]) => {
    const b = $(id);
    if (b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
  });

  CMRibbon.create({
    id: "scRibbon",
    host: document.querySelector(".sc-head-card"),
    storageKey: "sc_ribbon",
    qatKey: "sc_ribbon_qat",
    qatDefaults: ["scRbRefresh", "btnScExportExcel", "scRbAdd"],
    qatVersion: "1",
    tabs: [
      { id: "file", key: "ribbon.file", groups: [{ key: "ribbon.gExport", els: () => [$("btnScExportExcel"), $("btnScExportPdf"), $("btnScExportWordAll")] }] },
      { id: "data", key: "ribbon.data", groups: [
        { key: "ribbon.gSortFilter", els: () => [$("scRbFind"), $("scRbClearFilters"), $("scRbClearSort")] },
        { key: "ribbon.gUpdate", els: () => [$("scRbRefresh")] },
        { key: "spotcheck.rb.gNew", els: () => [$("scRbAdd")] },
      ] },
      { id: "view", key: "ribbon.view", groups: [
        { key: "ribbon.gShow", els: () => [$("scColsBtn"), $("scRbViews"), $("scRbHeadings"), $("scViewCardBtn"), $("scViewListBtn")] },
        { key: "grid.gGrid", els: () => [$("scRbResetWidths"), $("scRbFreeze"), $("scRbUnfreeze")] },
      ] },
    ],
    search: () => document.querySelector(".sc-head-card .sc-toolbar"),
    observe: () => [$("scColsBtn"), $("scViewCardBtn"), $("scViewListBtn"), $("scRbHeadings"), $("scRbUnfreeze")].filter(Boolean),
    tips: {
      btnScExportExcel: "spotcheck.tip.excel", btnScExportPdf: "spotcheck.tip.pdf", btnScExportWordAll: "spotcheck.tip.word",
      scRbFind: "spotcheck.tip.find", scRbClearFilters: "spotcheck.tip.clearFilters", scRbClearSort: "spotcheck.tip.clearSort",
      scRbRefresh: "spotcheck.tip.refresh", scRbAdd: "spotcheck.tip.add", scColsBtn: "spotcheck.tip.columns",
      scViewCardBtn: "spotcheck.tip.cards", scViewListBtn: "spotcheck.tip.table", btnScFilterToggle: "spotcheck.tip.filters",
      scRbViews: "spotcheck.tip.views", scRbHeadings: "spotcheck.tip.headings", scRbResetWidths: "spotcheck.tip.resetWidths",
      scRbFreeze: "spotcheck.tip.freeze", scRbUnfreeze: "spotcheck.tip.unfreeze",
    },
    onPlace: () => { const d = $("scMenuDropdown"); if (d) d.classList.remove("show"); },
  });
})();
