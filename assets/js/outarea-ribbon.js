// =========================================================
// Master Data › Edit Out-of-Area Arrears — the ribbon on computers
// (shared/ribbon.js, owner 12/2026), like Spot Check and Loan Completed:
// File (Excel), Data (Find, Clear filters, Clear sort, Refresh, Add by
// hand), View (Columns, Saved views, Headings, Reset widths, Freeze /
// Unfreeze). The To edit / Edited tabs and the search sit on the tab
// line. The page's own buttons move in (their handlers stay) and go
// back home on phones / narrow windows.
// =========================================================
(function () {
  if (!window.CMRibbon || !window.OutAreaEditor) return;
  const $ = id => document.getElementById(id);
  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const E = window.OutAreaEditor;
  const grid = fn => () => { if (E.grid) fn(E.grid); };

  $("oaRbExcel").addEventListener("click", () => E.exportExcel());
  $("oaRbFind").addEventListener("click", () => { const q = $("outAreaSearch"); q.focus(); q.select(); });
  $("oaRbClearFilters").addEventListener("click", () => E.clearFilters());
  $("oaRbClearSort").addEventListener("click", () => E.clearSort());
  $("oaRbCols").addEventListener("click", e => { e.stopPropagation(); E.openCols($("oaRbCols")); });
  $("oaRbHeadings").addEventListener("click", grid(g => g.setHeadings(!g.headings)));
  $("oaRbResetWidths").addEventListener("click", grid(g => g.resetWidths()));
  $("oaRbFreeze").addEventListener("click", grid(g => g.freezeHere()));
  $("oaRbUnfreeze").addEventListener("click", grid(g => g.unfreeze()));
  window.oaPaintViewBtns = st => {
    const g = E.grid;
    $("oaRbHeadings").setAttribute("aria-pressed", String(!!(st ? st.headings : g && g.headings)));
    $("oaRbUnfreeze").hidden = !(st ? st.frozen : g && g.frozen);
  };

  // Saved views (shared/xl-views.js): hidden columns (both tabs), sort,
  // widths, frozen panes, Headings — on this device ("oa_views").
  const views = window.XLViews && XLViews.create({
    prefix: "oa", key: "oa_views",
    current: () => E.layout(),
    apply: v => E.applyLayout(v),
    summary: v => {
      const bits = [];
      const n = v.hidden ? (v.hidden.candidates || []).length + (v.hidden.edited || []).length : 0;
      if (n) bits.push(t("grid.views.hiddenN", { n }));
      if (v.sort && v.sort.key) bits.push(`${E.colLabel(v.sort.key)} ${v.sort.dir === 1 ? "▲" : "▼"}`);
      const f = v.grid && v.grid.freeze;
      if (f && (f.cols !== 2 || f.rows)) bits.push("❄");
      return bits;
    },
    t, toast: (msg, type) => { if (window.CMToast && CMToast.show) CMToast.show({ type: type || "info", title: msg, message: "", duration: 3000 }); },
  });
  window.oaViews = views;   // also the ⋮ menu on phones (outarea.js)
  if (views) $("oaRbViews").addEventListener("click", views.open);
  else $("oaRbViews").hidden = true;

  // Excel-style icons (ribbon only)
  const XL = {
    oaRbExcel: '<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    oaRbFind: '<rect x="2.5" y="3.5" width="12" height="11" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h12M2.5 11h12M6.5 3.5v11" stroke="currentColor" opacity=".45"/><circle cx="13" cy="12.5" r="3.3" fill="var(--rb-xl-bg)" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M15.4 14.9l2.6 2.6" stroke="var(--rb-xl-blue)" stroke-width="1.9" stroke-linecap="round"/>',
    oaRbClearFilters: '<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    oaRbClearSort: '<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    btnOaRefresh: '<path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.7h-3.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    btnOaManual: '<rect x="2.5" y="2.5" width="15" height="15" rx="2" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3"/><path d="M10 6v8M6 10h8" stroke="var(--rb-xl-blue)" stroke-width="2" stroke-linecap="round"/>',
    oaRbCols: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="8" y="3.5" width="4" height="13" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M2.5 7.5h15M2.5 11.5h15" stroke="currentColor" opacity=".55"/>',
    oaRbViews: '<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><rect x="2.5" y="3.5" width="15" height="3.5" rx="1" fill="var(--rb-xl-blue)"/><path d="M2.5 10.5h15M2.5 13.5h15M7.5 7v9.5M12.5 7v9.5" stroke="currentColor" opacity=".55"/>',
    oaRbResetWidths: '<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
    oaRbFreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
    oaRbUnfreeze: '<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  };
  Object.entries(XL).forEach(([id, svg]) => {
    const b = $(id);
    if (b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin", `<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
  });

  CMRibbon.create({
    id: "oaRibbon",
    host: document.querySelector(".page-container"),
    storageKey: "oa_ribbon",
    qatKey: "oa_ribbon_qat",
    qatDefaults: ["btnOaRefresh", "oaRbExcel", "btnOaManual"],
    qatVersion: "1",
    tabs: [
      { id: "file", key: "ribbon.file", groups: [{ key: "ribbon.gExport", els: () => [$("oaRbExcel")] }] },
      { id: "data", key: "ribbon.data", groups: [
        { key: "ribbon.gSortFilter", els: () => [$("oaRbFind"), $("oaRbClearFilters"), $("oaRbClearSort")] },
        { key: "ribbon.gUpdate", els: () => [$("btnOaRefresh")] },
        { key: "arrears.oaRbGNew", els: () => [$("btnOaManual")] },
      ] },
      { id: "view", key: "ribbon.view", groups: [
        { key: "ribbon.gShow", els: () => [$("oaRbCols"), $("oaRbViews"), $("oaRbHeadings")] },
        { key: "grid.gGrid", els: () => [$("oaRbResetWidths"), $("oaRbFreeze"), $("oaRbUnfreeze")] },
      ] },
    ],
    defaultTab: "data",
    search: () => document.querySelector(".oa-rb-line"),
    observe: () => [$("oaRbHeadings"), $("oaRbUnfreeze")],
    tips: {
      oaRbExcel: "arrears.oaTip.excel", oaRbFind: "arrears.oaTip.find", oaRbClearFilters: "arrears.oaTip.clearFilters",
      oaRbClearSort: "arrears.oaTip.clearSort", btnOaRefresh: "arrears.oaTip.refresh", btnOaManual: "arrears.oaTip.manual",
      oaRbCols: "arrears.oaTip.cols", oaRbViews: "arrears.oaTip.views", oaRbHeadings: "arrears.oaTip.headings",
      oaRbResetWidths: "arrears.oaTip.resetWidths", oaRbFreeze: "arrears.oaTip.freeze", oaRbUnfreeze: "arrears.oaTip.unfreeze",
    },
  });
  window.oaPaintViewBtns();

  // The edit screen (one loan) has its own Back / Save: the ribbon steps
  // aside while it shows.
  const detail = $("outAreaDetailScreen");
  const syncDetail = () => document.body.classList.toggle("oa-detail-on", detail && detail.style.display !== "none");
  if (detail) new MutationObserver(syncDetail).observe(detail, { attributes: true, attributeFilter: ["style"] });
  syncDetail();
})();
