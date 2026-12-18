// =========================================================
// hub-pc.js — computers: the Name | Description header over each list
// of a hub (assets/css/hub-pc.css). Hidden on phones.
// =========================================================
(function () {
    const t = k => (window.CMI18n ? CMI18n.t(k) : k);
    const heads = [];
    document.querySelectorAll(".md-hub-list, .cr-hub-grid").forEach(list => {
        const h = document.createElement("div");
        h.className = "hx-head";
        h.setAttribute("aria-hidden", "true");
        list.insertBefore(h, list.firstChild);
        heads.push(h);
    });
    const paint = () => heads.forEach(h => { h.innerHTML = `<span>${t("hub.pc.name")}</span><span>${t("hub.pc.desc")}</span>`; });
    paint();
    window.addEventListener("cm-language-changed", paint);
})();
