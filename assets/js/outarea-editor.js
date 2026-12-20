// =========================================================
// EDIT OUT-OF-AREA ARREARS — កែសម្រួលឥណទានយឺតយ៉ាវក្រៅតំបន់
// List -> pick one customer -> reassign Branch/CO -> Save.
//
// Shared by two pages, which both carry the same markup (same IDs):
//   - Daily Arrears (pages/arrears) — as a modal, opened from Work to
//     complete > NoCoRespone; rows come from the page's arrears data.
//   - Master Data > Edit Out-of-Area Arrears (pages/masterdata/outarea.html)
//     — as its own page; rows come from /api/arreast24byco/outarea.
// Each page calls OutAreaEditor.init(host) once, where host gives:
//   token()               JWT for API calls
//   getCandidateRows()    rows to list in "To edit" (NoCoRespone filtered here)
//   getAllRows()          rows to match saved records against ("Edited")
//   getOfficerNames(br)   officer (CO Response) names for a branch
//   canEdit               upload roles only (Admin / User); else read-only
//   onSaved(), onClose()  optional page hooks
//   formatDateTime(v)     optional, the page's own date-time format
//
// Field mapping confirmed against the VBA (frmOutArea + modCM_Syn's
// Upload_WrongAddress, firstCol="B" lastCol="D"):
//   LD-CIF          -> row.concate   (VBA's "LD_CIF" is this same
//                       Concate/AG column, also used as the Reason
//                       Arrear key on Daily Arrears)
//   Name            -> row.customer
//   Address         -> row.location
//   Account Loan    -> row.accountLoan
//   Current Branch  -> row.branch
//   Current CO      -> row.coId
// Saved as values=[ldCif, newBranch, newCoResponse] into the SAME
// "wrongaddress" Mongo collection the VBA bulk-uploads to.
// =========================================================

(function () {
    const t = (key) => (window.CMI18n ? CMI18n.t(key) : key);
    const tf = (key, vars) => Object.entries(vars || {}).reduce((str, [k, v]) => str.replace(`{${k}}`, v), t(key));

    function notify(message, type = "info") {
        if (typeof CMToast !== "undefined" && CMToast.show) {
            CMToast.show({ type, title: message, message: "", duration: 3000 });
        } else {
            alert(message);
        }
    }

    function escapeHtml(text) {
        const div = document.createElement("div");
        div.textContent = text == null ? "" : String(text);
        return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function classRowCssClass(classValue) {
        switch (classValue) {
            case "Loss": return "row-class-loss";
            case "Doubtful": return "row-class-doubtful";
            case "Sub Standard":
            case "Sub-Standard": return "row-class-substandard";
            case "Special Mention": return "row-class-specialmention";
            default: return "";
        }
    }

    function arrFormatAmount(value) {
        const n = parseFloat(String(value ?? "").replace(/,/g, ""));
        if (!Number.isFinite(n)) return value || "-";
        return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function normalizeOfficerId(id) {
        return String(id || "").trim().replace(/^0+/, "");
    }

    // "2026-10-19 04:06 PM", Cambodia time — unless the page has its own.
    function defaultDateTime(value) {
        const d = new Date(value);
        if (!value || isNaN(d)) return value || "";
        const k = new Date(d.getTime() + 7 * 3600 * 1000);
        const pad = n => String(n).padStart(2, "0");
        let h = k.getUTCHours();
        const ampm = h >= 12 ? "PM" : "AM";
        h = h % 12 || 12;
        return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ${pad(h)}:${pad(k.getUTCMinutes())} ${ampm}`;
    }

    let host = null;
    const fmtDateTime = v => (host && host.formatDateTime ? host.formatDateTime(v) : defaultDateTime(v));
    const api = { normalizeOfficerId, officerNames: () => null };

    api.init = function init(h) {
        host = h;
        document.getElementById("outAreaCard")?.classList.toggle("oa-readonly", !host.canEdit);

        let outAreaSelectedRow = null;
        // The picked loans edited in turn (To edit, "Edit (N)"): { rows, i }.
        let oaQueue = null;

        let outAreaViewMode = "candidates"; // "candidates" | "edited"

        function getOutAreaCandidates(searchTerm) {
            const q = (searchTerm || "").trim().toLowerCase();
            return host.getCandidateRows().filter(row => {
                if (!row.concate) return false; // no LD-CIF/Concate key, nothing to reassign

                // Base filter: only customers flagged with the "NoCoRespone" marker
                // in their coResponse field — matches the VBA's own default view
                // (btnShowLastBackup_Click presets its search to this same text).
                if (!(row.coResponse || "").toLowerCase().includes("nocorespone")) return false;

                if (!q) return true;
                return (row.customer || "").toLowerCase().includes(q)
                    || (row.concate || "").toLowerCase().includes(q)
                    || (row.branch || "").toLowerCase().includes(q);
            });
        }

        // Web equivalent of VBA's "Show Last Backup" — everyone who already has a
        // saved reassignment, fetched from the server (not client-side data, since
        // WrongAddress records aren't part of the arrears rows already in memory).
        async function fetchOutAreaEditedItems(searchTerm) {
            const params = new URLSearchParams();
            if (searchTerm) params.set("keyword", searchTerm);
            params.set("limit", "2000"); // matches the backend's max cap — shows the full list, not just the newest 500

            const res = await fetch(`${API.BASE_URL}/api/wrongaddress/list?${params.toString()}`, {
                headers: { Authorization: `Bearer ${host.token()}` }
            });
            const data = await res.json();
            if (!data.ok) throw new Error(data.message || "Failed to load edited list.");
            return data;
        }

        let outAreaBranchFilter = ""; // quick branch chip on the list ("" = all)

        // "LD2400000|1000000" -> "LD2400000 · CIF 1000000"
        function formatLdCif(ldCif) {
            const [ld, cif] = String(ldCif || "").split("|");
            return cif ? `${ld} · CIF ${cif}` : String(ldCif || "");
        }

        // The Edited tab's count, without waiting for the tab to be opened.
        function refreshOutAreaEditedCount() {
            fetchOutAreaEditedItems("").then(d => setOutAreaTabCount("edited", (d.items || []).length)).catch(() => {});
        }

        function setOutAreaTabCount(view, n) {
            const el = document.getElementById(view === "edited" ? "oaTabEditedCount" : "oaTabCandidatesCount");
            if (el) el.textContent = Number.isFinite(n) ? n.toLocaleString() : "";
            if (host.onCounts) host.onCounts(view, n);
        }

        // Branch chips with a count each; tapping one narrows the list.
        function renderOutAreaBranchFilter(entries) {
            const wrap = document.getElementById("outAreaBranchFilter");
            if (!wrap) return;
            const counts = new Map();
            entries.forEach(e => {
                const b = e.thirdCol || "-";
                counts.set(b, (counts.get(b) || 0) + 1);
            });
            if (outAreaBranchFilter && !counts.has(outAreaBranchFilter)) outAreaBranchFilter = "";
            if (counts.size < 2 && !outAreaBranchFilter && !oaSplit()) { wrap.innerHTML = ""; return; }
            const chip = (value, label, n) => `
                <button type="button" class="oa-filter-chip ${outAreaBranchFilter === value ? "active" : ""}" data-branch="${escapeHtml(value)}">
                    ${escapeHtml(label)} <span>${n.toLocaleString()}</span>
                </button>`;
            wrap.innerHTML = chip("", t("arrears.optionAll"), entries.length) +
                [...counts.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([b, n]) => chip(b, b, n)).join("");
        }

        function applyOutAreaBranchFilter(entries) {
            renderOutAreaBranchFilter(entries);
            return outAreaBranchFilter ? entries.filter(e => (e.thirdCol || "-") === outAreaBranchFilter) : entries;
        }

        document.getElementById("outAreaBranchFilter")?.addEventListener("click", (e) => {
            const chip = e.target.closest("[data-branch]");
            if (!chip) return;
            outAreaBranchFilter = chip.dataset.branch;
            renderOutAreaList();
        });

        async function renderOutAreaList() {
            const searchTerm = document.getElementById("outAreaSearch").value;
            const tbody = document.getElementById("outAreaTbody");

            if (outAreaViewMode === "candidates") {
                document.getElementById("outAreaSelectBar").hidden = true;
                // picks stay through search / filters (tab change, Cancel, Save clear them)
                if (!searchTerm.trim()) setOutAreaTabCount("candidates", getOutAreaCandidates("").length);
                const all = getOutAreaCandidates(searchTerm).map(row => ({
                    customer: row.customer,
                    ldCif: row.concate,
                    thirdCol: row.branch,
                    row // full row object, ready for selectOutAreaCustomer as-is
                }));
                const rows = applyOutAreaBranchFilter(all);
                renderOutAreaRows(rows, rows.length, `NoCoRespone: ${rows.length.toLocaleString()} នាក់`, false);
                return;
            }

            // "edited" mode
            document.getElementById("outAreaSelectBar").hidden = false;
            tbody.innerHTML = `<div class="oa-empty">${escapeHtml(t("arrears.oaLoadingEdited"))}</div>`;
            document.getElementById("outAreaListSubtitle").textContent = "";

            // % bar for the whole load (saved list, then the OS check of
            // anything not in the loaded rows, chunk by chunk) — not while
            // typing a search, which re-runs this on every keystroke.
            const withProgress = !searchTerm.trim() && typeof showAppLoading === "function";
            const progress = (pct, sub) => {
                if (withProgress && typeof setAppLoadingProgress === "function") setAppLoadingProgress(pct, sub);
            };
            if (withProgress) showAppLoading(t("arrears.oaLoadingEdited"), { progress: true, key: "outarea:edited" });

            try {
                const data = await fetchOutAreaEditedItems(searchTerm);
                const items = data.items || [];
                if (!searchTerm.trim()) setOutAreaTabCount("edited", items.length);

                const allRows = host.getAllRows();
                // For anything not in currently-loaded arrears data, batch-lookup
                // the REAL data from OS — exactly what the VBA's own VLOOKUP does.
                // Found in OS -> real Name/Address/Branch. Not found -> "Paid off".
                // (No more invented placeholder text — your VBA only has these two
                // outcomes, so the web version shouldn't show a third made-up one.)
                const missingLdCifs = items
                    .filter(item => !allRows.find(r => r.concate === item.ldCif))
                    .map(item => item.ldCif);
                progress(missingLdCifs.length ? 20 : 95, missingLdCifs.length ? `${t("arrears.oaCheckingOs")} 0 / ${missingLdCifs.length.toLocaleString()}` : "");
                const { items: osLookup, failedLdCifs } = await fetchOsLookupBatch(missingLdCifs, (done, total) =>
                    progress(20 + 75 * done / total, `${t("arrears.oaCheckingOs")} ${done.toLocaleString()} / ${total.toLocaleString()}`));

                if (failedLdCifs.size > 0) {
                    notify(`ការត្រួតពិនិត្យ OS បរាជ័យសម្រាប់ ${failedLdCifs.size} កំណត់ត្រា — មិនបានចាត់ថ្នាក់ជា Paid off ទេ (ដើម្បីជៀសវាងកំហុស)`, "error");
                }

                const mapped = items.map(item => {
                    const liveRow = allRows.find(r => r.concate === item.ldCif);
                    const osMatch = osLookup[item.ldCif];
                    const lookupFailed = failedLdCifs.has(item.ldCif);
                    // Only ever mark "Paid off" when the OS check actually ran and
                    // genuinely found nothing — never as a side effect of a failed
                    // request. A failed check falls back to the same honest "not
                    // currently in arrears, status unknown" state instead.
                    // Typed in by hand ahead of time: not in arrears or OS
                    // YET is expected, so it's "pre-entered", never "Paid off"
                    // (which the quick select would offer to delete).
                    const preEntered = !!item.manual && !liveRow && !osMatch && !lookupFailed;
                    const isPaidOff = !liveRow && !osMatch && !lookupFailed && !item.manual;

                    const row = liveRow || (osMatch
                        ? {
                            concate: item.ldCif,
                            customer: osMatch.name || "(គ្មានឈ្មោះក្នុង OS)",
                            location: osMatch.address || "",
                            accountLoan: "",
                            branch: osMatch.branch || item.newBranch,
                            branchCode: osMatch.branchCode || "",
                            coId: osMatch.coOwner || item.newCoResponse,
                            coResponse: osMatch.coOwner || item.newCoResponse
                        }
                        : {
                            concate: item.ldCif,
                            customer: lookupFailed ? "(មិនអាចត្រួតពិនិត្យបាន)" : preEntered ? t("arrears.oaPreEntered") : "Paid off (បានទូទាត់)",
                            location: "",
                            accountLoan: "",
                            branch: item.newBranch,
                            coId: item.newCoResponse,
                            coResponse: item.newCoResponse
                        });
                    return {
                        customer: row.customer,
                        ldCif: item.ldCif,
                        thirdCol: item.newBranch,
                        newCo: item.newCoResponse,
                        uploadedBy: item.uploadedBy,
                        updatedAt: item.updatedAt,
                        isPaidOff,
                        manual: !!item.manual,
                        row
                    };
                });

                outAreaPaidOffLdCifs = new Set(mapped.filter(m => m.isPaidOff).map(m => m.ldCif));
                const shown = applyOutAreaBranchFilter(mapped);
                outAreaLastEdited = { shown, subtitle: buildEditedSubtitle(shown) };
                paintPaidOffButton(shown);
                renderEditedFromCache();
            } catch (err) {
                console.error("[outArea] fetch edited list failed:", err);
                tbody.innerHTML = `<div class="oa-empty">មិនអាចផ្ទុកទិន្នន័យបានទេ</div>`;
            } finally {
                if (withProgress && typeof hideAppLoading === "function") hideAppLoading();
            }
        }

        // Chunked (200 at a time) and resilient — a slow/failed chunk no longer
        // silently marks everything in it as "Paid off". Each ldCif that couldn't
        // actually be checked comes back in failedLdCifs so the caller can show an
        // honest "unknown" state instead of a confident wrong answer.
        async function fetchOsLookupBatch(ldCifs, onProgress) {
            const CHUNK_SIZE = 200;
            const items = {};
            const failedLdCifs = new Set();

            for (let i = 0; i < ldCifs.length; i += CHUNK_SIZE) {
                const chunk = ldCifs.slice(i, i + CHUNK_SIZE);
                try {
                    const res = await fetch(`${API.BASE_URL}/api/grid/lookup-batch`, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${host.token()}`
                        },
                        body: JSON.stringify({ ldCifs: chunk })
                    });
                    const data = await res.json();
                    if (data.ok) {
                        Object.assign(items, data.items || {});
                    } else {
                        chunk.forEach(c => failedLdCifs.add(c));
                    }
                } catch (err) {
                    console.error("[outArea] OS lookup-batch chunk failed:", err);
                    chunk.forEach(c => failedLdCifs.add(c));
                }
                if (onProgress) onProgress(Math.min(i + CHUNK_SIZE, ldCifs.length), ldCifs.length);
            }

            return { items, failedLdCifs };
        }

        function buildEditedSubtitle(mapped) {
            const paidOffCount = mapped.filter(m => m.isPaidOff).length;
            const unknownCount = mapped.filter(m => m.customer === "(មិនអាចត្រួតពិនិត្យបាន)").length;
            let text = tf("arrears.oaEditedCount", { n: mapped.length.toLocaleString() });
            if (paidOffCount > 0) text += " · " + tf("arrears.oaPaidOffCount", { n: paidOffCount.toLocaleString() });
            if (unknownCount > 0) text += " · " + tf("arrears.oaUnknownCount", { n: unknownCount.toLocaleString() });
            return text;
        }

        let outAreaSelectedForDelete = new Set(); // LD-CIFs picked: To edit = edit together, Edited = delete
        let outAreaPaidOffLdCifs = new Set();     // LD-CIFs marked "Paid off" in the current render — powers the quick "select all Paid off" action
        // The last rendered Edited list, so a pick / sort doesn't re-fetch it.
        let outAreaLastEdited = null; // { shown, subtitle }

        function renderEditedFromCache() {
            if (!outAreaLastEdited) return;
            const { shown, subtitle } = outAreaLastEdited;
            renderOutAreaRows(shown, shown.length, subtitle, true);
        }

        // Kept for the old callers; picks live on both tabs.
        function setOutAreaSelectMode(on, rerender = true) {
            if (!on) outAreaSelectedForDelete.clear();
            if (rerender && outAreaViewMode === "edited") renderEditedFromCache();
            else paintPicks();
        }

        // "Select Paid off (14)" — hidden when the list has none.
        function paintPaidOffButton(shown) {
            const btn = document.getElementById("btnOutAreaSelectPaidOff");
            if (!btn) return;
            const n = shown.filter(m => m.isPaidOff).length;
            btn.hidden = n === 0;
            btn.innerHTML = `<span class="ui-ico ui-ico-trash" aria-hidden="true"></span> ${escapeHtml(tf("arrears.oaSelectPaidOff", { n: n.toLocaleString() }))}`;
        }

        // ---------- the table (owner, 12/2026): like Spot Check / Loan
        // Completed — shared/xl-grid.js (select, copy, right-click menu,
        // Freeze Panes, widths), ▾ column filters (cr-colfilter.js), sort
        // by a header tap. Phones: a tap opens the loan; on Edited a hold
        // picks it for delete (then taps add / remove). ----------
        const ldOf = e => String(e.ldCif || "").split("|")[0] || "";
        const cifOf = e => String(e.ldCif || "").split("|")[1] || "";
        const num = v => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
        // [key, type, label, value(entry) for sort / filter / copy, html(entry)?]
        const OA_COLS = {
            candidates: [
                ["_no", "number", "arrears.colNo"],
                // Phones: a days-late badge after the name (hidden on computers, CSS).
                ["_name", "text", "arrears.oaCol.name", e => e.customer || "", e => {
                    const d = parseInt(e.row && e.row.day, 10);
                    const badge = d > 0 ? ` <i class="oa-dbadge ${d >= 30 ? "is-due" : "is-soon"}">${escapeHtml(tf("arrears.oaDaysShort", { n: d }))}</i>` : "";
                    return escapeHtml(e.customer || "") + badge;
                }],
                ["ld", "text", "arrears.oaCol.ld", ldOf],
                ["cif", "text", "arrears.oaCol.cif", cifOf],
                ["branch", "text", "arrears.oaCol.branch", e => e.thirdCol || ""],
                ["co", "text", "arrears.oaCol.co", e => (e.row && e.row.coId ? officerLabel(e.row.coId, outAreaOfficerNames) : "")],
                ["addr", "text", "arrears.oaCol.addr", e => (e.row && e.row.location) || ""],
                ["day", "number", "arrears.oaCol.day", e => { const d = parseInt(e.row && e.row.day, 10); return Number.isFinite(d) ? d : null; }],
                ["arreas", "number", "arrears.oaCol.arrears", e => num(e.row && e.row.arreas), e => { const n = num(e.row && e.row.arreas); return n ? `${arrFormatAmount(n)}${e.row.ccy ? ` ${escapeHtml(e.row.ccy)}` : ""}` : ""; }],
                ["class", "text", "arrears.oaCol.class", e => (e.row && e.row.class) || ""],
            ],
            edited: [
                ["_no", "number", "arrears.colNo"],
                ["_name", "text", "arrears.oaCol.name", e => e.customer || ""],
                ["ld", "text", "arrears.oaCol.ld", ldOf],
                ["cif", "text", "arrears.oaCol.cif", cifOf],
                ["newBranch", "text", "arrears.oaCol.newBranch", e => e.thirdCol || ""],
                ["newCo", "text", "arrears.oaCol.newCo", e => e.newCo || ""],
                ["by", "text", "arrears.oaCol.by", e => e.uploadedBy || ""],
                ["at", "date", "arrears.oaCol.at", e => (e.updatedAt ? fmtDateTime(e.updatedAt) : "")],
                ["status", "text", "arrears.oaCol.status", e => (e.isPaidOff ? "Paid off" : e.manual ? t("arrears.oaManualChip") : ""),
                    e => (e.isPaidOff ? `<span class="oa-paidoff-chip">Paid off</span>` : e.manual ? `<span class="oa-manual-chip">${escapeHtml(t("arrears.oaManualChip"))}</span>` : "")],
            ],
        };
        const HIDE_KEY = "oa_cols_hidden";
        const hiddenAll = (() => { try { const v = JSON.parse(localStorage.getItem(HIDE_KEY) || "{}"); return { candidates: new Set(v.candidates || []), edited: new Set(v.edited || []) }; } catch (e) { return { candidates: new Set(), edited: new Set() }; } })();
        const cols = () => OA_COLS[outAreaViewMode] || OA_COLS.candidates;
        const hidden = () => hiddenAll[outAreaViewMode] || hiddenAll.candidates;
        function saveHidden() {
            try { localStorage.setItem(HIDE_KEY, JSON.stringify({ candidates: [...hiddenAll.candidates], edited: [...hiddenAll.edited] })); } catch (e) { /* not kept */ }
        }
        let oaSort = null;            // { key, type, dir } — none: the list's own order
        let oaShown = [];             // the entries in the table, in its order
        let oaGrid = null;
        const oaTable = () => document.getElementById("crTable");
        const colStyle = document.createElement("style");
        document.head.appendChild(colStyle);
        function applyHiddenCols() {
            const h = hidden();
            colStyle.textContent = cols().map((c, i) => (h.has(c[0]) ? `#crTable tr > :nth-child(${i + 1}){display:none}` : "")).join("\n");
            if (oaGrid) requestAnimationFrame(oaGrid.layout);
        }
        function sortedEntries(entries) {
            if (!oaSort) return entries.slice();
            const col = cols().find(c => c[0] === oaSort.key);
            if (!col || !col[3]) return entries.slice();
            const val = col[3], dir = oaSort.dir;
            const raw = oaSort.key === "at" ? (e => (e.updatedAt ? new Date(e.updatedAt).getTime() : null)) : val;
            const blank = v => v == null || v === "";
            return entries.slice().sort((a, b) => {
                const x = raw(a), y = raw(b);
                if (blank(x) || blank(y)) return blank(x) && blank(y) ? 0 : blank(x) ? 1 : -1;   // blanks last
                const c = (typeof x === "number" && typeof y === "number") ? x - y
                    : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
                return c * dir;
            });
        }
        function renderHead() {
            const head = document.getElementById("crThead");
            head.innerHTML = `<tr>${cols().map(([key, type, label]) => {
                if (key === "_no") return `<th class="cp-no">${escapeHtml(t(label))}</th>`;
                const on = oaSort && oaSort.key === key ? (oaSort.dir > 0 ? " cp-sort-asc" : " cp-sort-desc") : "";
                return `<th data-sort-key="${key}" data-sort-type="${type}" class="${(on + (type === "number" ? " cp-num" : "") + (key === "_name" ? " cr-name-col" : "")).trim()}">${escapeHtml(t(label))}</th>`;
            }).join("")}</tr>`;
        }
        function cellHtml(c, e, i) {
            const [key, type, , val, html] = c;
            if (key === "_no") return `<td class="cp-no lg-rh">${i + 1}</td>`;
            const text = val(e);
            const inner = html ? html(e) : escapeHtml(text == null ? "" : type === "number" ? Number(text).toLocaleString() : text);
            const cls = [type === "number" ? "cp-num" : "", key === "_name" ? "cr-name-col" : "", key === "addr" ? "oa-td-long" : ""].filter(Boolean).join(" ");
            return `<td${cls ? ` class="${cls}"` : ""}${key === "_name" || key === "addr" ? ` title="${escapeHtml(text)}"` : ""}>${inner}</td>`;
        }
        function paintPicks() {
            const body = document.getElementById("crTbody");
            if (body) [...body.rows].forEach(tr => { const e = oaShown[Number(tr.dataset.i)]; tr.classList.toggle("oa-picked", !!e && outAreaSelectedForDelete.has(e.ldCif)); });
            updateOutAreaBulkBar();
        }

        function renderOutAreaRows(entries, totalCount, subtitleText, showActions) {
            const wrap = document.getElementById("oaTableWrap");
            const empty = document.getElementById("outAreaTbody");
            if (oaSort && !cols().some(c => c[0] === oaSort.key)) oaSort = null;
            oaShown = sortedEntries(entries);
            renderHead();
            applyHiddenCols();
            document.getElementById("crTbody").innerHTML = oaShown.map((e, i) => {
                const cls = [classRowCssClass(e.row && e.row.class), e.isPaidOff ? "oa-row-paidoff" : "", outAreaSelectedForDelete.has(e.ldCif) ? "oa-picked" : "", outAreaSelectedRow && e.row === outAreaSelectedRow ? "oa-cur" : ""].filter(Boolean).join(" ");
                return `<tr data-i="${i}"${cls ? ` class="${cls}"` : ""}>${cols().map(c => cellHtml(c, e, i)).join("")}</tr>`;
            }).join("");
            if (oaGrid) oaGrid.reset();
            ensureGrid();
            wrap.hidden = !entries.length;
            empty.innerHTML = "";
            if (!entries.length) {
                const doneAll = !showActions && !document.getElementById("outAreaSearch").value.trim() && !outAreaBranchFilter;
                empty.innerHTML = `<div class="oa-empty oa-empty-art">
                    <span class="oa-empty-ico"><span class="ui-ico ui-ico-clipboard" aria-hidden="true"></span></span>
                    <strong>${escapeHtml(t(doneAll ? "arrears.oaEmptyDone" : "arrears.oaEmpty"))}</strong>
                    ${doneAll && outAreaViewMode === "candidates" ? `<button type="button" class="oa-empty-go" data-oa-go="edited">${escapeHtml(t("arrears.oaSeeEdited"))} ›</button>` : ""}
                </div>`;
                empty.querySelector("[data-oa-go]")?.addEventListener("click", () => document.getElementById("oaTabEdited")?.click());
            }
            document.getElementById("outAreaListSubtitle").textContent = subtitleText;
            updateOutAreaBulkBar();
            if (host.onRender) host.onRender();
        }

        // Excel: the columns on screen, the rows given (else the table's).
        let excelLib = null;
        function loadExcelJs() {
            if (window.ExcelJS) return Promise.resolve();
            if (!excelLib) {
                excelLib = new Promise((resolve, reject) => {
                    const s = document.createElement("script");
                    s.src = "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js";
                    if (window.cmSri) cmSri(s, s.src);
                    s.onload = resolve;
                    s.onerror = () => { excelLib = null; reject(new Error("ExcelJS failed to load")); };
                    document.head.appendChild(s);
                });
            }
            return excelLib;
        }
        async function exportExcel(entries) {
            const list = entries && entries.length ? entries : oaShown;
            if (!list.length) return;
            try {
                await loadExcelJs();
                const h = hidden();
                const use = cols().filter(c => !h.has(c[0]));
                const wb = new ExcelJS.Workbook();
                const ws = wb.addWorksheet("Out of area", { views: [{ state: "frozen", ySplit: 2 }] });
                ws.columns = use.map(c => ({ width: c[0] === "_no" ? 6 : c[0] === "_name" || c[0] === "addr" ? 28 : 16 }));
                ws.mergeCells(1, 1, 1, use.length);
                ws.getCell(1, 1).value = `${t("arrears.menuOutArea")} — ${t(outAreaViewMode === "edited" ? "arrears.oaTabEdited" : "arrears.oaTabCandidates")} (${list.length.toLocaleString()})`;
                ws.getCell(1, 1).font = { bold: true, size: 13 };
                const thin = { style: "thin", color: { argb: "FFBFBFBF" } };
                const border = { top: thin, left: thin, bottom: thin, right: thin };
                ws.addRow(use.map(c => t(c[2]))).eachCell(c => {
                    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
                    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A2E57" } };
                    c.border = border;
                    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
                });
                list.forEach((e, i) => ws.addRow(use.map(c => (c[0] === "_no" ? i + 1 : c[3](e) ?? ""))).eachCell({ includeEmpty: true }, c => { c.border = border; }));
                const buf = await wb.xlsx.writeBuffer();
                const a = document.createElement("a");
                a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
                a.download = `OutOfArea_${outAreaViewMode}_${new Date().toISOString().slice(0, 10)}.xlsx`;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
            } catch (err) {
                console.error("[outArea] excel failed:", err);
                notify(err.message || "Excel failed", "error");
            }
        }
        api.exportExcel = () => exportExcel();

        async function bulkDelete(ldCifs) {
            if (!ldCifs.length) return;
            if (ldCifs.length === 1) { outAreaSelectedForDelete.clear(); return deleteWrongAddressRecord(ldCifs[0]); }
            if (!confirm(`តើអ្នកពិតជាចង់លុបកំណត់ត្រាដែលបានជ្រើសរើសចំនួន ${ldCifs.length} មែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។`)) return;
            if (typeof showAppLoading === "function") showAppLoading("កំពុងលុប...");
            try {
                const res = await fetch(`${API.BASE_URL}/api/wrongaddress/bulk-delete`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: `Bearer ${host.token()}` },
                    body: JSON.stringify({ ldCifs })
                });
                const data = await res.json();
                if (!data.ok) throw new Error(data.message || "Bulk delete failed.");
                notify(`បានលុប ${data.deletedCount} កំណត់ត្រា`, "success");
                if (outAreaViewMode !== "edited") refreshOutAreaEditedCount();
                setOutAreaSelectMode(false, false);
                renderOutAreaList();
            } catch (err) {
                console.error("[outArea] bulk delete failed:", err);
                notify(err.message || "លុបបរាជ័យ", "error");
            } finally {
                if (typeof hideAppLoading === "function") hideAppLoading();
            }
        }

        const fine = () => !!(window.matchMedia && matchMedia("(hover:hover) and (pointer:fine)").matches);
        function ensureGrid() {
            if (oaGrid || !window.XLGrid) return;
            const table = oaTable();
            const keyOf = c => { const col = cols()[c]; return col && col[0] !== "_no" ? col[0] : ""; };
            const pickedIdx = () => oaShown.map((e, i) => (outAreaSelectedForDelete.has(e.ldCif) ? i : -1)).filter(i => i >= 0);
            oaGrid = XLGrid.create({
                statusEl: document.getElementById("oaStatus"),   // the status bar (computers; none on Daily Arrear)
                table, body: document.getElementById("crTbody"), head: document.getElementById("crThead"),
                get colCount() { return cols().length; },
                colLabel: c => t(cols()[c][2]),
                colKey: keyOf,
                colHidden: c => hidden().has(cols()[c][0]),
                canHide: c => !!keyOf(c) && keyOf(c) !== "_name",
                text: (i, c) => { const col = cols()[c]; const e = oaShown[i]; if (!col || !e) return ""; return col[0] === "_no" ? i + 1 : (col[3](e) ?? ""); },
                sort: (key, dir) => { const col = cols().find(c => c[0] === key); oaSort = { key, type: col ? col[1] : "text", dir }; rerender(); },
                hide: cs => { cs.forEach(c => { if (keyOf(c)) hidden().add(keyOf(c)); }); saveHidden(); applyHiddenCols(); },
                hiddenCount: () => hidden().size,
                showAll: () => { hidden().clear(); saveHidden(); applyHiddenCols(); },
                exportRows: idx => exportExcel(idx.map(i => oaShown[i]).filter(Boolean)),
                get canDelete() { return outAreaViewMode === "edited" && !!host.canEdit; },
                deleteRows: idx => bulkDelete(idx.map(i => oaShown[i] && oaShown[i].ldCif).filter(Boolean)),
                // both tabs: edit the selected rows one by one
                items: n => (host.canEdit
                    ? [{ id: "editPicked", label: tf("arrears.oaEditPicked", { n: n.toLocaleString() }), ico: "✎", off: !n }] : []),
                onItem: (id, rows) => { if (id === "editPicked") editPicked(rows.map(i => oaShown[i]).filter(Boolean)); },
                open: i => { const e = oaShown[i]; if (e) selectOutAreaCustomer(e.row); },
                touch: false,
                picked: pickedIdx,
                unpick: () => setOutAreaSelectMode(false, false),
                store: { headings: "oa_grid_headings", widths: "oa_col_widths", freeze: "oa_grid_freeze" },
                freeze0: { cols: 2, rows: 0 },
                headingsDefault: false,
                // white in the light themes, dark cells in the dark ones (arrears.css)
                bg: "var(--oa-row, var(--oa-cell, #fff))",
                line: "var(--oa-cell-line, #c9cfda)",
                wrap: document.getElementById("oaTableWrap"),
                onLayout: st => { if (host.onGridLayout) host.onGridLayout(st); },
                t: (k, v) => (v ? tf(k, v) : t(k)),
                toast: (msg, type) => notify(msg, type),
            });
            api.grid = oaGrid;
        }
        function rerender() {
            if (outAreaViewMode === "edited") renderEditedFromCache();
            else renderOutAreaList();
        }
        api.rerender = rerender;
        api.clearSort = () => { oaSort = null; rerender(); };
        api.cols = () => ({ list: cols().filter(c => c[0] !== "_no"), hidden: hidden() });
        api.setHidden = keys => { const h = hidden(); h.clear(); keys.forEach(k => { if (k !== "_name") h.add(k); }); saveHidden(); applyHiddenCols(); };
        api.sortState = () => oaSort;
        api.view = () => outAreaViewMode;
        api.branchFilter = () => outAreaBranchFilter;
        // rows on screen: after the search / branch chip and the ▾ column filters
        api.shownCount = () => { const b = document.getElementById("crTbody"); return b ? [...b.rows].filter(r => !r.classList.contains("cr-colf-hide")).length : 0; };
        // Clear filters: search, branch chip, ▾ column filters.
        api.clearFilters = () => {
            const q = document.getElementById("outAreaSearch");
            if (q) q.value = "";
            outAreaBranchFilter = "";
            if (window.CRColFilter) CRColFilter.clear();
            renderOutAreaList();
        };
        // Saved views (ribbon / ⋮): both tabs' hidden columns, the sort,
        // the grid's Headings / widths / frozen panes.
        api.layout = () => ({ hidden: { candidates: [...hiddenAll.candidates], edited: [...hiddenAll.edited] }, sort: oaSort ? { ...oaSort } : null, grid: oaGrid ? oaGrid.snapshot() : null });
        api.applyLayout = v => {
            v = v || { hidden: {}, sort: null, grid: { headings: false, widths: {}, freeze: null } };
            ["candidates", "edited"].forEach(m => {
                hiddenAll[m].clear();
                ((v.hidden && v.hidden[m]) || []).forEach(k => { if (k !== "_name" && OA_COLS[m].some(c => c[0] === k)) hiddenAll[m].add(k); });
            });
            saveHidden();
            applyHiddenCols();
            oaSort = v.sort && cols().some(c => c[0] === v.sort.key) ? { ...v.sort } : null;
            if (oaGrid) oaGrid.restore(v.grid || { headings: false, widths: {}, freeze: null });
            rerender();
        };
        api.colLabel = key => { const c = [...OA_COLS.candidates, ...OA_COLS.edited].find(x => x[0] === key); return c ? t(c[2]) : key; };

        // Columns: show / hide the current tab's columns (a small pop-up at
        // the button that opened it; Name always shows).
        const colsPop = document.createElement("div");
        colsPop.className = "oa-cols-pop";
        colsPop.hidden = true;
        colsPop.setAttribute("role", "dialog");
        document.body.appendChild(colsPop);
        let colsAnchor = null;
        function buildCols() {
            const h = hidden();
            colsPop.innerHTML = `<div class="oa-cols-head"><b>${escapeHtml(t("arrears.oaColsTitle"))}</b><button type="button" class="oa-cols-reset">${escapeHtml(t("arrears.oaColsAll"))}</button></div>`
                + cols().filter(c => c[0] !== "_no").map(([key, , label]) => `<label class="oa-cols-item${key === "_name" ? " fixed" : ""}"><input type="checkbox" value="${key}"${h.has(key) ? "" : " checked"}${key === "_name" ? " disabled" : ""}><span>${escapeHtml(t(label))}</span></label>`).join("");
        }
        function placeCols() {
            if (!colsAnchor) return;
            const r = colsAnchor.getBoundingClientRect();
            const w = colsPop.offsetWidth || 230;
            colsPop.style.top = `${Math.round(Math.min(r.bottom + 6, window.innerHeight - colsPop.offsetHeight - 8))}px`;
            colsPop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`;
        }
        const closeCols = () => { colsPop.hidden = true; colsAnchor = null; };
        api.openCols = anchor => {
            if (!colsPop.hidden && colsAnchor === anchor) { closeCols(); return; }
            colsAnchor = anchor || document.getElementById("oaTableWrap");
            buildCols();
            colsPop.hidden = false;
            placeCols();
        };
        colsPop.addEventListener("change", e => {
            const box = e.target.closest("input[type=checkbox]");
            if (!box) return;
            if (box.checked) hidden().delete(box.value); else hidden().add(box.value);
            saveHidden();
            applyHiddenCols();
        });
        colsPop.addEventListener("click", e => {
            if (!e.target.closest(".oa-cols-reset")) return;
            hidden().clear();
            saveHidden();
            applyHiddenCols();
            buildCols();
        });
        document.addEventListener("click", e => { if (!colsPop.hidden && !colsPop.contains(e.target) && !(colsAnchor && colsAnchor.contains(e.target))) closeCols(); });
        document.addEventListener("keydown", e => { if (e.key === "Escape" && !colsPop.hidden) closeCols(); });
        window.addEventListener("resize", () => { if (!colsPop.hidden) placeCols(); });

        // Daily Arrears pop-up: ⋮ in its header (Columns / Clear sort / Excel)
        const pmBtn = document.getElementById("oaPopMenuBtn"), pmDd = document.getElementById("oaPopMenuDd");
        if (pmBtn && pmDd) {
            const pmShow = on => { pmDd.classList.toggle("show", on); pmBtn.setAttribute("aria-expanded", on ? "true" : "false"); };
            pmBtn.addEventListener("click", e => { e.stopPropagation(); pmShow(!pmDd.classList.contains("show")); });
            pmDd.addEventListener("click", e => {
                const b = e.target.closest("[data-oa-pm]");
                if (!b) return;
                e.stopPropagation();
                pmShow(false);
                const k = b.dataset.oaPm;
                if (k === "cols") setTimeout(() => api.openCols(pmBtn));
                else if (k === "sort") api.clearSort();
                else if (k === "excel") api.exportExcel();
            });
            document.addEventListener("click", e => { if (!pmDd.contains(e.target)) pmShow(false); });
            document.addEventListener("keydown", e => { if (e.key === "Escape") pmShow(false); });
        }

        // header tap: sort ▲ / ▼ (the ▾ button opens the column filter)
        document.getElementById("crThead")?.addEventListener("click", e => {
            const th = e.target.closest("th[data-sort-key]");
            if (!th || e.target.closest(".cr-colf-btn")) return;
            const key = th.dataset.sortKey;
            oaSort = { key, type: th.dataset.sortType, dir: oaSort && oaSort.key === key ? -oaSort.dir : (th.dataset.sortType === "text" ? 1 : -1) };
            rerender();
        });
        if (window.CRColFilter) {
            CRColFilter.init({ sort: (key, type, dir) => { oaSort = { key, type, dir }; rerender(); }, items: () => null });
        }

        // Rows: a tap (phones) opens the loan; a mouse click selects
        // (xl-grid.js; double-click / Enter / Open opens). Edited: hold a
        // row to pick it for delete, then taps add / remove.
        // The kind of pointer comes from pointerdown: iOS Safari gives a
        // tap's click pointerType "mouse" (as xl-grid.js does).
        let holdTimer = null, holdAt = null, holdFired = false, skipUntil = 0, lastType = "";
        const rowEntry = el => { const tr = el.closest && el.closest("#crTbody tr[data-i]"); return tr ? oaShown[Number(tr.dataset.i)] : null; };
        document.getElementById("crTbody")?.addEventListener("pointerdown", e => {
            lastType = e.pointerType || "";
            if (e.pointerType === "mouse" || !host.canEdit) return;
            const entry = rowEntry(e.target);
            if (!entry) return;
            holdAt = { x: e.clientX, y: e.clientY };
            clearTimeout(holdTimer);
            holdTimer = setTimeout(() => {
                holdTimer = null;
                holdFired = true;
                try { if (navigator.vibrate) navigator.vibrate(15); } catch (_) {}
                try { window.getSelection().removeAllRanges(); } catch (_) {}
                outAreaSelectedForDelete.add(entry.ldCif);
                paintPicks();
            }, 450);
        });
        document.addEventListener("pointermove", e => {
            if (holdTimer && holdAt && Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 8) { clearTimeout(holdTimer); holdTimer = null; }
        });
        ["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, () => {
            clearTimeout(holdTimer);
            holdTimer = null;
            if (holdFired) { holdFired = false; skipUntil = Date.now() + 300; }
        }));
        document.getElementById("crTbody")?.addEventListener("contextmenu", e => { if (!fine()) e.preventDefault(); });
        document.getElementById("crTbody")?.addEventListener("click", e => {
            if (Date.now() < skipUntil) { skipUntil = 0; e.stopPropagation(); return; }
            const entry = rowEntry(e.target);
            if (!entry) return;
            if (outAreaSelectedForDelete.size) {
                if (outAreaSelectedForDelete.has(entry.ldCif)) outAreaSelectedForDelete.delete(entry.ldCif);
                else outAreaSelectedForDelete.add(entry.ldCif);
                paintPicks();
                return;
            }
            if (lastType ? lastType === "mouse" : fine()) return;   // computers: select (xl-grid.js)
            selectOutAreaCustomer(entry.row);
        });

        function setOutAreaTab(mode) {
            outAreaViewMode = mode;
            document.querySelectorAll(".oa-tab[data-view]").forEach(tab => {
                const active = tab.dataset.view === mode;
                tab.classList.toggle("active", active);
                tab.setAttribute("aria-selected", active ? "true" : "false");
            });
        }

        document.querySelectorAll(".oa-tab[data-view]").forEach(tab => tab.addEventListener("click", () => {
            if (tab.dataset.view === outAreaViewMode) return;
            setOutAreaTab(tab.dataset.view);
            outAreaBranchFilter = "";
            oaSort = null;
            if (window.CRColFilter) CRColFilter.clear();
            document.getElementById("outAreaSearch").value = "";
            setOutAreaSelectMode(false, false);
            outAreaLastEdited = null;
            renderOutAreaList();
        }));

        function populateOutAreaCoOptions(branch, preselect) {
            const coSelect = document.getElementById("outAreaNewCO");
            coSelect.innerHTML = "";

            if (!branch) {
                coSelect.innerHTML = `<option value="">— ជ្រើសសាខាមុន —</option>`;
                return;
            }

            // Derived from already-loaded data (which CO names currently appear
            // for rows assigned to this branch) — same source the page's own
            // "ភ្នាក់ងារទទួលខុសត្រូវ" filter already treats as the canonical
            // officer-name list, so this stays consistent with that convention.
            const coNames = host.getOfficerNames(branch);

            coSelect.innerHTML = `<option value="">— ជ្រើសភ្នាក់ងារ —</option>` +
                coNames.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");

            if (preselect && coNames.includes(preselect)) {
                coSelect.value = preselect;
            } else if (preselect) {
                // saved value isn't in the derived list (e.g. CO no longer has
                // active rows in this branch) — add it anyway so Save doesn't
                // silently lose what was previously on record
                const opt = document.createElement("option");
                opt.value = preselect;
                opt.textContent = preselect;
                coSelect.appendChild(opt);
                coSelect.value = preselect;
            }
        }

        // Officer ID -> English name, from the Master Data officer list
        // (/api/creditofficer/list), so the detail screen can show the current
        // officer as "11088-Neth CheaChanto" instead of a bare code. Loaded once
        // on first use; a failed load just leaves the bare code.
        let outAreaOfficerNames = null;
        let outAreaOfficerNamesLoading = null;

        function normalizeOfficerId(id) {
            return String(id || "").trim().replace(/^0+/, "");
        }

        function loadOutAreaOfficerNames() {
            if (outAreaOfficerNames) return Promise.resolve(outAreaOfficerNames);
            if (!outAreaOfficerNamesLoading) {
                outAreaOfficerNamesLoading = fetch(`${API.BASE_URL}/api/creditofficer/list`, {
                    headers: { Authorization: `Bearer ${host.token()}` }
                })
                    .then(res => res.json())
                    .then(data => {
                        const map = new Map();
                        (data.ok ? data.items || [] : []).forEach(o => {
                            const id = normalizeOfficerId(o.officerId);
                            if (id) map.set(id, o.name || o.nameKh || "");
                        });
                        outAreaOfficerNames = map;
                        return map;
                    })
                    .catch(err => {
                        console.error("[outArea] officer list failed:", err);
                        outAreaOfficerNamesLoading = null; // retry next time
                        return new Map();
                    });
            }
            return outAreaOfficerNamesLoading;
        }

        function officerLabel(coId, names) {
            const code = String(coId || "").trim();
            if (!code) return "-";
            const name = names && names.get(normalizeOfficerId(code));
            return name ? `${code}-${name}` : code;
        }

        let outAreaHasSavedRecord = false; // tracks whether the currently viewed customer has a real WrongAddress record to delete

        // Loans typed in by CIF and picked together: Save can apply the
        // same move to all of them (outarea.js sets row.applyGroup).
        let outAreaApplyGroup = null;

        // fromQueue: opened by the one-by-one queue; any other open ends it.
        // Computers, Master Data page (owner 19/12/2026): the list on the left
        // and the edit panel on the right, both on screen — no switching.
        function oaSplit() {
            const b = document.body.classList;
            return !!host.standalone && b.contains("cm-rb-on") && !b.contains("rr-area");
        }
        function paintCurrent() {
            const body = document.getElementById("crTbody");
            if (body) [...body.rows].forEach(tr => { const e = oaShown[Number(tr.dataset.i)]; tr.classList.toggle("oa-cur", !!e && !!outAreaSelectedRow && e.row === outAreaSelectedRow); });
        }
        function showOutAreaList() {
            const split = oaSplit();
            document.body.classList.toggle("oa-split", split);
            document.getElementById("outAreaListScreen").style.display = "block";
            const det = document.getElementById("outAreaDetailScreen");
            det.style.display = split ? "block" : "none";
            det.classList.toggle("oa-detail-empty", split);
            if (split) { outAreaSelectedRow = null; paintCurrent(); }
            if (window.oaFit) requestAnimationFrame(window.oaFit);
        }
        function showOutAreaDetail() {
            const split = oaSplit();
            document.body.classList.toggle("oa-split", split);
            if (!split) document.getElementById("outAreaListScreen").style.display = "none";
            const det = document.getElementById("outAreaDetailScreen");
            det.style.display = "block";
            det.classList.remove("oa-detail-empty");
            det.scrollTop = 0;
            paintCurrent();
            if (window.oaFit) requestAnimationFrame(window.oaFit);
        }

        async function selectOutAreaCustomer(row, fromQueue) {
            if (!fromQueue) oaQueue = null;
            outAreaSelectedRow = row;
            outAreaHasSavedRecord = false;
            outAreaApplyGroup = Array.isArray(row.applyGroup) && row.applyGroup.length > 1 ? row.applyGroup : null;
            delete row.applyGroup;

            showOutAreaDetail();
            // Standalone page: start the loan at the top, not where the list was scrolled.
            if (host.standalone && !oaSplit()) { document.body.scrollTo?.(0, 0); window.scrollTo(0, 0); }
            document.getElementById("btnOutAreaDelete").style.display = "none";

            document.getElementById("outAreaDetailName").textContent = row.customer || "-";
            const heroDay = parseInt(row.day, 10);
            const heroArrears = parseFloat(row.arreas) || 0;
            document.getElementById("outAreaDetailSubtitle").innerHTML = `
                <span>${escapeHtml(formatLdCif(row.concate))}</span>
                ${oaQueue ? `<span class="oa-q-pos">${(oaQueue.i + 1).toLocaleString()} / ${oaQueue.rows.length.toLocaleString()}</span>` : ""}
                ${Number.isFinite(heroDay) ? `<span class="arr-day-badge">${heroDay.toLocaleString()} <small>${escapeHtml(t("arrears.cardDays"))}</small></span>` : ""}
                ${heroArrears > 0 ? `<span class="oa-hero-arrears">Arrears ${escapeHtml(arrFormatAmount(row.arreas))}${row.ccy ? ` ${escapeHtml(row.ccy)}` : ""}</span>` : ""}`;

            const infoRow = (icon, label, value, id = "") => `
                <div class="oa-info-row">
                    <span class="oa-info-ico"><span class="ui-ico ui-ico-${icon}" aria-hidden="true"></span></span>
                    <div class="oa-info-text">
                        <div class="oa-info-label">${label}</div>
                        <div class="oa-info-value"${id ? ` id="${id}"` : ""}>${escapeHtml(value || "-")}</div>
                    </div>
                </div>`;
            // One by one: ‹ › in the sticky footer, as on Work to complete.
            const q = oaQueue;
            const qPrev = document.getElementById("btnOutAreaQPrev"), qNext = document.getElementById("btnOutAreaQNext");
            if (qPrev) { qPrev.hidden = !q; qPrev.disabled = !q || q.i === 0; }
            if (qNext) { qNext.hidden = !q; qNext.disabled = !q || q.i >= q.rows.length - 1; }
            document.getElementById("outAreaInfo").innerHTML =
                (row.manualNote ? `<div class="oa-manual-note">${escapeHtml(row.manualNote)}</div>` : "") +
                (outAreaApplyGroup ? `
                <label class="oa-apply-all">
                    <input type="checkbox" id="oaApplyAll" checked>
                    <span><b>${escapeHtml(tf("arrears.oaApplyAll", { n: outAreaApplyGroup.length }))}</b>
                    <small>${outAreaApplyGroup.map(r => escapeHtml(formatLdCif(r.concate))).join(" · ")}</small></span>
                </label>` : "") +
                infoRow("pin", "អាសយដ្ឋាន", row.location) +
                infoRow("idcard", "គណនីកម្ចី", row.accountLoan) +
                infoRow("map", "សាខាបច្ចុប្បន្ន", row.branch + (row.branchCode ? ` (${row.branchCode})` : "")) +
                infoRow("officer", "ភ្នាក់ងារបច្ចុប្បន្ន", officerLabel(row.coId, outAreaOfficerNames), "outAreaCurrentCO");

            // Fill in the officer's name once the list arrives (first open only).
            if (!outAreaOfficerNames && row.coId) {
                loadOutAreaOfficerNames().then(names => {
                    if (outAreaSelectedRow !== row) return;
                    const el = document.getElementById("outAreaCurrentCO");
                    if (el) el.textContent = officerLabel(row.coId, names);
                });
            }

            const branchSelect = document.getElementById("outAreaNewBranch");
            const metaEl = document.getElementById("outAreaMeta");
            branchSelect.value = "";
            populateOutAreaCoOptions("", "");
            updateOutAreaMove();
            metaEl.textContent = "កំពុងពិនិត្យកំណត់ត្រាចាស់...";

            // Check whether this customer already has a saved reassignment, and
            // pre-fill if so — mirrors the VBA's FindIndexInCurrentCache behavior
            // for existing entries.
            try {
                const res = await fetch(`${API.BASE_URL}/api/wrongaddress/lookup?ldCif=${encodeURIComponent(row.concate)}`, {
                    headers: { Authorization: `Bearer ${host.token()}` }
                });
                const data = await res.json();

                if (data.ok && data.found) {
                    branchSelect.value = data.newBranch;
                    populateOutAreaCoOptions(data.newBranch, data.newCoResponse);
                            updateOutAreaMove();
                    metaEl.textContent = `មានកំណត់ត្រារួចហើយ — ធ្វើបច្ចុប្បន្នភាពដោយ ${data.uploadedBy || "-"}` +
                        (data.updatedAt ? ` · ${fmtDateTime(data.updatedAt)}` : "");
                    outAreaHasSavedRecord = true;
                    document.getElementById("btnOutAreaDelete").style.display = "block";
                } else {
                    metaEl.textContent = "";
                }
            } catch (err) {
                console.error("[outArea] lookup failed:", err);
                metaEl.textContent = "";
            }
        }

        document.getElementById("btnOutAreaDelete")?.addEventListener("click", async () => {
            if (!outAreaSelectedRow || !outAreaHasSavedRecord) return;
            await deleteWrongAddressRecord(outAreaSelectedRow.concate);
        });

        // Shared by both the detail screen's Delete button and the inline 🗑️
        // buttons in the "edited" list — same confirm + API call + refresh either way.
        async function deleteWrongAddressRecord(ldCif) {
            if (!confirm(`តើអ្នកពិតជាចង់លុបកំណត់ត្រា ${ldCif} មែនទេ?`)) return;

            if (typeof showAppLoading === "function") showAppLoading("កំពុងលុប...");

            try {
                const res = await fetch(`${API.BASE_URL}/api/wrongaddress/${encodeURIComponent(ldCif)}`, {
                    method: "DELETE",
                    headers: { Authorization: `Bearer ${host.token()}` }
                });
                const data = await res.json();
                if (!data.ok) throw new Error(data.message || "Delete failed.");

                notify("បានលុបដោយជោគជ័យ", "success");
                if (outAreaViewMode !== "edited") refreshOutAreaEditedCount();

                // Back to the list, refreshed — same pattern as a successful Save.
                renderOutAreaList();
                showOutAreaList();
                outAreaSelectedRow = null;
                outAreaHasSavedRecord = false;
                oaQueue = null;
            } catch (err) {
                console.error("[outArea] delete failed:", err);
                notify(err.message || "លុបបរាជ័យ", "error");
            } finally {
                if (typeof hideAppLoading === "function") hideAppLoading();
            }
        }

        document.getElementById("outAreaNewBranch")?.addEventListener("change", (e) => {
            populateOutAreaCoOptions(e.target.value, "");
            updateOutAreaMove();
        });

        document.getElementById("outAreaNewCO")?.addEventListener("change", updateOutAreaMove);

        // "Current branch · officer -> new branch · officer" preview above Save.
        function updateOutAreaMove() {
            const el = document.getElementById("outAreaMove");
            const row = outAreaSelectedRow;
            if (!el || !row) return;
            const newBranch = document.getElementById("outAreaNewBranch").value;
            const newCo = document.getElementById("outAreaNewCO").value;
            if (!newBranch) { el.hidden = true; return; }
            el.hidden = false;
            el.innerHTML = `
                <div class="oa-move-side">
                    <span class="oa-move-label">${escapeHtml(t("arrears.oaFrom"))}</span>
                    <strong>${escapeHtml(row.branch || "-")}</strong>
                    <span>${escapeHtml(officerLabel(row.coId, outAreaOfficerNames))}</span>
                </div>
                <span class="oa-move-arrow" aria-hidden="true">→</span>
                <div class="oa-move-side oa-move-to">
                    <span class="oa-move-label">${escapeHtml(t("arrears.oaTo"))}</span>
                    <strong>${escapeHtml(newBranch)}</strong>
                    <span>${escapeHtml(newCo || t("arrears.oaPickOfficer"))}</span>
                </div>`;
        }

        function openOutAreaModal() {
            outAreaSelectedRow = null;
            outAreaViewMode = "candidates";
            outAreaBranchFilter = "";
            setOutAreaSelectMode(false, false);
            outAreaLastEdited = null;
            setOutAreaTabCount("edited", NaN);
            refreshOutAreaEditedCount();
            outAreaPaidOffLdCifs.clear();
            document.getElementById("outAreaSearch").value = "";
            setOutAreaTab("candidates");
            // Officer names for the cards and detail screen; on first load the
            // "To edit" cards show bare IDs until they arrive, then redraw.
            const hadNames = !!outAreaOfficerNames;
            loadOutAreaOfficerNames().then(() => {
                if (!hadNames && outAreaViewMode === "candidates" && document.getElementById("outAreaListScreen").style.display !== "none") renderOutAreaList();
            });
            showOutAreaList();
            document.getElementById("outAreaBulkBar").hidden = true;
            renderOutAreaList();
            document.getElementById("outAreaBackdrop")?.classList.add("show");
        }

        function closeOutAreaModal() {
            document.getElementById("outAreaBackdrop")?.classList.remove("show");
            if (host.onClose) host.onClose();
        }

        document.getElementById("btnOutAreaCloseX2")?.addEventListener("click", closeOutAreaModal);
        document.getElementById("btnOutAreaCloseX")?.addEventListener("click", closeOutAreaModal);
        document.getElementById("outAreaBackdrop")?.addEventListener("click", (e) => {
            if (e.target.id === "outAreaBackdrop") closeOutAreaModal();
        });

        document.getElementById("btnOutAreaSelectPaidOff")?.addEventListener("click", () => {
            if (!outAreaLastEdited) return;
            // Paid off first, so what's about to be deleted is what's on screen.
            const shown = outAreaLastEdited.shown;
            outAreaLastEdited.shown = shown.filter(m => m.isPaidOff).concat(shown.filter(m => !m.isPaidOff));
            outAreaLastEdited.shown.filter(m => m.isPaidOff).forEach(m => outAreaSelectedForDelete.add(m.ldCif));
            oaSort = null;
            renderEditedFromCache();
        });

        document.getElementById("btnOutAreaSelectCancel")?.addEventListener("click", () => setOutAreaSelectMode(false));

        function updateOutAreaBulkBar() {
            const bar = document.getElementById("outAreaBulkBar");
            const countEl = document.getElementById("outAreaBulkCount");
            const count = outAreaSelectedForDelete.size;
            const edited = outAreaViewMode === "edited";
            // With something picked: both tabs edit them (one by one); Edited also deletes.
            bar.hidden = count === 0;
            bar.classList.toggle("oa-bulk-two", edited);   // edit + delete: their own row
            countEl.textContent = tf("arrears.oaSelectedCount", { n: count.toLocaleString() });
            const del = document.getElementById("btnOutAreaBulkDelete");
            const ed = document.getElementById("btnOutAreaBulkEdit");
            if (del) {
                del.hidden = !edited;
                // short label «លុប (N)», so four controls fit on a phone
                const lab = del.lastElementChild;
                if (lab) { lab.removeAttribute("data-i18n"); lab.textContent = tf("arrears.oaDeletePicked", { n: count.toLocaleString() }); }
            }
            if (ed) {
                ed.hidden = false;
                ed.textContent = "✎ " + tf("arrears.oaEditPicked", { n: count.toLocaleString() });
            }
        }

        // To edit: the picks open one by one (owner, 12/2026) — each gets its
        // own branch / officer; Save opens the next, ‹ › move without saving.
        function editPicked(entries) {
            const list = entries || oaShown.filter(e => outAreaSelectedForDelete.has(e.ldCif));
            const rows = list.map(e => e.row).filter(Boolean);
            if (!rows.length) return;
            rows.forEach(r => { delete r.applyGroup; });
            outAreaSelectedForDelete.clear();
            paintPicks();
            if (rows.length === 1) return selectOutAreaCustomer(rows[0]);
            oaQueue = { rows, i: 0 };
            openQueued(0);
        }
        function openQueued(i) {
            if (!oaQueue || i < 0 || i >= oaQueue.rows.length) return;
            oaQueue.i = i;
            selectOutAreaCustomer(oaQueue.rows[i], true);
        }
        document.getElementById("btnOutAreaQPrev")?.addEventListener("click", () => { if (oaQueue) openQueued(oaQueue.i - 1); });
        document.getElementById("btnOutAreaQNext")?.addEventListener("click", () => { if (oaQueue) openQueued(oaQueue.i + 1); });

        document.getElementById("btnOutAreaBulkDelete")?.addEventListener("click", () => bulkDelete([...outAreaSelectedForDelete]));
        document.getElementById("btnOutAreaBulkEdit")?.addEventListener("click", () => editPicked());

        document.getElementById("outAreaSearch")?.addEventListener("input", () => {
            clearTimeout(window.__outAreaSearchDebounce);
            window.__outAreaSearchDebounce = setTimeout(renderOutAreaList, 200);
        });

        // Window resized across the phone / computer line: re-lay the screens.
        window.addEventListener("resize", () => {
            if (!host.standalone || oaSplit() === document.body.classList.contains("oa-split")) return;
            if (outAreaSelectedRow && document.getElementById("outAreaDetailScreen").style.display !== "none") showOutAreaDetail();
            else showOutAreaList();
        });

        // Side by side (computers, Master Data page): one click on a row opens
        // it in the panel; Ctrl / Shift clicks stay the grid's multi-select.
        document.getElementById("crTbody")?.addEventListener("click", (e) => {
            if (!oaSplit() || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
            if (e.target.closest("[data-stop], button, a, input")) return;
            const tr = e.target.closest("tr[data-i]");
            const entry = tr && oaShown[Number(tr.dataset.i)];
            if (!entry || entry.row === outAreaSelectedRow) return;
            selectOutAreaCustomer(entry.row);
        });

        document.getElementById("btnOutAreaBackTop")?.addEventListener("click", () => {
            oaQueue = null;
            showOutAreaList();
        });

        document.getElementById("btnOutAreaSave")?.addEventListener("click", async () => {
            if (!outAreaSelectedRow) return;

            const newBranch = document.getElementById("outAreaNewBranch").value.trim();
            const newCoResponse = document.getElementById("outAreaNewCO").value.trim();

            if (!newBranch) return notify("សូមជ្រើសសាខាថ្មី", "warning");
            if (!newCoResponse) return notify("សូមជ្រើសភ្នាក់ងារឥណទានថ្មី", "warning");

            const uploadedBy =
                JSON.parse(localStorage.getItem("loggedInUser") || sessionStorage.getItem("loggedInUser") || "{}").fullname
                || "unknown";

            // Every LD picked together (Apply to all ticked), else this one.
            const applyAll = outAreaApplyGroup && document.getElementById("oaApplyAll")?.checked;
            const targets = applyAll ? outAreaApplyGroup : [outAreaSelectedRow];

            if (typeof showAppLoading === "function") showAppLoading("កំពុងរក្សាទុក...");

            try {
                let ok = 0;
                let lastErr = null;
                // One at a time: the server numbers new rows after the last one.
                for (const target of targets) {
                    try {
                        const res = await fetch(`${API.BASE_URL}/api/wrongaddress/upsert`, {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json",
                                Authorization: `Bearer ${host.token()}`
                            },
                            body: JSON.stringify({
                                ldCif: target.concate,
                                newBranch,
                                newCoResponse,
                                uploadedBy,
                                // Typed in by hand (Add manually), not picked from the list.
                                manual: !!target.manual
                            })
                        });
                        const data = await res.json();
                        if (!data.ok) throw new Error(data.message || "Save failed.");
                        // Mirrors the backend, which also writes newBranch/newCoResponse
                        // onto the ArreasT24ByCO record. Patch the in-memory row (and the
                        // page's own list row, listRef) so the loan leaves the
                        // "NoCoRespone" list without a reload.
                        for (const r of [target, target.listRef]) {
                            if (!r) continue;
                            r.branch = newBranch;
                            r.coResponse = newCoResponse;
                        }
                        ok++;
                    } catch (e) {
                        lastErr = e;
                    }
                }
                if (!ok) throw lastErr || new Error("Save failed.");

                // Phones, To edit tab, one record: straight on to the next customer
                // in the list (the saved one leaves it) instead of back to the list.
                const savedRow = outAreaSelectedRow;
                const phoneNext = !oaQueue && ok === targets.length && outAreaViewMode === "candidates" && targets.length === 1
                    && document.body.classList.contains("oa-area") && !document.body.classList.contains("rr-area")
                    && (!document.body.classList.contains("cm-rb-on") || oaSplit());
                const savedAt = phoneNext ? oaShown.findIndex(e => e.row === savedRow) : -1;
                const nextEntry = savedAt >= 0 ? oaShown.slice(savedAt + 1)[0] : null;

                if (nextEntry) {
                    notify(tf("arrears.oaSavedNext", { name: nextEntry.customer || "" }), "success");
                } else if (ok < targets.length) {
                    notify(tf("arrears.oaSavedPartial", { ok, n: targets.length, fail: targets.length - ok }), "warning");
                } else {
                    notify(targets.length > 1 ? tf("arrears.oaSavedN", { n: ok }) : "បានរក្សាទុកដោយជោគជ័យ", "success");
                }
                if (outAreaViewMode !== "edited") refreshOutAreaEditedCount();

                // One by one: saved, on to the next pick (the list refreshes behind).
                if (oaQueue && oaQueue.i < oaQueue.rows.length - 1) {
                    notify(tf("arrears.oaSavedStep", { i: oaQueue.i + 1, n: oaQueue.rows.length }), "success");
                    renderOutAreaList();
                    if (host.onSaved) host.onSaved();
                    openQueued(oaQueue.i + 1);
                    return;
                }
                oaQueue = null;

                if (nextEntry) {
                    renderOutAreaList();
                    if (host.onSaved) host.onSaved();
                    const next = oaShown.find(e => e.row === nextEntry.row) || oaShown.slice(savedAt).find(e => e.row !== savedRow);
                    if (next) { selectOutAreaCustomer(next.row); return; }
                }

                // Back to the list instead of closing — lets the admin pick the
                // next customer without having to reopen the whole modal each time.
                renderOutAreaList();
                showOutAreaList();
                outAreaSelectedRow = null;

                if (host.onSaved) host.onSaved();
            } catch (err) {
                console.error("[outArea] save failed:", err);
                notify(err.message || "រក្សាទុកបរាជ័យ", "error");
            } finally {
                if (typeof hideAppLoading === "function") hideAppLoading();
            }
        });

        api.open = openOutAreaModal;
        api.close = closeOutAreaModal;
        api.select = selectOutAreaCustomer;
        api.renderList = renderOutAreaList;
        api.loadOfficerNames = loadOutAreaOfficerNames;
        api.officerNames = () => outAreaOfficerNames;
    };

    window.OutAreaEditor = api;
})();
