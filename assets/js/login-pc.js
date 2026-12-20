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
})();
