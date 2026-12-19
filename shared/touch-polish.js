// shared/touch-polish.js
//
// =========================================================
// VIEW AS PC (owner 19/12/2026) — Admin › «បង្ហាញជា PC» saves
// localStorage cm_view_pc = "1366" | "1600" | "1920" on this device.
// While it is set, a phone shows the computer layout:
//  · the viewport becomes that many px wide (zoomed out, pinch works);
//  · "is this a computer?" — (hover:hover) / (pointer:fine) in
//    matchMedia() and in the CSS @media rules — answers yes.
// Runs first, in <head>, so every page's own check sees it. Nothing
// changes on a real computer or when the key is not set.
// =========================================================
(function () {
    let w = 0;
    try { w = parseInt(localStorage.getItem("cm_view_pc") || "", 10) || 0; } catch (e) { w = 0; }
    if (w < 1024 || w > 2560) return;
    const real = window.matchMedia && window.matchMedia("(hover:hover) and (pointer:fine)").matches;
    if (real) return;   // a computer already
    window.CM_VIEW_PC = w;
    document.documentElement.classList.add("cm-view-pc");
    const vp = document.querySelector('meta[name="viewport"]');
    if (vp) vp.setAttribute("content", `width=${w}`);
    // the touch-only tests turn false, the mouse ones true
    const fix = q => String(q)
        .replace(/\(\s*(hover\s*:\s*hover|pointer\s*:\s*fine|any-hover\s*:\s*hover|any-pointer\s*:\s*fine)\s*\)/gi, "(min-width:0px)")
        .replace(/\(\s*(hover\s*:\s*none|pointer\s*:\s*coarse|any-hover\s*:\s*none|any-pointer\s*:\s*coarse)\s*\)/gi, "(max-width:0px)");
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => mm(fix(q));
    const touched = /hover|pointer/i;
    const fixSheet = sh => {
        let rules;
        try { rules = sh.cssRules; } catch (e) { return; }   // another origin
        if (!rules) return;
        for (const r of rules) {
            if (r.media && r.conditionText !== undefined && touched.test(r.media.mediaText)) {
                const t = fix(r.media.mediaText);
                if (t !== r.media.mediaText) { try { r.media.mediaText = t; } catch (e) { /* keep */ } }
            }
            if (r.cssRules) fixSheet(r);
            if (r.styleSheet) fixSheet(r.styleSheet);   // @import
        }
    };
    const done = new WeakSet();
    const fixAll = () => {
        for (const sh of document.styleSheets) {
            if (done.has(sh)) continue;
            try { if (!sh.cssRules) continue; } catch (e) { continue; }
            done.add(sh); fixSheet(sh);
        }
    };
    // stylesheets arrive while the page loads, and later (pc-shell.css)
    new MutationObserver(ms => {
        ms.forEach(m => m.addedNodes.forEach(n => {
            if (n.nodeName === "LINK") n.addEventListener("load", fixAll);
            if (n.nodeName === "STYLE") fixAll();
        }));
        fixAll();
    }).observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("DOMContentLoaded", fixAll);
    window.addEventListener("load", fixAll);
    fixAll();
})();

// Makes the PWA feel like a native app instead of a web page on
// mobile: no long-press "peek" context menu (Copy link address /
// Open in Chrome browser / Copy image / Download image) on links,
// buttons, cards, or images.
//
// The CSS side of this (assets/css/base.css: -webkit-touch-callout,
// -webkit-tap-highlight-color) handles iOS Safari's own long-press
// callout bubble. It does NOT stop Android Chrome's link/image
// "peek" menu — that one is only suppressed by preventing the
// browser's own `contextmenu` event, which is what this does. Scoped
// to just links/images/buttons (not the whole document) so normal
// text selection elsewhere — e.g. copying a loan number out of a
// table cell — still works.
//
// This does NOT touch click/tap navigation at all: `contextmenu` is
// a separate event from `click`, so preventing it here has no effect
// on normal taps, button presses, or page navigation.

document.addEventListener("contextmenu", (e) => {
    if (e.target.closest("a, img, button")) {
        e.preventDefault();
    }
});

// =========================================================
// HAPTIC TAP (20/11/2026) — the dashboard's 9 cards, the bottom bar
// (Home / Settings / Notifications), the PIN keypads, and anything
// marked data-haptic (Work to complete's Save / Submit / ‹ ›).
//
//   Android: navigator.vibrate(15).
//   iPhone:  there is no Vibration API, and a switch clicked from code
//            no longer buzzes on newer iOS (owner's iOS 27: haptic-test
//            methods 1 and 3 buzzed, 2 and 4 didn't). A REAL tap on a
//            native switch does — so each of these carries an invisible
//            <input type="checkbox" switch> over its face. The finger
//            lands on it and iOS plays its haptic; the tap still reaches
//            the button (its handlers run), and a link is followed by
//            code (a tap on a form control inside a link isn't).
// =========================================================
(function () {
    // + the PIN keypads: login (.pin-key) and the lock screen on resume
    // (config/session.js .cm-lock-key, its backspace and fingerprint).
    const SEL = ".dashboard-card, .bottom-nav-item, [data-haptic], .pin-key, .cm-lock-key, #cmLockBackspace, .cm-lock-fp-btn";
    const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    if (!IOS) {
        document.addEventListener("click", (e) => {
            const el = e.target.closest && e.target.closest(SEL);
            if (!el || el.disabled) return;
            try { if (navigator.vibrate) navigator.vibrate(15); } catch (err) { /* none */ }
        }, true);
        return;
    }

    const style = document.createElement("style");
    style.textContent =
        ".cm-haptic-host{position:relative}" +
        ".cm-haptic-hit{position:absolute;inset:0;z-index:3;margin:0;border-radius:inherit;opacity:.011;" +
        "-webkit-tap-highlight-color:transparent;cursor:pointer}" +
        ".cm-haptic-hit input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:.011}" +
        "button:disabled>.cm-haptic-hit,[aria-disabled=true]>.cm-haptic-hit{display:none}";
    (document.head || document.documentElement).appendChild(style);

    function attach(el) {
        if (el.querySelector(":scope > .cm-haptic-hit")) return;
        el.classList.add("cm-haptic-host");
        const label = document.createElement("label");
        label.className = "cm-haptic-hit";
        label.setAttribute("aria-hidden", "true");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.setAttribute("switch", "");
        input.tabIndex = -1;
        label.appendChild(input);
        // The switch covers the whole face, so a tap is a click on it,
        // which goes on to the button / link (their handlers run once).
        // Should a tap land on the label instead, the label repeats it
        // on the switch: keep only that repeat, so it is still once.
        label.addEventListener("click", (e) => { if (e.target === label) e.stopPropagation(); });
        if (el.matches("a[href]")) {
            input.addEventListener("change", () => {
                let to;
                try { to = new URL(el.href, location.href); } catch (err) { return; }
                // The page we're on: page-transition already scrolled it to the top.
                if (to.pathname === location.pathname && !to.hash) return;
                location.href = el.href;
            });
        }
        el.appendChild(label);
    }

    function scan(root) {
        if (!root || root.nodeType !== 1) return;
        if (root.matches(SEL)) attach(root);
        root.querySelectorAll(SEL).forEach(attach);
    }

    function start() {
        scan(document.body);
        // Bottom bars load later, and buttons get their text rewritten
        // (textContent drops the switch): put it back whenever needed.
        new MutationObserver((list) => {
            for (const m of list) {
                if (m.target.nodeType === 1 && m.target.matches(SEL)) attach(m.target);
                m.addedNodes.forEach(scan);
            }
        }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start);
})();
