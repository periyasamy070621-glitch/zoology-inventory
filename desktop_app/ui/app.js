/* Zoology Laboratory Inventory Management System — Lightweight Offline UI */
(function () {
  "use strict";

  const CATEGORY_META = {
    equipment: {
      title: "Equipment",
      subtitle: "Track microscopes, centrifuges, balances, and laboratory instruments.",
      addLabel: "Add Equipment",
      nameLabel: "Equipment name",
      defaultUnit: "Units",
      filters: ["Good", "Fair", "Needs Repair", "Damaged"],
    },
    chemicals: {
      title: "Chemicals",
      subtitle: "Track reagents, stains, preservatives, units, and optional expiry dates.",
      addLabel: "Add Chemical",
      nameLabel: "Chemical name",
      defaultUnit: "mL",
      filters: ["expiring", "Good", "Damaged"],
    },
    glassware: {
      title: "Glassware",
      subtitle: "Manage beakers, flasks, cylinders, test tubes, and capacities.",
      addLabel: "Add Glassware",
      nameLabel: "Glassware name",
      defaultUnit: "Pieces",
      filters: ["Good", "Fair", "Damaged"],
    },
    specimens: {
      title: "Specimens",
      subtitle: "Zoological preserved, museum, and anatomical specimen register.",
      addLabel: "Add Specimen",
      nameLabel: "Specimen name",
      defaultUnit: "Jars",
      filters: ["Good", "Fair", "Damaged"],
    },
    charts: {
      title: "Charts",
      subtitle: "Educational wall charts, diagrams, and anatomical teaching models.",
      addLabel: "Add Chart",
      nameLabel: "Chart name",
      defaultUnit: "Pieces",
      filters: ["Good", "Fair", "Damaged"],
    },
  };

  const PAGE_TITLES = {
    dashboard: "Dashboard",
    equipment: "Equipment",
    chemicals: "Chemicals",
    glassware: "Glassware",
    specimens: "Specimens",
    charts: "Charts",
    maintenance: "Maintenance",
    recycle_bin: "Recycle Bin",
    users: "Users & Audit",
    account: "My Account",
    settings: "Backup & Settings",
  };

  const ADMIN_ONLY_VIEWS = new Set(["recycle_bin", "users", "settings"]);

  // Session token is held strictly in JS memory — never stored in localStorage or sessionStorage.
  const state = {
    token: null,
    user: null,
    view: "dashboard",
    search: "",
    statusFilter: "all",
    binCategory: "all",
    binUser: "all",
    binDate: "",
    binSort: "newest",
    page: 1,
    theme: "light",
    appInfo: null,
    searchTimer: null,
    toastTimer: null,
    confirmCallback: null,
  };

  function isAdmin() {
    return Boolean(state.user && state.user.role === "super_admin");
  }

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function todayISO() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function fmtDate(val) {
    if (!val) return "—";
    const s = String(val).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, m, d] = s.split("-");
      return `${d}-${m}-${y}`;
    }
    return s;
  }

  function fmtDateTime(val) {
    if (!val) return "—";
    const s = String(val).replace("T", " ").slice(0, 16);
    const datePart = s.slice(0, 10);
    const timePart = s.slice(11, 16);
    return timePart ? `${fmtDate(datePart)} ${timePart}` : fmtDate(datePart);
  }

  function fmtMoney(val) {
    const num = Number(val || 0);
    return "₹" + num.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function fmtBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function statusClass(status) {
    const s = String(status || "").toLowerCase();
    if (s === "good" || s === "completed" || s === "active") return "status-good";
    if (s === "fair" || s === "pending" || s === "in progress") return "status-warn";
    if (s === "damaged" || s === "needs repair" || s === "expired" || s === "inactive" || s === "locked") return "status-danger";
    return "status-neutral";
  }

  function api() {
    if (!window.pywebview || !window.pywebview.api) {
      throw new Error("Desktop bridge is not ready yet.");
    }
    return window.pywebview.api;
  }

  function handleAuthFailure(res) {
    if (res && !res.ok && res.code === "AUTH_REQUIRED") {
      clearSessionToLogin(res.error || "Please sign in again.");
      return true;
    }
    return false;
  }

  function showToast(message, type) {
    const el = document.getElementById("toast");
    const msg = document.getElementById("toast-message");
    el.className = "toast " + (type || "info");
    msg.textContent = message;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.add("hidden"), 4000);
  }

  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    const label = document.getElementById("theme-label");
    const icon = document.getElementById("theme-icon");
    if (label) label.textContent = state.theme === "dark" ? "Light" : "Dark";
    const svgPath =
      state.theme === "dark"
        ? '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>'
        : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
    if (icon) icon.innerHTML = svgPath;
    const authThemeIcon = document.querySelector("#auth-theme-btn svg");
    if (authThemeIcon) authThemeIcon.innerHTML = svgPath;
  }

  function updateRecycleBadge(count) {
    const badge = document.getElementById("recycle-badge");
    if (!badge) return;
    const n = Number(count || 0);
    badge.textContent = String(n);
    badge.classList.toggle("hidden", !isAdmin() || n <= 0);
  }

  function syncRoleUI() {
    const admin = isAdmin();
    document.querySelectorAll(".admin-only").forEach((el) => {
      el.classList.toggle("hidden", !admin);
    });
    if (state.user) {
      document.getElementById("sidebar-user-name").textContent = state.user.full_name;
      document.getElementById("sidebar-user-role").textContent = state.user.role_label;
      document.getElementById("topbar-role").textContent = state.user.role_label;
    }
  }

  function openModal(title, bodyHtml, subtitle) {
    document.getElementById("modal-title").textContent = title;
    const subEl = document.getElementById("modal-subtitle");
    if (subtitle) {
      subEl.textContent = subtitle;
      subEl.classList.remove("hidden");
    } else {
      subEl.classList.add("hidden");
    }
    document.getElementById("modal-body").innerHTML = bodyHtml;
    document.getElementById("modal-overlay").classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modal-overlay").classList.add("hidden");
    document.getElementById("modal-body").innerHTML = "";
  }

  function openConfirm(title, message, confirmLabel, onConfirm) {
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-message").textContent = message;
    document.getElementById("confirm-ok-btn").textContent = confirmLabel || "Delete";
    state.confirmCallback = onConfirm;
    document.getElementById("confirm-overlay").classList.remove("hidden");
  }

  function closeConfirm() {
    document.getElementById("confirm-overlay").classList.add("hidden");
    state.confirmCallback = null;
  }

  function setAuthError(msg) {
    const errEl = document.getElementById("auth-error");
    if (!msg) {
      errEl.textContent = "";
      errEl.classList.add("hidden");
      return;
    }
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
  }

  function showAuthScreen(needsSetup, rememberedUsername, optionalError) {
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("auth-screen").classList.remove("hidden");
    setAuthError(optionalError || "");

    const loginForm = document.getElementById("login-form");
    const setupForm = document.getElementById("setup-form");
    if (needsSetup) {
      document.getElementById("auth-heading").textContent = "Initial Admin Setup";
      document.getElementById("auth-subheading").textContent = "Create your Super Admin account to get started.";
      loginForm.classList.add("hidden");
      setupForm.classList.remove("hidden");
      setTimeout(() => document.getElementById("setup-fullname").focus(), 40);
    } else {
      document.getElementById("auth-heading").textContent = "Sign In";
      document.getElementById("auth-subheading").textContent = "Enter your authorized laboratory credentials to continue.";
      setupForm.classList.add("hidden");
      loginForm.classList.remove("hidden");
      const userInput = document.getElementById("login-username");
      const passInput = document.getElementById("login-password");
      const remCheck = document.getElementById("login-remember");
      userInput.value = rememberedUsername || "";
      remCheck.checked = Boolean(rememberedUsername);
      passInput.value = "";
      setTimeout(() => (userInput.value ? passInput : userInput).focus(), 40);
    }
  }

  function clearSessionToLogin(optionalError) {
    state.token = null;
    state.user = null;
    state.view = "dashboard";
    closeModal();
    closeConfirm();
    api()
      .get_auth_status()
      .then((res) => {
        const d = res.ok ? res.data : {};
        showAuthScreen(Boolean(d.needs_setup), d.remembered_username || "", optionalError || "");
      })
      .catch(() => {
        showAuthScreen(false, "", optionalError || "");
      });
  }

  async function enterAuthenticatedApp(sessionData) {
    state.token = sessionData.token;
    state.user = sessionData.user;
    syncRoleUI();
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    setAuthError("");
    await navigate("dashboard");
  }

  function setNavActive(view) {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-view") === view);
    });
    document.getElementById("crumb-page").textContent = PAGE_TITLES[view] || view;
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebar-backdrop").classList.remove("show");
  }

  async function navigate(view) {
    if (!state.token) {
      clearSessionToLogin("Please sign in to access the application.");
      return;
    }
    if (ADMIN_ONLY_VIEWS.has(view) && !isAdmin()) {
      showToast("Super Admin permission is required for that section.", "error");
      return;
    }
    state.view = view;
    state.search = "";
    state.statusFilter = "all";
    state.binCategory = "all";
    state.binUser = "all";
    state.binDate = "";
    state.binSort = "newest";
    state.page = 1;
    setNavActive(view);
    await renderCurrentView();
  }

  async function renderCurrentView() {
    if (!state.token) return clearSessionToLogin("");
    const content = document.getElementById("content");
    if (state.view === "dashboard") return renderDashboard(content);
    if (CATEGORY_META[state.view]) return renderCategory(content, state.view);
    if (state.view === "maintenance") return renderMaintenance(content);
    if (state.view === "recycle_bin") return renderRecycleBin(content);
    if (state.view === "users") return renderUsers(content);
    if (state.view === "account") return renderAccount(content);
    if (state.view === "settings") return renderSettings(content);
  }

  // ==================== DASHBOARD CHARTS (ZERO-DEPENDENCY SVG) ====================
  function renderBarChartSvg(items, colors, valueSuffix) {
    const W = 440;
    const H = 205;
    const padL = 34;
    const padR = 14;
    const padT = 24;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = Math.max(1, ...items.map((d) => Number(d.value || 0)));
    const niceMax = maxVal <= 4 ? 4 : Math.ceil(maxVal / 4) * 4;
    const steps = 4;

    let grid = "";
    for (let i = 0; i <= steps; i++) {
      const val = Math.round((niceMax / steps) * i);
      const y = padT + plotH - (plotH * i) / steps;
      grid += `<line class="chart-grid-line" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"/>`;
      grid += `<text class="chart-axis-label" x="${padL - 8}" y="${y + 4}" text-anchor="end">${val}</text>`;
    }

    const slot = plotW / Math.max(1, items.length);
    const barW = Math.min(46, Math.max(18, slot * 0.56));
    let bars = "";
    items.forEach((d, idx) => {
      const v = Number(d.value || 0);
      const h = (v / niceMax) * plotH;
      const x = padL + slot * idx + (slot - barW) / 2;
      const y = padT + plotH - h;
      const color = colors[idx % colors.length];
      const titleText = d.tooltip || `${d.label}: ${v}${valueSuffix || ""}`;
      bars += `<g>
        <rect class="chart-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" rx="4" fill="${color}">
          <title>${esc(titleText)}</title>
        </rect>
        <text class="chart-value-label" x="${(x + barW / 2).toFixed(1)}" y="${Math.max(14, y - 6).toFixed(1)}" text-anchor="middle">${v}</text>
        <text class="chart-axis-label" x="${(x + barW / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle">${esc(d.label)}</text>
      </g>`;
    });

    return `<div class="chart-wrap"><svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img">${grid}${bars}</svg></div>`;
  }

  function renderDonutChartSvg(items, colors, centerLabel) {
    const total = items.reduce((acc, d) => acc + Number(d.value || 0), 0);
    const R = 58;
    const C = 2 * Math.PI * R;
    let offset = 0;
    let arcs = `<circle cx="82" cy="82" r="${R}" fill="none" stroke="var(--surface-alt)" stroke-width="22"/>`;

    if (total > 0) {
      items.forEach((d, idx) => {
        const v = Number(d.value || 0);
        if (v <= 0) return;
        const dash = (v / total) * C;
        const color = colors[idx % colors.length];
        arcs += `<circle cx="82" cy="82" r="${R}" fill="none" stroke="${color}" stroke-width="22"
          stroke-dasharray="${dash.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 82 82)"><title>${esc(d.label)}: ${v} (${Math.round((v / total) * 100)}%)</title></circle>`;
        offset += dash;
      });
    }

    const legend = items
      .map((d, idx) => {
        const v = Number(d.value || 0);
        const pct = total > 0 ? Math.round((v / total) * 100) : 0;
        const color = colors[idx % colors.length];
        return `<div class="legend-row">
          <span class="legend-left"><span class="legend-swatch" style="background:${color}"></span>${esc(d.label)}</span>
          <span class="legend-val">${v} <span class="muted" style="font-weight:400;">(${pct}%)</span></span>
        </div>`;
      })
      .join("");

    return `<div class="donut-layout">
      <svg class="donut-svg" viewBox="0 0 164 164" role="img">
        ${arcs}
        <text class="donut-center-val" x="82" y="81" text-anchor="middle">${total}</text>
        <text class="donut-center-sub" x="82" y="99" text-anchor="middle">${esc(centerLabel)}</text>
      </svg>
      <div class="chart-legend">${legend}</div>
    </div>`;
  }

  // ==================== DASHBOARD ====================
  async function renderDashboard(container) {
    const res = await api().get_dashboard(state.token);
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      container.innerHTML = `<div class="card card-pad empty-state"><strong>Unable to load dashboard</strong>${esc(res.error)}</div>`;
      return;
    }
    const d = res.data;
    if (typeof d.recycle_bin_count === "number") updateRecycleBadge(d.recycle_bin_count);

    const catColors = ["#1D5EA8", "#0F766E", "#D97706", "#4F46E5", "#64748B"];
    const condColors = ["#047857", "#D97706", "#EA580C", "#B91C1C"];
    const maintColors = ["#D97706", "#2563EB", "#047857", "#B91C1C"];

    const catBarData = d.categories.map((c) => ({
      label: c.label,
      value: c.item_count,
      tooltip: `${c.label}: ${c.item_count} item(s), ${c.total_qty} total units`,
    }));
    const catBarHtml = renderBarChartSvg(catBarData, catColors);
    const catDonutHtml = renderDonutChartSvg(catBarData, catColors, "Items");

    const condItems = (d.condition_breakdown || [
      { label: "Good", count: 0 },
      { label: "Fair", count: 0 },
      { label: "Needs Repair", count: 0 },
      { label: "Damaged", count: 0 },
    ]).map((c) => ({ label: c.label, value: c.count }));
    const condDonutHtml = renderDonutChartSvg(condItems, condColors, "Tracked");

    const maintBarData = [
      { label: "Pending", value: d.maintenance.pending_only_count ?? d.maintenance.pending_count },
      { label: "In Progress", value: d.maintenance.in_progress_count ?? 0 },
      { label: "Completed", value: d.maintenance.completed_count },
      { label: "Damaged", value: d.maintenance.damaged_count },
    ];
    const maintBarHtml = renderBarChartSvg(maintBarData, maintColors, " log(s)");

    const attentionHtml =
      d.attention_items.length === 0
        ? `<div class="empty-state"><strong>All items in good standing</strong>No damaged equipment or chemicals nearing expiry.</div>`
        : `<div class="table-wrap"><table><thead><tr><th>Item</th><th>Category</th><th>Status / Expiry</th></tr></thead><tbody>${d.attention_items
            .map(
              (it) => `<tr>
                <td><div class="item-title">${esc(it.name)}</div><div class="item-sub mono">${esc(it.item_code)}</div></td>
                <td>${esc(it.category_label)}</td>
                <td><span class="status-label ${statusClass(it.condition_status)}">${esc(it.condition_status)}</span>${
                it.next_expiry ? `<div class="item-sub mono">Exp: ${fmtDate(it.next_expiry)}</div>` : ""
              }</td>
              </tr>`
            )
            .join("")}</tbody></table></div>`;

    const maintHtml =
      d.recent_maintenance.length === 0
        ? `<div class="empty-state"><strong>No maintenance records yet</strong>Log repairs or inspections in Maintenance.</div>`
        : `<div class="table-wrap"><table><thead><tr><th>Item</th><th>Issue</th><th>Date</th><th>Status</th></tr></thead><tbody>${d.recent_maintenance
            .map(
              (m) => `<tr>
                <td><div class="item-title">${esc(m.item_name)}</div><div class="item-sub">${esc(m.category_label)}</div></td>
                <td>${esc(m.issue_description)}</td>
                <td class="mono">${fmtDate(m.maintenance_date)}</td>
                <td><span class="status-label ${statusClass(m.status)}">${esc(m.status)}</span></td>
              </tr>`
            )
            .join("")}</tbody></table></div>`;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Dashboard</h1>
          <p>Live laboratory inventory charts, summary metrics, and maintenance overview.</p>
        </div>
        <button class="btn-primary" id="dash-add-maint" type="button">+ Log Maintenance</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Total Inventory Items</span>
          <span class="kpi-value">${d.total_items}</span>
          <span class="kpi-note">${d.total_units} total units available</span>
        </div>
        <div class="kpi-card warn">
          <span class="kpi-label">Pending Maintenance</span>
          <span class="kpi-value">${d.maintenance.pending_count}</span>
          <span class="kpi-note">${d.maintenance.due_soon_count} due / overdue</span>
        </div>
        <div class="kpi-card danger">
          <span class="kpi-label">Damaged Items</span>
          <span class="kpi-value">${d.damaged_items}</span>
          <span class="kpi-note">${d.maintenance.damaged_count} flagged in maintenance</span>
        </div>
        <div class="kpi-card success">
          <span class="kpi-label">Completed Services</span>
          <span class="kpi-value">${d.maintenance.completed_count}</span>
          <span class="kpi-note">Total cost: ${fmtMoney(d.maintenance.total_cost)}</span>
        </div>
      </div>

      <div class="charts-grid">
        <div class="card">
          <div class="card-header">
            <h2>Inventory by Category</h2>
            <span class="muted" style="font-size:12px;">${d.expiring_chemicals} expiring chemical(s)</span>
          </div>
          <div class="card-pad">${catBarHtml}</div>
        </div>
        <div class="card">
          <div class="card-header">
            <h2>Category Distribution</h2>
            <span class="muted" style="font-size:12px;">Share of total items</span>
          </div>
          <div class="card-pad">${catDonutHtml}</div>
        </div>
        <div class="card">
          <div class="card-header">
            <h2>Item Condition Breakdown</h2>
            <span class="muted" style="font-size:12px;">Active inventory health</span>
          </div>
          <div class="card-pad">${condDonutHtml}</div>
        </div>
        <div class="card">
          <div class="card-header">
            <h2>Maintenance Status Overview</h2>
            <span class="muted" style="font-size:12px;">${d.maintenance.total_records} total log(s)</span>
          </div>
          <div class="card-pad">${maintBarHtml}</div>
        </div>
      </div>

      <div class="two-col">
        <div class="card">
          <div class="card-header"><h2>Items Needing Attention</h2></div>
          ${attentionHtml}
        </div>
        <div class="card">
          <div class="card-header">
            <h2>Recent Maintenance Activity</h2>
            <button class="btn-outline btn-sm" id="dash-view-maint" type="button">View All</button>
          </div>
          ${maintHtml}
        </div>
      </div>
    `;

    document.getElementById("dash-add-maint").addEventListener("click", () => openMaintenanceModal(null));
    document.getElementById("dash-view-maint").addEventListener("click", () => navigate("maintenance"));
  }

  // ==================== INVENTORY CATEGORIES ====================
  async function renderCategory(container, slug) {
    const meta = CATEGORY_META[slug];
    const res = await api().list_items(state.token, slug, state.search, state.statusFilter, state.page, 12);
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      container.innerHTML = `<div class="card card-pad empty-state"><strong>Error</strong>${esc(res.error)}</div>`;
      return;
    }
    const { items, total, page, total_pages } = res.data;

    let extraColHeader = "";
    if (slug === "chemicals") extraColHeader = "<th>Expiry Date</th>";
    if (slug === "glassware") extraColHeader = "<th>Size / Capacity</th>";
    if (slug === "specimens") extraColHeader = "<th>Specimen Type</th>";
    if (slug === "charts") extraColHeader = "<th>Subject</th>";

    const rowsHtml = items
      .map((it) => {
        let extraCell = "";
        if (slug === "chemicals") extraCell = `<td class="mono">${fmtDate(it.expiry_date)}</td>`;
        if (slug === "glassware") extraCell = `<td>${esc(it.capacity || "—")}</td>`;
        if (slug === "specimens") extraCell = `<td>${esc(it.specimen_type || "—")}</td>`;
        if (slug === "charts") extraCell = `<td>${esc(it.chart_subject || "—")}</td>`;

        return `<tr>
          <td>
            <div class="item-title">${esc(it.name)}</div>
            <div class="item-sub mono">${esc(it.item_code)}${it.maintenance_count > 0 ? ` · ${it.maintenance_count} service log(s)` : ""}</div>
          </td>
          ${extraCell}
          <td class="mono">${it.quantity} ${esc(it.unit)}</td>
          ${
            slug === "chemicals"
              ? `<td>${esc(it.storage_location || "—")}</td>`
              : `<td><span class="status-label ${statusClass(it.condition_status)}">${esc(it.condition_status)}</span></td>
                 <td>${esc(it.storage_location || "—")}</td>`
          }
          <td class="actions-cell">
            <button class="icon-btn" data-action="history" data-id="${it.id}" title="Details & maintenance history">
              <svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            <button class="icon-btn" data-action="edit" data-id="${it.id}" title="Edit record">
              <svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="icon-btn danger" data-action="delete" data-id="${it.id}" data-name="${esc(it.name)}" title="Move to Recycle Bin">
              <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            </button>
          </td>
        </tr>`;
      })
      .join("");

    const filterOptions = meta.filters
      .map(
        (f) =>
          `<option value="${esc(f)}" ${state.statusFilter === f ? "selected" : ""}>${
            f === "expiring" ? "Expiring Soon" : esc(f)
          }</option>`
      )
      .join("");

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>${esc(meta.title)}</h1>
          <p>${esc(meta.subtitle)}</p>
        </div>
        <button class="btn-primary" id="cat-add-btn" type="button">+ ${esc(meta.addLabel)}</button>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-box">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input class="input" id="cat-search" type="search" placeholder="Search ${esc(meta.title.toLowerCase())}, code, location..." value="${esc(state.search)}">
          </div>
          <select id="cat-filter">
            <option value="all">All Statuses</option>
            ${filterOptions}
          </select>
        </div>

        ${
          items.length === 0
            ? `<div class="empty-state"><strong>No ${esc(meta.title.toLowerCase())} records found</strong>Add a record or adjust your search filter.</div>`
            : `<div class="table-wrap"><table><thead><tr>
                <th>${esc(meta.nameLabel)}</th>
                ${extraColHeader}
                <th>Quantity</th>
                ${slug === "chemicals" ? "<th>Storage Location</th>" : "<th>Condition</th><th>Location</th>"}
                <th class="text-right">Actions</th>
              </tr></thead><tbody>${rowsHtml}</tbody></table></div>`
        }

        <div class="pagination">
          <span class="mono">${total} record(s) · Page ${page} of ${total_pages}</span>
          <div class="page-btns">
            <button class="btn-outline btn-sm" id="pg-prev" type="button" ${page <= 1 ? "disabled" : ""}>Previous</button>
            <button class="btn-outline btn-sm" id="pg-next" type="button" ${page >= total_pages ? "disabled" : ""}>Next</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById("cat-add-btn").addEventListener("click", () => openItemModal(slug, null));

    const searchInput = document.getElementById("cat-search");
    searchInput.addEventListener("input", (e) => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        state.search = e.target.value;
        state.page = 1;
        renderCategory(container, slug);
      }, 200);
    });

    document.getElementById("cat-filter").addEventListener("change", (e) => {
      state.statusFilter = e.target.value;
      state.page = 1;
      renderCategory(container, slug);
    });

    document.getElementById("pg-prev").addEventListener("click", () => {
      if (state.page > 1) { state.page--; renderCategory(container, slug); }
    });
    document.getElementById("pg-next").addEventListener("click", () => {
      if (state.page < total_pages) { state.page++; renderCategory(container, slug); }
    });

    container.querySelectorAll("[data-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.getAttribute("data-action");
        const id = Number(btn.getAttribute("data-id"));
        if (action === "history") {
          openItemDetailModal(id);
        } else if (action === "edit") {
          const itemRes = await api().get_item(state.token, id);
          if (handleAuthFailure(itemRes)) return;
          if (itemRes.ok) openItemModal(slug, itemRes.data);
          else showToast(itemRes.error, "error");
        } else if (action === "delete") {
          const name = btn.getAttribute("data-name");
          openConfirm(
            "Move to Recycle Bin",
            `Move "${name}" to the Recycle Bin? All linked maintenance history will be preserved safely and can be restored by a Super Admin.`,
            "Move to Bin",
            async () => {
              const delRes = await api().delete_item(state.token, id);
              if (handleAuthFailure(delRes)) return;
              if (delRes.ok) {
                showToast(delRes.message, "success");
                refreshRecycleBadge();
                renderCategory(container, slug);
              } else {
                showToast(delRes.error, "error");
              }
            }
          );
        }
      });
    });
  }

  async function refreshRecycleBadge() {
    if (!isAdmin() || !state.token) return;
    const res = await api().get_app_info(state.token);
    if (res.ok && typeof res.data.recycle_bin_count === "number") {
      updateRecycleBadge(res.data.recycle_bin_count);
    }
  }

  function openItemModal(slug, existing) {
    const meta = CATEGORY_META[slug];
    const isEdit = Boolean(existing);
    const val = (k, fallback) => esc(existing && existing[k] != null ? existing[k] : fallback || "");

    const condOptions = ["Good", "Fair", "Needs Repair", "Damaged"]
      .map((c) => `<option value="${c}" ${(existing?.condition_status || "Good") === c ? "selected" : ""}>${c}</option>`)
      .join("");

    let fields = "";
    if (slug === "equipment") {
      fields = `
        <div class="form-field full"><label>Equipment name<span class="req">*</span></label><input class="input" name="name" required value="${val("name")}" placeholder="e.g., Compound Microscope"></div>
        <div class="form-field"><label>Quantity<span class="req">*</span></label><input class="input mono" name="quantity" type="number" min="0" step="1" required value="${val("quantity", "1")}"></div>
        <div class="form-field"><label>Condition<span class="req">*</span></label><select name="condition_status">${condOptions}</select></div>
        <div class="form-field full"><label>Location (optional)</label><input class="input" name="storage_location" value="${val("storage_location")}" placeholder="e.g., Lab 1 · Cupboard A"></div>
      `;
    } else if (slug === "chemicals") {
      const unitOptions = ["mL", "L", "g", "kg", "Bottles", "Packs"]
        .map((u) => `<option value="${u}" ${(existing?.unit || "mL") === u ? "selected" : ""}>${u}</option>`)
        .join("");
      fields = `
        <div class="form-field full"><label>Chemical name<span class="req">*</span></label><input class="input" name="name" required value="${val("name")}" placeholder="e.g., Formalin 10%"></div>
        <div class="form-field"><label>Quantity<span class="req">*</span></label><input class="input mono" name="quantity" type="number" min="0" step="any" required value="${val("quantity", "0")}"></div>
        <div class="form-field"><label>Unit<span class="req">*</span></label><select name="unit">${unitOptions}</select></div>
        <div class="form-field"><label>Expiry date (optional)</label><input class="input" name="expiry_date" type="date" value="${val("expiry_date")}"></div>
        <div class="form-field"><label>Storage location (optional)</label><input class="input" name="storage_location" value="${val("storage_location")}" placeholder="e.g., Chemical Rack B"></div>
      `;
    } else if (slug === "glassware") {
      fields = `
        <div class="form-field full"><label>Glassware name<span class="req">*</span></label><input class="input" name="name" required value="${val("name")}" placeholder="e.g., Beaker"></div>
        <div class="form-field"><label>Size / capacity<span class="req">*</span></label><input class="input" name="capacity" required value="${val("capacity")}" placeholder="e.g., 250 mL"></div>
        <div class="form-field"><label>Quantity<span class="req">*</span></label><input class="input mono" name="quantity" type="number" min="0" step="1" required value="${val("quantity", "1")}"></div>
        <div class="form-field"><label>Condition<span class="req">*</span></label><select name="condition_status">${condOptions}</select></div>
        <div class="form-field"><label>Location (optional)</label><input class="input" name="storage_location" value="${val("storage_location")}" placeholder="e.g., Shelf 2"></div>
      `;
    } else if (slug === "specimens") {
      const typeOptions = ["Preserved (Wet)", "Dry Mount", "Museum Specimen", "Anatomical Model", "Skeleton", "Other"]
        .map((t) => `<option value="${t}" ${(existing?.specimen_type || "Preserved (Wet)") === t ? "selected" : ""}>${t}</option>`)
        .join("");
      fields = `
        <div class="form-field full"><label>Specimen name<span class="req">*</span></label><input class="input" name="name" required value="${val("name")}" placeholder="e.g., Rana hexadactyla (Frog)"></div>
        <div class="form-field"><label>Specimen type<span class="req">*</span></label><select name="specimen_type">${typeOptions}</select></div>
        <div class="form-field"><label>Quantity<span class="req">*</span></label><input class="input mono" name="quantity" type="number" min="0" step="1" required value="${val("quantity", "1")}"></div>
        <div class="form-field full"><label>Condition (optional)</label><select name="condition_status">${condOptions}</select></div>
      `;
    } else if (slug === "charts") {
      const subjOptions = ["Anatomy", "Taxonomy", "Ecology", "Embryology", "Genetics", "Physiology", "General Zoology"]
        .map((s) => `<option value="${s}" ${(existing?.chart_subject || "Anatomy") === s ? "selected" : ""}>${s}</option>`)
        .join("");
      fields = `
        <div class="form-field full"><label>Chart name<span class="req">*</span></label><input class="input" name="name" required value="${val("name")}" placeholder="e.g., Human Circulatory System"></div>
        <div class="form-field"><label>Subject / category<span class="req">*</span></label><select name="chart_subject">${subjOptions}</select></div>
        <div class="form-field"><label>Quantity<span class="req">*</span></label><input class="input mono" name="quantity" type="number" min="0" step="1" required value="${val("quantity", "1")}"></div>
        <div class="form-field full"><label>Location (optional)</label><input class="input" name="storage_location" value="${val("storage_location")}" placeholder="e.g., Chart Stand 1"></div>
      `;
    }

    openModal(
      isEdit ? `Edit ${meta.title}` : meta.addLabel,
      `<form id="item-form">
        <div class="form-grid">${fields}</div>
        <div class="modal-actions">
          <button class="btn-outline" type="button" id="item-cancel-btn">Cancel</button>
          <button class="btn-primary" type="submit">${isEdit ? "Save Changes" : "Save Record"}</button>
        </div>
      </form>`,
      isEdit ? `Item code: ${existing.item_code}` : "Fill only essential details"
    );

    document.getElementById("item-cancel-btn").addEventListener("click", closeModal);
    document.getElementById("item-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = { category_slug: slug, id: existing ? existing.id : undefined };
      fd.forEach((v, k) => { payload[k] = v; });

      const saveRes = await api().save_item(state.token, payload);
      if (handleAuthFailure(saveRes)) return;
      if (!saveRes.ok) {
        showToast(saveRes.error, "error");
        return;
      }
      closeModal();
      showToast(saveRes.message, "success");
      renderCurrentView();
    });
  }

  async function openItemDetailModal(itemId) {
    const res = await api().get_item(state.token, itemId);
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      showToast(res.error, "error");
      return;
    }
    const it = res.data;
    const histHtml =
      it.maintenance_history.length === 0
        ? `<div class="empty-state"><strong>No maintenance history</strong>No service or repair logs linked to this item yet.</div>`
        : `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Issue</th><th>Action Taken</th><th>Status</th><th class="text-right">Cost</th></tr></thead><tbody>${it.maintenance_history
            .map(
              (m) => `<tr>
                <td class="mono">${fmtDate(m.maintenance_date)}</td>
                <td>${esc(m.issue_description)}</td>
                <td>${esc(m.action_taken || "—")}</td>
                <td><span class="status-label ${statusClass(m.status)}">${esc(m.status)}</span></td>
                <td class="text-right mono">${fmtMoney(m.cost)}</td>
              </tr>`
            )
            .join("")}</tbody></table></div>`;

    openModal(
      it.name,
      `<div class="detail-grid">
        <div><span>Item Code</span><strong class="mono">${esc(it.item_code)}</strong></div>
        <div><span>Quantity</span><strong class="mono">${it.quantity} ${esc(it.unit)}</strong></div>
        <div><span>Condition</span><strong>${esc(it.condition_status)}</strong></div>
        <div><span>Location</span><strong>${esc(it.storage_location || "—")}</strong></div>
        <div><span>Last Service</span><strong class="mono">${fmtDate(it.last_maintenance_date)}</strong></div>
        <div><span>Next Due</span><strong class="mono">${fmtDate(it.next_maintenance_date)}</strong></div>
      </div>
      <div class="row-wrap" style="justify-content:space-between; margin-bottom:10px;">
        <strong style="color:var(--navy); font-size:13px;">Maintenance History</strong>
        <button class="btn-primary btn-sm" id="detail-log-maint" type="button">+ Log Maintenance</button>
      </div>
      ${histHtml}`,
      `${it.category_label} · ${it.item_code}`
    );

    document.getElementById("detail-log-maint").addEventListener("click", () => {
      closeModal();
      openMaintenanceModal(null, it.id);
    });
  }

  // ==================== MAINTENANCE MANAGEMENT ====================
  async function renderMaintenance(container) {
    const res = await api().list_maintenance(state.token, state.search, state.statusFilter, null, state.page, 12);
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      container.innerHTML = `<div class="card card-pad empty-state"><strong>Error</strong>${esc(res.error)}</div>`;
      return;
    }
    const { records, total, page, total_pages, stats } = res.data;

    const rowsHtml = records
      .map(
        (m) => `<tr>
          <td><div class="item-title">${esc(m.item_name)}</div><div class="item-sub mono">${esc(m.item_code)} · ${esc(m.category_label)}</div></td>
          <td>${esc(m.issue_description)}<div class="item-sub">${esc(m.action_taken || "Action pending")}</div></td>
          <td class="mono">${fmtDate(m.maintenance_date)}${m.next_due_date ? `<div class="item-sub">Next: ${fmtDate(m.next_due_date)}</div>` : ""}</td>
          <td class="mono">${fmtMoney(m.cost)}</td>
          <td><span class="status-label ${statusClass(m.status)}">${esc(m.status)}</span></td>
          <td class="actions-cell">
            <button class="icon-btn" data-m-action="edit" data-id="${m.id}" title="Edit maintenance record">
              <svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="icon-btn danger" data-m-action="delete" data-id="${m.id}" data-name="${esc(m.item_name)}" title="Move to Recycle Bin">
              <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            </button>
          </td>
        </tr>`
      )
      .join("");

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Maintenance Management</h1>
          <p>Track pending repairs, damaged items, completed services, and maintenance costs.</p>
        </div>
        <button class="btn-primary" id="maint-add-btn" type="button">+ Log Maintenance</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card warn"><span class="kpi-label">Pending</span><span class="kpi-value">${stats.pending_count}</span><span class="kpi-note">${stats.in_progress_count} in progress</span></div>
        <div class="kpi-card danger"><span class="kpi-label">Damaged</span><span class="kpi-value">${stats.damaged_count}</span><span class="kpi-note">Flagged records</span></div>
        <div class="kpi-card success"><span class="kpi-label">Completed</span><span class="kpi-value">${stats.completed_count}</span><span class="kpi-note">Closed services</span></div>
        <div class="kpi-card"><span class="kpi-label">Total Cost</span><span class="kpi-value">${fmtMoney(stats.total_cost)}</span><span class="kpi-note">${stats.total_count} total logs</span></div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-box">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input class="input" id="maint-search" type="search" placeholder="Search item, issue, or action taken..." value="${esc(state.search)}">
          </div>
          <select id="maint-filter">
            <option value="all">All Statuses</option>
            ${["Pending", "In Progress", "Completed", "Damaged"]
              .map((s) => `<option value="${s}" ${state.statusFilter === s ? "selected" : ""}>${s}</option>`)
              .join("")}
          </select>
        </div>

        ${
          records.length === 0
            ? `<div class="empty-state"><strong>No maintenance records found</strong>Click "+ Log Maintenance" to record an inspection or repair.</div>`
            : `<div class="table-wrap"><table><thead><tr>
                <th>Inventory Item</th>
                <th>Issue / Action</th>
                <th>Date</th>
                <th>Cost</th>
                <th>Status</th>
                <th class="text-right">Actions</th>
              </tr></thead><tbody>${rowsHtml}</tbody></table></div>`
        }

        <div class="pagination">
          <span class="mono">${total} record(s) · Page ${page} of ${total_pages}</span>
          <div class="page-btns">
            <button class="btn-outline btn-sm" id="mpg-prev" type="button" ${page <= 1 ? "disabled" : ""}>Previous</button>
            <button class="btn-outline btn-sm" id="mpg-next" type="button" ${page >= total_pages ? "disabled" : ""}>Next</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById("maint-add-btn").addEventListener("click", () => openMaintenanceModal(null));
    document.getElementById("maint-search").addEventListener("input", (e) => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        state.search = e.target.value;
        state.page = 1;
        renderMaintenance(container);
      }, 200);
    });
    document.getElementById("maint-filter").addEventListener("change", (e) => {
      state.statusFilter = e.target.value;
      state.page = 1;
      renderMaintenance(container);
    });
    document.getElementById("mpg-prev").addEventListener("click", () => {
      if (state.page > 1) { state.page--; renderMaintenance(container); }
    });
    document.getElementById("mpg-next").addEventListener("click", () => {
      if (state.page < total_pages) { state.page++; renderMaintenance(container); }
    });

    container.querySelectorAll("[data-m-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.getAttribute("data-id"));
        const action = btn.getAttribute("data-m-action");
        if (action === "edit") {
          const rec = records.find((r) => r.id === id);
          if (rec) openMaintenanceModal(rec);
        } else {
          const name = btn.getAttribute("data-name");
          openConfirm(
            "Move to Recycle Bin",
            `Move this maintenance entry for "${name}" to the Recycle Bin? A Super Admin can restore it later.`,
            "Move to Bin",
            async () => {
              const delRes = await api().delete_maintenance(state.token, id);
              if (handleAuthFailure(delRes)) return;
              if (delRes.ok) {
                showToast(delRes.message, "success");
                refreshRecycleBadge();
                renderMaintenance(container);
              } else {
                showToast(delRes.error, "error");
              }
            }
          );
        }
      });
    });
  }

  async function openMaintenanceModal(existing, preselectItemId) {
    const optRes = await api().list_item_options(state.token);
    if (handleAuthFailure(optRes)) return;
    if (!optRes.ok || optRes.data.length === 0) {
      showToast("Add an inventory item first before logging maintenance.", "info");
      return;
    }
    const items = optRes.data;
    const selectedId = existing ? existing.inventory_item_id : preselectItemId || items[0].id;
    const optionsHtml = items
      .map(
        (it) =>
          `<option value="${it.id}" ${Number(selectedId) === it.id ? "selected" : ""}>[${esc(it.category_label)}] ${esc(it.name)} (${esc(it.item_code)})</option>`
      )
      .join("");

    const statuses = ["Pending", "In Progress", "Completed", "Damaged"]
      .map((s) => `<option value="${s}" ${(existing?.status || "Pending") === s ? "selected" : ""}>${s}</option>`)
      .join("");

    openModal(
      existing ? "Edit Maintenance Record" : "Log Maintenance",
      `<form id="maint-form">
        <div class="form-grid">
          <div class="form-field full">
            <label>Inventory item<span class="req">*</span></label>
            <select name="inventory_item_id" required>${optionsHtml}</select>
          </div>
          <div class="form-field">
            <label>Maintenance date<span class="req">*</span></label>
            <input class="input" name="maintenance_date" type="date" required value="${esc(existing?.maintenance_date || todayISO())}">
          </div>
          <div class="form-field">
            <label>Status<span class="req">*</span></label>
            <select name="status">${statuses}</select>
          </div>
          <div class="form-field full">
            <label>Issue description<span class="req">*</span></label>
            <input class="input" name="issue_description" required value="${esc(existing?.issue_description || "")}" placeholder="e.g., Focusing knob stiff / lens cleaning required">
          </div>
          <div class="form-field full">
            <label>Action taken<span class="req">*</span> (required when Completed)</label>
            <input class="input" name="action_taken" value="${esc(existing?.action_taken || "")}" placeholder="e.g., Lubricated rack and calibrated optics">
          </div>
          <div class="form-field">
            <label>Cost (optional, ₹)</label>
            <input class="input mono" name="cost" type="number" min="0" step="0.01" value="${esc(existing?.cost != null ? existing.cost : "")}" placeholder="0">
          </div>
          <div class="form-field">
            <label>Next maintenance date (optional)</label>
            <input class="input" name="next_due_date" type="date" value="${esc(existing?.next_due_date || "")}">
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn-outline" type="button" id="maint-cancel-btn">Cancel</button>
          <button class="btn-primary" type="submit">${existing ? "Save Changes" : "Save Maintenance"}</button>
        </div>
      </form>`,
      "Linked directly to item condition & history"
    );

    document.getElementById("maint-cancel-btn").addEventListener("click", closeModal);
    document.getElementById("maint-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = { id: existing ? existing.id : undefined };
      fd.forEach((v, k) => { payload[k] = v; });

      const saveRes = await api().save_maintenance(state.token, payload);
      if (handleAuthFailure(saveRes)) return;
      if (!saveRes.ok) {
        showToast(saveRes.error, "error");
        return;
      }
      closeModal();
      showToast(saveRes.message, "success");
      renderCurrentView();
    });
  }

  // ==================== RECYCLE BIN (SUPER ADMIN) ====================
  async function renderRecycleBin(container) {
    const res = await api().list_recycle_bin(
      state.token,
      state.search,
      state.binCategory,
      state.binUser,
      state.binDate,
      state.binSort,
      state.page,
      12
    );
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      container.innerHTML = `<div class="card card-pad empty-state"><strong>Access Denied</strong>${esc(res.error)}</div>`;
      return;
    }

    const { records, total, total_all, page, total_pages, users } = res.data;
    updateRecycleBadge(total_all);

    const catOptions = [
      ["all", "All Categories"],
      ["equipment", "Equipment"],
      ["chemicals", "Chemicals"],
      ["glassware", "Glassware"],
      ["specimens", "Specimens"],
      ["charts", "Charts"],
      ["maintenance", "Maintenance"],
    ]
      .map(([v, label]) => `<option value="${v}" ${state.binCategory === v ? "selected" : ""}>${label}</option>`)
      .join("");

    const userOptions = [
      `<option value="all">All Users</option>`,
      ...users.map((u) => `<option value="${esc(u)}" ${state.binUser === u ? "selected" : ""}>${esc(u)}</option>`),
    ].join("");

    const rowsHtml = records
      .map((r) => {
        const subInfo =
          r.record_type === "inventory_item"
            ? `${esc(r.details.item_code || "")}${r.details.maintenance_count ? ` · ${r.details.maintenance_count} linked service log(s)` : ""}`
            : `Parent: ${esc(r.details.item_name || "—")}`;
        return `<tr>
          <td>
            <div class="item-title">${esc(r.record_name)}</div>
            <div class="item-sub mono">${subInfo}</div>
          </td>
          <td>${esc(r.module_category)}</td>
          <td><span class="status-label status-neutral">${esc(r.record_type_label)}</span></td>
          <td>${esc(r.deleted_by_username)}</td>
          <td class="mono">${fmtDateTime(r.deleted_at)}</td>
          <td class="actions-cell">
            <button class="btn-outline btn-sm" data-bin-action="restore" data-id="${r.id}" data-name="${esc(r.record_name)}" type="button">Restore</button>
            <button class="btn-danger btn-sm" data-bin-action="purge" data-id="${r.id}" data-name="${esc(r.record_name)}" type="button">Delete Forever</button>
          </td>
        </tr>`;
      })
      .join("");

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Recycle Bin</h1>
          <p>Restore deleted inventory or maintenance records, or permanently remove them (Super Admin only). Records are never auto-deleted.</p>
        </div>
        <button class="btn-danger" id="btn-empty-bin" type="button" ${total_all === 0 ? "disabled" : ""}>Empty Recycle Bin (${total_all})</button>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="search-box">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input class="input" id="bin-search" type="search" placeholder="Search deleted record name..." value="${esc(state.search)}">
          </div>
          <select id="bin-cat">${catOptions}</select>
          <select id="bin-user">${userOptions}</select>
          <input class="input" id="bin-date" type="date" value="${esc(state.binDate)}" title="Filter by deleted date">
          <select id="bin-sort">
            <option value="newest" ${state.binSort === "newest" ? "selected" : ""}>Newest First</option>
            <option value="oldest" ${state.binSort === "oldest" ? "selected" : ""}>Oldest First</option>
          </select>
        </div>

        ${
          records.length === 0
            ? `<div class="empty-state"><strong>Recycle Bin is empty</strong>Deleted inventory items and maintenance records will appear here safely.</div>`
            : `<div class="table-wrap"><table><thead><tr>
                <th>Record Name</th>
                <th>Module / Category</th>
                <th>Type</th>
                <th>Deleted By</th>
                <th>Deleted Date</th>
                <th class="text-right">Actions</th>
              </tr></thead><tbody>${rowsHtml}</tbody></table></div>`
        }

        <div class="pagination">
          <span class="mono">${total} match(es) · ${total_all} total in bin · Page ${page} of ${total_pages}</span>
          <div class="page-btns">
            <button class="btn-outline btn-sm" id="bpg-prev" type="button" ${page <= 1 ? "disabled" : ""}>Previous</button>
            <button class="btn-outline btn-sm" id="bpg-next" type="button" ${page >= total_pages ? "disabled" : ""}>Next</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById("bin-search").addEventListener("input", (e) => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        state.search = e.target.value;
        state.page = 1;
        renderRecycleBin(container);
      }, 200);
    });
    document.getElementById("bin-cat").addEventListener("change", (e) => { state.binCategory = e.target.value; state.page = 1; renderRecycleBin(container); });
    document.getElementById("bin-user").addEventListener("change", (e) => { state.binUser = e.target.value; state.page = 1; renderRecycleBin(container); });
    document.getElementById("bin-date").addEventListener("change", (e) => { state.binDate = e.target.value; state.page = 1; renderRecycleBin(container); });
    document.getElementById("bin-sort").addEventListener("change", (e) => { state.binSort = e.target.value; state.page = 1; renderRecycleBin(container); });
    document.getElementById("bpg-prev").addEventListener("click", () => { if (state.page > 1) { state.page--; renderRecycleBin(container); } });
    document.getElementById("bpg-next").addEventListener("click", () => { if (state.page < total_pages) { state.page++; renderRecycleBin(container); } });

    document.getElementById("btn-empty-bin").addEventListener("click", () => {
      openConfirm(
        "Empty Recycle Bin Permanently",
        `Permanently delete ALL ${total_all} record(s) from the Recycle Bin? This action CANNOT be undone.`,
        `Delete All (${total_all})`,
        async () => {
          const r = await api().empty_recycle_bin(state.token);
          if (handleAuthFailure(r)) return;
          showToast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
          if (r.ok) renderRecycleBin(container);
        }
      );
    });

    container.querySelectorAll("[data-bin-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-id"));
        const name = btn.getAttribute("data-name");
        const action = btn.getAttribute("data-bin-action");
        if (action === "restore") {
          const r = await api().restore_recycle_item(state.token, id);
          if (handleAuthFailure(r)) return;
          showToast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
          if (r.ok) renderRecycleBin(container);
        } else if (action === "purge") {
          openConfirm(
            "Permanent Delete — Cannot Be Undone",
            `Permanently delete "${name}" and any attached records? This cannot be undone and will be logged in the audit trail.`,
            "Delete Permanently",
            async () => {
              const r = await api().permanent_delete_recycle_item(state.token, id);
              if (handleAuthFailure(r)) return;
              showToast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
              if (r.ok) renderRecycleBin(container);
            }
          );
        }
      });
    });
  }

  // ==================== USERS & AUDIT (SUPER ADMIN) ====================
  async function renderUsers(container) {
    const [uRes, aRes] = await Promise.all([
      api().list_users(state.token),
      api().list_audit_logs(state.token, 40),
    ]);
    if (handleAuthFailure(uRes) || handleAuthFailure(aRes)) return;
    if (!uRes.ok) {
      container.innerHTML = `<div class="card card-pad empty-state"><strong>Access Denied</strong>${esc(uRes.error)}</div>`;
      return;
    }
    const users = uRes.data;
    const logs = aRes.ok ? aRes.data : [];

    const nowStr = new Date().toISOString().replace("T", " ").slice(0, 19);
    const userRows = users
      .map((u) => {
        const isLocked = u.locked_until && u.locked_until > nowStr;
        const statusLabel = !u.is_active ? "Inactive" : isLocked ? "Locked" : "Active";
        return `<tr>
          <td><div class="item-title">${esc(u.full_name)}</div><div class="item-sub mono">${esc(u.username)}</div></td>
          <td><span class="role-badge ${u.role === "super_admin" ? "role-admin" : "role-staff"}">${esc(u.role_label)}</span></td>
          <td><span class="status-label ${statusClass(statusLabel)}">${statusLabel}</span></td>
          <td class="mono">${fmtDateTime(u.last_login_at)}</td>
          <td class="actions-cell">
            <button class="btn-outline btn-sm" data-u-action="edit" data-id="${u.id}" type="button">Edit</button>
            <button class="btn-outline btn-sm" data-u-action="reset" data-id="${u.id}" data-name="${esc(u.username)}" type="button">Reset Password</button>
            <button class="btn-outline btn-sm" data-u-action="toggle" data-id="${u.id}" data-active="${u.is_active ? "1" : "0"}" data-name="${esc(u.username)}" type="button">${u.is_active ? "Deactivate" : "Activate"}</button>
          </td>
        </tr>`;
      })
      .join("");

    const logRows =
      logs.length === 0
        ? `<div class="empty-state"><strong>No audit entries yet</strong>Security and Recycle Bin actions will be recorded here.</div>`
        : `<div class="table-wrap"><table><thead><tr><th>Time (UTC)</th><th>User</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>${logs
            .map(
              (l) => `<tr>
                <td class="mono" style="white-space:nowrap;">${fmtDateTime(l.created_at)}</td>
                <td>${esc(l.actor_username)}</td>
                <td><span class="status-label status-neutral">${esc(String(l.action).replace(/_/g, " "))}</span></td>
                <td>${esc(l.target_label || "—")}</td>
                <td class="muted">${esc(l.details || "")}</td>
              </tr>`
            )
            .join("")}</tbody></table></div>`;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Users &amp; Audit</h1>
          <p>Manage Super Admin and Staff accounts, roles, account status, password resets, and security audit logs.</p>
        </div>
        <button class="btn-primary" id="btn-add-user" type="button">+ Create Account</button>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <div class="card-header"><h2>User Accounts (${users.length})</h2></div>
        <div class="table-wrap"><table><thead><tr>
          <th>Name / Username</th>
          <th>Role</th>
          <th>Status</th>
          <th>Last Login</th>
          <th class="text-right">Actions</th>
        </tr></thead><tbody>${userRows}</tbody></table></div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Recent Security &amp; Activity Audit Log</h2></div>
        ${logRows}
      </div>
    `;

    document.getElementById("btn-add-user").addEventListener("click", () => openUserModal(null));
    container.querySelectorAll("[data-u-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.getAttribute("data-u-action");
        const uid = Number(btn.getAttribute("data-id"));
        if (action === "edit") {
          const u = users.find((x) => x.id === uid);
          if (u) openUserModal(u);
        } else if (action === "reset") {
          openResetPasswordModal(uid, btn.getAttribute("data-name"));
        } else if (action === "toggle") {
          const currentlyActive = btn.getAttribute("data-active") === "1";
          const uname = btn.getAttribute("data-name");
          openConfirm(
            currentlyActive ? "Deactivate Account" : "Activate Account",
            `${currentlyActive ? "Deactivate" : "Activate"} account "${uname}"?${currentlyActive ? " Active sessions will be signed out immediately." : ""}`,
            currentlyActive ? "Deactivate" : "Activate",
            async () => {
              const r = await api().set_user_active(state.token, uid, !currentlyActive);
              if (handleAuthFailure(r)) return;
              showToast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
              if (r.ok) renderUsers(container);
            }
          );
        }
      });
    });
  }

  function openUserModal(existing) {
    const isEdit = Boolean(existing);
    openModal(
      isEdit ? `Edit Account: ${existing.username}` : "Create User Account",
      `<form id="user-form">
        <div class="form-grid">
          <div class="form-field full">
            <label>Full name<span class="req">*</span></label>
            <input class="input" name="full_name" required value="${esc(existing?.full_name || "")}" placeholder="e.g., R. Priya">
          </div>
          ${
            isEdit
              ? ""
              : `<div class="form-field full">
                   <label>Username<span class="req">*</span></label>
                   <input class="input" name="username" required placeholder="e.g., priya_staff">
                 </div>
                 <div class="form-field full">
                   <label>Temporary password<span class="req">*</span></label>
                   <input class="input" name="password" type="password" required minlength="8" placeholder="Min. 8 chars with letters &amp; numbers">
                 </div>`
          }
          <div class="form-field full">
            <label>Role<span class="req">*</span></label>
            <select name="role">
              <option value="staff" ${(existing?.role || "staff") === "staff" ? "selected" : ""}>Staff (Inventory &amp; Maintenance only)</option>
              <option value="super_admin" ${existing?.role === "super_admin" ? "selected" : ""}>Super Admin (Full access)</option>
            </select>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn-outline" type="button" id="user-cancel">Cancel</button>
          <button class="btn-primary" type="submit">${isEdit ? "Save Changes" : "Create Account"}</button>
        </div>
      </form>`,
      isEdit ? "Username cannot be changed after creation" : "All passwords are hashed securely before storage"
    );

    document.getElementById("user-cancel").addEventListener("click", closeModal);
    document.getElementById("user-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {};
      fd.forEach((v, k) => { payload[k] = v; });
      const r = isEdit
        ? await api().update_user(state.token, existing.id, payload)
        : await api().create_user(state.token, payload);
      if (handleAuthFailure(r)) return;
      if (!r.ok) { showToast(r.error, "error"); return; }
      closeModal();
      showToast(r.message, "success");
      renderUsers(document.getElementById("content"));
    });
  }

  function openResetPasswordModal(uid, username) {
    openModal(
      `Reset Password: ${username}`,
      `<form id="reset-pw-form">
        <div class="stack-sm">
          <div class="form-field">
            <label>New password<span class="req">*</span></label>
            <input class="input" name="new_password" type="password" required minlength="8" placeholder="Min. 8 chars (letters &amp; numbers)">
          </div>
          <div class="form-field">
            <label>Confirm new password<span class="req">*</span></label>
            <input class="input" name="confirm_password" type="password" required minlength="8" placeholder="Re-enter new password">
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn-outline" type="button" id="rpw-cancel">Cancel</button>
          <button class="btn-primary" type="submit">Reset Password</button>
        </div>
      </form>`,
      "This also clears any lockout and signs out old sessions for this user."
    );
    document.getElementById("rpw-cancel").addEventListener("click", closeModal);
    document.getElementById("reset-pw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const pw = fd.get("new_password");
      if (pw !== fd.get("confirm_password")) {
        showToast("Passwords do not match.", "error");
        return;
      }
      const r = await api().reset_user_password(state.token, uid, pw);
      if (handleAuthFailure(r)) return;
      if (!r.ok) { showToast(r.error, "error"); return; }
      closeModal();
      showToast(r.message, "success");
      renderUsers(document.getElementById("content"));
    });
  }

  // ==================== MY ACCOUNT ====================
  async function renderAccount(container) {
    const u = state.user;
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>My Account</h1>
          <p>View your account details and update your password securely.</p>
        </div>
      </div>

      <div class="settings-grid">
        <div class="card card-pad stack-sm">
          <h2 style="margin:0; font-size:15px; color:var(--navy);">Profile Summary</h2>
          <div class="info-list">
            <div class="info-row"><span class="muted">Full Name</span><strong>${esc(u.full_name)}</strong></div>
            <div class="info-row"><span class="muted">Username</span><strong class="mono">${esc(u.username)}</strong></div>
            <div class="info-row"><span class="muted">Role</span><span class="role-badge ${u.role === "super_admin" ? "role-admin" : "role-staff"}">${esc(u.role_label)}</span></div>
            <div class="info-row" style="border-bottom:0;"><span class="muted">Last Login</span><span class="mono">${fmtDateTime(u.last_login_at)}</span></div>
          </div>
          <div style="padding-top:6px;">
            <button class="btn-outline" id="acct-logout-btn" type="button">Sign Out</button>
          </div>
        </div>

        <form class="card card-pad stack-sm" id="change-pw-form">
          <h2 style="margin:0; font-size:15px; color:var(--navy);">Change Password</h2>
          <div class="form-field">
            <label>Current password<span class="req">*</span></label>
            <input class="input" name="current_password" type="password" required autocomplete="current-password">
          </div>
          <div class="form-field">
            <label>New password<span class="req">*</span></label>
            <input class="input" name="new_password" type="password" required minlength="8" placeholder="Min. 8 chars (letters &amp; numbers)" autocomplete="new-password">
          </div>
          <div class="form-field">
            <label>Confirm new password<span class="req">*</span></label>
            <input class="input" name="confirm_password" type="password" required minlength="8" autocomplete="new-password">
          </div>
          <div>
            <button class="btn-primary" type="submit">Update Password</button>
          </div>
        </form>
      </div>
    `;

    document.getElementById("acct-logout-btn").addEventListener("click", doLogout);
    document.getElementById("change-pw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const curr = fd.get("current_password");
      const next = fd.get("new_password");
      const conf = fd.get("confirm_password");
      if (next !== conf) {
        showToast("New passwords do not match.", "error");
        return;
      }
      const r = await api().change_own_password(state.token, curr, next);
      if (handleAuthFailure(r)) return;
      showToast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
      if (r.ok) e.target.reset();
    });
  }

  // ==================== BACKUP & SETTINGS (SUPER ADMIN) ====================
  async function renderSettings(container) {
    const [settingsRes, backupsRes, infoRes] = await Promise.all([
      api().get_settings(state.token),
      api().list_backups(state.token),
      api().get_app_info(state.token),
    ]);
    if (handleAuthFailure(settingsRes) || handleAuthFailure(backupsRes)) return;
    if (!backupsRes.ok) {
      container.innerHTML = `<div class="card card-pad empty-state"><strong>Access Denied</strong>${esc(backupsRes.error)}</div>`;
      return;
    }

    const s = settingsRes.ok ? settingsRes.data : {};
    const backups = backupsRes.ok ? backupsRes.data : [];
    const info = infoRes.ok ? infoRes.data : {};

    const backupListHtml =
      backups.length === 0
        ? `<div class="muted" style="font-size:12.5px; padding:10px 0;">No manual or migration backups created yet.</div>`
        : backups
            .slice(0, 8)
            .map(
              (b) => `<div class="backup-item">
                <div>
                  <div class="mono" style="font-size:12px; font-weight:600;">${esc(b.filename)}</div>
                  <div class="item-sub">${fmtBytes(b.size_bytes)} · ${esc(b.created_at.replace("T", " "))}</div>
                </div>
                <button class="btn-outline btn-sm" data-restore="${esc(b.filename)}" type="button">Restore</button>
              </div>`
            )
            .join("");

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Backup &amp; Settings</h1>
          <p>Protect department records with local backups, CSV exports, and display preferences.</p>
        </div>
      </div>

      <div class="settings-grid">
        <div class="card card-pad stack-sm">
          <h2 style="margin:0; font-size:15px; color:var(--navy);">Database Backup &amp; Export</h2>
          <p class="muted" style="margin:0; font-size:12.5px;">Records are stored safely outside the app installation folder so updates and uninstalls never erase your data.</p>
          <div class="row-wrap">
            <button class="btn-primary" id="btn-create-backup" type="button">Create Backup</button>
            <button class="btn-outline" id="btn-restore-dialog" type="button">Restore From File</button>
            <button class="btn-outline" id="btn-open-data" type="button">Open Data Folder</button>
          </div>
          <div class="row-wrap" style="padding-top:4px;">
            <button class="btn-outline btn-sm" id="btn-export-inv" type="button">Export Inventory CSV</button>
            <button class="btn-outline btn-sm" id="btn-export-maint" type="button">Export Maintenance CSV</button>
          </div>
          <div style="margin-top:8px;">
            <strong style="font-size:12px; color:var(--navy); display:block; margin-bottom:8px;">Recent Backups</strong>
            ${backupListHtml}
          </div>
        </div>

        <div class="stack-sm" style="gap:16px;">
          <form class="card card-pad stack-sm" id="settings-form">
            <h2 style="margin:0; font-size:15px; color:var(--navy);">Department Preferences</h2>
            <div class="form-field">
              <label>Institution name</label>
              <input class="input" name="institution_name" value="${esc(s.institution_name || "")}">
            </div>
            <div class="form-field">
              <label>Department name</label>
              <input class="input" name="department_name" value="${esc(s.department_name || "")}">
            </div>
            <div class="form-grid">
              <div class="form-field">
                <label>Near-expiry alert (days)</label>
                <input class="input mono" name="near_expiry_days" type="number" min="1" max="365" value="${esc(s.near_expiry_days || "60")}">
              </div>
              <div class="form-field">
                <label>Theme</label>
                <select name="theme">
                  <option value="light" ${state.theme === "light" ? "selected" : ""}>Light (Navy &amp; White)</option>
                  <option value="dark" ${state.theme === "dark" ? "selected" : ""}>Dark (Night Lab)</option>
                </select>
              </div>
            </div>
            <div>
              <button class="btn-primary" type="submit">Save Preferences</button>
            </div>
          </form>

          <div class="card card-pad">
            <h2 style="margin:0 0 10px; font-size:15px; color:var(--navy);">About Application</h2>
            <div class="info-list">
              <div class="info-row"><span class="muted">Version</span><strong class="mono">${esc(info.version || "1.0.0")}</strong></div>
              <div class="info-row"><span class="muted">Storage Folder</span><span class="mono" style="font-size:11.5px; word-break:break-all;">${esc(info.data_dir || "—")}</span></div>
              <div class="info-row" style="border-bottom:0; padding-bottom:0;"><span class="muted">WebView2 Runtime</span><span class="mono">${esc(info.webview2_version || "Checked on Windows")}</span></div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById("btn-create-backup").addEventListener("click", async () => {
      const r = await api().create_backup(state.token);
      if (handleAuthFailure(r)) return;
      showToast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
      if (r.ok) renderSettings(container);
    });
    document.getElementById("btn-restore-dialog").addEventListener("click", async () => {
      const r = await api().restore_backup_dialog(state.token);
      if (handleAuthFailure(r)) return;
      if (!r.ok) showToast(r.error, "error");
      else if (!r.data?.cancelled) { showToast(r.message, "success"); renderSettings(container); }
    });
    document.getElementById("btn-open-data").addEventListener("click", () => api().open_data_folder(state.token));
    document.getElementById("btn-export-inv").addEventListener("click", async () => {
      const r = await api().export_csv(state.token, "inventory");
      if (handleAuthFailure(r)) return;
      if (!r.ok) showToast(r.error, "error");
      else if (!r.data?.cancelled) showToast(r.message, "success");
    });
    document.getElementById("btn-export-maint").addEventListener("click", async () => {
      const r = await api().export_csv(state.token, "maintenance");
      if (handleAuthFailure(r)) return;
      if (!r.ok) showToast(r.error, "error");
      else if (!r.data?.cancelled) showToast(r.message, "success");
    });

    container.querySelectorAll("[data-restore]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const filename = btn.getAttribute("data-restore");
        openConfirm(
          "Restore Backup",
          `Restore database from "${filename}"? A safety copy of your current database will be created automatically first.`,
          "Restore",
          async () => {
            const r = await api().restore_backup(state.token, filename);
            if (handleAuthFailure(r)) return;
            showToast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
            if (r.ok) renderSettings(container);
          }
        );
      });
    });

    document.getElementById("settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {};
      fd.forEach((v, k) => { payload[k] = v; });
      const r = await api().save_settings(state.token, payload);
      if (handleAuthFailure(r)) return;
      if (!r.ok) {
        showToast(r.error, "error");
        return;
      }
      applyTheme(r.data.theme);
      document.getElementById("crumb-dept").textContent = r.data.department_name;
      document.getElementById("footer-institution").textContent = r.data.department_name;
      showToast(r.message, "success");
    });
  }

  // ==================== AUTH ACTIONS & BOOTSTRAP ====================
  async function doLogout() {
    const oldToken = state.token;
    state.token = null;
    state.user = null;
    if (oldToken) {
      try {
        await api().logout(oldToken);
      } catch (_) {}
    }
    showToast("Signed out securely.", "info");
    clearSessionToLogin("");
  }

  function bindPasswordToggles() {
    document.querySelectorAll("[data-pw-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = document.getElementById(btn.getAttribute("data-pw-toggle"));
        if (!input) return;
        const showing = input.type === "text";
        input.type = showing ? "password" : "text";
        btn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
        btn.title = showing ? "Show password" : "Hide password";
        btn.innerHTML = showing
          ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
          : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
      });
    });
  }

  function bindAuthEvents() {
    bindPasswordToggles();

    document.getElementById("auth-theme-btn").addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    document.getElementById("login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      setAuthError("");
      const btn = document.getElementById("login-submit-btn");
      const spinner = document.getElementById("login-spinner");
      const label = document.getElementById("login-submit-label");
      const username = document.getElementById("login-username").value.trim();
      const password = document.getElementById("login-password").value;
      const remember = document.getElementById("login-remember").checked;

      btn.disabled = true;
      spinner.classList.remove("hidden");
      label.textContent = "Signing in...";
      try {
        const res = await api().login(username, password, remember);
        if (!res.ok) {
          setAuthError(res.error || "Sign in failed.");
          document.getElementById("login-password").value = "";
          document.getElementById("login-password").focus();
          return;
        }
        document.getElementById("login-password").value = "";
        showToast(res.message, "success");
        await enterAuthenticatedApp(res.data);
      } catch (err) {
        setAuthError(err.message || "Unable to sign in.");
      } finally {
        btn.disabled = false;
        spinner.classList.add("hidden");
        label.textContent = "Sign In";
      }
    });

    document.getElementById("setup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      setAuthError("");
      const fullName = document.getElementById("setup-fullname").value.trim();
      const username = document.getElementById("setup-username").value.trim();
      const password = document.getElementById("setup-password").value;
      const confirm = document.getElementById("setup-confirm").value;

      if (password !== confirm) {
        setAuthError("Passwords do not match.");
        return;
      }

      const btn = document.getElementById("setup-submit-btn");
      const spinner = document.getElementById("setup-spinner");
      const label = document.getElementById("setup-submit-label");
      btn.disabled = true;
      spinner.classList.remove("hidden");
      label.textContent = "Creating account...";
      try {
        const res = await api().bootstrap_super_admin(fullName, username, password, true);
        if (!res.ok) {
          setAuthError(res.error || "Setup failed.");
          return;
        }
        showToast(res.message, "success");
        await enterAuthenticatedApp(res.data);
      } catch (err) {
        setAuthError(err.message || "Unable to complete setup.");
      } finally {
        btn.disabled = false;
        spinner.classList.add("hidden");
        label.textContent = "Create Super Admin Account";
      }
    });
  }

  function bindShellEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.getAttribute("data-view")));
    });

    document.getElementById("mobile-menu-btn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
      document.getElementById("sidebar-backdrop").classList.toggle("show");
    });
    document.getElementById("sidebar-backdrop").addEventListener("click", () => {
      document.getElementById("sidebar").classList.remove("open");
      document.getElementById("sidebar-backdrop").classList.remove("show");
    });

    document.getElementById("theme-toggle-btn").addEventListener("click", async () => {
      const next = state.theme === "dark" ? "light" : "dark";
      applyTheme(next);
      if (state.token) {
        try {
          await api().save_settings(state.token, { theme: next });
        } catch (_) {}
      }
    });

    document.getElementById("sidebar-logout-btn").addEventListener("click", doLogout);
    document.getElementById("topbar-logout-btn").addEventListener("click", doLogout);

    document.getElementById("modal-close-btn").addEventListener("click", closeModal);
    document.getElementById("modal-overlay").addEventListener("mousedown", (e) => {
      if (e.target.id === "modal-overlay") closeModal();
    });

    document.getElementById("confirm-cancel-btn").addEventListener("click", closeConfirm);
    document.getElementById("confirm-ok-btn").addEventListener("click", async () => {
      const cb = state.confirmCallback;
      closeConfirm();
      if (cb) await cb();
    });

    document.getElementById("toast-close").addEventListener("click", () => {
      document.getElementById("toast").classList.add("hidden");
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeModal();
        closeConfirm();
      }
    });
  }

  async function initApp() {
    bindAuthEvents();
    bindShellEvents();
    try {
      const infoRes = await api().get_app_info();
      if (infoRes.ok) {
        state.appInfo = infoRes.data;
        applyTheme(infoRes.data.theme);
        document.getElementById("crumb-dept").textContent = infoRes.data.department;
        document.getElementById("footer-institution").textContent = infoRes.data.department;
        document.getElementById("footer-version").textContent = "v" + infoRes.data.version;
        document.getElementById("auth-institution").textContent = infoRes.data.institution;
        document.getElementById("auth-department").textContent = infoRes.data.department;
        showAuthScreen(Boolean(infoRes.data.needs_setup), infoRes.data.remembered_username || "", "");
      } else {
        showAuthScreen(false, "", infoRes.error || "Unable to load application status.");
      }
    } catch (err) {
      showAuthScreen(false, "", err.message || "Application failed to initialize.");
    }
  }

  if (window.pywebview && window.pywebview.api) {
    initApp();
  } else {
    window.addEventListener("pywebviewready", initApp);
  }
})();
