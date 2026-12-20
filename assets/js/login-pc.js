/* Login – PC (owner 20/12/2026, L1): on a wide screen the form sits in
   one wide card next to the branch picture, with the CM Pro robot
   standing at the bottom centre of the building. The robot (and its
   scripts) load only on a wide screen, so phones fetch nothing extra.
   The layout itself is CSS (assets/css/login.css, .lg-split). */
(function () {
  "use strict";
  const slot = document.getElementById("loginRobotSlot");
  if (!slot || !window.matchMedia) return;
  const wide = matchMedia("(min-width:1024px) and (min-height:600px)");
  let started = false;
  const load = src => new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = ok;
    s.onerror = no;
    document.head.appendChild(s);
  });
  async function start() {
    if (started || !wide.matches) return;
    started = true;
    loadFoot();
    try {
      if (!window.CMProRobotAnimator) await load("/CM_Pro/assets/js/robot-animator.js");
      if (!window.embedCMProRobot) await load("/CM_Pro/assets/js/robot-embed.js");
      const robot = await window.embedCMProRobot(slot, { src: "/CM_Pro/assets/images/robot.svg" });
      if (robot && robot.startWelcomeLoop) robot.startWelcomeLoop();
    } catch (e) {
      slot.hidden = true; // the picture alone is fine
    }
  }
  start();
  if (wide.addEventListener) wide.addEventListener("change", start);
  else if (wide.addListener) wide.addListener(start);

  // Under the card: the web app's version (SW_VERSION in service-worker.js,
  // bumped on every release) and its release date (that file's
  // Last-Modified, i.e. when GitHub Pages published it). The service
  // worker never caches its own file, so this is always the live one.
  const t = (k, v) => { const s = window.CMI18n ? CMI18n.t(k) : k; return s.replace(/\{(\w+)\}/g, (_, n) => (v && v[n] != null ? v[n] : "")); };
  let info = null;
  function paintFoot() {
    const ver = document.getElementById("loginFootVer"), day = document.getElementById("loginFootDate");
    if (!ver || !day || !info) return;
    ver.textContent = info.v ? t("login.footVersion", { v: info.v }) : "";
    day.textContent = info.d ? t("login.footReleased", { d: info.d }) : "";
  }
  async function loadFoot() {
    try {
      const r = await fetch("/CM_Pro/service-worker.js", { cache: "no-store" });
      if (!r.ok) return;
      const m = (await r.text()).match(/SW_VERSION\s*=\s*["']v?([\w.-]+)["']/);
      const lm = new Date(r.headers.get("Last-Modified") || "");
      const pad = n => String(n).padStart(2, "0");
      info = { v: m ? m[1] : "", d: isNaN(lm.getTime()) ? "" : `${pad(lm.getDate())}/${pad(lm.getMonth() + 1)}/${lm.getFullYear()}` };
      paintFoot();
    } catch (e) { /* the internal-use line alone is fine */ }
  }
  window.addEventListener("cm-language-changed", () => setTimeout(paintFoot, 0));
})();
