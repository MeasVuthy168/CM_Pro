/* Login – PC (owner 20/12/2026, L1): on a wide screen the form sits in
   one wide card next to the branch picture, with the CM Pro robot
   standing at the bottom centre of the building. The robot (and its
   scripts) load only on a wide screen, so phones fetch nothing extra.
   The layout itself is CSS (assets/css/login.css, .lg-split). */
(function () {
  "use strict";
  const slot = document.getElementById("loginRobotSlot");
  const pinSlot = document.getElementById("pinRobotSlot"); // the PIN screen's card (P1)
  const setupSlot = document.getElementById("pinSetupRobotSlot"); // the PIN setup card (S1)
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
      for (const s of [slot, pinSlot, setupSlot]) {
        if (!s) continue;
        const robot = await window.embedCMProRobot(s, { src: "/CM_Pro/assets/images/robot.svg" });
        if (robot && robot.startWelcomeLoop) robot.startWelcomeLoop();
      }
    } catch (e) {
      slot.hidden = true; // the picture alone is fine
      if (pinSlot) pinSlot.hidden = true;
      if (setupSlot) setupSlot.hidden = true;
    }
  }
  start();
  if (wide.addEventListener) wide.addEventListener("change", start);
  else if (wide.addListener) wide.addListener(start);

  // Under the card: the real app version (the latest SVG_CreditMonitoring
  // upload, e.g. 8.1.5) and the date it was released, from the backend's
  // public endpoint (no sign-in needed; only those two fields).
  const t = (k, v) => { const s = window.CMI18n ? CMI18n.t(k) : k; return s.replace(/\{(\w+)\}/g, (_, n) => (v && v[n] != null ? v[n] : "")); };
  let info = null;
  function paintFoot() {
    if (!info) return;
    document.querySelectorAll(".lg-foot-ver").forEach(el => { el.textContent = info.v ? t("login.footVersion", { v: info.v }) : ""; });
    document.querySelectorAll(".lg-foot-date").forEach(el => { el.textContent = info.d ? t("login.footReleased", { d: info.d }) : ""; });
  }
  async function loadFoot() {
    try {
      if (!window.API || !API.BASE_URL) return;
      const r = await fetch(`${API.BASE_URL}/api/app/version/public`);
      if (!r.ok) return;
      const d = await r.json();
      if (!d || !d.ok || !d.hasVersion) return;
      const at = new Date(d.releasedAt || "");
      const pad = n => String(n).padStart(2, "0");
      info = { v: d.version || "", d: isNaN(at.getTime()) ? "" : `${pad(at.getDate())}/${pad(at.getMonth() + 1)}/${at.getFullYear()}` };
      paintFoot();
    } catch (e) { /* the internal-use line alone is fine */ }
  }
  window.addEventListener("cm-language-changed", () => setTimeout(paintFoot, 0));
})();
