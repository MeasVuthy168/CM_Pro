/* Tools – PC layout (owner, 18/12/2026): an empty-state box on the right
   until the first result (assets/css/tools-pc.css shows it only under
   html.cm-shell while #resultCard is hidden). */
(function () {
  "use strict";
  const res = document.getElementById("resultCard");
  if (!res || res.parentElement.querySelector(".tl-empty")) return;
  const box = document.createElement("div");
  box.className = "tl-empty";
  box.setAttribute("aria-hidden", "true");
  const ic = document.createElement("span");
  ic.className = "tl-empty-ic";
  ic.textContent = "🧮";
  const tx = document.createElement("span");
  tx.setAttribute("data-i18n", "tools.pc.empty");
  const paint = () => {
    tx.textContent = (window.CMI18n && CMI18n.t("tools.pc.empty")) || "";
  };
  box.append(ic, tx);
  res.before(box);
  paint();
  document.addEventListener("cm-language-changed", paint);
})();
