// =========================================================
// home-pc.js — computers (html.cm-shell): the home page is the robot
// (owner 12/2026, design 5). Left column: a greeting, the robot and a
// mic on top, the robot's latest alerts (the newest "smart_alert"
// notification) below, one small card each. Right: the robot's chat
// (assets/js/assistant-chat.js) docked in the page, not as a sheet.
// The 9 module tiles and the notifications box are gone on computers:
// the side menu and the bell cover them.
// Phones: nothing here shows; the robot goes back to the assistant box
// and the chat is a sheet again (assets/css/home-pc.css).
// =========================================================
(function () {
    const box = document.querySelector(".dashboard-container");
    if (!box) return;
    const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const isPc = () => document.documentElement.classList.contains("cm-shell");
    const LINKS = { branch: "./pages/creditreport/RepDetailbyBranch.html", officer: "./pages/creditreport/RepDetailbyCO.html" };

    function user() {
        try { return JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}") || {}; } catch (_) { return {}; }
    }

    const root = document.createElement("div");
    root.className = "hm-rb";
    root.innerHTML =
        `<div class="hm-rb-side">` +
            `<section class="hm-rb-left">` +
                `<div class="hm-hi"></div><div class="hm-sub"></div>` +
                `<div class="hm-rb-bot"></div>` +
                `<button type="button" class="hm-rb-mic"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">` +
                `<path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a1 1 0 0 0-2 0 5 5 0 0 1-10 0 1 1 0 0 0-2 0 7 7 0 0 0 6 6.92V20H9a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2h-2v-2.08A7 7 0 0 0 19 11Z"/></svg></button>` +
            `</section>` +
            `<section class="hm-rb-right" aria-labelledby="hmRbTitle">` +
                `<div class="hm-rb-head"><h2 id="hmRbTitle"></h2><span class="hm-rb-date"></span></div>` +
                `<div class="hm-rb-list"></div>` +
            `</section>` +
        `</div>` +
        `<div class="hm-rb-chat"></div>`;
    box.appendChild(root);

    // The robot moves into the left panel on computers and goes back to
    // the assistant box on phones (its listeners come along).
    const bot = document.querySelector(".assistant-icon-wrap");
    const botHome = document.createComment("hm-rb");
    if (bot) bot.parentNode.insertBefore(botHome, bot);
    const botSlot = root.querySelector(".hm-rb-bot");
    const chatSlot = root.querySelector(".hm-rb-chat");

    // The chat sits in the page on computers (#cmAssistantChat.ac-docked,
    // always shown), and is the usual sheet again on phones.
    function chatEl() { return document.getElementById("cmAssistantChat"); }
    function dock(on) {
        const chat = window.CMAssistantChat;
        if (!chat) return;
        let el = chatEl();
        if (on) {
            if (!el) {
                chat.open();
                el = chatEl();
                if (!el) return;
                if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
            }
            el.classList.add("ac-docked");
            el.hidden = false;
            if (el.parentNode !== chatSlot) chatSlot.appendChild(el);
            document.body.classList.remove("ac-open");
        } else if (el && el.classList.contains("ac-docked")) {
            el.classList.remove("ac-docked");
            el.hidden = true;
            document.body.appendChild(el);
            document.body.classList.remove("ac-open");
        }
    }
    // Asking from the docked chat never leaves the page scroll-locked.
    document.addEventListener("cm-assistant-close", () => { if (isPc()) dock(true); });

    // The mic: talk to the docked chat (its own mic), else the voice sheet.
    root.querySelector(".hm-rb-mic").addEventListener("click", () => {
        const m = chatEl() && chatEl().querySelector(".ac-docked .ac-mic");
        if (m) m.click();
        else { const v = document.getElementById("assistantMicBtn"); if (v) v.click(); }
    });

    function place() {
        const pc = isPc();
        if (bot) {
            if (pc && bot.parentNode !== botSlot) botSlot.appendChild(bot);
            if (!pc && bot.parentNode === botSlot) botHome.parentNode.insertBefore(bot, botHome);
        }
        dock(pc);
        if (pc) loadAlerts();
    }

    function paintLeft() {
        const u = user();
        const name = u.fullName || u.fullname || u.name || u.username || "";
        const h = new Date().getHours();
        const key = h < 12 ? "home.pc.morning" : h < 17 ? "home.pc.afternoon" : "home.pc.evening";
        root.querySelector(".hm-hi").innerHTML = `${esc(t(key))}${name ? `, <b>${esc(name)}</b>` : ""}`;
        root.querySelector(".hm-sub").textContent = t("home.pc.robotSub");
        const mic = root.querySelector(".hm-rb-mic");
        mic.setAttribute("aria-label", t("assistant.speak"));
        mic.title = t("assistant.speak");
    }

    // the robot's alerts
    let note = null, failed = false, loading = false, loaded = false;
    function who(a) { return a.scope === "officer" ? (a.name || a.id || "") : (a.branch || ""); }
    function paintRight() {
        root.querySelector("#hmRbTitle").textContent = note ? t("dashboard.alert.title", { n: note.extra.alerts.length }) : t("dashboard.alert.sheetTitle");
        const date = note && note.extra.date ? t("dashboard.alert.sheetSub", { date: note.extra.date }) : "";
        root.querySelector(".hm-rb-date").textContent = date;
        const list = root.querySelector(".hm-rb-list");
        if (!loaded) { list.innerHTML = `<div class="hm-rb-empty">${esc(t(failed ? "home.pc.alertsFailed" : "common.loading"))}</div>`; return; }
        if (!note) {
            list.innerHTML = `<div class="hm-rb-empty">${esc(t("home.pc.noAlerts"))}` +
                `<a href="./pages/notifications/index.html">${esc(t("home.pc.seeAll"))}</a></div>`;
            return;
        }
        const ic = k => (k === "os_drop" ? "▼" : "▲");
        list.innerHTML = note.extra.alerts.map(a => {
            const text = typeof describeSmartAlert === "function" ? describeSmartAlert(a) : "";
            return `<a class="hm-rb-card hm-rb-${esc(a.kind)}" href="${LINKS[a.scope] || LINKS.branch}">` +
                `<span class="hm-rb-ic" aria-hidden="true">${ic(a.kind)}</span>` +
                `<span class="hm-rb-txt"><b>${esc(who(a))}</b><small>${esc(text)}</small></span>` +
                `<span class="hm-rb-go">${esc(t("home.pc.details"))}</span></a>`;
        }).join("");
    }
    async function loadAlerts() {
        if (loading || loaded) return;
        const token = localStorage.getItem("token") || sessionStorage.getItem("token");
        if (!token || !window.API) return;
        loading = true;
        try {
            const res = await fetch(`${API.BASE_URL}/api/notifications/my?limit=50`, { headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const items = (data.items || data.notifications || data.data || [])
                .filter(n => n.type === "smart_alert" && n.extra && Array.isArray(n.extra.alerts) && n.extra.alerts.length)
                .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
            note = items[0] || null;
            loaded = true;
        } catch (e) {
            console.error(e);
            failed = true;
        } finally {
            loading = false;
            paintRight();
        }
    }

    function paint() { paintLeft(); paintRight(); }
    paint();
    window.addEventListener("cm-language-changed", paint);
    // the shell turns on/off with the window width
    new MutationObserver(place).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    // the chat is ready once assistant-chat.js has run (DOMContentLoaded)
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", place);
    else place();
})();
