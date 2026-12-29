/* =====================================================
   admin.js
   Realtime bandwidth dashboard for CM_Pro admin section.
   Reads GET /api/admin/bandwidth-stats and renders:
     - KPI cards (today's usage vs Render free tier, live rate, week total, top route)
     - Daily bandwidth bar chart (with a reference line at the free-tier limit)
     - Top routes horizontal bar chart
     - Sortable route table

   Uses your real config/api.js: window.API.BASE_URL
   ===================================================== */
(function () {
  if (!window.CMAdmin) return; // admin-loader.js already redirected away

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);

  const RENDER_FREE_GB = 5; // fallback until GET /api/admin/render-usage sends planGb
  // 30 s (was 10 s, owner 29/12/2026): the history behind it only changes
  // every 2 min, and the server now caches it until then.
  const POLL_MS = 30000;
  const MAX_SPARKLINE_POINTS = 40; // ~20 min of history at 30s intervals

  // Khmer in Chart.js legends/axes: canvas text needs the page's Khmer font.
  if (typeof Chart !== "undefined") {
    Chart.defaults.font.family = '"Krasar", "Khmer OS", system-ui, sans-serif';
  }

  // Cambodia (UTC+7) date key, as the server stores bandwidth days.
  const cambodiaToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

  // Render's monthly plan spread over this month's days, in MB.
  function dailyShare() {
    const gb = Number(state.planGb) || RENDER_FREE_GB;
    const k = new Date(Date.now() + 7 * 3600 * 1000);
    const days = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() + 1, 0)).getUTCDate();
    return { gb, days, mb: (gb * 1024) / days };
  }

  const state = {
    range: 1, // days
    lastPayload: null,
    sparkline: [], // [{t, mbPerMin}]
    timer: null,
    fetching: false,
    planGb: null, // from render-usage
    disabledRoutes: new Set(), // "METHOD /path" — loaded once, updated instantly on toggle
    routeAllowedRoles: new Map() // "METHOD /path" -> array of role strings, only present when restricted
  };

  const ALL_ROLES = ["admin", "user", "viewer_staff", "viewer_manager_a", "viewer_manager_b", "viewer_manager_c"];
  function roleLabel(role) {
    const KEYS = {
      admin: "admin.bandwidth.roleLabelAdmin",
      user: "admin.bandwidth.roleLabelUser",
      viewer_staff: "admin.bandwidth.roleLabelViewerStaff",
      viewer_manager_a: "admin.bandwidth.roleLabelViewerManagerA",
      viewer_manager_b: "admin.bandwidth.roleLabelViewerManagerB",
      viewer_manager_c: "admin.bandwidth.roleLabelViewerManagerC"
    };
    return KEYS[role] ? t(KEYS[role]) : role;
  }

  // ---------- DOM refs ----------
  const el = {
    userLabel: document.getElementById("admUserLabel"),
    lastUpdated: document.getElementById("admLastUpdated"),
    refreshBtn: document.getElementById("admRefreshBtn"),
    rangeButtons: document.querySelectorAll(".adm-range-btn"),
    errorBanner: document.getElementById("admErrorBanner"),

    kpiTodayGb: document.getElementById("admKpiTodayGb"),
    kpiTodayBar: document.getElementById("admKpiTodayBar"),
    kpiTodayPct: document.getElementById("admKpiTodayPct"),
    kpiLiveRate: document.getElementById("admKpiLiveRate"),
    kpiLivePulse: document.getElementById("admKpiLivePulse"),
    kpiRangeTotal: document.getElementById("admKpiRangeTotal"),
    kpiTopRoute: document.getElementById("admKpiTopRoute"),
    kpiTopRouteMb: document.getElementById("admKpiTopRouteMb"),

    tableBody: document.getElementById("admTableBody"),
    tableEmpty: document.getElementById("admTableEmpty")
  };

  // ---------- helpers ----------
  function fmtMb(mb) {
    if (mb >= 1024) return (mb / 1024).toFixed(2) + " GB";
    return mb.toFixed(2) + " MB";
  }

  function fmtTime(d) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function authHeaders() {
    return { Authorization: `Bearer ${window.CMAdmin.token}` };
  }

  function showError(msg) {
    if (!el.errorBanner) return;
    el.errorBanner.textContent = msg;
    el.errorBanner.hidden = !msg;
  }

  // ---------- fetch ----------
  async function fetchStats() {
    if (state.fetching) return;
    state.fetching = true;
    try {
      const res = await fetch(
        `${API_BASE}/api/admin/bandwidth-stats?range=${state.range}`,
        { headers: authHeaders() }
      );

      if (res.status === 401 || res.status === 403) {
        location.replace(window.CM_ADMIN_CONFIG.loginPage);
        return;
      }

      if (!res.ok) throw new Error(`Server responded ${res.status}`);

      const data = await res.json();
      if (!data.ok) throw new Error(data.message || "Unknown server error");

      state.lastPayload = data;
      pushSparklinePoint(data);
      renderAll(data);
      document.dispatchEvent(new CustomEvent("adm-bandwidth", { detail: { data, todayMb: state.todayMb } }));
      showError("");
    } catch (e) {
      console.error("bandwidth-stats fetch failed:", e);
      showError(t("admin.bandwidth.couldNotReachServer"));
    } finally {
      state.fetching = false;
    }
  }

  function pushSparklinePoint(data) {
    // "live" holds everything since the last flush (up to ~2 min), so the
    // rate is that over the time since windowStartedAt.
    const liveBytes = (data.live || []).reduce((s, r) => s + r.bytes, 0);
    const started = Date.parse(data.windowStartedAt);
    const sec = Number.isFinite(started) ? Math.max(10, (Date.now() - started) / 1000) : POLL_MS / 1000;
    const mbPerMin = (liveBytes / 1024 / 1024 / sec) * 60;
    state.sparkline.push({ t: new Date(), mbPerMin });
    if (state.sparkline.length > MAX_SPARKLINE_POINTS) state.sparkline.shift();
  }

  // ---------- render ----------
  function renderAll(data) {
    el.lastUpdated.textContent = t("admin.bandwidth.updated", { time: fmtTime(new Date()) });

    renderKpis(data);
    renderDailyChart(data.dailyTotals || []);
    renderTopRoutesChart(data.topRoutes || []);
    renderTable(data.topRoutes || []);

    el.kpiLivePulse.classList.remove("adm-pulse");
    void el.kpiLivePulse.offsetWidth; // restart animation
    el.kpiLivePulse.classList.add("adm-pulse");
  }

  function renderKpis(data) {
    const today = cambodiaToday();
    const todayRow = (data.dailyTotals || []).find((d) => d.date === today);
    const liveBytesToday =
      (data.live || []).reduce((s, r) => s + r.bytes, 0) / 1024 / 1024;
    const todayMb = (todayRow ? todayRow.mb : 0) + liveBytesToday;
    state.todayMb = todayMb;
    const share = dailyShare();
    const pctReal = (todayMb / share.mb) * 100; // may pass 100: a heavy day
    const pct = Math.min(100, pctReal); // the bar

    el.kpiTodayGb.textContent = fmtMb(todayMb);
    el.kpiTodayPct.textContent = t("admin.bandwidth.pctOfDailyShare", { pct: pctReal < 0.1 && pctReal > 0 ? "<0.1" : pctReal.toFixed(0), mb: fmtMb(share.mb), gb: share.gb, days: share.days });
    el.kpiTodayBar.style.width = `${Math.max(pct, todayMb > 0 ? 0.5 : 0)}%`;
    el.kpiTodayBar.classList.toggle("adm-bar-warn", pctReal >= 70 && pctReal < 100);
    el.kpiTodayBar.classList.toggle("adm-bar-danger", pctReal >= 100);

    const lastPoint = state.sparkline[state.sparkline.length - 1];
    el.kpiLiveRate.textContent = lastPoint ? `${fmtMb(lastPoint.mbPerMin)}/min` : "—";

    el.kpiRangeTotal.textContent = fmtMb(data.totalMb);

    const top = (data.topRoutes || [])[0];
    if (top) {
      el.kpiTopRoute.textContent = top.route;
      el.kpiTopRouteMb.textContent = fmtMb(top.mb);
    } else {
      el.kpiTopRoute.textContent = "—";
      el.kpiTopRouteMb.textContent = "";
    }
  }

  // ---------- charts (Chart.js) ----------
  let dailyChart, routesChart;

  function admThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    return {
      text: cs.getPropertyValue("--adm-text").trim() || (isDark ? "#EAF0FF" : "#14213D"),
      textMuted: cs.getPropertyValue("--adm-text-muted").trim() || "#8FA0C7",
      grid: isDark ? "rgba(255,255,255,0.10)" : "rgba(14, 27, 60,0.10)",
      bar1: cs.getPropertyValue("--adm-navy-700").trim() || "#1A2E57",
      bar2: cs.getPropertyValue("--adm-gold-500").trim() || "#D4AF37"
    };
  }

  function toggleChartEmptyState(canvasId, isEmpty, message) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const wrap = canvas.closest(".adm-chart-wrap");
    if (!wrap) return;

    let emptyEl = wrap.querySelector(".adm-chart-empty");
    if (!emptyEl) {
      emptyEl = document.createElement("div");
      emptyEl.className = "adm-chart-empty";
      wrap.appendChild(emptyEl);
    }
    emptyEl.textContent = message || t("admin.bandwidth.chartEmptyDefault");
    emptyEl.style.display = isEmpty ? "block" : "none";
    canvas.style.visibility = isEmpty ? "hidden" : "visible";
  }

  const thresholdLinePlugin = {
    id: "admThresholdLine",
    afterDraw(chart) {
      const mbLimit = chart.options.plugins?.admThreshold?.mb;
      if (!mbLimit) return;
      const { ctx, chartArea, scales } = chart;
      const y = scales.y.getPixelForValue(mbLimit); // dailyTotals are in MB
      if (y < chartArea.top || y > chartArea.bottom) return;

      const colors = admThemeColors();
      ctx.save();
      ctx.strokeStyle = colors.bar2;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(chartArea.left, y);
      ctx.lineTo(chartArea.right, y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = colors.bar2;
      ctx.font = "11px 'Krasar', sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(t("admin.bandwidth.dailyShareLabel", { mb: fmtMb(mbLimit) }), chartArea.right, y - 4);
      ctx.restore();
    }
  };

  function renderDailyChart(dailyTotals) {
    const canvas = document.getElementById("admDailyChart");
    if (!canvas) return;

    if (typeof Chart === "undefined") {
      toggleChartEmptyState("admDailyChart", true, t("admin.bandwidth.chartLibFailed"));
      return;
    }

    toggleChartEmptyState("admDailyChart", dailyTotals.length === 0);
    if (!dailyTotals.length) return;

    const colors = admThemeColors();
    const labels = dailyTotals.map((d) => d.date.slice(5)); // MM-DD
    const values = dailyTotals.map((d) => +d.mb.toFixed(2));

    if (!dailyChart) {
      dailyChart = new Chart(canvas.getContext("2d"), {
        type: "bar",
        plugins: [thresholdLinePlugin],
        data: {
          labels,
          datasets: [
            {
              label: "MB used / day",
              data: values,
              backgroundColor: colors.bar1,
              borderRadius: 4,
              maxBarThickness: 36
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            admThreshold: { mb: dailyShare().mb }
          },
          scales: {
            y: {
              beginAtZero: true,
              title: { display: true, text: "MB", color: colors.textMuted },
              ticks: { color: colors.textMuted },
              grid: { color: colors.grid }
            },
            x: {
              ticks: { color: colors.textMuted },
              grid: { display: false }
            }
          }
        }
      });
    } else {
      dailyChart.data.labels = labels;
      dailyChart.data.datasets[0].data = values;
      dailyChart.options.plugins.admThreshold.mb = dailyShare().mb;
      dailyChart.update("none");
    }
  }

  function renderTopRoutesChart(topRoutes) {
    const canvas = document.getElementById("admRoutesChart");
    if (!canvas) return;

    if (typeof Chart === "undefined") {
      toggleChartEmptyState("admRoutesChart", true, t("admin.bandwidth.chartLibFailed"));
      return;
    }

    toggleChartEmptyState("admRoutesChart", topRoutes.length === 0);
    if (!topRoutes.length) return;

    const colors = admThemeColors();
    const top10 = topRoutes.slice(0, 10);
    const labels = top10.map((r) => r.route);
    const values = top10.map((r) => +r.mb.toFixed(2));

    if (!routesChart) {
      routesChart = new Chart(canvas.getContext("2d"), {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              label: "MB (range total)",
              data: values,
              backgroundColor: colors.bar2,
              borderRadius: 4,
              maxBarThickness: 22
            }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: {
              beginAtZero: true,
              title: { display: true, text: "MB", color: colors.textMuted },
              ticks: { color: colors.textMuted }
            },
            y: {
              ticks: { color: colors.textMuted },
              grid: { display: false }
            }
          }
        }
      });
    } else {
      routesChart.data.labels = labels;
      routesChart.data.datasets[0].data = values;
      routesChart.update("none");
    }
  }

  function renderTable(topRoutes) {
    if (!el.tableBody) return;
    el.tableBody.innerHTML = "";

    if (!topRoutes.length) {
      el.tableEmpty.hidden = false;
      return;
    }
    el.tableEmpty.hidden = true;

    const grandTotal = topRoutes.reduce((s, r) => s + r.bytes, 0) || 1;

    topRoutes.forEach((r, i) => {
      const avg = r.count ? r.bytes / r.count : 0;
      const pct = ((r.bytes / grandTotal) * 100).toFixed(1);

      // "OUT <hostname>" rows are outbound calls THIS server made (to
      // GitHub, Render's own metrics API, etc.); "IN <method> <path>" rows
      // are request-BODY bytes received on one of this server's own
      // routes (e.g. the VBA sync tool's bulk uploads to /api/grid/rows);
      // "DB <method> <path>" rows are an approximate size of what that
      // route's MongoDB query pulled from Atlas (the leg between this
      // server and the database, which the response-bytes tracker can't
      // see at all — often the largest of the three for a wide bulk
      // row-fetching endpoint). None of the three prefixes is a
      // toggleable/role-restrictable target in its own right — the
      // underlying route already has its own separate (non-prefixed) row
      // for its response bytes, and that's where the real kill switch /
      // role controls for that route live — so all three prefixes get
      // the same badge-only, N/A treatment.
      const isOutbound = r.route.startsWith("OUT ");
      const isInbound = r.route.startsWith("IN ");
      const isDbRead = r.route.startsWith("DB ");
      const isSynthetic = isOutbound || isInbound || isDbRead;

      // Strip the "IN "/"DB " prefix before parsing method/path so that
      // row's underlying route still displays correctly if ever needed —
      // "OUT <hostname>" has no method/path structure at all, so it's
      // left as-is (its parsed "method"/"path" below are never used).
      const parseable = (isInbound || isDbRead) ? r.route.slice(3) : r.route;
      const spaceIdx = parseable.indexOf(" ");
      const method = parseable.slice(0, spaceIdx);
      const path = parseable.slice(spaceIdx + 1);
      const key = `${method} ${path}`;
      const isDisabled = state.disabledRoutes.has(key);
      const isProtected = PROTECTED_ROUTE_KEYS.has(key);

      const syntheticBadge = isOutbound
        ? ` <span class="adm-badge adm-badge-flow-out" title="${t("admin.bandwidth.outboundTitle")}">${t("admin.bandwidth.outboundBadge")}</span>`
        : isInbound
        ? ` <span class="adm-badge adm-badge-flow-in" title="${t("admin.bandwidth.requestBodyTitle")}">${t("admin.bandwidth.requestBodyBadge")}</span>`
        : isDbRead
        ? ` <span class="adm-badge adm-badge-flow-db" title="${t("admin.bandwidth.dbReadTitle")}"><span class="adm-ico adm-ico-database" aria-hidden="true"></span> ${t("admin.bandwidth.dbReadBadge")}</span>`
        : "";

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td class="adm-td-rank">${i + 1}</td>
        <td class="adm-td-route"><span class="adm-route-chip">${escapeHtml(r.route)}</span>${syntheticBadge}</td>
        <td class="adm-td-total">${fmtMb(r.mb)}<small class="adm-td-sub">${t("admin.bandwidth.reqAvg", { n: r.count.toLocaleString(), avg: fmtMb(avg / 1024 / 1024) })} · ${pct}%</small></td>
        <td>${r.count.toLocaleString()}</td>
        <td>${fmtMb(avg / 1024 / 1024)}</td>
        <td>
          <div class="adm-pct-track"><div class="adm-pct-fill" style="width:${pct}%"></div></div>
          <span class="adm-pct-label">${pct}%</span>
        </td>
        <td>
          ${isSynthetic
            ? `<span class="adm-badge adm-badge-status-inactive" title="${t("admin.bandwidth.naKillSwitchTitle")}">${t("admin.bandwidth.naKillSwitch")}</span>`
            : isProtected
            ? `<span class="adm-badge adm-badge-status-inactive" title="${t("admin.bandwidth.protectedKillSwitchTitle")}">${t("admin.bandwidth.protectedBadge")}</span>`
            : `<button type="button" class="adm-toggle-switch${isDisabled ? "" : " adm-toggle-on"}" data-method="${escapeHtml(method)}" data-path="${escapeHtml(path)}" role="switch" aria-checked="${!isDisabled}"><span class="adm-toggle-knob"></span></button>`
          }
        </td>
        <td>
          ${isSynthetic
            ? `<span class="adm-badge adm-badge-status-inactive" title="${t("admin.bandwidth.naRoleTitle")}">${t("admin.bandwidth.naKillSwitch")}</span>`
            : isProtected
            ? `<span class="adm-badge adm-badge-status-inactive">${t("admin.bandwidth.protectedBadge")}</span>`
            : `<button type="button" class="adm-roles-btn">${roleSummaryLabel(key)}</button>`
          }
        </td>
      `;

      const toggleBtn = tr.querySelector(".adm-toggle-switch");
      if (toggleBtn) {
        toggleBtn.addEventListener("click", () => toggleRoute(toggleBtn, method, path));
      }

      const rolesBtn = tr.querySelector(".adm-roles-btn");
      if (rolesBtn) {
        rolesBtn.addEventListener("click", () => openRoleEditor(method, path));
      }

      el.tableBody.appendChild(tr);
    });
  }

  function roleSummaryLabel(key) {
    const roles = state.routeAllowedRoles.get(key);
    if (!roles || roles.length === 0) return t("admin.bandwidth.allRoles");
    if (roles.length === 1) return roleLabel(roles[0]);
    return t("admin.bandwidth.rolesCount", { count: roles.length });
  }

  const PROTECTED_ROUTE_KEYS = new Set([
    "POST /api/auth/login",
    "GET /api/auth/me",
    "POST /api/auth/bootstrap-admin",
    "GET /api/admin/disabled-routes",
    "POST /api/admin/disabled-routes/toggle"
  ]);

  async function loadDisabledRoutes() {
    try {
      const res = await fetch(`${API_BASE}/api/admin/disabled-routes`, { headers: authHeaders() });
      const data = await res.json();
      if (!data.ok) throw new Error(data.message);
      state.disabledRoutes = new Set((data.routes || []).map(r => `${r.method} ${r.path}`));
      renderDisabledList();
    } catch (e) {
      console.error("loadDisabledRoutes failed:", e);
    }
  }

  async function loadRouteAllowedRoles() {
    try {
      const res = await fetch(`${API_BASE}/api/admin/route-roles`, { headers: authHeaders() });
      const data = await res.json();
      if (!data.ok) throw new Error(data.message);
      state.routeAllowedRoles = new Map(
        (data.routes || []).map(r => [`${r.method} ${r.path}`, r.allowedRoles])
      );
    } catch (e) {
      console.error("loadRouteAllowedRoles failed:", e);
    }
  }

  function openRoleEditor(method, path) {
    const key = `${method} ${path}`;
    const currentRoles = new Set(state.routeAllowedRoles.get(key) || []); // empty = all roles allowed

    const bodyNode = document.createElement("div");
    bodyNode.className = "adm-role-editor";
    bodyNode.innerHTML = `
      <p class="adm-role-editor-hint">
        <code>${escapeHtml(method)} ${escapeHtml(path)}</code><br>
        ${t("admin.bandwidth.roleEditorHint")}
      </p>
      <div class="adm-role-checklist">
        ${ALL_ROLES.map(role => `
          <label class="adm-role-check-row">
            <input type="checkbox" value="${role}" ${currentRoles.has(role) ? "checked" : ""}>
            <span>${roleLabel(role)}</span>
          </label>
        `).join("")}
      </div>
      <div class="adm-role-editor-actions">
        <button type="button" id="admRoleEditorCancel">${t("admin.bandwidth.cancel")}</button>
        <button type="button" id="admRoleEditorSave" class="adm-role-editor-save">${t("admin.bandwidth.save")}</button>
      </div>
    `;

    const { body: mountedBody } = AdminUI.openModal({ title: t("admin.bandwidth.allowedRolesTitle"), bodyNode });

    mountedBody.querySelector("#admRoleEditorCancel").addEventListener("click", () => AdminUI.closeModal());
    mountedBody.querySelector("#admRoleEditorSave").addEventListener("click", async () => {
      const selected = [...mountedBody.querySelectorAll(".adm-role-checklist input:checked")].map(cb => cb.value);

      try {
        const res = await fetch(`${API_BASE}/api/admin/route-roles/set`, {
          method: "POST",
          headers: { ...authHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({ method, path, allowedRoles: selected })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) return AdminUI.toast(data.message || t("admin.bandwidth.updateFailed"), "error");

        if (data.allowedRoles && data.allowedRoles.length > 0) {
          state.routeAllowedRoles.set(key, data.allowedRoles);
        } else {
          state.routeAllowedRoles.delete(key);
        }

        AdminUI.closeModal();
        AdminUI.toast(t("admin.bandwidth.accessUpdated", { key }), "success");
        renderTable(state.lastPayload?.topRoutes || []);
      } catch (e) {
        console.error("route-roles/set failed:", e);
        AdminUI.toast(t("admin.bandwidth.couldNotReachServerShort"), "error");
      }
    });
  }

  async function toggleRoute(btn, method, path) {
    const key = `${method} ${path}`;
    const currentlyEnabled = btn.getAttribute("aria-checked") === "true";

    if (currentlyEnabled) {
      const ok = await AdminUI.confirm({
        title: t("admin.bandwidth.disableRouteTitle"),
        message: t("admin.bandwidth.disableRouteMessage", { method, path }),
        confirmLabel: t("admin.bandwidth.disable"),
        danger: true
      });
      if (!ok) return;
    }

    const newDisabled = currentlyEnabled;

    try {
      const res = await fetch(`${API_BASE}/api/admin/disabled-routes/toggle`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ method, path, disabled: newDisabled })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) return AdminUI.toast(data.message || t("admin.bandwidth.updateFailed"), "error");

      if (newDisabled) state.disabledRoutes.add(key);
      else state.disabledRoutes.delete(key);

      btn.setAttribute("aria-checked", String(!newDisabled));
      btn.classList.toggle("adm-toggle-on", !newDisabled);
      renderDisabledList();
      if (state.lastPayload && btn.closest("#admDisabledList")) renderTable(state.lastPayload.topRoutes || []);
      AdminUI.toast(newDisabled ? t("admin.bandwidth.routeDisabled", { key }) : t("admin.bandwidth.routeEnabled", { key }), "success");
    } catch (e) {
      console.error("toggleRoute failed:", e);
      AdminUI.toast(t("admin.bandwidth.couldNotReachServerShort"), "error");
    }
  }

  // Routes currently switched off (kill switch) — listed even when nobody
  // calls them, so they can be turned back on (owner, 29/12/2026).
  function renderDisabledList() {
    const box = document.getElementById("admDisabledList");
    if (!box) return;
    const keys = [...state.disabledRoutes].sort();
    box.hidden = keys.length === 0;
    document.getElementById("admDisabledListTitle").textContent = t("admin.bandwidth.disabledListTitle", { n: keys.length });
    const ul = document.getElementById("admDisabledListRows");
    ul.innerHTML = "";
    keys.forEach(key => {
      const i = key.indexOf(" ");
      const method = key.slice(0, i), path = key.slice(i + 1);
      const li = document.createElement("li");
      li.innerHTML = `<span class="adm-route-chip">${escapeHtml(key)}</span>
        <button type="button" class="adm-toggle-switch" data-method="${escapeHtml(method)}" data-path="${escapeHtml(path)}" role="switch" aria-checked="false"><span class="adm-toggle-knob"></span></button>`;
      const b = li.querySelector(".adm-toggle-switch");
      b.addEventListener("click", () => toggleRoute(b, method, path));
      ul.appendChild(li);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  // ---------- controls ----------
  el.rangeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      el.rangeButtons.forEach((b) => b.classList.remove("adm-active"));
      btn.classList.add("adm-active");
      state.range = Number(btn.dataset.range);
      fetchStats();
    });
  });

  // Refresh: the whole page (memory and Render usage too, not only bandwidth).
  el.refreshBtn?.addEventListener("click", () => {
    fetchStats();
    if (document.getElementById("admRenderUsageCard")) fetchRenderUsage();
    if (document.getElementById("admAtlasNetCard")) fetchAtlasNetwork();
    fetchStorage();
    if (window.AdmMemory) window.AdmMemory.load();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearInterval(state.timer);
    } else {
      fetchStats();
      state.timer = setInterval(fetchStats, POLL_MS);
      // The slow cards skip their timers while hidden; catch up now.
      if (document.getElementById("admRenderUsageCard")) fetchRenderUsage();
      if (document.getElementById("admAtlasNetCard")) fetchAtlasNetwork();
      fetchStorage();
    }
  });

  // ---------- init ----------
  async function init() {
    if (el.userLabel) {
      // Starts tagged data-i18n="admin.common.adminFallback" — drop it
      // now that JS owns this element's content, so a later
      // CMI18n.apply() pass can't stomp a real admin name back to the
      // fallback label.
      el.userLabel.removeAttribute("data-i18n");
      el.userLabel.textContent = window.CMAdmin.fullname || window.CMAdmin.username || (window.CMI18n ? CMI18n.t("admin.common.adminFallback") : "Admin");
    }
    await loadDisabledRoutes(); // must resolve first so renderTable() shows correct toggle state
    await loadRouteAllowedRoles(); // same — must resolve before first renderTable() call
    fetchStats();
    state.timer = setInterval(fetchStats, POLL_MS);

    if (document.getElementById("admRenderUsageCard")) {
      fetchRenderUsage();
      setInterval(() => { if (!document.hidden) fetchRenderUsage(); }, 5 * 60 * 1000); // Render's data is hourly-resolution

      const debugBtn = document.getElementById("admRenderDebugBtn");
      debugBtn?.addEventListener("click", fetchRenderDebug);
    }

    if (document.getElementById("admAtlasNetCard")) {
      fetchAtlasNetwork();
      setInterval(() => { if (!document.hidden) fetchAtlasNetwork(); }, 15 * 60 * 1000); // server caches 15 min; Atlas data is hourly
    }

    fetchStorage();
    setInterval(() => { if (!document.hidden) fetchStorage(); }, 15 * 60 * 1000); // server caches 5 min
  }

  // ---------- Atlas storage (free cluster: 512 MB) — for the summary tile ----------
  async function fetchStorage() {
    if (!document.getElementById("admSumStorage")) return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/mongo-usage`, { headers: authHeaders() });
      const data = await res.json();
      if (res.ok && data.ok) document.dispatchEvent(new CustomEvent("adm-storage", { detail: data }));
    } catch (e) {
      console.error("mongo-usage fetch failed:", e);
    }
  }

  // ---------- Atlas network, last 7 days (free cluster: 10 GB in / 10 GB out) ----------
  function setAtlasBar(barId, valueId, gb, pct, limit) {
    const bar = document.getElementById(barId);
    bar.style.width = `${Math.min(100, pct)}%`;
    bar.classList.toggle("adm-bar-warn", pct >= 70 && pct < 90);
    bar.classList.toggle("adm-bar-danger", pct >= 90);
    document.getElementById(valueId).textContent = `${gb.toFixed(2)} / ${limit} GB (${pct}%)`;
  }

  async function fetchAtlasNetwork() {
    const loadingEl = document.getElementById("admAtlasNetLoading");
    const bodyEl = document.getElementById("admAtlasNetBody");
    const setupEl = document.getElementById("admAtlasNetSetup");
    const showSetup = (text) => {
      loadingEl.hidden = true;
      bodyEl.hidden = true;
      setupEl.hidden = false;
      if (text) {
        setupEl.removeAttribute("data-i18n-html");
        setupEl.textContent = text;
      }
    };

    try {
      const res = await fetch(`${API_BASE}/api/admin/atlas-network`, { headers: authHeaders() });
      const data = await res.json();
      if (!data.ok) return showSetup(t("admin.bandwidth.atlasNetError", { message: data.message || res.status }));
      document.dispatchEvent(new CustomEvent("adm-atlas-network", { detail: data }));
      if (!data.configured) return showSetup("");

      loadingEl.hidden = true;
      setupEl.hidden = true;
      bodyEl.hidden = false;
      setAtlasBar("admAtlasOutBar", "admAtlasOut", data.outGb, data.pctOut, data.limitGb);
      setAtlasBar("admAtlasInBar", "admAtlasIn", data.inGb, data.pctIn, data.limitGb);
      const time = data.fetchedAt ? fmtTime(new Date(data.fetchedAt)) : "—";
      document.getElementById("admAtlasNetSub").textContent = t("admin.bandwidth.atlasNetSub", { limit: data.limitGb, time });

      const days = (data.daily || []).slice().reverse();
      document.getElementById("admAtlasNetDaily").innerHTML = days.map(d => `
        <div class="adm-render-source-row">
          <span>${String(d.date).split("-").reverse().join("/")}</span>
          <span>${t("admin.bandwidth.atlasNetDayRow", { out: fmtMb(Number(d.outMb) || 0), in: fmtMb(Number(d.inMb) || 0) })}</span>
        </div>
      `).join("");
    } catch (e) {
      console.error("atlas-network fetch failed:", e);
      showSetup(t("admin.bandwidth.atlasNetError", { message: e.message }));
    }
  }

  async function fetchRenderDebug() {
    const btn = document.getElementById("admRenderDebugBtn");
    const out = document.getElementById("admRenderDebugOutput");
    btn.textContent = t("admin.bandwidth.loadingRawResponse");
    btn.disabled = true;

    try {
      const res = await fetch(`${API_BASE}/api/admin/render-usage?debug=1`, { headers: authHeaders() });
      const data = await res.json();
      out.value = JSON.stringify(data, null, 2);
      out.hidden = false;
      btn.textContent = t("admin.bandwidth.rawResponseLoaded");
    } catch (e) {
      out.value = t("admin.bandwidth.fetchFailed", { message: e.message });
      out.hidden = false;
      btn.textContent = t("admin.bandwidth.showRawResponse");
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Render account usage (real number, matches Render's dashboard) ----------
  async function fetchRenderUsage() {
    const loadingEl = document.getElementById("admRenderLoading");
    const bodyEl = document.getElementById("admRenderUsageBody");
    const setupEl = document.getElementById("admRenderSetup");

    try {
      const res = await fetch(`${API_BASE}/api/admin/render-usage`, { headers: authHeaders() });
      const data = await res.json();

      if (!data.ok) {
        loadingEl.hidden = true;
        bodyEl.hidden = true;
        setupEl.hidden = false;
        if (data.message) {
          // A server-provided message overrides the translated
          // placeholder — drop data-i18n so a later CMI18n.apply()
          // pass can't stomp it back.
          setupEl.removeAttribute("data-i18n");
          setupEl.textContent = data.message;
        }
        return;
      }

      document.dispatchEvent(new CustomEvent("adm-render-usage", { detail: data }));
      if (Number(data.planGb) > 0 && Number(data.planGb) !== state.planGb) {
        state.planGb = Number(data.planGb);
        if (state.lastPayload) renderAll(state.lastPayload);
      }
      loadingEl.hidden = true;
      setupEl.hidden = true;
      bodyEl.hidden = false;

      document.getElementById("admRenderTotal").textContent = `${data.totalGb.toFixed(2)} GB / ${data.planGb} GB`;
      document.getElementById("admRenderTotalSub").textContent = t("admin.bandwidth.pctOfMonthlyFreeTier", { pct: data.pctUsed });

      const bar = document.getElementById("admRenderBar");
      bar.style.width = `${Math.min(100, data.pctUsed)}%`;
      bar.classList.toggle("adm-bar-warn", data.pctUsed >= 70 && data.pctUsed < 100);
      bar.classList.toggle("adm-bar-danger", data.pctUsed >= 100);

      // "Unbilled Charges" — server-computed estimate (see fetchRenderUsage()
      // in CM-backend): GB used beyond the free tier this billing month,
      // priced at Render's real Outgoing Bandwidth overage rate ($0.15/GB,
      // confirmed off the account's own Billing page — Render's API has no
      // billing/invoice endpoint to read this from directly). Still an
      // estimate, not the actual invoice line, since it's derived from the
      // Metrics API rather than Render's billing engine.
      const overageEl = document.getElementById("admRenderOverage");
      const overageTextEl = document.getElementById("admRenderOverageText");
      if (overageEl && overageTextEl) {
        const overageGb = data.overageGb || 0;
        const unbilledUsd = data.estimatedUnbilledUsd || 0;
        overageTextEl.textContent = overageGb > 0
          ? t("admin.bandwidth.unbilledChargesEst", { usd: unbilledUsd.toFixed(2), gb: overageGb.toFixed(2), rate: (data.overageUsdPerGb || 0.15).toFixed(2) })
          : t("admin.bandwidth.unbilledChargesZero");
        overageEl.classList.toggle("adm-render-overage-active", overageGb > 0);
      }

      const sourcesEl = document.getElementById("admRenderSources");
      const entries = Object.entries(data.bySourceGb || {});
      sourcesEl.innerHTML = entries.length
        ? entries
            .sort((a, b) => b[1] - a[1])
            .map(([label, gb]) => `
              <div class="adm-render-source-row">
                <span>${label}</span>
                <span>${fmtMb(gb * 1024)}</span>
              </div>
            `)
            .join("")
        : "";
    } catch (e) {
      console.error("render-usage fetch failed:", e);
      loadingEl.hidden = true;
      bodyEl.hidden = true;
      setupEl.hidden = false;
      setupEl.textContent = t("admin.bandwidth.couldNotLoadRenderUsage");
    }
  }

  document.readyState === "loading"
    ? document.addEventListener("DOMContentLoaded", init)
    : init();
})();
