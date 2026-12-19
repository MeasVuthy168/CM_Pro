/* =====================================================
   admin-viewpc.js — Admin › View as PC (owner 19/12/2026)
   One switch + the width, saved on this device only:
   localStorage cm_view_pc = "1366" | "1600" | "1920" (off = removed).
   shared/touch-polish.js reads it in every page's <head>.
   ===================================================== */
(function () {
    const KEY = "cm_view_pc";
    const tr = (k, v) => (window.CMI18n ? CMI18n.t(k, v) : k);
    const sw = document.getElementById("vpSwitch");
    const now = document.getElementById("vpNow");
    const radios = [...document.querySelectorAll('input[name="vpW"]')];
    const get = () => { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
    const set = v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) { /* private mode */ } };
    const width = () => (radios.find(r => r.checked) || {}).value || "1600";
    const realPc = !window.CM_VIEW_PC && window.matchMedia("(hover:hover) and (pointer:fine)").matches;

    function paint() {
        const v = get();
        const on = !!v;
        sw.classList.toggle("adm-toggle-on", on);
        sw.setAttribute("aria-checked", String(on));
        if (v) radios.forEach(r => { r.checked = r.value === v; });
        now.textContent = realPc ? tr("admin.viewPc.nowRealPc")
            : on ? tr("admin.viewPc.nowOn", { w: v }) : tr("admin.viewPc.nowOff");
        now.classList.toggle("vp-now-on", on);
    }
    // the page itself switches at once (reload: the <head> hook runs again)
    const apply = () => { setTimeout(() => location.reload(), 150); };

    sw.addEventListener("click", () => { set(get() ? "" : width()); paint(); apply(); });
    radios.forEach(r => r.addEventListener("change", () => { if (get()) { set(r.value); paint(); apply(); } }));
    paint();
    window.addEventListener("cm-language-changed", paint);
})();
