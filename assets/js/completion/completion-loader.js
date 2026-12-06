// =========================
// Completion pages: topbar + bottom nav, offline banner, badge.
// <body data-title-key="…" data-back="/CM_Pro/…"> sets the title and
// where Back goes (the hub → Home, Loan Completed → the hub).
// =========================
(function () {
  let loaded = 0;
  async function loadComponent(id, file) {
    try {
      const useCache = id !== "topbar-container";
      const cached = useCache ? sessionStorage.getItem("comp_" + id) : null;
      if (cached) {
        document.getElementById(id).innerHTML = cached;
      } else {
        const html = await (await fetch(file)).text();
        document.getElementById(id).innerHTML = html;
        if (useCache) sessionStorage.setItem("comp_" + id, html);
      }
      if (id === "topbar-container") {
        initTopbar({ titleKey: document.body.dataset.titleKey || "dashboard.completion", showBack: true, showLogo: false, showProfile: false });
        const back = document.getElementById("topbarBackBtn");
        const to = document.body.dataset.back;
        if (back && to && window.cmNav) back.onclick = () => cmNav.back(to);
        // The page's own ⋮ menu (Loan Completed) goes to the topbar's right,
        // as Daily Arrear does.
        const menuWrap = document.getElementById("arrearsMenuWrap");
        const right = document.querySelector("#topbar-container .topbar-right");
        if (menuWrap && right) right.insertBefore(menuWrap, right.firstChild);
      }
    } catch (e) {
      console.error(e);
    } finally {
      loaded++;
      if (loaded >= 2) setTimeout(() => { if (typeof hideGlobalSplash === "function") hideGlobalSplash(); }, 300);
    }
  }
  function updateOnlineStatus() {
    const banner = document.getElementById("offlineBanner");
    if (banner) banner.style.display = navigator.onLine ? "none" : "block";
  }
  window.addEventListener("online", updateOnlineStatus);
  window.addEventListener("offline", updateOnlineStatus);
  updateOnlineStatus();
  loadComponent("topbar-container", "/CM_Pro/components/topbar.html");
  loadComponent("bottomnav-container", "/CM_Pro/components/bottomnav.html");
  setTimeout(() => { if (typeof loadNotificationBadge === "function") loadNotificationBadge(); }, 500);
})();
