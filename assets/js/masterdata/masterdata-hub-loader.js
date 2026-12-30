// Edit Out-of-Area Arrears changes data, so like uploads it's only for
// Admin / User (the backend's canUpload); other roles don't get the card.
(function () {
    let role = "";
    try {
        role = String(JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").role || "").toLowerCase();
    } catch (e) {}
    if (role !== "admin" && role !== "user") document.getElementById("mdOutAreaCard")?.remove();
    // Upload OS (dry run): uploads are Admin / User only (canUpload).
    if (role !== "admin" && role !== "user") document.getElementById("mdOsUploadCard")?.remove();
    if (role !== "admin" && role !== "user") document.getElementById("mdOvdUploadCard")?.remove();
    // Monthly Plan: admin only (the backend's /api/admin/monthly-plan).
    if (role !== "admin") document.getElementById("mdPlanCard")?.remove();
    // Account Blocking: admin only (the backend's /api/accblocking/*).
    if (role !== "admin") document.getElementById("mdAccBlockingCard")?.remove();
})();

// =========================
// COMPONENT LOADER
// =========================
let loaded = 0;
async function loadComponent(id, file) {
    try {
        const useCache = id !== "topbar-container";
        const cached = useCache ? sessionStorage.getItem("comp_" + id) : null;
        if (cached) {
            document.getElementById(id).innerHTML = cached;
        } else {
            const response = await fetch(file);
            const html = await response.text();
            document.getElementById(id).innerHTML = html;
            if (useCache) {
                sessionStorage.setItem("comp_" + id, html);
            }
        }
        if (id === "topbar-container") {
            initTopbar({
                titleKey: "masterdata.hub.title",
                showBack: true,
                showLogo: false,
                showProfile: false
            });

            // This hub always belongs under the dashboard, same as the
            // Credit Report hub's own loader — send Back there explicitly
            // instead of the default history.back().
            const backBtn = document.getElementById("topbarBackBtn");
            if (backBtn) {
                backBtn.onclick = () => cmNav.back("/CM_Pro/index.html");
            }
        }
    } catch (error) {
        console.error(error);
    } finally {
        loaded++;
        if (loaded >= 2) {
            setTimeout(() => {
                if (typeof hideGlobalSplash === "function") {
                    hideGlobalSplash();
                }
            }, 300);
        }
    }
}
// =========================
// OFFLINE DETECT
// =========================
function updateOnlineStatus() {
    const banner = document.getElementById("offlineBanner");
    if (banner) {
        banner.style.display = navigator.onLine ? "none" : "block";
    }
}
window.addEventListener("online", updateOnlineStatus);
window.addEventListener("offline", updateOnlineStatus);
updateOnlineStatus();
// =========================
// LOAD COMPONENTS
// =========================
loadComponent("topbar-container", "/CM_Pro/components/topbar.html");
loadComponent("bottomnav-container", "/CM_Pro/components/bottomnav.html");
// =========================
// NOTIFICATION BADGE
// =========================
setTimeout(() => {
    if (typeof loadNotificationBadge === "function") {
        loadNotificationBadge();
    }
}, 500);
