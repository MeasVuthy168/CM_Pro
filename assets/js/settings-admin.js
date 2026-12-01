// Settings › Admin (owner, 01/12/2026): the way back to the Admin pages,
// shown only when the server-signed token's role is admin (the editable
// loggedInUser copy is not used). Showing it is only a convenience: the
// Admin pages check the token again, ask the PIN / fingerprint
// (config/session.js), and every /api/admin/* call is refused by the
// server for anyone else.
(function () {
    function tokenRole() {
        try {
            const tok = localStorage.getItem("token") || sessionStorage.getItem("token") || "";
            const part = tok.split(".")[1];
            if (!part) return "";
            const json = decodeURIComponent(atob(part.replace(/-/g, "+").replace(/_/g, "/"))
                .split("").map(c => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(""));
            const p = JSON.parse(json);
            if (p.exp && Date.now() >= p.exp * 1000) return "";
            return String(p.role || "").toLowerCase();
        } catch (e) { return ""; }
    }
    const box = document.getElementById("settingsAdminSection");
    if (box) box.hidden = tokenRole() !== "admin";
})();
