/* =====================================================
   admin-smartalerts-tabs.js — Admin › Smart Alerts (owner, 29/11/2026):
   the page's four settings (daily alerts, management alerts, officer
   reminders, CM Pro AI comparison) as tabs, one shown at a time instead
   of one long page. The tab is kept in the address (#mgmt …) so a
   reload or a link opens it. The reminders tab shows On / Off.
   ===================================================== */
(function () {
  const bar = document.getElementById("saTabs");
  if (!bar) return;
  const t = (k) => (window.CMI18n ? CMI18n.t(k) : k);
  const tabs = [...bar.querySelectorAll("[data-tab]")];
  const names = tabs.map(b => b.dataset.tab);

  function show(name, push) {
    if (!names.includes(name)) name = names[0];
    tabs.forEach(b => {
      const on = b.dataset.tab === name;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll("[data-panel]").forEach(p => { p.hidden = p.dataset.panel !== name; });
    // the unsaved-changes bar belongs to the daily alerts
    const save = document.getElementById("saSaveBar");
    if (save) save.classList.toggle("sa-savebar-away", name !== "daily");
    if (push) { try { history.replaceState(null, "", `#${name}`); } catch (e) { /* file:// etc. */ } }
    const on = bar.querySelector(".is-on");
    if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = Math.max(0, on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2);
  }

  bar.addEventListener("click", e => {
    const b = e.target.closest("[data-tab]");
    if (b) show(b.dataset.tab, true);
  });

  // Officer reminders: On / Off on its tab, from the card's own switch.
  const sw = document.getElementById("orToggle");
  const state = document.getElementById("saTabOrState");
  function paintState() {
    if (!sw || !state) return;
    const on = sw.getAttribute("aria-checked") === "true";
    state.textContent = t(on ? "admin.smartAlerts.stateOn" : "admin.smartAlerts.stateOff");
    state.classList.toggle("is-off", !on);
  }
  if (sw) new MutationObserver(paintState).observe(sw, { attributes: true, attributeFilter: ["aria-checked"] });
  window.addEventListener("cm-language-changed", paintState);
  paintState();

  show(location.hash.slice(1), false);
})();
