/* =====================================================
   admin-server-summary.js — Admin › Server Monitoring, "at a glance"
   (owner, 29/11/2026): tiles at the top — memory, restarts in the last
   7 days, this month's Render bandwidth, today's tracked usage, and
   (29/12/2026) Atlas network over 7 days and Atlas storage — filled from
   the events the page's own loaders send (adm-memory, adm-render-usage,
   adm-bandwidth, adm-atlas-network, adm-storage). A tile's tap scrolls to
   its section; the storage tile opens Maintenance.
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
    const a = last.atlas;
    if (a) {
      if (a.ok && a.configured) {
        const pct = Math.max(Number(a.pctOut) || 0, Number(a.pctIn) || 0);
        set("admSumAtlas", `${pct}%`, t("admin.summary.atlasSub", { out: Number(a.outGb).toFixed(2), in: Number(a.inGb).toFixed(2), limit: a.limitGb }), pct >= 90 ? "bad" : pct >= 70 ? "warn" : "ok");
      } else {
        set("admSumAtlas", "—", t("admin.summary.notConnected"), "");
      }
    }
    const st = last.storage;
    if (st && typeof st.pctUsed === "number") {
      set("admSumStorage", `${st.pctUsed}%`, t("admin.summary.storageSub", { used: Math.round(st.totalMb), plan: st.planMb }), st.pctUsed >= 90 ? "bad" : st.pctUsed >= 80 ? "warn" : "ok");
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
  document.addEventListener("adm-atlas-network", e => { last.atlas = e.detail; paint(); });
  document.addEventListener("adm-storage", e => { last.storage = e.detail; paint(); });
  window.addEventListener("cm-language-changed", paint);

  box.addEventListener("click", e => {
    const link = e.target.closest("[data-href]");
    if (link) { location.href = link.dataset.href; return; }
    const tile = e.target.closest("[data-go]");
    const to = tile && document.getElementById(tile.dataset.go);
    if (to) to.scrollIntoView({ behavior: "smooth", block: "start" });
  });
})();
