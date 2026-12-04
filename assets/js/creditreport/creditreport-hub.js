// ========================================
// Credit Report hub — "Snapshot All" admin control.
// Consolidates the 4 per-report "Snapshot Now" buttons (Branch/Officer/
// Product/Location, each on its own Daily Monitoring page) into one
// button here, per explicit request 2026-10-07, so there is exactly one
// snapshot control in the whole Credit Report section. Runs all 4 reports' existing
// /snapshot/run endpoints in parallel (each report already knows its
// own current date internally — see crGridMergeDateKey() in each
// lib/creditreport-*.js) and shows one combined result.
// ========================================
const crHubToken =
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

const crHubLoggedInUser = JSON.parse(
    localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}"
);
const crHubIsAdmin = String(crHubLoggedInUser.role || "").toLowerCase() === "admin";

const t = (key, vars) => window.CMI18n ? CMI18n.t(key, vars) : key;

const CR_HUB_SNAPSHOT_TARGETS = [
    { label: () => t("creditreport.hub.targetBranch"), url: "/api/creditreport/summary/snapshot/run" },
    { label: () => t("creditreport.hub.targetOfficer"), url: "/api/creditreport/byco/snapshot/run" },
    { label: () => t("creditreport.hub.targetProduct"), url: "/api/creditreport/byproduct/snapshot/run" },
    { label: () => t("creditreport.hub.targetLocation"), url: "/api/creditreport/bylocation/snapshot/run" }
];

// "Refresh All T24" targets — just the 4 Daily History reports, each
// with a per-date T24 freeze (see lib/creditreport-*.js).
const CR_HUB_T24_REFRESH_TARGETS = [
    { label: () => t("creditreport.hub.targetBranch"), url: "/api/creditreport/summary/snapshot/refresh-t24-all" },
    { label: () => t("creditreport.hub.targetOfficer"), url: "/api/creditreport/byco/snapshot/refresh-t24-all" },
    { label: () => t("creditreport.hub.targetProduct"), url: "/api/creditreport/byproduct/snapshot/refresh-t24-all" },
    { label: () => t("creditreport.hub.targetLocation"), url: "/api/creditreport/bylocation/snapshot/refresh-t24-all" }
];

// toast.js declares CMToast with a top-level const (so not on window);
// the old showToast() call never existed, so
// the success / failure toast after Snapshot All / Refresh All T24
// silently never appeared.
function crHubToast(message, type) {
    if (typeof CMToast !== "undefined" && typeof CMToast.show === "function") {
        CMToast.show({ type, title: message, message: "", duration: 3500 });
    }
}

function crHubEscapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
}

function crHubFmtDateDMY(yyyymmdd) {
    if (!yyyymmdd) return "-";
    const [y, m, d] = yyyymmdd.split("-");
    return `${d}-${m}-${y}`;
}

async function crHubRunOneSnapshot(target) {
    try {
        const res = await fetch(`${API.BASE_URL}${target.url}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${crHubToken}`, "Content-Type": "application/json" },
            body: "{}"
        });
        const data = await res.json();
        if (data.ok) {
            return { label: target.label(), ok: true, date: data.date };
        }
        return { label: target.label(), ok: false, message: data.message || t("creditreport.hub.snapshotFailed") };
    } catch (e) {
        console.error(e);
        return { label: target.label(), ok: false, message: t("creditreport.hub.networkError") };
    }
}

function crHubRenderResults(results) {
    const okCount = results.filter(r => r.ok).length;
    document.getElementById("crHubSnapshotSummary").textContent =
        t("creditreport.hub.snapshotSavedCount", { ok: okCount, total: results.length });
    document.getElementById("crHubSnapshotRows").innerHTML = results.map(r =>
        `<div class="cr-hub-snapshot-row${r.ok ? " ok" : " fail"}">` +
            `<span class="cr-hub-snapshot-dot"></span>` +
            `<span class="cr-hub-snapshot-label">${crHubEscapeHtml(r.label)}</span>` +
            `<span class="cr-hub-snapshot-detail">${r.ok ? crHubFmtDateDMY(r.date) : crHubEscapeHtml(r.message)}</span>` +
        `</div>`
    ).join("");
    document.getElementById("crHubSnapshotResults").style.display = "block";
}

// Same shape as crHubRunOneSnapshot, but the endpoint returns a
// `refreshed` day count instead of a single `date`.
async function crHubRunOneT24Refresh(target) {
    try {
        const res = await fetch(`${API.BASE_URL}${target.url}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${crHubToken}`, "Content-Type": "application/json" },
            body: "{}"
        });
        const data = await res.json();
        if (data.ok) {
            return { label: target.label(), ok: true, refreshed: data.refreshed };
        }
        return { label: target.label(), ok: false, message: data.message || t("creditreport.hub.snapshotFailed") };
    } catch (e) {
        console.error(e);
        return { label: target.label(), ok: false, message: t("creditreport.hub.networkError") };
    }
}

// Reuses the same results panel as crHubRenderResults — whichever
// admin action ran most recently is what it shows. Each target
// refreshes just its single latest saved date now, so the detail
// shown is that date (or "no saved day yet" the first time, before
// any Daily History has ever been saved for that report).
function crHubRenderT24Results(results) {
    const okCount = results.filter(r => r.ok).length;
    document.getElementById("crHubSnapshotSummary").textContent =
        t("creditreport.hub.snapshotSavedCount", { ok: okCount, total: results.length });
    document.getElementById("crHubSnapshotRows").innerHTML = results.map(r =>
        `<div class="cr-hub-snapshot-row${r.ok ? " ok" : " fail"}">` +
            `<span class="cr-hub-snapshot-dot"></span>` +
            `<span class="cr-hub-snapshot-label">${crHubEscapeHtml(r.label)}</span>` +
            `<span class="cr-hub-snapshot-detail">${r.ok ? (r.refreshed ? crHubFmtDateDMY(r.date) : t("creditreport.hub.t24RefreshedNone")) : crHubEscapeHtml(r.message)}</span>` +
        `</div>`
    ).join("");
    document.getElementById("crHubSnapshotResults").style.display = "block";
}

// One "Export All" click handler shared by both buttons: the one in
// the admin toolbar (same row as Snapshot All / Refresh All T24, owner
// request 31/10/2026) and the standalone one under Credit Portfolio
// Intelligence for the "user" role, who never sees the admin toolbar.
function crHubWireExportButton(btnId, labelId) {
    const btn = document.getElementById(btnId);
    const label = document.getElementById(labelId);
    if (!btn || !label) return;
    btn.addEventListener("click", async () => {
        if (typeof window.crExportAll !== "function") return;
        btn.disabled = true;
        try {
            // Asks "latest data or a saved date" first; the label only
            // flips to running once that's confirmed.
            await window.crExportAll({
                onStart: () => {
                    label.removeAttribute("data-i18n");
                    label.textContent = t("creditreport.hub.running");
                }
            });
        } finally {
            btn.disabled = false;
            label.setAttribute("data-i18n", "creditreport.hub.exportAll");
            label.textContent = t("creditreport.hub.exportAll");
        }
    });
}

// Branch Meeting Report (beside Export All, owner 09/11/2026): latest
// data or a saved Daily History date, then the report page.
function crHubWireMeetingButton(btnId) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener("click", async () => {
        if (typeof window.crAskReportDate !== "function") { location.href = "MeetingReport.html"; return; }
        const choice = await window.crAskReportDate({
            title: t("creditreport.hub.meeting"),
            latestHint: t("creditreport.hub.meetingLatestHint"),
            dateHint: t("creditreport.hub.meetingDateHint"),
            okLabel: t("creditreport.hub.meetingOpen")
        });
        if (!choice) return;
        location.href = choice.asOf ? `MeetingReport.html?date=${encodeURIComponent(choice.asOf)}` : "MeetingReport.html";
    });
}

// Data dates (hub 3a, approved 24/11/2026): the latest NBC OS, NBC
// Overdue and T24 days, as the reports' own header shows them.
// Right after a big upload the server re-reads the data (minutes): it
// answers pending with the last days it knew; the card shows them with
// "preparing" and asks again every 15 s (owner, 02/12/2026).
// Owner, 04/12/2026: a page opened before an upload never asked again,
// so the message never showed. Now it also re-checks every minute while
// the page is shown (and on coming back to it), sending the last "v":
// while nothing changed the server answers { same: true } at once.
// "uploading" (chunks still landing) has its own message.
const CR_HUB_DATES_POLL_MS = 15000;
const CR_HUB_DATES_WATCH_MS = 60000;
let crHubDatesV = null;
let crHubDatesTimer = null;
let crHubDatesTries = 0;
function crHubDatesNext(ms) {
    clearTimeout(crHubDatesTimer);
    crHubDatesTimer = setTimeout(() => { if (!document.hidden) crHubLoadDates(); }, ms);
}
async function crHubLoadDates() {
    let next = CR_HUB_DATES_WATCH_MS;
    try {
        const q = crHubDatesV == null ? "" : `?v=${encodeURIComponent(crHubDatesV)}`;
        const res = await fetch(`${API.BASE_URL}/api/creditreport/data-dates${q}`, { headers: { Authorization: `Bearer ${crHubToken}` }, cache: "no-store" });
        const d = await res.json();
        if (!res.ok || !d.ok) return;
        if (d.same) return;
        const wasPending = document.getElementById("crHubDates").classList.contains("cr-hd-pending");
        crHubDatesV = d.pending ? null : (d.v ?? null);
        const has = v => v && v !== "-";
        const card = document.getElementById("crHubDates");
        // "02/12/2026 08:22" (T24) → the time on a small second line.
        const set = (id, v) => {
            const el = document.getElementById(id);
            if (!has(v)) { el.textContent = d.pending ? "…" : "-"; return; }
            const [day, ...rest] = String(v).split(" ");
            el.innerHTML = crHubEsc(day) + (rest.length ? `<small class="cr-hd-time">${crHubEsc(rest.join(" "))}</small>` : "");
        };
        set("crHubDateOs", d.os);
        set("crHubDateOd", d.overdue);
        set("crHubDateT24", d.t24);
        document.getElementById("crHubDateT24Item").hidden = !has(d.t24) && !d.pending;
        card.classList.toggle("cr-hd-pending", !!d.pending);
        const note = document.getElementById("crHubDatesPending");
        note.hidden = !d.pending;
        const msg = note.querySelector("[data-i18n]");
        msg.dataset.i18n = d.uploading ? "creditreport.hub.datesUploading" : "creditreport.hub.datesPending";
        msg.textContent = t(msg.dataset.i18n);
        card.hidden = !(d.pending || has(d.os) || has(d.overdue));
        if (d.pending) {
            crHubDatesTries++;
            next = CR_HUB_DATES_POLL_MS;
            crHubLoadUploads();
        } else {
            crHubDatesTries = 0;
            if (wasPending) crHubLoadUploads();
        }
    } catch (e) { /* the hub works without it */ }
    finally {
        if (crHubDatesTries <= 80) crHubDatesNext(next);
    }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) crHubDatesNext(300); });
crHubLoadDates();

// Uploads (owner, 02/12/2026): for each of the three, when it was last
// uploaded and by whom; every other dataset under "more" as a table
// (name · freshness pill · when / who), newest first, from
// GET /api/creditreport/upload-status.
const CR_HUB_UPLOAD_LABELS = {
    OverdueDG: "Overdue Digital", WO: "WO", WO_Col_GB: "WO Collect (GB)", WO_Col_CL: "WO Collect (CL)", WO_CL: "WO CL",
    ScheduleRepayments: "Schedule Repayments", ListBlocked: "List Blocked", ODOverdue: "OD Overdue",
    LoanPayoffReport: "Loan Payoff Report", CreditOfficer: "Credit Officer", Address: "Address",
    WrongAddress: "Wrong Address", Acc_Payroll: "Acc Payroll", NewRegister: "New Register",
    ListPartner: "List Partner", ListActiveOD: "List Active OD", DebitTurnOver: "Debit Turn Over", Prev_OS: "Prev OS"
};
const CR_HUB_FIXED = new Set(["OS", "Overdue", "ArreasT24ByCO"]);
const crHubP2 = n => String(n).padStart(2, "0");
function crHubClock(d) {
    let h = d.getHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12;
    return `${h}:${crHubP2(d.getMinutes())} ${ap}`;
}
// Whole calendar days between the upload and today (device clock).
function crHubDaysAgo(d) {
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    return Math.round((day(new Date()) - day(d)) / 86400000);
}
// Upload time in words: "ថ្ងៃនេះ 9:34 AM" / "ម្សិលមិញ 9:12 PM" /
// "28/11 4:05 PM" (this week) / "17/11/2026" (older).
function crHubWhen(iso, withDay) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return "";
    const n = crHubDaysAgo(d);
    const dm = `${crHubP2(d.getDate())}/${crHubP2(d.getMonth() + 1)}`;
    if (withDay && n <= 0) return t("creditreport.hub.today", { time: crHubClock(d) });
    if (withDay && n === 1) return t("creditreport.hub.yesterday", { time: crHubClock(d) });
    if (n <= 0) return crHubClock(d);
    if (n <= 7) return `${dm} ${crHubClock(d)}`;
    return `${dm}/${d.getFullYear()}`;
}
// Freshness pill for the "more" table: green today, amber up to 7
// days, grey older.
function crHubPill(iso) {
    const d = new Date(iso);
    const n = crHubDaysAgo(d);
    if (n <= 0) return { cls: "g", text: t("creditreport.hub.pillToday") };
    if (n === 1) return { cls: "a", text: t("creditreport.hub.pillYesterday") };
    if (n < 30) return { cls: n <= 7 ? "a" : "o", text: t("creditreport.hub.pillDays", { n }) };
    const m = Math.max(1, Math.floor(n / 30));
    return m < 12 ? { cls: "o", text: t("creditreport.hub.pillMonths", { n: m }) } : { cls: "o", text: t("creditreport.hub.pillYears", { n: Math.floor(m / 12) }) };
}
const crHubEsc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// "Last upload" cell: when on the first line, who (smaller) below.
function crHubUploadCell(s, withDay) {
    if (!s || !s.at) return `<span class="cr-hd-none">${crHubEsc(t("creditreport.hub.noUpload"))}</span>`;
    return `<span class="cr-hd-when">${crHubEsc(crHubWhen(s.at, withDay))}</span>` + (s.by ? `<small class="cr-hd-by">${crHubEsc(s.by)}</small>` : "");
}
async function crHubLoadUploads() {
    try {
        const res = await fetch(`${API.BASE_URL}/api/creditreport/upload-status`, { headers: { Authorization: `Bearer ${crHubToken}` } });
        const d = await res.json();
        if (!res.ok || !d.ok) return;
        const byKey = new Map((d.sources || []).map(s => [s.key, s]));
        document.querySelectorAll("#crHubDates .cr-hd-row[data-up]").forEach(row => {
            const s = byKey.get(row.dataset.up);
            const el = row.querySelector(".cr-hd-up");
            if (el && s) el.innerHTML = crHubUploadCell(s, true);
        });
        // Newest upload first; datasets with no data last (owner, 02/12/2026).
        const ms = s => (s.at ? Date.parse(s.at) || 0 : 0);
        const others = (d.sources || []).filter(s => !CR_HUB_FIXED.has(s.key)).sort((a, b) => ms(b) - ms(a));
        if (!others.length) return;
        const extra = document.getElementById("crHubDatesExtra");
        const more = document.getElementById("crHubDatesMore");
        const head = `<div class="cr-hd-head" aria-hidden="true"><span>${crHubEsc(t("creditreport.hub.colData"))}</span><span>${crHubEsc(t("creditreport.hub.colStatus"))}</span><span>${crHubEsc(t("creditreport.hub.colUpload"))}</span></div>`;
        extra.innerHTML = head + others.map(s => {
            const name = `<span class="cr-hd-name">${crHubEsc(CR_HUB_UPLOAD_LABELS[s.key] || s.key)}</span>`;
            if (!s.at) return `<div class="cr-hd-row cr-hd-sub cr-hd-empty">${name}<span class="cr-hd-up cr-hd-wide">${crHubUploadCell(s)}</span></div>`;
            const p = crHubPill(s.at);
            return `<div class="cr-hd-row cr-hd-sub">${name}<span><span class="cr-hd-pill cr-hd-pill-${p.cls}">${crHubEsc(p.text)}</span></span><span class="cr-hd-up">${crHubUploadCell(s)}</span></div>`;
        }).join("");
        const label = open => `${t(open ? "creditreport.hub.lessData" : "creditreport.hub.moreData", { n: others.length })} <span aria-hidden="true">▾</span>`;
        more.innerHTML = label(!extra.hidden);
        more.hidden = false;
        if (!more.dataset.wired) {
            more.dataset.wired = "1";
            more.addEventListener("click", () => {
                const open = extra.hidden;
                extra.hidden = !open;
                more.setAttribute("aria-expanded", String(open));
                more.classList.toggle("open", open);
                more.innerHTML = label(open);
            });
        }
        document.getElementById("crHubDates").hidden = false;
    } catch (e) { /* the hub works without it */ }
}
crHubLoadUploads();

// Credit Portfolio, Branch Meeting Report and Export All: admin and user
// only (owner, 31/10/2026); the server refuses every other role too.
// Snapshot All: admin only.
if (["admin", "user"].includes(String(crHubLoggedInUser.role || "").trim().toLowerCase())) {
    for (const id of ["crHubPortfolioTitle", "crHubPortfolio", "crHubMeetingTitle", "btnCrMeeting", "crHubTools"]) {
        document.getElementById(id).style.display = "";
    }
    crHubWireExportButton("btnCrExportAll", "crHubExportBtnLabel");
    crHubWireMeetingButton("btnCrMeeting");
}

if (crHubIsAdmin) {
    document.getElementById("btnCrSnapshotAll").style.display = "";

    document.getElementById("btnCrSnapshotResultsClose").addEventListener("click", () => {
        document.getElementById("crHubSnapshotResults").style.display = "none";
    });

    document.getElementById("btnCrSnapshotAll").addEventListener("click", async () => {
        const btn = document.getElementById("btnCrSnapshotAll");
        const label = document.getElementById("crHubSnapshotBtnLabel");
        btn.disabled = true;
        label.removeAttribute("data-i18n");
        label.textContent = t("creditreport.hub.running");
        document.getElementById("crHubSnapshotResults").style.display = "none";
        try {
            const results = await Promise.all(CR_HUB_SNAPSHOT_TARGETS.map(crHubRunOneSnapshot));
            crHubRenderResults(results);
            const allOk = results.every(r => r.ok);
            crHubToast(allOk ? t("creditreport.hub.snapshotAllSaved") : t("creditreport.hub.snapshotSomeFailed"),
                    allOk ? "success" : "error");
        } finally {
            btn.disabled = false;
            label.setAttribute("data-i18n", "creditreport.hub.snapshotAll");
            label.textContent = t("creditreport.hub.snapshotAll");
        }
    });

    // Admin escape hatch for the per-date T24 freeze (see each
    // lib/creditreport-*.js's own comment): refreshes T24 for just the
    // latest already-saved Daily History date, across all 4 reports in
    // one click, instead of one admin click per row on each report's
    // own history table. T24 and NBC OS are two separate uploads (see
    // runBranchDailySnapshotNow's own comment) — the confirm below
    // exists because refreshing T24 against a stale OS-driven latest
    // day is a likely admin mistake, not because this action touches OS
    // data itself.
    document.getElementById("btnCrRefreshAllT24").addEventListener("click", async () => {
        if (!confirm(t("creditreport.hub.confirmRefreshAllT24"))) return;

        const btn = document.getElementById("btnCrRefreshAllT24");
        const label = document.getElementById("crHubRefreshBtnLabel");
        btn.disabled = true;
        label.removeAttribute("data-i18n");
        label.textContent = t("creditreport.hub.refreshingT24");
        document.getElementById("crHubSnapshotResults").style.display = "none";
        try {
            const results = await Promise.all(CR_HUB_T24_REFRESH_TARGETS.map(crHubRunOneT24Refresh));
            crHubRenderT24Results(results);
            const allOk = results.every(r => r.ok);
            crHubToast(allOk ? t("creditreport.hub.t24RefreshAllDone") : t("creditreport.hub.t24RefreshSomeFailed"),
                    allOk ? "success" : "error");
        } finally {
            btn.disabled = false;
            label.setAttribute("data-i18n", "creditreport.hub.refreshAllT24");
            label.textContent = t("creditreport.hub.refreshAllT24");
        }
    });
}
