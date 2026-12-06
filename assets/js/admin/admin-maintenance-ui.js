/* =====================================================
   admin-maintenance-ui.js — Admin › Storage Cleanup (owner, 29/11/2026)
   - the four tools as tabs (Old data · Reason Arrear · Wipe by source ·
     Compact history), one shown at a time, kept in the address (#wipe …)
   - a long explanation shows 3 lines with "Read more"
   - each collection in MongoDB Storage Usage shows its share, and
     "Clean →" when one of the tools cleans it (a tap opens that tool)
   - the Wipe tab shows how many sources are locked
   ===================================================== */
(function () {
  const bar = document.getElementById("mtTabs");
  if (!bar) return;
  const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
  const tabs = [...bar.querySelectorAll("[data-tab]")];
  const names = tabs.map(b => b.dataset.tab);

  function show(name, push) {
    if (!names.includes(name)) name = names[0];
    tabs.forEach(b => { const on = b.dataset.tab === name; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
    document.querySelectorAll("[data-panel]").forEach(p => { p.hidden = p.dataset.panel !== name; });
    if (push) { try { history.replaceState(null, "", `#${name}`); } catch (e) { /* ignore */ } }
    const on = bar.querySelector(".is-on");
    if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = Math.max(0, on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2);
    clampAll();
  }
  bar.addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) show(b.dataset.tab, true); });

  // ---- Read more on long explanations ----
  function clampAll() {
    document.querySelectorAll(".mt-clamp").forEach(p => {
      if (p.offsetParent === null) return; // hidden tab: measured when shown
      let btn = p.nextElementSibling && p.nextElementSibling.classList.contains("mt-more") ? p.nextElementSibling : null;
      if (p.classList.contains("is-open")) return;
      const over = p.scrollHeight > p.clientHeight + 2;
      if (over && !btn) {
        btn = document.createElement("button");
        btn.type = "button"; btn.className = "mt-more";
        btn.textContent = t("admin.maintenance.readMore");
        btn.addEventListener("click", () => {
          const open = p.classList.toggle("is-open");
          btn.textContent = t(open ? "admin.maintenance.readLess" : "admin.maintenance.readMore");
        });
        p.after(btn);
      } else if (!over && btn) btn.remove();
    });
  }
  window.addEventListener("resize", clampAll);
  window.addEventListener("cm-language-changed", () => setTimeout(clampAll, 50));

  // ---- storage rows → the tool that cleans them ----
  const STATIC = { reportsnapshots: "compact", nplaccountsnapshots: "compact", reasonarrear: "ra", reasonarrears: "ra" };
  function toolFor(name) {
    const n = String(name).toLowerCase();
    if (STATIC[n]) return STATIC[n];
    // by key, or by the MongoDB collection names the server lists for it
    // (notifications → Notification, also notificationreads …; 06/12/2026)
    const has = (id) => { const sel = document.getElementById(id); return sel && [...sel.options].some(o => String(o.value).toLowerCase() === n || String(o.dataset.colls || "").toLowerCase().split(",").includes(n)); };
    if (has("mtCollection")) return "old";
    if (has("wpCollection")) return "wipe";
    return "";
  }
  // Open the tool with that collection already chosen.
  function pick(tool, name) {
    const id = tool === "old" ? "mtCollection" : tool === "wipe" ? "wpCollection" : "";
    const sel = id && document.getElementById(id);
    if (!sel) return;
    const n = String(name).toLowerCase();
    const o = [...sel.options].find(o => String(o.value).toLowerCase() === n || String(o.dataset.colls || "").toLowerCase().split(",").includes(n));
    if (o && sel.value !== o.value) { sel.value = o.value; sel.dispatchEvent(new Event("change")); }
  }
  function annotate() {
    document.querySelectorAll("#mtMongoSources .mt-src").forEach(row => {
      const tool = toolFor(row.dataset.name);
      let go = row.querySelector(".mt-go");
      if (tool && !go) {
        go = document.createElement("button");
        go.type = "button"; go.className = "mt-go";
        go.textContent = t("admin.maintenance.goTool");
        go.addEventListener("click", () => { show(row.dataset.go, true); pick(row.dataset.go, row.dataset.name); bar.scrollIntoView({ behavior: "smooth", block: "start" }); });
        row.lastElementChild.before(go);
      } else if (!tool && go) go.remove();
      if (tool) row.dataset.go = tool;
    });
  }
  const watch = el => el && new MutationObserver(annotate).observe(el, { childList: true, subtree: true });
  ["mtMongoSources", "mtCollection", "wpCollection"].forEach(id => watch(document.getElementById(id)));

  // ---- locked sources on the Wipe tab ----
  const badge = document.getElementById("mtTabLocks");
  function paintLocks() {
    if (!badge) return;
    const n = document.querySelectorAll("#wlTableBody tr.wl-locked").length;
    badge.textContent = n ? t("admin.maintenance.locksN", { n }) : "";
    badge.classList.toggle("is-off", false);
  }
  const wlBody = document.getElementById("wlTableBody");
  if (wlBody) new MutationObserver(paintLocks).observe(wlBody, { childList: true });

  show(location.hash.slice(1), false);
  annotate(); paintLocks();
})();
