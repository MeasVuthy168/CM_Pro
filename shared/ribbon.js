// =========================================================
// shared/ribbon.js — an Excel-style ribbon for computers (owner, 12/2026)
// Same look and behaviour as Daily Arrear's ribbon: tabs with named
// groups of commands, Search + Filter on the tab line, the Quick Access
// shortcut bar (drag a command in, drag out / right-click to remove),
// ^ display options (always show / auto-hide), double-click a tab or
// Ctrl+F1 to fold, it starts folded (auto-hide) until the person chooses,
// ScreenTips. The page's own buttons are moved into the ribbon (their
// handlers stay the same) and go back home on phones / narrow windows.
// Styles: assets/css/ribbon.css. Strings: shared/i18n/ribbon.js.
//
//   CMRibbon.create({
//     id,                 the ribbon element's id
//     host,               the element the ribbon goes into (first child)
//     storageKey,         remembers { tab, min, user }
//     qatKey, qatDefaults, qatVersion   the shortcuts (ids), defaults once per version
//     tabs: [{ id, key, show?(), groups: [{ key, els() }] }]
//     search(),           the element shown on the tab line (Search + Filter)
//     tips: { id: i18nKey }, keys: { id: "Ctrl+…" }
//     observe(),          elements whose hidden / aria-pressed / class the shortcuts follow
//     onPlace(pc)         after each placing (pc: ribbon on screen)
//     optional: className (default "cm-ribbon"), defaultTab, tools() (an
//     element at the right of the tab line), homes() (more elements to send
//     back home each placing), cmds() (the commands that can be shortcuts),
//     qatItem(id, src) (a custom shortcut, or null), qatDecorate(b, src),
//     onPaint(min, open)
//   })  →  { place(), isOn() }
// =========================================================
(function () {
    const tr = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
    const WIDE = "(hover:hover) and (pointer:fine) and (min-width:1024px)";

    function create(cfg) {
        const $ = id => document.getElementById(id);
        const wide = window.matchMedia ? matchMedia(WIDE) : { matches: false };
        const tabsOn = () => cfg.tabs.filter(t => !t.show || t.show());
        const groupEls = g => (g.els ? g.els() : []).filter(Boolean);
        const allCmdEls = () => tabsOn().flatMap(t => t.groups.flatMap(groupEls));
        const toolsEl = () => (cfg.tools ? cfg.tools() : null);

        // where each moved element lives, to go back to
        const homes = new Map();
        function remember(el) {
            if (!el || homes.has(el)) return;
            const mark = document.createComment("rb-home");
            el.before(mark);
            homes.set(el, mark);
        }
        ((cfg.homes && cfg.homes()) || []).forEach(remember);


        // state: the tab on top, folded or not, chosen by the person
        const st = { tab: cfg.defaultTab || cfg.tabs[0].id, min: false, user: false };
        try { Object.assign(st, JSON.parse(localStorage.getItem(cfg.storageKey) || "{}")); } catch (_) {}
        st.min = st.min === true;
        st.user = st.user === true;
        const save = () => { try { localStorage.setItem(cfg.storageKey, JSON.stringify({ tab: st.tab, min: st.min, user: st.user })); } catch (_) {} };
        // Auto-hide is the default (owner, 18/12/2026); a person who chose
        // "always show" (or auto-hide) keeps that choice.
        const autoMin = () => { if (!st.user) st.min = true; };
        let open = false;   // folded: a tab's commands shown over the page
        const hints = cfg.hints !== false;   // the named ⌄ button + shortcut names
        let ribbon = null, minBtn = null, searchSlot = null, qatEl = null, tabsEl = null, bodyEl = null, toolSlot = null;
        let slots = [];

        function build() {
            ribbon = document.createElement("div");
            ribbon.id = cfg.id;
            ribbon.className = cfg.className || "cm-ribbon";
            tabsEl = document.createElement("div");
            tabsEl.className = "rb-tabs";
            tabsEl.setAttribute("role", "tablist");
            bodyEl = document.createElement("div");
            bodyEl.className = "rb-body";
            searchSlot = document.createElement("div");
            searchSlot.className = "rb-search";
            qatEl = document.createElement("div");
            qatEl.className = "rb-qat";
            toolSlot = document.createElement("div");
            toolSlot.className = "rb-tools";
            minBtn = document.createElement("button");
            minBtn.type = "button";
            minBtn.className = "rb-min-btn";
            // a named button (owner 19/12/2026): «⌄ បើកម៉ឺនុយពេញ» / «⌃ បិទម៉ឺនុយ»;
            // the show / auto-hide choice stays on its right-click menu
            // (a page can keep the plain ⌄ that opens the menu: hints:false —
            // Daily Arrears, owner 19/12/2026)
            if (!hints) minBtn.setAttribute("aria-haspopup", "menu");
            minBtn.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' + (hints ? '<span class="rb-min-lbl"></span>' : "");
            ribbon.append(tabsEl, bodyEl);

            tabsEl.addEventListener("click", e => {
                const b = e.target.closest(".rb-tab");
                if (!b) return;
                if (st.min) open = !(open && st.tab === b.dataset.tab);
                st.tab = b.dataset.tab;
                save();
                paint();
            });
            tabsEl.addEventListener("dblclick", e => { if (e.target.closest(".rb-tab")) setMin(!st.min, true); });
            if (hints) minBtn.addEventListener("click", () => setMin(!st.min, true));
            minBtn.addEventListener(hints ? "contextmenu" : "click", e => {
                e.preventDefault();
                if (menuClosedBy && minBtn.contains(menuClosedBy)) { menuClosedBy = null; return; }   // the same click closed it
                const r = minBtn.getBoundingClientRect();
                openMenu([
                    { key: "ribbon.optShow", desc: "ribbon.optShowDesc", on: !st.min, run: () => setMin(false, true) },
                    { key: "ribbon.optAuto", desc: "ribbon.optAutoDesc", on: st.min, run: () => setMin(true, true) },
                ], r.right, r.bottom + 4, true);
            });
            bodyEl.addEventListener("click", e => { if (st.min && open && e.target.closest("button, a")) { open = false; paint(); } });
            document.addEventListener("click", e => { if (st.min && open && ribbon.isConnected && !ribbon.contains(e.target)) { open = false; paint(); } });
            document.addEventListener("keydown", e => { if (e.key === "Escape" && st.min && open) { open = false; paint(); } });
        }

        // tabs and groups (rebuilt each placing: a tab can be shown or not)
        function fill() {
            tabsEl.textContent = "";
            bodyEl.textContent = "";
            slots = [];
            const tabs = tabsOn();
            if (!tabs.some(t => t.id === st.tab)) st.tab = (tabs.some(t => t.id === cfg.defaultTab) ? cfg.defaultTab : tabs[0].id);
            tabs.forEach(t => {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "rb-tab";
                b.dataset.tab = t.id;
                b.id = `${cfg.id}-tab-${t.id}`;
                b.setAttribute("role", "tab");
                b.setAttribute("data-i18n", t.key);
                b.textContent = tr(t.key);
                tabsEl.appendChild(b);
                const p = document.createElement("div");
                p.className = "rb-panel";
                p.dataset.tab = t.id;
                p.setAttribute("role", "tabpanel");
                p.setAttribute("aria-labelledby", b.id);
                t.groups.forEach(g => {
                    const grp = document.createElement("div");
                    grp.className = "rb-group";
                    const cmds = document.createElement("div");
                    cmds.className = "rb-cmds";
                    const name = document.createElement("div");
                    name.className = "rb-gname";
                    name.setAttribute("data-i18n", g.key);
                    name.textContent = tr(g.key);
                    grp.append(cmds, name);
                    p.appendChild(grp);
                    slots.push([cmds, g]);
                });
                bodyEl.appendChild(p);
            });
            const spacer = document.createElement("span");
            spacer.className = "rb-spacer";
            tabsEl.append(searchSlot, qatEl, spacer);
            if (cfg.tools) tabsEl.appendChild(toolSlot);
            tabsEl.appendChild(minBtn);
        }

        function setMin(v, byUser) {
            if (byUser) st.user = true;
            st.min = v;
            open = false;
            save();
            paint();
            window.dispatchEvent(new Event("resize"));   // the page re-measures
        }
        function paint() {
            if (!ribbon) return;
            ribbon.classList.toggle("rb-min", st.min);
            ribbon.classList.toggle("rb-open", st.min && open);
            ribbon.querySelectorAll(".rb-tab").forEach(b => {
                const on = b.dataset.tab === st.tab && (!st.min || open);
                b.classList.toggle("on", on);
                b.setAttribute("aria-selected", on ? "true" : "false");
            });
            ribbon.querySelectorAll(".rb-panel").forEach(p => { p.hidden = p.dataset.tab !== st.tab; });
            const minLbl = hints ? tr(st.min ? "ribbon.expand" : "ribbon.collapse") : tr("ribbon.displayOpts");
            minBtn.setAttribute("aria-label", minLbl);
            if (hints) minBtn.querySelector(".rb-min-lbl").textContent = minLbl;
            minBtn.setAttribute("aria-expanded", st.min ? "false" : "true");
            if (cfg.onPaint) cfg.onPaint(st.min, st.min && open);
        }

        // Computers: the ribbon; otherwise everything back home.
        function place() {
            document.querySelectorAll("[data-rb-drag]").forEach(el => { el.draggable = false; delete el.dataset.rbDrag; });
            homes.forEach((mark, el) => mark.after(el));
            if (ribbon) ribbon.remove();
            open = false;
            const pc = !!wide.matches;
            document.body.classList.toggle("cm-rb-on", pc);
            if (pc) {
                autoMin();
                if (!ribbon) build();
                fill();
                const search = cfg.search && cfg.search();
                remember(search);
                allCmdEls().forEach(remember);
                cfg.host.insertBefore(ribbon, cfg.host.firstChild);
                slots.forEach(([box, g]) => groupEls(g).forEach(el => box.appendChild(el)));
                if (search) searchSlot.appendChild(search);
                const tools = toolsEl();
                if (tools) { remember(tools); toolSlot.appendChild(tools); }
                cmdEls().forEach(el => { el.draggable = true; el.dataset.rbDrag = "1"; });
                renderQat();
                paint();
            } else {
                restoreTitles();
            }
            if (cfg.onPlace) cfg.onPlace(pc);
            window.dispatchEvent(new Event("resize"));
        }

        // ---------- shortcuts (Quick Access) ----------
        const cmdEls = () => (cfg.cmds ? cfg.cmds() : allCmdEls()).filter(el => el && el.id && (cfg.cmds || /^(BUTTON|A)$/.test(el.tagName)));
        const isCmd = id => cmdEls().some(el => el.id === id);
        function labelOf(el) {
            if (!el) return "";
            const s = el.querySelector(".rb-short, .rb-lbl") || el.querySelector("span[data-i18n]:not(.rb-long)") || el.querySelector("[data-arx-t]");
            return ((s && s.textContent) || el.getAttribute("aria-label") || el.dataset.rbTitle || el.title || el.textContent || "").trim();
        }
        let drag = null;
        let qat = [];
        try { qat = JSON.parse(localStorage.getItem(cfg.qatKey) || "[]"); } catch (_) {}
        if (!Array.isArray(qat)) qat = [];
        qat = [...new Set(qat.filter(x => typeof x === "string"))];
        const saveQat = () => { try { localStorage.setItem(cfg.qatKey, JSON.stringify(qat)); } catch (_) {} };
        try {
            const v = String(cfg.qatVersion || "1");
            if (localStorage.getItem(cfg.qatKey + "_v") !== v) {
                qat = [...(cfg.qatDefaults || []).filter(x => !qat.includes(x)), ...qat];
                saveQat();
                localStorage.setItem(cfg.qatKey + "_v", v);
            }
        } catch (_) {}
        // the names only while every shortcut still fits
        function fitQat() {
            if (!qatEl) return;
            qatEl.classList.remove("rb-qat-icons");
            if (qatEl.clientWidth && qatEl.scrollWidth > qatEl.clientWidth + 1) qatEl.classList.add("rb-qat-icons");
        }
        window.addEventListener("resize", () => requestAnimationFrame(fitQat));
        function renderQat() {
            if (!qatEl) return;
            qatEl.textContent = "";
            const ids = qat.filter(isCmd);
            ids.forEach(id => {
                const src = $(id);
                if (!src) return;
                const own = cfg.qatItem && cfg.qatItem(id, src);
                if (own) { qatEl.appendChild(own); return; }
                const b = document.createElement("button");
                b.type = "button";
                b.className = "rb-qa";
                b.dataset.for = id;
                b.draggable = true;
                b.setAttribute("aria-label", labelOf(src));
                const ico = src.querySelector(".rb-xl, .ag-tick, img.menu-icon, .arx-btn-ico, .ui-ico, svg");
                if (ico) b.appendChild(ico.cloneNode(true));
                else b.textContent = labelOf(src).charAt(0);
                // its name beside the icon (owner 19/12/2026); dropped again
                // when the bar is too narrow for them all (fitQat)
                if (hints) {
                    const nm = document.createElement("span");
                    nm.className = "rb-qa-lbl";
                    nm.textContent = labelOf(src);
                    b.appendChild(nm);
                }
                if (src.hasAttribute("aria-pressed")) b.setAttribute("aria-pressed", src.getAttribute("aria-pressed"));
                b.hidden = !!src.hidden;
                b.disabled = !!src.disabled;
                if (cfg.qatDecorate) cfg.qatDecorate(b, src);
                b.addEventListener("click", () => $(id)?.click());
                qatEl.appendChild(b);
            });
            fitQat();
            if (!ids.length) {
                const e = document.createElement("span");
                e.className = "rb-qat-empty";
                e.setAttribute("data-i18n-title", "ribbon.qatHint");
                e.title = tr("ribbon.qatHint");
                e.textContent = "☆";
                qatEl.appendChild(e);
            }
        }
        // keep shortcuts in step with their commands; never mid-drag
        let qatRaf = 0, qatStale = false;
        const qatSync = () => {
            if (drag) { qatStale = true; return; }
            if (!qatRaf) qatRaf = requestAnimationFrame(() => { qatRaf = 0; if (drag) { qatStale = true; return; } if (ribbon && ribbon.isConnected) renderQat(); });
        };
        const mo = new MutationObserver(qatSync);
        const watched = new Set();
        function observeCmds() {
            [...allCmdEls(), ...cmdEls(), ...((cfg.observe && cfg.observe()) || [])].filter(Boolean).forEach(el => {
                if (watched.has(el)) return;
                watched.add(el);
                mo.observe(el, { attributes: true, attributeFilter: ["hidden", "aria-pressed", "class", "disabled"] });
            });
        }
        function qatAdd(id, at) {
            if (!isCmd(id)) return;
            const i = qat.indexOf(id);
            if (i >= 0) { qat.splice(i, 1); if (at != null && at > i) at--; }
            qat.splice(at == null ? qat.length : Math.max(0, Math.min(at, qat.length)), 0, id);
            saveQat(); renderQat();
        }
        function qatRemove(id) { qat = qat.filter(x => x !== id); saveQat(); renderQat(); }
        const dropIndex = x => {
            const items = [...qatEl.querySelectorAll(".rb-qa")];
            const i = items.findIndex(b => { const r = b.getBoundingClientRect(); return x < r.left + r.width / 2; });
            return i < 0 ? items.length : i;
        };
        function showMark(x) {
            let m = qatEl.querySelector(".rb-qat-mark");
            if (!m) { m = document.createElement("span"); m.className = "rb-qat-mark"; }
            const items = [...qatEl.querySelectorAll(".rb-qa")];
            const i = dropIndex(x);
            if (items[i]) items[i].before(m); else qatEl.appendChild(m);
        }
        const clearMark = () => qatEl?.querySelector(".rb-qat-mark")?.remove();
        const live = () => ribbon && ribbon.isConnected;
        document.addEventListener("dragstart", e => {
            if (!live()) return;
            const qa = e.target.closest && e.target.closest(".rb-qa");
            const cmd = !qa && e.target.closest && e.target.closest("[data-rb-drag]");
            if (!qa && !cmd) return;
            hideTip();
            drag = { id: qa ? qa.dataset.for : cmd.id, fromQat: !!qa, dropped: false };
            e.dataTransfer.setData("text/x-rb", drag.id);
            e.dataTransfer.effectAllowed = qa ? "move" : "copy";
            document.body.classList.add("rb-dragging");
        });
        function endDrag() {
            drag = null;
            clearMark();
            qatEl?.classList.remove("drop");
            document.body.classList.remove("rb-dragging");
        }
        document.addEventListener("dragend", () => {
            const d = drag;
            endDrag();
            if (d && d.fromQat && !d.dropped) qatRemove(d.id);   // dragged off the bar
            else if (qatStale) renderQat();
            qatStale = false;
        });
        document.addEventListener("dragover", e => {
            if (!drag || !qatEl || !qatEl.contains(e.target)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = drag.fromQat ? "move" : "copy";
            qatEl.classList.add("drop");
            showMark(e.clientX);
        });
        document.addEventListener("dragleave", e => {
            if (qatEl && drag && !qatEl.contains(e.relatedTarget)) { qatEl.classList.remove("drop"); clearMark(); }
        });
        document.addEventListener("drop", e => {
            if (!drag || !qatEl || !qatEl.contains(e.target)) return;
            e.preventDefault();
            const id = drag.id, at = dropIndex(e.clientX);
            drag.dropped = true;
            endDrag();   // the bar is rebuilt below: finish the drag here
            qatStale = false;
            qatAdd(id, at);
        });

        // right-click menu / display options
        const ctx = document.createElement("div");
        ctx.className = "rb-ctx";
        ctx.setAttribute("role", "menu");
        ctx.hidden = true;
        document.body.appendChild(ctx);
        const closeCtx = () => { ctx.hidden = true; };
        let menuClosedBy = null;
        function openMenu(items, x, y, alignRight) {
            hideTip();
            ctx.textContent = "";
            ctx.classList.toggle("rb-ctx-opts", items.some(i => i.desc));
            items.forEach(i => {
                const it = document.createElement("button");
                it.type = "button";
                it.setAttribute("role", i.on == null ? "menuitem" : "menuitemradio");
                if (i.on != null) it.setAttribute("aria-checked", i.on ? "true" : "false");
                const t = document.createElement("span");
                t.className = "rb-ctx-t";
                t.textContent = tr(i.key);
                it.appendChild(t);
                if (i.desc) { const d = document.createElement("span"); d.className = "rb-ctx-d"; d.textContent = tr(i.desc); it.appendChild(d); }
                it.addEventListener("click", () => { closeCtx(); i.run(); });
                ctx.appendChild(it);
            });
            ctx.hidden = false;
            const w = ctx.offsetWidth, h = ctx.offsetHeight;
            ctx.style.left = Math.max(8, Math.min(alignRight ? x - w : x, window.innerWidth - w - 8)) + "px";
            ctx.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + "px";
        }
        document.addEventListener("contextmenu", e => {
            if (!live()) return;
            const qa = e.target.closest && e.target.closest(".rb-qa");
            const cmd = !qa && e.target.closest && e.target.closest("[data-rb-drag]");
            if (!qa && !cmd) return;
            e.preventDefault();
            const id = qa ? qa.dataset.for : cmd.id;
            const has = qat.includes(id);
            openMenu([{ key: has ? "ribbon.qatRemove" : "ribbon.qatAdd", run: () => (has ? qatRemove(id) : qatAdd(id)) }], e.clientX, e.clientY);
        });
        document.addEventListener("mousedown", e => {
            menuClosedBy = null;
            if (!ctx.hidden && !ctx.contains(e.target)) { menuClosedBy = e.target; closeCtx(); }
        }, true);
        document.addEventListener("keydown", e => { if (e.key === "Escape") closeCtx(); });
        window.addEventListener("scroll", closeCtx, true);

        // Ctrl+F1 folds / unfolds (as in Excel)
        document.addEventListener("keydown", e => {
            if (e.key !== "F1" || !(e.ctrlKey || e.metaKey) || !live()) return;
            e.preventDefault();
            setMin(!st.min, true);
        });
        // a shorter / taller window folds or unfolds, until the person chooses
        let rsz = 0;
        window.addEventListener("resize", () => {
            clearTimeout(rsz);
            rsz = setTimeout(() => {
                if (!live() || st.user) return;
                const was = st.min;
                autoMin();
                if (st.min !== was) { open = false; paint(); window.dispatchEvent(new Event("resize")); }
            }, 150);
        });

        // ---------- ScreenTips ----------
        const TIP = cfg.tips || {}, KEYS = cfg.keys || {};
        const tip = document.createElement("div");
        tip.className = "rb-tip";
        tip.setAttribute("role", "tooltip");
        tip.hidden = true;
        document.body.appendChild(tip);
        let tipTimer = 0, tipFor = null;
        const tipTarget = el => {
            const b = el && el.closest && ribbon && el.closest(`#${cfg.id} button, #${cfg.id} a`);
            if (!b || b.classList.contains("rb-tab")) return null;
            if (TIP[b.id] || TIP[b.dataset.for] || b === minBtn) return b;
            return cmdEls().find(c => c !== b && TIP[c.id] && c.contains(b)) || null;   // a part of a command (LD | CIF)
        };
        function hideTip() { clearTimeout(tipTimer); tipTimer = 0; tipFor = null; tip.hidden = true; }
        function showTip(b) {
            const src = b.dataset.for ? $(b.dataset.for) : b;
            if (!src) return;
            const label = b === minBtn ? b.getAttribute("aria-label") : labelOf(src);
            const desc = b === minBtn ? "" : tr(TIP[src.id]);
            const key = b === minBtn ? "Ctrl+F1" : (KEYS[src.id] || "");
            tip.textContent = "";
            const nm = document.createElement("b");
            nm.textContent = label;
            tip.appendChild(nm);
            if (desc) { const d = document.createElement("div"); d.className = "rb-tip-desc"; d.textContent = desc; tip.appendChild(d); }
            if (key) { const k = document.createElement("kbd"); k.textContent = key; tip.appendChild(k); }
            tip.hidden = false;
            const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
            tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
            tip.style.top = (r.bottom + 6 + h > window.innerHeight ? r.top - h - 6 : r.bottom + 6) + "px";
        }
        document.addEventListener("mouseover", e => {
            const b = tipTarget(e.target);
            if (b === tipFor) return;
            hideTip();
            if (!b) return;
            tipFor = b;
            if (b.title) { b.dataset.rbTitle = b.title; b.removeAttribute("title"); }   // not the browser's tooltip too
            tipTimer = setTimeout(() => { if (tipFor === b) showTip(b); }, 500);
        });
        ["mousedown", "scroll", "wheel"].forEach(ev => document.addEventListener(ev, hideTip, true));
        document.addEventListener("keydown", e => { if (e.key === "Escape") hideTip(); });
        function restoreTitles() {
            hideTip();
            document.querySelectorAll("[data-rb-title]").forEach(b => { b.title = b.dataset.rbTitle; delete b.dataset.rbTitle; });
        }
        window.addEventListener("cm-language-changed", () => {
            if (!live()) return;
            const keep = new Map(slots.map(([, g]) => [g, groupEls(g)]));   // before fill() detaches them
            fill();
            slots.forEach(([box, g]) => (keep.get(g) || groupEls(g)).forEach(el => box.appendChild(el)));
            renderQat(); paint();
        });

        wide.addEventListener?.("change", place);
        place();
        observeCmds();
        return { place: () => { place(); observeCmds(); }, isOn: live };
    }

    window.CMRibbon = { create };
})();
