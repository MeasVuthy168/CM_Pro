/* =====================================================
   admin-hub.js — Admin › Overview (owner, 29/11/2026): live status.
   - "Needs attention": only what is wrong now (memory, crashes, storage,
     bandwidth, AI entries waiting, security, users with no branch),
     each a link to its tool; "All good" when nothing is.
   - Each tool card gets a one-line live status.
   Every call is on its own: one that fails just shows nothing.
   ===================================================== */
(function () {
  if (!window.CMAdmin || !document.getElementById("hubAttn")) return;
  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const get = path => fetch(`${API_BASE}${path}`, { headers: { Authorization: `Bearer ${window.CMAdmin.token}` } })
    .then(r => (r.ok ? r.json() : null)).then(d => (d && d.ok ? d : null)).catch(() => null);
  const href = key => (window.CM_ADMIN_TOOLS || []).find(x => x.key === key)?.href || "#";
  const pct = n => Math.round(Number(n) * 10) / 10;

  const data = {};
  const issues = []; // { level: bad|warn, text, tool }

  function live(key, text, level) {
    const card = document.querySelector(`.adm-tool-card[data-tool="${key}"] [data-live]`);
    if (!card || !text) return;
    card.textContent = text;
    card.className = `adm-tool-live${level ? ` is-${level}` : ""}`;
  }

  function paintAttn(done) {
    const list = document.getElementById("hubAttnList");
    const order = { bad: 0, warn: 1 };
    const rows = issues.slice().sort((a, b) => order[a.level] - order[b.level]);
    if (rows.length) {
      list.innerHTML = rows.map(i => `<li class="is-${i.level}"><a href="${esc(href(i.tool))}"><i aria-hidden="true"></i><span>${esc(i.text)}</span><b aria-hidden="true">→</b></a></li>`).join("");
    } else if (done) {
      list.innerHTML = `<li class="hub-attn-ok">${esc(t("admin.hub.allGood"))}</li>`;
    }
    document.getElementById("hubAttn").classList.toggle("is-clear", done && !rows.length);
    if (done) {
      const d = new Date();
      document.getElementById("hubAttnTime").textContent = t("admin.hub.checkedAt", { time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` });
    }
  }
  const add = (level, text, tool) => { issues.push({ level, text, tool }); paintAttn(false); };

  const jobs = () => [
    get("/api/admin/server-memory").then(d => {
      if (!d) return;
      const p = d.current.pct, c = d.crashes7d || 0;
      if (p >= 85) add("bad", t("admin.hub.aMemHigh", { pct: p }), "bandwidth");
      if (c) add(c >= 2 ? "bad" : "warn", t("admin.hub.aCrashes", { n: c }), "bandwidth");
      live("bandwidth", `${t("admin.hub.lMem", { pct: p })}${c ? ` · ${t("admin.hub.lCrash", { n: c })}` : ""}`, p >= 85 || c >= 2 ? "bad" : p >= 70 || c ? "warn" : "ok");
    }),
    get("/api/admin/render-usage").then(d => {
      if (!d || typeof d.pctUsed !== "number") return;
      if (d.pctUsed >= 90) add(d.pctUsed >= 100 ? "bad" : "warn", t("admin.hub.aBandwidth", { pct: pct(d.pctUsed) }), "bandwidth");
    }),
    get("/api/admin/mongo-usage").then(d => {
      if (!d || typeof d.pctUsed !== "number") return;
      if (d.pctUsed >= 80) add(d.pctUsed >= 95 ? "bad" : "warn", t("admin.hub.aStorage", { pct: pct(d.pctUsed) }), "maintenance");
      live("maintenance", t("admin.hub.lStorage", { pct: pct(d.pctUsed) }), d.pctUsed >= 95 ? "bad" : d.pctUsed >= 80 ? "warn" : "ok");
    }),
    get("/api/admin/users").then(d => {
      if (!d) return;
      const u = d.users || [];
      const active = u.filter(x => x.isActive).length;
      const noBranch = u.filter(x => x.isActive && x.role === "user" && !x.branch).length;
      if (noBranch) add("warn", t("admin.hub.aNoBranch", { n: noBranch }), "users");
      live("users", t("admin.hub.lUsers", { active, total: u.length }), noBranch ? "warn" : "");
    }),
    get("/api/app/version?app=SVG_CreditMonitoring").then(d => {
      if (d && d.hasVersion) live("versions", t("admin.hub.lVersion", { v: d.latestVersion }), "");
    }),
    get("/api/admin/smart-alerts/settings").then(d => {
      if (d && d.lastRunDate) live("smartalerts", t("admin.hub.lLastRun", { date: d.lastRunDate }), "");
    }),
    get("/api/security/overview").then(d => {
      if (!d) return;
      const f = (d.logins && d.logins.failed) || 0;
      if (d.lockdown) add("bad", t("admin.hub.aLockdown"), "security");
      if (d.openIncidents) add("bad", t("admin.hub.aIncidents", { n: d.openIncidents }), "security");
      if (f >= 10) add("warn", t("admin.hub.aFailed", { n: f }), "security");
      live("security", t("admin.hub.lFailed", { n: f }), d.lockdown || d.openIncidents ? "bad" : f >= 10 ? "warn" : "ok");
    }),
    get("/api/ai/v1/monthly-plans/history?status=PENDING&limit=1").then(d => {
      if (!d) return;
      const n = d.total || 0;
      if (n) add("warn", t("admin.hub.aAiPending", { n }), "ai-data-entry");
      live("ai-data-entry", n ? t("admin.hub.lPending", { n }) : t("admin.hub.lNoPending"), n ? "warn" : "");
    })
  ];

  // after admin-nav.js has drawn the tool cards (its DOMContentLoaded runs first)
  function start() { Promise.all(jobs()).then(() => paintAttn(true)); }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", () => setTimeout(start, 0)) : setTimeout(start, 0);
})();
