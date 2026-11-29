/* =====================================================
   admin-server-summary.js — Admin › Server Monitoring, "at a glance"
   (owner, 29/11/2026): four tiles at the top — memory, restarts in the
   last 7 days, this month's Render bandwidth, today's tracked usage —
   filled from the events the page's own loaders send (adm-memory,
   adm-render-usage, adm-bandwidth). A tile's tap scrolls to its section.
   ===================================================== */
(function () {
  const box = document.getElementById("admSummary");
  if (!box) return;
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const set = (id, v, s, level) => {
    const tile = document.getElementById(id);
    if (!tile) return;
    tile.querySelector(".adm-sum-v").textContent = v;
    tile.querySelector(".adm-sum-s").textContent = s || "";
    tile.dataset.level = level || "";
  };
  const fmtMb = mb => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`);
  const last = {};

  function paint() {
    const m = last.memory;
    if (m) {
      const pct = m.current.pct;
      const lvl = pct >= 85 ? "bad" : pct >= 70 ? "warn" : "ok";
      set("admSumMem", `${Math.round(m.current.rssMb)} MB`, `${pct}% · ${t(pct >= 85 ? "admin.memory.stateHigh" : pct >= 70 ? "admin.memory.stateWatch" : "admin.memory.stateOk")}`, lvl);
      const n = m.crashes7d || 0, all = (m.restarts7d || []).length;
      set("admSumRestarts", String(n), n ? t("admin.summary.unexpected", { all }) : t("admin.summary.noneUnexpected", { all }), n ? "bad" : "ok");
    }
    const r = last.render;
    if (r && typeof r.pctUsed === "number") {
      set("admSumMonth", `${r.pctUsed}%`, `${Number(r.totalGb).toFixed(1)} / ${r.planGb} GB`, r.pctUsed >= 100 ? "bad" : r.pctUsed >= 70 ? "warn" : "ok");
    }
    const b = last.bandwidth;
    if (b && typeof b.todayMb === "number") {
      const sub = document.getElementById("admKpiTodayPct");
      set("admSumToday", fmtMb(b.todayMb), sub ? sub.textContent : "", "");
    }
  }

  document.addEventListener("adm-memory", e => { last.memory = e.detail; paint(); });
  document.addEventListener("adm-render-usage", e => { last.render = e.detail; paint(); });
  document.addEventListener("adm-bandwidth", e => { last.bandwidth = e.detail; paint(); });
  window.addEventListener("cm-language-changed", paint);

  box.addEventListener("click", e => {
    const tile = e.target.closest("[data-go]");
    const to = tile && document.getElementById(tile.dataset.go);
    if (to) to.scrollIntoView({ behavior: "smooth", block: "start" });
  });
})();
