/* Settings – PC layout (owner, 18/12/2026): two panes like Windows
   Settings. Left: the account card + a list of the categories. Right:
   only the chosen category's items.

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
    "settings.informationSectionTitle": "ℹ️"
  };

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
  nav.setAttribute("aria-orientation", "vertical");
  left.appendChild(nav);

  const items = secs.map((sec, i) => {
    const lab = sec.querySelector(".setting-section-label");
    const k = (lab && lab.getAttribute("data-i18n")) || "sec" + i;
    sec.dataset.stp = k;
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
    tx.textContent = lab ? lab.textContent.trim() : "";
    b.append(ic, tx);
    b.addEventListener("click", () => select(k, true));
    nav.appendChild(b);
    pane.appendChild(sec);
    return b;
  });

  page.prepend(left);
  page.appendChild(pane);

  const visible = () => items.filter((b, i) => !secs[i].hidden);

  function select(k, save) {
    let b = items.find(x => x.dataset.stp === k);
    if (!b || secs[items.indexOf(b)].hidden) {
      // No saved choice: open Preferences (not Admin) first.
      const v = visible();
      b = v.find(x => x.dataset.stp === "settings.preferencesSectionTitle") || v[0];
    }
    if (!b) return;
    items.forEach((x, i) => {
      const on = x === b;
      x.classList.toggle("is-sel", on);
      x.setAttribute("aria-selected", on ? "true" : "false");
      x.tabIndex = on ? 0 : -1;
      secs[i].classList.toggle("stp-sel", on);
    });
    if (save) { try { localStorage.setItem(KEY, b.dataset.stp); } catch (e) {} }
  }

  function sync() {
    items.forEach((b, i) => { b.hidden = !!secs[i].hidden; });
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
    if (e.key === "ArrowDown") n = Math.min(v.length - 1, i + 1);
    else if (e.key === "ArrowUp") n = Math.max(0, i - 1);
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
      const lab = secs[i].querySelector(".setting-section-label");
      if (lab) b.querySelector(".stp-tx").textContent = lab.textContent.trim();
    });
  });

  sync();
})();
