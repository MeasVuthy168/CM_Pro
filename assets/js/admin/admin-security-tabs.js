/* =====================================================
   admin-security-tabs.js — Admin › Security Center (owner, 29/11/2026)
   The 9 sections were one ~5,000 px page with jump links; now the jump
   links are tabs and one section shows at a time. The address keeps the
   tab (#sec-logins … — the links from User Management / Activity Logs
   open their section). Tabs show what needs a look: failed logins, open
   incidents, active block rules, lockdown.
   ===================================================== */
(function () {
  if (!window.CMAdmin) return;
  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const API_BASE = (window.API && window.API.BASE_URL) || "";

  function init() {
    const bar = document.getElementById("secJump");
    if (!bar) return;
    bar.classList.add("sa-tabs", "sec-tabs");
    bar.setAttribute("role", "tablist");
    const links = [...bar.querySelectorAll("a[href^='#sec-']")];
    links.forEach(a => {
      const k = a.getAttribute("href").slice(5);
      a.dataset.tab = k;
      a.setAttribute("role", "tab");
      a.innerHTML = `<span>${t(`admin.security.tab.${k}`)}</span><b class="sa-tab-state" data-badge="${k}"></b>`;
    });
    const names = links.map(a => a.dataset.tab);

    function show(name, push) {
      if (!names.includes(name)) name = names[0];
      links.forEach(a => { const on = a.dataset.tab === name; a.classList.toggle("is-on", on); a.setAttribute("aria-selected", on ? "true" : "false"); });
      document.querySelectorAll("section.sec-section").forEach(s => { s.hidden = s.id !== `sec-${name}`; });
      if (push) { try { history.replaceState(null, "", `#sec-${name}`); } catch (e) { /* ignore */ } }
      const on = bar.querySelector(".is-on");
      if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = Math.max(0, on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2);
    }
    bar.addEventListener("click", e => {
      const a = e.target.closest("a[data-tab]");
      if (!a) return;
      e.preventDefault();
      show(a.dataset.tab, true);
    });
    window.addEventListener("hashchange", () => show(location.hash.replace(/^#sec-/, ""), false));
    show(location.hash.replace(/^#sec-/, ""), false);

    // Phone: the other tables read as labelled cards — each cell gets its
    // column's name (data-label), shown before it by the CSS.
    function label(root) {
      root.querySelectorAll(".sec-table-wrap:not(.sec-ev-wrap) table").forEach(tb => {
        const heads = [...tb.querySelectorAll("thead th")].map(th => th.textContent.trim());
        tb.querySelectorAll("tbody tr").forEach(tr => [...tr.children].forEach((td, i) => { if (heads[i] && !td.dataset.label) td.dataset.label = heads[i]; }));
        tb.closest(".sec-table-wrap").classList.add("sec-cards");
      });
    }
    document.querySelectorAll(".sec-body").forEach(b => { label(b); new MutationObserver(() => label(b)).observe(b, { childList: true, subtree: true }); });

    // badges
    const badge = (k, text, level) => {
      const b = bar.querySelector(`[data-badge="${k}"]`);
      if (!b) return;
      b.textContent = text || "";
      b.className = `sa-tab-state${level ? ` is-${level}` : ""}`;
    };
    fetch(`${API_BASE}/api/security/overview`, { headers: { Authorization: `Bearer ${window.CMAdmin.token}` } })
      .then(r => (r.ok ? r.json() : null)).then(o => {
        if (!o || !o.ok) return;
        const f = (o.logins && o.logins.failed) || 0;
        if (f) badge("logins", String(f), f >= 10 ? "bad" : "warn");
        if (o.openIncidents) badge("incidents", String(o.openIncidents), "bad");
        if (o.activeBlockRules) badge("ips", String(o.activeBlockRules), "");
        if (o.alerts24h) badge("alerts", String(o.alerts24h), "warn");
        if (o.lockdown) badge("emergency", t("admin.security.on"), "bad");
      }).catch(() => {});
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", () => setTimeout(init, 0)) : setTimeout(init, 0);
})();
