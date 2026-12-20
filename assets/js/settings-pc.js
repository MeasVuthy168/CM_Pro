/* Settings – PC layout (owner 18/12/2026; S3 and R3 20/12/2026).
   Left: the account card (as on «គណនីរបស់ខ្ញុំ») with a vertical menu
   under it (real SVG icons): ចំណូលចិត្ត · ការជូនដំណឹង · គណនី ·
   អំពីកម្មវិធី · ទំនាក់ទំនង · Admin, then ចាកចេញ. Right: a title and
   the chosen section. About and Contact are built inline here (same
   text, version call and people as about.html / contact.html).

   The sections are moved into wrappers that are `display:contents` on a
   phone, so the phone page looks and works exactly as before; the extras
   are shown only under html.cm-shell (pc-shell.js). Moving the nodes
   keeps their ids and listeners (settings.js, settings-account.js,
   settings-admin.js). */
(function () {
  "use strict";
  const page = document.querySelector(".setting-page");
  if (!page || page.querySelector(".stp-left")) return;

  const KEY = "stp_sel";
  // R3 (owner 20/12/2026): real icons (stroke SVG, gold) in a vertical menu
  // inside the account card; «អំពីកម្មវិធី» and «ទំនាក់ទំនង» open inline.
  const S = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const IC = {
    pref: S('<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A5.7 5.7 0 0 0 22 9.7C22 5.4 17.5 2 12 2z"/>'),
    bell: S('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'),
    sec: S('<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>'),
    info: S('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
    ph: S('<path d="M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2"/>'),
    adm: S('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 14h3M8 17h6"/>'),
    out: S('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>'),
    mail: S('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
    user: S('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>'),
    idc: S('<path d="M4 5h16v14H4z"/><circle cx="9" cy="11" r="2"/><path d="M14 10h4M14 13h3"/>'),
    shield: S('<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3z"/>'),
    bank: S('<path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-6h6v6"/>'),
    tag: S('<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>'),
    tg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.2 3.2 2.7 10.6c-1 .4-1 1 .1 1.3l4.8 1.5 1.9 6c.2.7.5.8 1 .4l2.7-2.1 4.7 3.5c.7.5 1.2.3 1.4-.6l2.8-13.3c.3-1.2-.3-1.7-1.9-1.1zM8.6 13l9-5.7c.4-.3.8-.1.5.2L10.5 15l-.3 3.2-1.6-5.2z"/></svg>'
  };
  const ICONS = {
    "settings.preferencesSectionTitle": IC.pref,
    notify: IC.bell,
    "settings.account.sectionTitle": IC.sec,
    about: IC.info,
    contact: IC.ph,
    "settings.adminSectionTitle": IC.adm
  };
  const LABELS = { notify: ["settings.notification", "ការជូនដំណឹង"], about: ["settings.about", "អំពីកម្មវិធី"], contact: ["settings.contactRow", "ទំនាក់ទំនង"] };
  // menu order on a computer (Admin last; «ព័ត៌មាន» becomes About + Contact)
  const ORDER = ["settings.preferencesSectionTitle", "notify", "settings.account.sectionTitle", "about", "contact", "settings.adminSectionTitle"];
  const tr = (k, fb) => { try { const v = window.CMI18n ? CMI18n.t(k) : k; return v && v !== k ? v : fb; } catch (e) { return fb; } };
  const escH = v => String(v == null ? "" : v).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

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

  // 2) The right side: a title, then the chosen section. On a phone
  //    every wrapper is display:contents and the extras are hidden, so
  //    the page stays exactly as it was (the card stays first).
  const pane = document.createElement("div");
  pane.className = "stp-pane";
  const head = document.createElement("h1");
  head.className = "stp-head";
  const main = document.createElement("div");
  main.className = "stp-main";
  main.append(head, pane);
  const card = page.querySelector(".profile-card");
  if (card) card.after(main); else page.prepend(main);
  // stp-left stays as a marker (the guard at the top) for a second run
  const mark = document.createElement("div");
  mark.className = "stp-left";
  main.prepend(mark);

  const acct = buildAccount();
  page.prepend(acct);
  const nav = document.createElement("div");
  nav.className = "stp-nav";
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-orientation", "vertical");
  acct.appendChild(nav);

  const tabs = [];
  secs.forEach((sec, i) => {
    const lab = sec.querySelector(".setting-section-label");
    const k = (lab && lab.getAttribute("data-i18n")) || "sec" + i;
    sec.dataset.stp = k;
    if (k === "settings.informationSectionTitle") return; // inline About + Contact instead
    tabs.push({ k, sec, lab });
    if (k === "settings.preferencesSectionTitle" && document.getElementById("notifyRow")) tabs.push({ k: "notify", sec, lab: null });
  });
  // the two inline pages (computer only)
  [["about", buildAbout()], ["contact", buildContact()]].forEach(([k, el]) => {
    el.className = "stp-sec stp-virt stp-" + k;
    el.dataset.stp = k;
    secs.push(el);
    tabs.push({ k, sec: el, lab: null });
  });
  const rank = k => { const i = ORDER.indexOf(k); return i < 0 ? 99 : i; };
  tabs.sort((a, b) => rank(a.k) - rank(b.k));
  secs.forEach(sec => { if (sec.parentElement !== pane) pane.appendChild(sec); });
  const secsOfTab = tabs.map(t => t.sec);
  const labelOf = t => t.lab ? tr(t.k, t.lab.textContent.trim()) : tr(LABELS[t.k][0], LABELS[t.k][1]);
  const items = tabs.map(t => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "stp-item";
    b.dataset.stp = t.k;
    b.setAttribute("role", "tab");
    b.innerHTML = `<span class="stp-ic">${ICONS[t.k] || IC.info}</span><span class="stp-tx"></span>`;
    b.querySelector(".stp-tx").textContent = labelOf(t);
    b.addEventListener("click", () => select(t.k, true));
    nav.appendChild(b);
    return b;
  });
  const out = document.createElement("button");
  out.type = "button";
  out.className = "stp-item stp-out";
  out.innerHTML = `<span class="stp-ic">${IC.out}</span><span class="stp-tx"></span>`;
  out.addEventListener("click", () => { const lo = document.getElementById("logoutBtn"); if (lo) lo.click(); });
  nav.appendChild(out);
  const paintOut = () => { out.querySelector(".stp-tx").textContent = tr("settings.logout", "ចាកចេញ"); };
  paintOut();

  // ---- About (same text and version call as about.html) ----
  let verDone = false;
  function buildAbout() {
    const el = document.createElement("div");
    const card2 = (ic, k, fb, body) => `<div class="stp-card"><div class="stp-card-h"><span class="stp-cic">${ic}</span><span data-i18n="${k}">${escH(tr(k, fb))}</span></div>${body}</div>`;
    el.innerHTML =
      `<div class="stp-hero"><img src="/CM_Pro/assets/images/icon-192.png" alt="" onerror="this.style.display='none'"><div class="stp-hero-t"><b>CM_Pro</b><small><span data-i18n="login.title">${escH(tr("login.title", "ប្រព័ន្ធត្រួតពិនិត្យឥណទាន"))}</span> · <span data-i18n="settings.contact.branchName">${escH(tr("settings.contact.branchName", "ធនាគារអេស៊ីលីដាសាខាខេត្តស្វាយរៀង"))}</span></small></div><span class="stp-ver" id="stpAppVersion">…</span></div>` +
      card2(IC.info, "settings.about.sectionAbout", "អំពីកម្មវិធី", `<p class="stp-card-b" data-i18n="settings.about.sectionAboutBody">${escH(tr("settings.about.sectionAboutBody", ""))}</p>`) +
      card2(IC.sec, "settings.about.sectionTerms", "លក្ខខណ្ឌប្រើប្រាស់", `<p class="stp-card-b" data-i18n="settings.about.sectionTermsBody">${escH(tr("settings.about.sectionTermsBody", ""))}</p>`) +
      card2(IC.tag, "settings.about.sectionVersion", "ប្រវត្តិកំណែ", `<div class="stp-card-b" id="stpVersionHistory">…</div>`) +
      `<div class="stp-foot" data-i18n="settings.about.footer">${escH(tr("settings.about.footer", ""))}</div>`;
    return el;
  }
  async function loadVersion() {
    verDone = true;
    const v = document.getElementById("stpAppVersion"), h = document.getElementById("stpVersionHistory");
    if (!v || !h) return;
    const pre = tr("settings.about.versionPrefix", "កំណែ");
    try {
      if (!window.API) throw new Error("no API");
      const data = await API.get("/api/app/version?app=SVG_CreditMonitoring");
      if (!data || !data.ok || !data.hasVersion) {
        v.textContent = pre + " -";
        h.textContent = tr("settings.about.noVersionInfo", "មិនទាន់មានព័ត៌មានអំពីកំណែ");
        return;
      }
      v.textContent = pre + " " + data.latestVersion;
      h.innerHTML = `<b>${escH(pre + " " + data.latestVersion)}</b><br>${escH(data.notes || tr("settings.about.defaultReleaseNotes", ""))}`;
    } catch (e) {
      v.textContent = pre + " -";
      h.textContent = tr("settings.about.versionLoadFailed", "មិនអាចទាញយកព័ត៌មាន Version បាន។");
      verDone = false;
    }
  }

  // ---- Contact (same people as contact.html) ----
  function buildContact() {
    const P = [
      ["Mr. Chann Sokong", "settings.contact.roleSenior", "015-400-568", "Chann_Sokong"],
      ["Mr. Meas Vuthy", "settings.contact.roleAssistant", "015-400-568", "MeasVuthy_Acleda"],
      ["Mr. Soum Chansreyvoan", "settings.contact.roleAssistant", "015-700-397", "SoumChansereyvoan"],
      ["Mr. Theum Dany", "settings.contact.roleAssistant", "015-500-466", "Theumdany"],
      ["Mr. Sok Danel", "settings.contact.roleAssistant", "010-400-209", "Sok_Danel"]
    ];
    const el = document.createElement("div");
    el.innerHTML =
      `<a class="stp-branch" href="mailto:svg@acledabank.com.kh"><span class="stp-cic">${IC.mail}</span><span><b data-i18n="settings.contact.branchName">${escH(tr("settings.contact.branchName", "ធនាគារអេស៊ីលីដាសាខាខេត្តស្វាយរៀង"))}</b><small>svg@acledabank.com.kh</small></span></a>` +
      `<div class="stp-people">${P.map(([n, rk, ph, tg]) => `<div class="stp-person"><div class="stp-pn"><span class="stp-cic">${IC.user}</span><span><b>${escH(n)}</b><small data-i18n="${rk}">${escH(tr(rk, ""))}</small></span></div>` +
        `<a class="stp-pl" href="tel:${ph.replace(/-/g, "")}">${IC.ph}<span>${ph}</span></a>` +
        `<a class="stp-pl" href="https://t.me/${tg}" target="_blank" rel="noopener">${IC.tg}<span>t.me/${tg}</span></a></div>`).join("")}</div>`;
    return el;
  }

  // ---- the account column ----
  function buildAccount() {
    const box = document.createElement("aside");
    box.className = "stp-acct";
    // as on the phone's «គណនីរបស់ខ្ញុំ»: photo left, name / Khmer name /
    // position right; then ID, role, branch and phone (owner 20/12/2026)
    box.innerHTML = `<div class="sa-head"><div class="sa-photo"><img alt="" id="saPhoto"></div><div class="sa-hm"><div class="sa-name"></div><div class="sa-kh"></div><div class="sa-chip"><span></span></div></div></div><div class="sa-line"></div><div class="sa-rows"></div>`;
    const src = document.getElementById("settingPhoto");
    const img = box.querySelector("#saPhoto");
    const copy = () => { if (src && src.src) img.src = src.src; };
    copy();
    if (src) {
      src.addEventListener("load", copy);
      new MutationObserver(copy).observe(src, { attributes: true, attributeFilter: ["src"] });
    }
    return box;
  }
  function paintAccount(u) {
    const box = page.querySelector(".stp-acct");
    if (!box || !u) return;
    const RK = { admin: "admin", user: "user", viewer_staff: "viewerStaff", viewer_manager_a: "viewerManagerA", viewer_manager_b: "viewerManagerB", viewer_manager_c: "viewerManagerC" };
    const role = RK[u.role] ? tr("settings.account.roleName." + RK[u.role], u.role) : (u.role || "");
    const st = u.staff || {};
    const name = u.fullname || u.username || "";
    box.querySelector(".sa-name").textContent = name;
    box.querySelector(".sa-kh").textContent = st.nameKh && st.nameKh !== name ? st.nameKh : "";
    const chip = st.position || role;
    box.querySelector(".sa-chip span").textContent = chip;
    box.querySelector(".sa-chip").hidden = !chip;
    const row = (ic, k, fb, v) => v ? `<div class="sa-row"><i class="sa-ri">${ic}</i><span>${escH(tr(k, fb))}</span><b>${escH(v)}</b></div>` : "";
    box.querySelector(".sa-rows").innerHTML =
      row(IC.idc, "settings.account.employeeId", "អត្តលេខ", u.employeeId || st.staffId || u.username) +
      row(IC.shield, "settings.account.role", "សិទ្ធិ (Role)", role) +
      row(IC.bank, "settings.account.branch", "សាខា", u.branch && u.branch !== "-" ? u.branch : "") +
      row(IC.ph, "settings.account.phone", "លេខទូរស័ព្ទ", u.phone && u.phone !== "-" ? u.phone : "");
  }
  let acctUser = {};
  try { acctUser = JSON.parse(localStorage.getItem("loggedInUser") || "{}"); } catch (e) { acctUser = {}; }
  paintAccount(acctUser);
  // the live profile (phone, branch, last login, PIN) — computers only
  if (window.matchMedia && matchMedia("(min-width:1024px)").matches) {
    (async () => {
      try {
        const token = localStorage.getItem("token") || sessionStorage.getItem("token");
        if (!token || !window.API) return;
        const r = await fetch(`${API.BASE_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) return;
        const d = await r.json();
        if (d && d.ok && d.user) {
          acctUser = d.user;
          paintAccount(acctUser);
          try { localStorage.setItem("loggedInUser", JSON.stringify(d.user)); } catch (e) {}
        }
      } catch (e) { /* the cached copy stays */ }
    })();
  }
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
    if (side && b.dataset.stp !== "settings.account.sectionTitle") closeSide();
    paintHead(b);
    if (b.dataset.stp === "about" && !verDone) loadVersion();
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

  // ---- M2 (owner 20/12/2026): on a computer, Fingerprint / Change
  // password / Manage PIN open in a third pane on the right instead of
  // leaving the page. The page itself loads in a frame (it is narrow, so
  // it shows its phone layout; its top and bottom bars are hidden).
  const SIDE_PAGES = ["fingerprint.html", "change-password.html", "change-pin.html"];
  const isPC = () => document.documentElement.classList.contains("cm-shell");
  let side = null, sideRow = null;
  const fileOf = path => String(path || "").split("?")[0].split("/").pop();
  const rowFor = f => [...page.querySelectorAll(".stp-pane .setting-item[onclick]")].find(r => fileOf((r.getAttribute("onclick").match(/'([^']+)'/) || [])[1]) === f);
  const titleFor = f => { const r = rowFor(f); const t = r && (r.querySelector(".setting-title") || r.querySelector(".setting-left [data-i18n]")); return t ? t.textContent.trim() : ""; };
  const SIDE_IC = { "fingerprint.html": S('<path d="M12 11v3M8 13c0-2.2 1.8-4 4-4s4 1.8 4 4v1M5 12a7 7 0 0 1 14 0M9.5 20c.8-1.5 1-3 1-5M14 20.5c.6-1.6.9-3.4 1-5"/>'), "change-password.html": S('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'), "change-pin.html": S('<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>') };
  const EMBED_CSS = "#topbar-container,#bottomnav-container,.bottom-nav{display:none!important}html,body{background:transparent!important}body,.wrapper{padding-top:0!important;padding-bottom:16px!important;min-height:0!important}";
  function paintSide(f) {
    if (!side) return;
    side.querySelector(".stp-side-ic").innerHTML = SIDE_IC[f] || IC.sec;
    side.querySelector(".stp-side-t").textContent = titleFor(f) || f;
    if (sideRow) sideRow.classList.remove("stp-row-on");
    sideRow = rowFor(f);
    if (sideRow) sideRow.classList.add("stp-row-on");
  }
  function openSide(f) {
    if (!side) {
      side = document.createElement("aside");
      side.className = "stp-side";
      side.innerHTML = `<div class="stp-side-bar"><span class="stp-side-ic"></span><span class="stp-side-t"></span><button type="button" class="stp-side-x" aria-label="${escH(tr("shell.closeTab", "បិទ"))}">✕</button></div><iframe class="stp-side-f" title=""></iframe>`;
      side.querySelector(".stp-side-x").addEventListener("click", closeSide);
      const fr = side.querySelector("iframe");
      fr.addEventListener("load", () => {
        let w;
        try { w = fr.contentWindow; void w.location.pathname; } catch (e) { return; }
        if (!/^https?:$/.test(w.location.protocol)) return; // the empty frame before its page
        const f2 = fileOf(w.location.pathname);
        if (SIDE_PAGES.includes(f2)) {
          try { const st = w.document.createElement("style"); st.textContent = EMBED_CSS; w.document.head.appendChild(st); } catch (e) {}
          paintSide(f2);
          fr.classList.add("on");
        } else if (/\/pages\/settings\/(index\.html)?$/.test(w.location.pathname)) {
          // the page saved and went back to Settings: show the fresh state
          location.reload();
        } else {
          // e.g. the session ended: let the whole window go there
          location.href = w.location.href;
        }
      });
      page.appendChild(side);
    }
    const fr = side.querySelector("iframe");
    fr.classList.remove("on");
    fr.src = f;
    page.classList.add("stp-3");
    paintSide(f);
  }
  function closeSide() {
    if (!side) return;
    side.remove();
    side = null;
    page.classList.remove("stp-3");
    if (sideRow) sideRow.classList.remove("stp-row-on");
    sideRow = null;
  }
  // capture: runs before the rows' own onclick (which would leave the page)
  page.addEventListener("click", e => {
    if (!isPC()) return;
    let f = null;
    if (e.target.closest("#fpToggleLabel")) f = "fingerprint.html";
    else {
      const r = e.target.closest(".stp-pane .setting-item[onclick]");
      const m = r && r.getAttribute("onclick").match(/'([^']+)'/);
      if (m && SIDE_PAGES.includes(fileOf(m[1]))) f = fileOf(m[1]);
    }
    if (!f) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openSide(f);
  }, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && side) closeSide(); });
  // leaving PC width closes it (the phone keeps its own pages)
  if (window.matchMedia) { const mq = matchMedia("(min-width:1024px)"); const h = () => { if (!mq.matches) closeSide(); }; mq.addEventListener ? mq.addEventListener("change", h) : mq.addListener(h); }

  // the title over the right side: the chosen item's icon and name
  function paintHead(b) {
    head.innerHTML = `<span class="stp-ic">${ICONS[b.dataset.stp] || IC.info}</span><span></span>`;
    head.lastChild.textContent = b.querySelector(".stp-tx").textContent;
  }

  // Copy the label text again when the language changes (language.js
  // fires on window; i18n.js has re-applied the labels by then).
  window.addEventListener("cm-language-changed", () => {
    items.forEach((b, i) => { b.querySelector(".stp-tx").textContent = labelOf(tabs[i]); });
    paintOut();
    const sel = items.find(b => b.classList.contains("is-sel"));
    if (sel) paintHead(sel);
    paintAccount(acctUser);
    if (verDone) loadVersion();
  });

  sync();
})();
