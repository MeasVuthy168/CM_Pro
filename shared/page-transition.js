// =========================
// PAGE TRANSITIONS (native-app style)
// Cross-document View Transitions: every same-origin navigation between
// CM_Pro pages animates instead of hard-cutting.
//   forward  → new page slides in from the right, old one drifts left
//   back     → current page slides out to the right, previous one returns
//   tab      → bottom-nav switch between the 3 root pages: content swaps
//              with a short fade and the gold active-tab indicator slides
//              over to the new tab
// Browsers without cross-document view transitions (or with "reduce
// motion" on) simply navigate as before.
//
// Loaded as a plain <script> in <head> on purpose: the opt-in style must
// exist on the old page when the navigation starts, and the pagereveal
// listener must be registered on the new page before its first frame.
// =========================


// =========================
// BOTTOM NAV AUTO-HIDE (phones)
// Scrolling the page (or a page-sized scroll box, e.g. a table) down
// slides the floating bottom nav away; scrolling up brings it back, and
// so does reaching the top. Pages with a fixed layout opt out with
// <body data-nav-static>. Pages that dock a status bar on the nav read
// window.cmNavSpace() (0 while hidden) and refit on "cm-navtoggle".
// =========================
(function () {
    var root = document.documentElement;
    var hidden = false, acc = 0;
    var last = new WeakMap(), okCache = new WeakMap();
    function navEl() { return document.querySelector(".bottom-nav"); }
    function restSpace() {
        var n = navEl(); if (!n) return 0;
        var cs = getComputedStyle(n);
        if (cs.display === "none" || cs.position !== "fixed") return 0;
        return Math.round((parseFloat(cs.bottom) || 0) + n.offsetHeight);
    }
    window.cmNavSpace = function () { return hidden ? 0 : restSpace(); };
    function set(h) {
        if (h === hidden) return;
        hidden = h; acc = 0;
        root.classList.toggle("cm-nav-hide", h);
        try { window.dispatchEvent(new Event("cm-navtoggle")); } catch (e) {}
    }
    window.cmNavShow = function () { set(false); };
    function pageLevel(el) {
        if (el === document.body || el === root || el === document.scrollingElement) return true;
        if (okCache.has(el)) return okCache.get(el);
        var ok = el.clientHeight >= window.innerHeight * 0.45;
        // boxes inside sheets, menus, popups, the chat (fixed) don't count
        for (var e = el; ok && e && e !== document.body; e = e.parentElement) {
            if (getComputedStyle(e).position === "fixed") ok = false;
        }
        okCache.set(el, ok);
        return ok;
    }
    document.addEventListener("scroll", function (ev) {
        if (root.classList.contains("cm-shell")) return;
        if (!document.body || document.body.hasAttribute("data-nav-static")) return;
        if (!navEl()) return;
        var el = ev.target === document ? (document.scrollingElement || root) : ev.target;
        if (!(el instanceof Element) || !pageLevel(el)) return;
        var top = el.scrollTop, max = el.scrollHeight - el.clientHeight;
        var prev = last.has(el) ? last.get(el) : top;
        last.set(el, top);
        if (top <= 0) { set(false); return; }
        if (top > max + 1) return;            // iOS bounce at the end
        var d = top - prev;
        if (!d) return;                        // sideways scroll
        if ((d > 0) !== (acc > 0)) acc = 0;
        acc += d;
        if (acc > 12 && top > 56) set(true);
        else if (acc < -12) set(false);
    }, { capture: true, passive: true });
    window.addEventListener("pageshow", function () { set(false); });
})();

(function () {

    // Phone full width: one shared stylesheet that gives every page the
    // Daily Arrear look on phones (4px side gutter). Rules are phone-only
    // inside the file, so PC is unaffected.
    try {
        if (!/\/login\.html$/.test(location.pathname) &&
            !document.getElementById("cmPhoneFullwidth")) {
            var pfw = document.createElement("link");
            pfw.id = "cmPhoneFullwidth";
            pfw.rel = "stylesheet";
            pfw.href = "/CM_Pro/assets/css/phone-fullwidth.css";
            (document.head || document.documentElement).appendChild(pfw);
        }
    } catch (err) {}

    var TAB_ROOTS = [
        "/CM_Pro/",
        "/CM_Pro/index.html",
        "/CM_Pro/pages/settings/index.html",
        "/CM_Pro/pages/notifications/index.html"
    ];

    function isTabRoot(url) {
        try {
            return TAB_ROOTS.indexOf(new URL(url, location.href).pathname) !== -1;
        } catch (e) {
            return false;
        }
    }

    var PC_MQ = "(hover:hover) and (pointer:fine) and (min-width:1024px)";
    function isPC() {
        try { return matchMedia(PC_MQ).matches; } catch (e) { return false; }
    }
    function calm() {
        try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
    }

    var css = [
        "@view-transition { navigation: auto; }",
        "@media (prefers-reduced-motion: reduce) {",
        "  ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none !important; }",
        "}",
        "@media (prefers-reduced-motion: no-preference) {",
        "  ::view-transition-group(root) { animation-duration: 300ms; animation-timing-function: cubic-bezier(.2,.8,.2,1); }",
        // forward (default)
        "  ::view-transition-old(root) { animation: 300ms cubic-bezier(.2,.8,.2,1) both cmPtOutLeft; }",
        "  ::view-transition-new(root) { animation: 300ms cubic-bezier(.2,.8,.2,1) both cmPtInRight; box-shadow: -8px 0 24px rgba(0,0,0,.18); }",
        // back
        "  html:active-view-transition-type(back)::view-transition-old(root) { animation: 280ms cubic-bezier(.2,.8,.2,1) both cmPtOutRight; z-index: 2; box-shadow: -8px 0 24px rgba(0,0,0,.18); }",
        "  html:active-view-transition-type(back)::view-transition-new(root) { animation: 280ms cubic-bezier(.2,.8,.2,1) both cmPtInLeft; z-index: 1; box-shadow: none; }",
        // tab switch
        "  html:active-view-transition-type(tab)::view-transition-old(root) { animation: 140ms ease both cmPtFadeOut; }",
        "  html:active-view-transition-type(tab)::view-transition-new(root) { animation: 140ms ease both cmPtFadeIn; box-shadow: none; }",
        // plus-lighter: pixels that are the same on both pages (the
        // bottom bar, the header background) stay fully solid through
        // the crossfade instead of dipping — only what changed fades.
        "  html:active-view-transition-type(tab)::view-transition-image-pair(root) { isolation: isolate; }",
        "  html:active-view-transition-type(tab)::view-transition-old(root), html:active-view-transition-type(tab)::view-transition-new(root) { mix-blend-mode: plus-lighter; }",
        // the active-tab indicator is its own layer and glides to its
        // new spot. (The bottom bar itself must NOT get a
        // view-transition-name: pages re-render it from their loader
        // mid-transition, and Chrome then cuts the whole transition.)
        "  ::view-transition-group(cm-tabind) { animation-duration: 380ms; animation-timing-function: cubic-bezier(.3,1.25,.5,1); }",
        "  ::view-transition-old(cm-tabind), ::view-transition-new(cm-tabind) { animation: none; }",
        "  ::view-transition-old(cm-tabind) { opacity: 0; }",
        "}",
        // ----- PC (mouse, wide screen): calm desktop navigation -----
        // The header, sidebar and tab bar are the same on both pages, so
        // the whole frame only crossfades (plus-lighter keeps identical
        // pixels solid — the shell never moves). The page content itself
        // then lifts in (forward) or eases in from the left (back) via
        // html.cm-pc-fwd / html.cm-pc-back below.
        "@media (hover:hover) and (pointer:fine) and (min-width:1024px) and (prefers-reduced-motion: no-preference) {",
        "  ::view-transition-image-pair(root), html:active-view-transition-type(back)::view-transition-image-pair(root) { isolation: isolate; }",
        "  ::view-transition-old(root), html:active-view-transition-type(back)::view-transition-old(root) { animation: 180ms ease both cmPtFadeOut; mix-blend-mode: plus-lighter; box-shadow: none; z-index: auto; }",
        "  ::view-transition-new(root), html:active-view-transition-type(back)::view-transition-new(root) { animation: 180ms ease both cmPtFadeIn; mix-blend-mode: plus-lighter; box-shadow: none; z-index: auto; }",
        "  html:active-view-transition-type(tab)::view-transition-old(root) { animation-duration: 120ms; }",
        "  html:active-view-transition-type(tab)::view-transition-new(root) { animation-duration: 120ms; }",
        "  html.cm-pc-fwd body > :not(.cm-sh-hd, .cm-sh-sb, .cm-sh-tabs, .cm-sh-tbact, .cm-sh-pop, #cmNavBar, #cmTabInd, .cm-pc-glide) { animation: cmPcLift 200ms cubic-bezier(.2,.8,.2,1) both; }",
        "  html.cm-pc-back body > :not(.cm-sh-hd, .cm-sh-sb, .cm-sh-tabs, .cm-sh-tbact, .cm-sh-pop, #cmNavBar, #cmTabInd, .cm-pc-glide) { animation: cmPcBack 200ms cubic-bezier(.2,.8,.2,1) both; }",
        "  .cm-pc-glide { position: fixed; z-index: 1450; background: #FFD700; box-shadow: 0 0 8px rgba(255,215,0,.5); pointer-events: none; transition: transform 260ms cubic-bezier(.3,1.15,.5,1), width 260ms cubic-bezier(.3,1.15,.5,1), height 260ms cubic-bezier(.3,1.15,.5,1), opacity 140ms ease; }",
        "  html.cm-pc-gliding .cm-sh-it.on { border-left-color: transparent; }",
        "  html.cm-pc-gliding .cm-sh-tab.on { box-shadow: 0 -1px 0 rgba(0,0,0,.04); }",
        "}",
        "@keyframes cmPcLift { from { opacity: 0; translate: 0 6px; } to { opacity: 1; translate: none; } }",
        "@keyframes cmPcBack { from { opacity: 0; translate: -8px 0; } to { opacity: 1; translate: none; } }",
        
        "#cmTabInd { position: fixed; z-index: 1000; height: 3px; width: 44px; border-radius: 0 0 4px 4px; background: #FFD700; box-shadow: 0 0 10px 1px rgba(255,215,0,.55); pointer-events: none; display: none; view-transition-name: cm-tabind; }",
        "@keyframes cmPtInRight { from { transform: translateX(100%); } to { transform: none; } }",
        "@keyframes cmPtOutLeft { from { transform: none; filter: none; } to { transform: translateX(-28%); filter: brightness(.82); } }",
        "@keyframes cmPtOutRight { from { transform: none; } to { transform: translateX(100%); } }",
        "@keyframes cmPtInLeft { from { transform: translateX(-28%); filter: brightness(.82); } to { transform: none; filter: none; } }",
        "@keyframes cmPtFadeOut { from { opacity: 1; } to { opacity: 0; } }",
        "@keyframes cmPtFadeIn { from { opacity: 0; } to { opacity: 1; } }",
        // First-paint calm: no CSS transitions while the page is still
        // filling itself in (switches sliding from off to on, colors
        // fading) — those read as jank inside the slide/fade.
        "html.cm-pt-init *, html.cm-pt-init *::before, html.cm-pt-init *::after { transition: none !important; }",
        // Press feedback on anything tappable. :where() has no
        // specificity, so a component's own :active style still wins.
        "@media not all and (hover:hover) and (pointer:fine) and (min-width:1024px) { :where(a[href], button, [role=button], .bottom-nav-item):active { opacity: .7; } }",
        // PC: a mouse press darkens slightly instead of going see-through.
        "@media (hover:hover) and (pointer:fine) and (min-width:1024px) { :where(a[href], button, [role=button]):active { filter: brightness(.94); } }",
        // Thin loading bar, shown only when a page change is slow.
        "#cmNavBar { position: fixed; z-index: 2147483000; top: env(safe-area-inset-top, 0px); left: 0; height: 3px; width: 0; background: #FFD700; box-shadow: 0 0 8px rgba(255,215,0,.6); border-radius: 0 3px 3px 0; pointer-events: none; opacity: 0; }",
        "#cmNavBar.on { opacity: 1; width: 85%; transition: width 4s cubic-bezier(.1,.7,.2,1), opacity .15s; }"
    ].join("\n");

    var style = document.createElement("style");
    style.id = "cmPageTransition";
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);

    // ----- first-paint calm (see the style above) -----
    var root = document.documentElement;
    root.classList.add("cm-pt-init");
    function endInit() { root.classList.remove("cm-pt-init"); }
    window.addEventListener("load", function () { setTimeout(endInit, 350); });
    setTimeout(endInit, 2500);

    // ----- instant header / bottom bar -----
    // Most pages fetch components/topbar.html + bottomnav.html after the
    // page has already painted, so the new page slid in without its
    // header and the header popped in afterwards. Each page leaves a
    // copy of its own rendered header/bottom bar in sessionStorage when
    // navigated away from; the next visit to that same page puts the
    // copy in place the moment the empty container is parsed. The
    // page's own loader then replaces it with the live version (same
    // markup, plus its click handlers) as before.
    var SNAP_KEY = "cm_pt_snap:" + location.pathname;
    var IDS = ["topbar-container", "bottomnav-container"];
    var GENERIC_KEY = "cm_pt_snap_any:";

    function photoSrc() {
        try {
            var u = JSON.parse(localStorage.getItem("loggedInUser") || "{}").username;
            return (u && localStorage.getItem("cm_user_photo_" + u)) || "/CM_Pro/assets/images/profile.jpg";
        } catch (e) {
            return "/CM_Pro/assets/images/profile.jpg";
        }
    }

    function saveSnap() {
        try {
            var snap = {};
            IDS.forEach(function (id) {
                var el = document.getElementById(id);
                if (el && el.innerHTML.trim()) snap[id] = el.innerHTML;
            });
            if (snap[IDS[0]] || snap[IDS[1]]) sessionStorage.setItem(SNAP_KEY, JSON.stringify(snap));

            // Generic fallbacks for a page visited for the first time:
            // any sub-page header (back arrow shown) and any bottom bar.
            var back = document.getElementById("topbarBackBtn");
            if (snap[IDS[0]] && back && back.style.display !== "none") {
                sessionStorage.setItem(GENERIC_KEY + "top", snap[IDS[0]]);
            }
            if (snap[IDS[1]]) sessionStorage.setItem(GENERIC_KEY + "nav", snap[IDS[1]]);
        } catch (e) {}
    }
    window.addEventListener("pageswap", saveSnap);
    window.addEventListener("pagehide", saveSnap);

    var snap = null;
    try { snap = JSON.parse(sessionStorage.getItem(SNAP_KEY) || "null"); } catch (e) {}

    // First visit to this page: borrow a sub-page header with its title
    // blanked (the page's own loader writes the real one moments later)
    // and a bottom bar with no tab highlighted. Root/tab pages have
    // their own distinct headers, so they only use their own copy.
    if (!snap) {
        try {
            var gTop = isTabRoot(location.href) ? null : sessionStorage.getItem(GENERIC_KEY + "top");
            var gNav = sessionStorage.getItem(GENERIC_KEY + "nav");
            if (gTop || gNav) {
                snap = {};
                if (gTop) snap[IDS[0]] = gTop.replace(/<([a-z]+)([^>]*id="topbarTitle"[^>]*)>[\s\S]*?<\/\1>/, function (m, tag, attrs) {
                    return "<" + tag + attrs.replace(/\sdata-i18n="[^"]*"/, "") + "></" + tag + ">";
                });
                if (gNav) snap[IDS[1]] = gNav.replace(/\bactive\b/g, "");
            }
        } catch (e) {}
    }

    // ----- bottom bar highlight -----
    // A gold bar on the top edge of the active tab. It lives outside the
    // bottom bar (its own fixed element, #cmTabInd) because most pages
    // re-render the bar from their own loader while the transition is
    // still running — an indicator inside it would be swapped out
    // mid-slide and jump. With its own view-transition-name it glides
    // from the old tab's position to the new one between pages.
    var tabInd = null;

    function placeTabInd() {
        var nav = document.querySelector(".bottom-nav");
        var item = nav && nav.querySelector(".bottom-nav-item.active");
        if (!item) {
            if (tabInd) tabInd.style.display = "none";
            return;
        }
        if (!tabInd) {
            tabInd = document.createElement("div");
            tabInd.id = "cmTabInd";
            tabInd.setAttribute("aria-hidden", "true");
            (document.body || root).appendChild(tabInd);
        }
        var r = item.getBoundingClientRect();
        var n = nav.getBoundingClientRect();
        if (!r.width) return;
        tabInd.style.left = Math.round(r.left + r.width / 2 - 22) + "px";
        tabInd.style.top = Math.round(n.top) + "px";
        tabInd.style.display = "block";
    }

    // A root page's own tab is highlighted in the copy straight away, so
    // the indicator is already in place for the transition's new frame.
    function markActiveTab(container) {
        if (!isTabRoot(location.href)) return;
        var here = new URL(location.href).pathname;
        if (here === "/CM_Pro/") here = "/CM_Pro/index.html";
        var links = container.querySelectorAll(".bottom-nav-item");
        for (var i = 0; i < links.length; i++) {
            var path = "";
            try { path = new URL(links[i].getAttribute("href"), location.href).pathname; } catch (e) {}
            links[i].classList.toggle("active", path === here);
        }
    }

    // ----- notification badge -----
    // The last unread count is kept per user, and painted the moment a
    // bottom bar appears — every page's bar arrives with the badge
    // hidden, and the notifications page used to get its count before
    // its bar existed, so the badge never showed there. cmBadge.set()
    // is called wherever a fresh count arrives.
    function badgeKey() {
        try {
            var u = JSON.parse(localStorage.getItem("loggedInUser") || "{}").username;
            return u ? "cm_unread_count:" + u : null;
        } catch (e) {
            return null;
        }
    }

    function paintBadge() {
        var key = badgeKey();
        var raw = key ? localStorage.getItem(key) : null;
        if (raw === null) return;
        var n = Number(raw) || 0;
        var text = n > 999 ? "+999" : String(n);   // owner 20/12/2026: 100…999 in full
        var els = document.querySelectorAll("#notificationBadge");
        for (var i = 0; i < els.length; i++) {
            var el = els[i];
            var display = n > 0 ? "flex" : "none";
            // Only touch what differs: this runs from the observer below.
            if (el.style.display !== display) el.style.display = display;
            if (n > 0 && el.textContent.trim() !== text) el.textContent = text;
        }
    }

    window.cmBadge = {
        set: function (count) {
            var key = badgeKey();
            try { if (key) localStorage.setItem(key, String(Number(count) || 0)); } catch (e) {}
            paintBadge();
        }
    };

    if (window.MutationObserver) {
        // The bar (and which tab is active) is set by each page's own
        // loader; follow it whenever it is (re)rendered.
        new MutationObserver(function (list) {
            for (var i = 0; i < list.length; i++) {
                var t = list[i].target;
                if (t.id === "bottomnav-container" || (t.closest && t.closest(".bottom-nav"))) {
                    placeTabInd();
                    paintBadge();
                    return;
                }
            }
        }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    }
    window.addEventListener("pageshow", paintBadge);
    window.addEventListener("resize", placeTabInd);
    window.addEventListener("load", placeTabInd);
    window.addEventListener("pageshow", placeTabInd);

    if (snap && window.MutationObserver) {
        var pending = IDS.filter(function (id) { return snap[id]; });
        var fill = function (el) {
            if (el.innerHTML.trim()) return;
            // blob: photo URLs die with the page that made them.
            el.innerHTML = snap[el.id].replace(/src="blob:[^"]*"/g, 'src="' + photoSrc() + '"');
            // The copy also holds what the page moved into its header (a
            // "⋮" menu and its buttons). Those ids belong to the page's own
            // elements, still further down: left on the copy, the page's
            // scripts wired their clicks to it, and the live header that
            // replaces the copy got a dead menu. Only the bars' own ids stay.
            var ids = el.querySelectorAll("[id]");
            for (var i = 0; i < ids.length; i++) {
                if (!/^(topbar|notificationBadge)/.test(ids[i].id)) ids[i].removeAttribute("id");
            }
            if (el.id === IDS[1]) {
                markActiveTab(el);
                placeTabInd();
            }
        };
        var mo = new MutationObserver(function () {
            pending = pending.filter(function (id) {
                var el = document.getElementById(id);
                if (!el) return true;
                fill(el);
                return false;
            });
            if (!pending.length) mo.disconnect();
        });
        mo.observe(root, { childList: true, subtree: true });
        document.addEventListener("DOMContentLoaded", function () { mo.disconnect(); });
    }

    // ----- back navigation -----
    // cmNav.goBack(): the browser's back when the previous page is one
    // of ours; otherwise (opened from a notification, a cold PWA launch,
    // a reload) the page's parent, so Back never does nothing.
    // cmNav.back(url): open a page *as* going back — it slides in from
    // the left like a real history back, not as a forward step.
    var BACK_KEY = "cm_pt_back";

    function parentOf(path) {
        var m = path.match(/^\/CM_Pro\/pages\/([^/]+)\/([^/]*)$/);
        if (m && m[2] && m[2] !== "index.html" &&
            ["settings", "notifications", "creditreport", "masterdata"].indexOf(m[1]) !== -1) {
            return "/CM_Pro/pages/" + m[1] + "/index.html";
        }
        return "/CM_Pro/index.html";
    }

    function cameFromApp() {
        try {
            var act = window.navigation && navigation.activation;
            if (window.navigation && "canGoBack" in navigation && !navigation.canGoBack) return false;
            var ref = (act && act.from && act.from.url) || document.referrer;
            var refUrl = ref ? new URL(ref) : null;
            return history.length > 1 && !!refUrl && refUrl.origin === location.origin &&
                refUrl.pathname.indexOf("/CM_Pro/") === 0 && !/\/login\.html$/.test(refUrl.pathname);
        } catch (e) {
            return false;
        }
    }

    window.cmNav = {
        back: function (url) {
            try {
                var to = new URL(url, location.href).pathname;
                sessionStorage.setItem(BACK_KEY, JSON.stringify({ to: to, at: Date.now() }));
            } catch (e) {}
            location.href = url;
        },
        goBack: function (fallback) {
            if (cameFromApp()) return history.back();
            window.cmNav.back(fallback || parentOf(location.pathname));
        }
    };

    function markedBack() {
        try {
            var m = JSON.parse(sessionStorage.getItem(BACK_KEY) || "null");
            sessionStorage.removeItem(BACK_KEY);
            return !!m && m.to === location.pathname && Date.now() - m.at < 15000;
        } catch (e) {
            return false;
        }
    }
    var arrivedBack = markedBack();

    // ----- page changes: tab re-tap, double-tap guard, loading bar -----
    // Tapping the page you're already on (e.g. the active bottom tab)
    // scrolls to the top instead of reloading it. A second tap while a
    // page change is under way is ignored (it used to start a second
    // navigation). A slow change shows a thin gold bar along the top.
    var NAV_GUARD_MS = 4000;
    var navStartedAt = 0;
    var navBar = null;
    var navBarTimer = null;

    function samePage(url) {
        var a = url.pathname === "/CM_Pro/" ? "/CM_Pro/index.html" : url.pathname;
        var b = location.pathname === "/CM_Pro/" ? "/CM_Pro/index.html" : location.pathname;
        return a === b && url.search === location.search;
    }

    function startNavBar() {
        clearTimeout(navBarTimer);
        navBarTimer = setTimeout(function () {
            if (!navBar) {
                navBar = document.createElement("div");
                navBar.id = "cmNavBar";
                navBar.setAttribute("aria-hidden", "true");
                (document.body || root).appendChild(navBar);
            }
            navBar.getBoundingClientRect(); // start the width transition from 0
            navBar.classList.add("on");
        }, 250);
    }

    function resetNav() {
        navStartedAt = 0;
        clearTimeout(navBarTimer);
        if (navBar) navBar.classList.remove("on");
    }

    document.addEventListener("click", function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var a = e.target.closest && e.target.closest("a[href]");
        if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
        var url;
        try { url = new URL(a.href, location.href); } catch (err) { return; }
        if (url.origin !== location.origin || url.pathname.indexOf("/CM_Pro/") !== 0) return;

        if (samePage(url)) {
            if (url.hash) return;
            e.preventDefault();
            // Some pages scroll <body> rather than the window.
            [document.scrollingElement, document.body].forEach(function (el) {
                if (el && el.scrollTop > 0) el.scrollTo({ top: 0, behavior: "smooth" });
            });
            window.scrollTo({ top: 0, behavior: "smooth" });
            return;
        }
        if (navStartedAt && Date.now() - navStartedAt < NAV_GUARD_MS) {
            e.preventDefault();
            return;
        }
        // Decided after every other click handler has run: one that
        // cancels the link (opens a modal instead) isn't a page change.
        setTimeout(function () {
            if (e.defaultPrevented) return;
            navStartedAt = Date.now();
            startNavBar();
            // A navigation that never happens (offline) frees the guard.
            setTimeout(function () { if (navStartedAt && Date.now() - navStartedAt >= NAV_GUARD_MS) resetNav(); }, NAV_GUARD_MS + 50);
        }, 0);
    });

    // Page changes started from script (location.href = …) get the
    // loading bar too where the Navigation API exists (Chrome/Android).
    if (window.navigation && navigation.addEventListener) {
        navigation.addEventListener("navigate", function (e) {
            if (e.hashChange || e.downloadRequest || e.navigationType === "reload") return;
            try {
                if (new URL(e.destination.url).origin !== location.origin) return;
            } catch (err) { return; }
            startNavBar();
        });
    }

    // Coming back from the back/forward cache: the old page is shown
    // again as it was, so drop its loading bar and guard.
    window.addEventListener("pageshow", function (e) { if (e.persisted) resetNav(); });

    // ----- prepare the next page on touch (Chrome / Android) -----
    // Speculation Rules: the moment a finger presses an in-app link,
    // Chrome starts loading and running that page in the background, so
    // it's ready (or nearly) when the tap ends. "conservative" waits for
    // the press itself, so pages nobody opens are never loaded. Pages
    // that change something just by opening (Notification detail marks
    // it read), login and admin are left out. Safari ignores this.
    try {
        if (HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules")) {
            var rules = document.createElement("script");
            rules.type = "speculationrules";
            rules.textContent = JSON.stringify({
                prerender: [{
                    where: { and: [
                        { href_matches: "/CM_Pro/*" },
                        { not: { href_matches: "/CM_Pro/login.html" } },
                        { not: { href_matches: "/CM_Pro/pages/notifications/detail.html" } },
                        { not: { href_matches: "/CM_Pro/pages/notifications/detail.html?*" } },
                        { not: { href_matches: "/CM_Pro/pages/admin/*" } },
                        { not: { selector_matches: "[data-no-prerender]" } }
                    ] },
                    // PC: start on mouse hover (~200ms), so the page is
                    // usually ready by the click. Phones: on press.
                    eagerness: isPC() ? "moderate" : "conservative"
                }]
            });
            (document.head || root).appendChild(rules);
        }
    } catch (e) {}

    // ----- BroadcastChannel that keeps Back instant -----
    // An open BroadcastChannel can keep a page out of the browser's
    // back/forward cache, so Back reloads it from scratch. cmChannel()
    // closes it while the page is cached and opens it again on return.
    window.cmChannel = function (name, onMessage) {
        var ch = null;
        function open() {
            if (ch || !("BroadcastChannel" in window)) return;
            ch = new BroadcastChannel(name);
            ch.onmessage = onMessage;
        }
        open();
        window.addEventListener("pagehide", function (e) {
            if (e.persisted && ch) { ch.close(); ch = null; }
        });
        window.addEventListener("pageshow", function (e) { if (e.persisted) open(); });
        return {
            postMessage: function (msg) { if (ch) ch.postMessage(msg); }
        };
    };

    // Which way did we arrive? Navigation API where available (Chrome/
    // Android); otherwise the classic navigation timing type (Safari).
    function directionOf(e) {

        var fromUrl = document.referrer;
        var isTraverseBack = false;
        var navType = "";

        try {
            var act = window.navigation && navigation.activation;
            if (act) {
                navType = act.navigationType;
                if (act.from && act.from.url) fromUrl = act.from.url;
                isTraverseBack = navType === "traverse" &&
                    act.from && act.entry && act.entry.index < act.from.index;
            } else {
                var nt = performance.getEntriesByType("navigation")[0];
                navType = nt ? nt.type : "";
                isTraverseBack = navType === "back_forward";
            }
        } catch (err) {}

        if (navType === "reload") return null;

        var fromTab = fromUrl ? isTabRoot(fromUrl) : false;
        var toTab = isTabRoot(location.href);

        if (fromTab && toTab) return "tab";
        if (isTraverseBack || arrivedBack) return "back";
        // Leaving a sub-page for one of the root pages (e.g. Save in
        // Manage PIN → Settings) reads as going back up, not forward.
        if (toTab && !fromTab) return "back";
        return "forward";
    }

    window.addEventListener("pagereveal", function (e) {
        if (!e.viewTransition) return;
        var dir = directionOf(e);
        if (!dir) {
            e.viewTransition.skipTransition();
            return;
        }
        try { e.viewTransition.types.add(dir); } catch (err) {}
        if (isPC() && !calm()) pcArrive(dir);
    });

    // ----- PC: content lift + gliding gold indicator -----
    // Where the active sidebar item / tab were on the page being left.
    var GLIDE_KEY = "cm_pt_glide";
    function rectOf(sel) {
        var el = document.querySelector(sel);
        if (!el) return null;
        var r = el.getBoundingClientRect();
        return r.width && r.height ? { l: r.left, t: r.top, w: r.width, h: r.height } : null;
    }
    function saveGlide() {
        if (!isPC()) return;
        try {
            sessionStorage.setItem(GLIDE_KEY, JSON.stringify({
                it: rectOf(".cm-sh-it.on"), tab: rectOf(".cm-sh-tab.on")
            }));
        } catch (e) {}
    }
    window.addEventListener("pageswap", saveGlide);
    window.addEventListener("pagehide", saveGlide);

    function pcArrive(dir) {
        var cls = dir === "back" ? "cm-pc-back" : dir === "forward" ? "cm-pc-fwd" : null;
        if (cls) {
            root.classList.add(cls);
            setTimeout(function () { root.classList.remove(cls); }, 450);
        }
        var from = null;
        try { from = JSON.parse(sessionStorage.getItem(GLIDE_KEY) || "null"); } catch (e) {}
        try { sessionStorage.removeItem(GLIDE_KEY); } catch (e) {}
        if (!from || (!from.it && !from.tab)) return;
        // The shell is built a frame or two after the page appears.
        var tries = 0;
        (function wait() {
            var it = rectOf(".cm-sh-it.on"), tab = rectOf(".cm-sh-tab.on");
            if (!it && !tab && ++tries < 60) return requestAnimationFrame(wait);
            var bars = [];
            // sidebar: 3px bar on the left edge of the item
            if (from.it && it && (from.it.t !== it.t || from.it.l !== it.l)) {
                bars.push(glideBar({ l: from.it.l, t: from.it.t, w: 3, h: from.it.h }, { l: it.l, t: it.t, w: 3, h: it.h }));
            }
            // tab bar: 2px line on the top edge of the tab
            if (from.tab && tab && (from.tab.l !== tab.l || from.tab.w !== tab.w)) {
                bars.push(glideBar({ l: from.tab.l, t: from.tab.t, w: from.tab.w, h: 2 }, { l: tab.l, t: tab.t, w: tab.w, h: 2 }));
            }
            if (!bars.length) return;
            root.classList.add("cm-pc-gliding");
            setTimeout(function () {
                root.classList.remove("cm-pc-gliding");
                bars.forEach(function (b) { b.style.opacity = "0"; });
            }, 280);
            setTimeout(function () { bars.forEach(function (b) { b.remove(); }); }, 450);
        })();
    }
    function glideBar(a, b) {
        var el = document.createElement("div");
        el.className = "cm-pc-glide";
        el.setAttribute("aria-hidden", "true");
        el.style.cssText = "left:0;top:0;width:" + a.w + "px;height:" + a.h + "px;transform:translate(" + a.l + "px," + a.t + "px)";
        document.body.appendChild(el);
        el.getBoundingClientRect();
        el.style.width = b.w + "px";
        el.style.height = b.h + "px";
        el.style.transform = "translate(" + b.l + "px," + b.t + "px)";
        return el;
    }

})();
