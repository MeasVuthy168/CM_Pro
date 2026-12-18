// =========================================================
// home-pc.js — computers (html.cm-shell): the home page as an intranet
// dashboard (owner 12/2026): a welcome line, the 9 modules in one row,
// then the assistant (left) and the latest notifications (right).
// Phones: nothing here shows (assets/css/home-pc.css).
// =========================================================
(function () {
    const box = document.querySelector(".dashboard-container");
    if (!box) return;
    const t = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const isPc = () => document.documentElement.classList.contains("cm-shell");

    function user() {
        try { return JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}") || {}; } catch (_) { return {}; }
    }

    // welcome line
    const hello = document.createElement("div");
    hello.className = "hm-welcome";
    box.insertBefore(hello, box.firstChild);
    function paintHello() {
        const u = user();
        const name = u.fullName || u.name || u.username || "";
        const h = new Date().getHours();
        const key = h < 12 ? "home.pc.morning" : h < 17 ? "home.pc.afternoon" : "home.pc.evening";
        hello.innerHTML = `<div class="hm-hi">${esc(t(key))}${name ? `, <b>${esc(name)}</b>` : ""}</div>` +
            `<div class="hm-sub">${esc(t("home.pc.pick"))}</div>`;
    }

    // the latest notifications
    const side = document.createElement("section");
    side.className = "hm-notif";
    side.setAttribute("aria-labelledby", "hmNotifTitle");
    side.innerHTML = `<div class="hm-notif-head"><h2 id="hmNotifTitle"></h2><a class="hm-notif-all" href="./pages/notifications/index.html"></a></div><ul class="hm-notif-list" id="hmNotifList"></ul>`;
    box.appendChild(side);
    let items = null, failed = false, loading = false;

    function when(iso) {
        const d = new Date(iso);
        if (isNaN(d)) return "";
        const now = new Date();
        const pad = n => String(n).padStart(2, "0");
        const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        if (d.toDateString() === now.toDateString()) return time;
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${time}`;
    }
    function paintNotif() {
        side.querySelector("#hmNotifTitle").textContent = t("home.pc.latest");
        side.querySelector(".hm-notif-all").textContent = t("home.pc.seeAll");
        const list = side.querySelector("#hmNotifList");
        if (items === null) { list.innerHTML = `<li class="hm-notif-empty">${esc(t(failed ? "home.pc.notifFailed" : "common.loading"))}</li>`; return; }
        if (!items.length) { list.innerHTML = `<li class="hm-notif-empty">${esc(t("home.pc.noNotif"))}</li>`; return; }
        list.innerHTML = items.slice(0, 6).map(n =>
            `<li><a class="hm-notif-item${n.isRead ? "" : " is-unread"}" href="./pages/notifications/index.html">` +
            `<span class="hm-dot" aria-hidden="true"></span>` +
            `<span class="hm-notif-txt"><span class="hm-notif-title">${esc(n.title || "")}</span>` +
            `<span class="hm-notif-msg">${esc(n.message || "")}</span></span>` +
            `<span class="hm-notif-time">${esc(when(n.createdAt))}</span></a></li>`).join("");
    }
    async function loadNotif() {
        if (loading || items !== null || !isPc()) return;
        const token = localStorage.getItem("token") || sessionStorage.getItem("token");
        if (!token || !window.API) return;
        loading = true;
        try {
            const res = await fetch(`${API.BASE_URL}/api/notifications/my?split=1`, { headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const list = data.items || data.notifications || data.data || [];
            items = list.slice().sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        } catch (e) {
            console.error(e);
            failed = true;
        } finally {
            loading = false;
            paintNotif();
        }
    }

    function paint() { paintHello(); paintNotif(); }
    paint();
    window.addEventListener("cm-language-changed", paint);
    // the shell turns on when the window is wide enough: load then
    new MutationObserver(loadNotif).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    loadNotif();
})();
