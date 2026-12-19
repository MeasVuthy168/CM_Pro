// =========================================================
// Edit Out-of-Area Arrears — the computer toolbar (owner 19/12/2026,
// design 3: no ribbon). One line above the page:
//   To edit | Edited · search ............ Paid off · ↻ · Excel · + Manual · ⋯ More
// More: Columns, Saved views, Clear filters / sort, Headings, Reset
// widths, Freeze / Unfreeze. The branch list moves to a column on the
// left of the table; the edit panel stays on the right (outarea-editor.js).
// Phones keep their own layout: every moved element goes back home.
// (The file keeps its old name so the page's script list is unchanged.)
// =========================================================
(function () {
  if (!window.OutAreaEditor) return;
  const $ = id => document.getElementById(id);
  const E = window.OutAreaEditor;
  const grid = fn => () => { if (E.grid) fn(E.grid); };
  const WIDE = window.matchMedia ? matchMedia("(hover:hover) and (pointer:fine) and (min-width:1024px)") : { matches: false };

  $("oaRbExcel").addEventListener("click", () => E.exportExcel());
  $("oaRbFind").addEventListener("click", () => { const q = $("outAreaSearch"); q.focus(); q.select(); });
  $("oaRbClearFilters").addEventListener("click", () => E.clearFilters());
  $("oaRbClearSort").addEventListener("click", () => E.clearSort());
  $("oaRbCols").addEventListener("click", e => { e.stopPropagation(); menu(false); E.openCols($("oaMoreBtn")); });
  $("oaRbHeadings").addEventListener("click", grid(g => g.setHeadings(!g.headings)));
  $("oaRbResetWidths").addEventListener("click", grid(g => g.resetWidths()));
  $("oaRbFreeze").addEventListener("click", grid(g => g.freezeHere()));
  $("oaRbUnfreeze").addEventListener("click", grid(g => g.unfreeze()));
  window.oaPaintViewBtns = st => {
    const g = E.grid;
    const on = !!(st ? st.headings : g && g.headings);
    $("oaRbHeadings").setAttribute("aria-pressed", String(on));
    $("oaRbHeadings").setAttribute("aria-checked", String(on));
    $("oaRbUnfreeze").hidden = !(st ? st.frozen : g && g.frozen);
  };

  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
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
  if (views) $("oaRbViews").addEventListener("click", () => { menu(false); views.open(); });
  else $("oaRbViews").hidden = true;
  window.oaPaintViewBtns();

  // ---------- the More menu ----------
  const moreBtn = $("oaMoreBtn"), moreMenu = $("oaPcMenu");
  function menu(open) {
    const on = open == null ? moreMenu.hidden : !!open;
    moreMenu.hidden = !on;
    moreBtn.setAttribute("aria-expanded", String(on));
    if (on) {
      const r = moreBtn.getBoundingClientRect();
      moreMenu.style.top = `${Math.round(r.bottom + 6)}px`;
      moreMenu.style.right = `${Math.round(window.innerWidth - r.right)}px`;
    }
  }
  moreBtn.addEventListener("click", e => { e.stopPropagation(); menu(); });
  moreMenu.addEventListener("click", e => { if (e.target.closest("button") && e.target.closest("button").id !== "oaRbCols") menu(false); });
  document.addEventListener("click", e => { if (!moreMenu.hidden && !moreMenu.contains(e.target)) menu(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !moreMenu.hidden) { menu(false); moreBtn.focus(); } });
  window.addEventListener("resize", () => menu(false));

  // ---------- computers: move things into the toolbar / the branch column ----------
  const homes = new Map();
  function moveTo(el, parent) {
    if (!el || !parent) return;
    if (!homes.has(el)) { const mark = document.createComment("oa-home"); el.before(mark); homes.set(el, mark); }
    parent.appendChild(el);
  }
  function goHome(el) { const mark = homes.get(el); if (mark) mark.after(el); }
  const bar = $("oaPcBar"), side = $("oaBranchSide");
  const moved = () => [
    [document.querySelector(".oa-rb-line"), $("oaPcLeft")],
    [$("btnOutAreaSelectPaidOff"), $("oaPcRight")],
    [$("btnOaRefresh"), $("oaPcRight")],
    [$("oaRbExcel"), $("oaPcRight")],
    [$("btnOaManual"), $("oaPcRight")],
    [$("outAreaBranchFilter"), side],
  ];
  function place() {
    const pc = !!WIDE.matches;
    document.body.classList.toggle("cm-rb-on", pc);
    bar.hidden = !pc;
    side.hidden = !pc;
    if (pc) {
      const card = $("outAreaCard");
      if (bar.parentElement !== card.parentElement) card.before(bar);
      if (side.parentElement !== card) card.prepend(side);
      moved().forEach(([el, to]) => moveTo(el, to));
      $("oaPcRight").appendChild(moreBtn);
    } else {
      moved().forEach(([el]) => goHome(el));
      menu(false);
    }
    // re-lay the list / the panel, then size them to the status bar
    window.dispatchEvent(new Event("resize"));
    if (window.oaFit) requestAnimationFrame(window.oaFit);
  }
  WIDE.addEventListener?.("change", place);
  place();

  // The edit screen (one loan) has its own Back / Save: on phones the page
  // tools step aside while it shows.
  const detail = $("outAreaDetailScreen");
  const syncDetail = () => document.body.classList.toggle("oa-detail-on", detail && detail.style.display !== "none");
  if (detail) new MutationObserver(syncDetail).observe(detail, { attributes: true, attributeFilter: ["style"] });
  syncDetail();
})();
