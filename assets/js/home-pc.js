// =========================================================
// home-pc.js — computers (html.cm-shell): the home page is the robot
// only (owner 12/2026, design 2). Left: a greeting, the robot, the mic
// and suggested questions. Right: the robot's latest alerts (the newest
// "smart_alert" notification), one card each. The 9 module tiles and
// the notifications box are gone on computers: the side menu and the
// bell cover them.
// Phones: nothing here shows; the robot and the mic go back to the
// assistant box (assets/css/home-pc.css).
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
        `<section class="hm-rb-left">` +
            `<div class="hm-hi"></div><div class="hm-sub"></div>` +
            `<div class="hm-rb-bot"></div>` +
            `<div class="hm-rb-mic"></div>` +
            `<div class="hm-rb-chips"></div>` +
        `</section>` +
        `<section class="hm-rb-right" aria-labelledby="hmRbTitle">` +
            `<div class="hm-rb-head"><h2 id="hmRbTitle"></h2><span class="hm-rb-date"></span></div>` +
            `<div class="hm-rb-list"></div>` +
        `</section>`;
    box.appendChild(root);

    // The robot and the mic move into the left panel on computers and go
    // back to the assistant box on phones (their listeners come along).
    const moved = [".assistant-icon-wrap", "#assistantMicBtn"].map(sel => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const home = document.createComment("hm-rb");
        el.parentNode.insertBefore(home, el);
        return { el, home };
    }).filter(Boolean);
    function place() {
        const pc = isPc();
        moved.forEach(({ el, home }) => {
            const to = el.id === "assistantMicBtn" ? root.querySelector(".hm-rb-mic") : root.querySelector(".hm-rb-bot");
            if (pc && el.parentNode !== to) to.appendChild(el);
            if (!pc && el.parentNode === to) home.parentNode.insertBefore(el, home);
        });
        if (pc) loadAlerts();
    }

    function paintLeft() {
        const u = user();
        const name = u.fullName || u.fullname || u.name || u.username || "";
        const h = new Date().getHours();
        const key = h < 12 ? "home.pc.morning" : h < 17 ? "home.pc.afternoon" : "home.pc.evening";
        root.querySelector(".hm-hi").innerHTML = `${esc(t(key))}${name ? `, <b>${esc(name)}</b>` : ""}`;
        root.querySelector(".hm-sub").textContent = t("home.pc.robotSub");
        const qs = ["assistant.chip.summary", "assistant.chip.par", "assistant.chip.topCo", "assistant.chip.alerts"].map(k => t(k));
        const chips = root.querySelector(".hm-rb-chips");
        chips.innerHTML = qs.map(q => `<button type="button" class="hm-rb-chip">${esc(q)}</button>`).join("");
        chips.querySelectorAll(".hm-rb-chip").forEach((b, i) => {
            b.onclick = () => window.CMAssistantChat && CMAssistantChat.open(qs[i]);
        });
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
    place();
})();
