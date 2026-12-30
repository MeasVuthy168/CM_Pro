// =========================================================
// shared/pc-shell.js — the computer layout (owner 18/12/2026)
// Like the bank's intranet: a header across the top (logo, date, the
// notifications bell, the user, the language) and a menu on the left
// with every page, opened one at a time. The menu folds to its icons
// («, remembered). Phones and narrow windows keep the app as it is
// (topbar + bottom nav). Above each page: tabs of the pages opened
// lately (owner 18/12/2026) — a click opens that page, ✕ drops it.
// Loaded by shared/topbar.js on every page.
// Styles: assets/css/pc-shell.css. Strings: shared/i18n/core.js (shell.*).
// =========================================================
(function () {
    if (window.CMShell) return;
    const WIDE = "(hover:hover) and (pointer:fine) and (min-width:1024px)";
    const FOLD_KEY = "cm_shell_fold";
    const OPEN_KEY = "cm_shell_open";
    const TABS_KEY = "cm_shell_tabs";
    const TABS_MAX = 8; // + the home tab, which stays
    // «ប្រើញឹកញាប់» under Home (owner 20/12/2026): the 4 pages opened
    // most in the last 30 days, kept on this computer per user; pages
    // the user pins (right-click a menu item) stay first.
    const FREQ_KEY = "cm_shell_freq:", PIN_KEY = "cm_shell_pins:";
    const FREQ_N = 4, FREQ_DAYS = 30, FREQ_MAX = 400;
    const P = "/CM_Pro/";
    const tr = (k, fb) => {
        try { const v = window.CMI18n ? CMI18n.t(k) : k; return v && v !== k ? v : (fb || k); } catch (e) { return fb || k; }
    };
    const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    function user() {
        let u = {};
        try { u = JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}"); } catch (e) { u = {}; }
        // the role the server signed (as the hub pages do), else the stored one
        let role = String(u.role || "").toLowerCase();
        try {
            const tk = (window.API && API.getToken && API.getToken()) || localStorage.getItem("token") || "";
            const p = JSON.parse(atob(tk.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
            if (p && p.role) role = String(p.role).toLowerCase();
        } catch (e) { /* keep the stored role */ }
        return { name: u.fullname || u.username || "", username: u.username || "", role };
    }

    // ---- icons (stroke, 24px box) ----
    const I = {
        home: '<path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>',
        search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
        alert: '<path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/>',
        trend: '<path d="M3.5 17.5 9 12l4 4 7.5-8"/><path d="M15 8h5.5v5.5"/>',
        check: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
        db: '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>',
        flag: '<path d="M5.5 21V4M5.5 4.5h11l-2 4 2 4h-11"/>',
        chart: '<path d="M4 20.5h16"/><rect x="5.5" y="11" width="3" height="7"/><rect x="10.5" y="6.5" width="3" height="11.5"/><rect x="15.5" y="13.5" width="3" height="4.5"/>',
        calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8.5 11.5h.1M12 11.5h.1M15.5 11.5h.1M8.5 15h.1M12 15h.1M15.5 15h.1M8.5 18h.1M12 18h3.5"/>',
        clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
        bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
        gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
        shield: '<path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z"/><path d="m9 12 2 2 4-4"/>',
        user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
        logout: '<path d="M14 4.5H6.5v15H14M10 12h10M17 8.5l3.5 3.5-3.5 3.5"/>',
        fold: '<path d="m14.5 6-6 6 6 6"/>',
        star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
        pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5zM12 14v6"/>',
        chev: '<path d="m9 6 6 6-6 6"/>'
    };
    const svg = (k, cls) => `<svg class="${cls || "cm-sh-ic"}" viewBox="0 0 24 24" aria-hidden="true">${I[k] || ""}</svg>`;

    // ---- the menu (the same pages, and the same who-sees-what, as the hubs) ----
    function menu(u) {
        const up = u.role === "admin" || u.role === "user";
        return [
            { href: "index.html", key: "nav.home", ico: "home", match: ["index.html", ""] },
            { sec: "shell.secDaily", fb: "ការងារប្រចាំថ្ងៃ" },
            { href: "pages/customers/index.html", key: "dashboard.customerSearch", ico: "search" },
            { href: "pages/arrears/index.html", key: "dashboard.dailyArrears", ico: "alert" },
            { href: "pages/turnover/index.html", key: "dashboard.averageTurnover", ico: "trend" },
            { href: "pages/spotcheck/index.html", key: "dashboard.spotCheck", ico: "check" },
            { sec: "shell.secData", fb: "ទិន្នន័យ និងរបាយការណ៍" },
            { id: "md", key: "dashboard.masterData", ico: "db", hub: "pages/masterdata/index.html", kids: [
                { href: "pages/masterdata/officer.html", key: "shell.m.listOfficer" },
                { href: "pages/masterdata/location.html", key: "shell.m.listLocation" },
                { href: "pages/masterdata/lgs.html", key: "shell.m.lgs" },
                { href: "pages/masterdata/accblocking.html", key: "shell.m.accBlocking" },
                { href: "pages/masterdata/work.html", key: "shell.m.work" },
                u.role === "admin" && { href: "pages/masterdata/plan.html", key: "shell.m.plan" },
                up && { href: "pages/masterdata/outarea.html", key: "shell.m.outArea" },
                up && { href: "pages/masterdata/os-upload.html", key: "shell.m.osUpload" },
                up && { href: "pages/masterdata/overdue-upload.html", key: "shell.m.ovdUpload" },
                { href: "pages/masterdata/reasons.html", key: "shell.reasons", fb: "Reason Arrear", hidden: true }
            ] },
            { id: "cp", key: "dashboard.completion", ico: "flag", hub: "pages/completion/index.html", kids: [
                { href: "pages/completion/LoanCompleted.html", key: "shell.m.loanCompleted" },
                { href: "pages/completion/ProjectCompletion.html", key: "shell.m.projectCompletion" }
            ] },
            { id: "cr", key: "dashboard.creditReport", ico: "chart", hub: "pages/creditreport/index.html", kids: [
                { href: "pages/creditreport/RepDetailbyBranch.html", key: "shell.m.tileBranch" },
                { href: "pages/creditreport/RepDetailbyCO.html", key: "shell.m.tileOfficer" },
                { href: "pages/creditreport/RepDetailbyProduct.html", key: "shell.m.tileProduct" },
                { href: "pages/creditreport/RepDetailbyLocation.html", key: "shell.m.tileLocation" },
                up && { href: "pages/creditreport/PortfolioIntelligence.html", key: "shell.m.gOverview" },
                up && { href: "pages/creditreport/NplIntelligence.html", key: "shell.m.gRisk" },
                up && { href: "pages/creditreport/RootCause.html", key: "shell.m.gAction" },
                up && { href: "pages/creditreport/ParForecast.html", key: "shell.m.gForecast" },
                up && { href: "pages/creditreport/MeetingReport.html", key: "shell.m.meeting" }
            ] },
            { sec: "shell.secTools", fb: "ឧបករណ៍" },
            { href: "pages/loanCalculate/index.html", key: "dashboard.loanCalculator", ico: "calc" },
            { href: "pages/retirement/index.html", key: "dashboard.retirementLeft", ico: "clock" },
            // Notifications and Settings are in the header (the bell, the
            // user menu): not in this menu (owner, 18/12/2026). They stay
            // here, unseen, so their tabs keep their names and icons.
            u.role === "admin" && { sec: "shell.secSystem", fb: "ប្រព័ន្ធ" },
            { href: "pages/notifications/index.html", key: "nav.notification", ico: "bell", badge: true, prefix: "pages/notifications/", nomenu: true },
            { href: "pages/settings/index.html", key: "nav.setting", ico: "gear", prefix: "pages/settings/", nomenu: true },
            u.role === "admin" && { href: "pages/admin/index.html", key: "shell.admin", fb: "Admin", ico: "shield", prefix: "pages/admin/" }
        ].filter(Boolean).map(it => (it.kids ? { ...it, kids: it.kids.filter(Boolean) } : it));
    }

    const isPinned = (u, href) => readPins(u).includes(href);
    function readPins(u) { try { const a = JSON.parse(localStorage.getItem(PIN_KEY + (u.username || "")) || "[]"); return Array.isArray(a) ? a.slice(0, FREQ_N) : []; } catch (e) { return []; } }
    function savePins(u, a) { try { localStorage.setItem(PIN_KEY + (u.username || ""), JSON.stringify(a.slice(0, FREQ_N))); } catch (e) { /* ignore */ } }
    function readVisits(u) {
        try { const a = JSON.parse(localStorage.getItem(FREQ_KEY + (u.username || "")) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
    }
    // every menu page (not Home, not the header ones) -> its item and icon
    function menuPages(u) {
        const m = new Map();
        menu(u).forEach(it => {
            if (it.sec || it.nomenu || it.href === "index.html") return;
            if (!it.kids) { if (it.href) m.set(it.href, { it, ico: it.ico }); return; }
            it.kids.forEach(k => { if (!k.hidden) m.set(k.href, { it: k, ico: it.ico }); });
        });
        return m;
    }
    function noteVisit(u) {
        if (!u.username || !menuPages(u).has(here)) return;
        const now = Date.now(), cut = now - FREQ_DAYS * 864e5;
        const a = readVisits(u).filter(v => v && v.t > cut);
        a.push({ p: here, t: now });
        try { localStorage.setItem(FREQ_KEY + u.username, JSON.stringify(a.slice(-FREQ_MAX))); } catch (e) { /* ignore */ }
    }
    // pinned first, then the most opened (latest visit breaks a tie)
    function frequent(u) {
        const pages = menuPages(u);
        const cut = Date.now() - FREQ_DAYS * 864e5;
        const score = new Map();
        readVisits(u).forEach(v => {
            if (!v || v.t <= cut || !pages.has(v.p)) return;
            const s = score.get(v.p) || { n: 0, t: 0 };
            s.n++; s.t = Math.max(s.t, v.t);
            score.set(v.p, s);
        });
        const pins = readPins(u).filter(h => pages.has(h));
        const auto = [...score.entries()].filter(([h]) => !pins.includes(h))
            .sort((a, b) => b[1].n - a[1].n || b[1].t - a[1].t).map(([h]) => h);
        return [...pins, ...auto].slice(0, FREQ_N).map(h => ({ href: h, pin: pins.includes(h), ...pages.get(h) }));
    }

    // the page shown: its menu entry (credit report pages a hub links to
    // from inside count as their group)
    const here = location.pathname.replace(/^\/CM_Pro\//, "");
    const isOn = it => it.href && (it.href === here || (it.match && it.match.includes(here)) || (it.prefix && here.startsWith(it.prefix)));
    const groupOf = it => it.kids && (it.kids.some(isOn) || here === it.hub || here.startsWith(it.hub.replace(/index\.html$/, "")));

    function unread(u) {
        try { return Number(localStorage.getItem("cm_unread_count:" + u.username)) || 0; } catch (e) { return 0; }
    }

    function khDate() {
        const lang = window.CMLanguage ? CMLanguage.get() : "km";
        const d = new Date();
        if (lang !== "km") return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        const KD = ["អាទិត្យ", "ចន្ទ", "អង្គារ", "ពុធ", "ព្រហស្បតិ៍", "សុក្រ", "សៅរ៍"];
        const KM = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];
        const kn = n => String(n).replace(/\d/g, x => "០១២៣៤៥៦៧៨៩"[x]);
        return `ថ្ងៃ${KD[d.getDay()]} ទី${kn(d.getDate())} ខែ${KM[d.getMonth()]} ឆ្នាំ${kn(d.getFullYear())}`;
    }

    // ---- the tabs: the pages opened lately; a click opens that page ----
    function readTabs() { try { const a = JSON.parse(localStorage.getItem(TABS_KEY) || "[]"); return Array.isArray(a) ? a.filter(t => t && t.p) : []; } catch (e) { return []; } }
    function saveTabs(a) { try { localStorage.setItem(TABS_KEY, JSON.stringify(a)); } catch (e) { /* ignore */ } }
    // a page's menu entry (and the icon of its group) — or null
    function entryOf(path, u) {
        for (const it of menu(u)) {
            if (it.sec) continue;
            if (!it.kids) { if (it.href === path || (it.match && it.match.includes(path))) return { it, ico: it.ico }; continue; }
            const k = it.kids.find(x => x.href === path);
            if (k) return { it: k, ico: it.ico };
            if (path === it.hub) return { it: { key: it.key }, ico: it.ico };
        }
        for (const it of menu(u)) if (it.prefix && path.startsWith(it.prefix)) return { it: null, ico: it.ico };
        for (const it of menu(u)) if (it.hub && path.startsWith(it.hub.replace(/index\.html$/, ""))) return { it: null, ico: it.ico };
        return null;
    }
    const pageTitle = () => {
        const el = document.querySelector(".topbar .topbar-title");
        return ((el && el.textContent) || document.title || "").replace(/\s+/g, " ").trim();
    };
    // Pages that share one tab: every Settings page (fingerprint, change
    // password, change PIN, …) opens inside the «ការកំណត់» tab (owner
    // 20/12/2026). The tab remembers the page last shown in it.
    const TAB_GROUPS = { "pages/settings/": "pages/settings/index.html" };
    const groupOfTab = p => { for (const g in TAB_GROUPS) if (p.startsWith(g)) return g; return p; };
    const tabHome = p => TAB_GROUPS[groupOfTab(p)] || p;
    const sameTab = (a, b) => groupOfTab(a) === groupOfTab(b);
    function noteThisPage() {
        if (here === "index.html" || here === "") return;
        let a = readTabs();
        // fold tabs saved before grouping into one
        const mine = a.filter(x => sameTab(x.p, here));
        if (mine.length > 1) a = a.filter(x => !sameTab(x.p, here) || x === mine[0]);
        let t = mine[0];
        if (t && t.p !== here) { t.p = here; t.t = ""; }
        if (!t) {
            t = { p: here };
            a.push(t);
            while (a.length > TABS_MAX) { const i = a.findIndex(x => !sameTab(x.p, here)); if (i < 0) break; a.splice(i, 1); }
        }
        t.q = location.search || "";
        const tt = pageTitle();
        if (tt) t.t = tt;
        saveTabs(a);
    }
    function renderTabs() {
        if (!tb) return;
        const u = user();
        const homeOn = here === "index.html" || here === "";
        const label = t => { const e = entryOf(tabHome(t.p), u); return (e && e.it && tr(e.it.key, e.it.fb || t.t)) || (t.p === here && pageTitle()) || t.t || t.p.split("/").pop(); };
        const ico = t => { const e = entryOf(tabHome(t.p), u); return (e && e.ico) || "chart"; };
        tb.innerHTML = `<a class="cm-sh-tab${homeOn ? " on" : ""}" href="${P}index.html" title="${esc(tr("nav.home"))}">${svg("home")}<span class="cm-sh-tx">${esc(tr("nav.home"))}</span></a>` +
            readTabs().map(t => {
                const on = sameTab(t.p, here), l = label(t);
                return `<a class="cm-sh-tab${on ? " on" : ""}" href="${P}${esc(t.p)}${esc(t.q || "")}" data-p="${esc(t.p)}" title="${esc(l)}"${on ? ' aria-current="page"' : ""}>${svg(ico(t))}<span class="cm-sh-tx">${esc(l)}</span><button type="button" class="cm-sh-tabx" aria-label="${esc(tr("shell.closeTab", "បិទ"))}">✕</button></a>`;
            }).join("");
        const cur = tb.querySelector(".cm-sh-tab.on");
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    function closeTab(p) {
        const a = readTabs(), i = a.findIndex(x => x.p === p);
        if (i < 0) return;
        a.splice(i, 1);
        saveTabs(a);
        if (!sameTab(p, here)) { renderTabs(); return; }
        // closing the page shown: open its neighbour (or the home page)
        const n = a[i] || a[i - 1];
        location.href = n ? P + n.p + (n.q || "") : P + "index.html";
    }

    let hd = null, sb = null, tb = null, ta = null, openSet = null;
    function readOpen() { try { return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || "[]")); } catch (e) { return new Set(); } }
    function saveOpen() { try { localStorage.setItem(OPEN_KEY, JSON.stringify([...openSet])); } catch (e) { /* ignore */ } }

    function renderSide() {
        const u = user();
        const n = unread(u);
        const link = (it, sub) => `<a data-href="${esc(it.href)}" class="cm-sh-it${sub ? " cm-sh-sub" : ""}${isOn(it) ? " on" : ""}" href="${P}${it.href}" title="${esc(tr(it.key, it.fb))}"${isOn(it) ? ' aria-current="page"' : ""}>${sub ? "" : svg(it.ico)}<span class="cm-sh-tx">${esc(tr(it.key, it.fb))}</span>${it.badge && n ? `<b class="cm-sh-bd">${n > 999 ? "+999" : n}</b>` : ""}</a>`;
        const fq = frequent(u);
        const fqHtml = fq.length ? `<div class="cm-sh-fq"><div class="cm-sh-fqh"><svg class="cm-sh-ic" viewBox="0 0 24 24" aria-hidden="true">${I.star}</svg><span>${esc(tr("shell.frequent", "ប្រើញឹកញាប់"))}</span></div>` +
            fq.map(f => { const on = f.href === here; return `<a class="cm-sh-it${on ? " on" : ""}" href="${P}${f.href}" data-href="${esc(f.href)}" title="${esc(tr(f.it.key, f.it.fb))}"${on ? ' aria-current="page"' : ""}>${svg(f.ico)}<span class="cm-sh-tx">${esc(tr(f.it.key, f.it.fb))}</span>${f.pin ? `<svg class="cm-sh-pin" viewBox="0 0 24 24" aria-label="${esc(tr("shell.pinned", "បានខ្ទាស់"))}">${I.pin}</svg>` : ""}</a>`; }).join("") + `</div>` : "";
        const html = menu(u).map(it => {
            if (it.href === "index.html") return link(it) + fqHtml;
            if (it.nomenu) return "";
            if (it.sec) return `<div class="cm-sh-sec"><span>${esc(tr(it.sec, it.fb))}</span></div>`;
            if (!it.kids) return link(it);
            const inGroup = groupOf(it);
            // groups stay closed until the user opens them with › (owner 20/12/2026)
            const open = openSet.has(it.id);
            return `<div class="cm-sh-grp${open ? " open" : ""}${inGroup ? " in" : ""}" data-grp="${it.id}">
                <button type="button" class="cm-sh-it cm-sh-gbtn" aria-expanded="${open}" title="${esc(tr(it.key))}">${svg(it.ico)}<span class="cm-sh-tx">${esc(tr(it.key))}</span>${svg("chev", "cm-sh-chev")}</button>
                <div class="cm-sh-kids">${it.kids.filter(k => !k.hidden || isOn(k)).map(k => link(k, true)).join("")}</div></div>`;
        }).join("");
        sb.querySelector(".cm-sh-menu").innerHTML = html;
        sb.querySelector(".cm-sh-q").placeholder = tr("shell.findMenu", "ស្វែងរកម៉ឺនុយ…");
        sb.querySelector(".cm-sh-foldbtn .cm-sh-tx").textContent = tr("shell.fold", "បង្រួមម៉ឺនុយ");
        filterMenu(sb.querySelector(".cm-sh-q").value);
    }

    // The user's photo (owner 19/12/2026): the on-device copy
    // (config/session.js) first, else the one the page's hidden title bar
    // loads (shared/topbar.js); the first letter of the name until then.
    function photoSrc() {
        let name = "";
        try { name = JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").username || ""; } catch (e) { name = ""; }
        let src = "";
        try { src = (name && localStorage.getItem("cm_user_photo_" + name)) || ""; } catch (e) { src = ""; }
        const tb = document.getElementById("topbarProfile");
        if (!src && tb && tb.complete && tb.naturalWidth && !/profile\.jpg$/.test(tb.src)) src = tb.src;
        return src;
    }
    function paintAvatar(u) {
        const av = hd.querySelector(".cm-sh-av");
        const src = photoSrc();
        const cur = av.querySelector("img");
        if (src) {
            if (!cur || cur.getAttribute("src") !== src) av.innerHTML = `<img src="${esc(src)}" alt="">`;
            av.classList.add("has-photo");
        } else {
            av.classList.remove("has-photo");
            av.textContent = (u.name || "?").trim().charAt(0).toUpperCase();
        }
        const tb = document.getElementById("topbarProfile");
        if (tb && !tb.dataset.shWatch) {
            tb.dataset.shWatch = "1";
            tb.addEventListener("load", () => paintAvatar(user()));
        }
    }

    function renderHead() {
        const u = user();
        const n = unread(u);
        const lang = window.CMLanguage ? CMLanguage.get() : "km";
        const langs = window.CMLanguage ? CMLanguage.list() : [];
        const cur = langs.find(l => l.id === lang) || {};
        hd.querySelector(".cm-sh-date").textContent = khDate();
        hd.querySelector(".cm-sh-bell").innerHTML = svg("bell") + (n ? `<b class="cm-sh-bd">${n > 999 ? "+999" : n}</b>` : "");
        hd.querySelector(".cm-sh-bell").title = tr("nav.notification");
        hd.querySelector(".cm-sh-uname").textContent = u.name || "-";
        paintAvatar(u);
        hd.querySelector(".cm-sh-lang").innerHTML = (cur.flagIcon ? `<img src="${cur.flagIcon}" alt="">` : "") + `<span>${esc(cur.id === "km" ? "ខ្មែរ" : "EN")}</span>`;
        hd.querySelector(".cm-sh-umenu").innerHTML = `
            <a href="${P}pages/settings/index.html">${svg("gear")}<span>${esc(tr("nav.setting"))}</span></a>
            <button type="button" data-sh="logout">${svg("logout")}<span>${esc(tr("shell.logout", "ចាកចេញ"))}</span></button>`;
    }

    function filterMenu(q) {
        q = String(q || "").trim().toLowerCase();
        sb.classList.toggle("cm-sh-finding", !!q);
        sb.querySelectorAll(".cm-sh-menu .cm-sh-it:not(.cm-sh-gbtn):not(.cm-sh-fq .cm-sh-it)").forEach(a => { a.hidden = !!q && !a.textContent.toLowerCase().includes(q); });
        sb.querySelectorAll(".cm-sh-grp").forEach(g => {
            const any = [...g.querySelectorAll(".cm-sh-kids .cm-sh-it")].some(a => !a.hidden);
            const self = g.querySelector(".cm-sh-gbtn").textContent.toLowerCase().includes(q);
            g.hidden = !!q && !any && !self;
            if (q && self) g.querySelectorAll(".cm-sh-kids .cm-sh-it").forEach(a => { a.hidden = false; });
        });
        sb.querySelectorAll(".cm-sh-sec, .cm-sh-fq").forEach(s => { s.hidden = !!q; });
    }

    function build() {
        hd = document.createElement("header");
        hd.className = "cm-sh-hd";
        hd.innerHTML = `
            <a class="cm-sh-brand" href="${P}index.html"><img src="${P}assets/images/icon-192.png" alt="CM Pro"><span class="cm-sh-app">CM_Pro<small data-sh-t="shell.tagline">ប្រព័ន្ធគ្រប់គ្រងឥណទាន</small></span></a>
            <div class="cm-sh-date"></div>
            <div class="cm-sh-right">
                <a class="cm-sh-bell" href="${P}pages/notifications/index.html"></a>
                <div class="cm-sh-userwrap"><button type="button" class="cm-sh-user" aria-haspopup="menu" aria-expanded="false"><span class="cm-sh-av"></span><span class="cm-sh-uname"></span>${svg("chev", "cm-sh-caret")}</button><div class="cm-sh-umenu" role="menu" hidden></div></div>
                <button type="button" class="cm-sh-lang" data-sh="lang"></button>
            </div>`;
        sb = document.createElement("nav");
        sb.className = "cm-sh-sb";
        sb.setAttribute("aria-label", "Menu");
        sb.innerHTML = `
            <div class="cm-sh-find">${svg("search")}<input class="cm-sh-q" type="search" autocomplete="off"></div>
            <div class="cm-sh-menu"></div>
            <button type="button" class="cm-sh-it cm-sh-foldbtn">${svg("fold")}<span class="cm-sh-tx"></span></button>`;
        tb = document.createElement("div");
        tb.className = "cm-sh-tabs";
        tb.setAttribute("role", "tablist");
        ta = document.createElement("div");
        ta.className = "cm-sh-tbact";
        document.body.prepend(ta);
        document.body.prepend(tb);
        document.body.prepend(sb);
        document.body.prepend(hd);
        tb.addEventListener("click", e => {
            const x = e.target.closest(".cm-sh-tabx");
            if (x) { e.preventDefault(); e.stopPropagation(); closeTab(x.closest(".cm-sh-tab").dataset.p); }
        });
        // middle click closes a tab, as in a browser
        tb.addEventListener("auxclick", e => {
            const t = e.target.closest(".cm-sh-tab[data-p]");
            if (t && e.button === 1) { e.preventDefault(); closeTab(t.dataset.p); }
        });
        // the page title is often filled in by the page after it loads
        window.addEventListener("load", () => setTimeout(() => { noteThisPage(); renderTabs(); }, 300));
        window.addEventListener("storage", e => { if (e.key === TABS_KEY) renderTabs(); });

        sb.addEventListener("click", e => {
            const g = e.target.closest(".cm-sh-gbtn");
            if (g) {
                if (document.documentElement.classList.contains("cm-shell-fold")) { setFold(false); }
                const box = g.parentElement, id = box.dataset.grp;
                const open = !box.classList.contains("open");
                box.classList.toggle("open", open);
                g.setAttribute("aria-expanded", String(open));
                if (open) openSet.add(id); else openSet.delete(id);
                saveOpen();
                return;
            }
            if (e.target.closest(".cm-sh-foldbtn")) setFold(!document.documentElement.classList.contains("cm-shell-fold"));
        });
        // right-click a page: pin it to «ប្រើញឹកញាប់» (or unpin it)
        const pop = document.createElement("div");
        pop.className = "cm-sh-pop";
        pop.hidden = true;
        document.body.appendChild(pop);
        const closePop = () => { pop.hidden = true; };
        sb.addEventListener("contextmenu", e => {
            const a = e.target.closest("a.cm-sh-it[data-href]");
            const u = user();
            if (!a || !menuPages(u).has(a.dataset.href)) return;
            e.preventDefault();
            const h = a.dataset.href, pinned = isPinned(u, h), full = !pinned && readPins(u).length >= FREQ_N;
            pop.innerHTML = full
                ? `<div class="cm-sh-popnote">${esc(tr("shell.pinFull", "អាចខ្ទាស់បានតែ 4 ទំព័រ។ សូមដកខ្ទាស់ទំព័រមួយសិន។"))}</div>`
                : `<button type="button" data-pin="${esc(h)}">${svg("pin")}<span>${esc(tr(pinned ? "shell.unpin" : "shell.pin", pinned ? "ដកចេញពីប្រើញឹកញាប់" : "ខ្ទាស់ទុកក្នុងប្រើញឹកញាប់"))}</span></button>`;
            pop.hidden = false;
            const r = pop.getBoundingClientRect();
            pop.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + "px";
            pop.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + "px";
        });
        pop.addEventListener("click", e => {
            const b = e.target.closest("[data-pin]");
            if (!b) return;
            const u = user(), h = b.dataset.pin, a = readPins(u);
            const i = a.indexOf(h);
            if (i >= 0) a.splice(i, 1); else a.push(h);
            savePins(u, a);
            closePop();
            renderSide();
        });
        document.addEventListener("click", e => { if (!pop.hidden && !e.target.closest(".cm-sh-pop")) closePop(); });
        document.addEventListener("keydown", e => { if (e.key === "Escape") closePop(); });
        sb.addEventListener("scroll", closePop, true);
        window.addEventListener("storage", e => { if (e.key && (e.key.startsWith(PIN_KEY) || e.key.startsWith(FREQ_KEY))) renderSide(); });
        sb.querySelector(".cm-sh-q").addEventListener("input", e => filterMenu(e.target.value));
        sb.querySelector(".cm-sh-q").addEventListener("keydown", e => {
            if (e.key === "Enter") { const a = [...sb.querySelectorAll(".cm-sh-menu a.cm-sh-it:not(.cm-sh-fq a)")].find(x => !x.hidden && x.offsetParent); if (a) location.href = a.href; }
            if (e.key === "Escape") { e.target.value = ""; filterMenu(""); }
        });
        hd.addEventListener("click", e => {
            const um = hd.querySelector(".cm-sh-umenu"), ub = hd.querySelector(".cm-sh-user");
            if (e.target.closest(".cm-sh-user")) { um.hidden = !um.hidden; ub.setAttribute("aria-expanded", String(!um.hidden)); return; }
            if (e.target.closest('[data-sh="logout"]')) { um.hidden = true; if (typeof window.logout === "function") window.logout(); else location.href = P + "login.html"; return; }
            if (e.target.closest('[data-sh="lang"]') && window.CMLanguage) { CMLanguage.set(CMLanguage.get() === "km" ? "en" : "km"); }
        });
        document.addEventListener("click", e => {
            if (!hd || e.target.closest(".cm-sh-userwrap")) return;
            const um = hd.querySelector(".cm-sh-umenu"); if (um && !um.hidden) { um.hidden = true; hd.querySelector(".cm-sh-user").setAttribute("aria-expanded", "false"); }
        });
        const paintText = () => { hd.querySelectorAll("[data-sh-t]").forEach(el => { el.textContent = tr(el.dataset.shT, el.textContent); }); renderHead(); renderSide(); noteThisPage(); renderTabs(); };
        window.addEventListener("cm-language-changed", () => setTimeout(paintText, 0));
        // the notifications count (kept on the device by page-transition.js)
        window.addEventListener("storage", e => { if (e.key && e.key.startsWith("cm_unread_count:")) { renderHead(); renderSide(); } });
        if (window.cmBadge && !cmBadge.__sh) {
            const set = cmBadge.set;
            cmBadge.set = function (c) { set.apply(this, arguments); if (hd) { renderHead(); renderSide(); } };
            cmBadge.__sh = true;
        }
        noteVisit(user());
        paintText();
    }

    function setFold(on) {
        document.documentElement.classList.toggle("cm-shell-fold", on);
        try { localStorage.setItem(FOLD_KEY, on ? "1" : "0"); } catch (e) { /* ignore */ }
        // pages size their tables from the window: tell them
        setTimeout(() => window.dispatchEvent(new Event("resize")), 220);
    }

    const wide = window.matchMedia ? matchMedia(WIDE) : { matches: false };
    function place() {
        const pc = !!wide.matches;
        const root = document.documentElement;
        if (pc && !hd) { openSet = readOpen(); build(); }
        root.classList.toggle("cm-shell", pc);
        let fold = false;
        try { fold = localStorage.getItem(FOLD_KEY) === "1"; } catch (e) { /* ignore */ }
        root.classList.toggle("cm-shell-fold", pc && fold);
        if (hd) { hd.hidden = !pc; sb.hidden = !pc; tb.hidden = !pc; }
        moveActs(pc);
    }

    // The page's title bar is hidden on computers (pc-shell.css): its
    // right side (the page's ⋮ / action button) goes to the end of the
    // tab strip, and back into the title bar on a phone-size window. The
    // element itself moves, so its id, class and handlers stay the same.
    let actsWatch = null;
    function moveActs(pc) {
        const right = document.querySelector(".topbar-right");
        if (!right) {
            if (!actsWatch && window.MutationObserver) {
                actsWatch = new MutationObserver(() => {
                    if (!document.querySelector(".topbar-right")) return;
                    actsWatch.disconnect();
                    moveActs(!!wide.matches);
                });
                actsWatch.observe(document.body, { childList: true, subtree: true });
            }
            return;
        }
        if (pc && ta && right.parentElement !== ta) ta.appendChild(right);
        else if (!pc && right.parentElement === ta) {
            const bar = document.querySelector(".topbar");
            if (bar) bar.appendChild(right);
        }
    }

    function start() {
        if (!document.body) return;
        place();
        if (wide.addEventListener) wide.addEventListener("change", () => { place(); window.dispatchEvent(new Event("resize")); });
    }
    window.CMShell = { place, isOn: () => document.documentElement.classList.contains("cm-shell") };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
