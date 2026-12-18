// =========================================================
// cr-prod-pc.js — computers: Branch / Officer Productivity like Outlook
// (owner 12/2026). On the left the 5 sections as a list (icon, name,
// headline figure); on the right the chosen section, open: its table
// and its client lists / chart. ↑ ↓ move in the list. A small ribbon
// (Refresh the figures). Phones: the cards as before.
// Styles: assets/css/creditreport/cr-prod-pc.css.
//   <script src=".../cr-prod-pc.js" data-prefix="bp" data-reload="bpReloadSummary">
// =========================================================
(function () {
    const me = document.currentScript;
    if (!window.CMRibbon || !me) return;
    const pre = me.dataset.prefix;           // "bp" | "op"
    const reload = me.dataset.reload;        // the page's own "update the figures"
    const $ = id => document.getElementById(id);
    const host = document.querySelector(".page-container");
    const cards = $(`${pre}Cards`);
    if (!host || !cards) return;
    document.body.classList.add("cpp-page");
    const isPc = () => document.body.classList.contains("cm-rb-on");

    // the list + the cards side by side (display:contents on phones)
    const split = document.createElement("div");
    split.className = "cpp-split";
    const nav = document.createElement("nav");
    nav.id = "cppNav";
    nav.className = "cpp-nav";
    nav.setAttribute("role", "listbox");
    cards.before(split);
    split.append(nav, cards);

    const SEL_KEY = `cpp_sel_${pre}`;
    let sel = "";
    try { sel = localStorage.getItem(SEL_KEY) || ""; } catch (_) {}
    const cardList = () => [...cards.querySelectorAll(":scope > .op-card")];
    const cardOf = key => cardList().find(c => c.dataset.key === key);

    // the chosen card: the only one shown, always open
    let opening = false;
    function apply() {
        const list = cardList();
        if (!list.length) return;
        if (!cardOf(sel)) sel = list[0].dataset.key;
        list.forEach(c => c.classList.toggle("cpp-sel", c.dataset.key === sel));
        if (!isPc()) return;
        const card = cardOf(sel);
        if (!card.classList.contains("open")) {
            opening = true;
            card.querySelector(".op-card-head").click();   // the page's own open (loads the list)
            opening = false;
        }
    }
    function choose(key, focus) {
        sel = key;
        try { localStorage.setItem(SEL_KEY, key); } catch (_) {}
        apply();
        paintNav();
        if (focus) { const b = nav.querySelector(`[data-key="${key}"]`); if (b) b.focus(); }
    }
    // on computers the head of the chosen card does not close it
    cards.addEventListener("click", e => {
        if (!isPc() || opening) return;
        const head = e.target.closest(".op-card-head");
        if (head && head.closest(".op-card").classList.contains("open")) e.stopPropagation();
    }, true);

    // the list: icon, name and the headline figure of each section
    function paintNav() {
        const list = cardList();
        nav.hidden = !list.length;
        nav.innerHTML = list.map(c => {
            const icon = c.querySelector(".op-card-icon");
            const label = c.querySelector(".op-card-label");
            const figs = c.querySelector(".cp-head-figs");
            const on = c.dataset.key === sel;
            return `<button type="button" role="option" class="cpp-item${on ? " on" : ""}" data-key="${c.dataset.key}" aria-selected="${on}" tabindex="${on ? 0 : -1}">` +
                `<span class="cpp-ico op-card-icon">${icon ? icon.innerHTML : ""}</span>` +
                `<span class="cpp-txt"><span class="cpp-lbl">${label ? label.innerHTML : ""}</span>` +
                `<span class="cpp-figs">${figs ? figs.innerHTML : ""}</span></span></button>`;
        }).join("");
    }
    nav.addEventListener("click", e => {
        const b = e.target.closest(".cpp-item");
        if (b) choose(b.dataset.key);
    });
    nav.addEventListener("keydown", e => {
        if (!/^(ArrowUp|ArrowDown|Home|End)$/.test(e.key)) return;
        const keys = cardList().map(c => c.dataset.key);
        let i = keys.indexOf(sel);
        if (e.key === "ArrowUp") i = Math.max(0, i - 1);
        else if (e.key === "ArrowDown") i = Math.min(keys.length - 1, i + 1);
        else if (e.key === "Home") i = 0;
        else i = keys.length - 1;
        e.preventDefault();
        if (keys[i] && keys[i] !== sel) choose(keys[i], true);
    });

    // the cards are drawn again (another officer, Refresh) or their
    // figures change (Comparison): the list follows
    let raf = 0;
    new MutationObserver(muts => {
        const redrawn = muts.some(m => m.target === cards && m.type === "childList");
        if (redrawn) apply();
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; paintNav(); });
    }).observe(cards, { childList: true, subtree: true, characterData: true });

    // ribbon: Refresh
    const hold = document.createElement("div");
    hold.id = "cppRbHold";
    hold.hidden = true;
    hold.innerHTML = '<button type="button" id="cppRbRefresh"><span data-i18n="creditreport.menu.refreshData">Refresh Data</span></button>';
    host.appendChild(hold);
    $("cppRbRefresh").addEventListener("click", () => {
        const fn = window[reload];
        if (typeof fn === "function") fn();
    });
    $("cppRbRefresh").insertAdjacentHTML("afterbegin", '<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20"><path d="M16.5 10a6.5 6.5 0 1 1-2-4.7" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round"/><path d="M15 2.5v3.6h-3.6" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>');

    CMRibbon.create({
        id: "cppRibbon",
        host,
        storageKey: "cpp_ribbon",
        qatKey: "cpp_ribbon_qat",
        qatDefaults: ["cppRbRefresh"],
        qatVersion: "1",
        tabs: [
            { id: "data", key: "ribbon.data", groups: [
                { key: "ribbon.gUpdate", els: () => [$("cppRbRefresh")] }
            ] }
        ],
        tips: { cppRbRefresh: "creditreport.menu.refreshData" },
        onPlace: () => { apply(); paintNav(); }
    });
})();
