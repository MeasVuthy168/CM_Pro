/* Settings – PC layout (owner, 18/12/2026; S3 20/12/2026): the account
   card is a banner across the top (name, job, role, «គណនីរបស់ខ្ញុំ» and
   «ចាកចេញ»), then a row of tabs, then only the chosen tab's items.
   «ការជូនដំណឹង» is its own tab: the same Preferences list, showing
   only the notification rows (the other tab hides them).

   The sections are moved into wrappers that are `display:contents` on a
   phone, so the phone page looks and works exactly as before; the
   category list itself is shown only under html.cm-shell (pc-shell.js).
   Moving the nodes keeps their ids and listeners (settings.js,
   settings-account.js, settings-admin.js). */
(function () {
  "use strict";
  const page = document.querySelector(".setting-page");
  if (!page || page.querySelector(".stp-left")) return;

  const KEY = "stp_sel";
  const ICONS = {
    "settings.adminSectionTitle": "🛡️",
    "settings.preferencesSectionTitle": "🎨",
    "settings.account.sectionTitle": "👤",
    "settings.informationSectionTitle": "ℹ️",
    notify: "🔔"
  };
  // tab order on a computer (Admin last)
  const ORDER = ["settings.preferencesSectionTitle", "notify", "settings.account.sectionTitle", "settings.informationSectionTitle", "settings.adminSectionTitle"];
  const tr = (k, fb) => { try { const v = window.CMI18n ? CMI18n.t(k) : k; return v && v !== k ? v : fb; } catch (e) { return fb; } };

  // 1) Group "label + list" pairs; the admin block is already a wrapper.
  const secs = [];
  let cur = null;
  [...page.children].forEach(el => {
    if (el.id === "settingsAdminSection") {
      el.classList.add("stp-sec");
      secs.push(el);
      cur = null;
    } else if (el.classList.contains("setting-section-label")) {
      cur = document.createElement("div");
      cur.className = "stp-sec";
      el.before(cur);
      cur.appendChild(el);
      secs.push(cur);
    } else if (cur && el.classList.contains("setting-list")) {
      cur.appendChild(el);
      cur = null;
    }
  });
  if (!secs.length) return;

  // 2) Left column (card + category list) and right pane.
  const left = document.createElement("div");
  left.className = "stp-left";
  const pane = document.createElement("div");
  pane.className = "stp-pane";
  const card = page.querySelector(".profile-card");
  if (card) left.appendChild(card);

  const nav = document.createElement("div");
  nav.className = "stp-nav";
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-orientation", "horizontal");
  left.appendChild(nav);

  const tabs = [];
  secs.forEach((sec, i) => {
    const lab = sec.querySelector(".setting-section-label");
    const k = (lab && lab.getAttribute("data-i18n")) || "sec" + i;
    sec.dataset.stp = k;
    tabs.push({ k, sec, lab });
    if (k === "settings.preferencesSectionTitle" && document.getElementById("notifyRow")) tabs.push({ k: "notify", sec, lab: null });
  });
  tabs.sort((a, b) => (ORDER.indexOf(a.k) + 99) % 99 - (ORDER.indexOf(b.k) + 99) % 99);
  const secsOfTab = tabs.map(t => t.sec);
  const items = tabs.map(({ k, sec, lab }) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "stp-item";
    b.dataset.stp = k;
    b.setAttribute("role", "tab");
    const ic = document.createElement("span");
    ic.className = "stp-ic";
    ic.textContent = ICONS[k] || "⚙️";
    const tx = document.createElement("span");
    tx.className = "stp-tx";
    if (lab && lab.getAttribute("data-i18n")) tx.setAttribute("data-i18n", k);
    tx.textContent = lab ? lab.textContent.trim() : tr("settings.notification", "ការជូនដំណឹង");
    b.append(ic, tx);
    b.addEventListener("click", () => select(k, true));
    nav.appendChild(b);
    if (sec.parentElement !== pane) pane.appendChild(sec);
    return b;
  });

  page.prepend(left);
  page.appendChild(pane);

  // Banner extras (shown on a computer only): job · role, and buttons.
  const info = card && card.querySelector(".profile-info");
  let sub = null;
  if (card && info) {
    sub = document.createElement("div");
    sub.className = "stp-sub";
    info.appendChild(sub);
    const acts = document.createElement("div");
    acts.className = "stp-acts";
    acts.innerHTML = '<button type="button" class="stp-btn" data-act="acct"></button><button type="button" class="stp-btn stp-out" data-act="out"></button>';
    card.insertBefore(acts, card.querySelector(".setting-arrow"));
    acts.addEventListener("click", e => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      e.stopPropagation();
      if (btn.dataset.act === "acct") location.href = "account.html";
      else { const lo = document.getElementById("logoutBtn"); if (lo) lo.click(); }
    });
  }
  function paintBanner() {
    if (!sub) return;
    let u = {};
    try { u = JSON.parse(localStorage.getItem("loggedInUser") || "{}"); } catch (e) { u = {}; }
    const RK = { admin: "admin", user: "user", viewer_staff: "viewerStaff", viewer_manager_a: "viewerManagerA", viewer_manager_b: "viewerManagerB", viewer_manager_c: "viewerManagerC" };
    const role = RK[u.role] ? tr("settings.account.roleName." + RK[u.role], u.role) : (u.role || "");
    const pos = u.staff && u.staff.position;
    sub.textContent = [pos, role].filter(Boolean).join(" · ");
    const a = card.querySelector('[data-act="acct"]'), o = card.querySelector('[data-act="out"]');
    if (a) a.textContent = tr("settings.myAccount", "គណនីរបស់ខ្ញុំ") + " ›";
    if (o) o.textContent = tr("settings.logout", "ចាកចេញ");
  }
  paintBanner();

  const visible = () => items.filter((b, i) => !secsOfTab[i].hidden);

  function select(k, save) {
    let b = items.find(x => x.dataset.stp === k);
    if (!b || secsOfTab[items.indexOf(b)].hidden) {
      // No saved choice: open Preferences (not Admin) first.
      const v = visible();
      b = v.find(x => x.dataset.stp === "settings.preferencesSectionTitle") || v[0];
    }
    if (!b) return;
    const selSec = secsOfTab[items.indexOf(b)];
    items.forEach((x, i) => {
      const on = x === b;
      x.classList.toggle("is-sel", on);
      x.setAttribute("aria-selected", on ? "true" : "false");
      x.tabIndex = on ? 0 : -1;
    });
    secs.forEach(sc => sc.classList.toggle("stp-sel", sc === selSec));
    // which rows of the Preferences list show (CSS, computers only)
    page.dataset.stpSub = b.dataset.stp === "notify" ? "notify" : b.dataset.stp === "settings.preferencesSectionTitle" ? "pref" : "";
    // the notifications tab opens its options straight away
    if (b.dataset.stp === "notify") {
      const box = document.getElementById("notifyOptions"), row = document.getElementById("notifyRow");
      if (box && row && !box.classList.contains("open") && document.documentElement.classList.contains("cm-shell")) row.click();
    }
    if (save) { try { localStorage.setItem(KEY, b.dataset.stp); } catch (e) {} }
  }

  function sync() {
    items.forEach((b, i) => { b.hidden = !!secsOfTab[i].hidden; });
    const sel = items.find(b => b.classList.contains("is-sel"));
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) {}
    select(sel && !sel.hidden ? sel.dataset.stp : saved, false);
  }

  nav.addEventListener("keydown", e => {
    const v = visible();
    const i = v.indexOf(document.activeElement);
    if (i < 0) return;
    let n = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") n = Math.min(v.length - 1, i + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = Math.max(0, i - 1);
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = v.length - 1;
    if (n < 0) return;
    e.preventDefault();
    select(v[n].dataset.stp, true);
    v[n].focus();
  });

  // The admin block is shown/hidden by settings-admin.js (token role).
  const adm = document.getElementById("settingsAdminSection");
  if (adm) new MutationObserver(sync).observe(adm, { attributes: true, attributeFilter: ["hidden"] });

  // Copy the label text again when the language changes.
  document.addEventListener("cm-language-changed", () => {
    items.forEach((b, i) => {
      const lab = tabs[i].lab;
      b.querySelector(".stp-tx").textContent = lab ? lab.textContent.trim() : tr("settings.notification", "ការជូនដំណឹង");
    });
    paintBanner();
  });

  sync();
})();
