/* =========================================================
   Broker Training & Project Familiarisation Tracker
   Dual-Portal App Controller (Dedicated RM Login & VP Login)
   ========================================================= */

(function () {
  const TD = window.TrackerData;
  const Charts = window.TrackerCharts;
  const Exp = window.TrackerExport;
  const Store = TD.Store;

  let currentView = "vp-dashboard";
  let activeLoginPortal = "rm"; // "rm" | "vp"
  let lockedPortalParam = null; // "rm" | "vp" | null
  let liveSyncTimer = null;

  /* ---------- Utilities ---------- */
  function $(id) { return document.getElementById(id); }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isVP() { return Store.session && Store.session.user && Store.session.user.role === "vp"; }
  function isRM() { return Store.session && Store.session.user && Store.session.user.role === "rm"; }
  function currentRmName() { return isRM() ? Store.session.user.rmName : ""; }

  function isValidMobile(val) {
    const s = String(val || "").trim();
    if (!s) return true; // optional when empty
    const digits = s.replace(/[\s\-()+]/g, "");
    return /^\d{10,15}$/.test(digits);
  }

  function showToast(message, type) {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = "toast " + (type || "");
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.2s";
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  function openModal(title, bodyHtml, footerHtml) {
    $("modal-title").textContent = title;
    $("modal-body").innerHTML = bodyHtml;
    $("modal-footer").innerHTML = footerHtml || `<button class="btn btn-outline btn-sm" id="modal-default-close">Close</button>`;
    $("modal-overlay").classList.remove("hidden");
    const defClose = $("modal-default-close");
    if (defClose) defClose.addEventListener("click", closeModal);
  }

  function closeModal() {
    $("modal-overlay").classList.add("hidden");
  }

  function getPortalUrl(portal) {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("portal", portal);
    return url.toString();
  }

  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(successMsg || "Copied to clipboard!", "success"),
        () => fallbackCopy(text, successMsg)
      );
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    showToast(successMsg || "Copied to clipboard!", "success");
  }

  function getAllRms() {
    if (isRM()) return [currentRmName()];
    const set = new Set();
    const users = (Store.state && Store.state.users) || [];
    if (users.length > 0) {
      users.forEach((u) => { if (u.role === "rm" && u.rmName) set.add(u.rmName); });
    } else {
      ((Store.state && Store.state.rms) || []).forEach((r) => { if (r) set.add(r); });
    }
    ((Store.state && Store.state.brokers) || []).forEach((b) => { if (b.rmName) set.add(b.rmName); });
    return Array.from(set);
  }

  function populateSelectWithRms(selectEl, includeAll, preserveVal) {
    if (!selectEl) return;
    if (isRM()) {
      const myRm = currentRmName();
      selectEl.innerHTML = `<option value="${esc(myRm)}">${esc(myRm)}</option>`;
      selectEl.value = myRm;
      selectEl.disabled = true;
      return;
    }
    selectEl.disabled = false;
    const prev = preserveVal !== undefined ? preserveVal : selectEl.value;
    const rms = getAllRms();
    let html = includeAll ? `<option value="ALL">All RMs</option>` : "";
    rms.forEach((rm) => {
      html += `<option value="${esc(rm)}">${esc(rm)}</option>`;
    });
    selectEl.innerHTML = html;
    if (prev && Array.from(selectEl.options).some((o) => o.value === prev)) {
      selectEl.value = prev;
    } else if (!includeAll && rms.length > 0) {
      selectEl.value = rms[0];
    }
  }

  /* =========================================================
     DEDICATED DUAL-PORTAL LOGIN SCREEN
     ========================================================= */
  function renderAuthScreen() {
    $("auth-screen").classList.remove("hidden");
    $("app").classList.add("hidden");

    const switcher = $("auth-portal-switcher");
    switcher.classList.toggle("hidden", Boolean(lockedPortalParam));

    document.querySelectorAll("[data-portal-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.portalTab === activeLoginPortal);
    });

    const banner = $("auth-portal-banner");
    const badge = $("auth-portal-badge");
    const heading = $("auth-portal-heading");
    const desc = $("auth-portal-desc");
    const submitBtn = $("login-submit-btn");
    const userInp = $("login-username");
    const demoBody = $("auth-demo-body");
    const altLink = $("auth-portal-alt-link");

    if (activeLoginPortal === "vp") {
      banner.className = "auth-portal-banner vp-theme";
      badge.textContent = "VP SALES — MANAGEMENT PORTAL";
      heading.textContent = "VP Executive Login";
      desc.textContent = "Full access to every RM's category achievements (A–F), all broker matrices, attendance registers, daily reports, Excel exports & RM account controls.";
      submitBtn.textContent = "Sign In to VP Sales Dashboard";
      userInp.placeholder = "e.g., vp";
      demoBody.innerHTML = `
        <button type="button" class="demo-cred-chip" data-fill-cred="vp|vp@2026"><strong>VP Sales:</strong> vp / vp@2026</button>
      `;
      altLink.innerHTML = lockedPortalParam === "vp"
        ? `<a href="${esc(getPortalUrl("rm"))}" style="color:var(--text-muted);text-decoration:none;">RM Portal →</a>`
        : "";
    } else {
      banner.className = "auth-portal-banner rm-theme";
      badge.textContent = "DEDICATED RELATIONSHIP MANAGER PORTAL";
      heading.textContent = "RM User Login";
      desc.textContent = "Sign in with your personal RM credentials to submit trainings (A–F) & daily reports. Strictly isolated to your own assigned brokers — zero access to VP or other RMs.";
      submitBtn.textContent = "Sign In to RM Portal";
      userInp.placeholder = "e.g., lokesh";
      demoBody.innerHTML = "";
      // Never advertise VP portal link when opened via dedicated ?portal=rm link
      altLink.innerHTML = "";
    }

    const demoHintBox = $("auth-demo-hint");
    demoHintBox.classList.toggle("hidden", !Store.showDemoCreds);

    demoBody.querySelectorAll("[data-fill-cred]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const [u, p] = chip.dataset.fillCred.split("|");
        $("login-username").value = u;
        $("login-password").value = p;
        $("login-error").classList.add("hidden");
      });
    });

    const cloudWarn = $("auth-cloud-warning");
    if (Store.cloudError) {
      cloudWarn.textContent = `⚠️ Cloud Sync Offline: ${Store.cloudError} Entries will ONLY save in this browser and will NOT sync to VP until storage is connected.`;
      cloudWarn.classList.remove("hidden");
    } else {
      cloudWarn.classList.add("hidden");
    }

    const pill = $("auth-sync-pill");
    const txt = $("auth-sync-text");
    if (Store.mode === "api" && !Store.cloudError) {
      pill.className = "sync-pill live";
      txt.textContent = "Real-Time Cloud Sync Ready";
    } else if (Store.mode === "api" && Store.cloudError) {
      pill.className = "sync-pill local";
      txt.textContent = "Reconnecting to Cloud...";
    } else {
      pill.className = "sync-pill local";
      txt.textContent = "Local Browser Mode";
    }
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    const errEl = $("login-error");
    errEl.classList.add("hidden");
    const username = $("login-username").value.trim();
    const password = $("login-password").value;

    const btn = $("login-submit-btn");
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Signing in...";

    const result = await Store.login(activeLoginPortal, username, password);
    btn.disabled = false;
    btn.textContent = origText;

    if (!result.ok) {
      errEl.textContent = result.error || "Sign-in failed.";
      errEl.classList.remove("hidden");
      return;
    }

    $("login-password").value = "";
    enterAuthenticatedApp();
    showToast(`Welcome, ${result.user.displayName}!`, "success");
  }

  function enterAuthenticatedApp() {
    const user = Store.session.user;
    $("auth-screen").classList.add("hidden");
    const shell = $("app");
    shell.classList.remove("hidden", "role-rm", "role-vp");
    shell.classList.add(user.role === "vp" ? "role-vp" : "role-rm");

    // Profile badge
    const initials = (user.displayName || user.username || "U")
      .split(/\s+/)
      .map((s) => s[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
    $("user-avatar-initials").textContent = initials;
    $("user-display-name").textContent = user.displayName;

    if (user.role === "vp") {
      $("sidebar-role-subtitle").textContent = "VP Sales Portal";
      $("user-role-tag").textContent = `VP Executive • @${user.username}`;
      $("mobile-brand-title").textContent = "VP Sales Dashboard";
      $("rm-scope-banner").classList.add("hidden");
      $("nav-label-submit").textContent = "RM Submission Form";
      $("nav-label-matrix").textContent = "Master Broker Matrix";
      $("nav-label-attendance").textContent = "Attendance & Register";
      $("nav-label-daily").textContent = "Daily RM Reports";
      $("matrix-page-title").textContent = "RM-Wise Master Broker Matrix (All RMs)";
      $("att-page-title").textContent = "Broker-Company Attendance Matrix & Register";
      $("dr-page-title").textContent = "Daily RM Reports (All RMs)";
      $("mf-rm-lock-hint").classList.add("hidden");
      setView("vp-dashboard");
    } else {
      $("sidebar-role-subtitle").textContent = "Dedicated RM Portal";
      $("user-role-tag").textContent = `RM Account • @${user.username}`;
      $("mobile-brand-title").textContent = `${user.rmName} Portal`;
      $("rm-scope-name").textContent = user.rmName;
      $("rm-scope-banner").classList.remove("hidden");
      $("nav-label-submit").textContent = "Submit Training / Daily";
      $("nav-label-matrix").textContent = "My Broker Matrix";
      $("nav-label-attendance").textContent = "My Attendance & Register";
      $("nav-label-daily").textContent = "My Daily Reports";
      $("matrix-page-title").textContent = `My Broker Matrix — ${user.rmName}`;
      $("att-page-title").textContent = `My Attendance & Register — ${user.rmName}`;
      $("dr-page-title").textContent = `My Daily Reports — ${user.rmName}`;
      $("mf-rm-lock-hint").classList.remove("hidden");
      setView("submit-form");
    }

    startRealtimeSync();
  }

  function handleLogout() {
    if (liveSyncTimer) {
      clearInterval(liveSyncTimer);
      liveSyncTimer = null;
    }
    const prevRole = Store.session && Store.session.user ? Store.session.user.role : "rm";
    Store.logout();
    closeModal();
    activeLoginPortal = lockedPortalParam || prevRole;
    renderAuthScreen();
    showToast("Signed out cleanly.", "success");
  }

  /* ---------- Navigation & Role Guard ---------- */
  function setView(viewName) {
    // Hard guard: RMs can NEVER navigate to VP-only views
    if (isRM() && (viewName === "vp-dashboard" || viewName === "settings")) {
      viewName = "submit-form";
    }
    currentView = viewName;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const target = $("view-" + viewName);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    $("sidebar").classList.remove("open");
    renderCurrentView();
  }

  function updateSyncStatusUI() {
    const pill = $("sync-status-pill");
    const txt = $("sync-status-text");
    const detail = $("sync-detail-box");

    let label = "Local Browser Mode";
    let cls = "local";
    let detailHtml = `
      <strong>Mode: Local Browser Storage (Offline)</strong><br/>
      Running locally without a cloud database. Deploy to <strong>Vercel</strong> (with free Vercel Blob storage) or <strong>Netlify</strong> (with Netlify Blobs), or run <code>python3 server.py</code> to enable real-time multi-device team sync for <strong>$0/month</strong>.
    `;

    if (Store.mode === "api") {
      label = "Live Real-Time Sync";
      cls = "live";
      detailHtml = `
        <strong style="color:var(--success);">✓ Live Real-Time Team Sync Active</strong><br/>
        All RM submissions sync automatically every 8 seconds to the VP Sales Dashboard via <code>/api/tracker</code>. Role isolation is enforced on the server — RMs only ever receive their own broker records.
      `;
    }

    if (pill) {
      pill.className = "sync-pill " + cls;
      txt.textContent = label;
    }
    if (detail) detail.innerHTML = detailHtml;

    const appWarn = $("app-cloud-warning");
    if (appWarn) {
      if (Store.cloudError) {
        appWarn.textContent = `⚠️ Cloud Sync Offline (${Store.cloudError}) — Entries are currently saving ONLY on this device and are NOT syncing across RMs/VP.`;
        appWarn.classList.remove("hidden");
      } else {
        appWarn.classList.add("hidden");
      }
    }

    const showSample = isVP() && Store.state && Store.state.isSample && !Store.settings.bannerDismissed;
    $("sample-banner").classList.toggle("hidden", !showSample);
  }

  function renderAllDropdowns() {
    populateSelectWithRms($("vp-rm-filter"), true);
    populateSelectWithRms($("matrix-rm-filter"), true);
    populateSelectWithRms($("att-rm-filter"), true);
    populateSelectWithRms($("reg-rm-filter"), true);
    populateSelectWithRms($("dr-list-rm-filter"), true);

    populateSelectWithRms($("mf-rm"), false);
    populateSelectWithRms($("dr-rm"), false);
    populateSelectWithRms($("nb-rm"), false);
    populateSelectWithRms($("bulk-rm"), false);
  }

  function renderCurrentView() {
    if (!Store.session || !Store.state) return;
    updateSyncStatusUI();
    renderAllDropdowns();
    if (currentView === "vp-dashboard" && isVP()) renderVPDashboard();
    else if (currentView === "submit-form") renderSubmitForm();
    else if (currentView === "master-matrix") renderMasterMatrix();
    else if (currentView === "attendance") renderAttendanceView();
    else if (currentView === "daily-reports") renderDailyReportsView();
    else if (currentView === "settings" && isVP()) renderSettingsView();
  }

  /* =========================================================
     VIEW 1: VP SALES MANAGEMENT DASHBOARD (VP ONLY)
     ========================================================= */
  function renderVPDashboard() {
    if (!isVP()) return;
    const rmFilter = $("vp-rm-filter").value || "ALL";
    const metrics = TD.computeVPMetrics(Store.state, rmFilter);
    $("print-date").textContent = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

    $("vp-kpi-grid").innerHTML = [
      { label: "Companies Assigned", val: metrics.totalAssigned, sub: rmFilter === "ALL" ? `Across ${metrics.rmScorecards.length} RMs` : `Allocated to ${rmFilter}`, accent: "#1e40af" },
      { label: "Companies Initiated", val: metrics.initiated, sub: `${metrics.totalAssigned ? Math.round((metrics.initiated / metrics.totalAssigned) * 100) : 0}% started ≥1 milestone`, accent: "#4f46e5" },
      { label: "Fully Trained (6/6)", val: metrics.fullyTrained, sub: "All A–F milestones achieved", accent: "#059669" },
      { label: "Pending Companies", val: metrics.pending, sub: "0–5/6 milestones remaining", accent: "#d97706" },
      { label: "Training Completion %", val: `${metrics.completionPct}%`, sub: `${metrics.fullyTrained} ÷ ${metrics.totalAssigned} × 100`, accent: metrics.completionPct >= 70 ? "#047857" : "#2563eb" },
      { label: "Total Attendances", val: metrics.totalAttendance, sub: "Milestone-wise attendees", accent: "#0891b2" }
    ].map((k) => `
      <div class="kpi-card" style="--kpi-accent:${k.accent}">
        <div class="kpi-label">${esc(k.label)}</div>
        <div class="kpi-value">${esc(k.val)}</div>
        <div class="kpi-sub">${esc(k.sub)}</div>
      </div>
    `).join("");

    $("vp-milestone-cards").innerHTML = TD.MILESTONES.map((ms) => {
      const count = metrics.milestoneCounts[ms.code] || 0;
      const pct = metrics.totalAssigned > 0 ? Math.round((count / metrics.totalAssigned) * 100) : 0;
      return `
        <div class="ms-kpi-card">
          <div class="ms-kpi-top">
            <span class="ms-code-pill" style="background:${ms.color}">${ms.code}</span>
            <span class="ms-type-tag">${esc(ms.type)}</span>
          </div>
          <div class="ms-kpi-title">${esc(ms.shortTitle)}</div>
          <div class="ms-kpi-metric">
            <span class="ms-kpi-count">${count}<span style="font-size:12px;font-weight:500;color:#64748b;">/${metrics.totalAssigned}</span></span>
            <span class="ms-kpi-pct">${pct}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%; background:${ms.color};"></div>
          </div>
        </div>
      `;
    }).join("");

    const tbody = $("vp-rm-category-tbody");
    const tfoot = $("vp-rm-category-tfoot");

    if (metrics.rmScorecards.length === 0) {
      tbody.innerHTML = `<tr><td colspan="15" class="center" style="padding:28px;color:#64748b;">No RM records yet.</td></tr>`;
      tfoot.innerHTML = "";
    } else {
      tbody.innerHTML = metrics.rmScorecards.map((rm) => {
        const catCell = (code) => {
          const c = rm.cats[code] || 0;
          const p = rm.assigned > 0 ? Math.round((c / rm.assigned) * 100) : 0;
          return `<td class="num"><div class="cat-cell"><span class="cat-cell-count">${c}</span><span class="cat-cell-pct">${p}%</span></div></td>`;
        };
        const barColor = rm.completionPct >= 75 ? "#059669" : rm.completionPct >= 40 ? "#d97706" : "#e11d48";
        return `
          <tr>
            <td><button class="rm-link-btn" data-open-rm="${esc(rm.rmName)}">${esc(rm.rmName)}</button></td>
            <td class="num"><strong>${rm.assigned}</strong></td>
            <td class="num">${rm.initiated}</td>
            ${catCell("A")}${catCell("B")}${catCell("C")}${catCell("D")}${catCell("E")}${catCell("F")}
            <td class="num"><strong>${rm.totalMilestonesDone}</strong><span style="color:#64748b;font-size:11.5px;">/${rm.maxSlots}</span></td>
            <td class="num"><span class="badge badge-complete">${rm.fullyTrained}</span></td>
            <td class="num"><span class="badge badge-pending">${rm.pending}</span></td>
            <td>
              <div class="pct-bar-inline">
                <div class="progress-track"><div class="progress-fill" style="width:${rm.completionPct}%;background:${barColor};"></div></div>
                <span>${rm.completionPct}%</span>
              </div>
            </td>
            <td class="num">${rm.totalAttendance}</td>
            <td class="no-print"><button class="btn btn-outline btn-xs" data-open-rm="${esc(rm.rmName)}">View Report</button></td>
          </tr>
        `;
      }).join("");

      const totMilestones = metrics.rmScorecards.reduce((s, r) => s + r.totalMilestonesDone, 0);
      const maxTotalSlots = metrics.totalAssigned * 6;
      tfoot.innerHTML = `
        <tr>
          <td>TOTAL (${metrics.rmScorecards.length} RMs)</td>
          <td class="num">${metrics.totalAssigned}</td>
          <td class="num">${metrics.initiated}</td>
          <td class="num">${metrics.milestoneCounts.A}</td>
          <td class="num">${metrics.milestoneCounts.B}</td>
          <td class="num">${metrics.milestoneCounts.C}</td>
          <td class="num">${metrics.milestoneCounts.D}</td>
          <td class="num">${metrics.milestoneCounts.E}</td>
          <td class="num">${metrics.milestoneCounts.F}</td>
          <td class="num">${totMilestones}/${maxTotalSlots}</td>
          <td class="num">${metrics.fullyTrained}</td>
          <td class="num">${metrics.pending}</td>
          <td><strong>${metrics.completionPct}%</strong></td>
          <td class="num">${metrics.totalAttendance}</td>
          <td class="no-print"></td>
        </tr>
      `;

      tbody.querySelectorAll("[data-open-rm]").forEach((btn) => {
        btn.addEventListener("click", () => openRMVPReportModal(btn.dataset.openRm));
      });
    }

    Charts.renderRMCompletionChart($("chart-rm-completion"), metrics.rmScorecards);
    Charts.renderMilestoneFunnelChart($("chart-milestone-funnel"), metrics.milestoneCounts, metrics.totalAssigned);
    Charts.renderRMHeatmap($("chart-rm-heatmap"), metrics.rmScorecards);

    const pendingBrokers = (Store.state.brokers || [])
      .filter((b) => rmFilter === "ALL" || b.rmName === rmFilter)
      .map((b) => ({ broker: b, score: TD.getBrokerScore(b) }))
      .filter((x) => !x.score.isComplete)
      .sort((a, b) => b.score.count - a.score.count);

    const watchEl = $("vp-pending-watchlist");
    if (pendingBrokers.length === 0) {
      watchEl.innerHTML = `<div class="chart-empty">🎉 All assigned broker companies are 6/6 FULLY TRAINED!</div>`;
    } else {
      watchEl.innerHTML = pendingBrokers.slice(0, 8).map(({ broker, score }) => `
        <div class="watch-item">
          <div class="watch-main">
            <div class="watch-title">${esc(broker.companyName)} <span class="badge badge-muted" style="margin-left:4px;">${esc(broker.rmName)}</span></div>
            <div class="watch-meta">
              Score: <strong>${score.scoreText}</strong> &bull;
              Pending: <strong style="color:#be123c;">${score.pendingCodes.join(", ")}</strong>
              ${broker.nextFollowUpDate ? ` &bull; Next: <strong>${esc(broker.nextFollowUpDate)}</strong>` : ""}
            </div>
          </div>
          <button class="btn btn-outline btn-xs no-print" data-quick-log="${esc(broker.id)}" data-first-pending="${score.pendingCodes[0]}">Log ${score.pendingCodes[0]}</button>
        </div>
      `).join("");

      watchEl.querySelectorAll("[data-quick-log]").forEach((btn) => {
        btn.addEventListener("click", () => openQuickMilestoneModal(btn.dataset.quickLog, btn.dataset.firstPending));
      });
    }
  }

  function openRMVPReportModal(rmName) {
    if (!isVP()) return;
    const metrics = TD.computeVPMetrics(Store.state, rmName);
    const card = metrics.rmScorecards[0] || {
      rmName, assigned: 0, initiated: 0, cats: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 },
      fullyTrained: 0, pending: 0, completionPct: 0, totalAttendance: 0
    };
    const rmBrokers = (Store.state.brokers || []).filter((b) => b.rmName === rmName);
    const rmDaily = (Store.state.dailyReports || []).filter((d) => d.rmName === rmName).slice(0, 5);

    const catPills = TD.MILESTONES.map((m) => {
      const c = card.cats[m.code] || 0;
      const p = card.assigned > 0 ? Math.round((c / card.assigned) * 100) : 0;
      return `
        <div style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;background:var(--surface-subtle);">
          <div style="font-size:11px;font-weight:700;color:${m.color};">${m.code} &bull; ${esc(m.shortTitle)}</div>
          <div style="font-size:17px;font-weight:800;margin-top:2px;">${c}/${card.assigned} <span style="font-size:11.5px;color:#64748b;">(${p}%)</span></div>
        </div>
      `;
    }).join("");

    const brokerRows = rmBrokers.length === 0
      ? `<tr><td colspan="10" class="center" style="color:#64748b;">No broker companies assigned yet.</td></tr>`
      : rmBrokers.map((b) => {
          const sc = TD.getBrokerScore(b);
          const cells = TD.MILESTONE_CODES.map((c) => {
            const done = b.milestones[c] && b.milestones[c].completed;
            return `<td class="center" style="font-weight:800;color:${done ? "#047857" : "#be123c"};">${done ? "✓" : "✗"}</td>`;
          }).join("");
          return `
            <tr>
              <td><strong>${esc(b.companyName)}</strong></td>
              ${cells}
              <td class="center"><strong>${sc.scoreText}</strong></td>
              <td><span class="badge ${sc.isComplete ? "badge-complete" : "badge-pending"}">${sc.status}</span></td>
              <td class="num">${sc.totalAttendance}</td>
            </tr>
          `;
        }).join("");

    const dailyList = rmDaily.length === 0
      ? `<p class="field-hint">No daily reports submitted by ${esc(rmName)} yet.</p>`
      : rmDaily.map((d) => `
          <div style="border:1px solid var(--border);border-radius:8px;padding:9px 12px;margin-bottom:8px;font-size:12.5px;">
            <strong>${esc(d.date)}</strong> &bull; Contacted: ${d.newContacted || 0} &bull; Attendees: ${d.totalAttendees || 0} &bull; 6/6 Done: ${d.fullyTrainedCount || 0}
            ${d.remarks ? `<div style="color:#475569;margin-top:3px;">Remarks: ${esc(d.remarks)}</div>` : ""}
          </div>
        `).join("");

    const bodyHtml = `
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px;">
        <div class="kpi-card" style="--kpi-accent:#1e40af;padding:11px;"><div class="kpi-label">Assigned</div><div class="kpi-value" style="font-size:21px;">${card.assigned}</div></div>
        <div class="kpi-card" style="--kpi-accent:#059669;padding:11px;"><div class="kpi-label">Fully Trained</div><div class="kpi-value" style="font-size:21px;">${card.fullyTrained}</div></div>
        <div class="kpi-card" style="--kpi-accent:#d97706;padding:11px;"><div class="kpi-label">Pending</div><div class="kpi-value" style="font-size:21px;">${card.pending}</div></div>
        <div class="kpi-card" style="--kpi-accent:#2563eb;padding:11px;"><div class="kpi-label">Completion %</div><div class="kpi-value" style="font-size:21px;">${card.completionPct}%</div></div>
      </div>
      <h3 style="margin:0 0 8px;font-size:14px;">Category Achievement (Milestones A–F)</h3>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:16px;">${catPills}</div>
      <h3 style="margin:0 0 8px;font-size:14px;">Assigned Broker Companies (${rmBrokers.length})</h3>
      <div class="table-wrap" style="margin-bottom:16px;">
        <table class="data-table compact-table">
          <thead><tr><th>Broker Company</th><th class="center">A</th><th class="center">B</th><th class="center">C</th><th class="center">D</th><th class="center">E</th><th class="center">F</th><th class="center">Score</th><th>Status</th><th class="num">Att.</th></tr></thead>
          <tbody>${brokerRows}</tbody>
        </table>
      </div>
      <h3 style="margin:0 0 8px;font-size:14px;">Recent Daily Reports</h3>
      ${dailyList}
    `;

    openModal(`VP Executive Report — ${rmName}`, bodyHtml);
  }

  /* =========================================================
     VIEW 2: RM SUBMISSION FORM
     ========================================================= */
  function renderSubmitForm() {
    if (!$("mf-date").value) $("mf-date").value = TD.todayISO();
    if (!$("dr-date").value) $("dr-date").value = TD.todayISO();
    if (isRM()) {
      $("submit-form-heading").textContent = `${currentRmName()} — Activity & Training Submission`;
    } else {
      $("submit-form-heading").textContent = "RM Activity & Training Submission Form";
    }
    refreshMilestoneFormBrokers();
    if ($("mf-attendee-rows").children.length === 0) addAttendeeInputRow();
    autofillDailyReport();
  }

  function refreshMilestoneFormBrokers() {
    const rmName = isRM() ? currentRmName() : $("mf-rm").value;
    const brokerSelect = $("mf-broker");
    const prev = brokerSelect.value;
    const brokers = (Store.state.brokers || []).filter((b) => b.rmName === rmName);

    let html = `<option value="">-- Select Broker Company --</option>`;
    brokers.forEach((b) => {
      const sc = TD.getBrokerScore(b);
      html += `<option value="${esc(b.id)}">${esc(b.companyName)} (${sc.scoreText} ${sc.status})</option>`;
    });
    html += `<option value="__NEW__">+ Add New Broker Company</option>`;
    brokerSelect.innerHTML = html;

    if (prev && Array.from(brokerSelect.options).some((o) => o.value === prev)) {
      brokerSelect.value = prev;
    }
    handleBrokerSelectionChange();
  }

  function handleBrokerSelectionChange() {
    const val = $("mf-broker").value;
    const isNew = val === "__NEW__";
    $("mf-new-broker-box").classList.toggle("hidden", !isNew);

    const broker = !isNew && val ? Store.state.brokers.find((b) => b.id === val) : null;
    const preview = $("mf-broker-status-preview");

    if (broker) {
      const sc = TD.getBrokerScore(broker);
      preview.classList.remove("hidden");
      preview.innerHTML = `
        <div>
          <strong>${esc(broker.companyName)}</strong>
          <span class="badge ${sc.isComplete ? "badge-complete" : "badge-pending"}" style="margin-left:8px;">${sc.scoreText} &bull; ${sc.status}</span>
        </div>
        <div style="font-size:12px;color:var(--text-muted);">
          ${sc.pendingCodes.length ? `Pending: <strong>${sc.pendingCodes.join(", ")}</strong>` : "All 6 milestones achieved!"}
        </div>
      `;
    } else {
      preview.classList.add("hidden");
    }

    renderMilestoneSelectorCards(broker);
  }

  function renderMilestoneSelectorCards(broker) {
    const container = $("mf-milestone-selector");
    const currentSelected = $("mf-milestone-code").value;

    container.innerHTML = TD.MILESTONES.map((ms) => {
      const done = broker && broker.milestones[ms.code] && broker.milestones[ms.code].completed;
      const isSel = currentSelected === ms.code;
      return `
        <div class="ms-select-card ${done ? "already-done" : ""} ${isSel ? "selected" : ""}" data-select-ms="${ms.code}" tabindex="0" role="button">
          <div class="ms-select-head">
            <span class="ms-select-code">Milestone ${ms.code}</span>
            ${done
              ? `<span class="badge badge-complete" style="font-size:10.5px;">✓ Done</span>`
              : `<span class="badge badge-muted" style="font-size:10.5px;">${esc(ms.type)}</span>`}
          </div>
          <div class="ms-select-title">${esc(ms.title)}</div>
          <div class="ms-select-desc">${esc(ms.evidence)}</div>
        </div>
      `;
    }).join("");

    container.querySelectorAll("[data-select-ms]").forEach((card) => {
      const pick = () => {
        const code = card.dataset.selectMs;
        $("mf-milestone-code").value = code;
        container.querySelectorAll(".ms-select-card").forEach((c) => c.classList.remove("selected"));
        card.classList.add("selected");
        const ms = TD.MILESTONES.find((m) => m.code === code);
        if (ms && !$("mf-evidence").value) {
          $("mf-evidence").placeholder = ms.type === "Site Visit"
            ? `e.g., ${ms.shortTitle} Signed Visit Log #`
            : `e.g., Signed ${ms.shortTitle} Attendance Sheet #`;
        }
      };
      card.addEventListener("click", pick);
      card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    });
  }

  function addAttendeeInputRow(name, mobile) {
    const wrap = $("mf-attendee-rows");
    const row = document.createElement("div");
    row.className = "attendee-row";
    row.innerHTML = `
      <input type="text" class="att-name-input" placeholder="Attendee Full Name" value="${esc(name || "")}" />
      <input type="text" class="att-mobile-input" placeholder="Mobile Number (10 digits)" value="${esc(mobile || "")}" />
      <button type="button" class="icon-btn" title="Remove row" style="color:#be123c;">✕</button>
    `;
    row.querySelector("button").addEventListener("click", () => {
      row.remove();
      syncAttendeeCountFromRows();
    });
    row.querySelectorAll("input").forEach((inp) => inp.addEventListener("input", syncAttendeeCountFromRows));
    wrap.appendChild(row);
  }

  let lastAutoAttendeeCount = 1;

  function syncAttendeeCountFromRows() {
    const rows = Array.from($("mf-attendee-rows").querySelectorAll(".attendee-row"));
    const filled = rows.filter((r) => r.querySelector(".att-name-input").value.trim().length > 0).length;
    const countInput = $("mf-count");
    const curVal = Number(countInput.value || 0);
    if (filled > curVal || curVal === lastAutoAttendeeCount) {
      const nextCount = Math.max(1, filled);
      countInput.value = nextCount;
      lastAutoAttendeeCount = nextCount;
    }
  }

  async function handleMilestoneFormSubmit(e) {
    e.preventDefault();
    const form = $("milestone-form");
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn && submitBtn.disabled) return;

    const rmName = isRM() ? currentRmName() : $("mf-rm").value;
    let brokerId = $("mf-broker").value;
    const code = $("mf-milestone-code").value;
    const date = $("mf-date").value;
    const count = Number($("mf-count").value);
    const evidence = $("mf-evidence").value.trim();
    const nextDate = $("mf-next-date").value;
    const remarks = $("mf-remarks").value.trim();

    if (!rmName) return showToast("Please select a Responsible RM Name.", "error");
    if (!brokerId) return showToast("Please select a Broker Company or choose '+ Add New Broker Company'.", "error");
    if (!code) return showToast("Please select which Milestone (A–F) was completed.", "error");
    if (!date) return showToast("Training / Visit Date is mandatory.", "error");
    if (!count || count < 1) return showToast("Number of Attendees must be at least 1.", "error");
    if (!evidence) return showToast("Completion Evidence / Visit Log Reference is mandatory per SOP.", "error");

    const attendees = [];
    let invalidMob = false;
    $("mf-attendee-rows").querySelectorAll(".attendee-row").forEach((r) => {
      const n = r.querySelector(".att-name-input").value.trim();
      const m = r.querySelector(".att-mobile-input").value.trim();
      if (m && !isValidMobile(m)) invalidMob = true;
      if (n || m) attendees.push({ name: n || "(Unnamed)", mobile: m || "—" });
    });
    if (invalidMob) return showToast("Please enter a valid 10-digit mobile number in the Attendance Register.", "error");

    if (brokerId === "__NEW__") {
      const newName = $("mf-new-name").value.trim();
      if (!newName) return showToast("Please enter the new Broker Company Name.", "error");
      const dup = (Store.state.brokers || []).find((b) => b.companyName.toLowerCase() === newName.toLowerCase());
      if (dup) return showToast(`"${newName}" is already registered under ${dup.rmName}. Select it from the dropdown instead.`, "error");
    }

    const origLabel = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Saving..."; }

    try {
      if (brokerId === "__NEW__") {
        const newName = $("mf-new-name").value.trim();
        const newBroker = TD.normalizeBroker({
          id: TD.uid("brk"),
          rmName,
          companyName: newName,
          contactPerson: $("mf-new-contact").value.trim(),
          contactDetails: $("mf-new-phone").value.trim()
        });
        await Store.dispatch("UPSERT_BROKER", { broker: newBroker });
        brokerId = newBroker.id;
      }

      await Store.dispatch("LOG_MILESTONE", {
        brokerId,
        code,
        session: { id: TD.uid("ses"), date, count, evidence, remarks, attendees },
        nextFollowUpDate: nextDate,
        brokerRemarks: remarks
      });

      const updated = Store.state.brokers.find((b) => b.id === brokerId);
      const sc = updated ? TD.getBrokerScore(updated) : { scoreText: "1/6", status: "PENDING" };

      showToast(`Saved! ${updated ? updated.companyName : "Broker"} — Milestone ${code} logged (${sc.scoreText} ${sc.status}).`, "success");

      $("mf-milestone-code").value = "";
      $("mf-evidence").value = "";
      $("mf-count").value = "1";
      lastAutoAttendeeCount = 1;
      $("mf-next-date").value = "";
      $("mf-remarks").value = "";
      $("mf-new-name").value = "";
      $("mf-new-contact").value = "";
      $("mf-new-phone").value = "";
      $("mf-attendee-rows").innerHTML = "";
      addAttendeeInputRow();

      refreshMilestoneFormBrokers();
      if (updated) {
        $("mf-broker").value = updated.id;
        handleBrokerSelectionChange();
      }
      updateSyncStatusUI();
    } catch (err) {
      showToast(err.message || "Failed to save entry.", "error");
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origLabel; }
    }
  }

  /* ---------- Form Tab 2: Daily RM Report ---------- */
  function autofillDailyReport() {
    const rmName = isRM() ? currentRmName() : $("dr-rm").value;
    const date = $("dr-date").value || TD.todayISO();
    const rmBrokers = (Store.state.brokers || []).filter((b) => b.rmName === rmName);

    const todayCounts = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
    let todayAttendees = 0;
    let fullyTrained = 0;
    let pending = 0;
    const pendingList = [];

    rmBrokers.forEach((b) => {
      const sc = TD.getBrokerScore(b);
      if (sc.isComplete) fullyTrained += 1;
      else {
        pending += 1;
        pendingList.push({
          brokerCompany: b.companyName,
          pendingMilestones: sc.pendingCodes.join(", "),
          nextDate: b.nextFollowUpDate || "",
          remarks: b.remarks || ""
        });
      }

      TD.MILESTONE_CODES.forEach((c) => {
        const m = b.milestones[c];
        if (!m) return;
        const sessionsToday = (m.sessions || []).filter((s) => s.date === date);
        if (sessionsToday.length > 0) {
          todayCounts[c] += 1;
          sessionsToday.forEach((s) => { todayAttendees += Number(s.count) || 0; });
        }
      });
    });

    TD.MILESTONE_CODES.forEach((c) => { $("dr-count-" + c).value = todayCounts[c]; });
    $("dr-total-channel-partners").value = rmBrokers.length;
    $("dr-total-attendees").value = todayAttendees;
    $("dr-fully-trained").value = fullyTrained;
    $("dr-pending").value = pending;
    if (!$("dr-signature").value) $("dr-signature").value = rmName;

    const tbody = $("dr-followups-tbody");
    tbody.innerHTML = "";
    if (pendingList.length === 0) addFollowUpRow("", "", "", "");
    else pendingList.forEach((p) => addFollowUpRow(p.brokerCompany, p.pendingMilestones, p.nextDate, p.remarks));
  }

  function addFollowUpRow(company, pendingMs, nextDate, remarks) {
    const tbody = $("dr-followups-tbody");
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><input type="text" class="fu-company" placeholder="Broker Company" value="${esc(company || "")}" /></td>
      <td><input type="text" class="fu-pending" placeholder="e.g., D, E, F" value="${esc(pendingMs || "")}" /></td>
      <td><input type="date" class="fu-date" value="${esc(nextDate || "")}" /></td>
      <td><input type="text" class="fu-remarks" placeholder="Follow-up remarks" value="${esc(remarks || "")}" /></td>
      <td class="center"><button type="button" class="icon-btn" style="color:#be123c;">✕</button></td>
    `;
    tr.querySelector("button").addEventListener("click", () => tr.remove());
    tbody.appendChild(tr);
  }

  async function handleDailyReportSubmit(e) {
    e.preventDefault();
    const form = $("daily-report-form");
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn && submitBtn.disabled) return;

    const date = $("dr-date").value;
    const rmName = isRM() ? currentRmName() : $("dr-rm").value;
    const signature = $("dr-signature").value.trim();

    if (!date) return showToast("Please select Reporting Date.", "error");
    if (!rmName) return showToast("Please select RM Name.", "error");
    if (!signature) return showToast("Please enter RM Signature (Full Name).", "error");

    const alreadyExists = (Store.state.dailyReports || []).some((d) => d.rmName === rmName && d.date === date);
    const counts = {};
    TD.MILESTONE_CODES.forEach((c) => { counts[c] = Number($("dr-count-" + c).value) || 0; });

    const followUps = [];
    $("dr-followups-tbody").querySelectorAll("tr").forEach((tr) => {
      const brokerCompany = tr.querySelector(".fu-company").value.trim();
      const pendingMilestones = tr.querySelector(".fu-pending").value.trim();
      const nextDate = tr.querySelector(".fu-date").value;
      const remarks = tr.querySelector(".fu-remarks").value.trim();
      if (brokerCompany) followUps.push({ brokerCompany, pendingMilestones, nextDate, remarks });
    });

    const origLabel = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Submitting..."; }

    try {
      await Store.dispatch("SUBMIT_DAILY", {
        report: {
          date,
          rmName,
          totalChannelPartners: Number($("dr-total-channel-partners").value) || 0,
          newContacted: Number($("dr-new-contacted").value) || 0,
          counts,
          totalAttendees: Number($("dr-total-attendees").value) || 0,
          fullyTrainedCount: Number($("dr-fully-trained").value) || 0,
          pendingCount: Number($("dr-pending").value) || 0,
          followUps,
          remarks: $("dr-remarks").value.trim(),
          signature
        }
      });
      showToast(
        alreadyExists
          ? `Updated Daily RM Report for ${rmName} (${date})!`
          : `Daily RM Report for ${rmName} (${date}) submitted!`,
        "success"
      );
      $("dr-remarks").value = "";
      $("dr-new-contacted").value = "0";
      updateSyncStatusUI();
    } catch (err) {
      showToast(err.message || "Failed to submit daily report.", "error");
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origLabel; }
    }
  }

  /* ---------- Form Tab 3: Register Assigned Brokers ---------- */
  async function handleNewBrokerSubmit(e) {
    e.preventDefault();
    const form = $("new-broker-form");
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn && submitBtn.disabled) return;

    const rmName = isRM() ? currentRmName() : $("nb-rm").value;
    const companyName = $("nb-name").value.trim();
    if (!rmName || !companyName) return showToast("RM Name and Broker Company Name are required.", "error");

    const exists = Store.state.brokers.some((b) => b.companyName.toLowerCase() === companyName.toLowerCase());
    if (exists) return showToast(`${companyName} is already registered.`, "error");

    const origLabel = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Registering..."; }
    try {
      const broker = TD.normalizeBroker({
        id: TD.uid("brk"),
        rmName,
        companyName,
        contactPerson: $("nb-contact").value.trim(),
        contactDetails: $("nb-phone").value.trim()
      });
      await Store.dispatch("UPSERT_BROKER", { broker });
      showToast(`${companyName} registered under ${rmName} (0/6 PENDING).`, "success");
      $("nb-name").value = "";
      $("nb-contact").value = "";
      $("nb-phone").value = "";
      refreshMilestoneFormBrokers();
      updateSyncStatusUI();
    } catch (err) {
      showToast(err.message || "Failed to register broker.", "error");
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origLabel; }
    }
  }

  async function handleBulkAddBrokers() {
    const rmName = isRM() ? currentRmName() : $("bulk-rm").value;
    const lines = $("bulk-list").value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!rmName) return showToast("Select an RM first.", "error");
    if (lines.length === 0) return showToast("Paste at least one broker company name.", "error");

    const brokers = lines.map((line) => {
      const parts = line.split(",").map((p) => p.trim());
      return TD.normalizeBroker({
        id: TD.uid("brk"),
        rmName,
        companyName: parts[0],
        contactPerson: parts[1] || "",
        contactDetails: parts[2] || ""
      });
    }).filter((b) => b.companyName);

    try {
      await Store.dispatch("BULK_ADD_BROKERS", { brokers });
      showToast(`Registered ${brokers.length} broker company(ies) under ${rmName}!`, "success");
      $("bulk-list").value = "";
      refreshMilestoneFormBrokers();
      updateSyncStatusUI();
    } catch (err) {
      showToast(err.message || "Bulk add failed.", "error");
    }
  }

  /* =========================================================
     VIEW 3: MASTER BROKER MATRIX
     ========================================================= */
  function getFilteredMatrixBrokers() {
    const q = ($("matrix-search").value || "").trim().toLowerCase();
    const rm = isRM() ? currentRmName() : ($("matrix-rm-filter").value || "ALL");
    const status = $("matrix-status-filter").value || "ALL";
    const missing = $("matrix-missing-filter").value || "ALL";

    return (Store.state.brokers || []).filter((b) => {
      if (rm !== "ALL" && b.rmName !== rm) return false;
      const sc = TD.getBrokerScore(b);
      if (status === "COMPLETE" && !sc.isComplete) return false;
      if (status === "PENDING" && sc.isComplete) return false;
      if (missing !== "ALL" && b.milestones[missing] && b.milestones[missing].completed) return false;
      if (q) {
        const hay = `${b.companyName} ${b.rmName} ${b.contactPerson} ${b.contactDetails}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderMasterMatrix() {
    const brokers = getFilteredMatrixBrokers();
    const tbody = $("master-matrix-tbody");

    if (brokers.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="13" class="center" style="padding:32px;color:#64748b;">
            <div style="margin-bottom:10px;">No broker companies registered yet${isRM() ? ` under <strong>${esc(currentRmName())}</strong>` : ""}.</div>
            <button type="button" class="btn btn-primary btn-sm" id="empty-register-broker-btn">+ Register New Broker Company</button>
          </td>
        </tr>
      `;
      const emptyBtn = $("empty-register-broker-btn");
      if (emptyBtn) emptyBtn.addEventListener("click", openRegisterBrokerModal);
    } else {
      tbody.innerHTML = brokers.map((b, idx) => {
        const sc = TD.getBrokerScore(b);
        const msCells = TD.MILESTONE_CODES.map((code) => {
          const m = b.milestones[code];
          const done = m && m.completed;
          const tip = done
            ? `${code} Completed on ${m.date} (${m.attendeeCount} attendees) — Click to view`
            : `${code} Pending — Click to mark complete`;
          return `
            <td class="center">
              <button class="ms-cell-btn ${done ? "done" : "pending"}" title="${esc(tip)}" data-ms-click="${esc(b.id)}|${code}">
                ${done ? "✓" : "✗"}
              </button>
            </td>
          `;
        }).join("");

        return `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${esc(b.rmName)}</strong></td>
            <td>
              <button class="rm-link-btn" data-broker-detail="${esc(b.id)}">${esc(b.companyName)}</button>
              ${b.contactPerson ? `<div style="font-size:11.5px;color:#64748b;">${esc(b.contactPerson)}${b.contactDetails ? " • " + esc(b.contactDetails) : ""}</div>` : ""}
            </td>
            ${msCells}
            <td class="center"><strong>${sc.scoreText}</strong></td>
            <td><span class="badge ${sc.isComplete ? "badge-complete" : "badge-pending"}">${sc.isComplete ? "Complete" : "Pending"}</span></td>
            <td style="font-size:12px;color:#475569;">${esc(b.nextFollowUpDate || "—")}</td>
            <td>
              <div style="display:flex;gap:5px;">
                <button class="btn btn-outline btn-xs" data-broker-detail="${esc(b.id)}">View</button>
                ${isVP() ? `<button class="btn btn-ghost btn-xs" data-reassign-broker="${esc(b.id)}" title="Reassign RM">⇄ RM</button>` : ""}
              </div>
            </td>
          </tr>
        `;
      }).join("");

      tbody.querySelectorAll("[data-ms-click]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [brokerId, code] = btn.dataset.msClick.split("|");
          const b = Store.state.brokers.find((x) => x.id === brokerId);
          if (!b) return;
          if (b.milestones[code] && b.milestones[code].completed) openMilestoneDetailModal(b, code);
          else openQuickMilestoneModal(brokerId, code);
        });
      });

      tbody.querySelectorAll("[data-broker-detail]").forEach((btn) => {
        btn.addEventListener("click", () => openBrokerDetailModal(btn.dataset.brokerDetail));
      });

      tbody.querySelectorAll("[data-reassign-broker]").forEach((btn) => {
        btn.addEventListener("click", () => openReassignRMModal(btn.dataset.reassignBroker));
      });
    }

    const doneCount = brokers.filter((b) => TD.getBrokerScore(b).isComplete).length;
    $("master-matrix-summary").innerHTML = `
      <span>Showing <strong>${brokers.length}</strong> broker companies</span>
      <span>Fully Trained (6/6): <strong style="color:var(--success);">${doneCount}</strong> &bull; Pending: <strong style="color:var(--warning);">${brokers.length - doneCount}</strong></span>
    `;
  }

  function openRegisterBrokerModal() {
    const lockedRm = isRM() ? currentRmName() : "";
    const rmFieldHtml = isRM()
      ? `<div class="field"><label>Responsible RM Name</label><input type="text" id="rb-rm-fixed" value="${esc(lockedRm)}" disabled /></div>`
      : `<div class="field"><label>Responsible RM Name <span class="req">*</span></label><select id="rb-rm">${getAllRms().map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("")}</select></div>`;

    const bodyHtml = `
      <p class="field-hint mb-12">Register a new broker company directly into your Broker Matrix (starts at <strong>0/6 PENDING</strong>; you can then click any <strong>✗</strong> cell to log Milestones A–F).</p>
      ${rmFieldHtml}
      <div class="field">
        <label for="rb-name">Broker Company Name <span class="req">*</span></label>
        <input type="text" id="rb-name" placeholder="e.g., Skyline Properties LLP" autofocus />
      </div>
      <div class="form-row-2">
        <div class="field">
          <label for="rb-contact">Primary Contact Person</label>
          <input type="text" id="rb-contact" placeholder="e.g., Vikram Mehta" />
        </div>
        <div class="field">
          <label for="rb-phone">Contact Mobile / Email</label>
          <input type="text" id="rb-phone" placeholder="e.g., 98711XXXXX" />
        </div>
      </div>
      <div class="form-row-2">
        <div class="field">
          <label for="rb-next-date">Next Planned Training / Visit Date</label>
          <input type="date" id="rb-next-date" />
        </div>
        <div class="field">
          <label for="rb-remarks">Remarks (Optional)</label>
          <input type="text" id="rb-remarks" placeholder="Initial notes or orientation status" />
        </div>
      </div>
    `;
    const footerHtml = `
      <button type="button" class="btn btn-outline btn-sm" id="rb-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="rb-save">✓ Register Broker Company</button>
    `;
    openModal("Register New Broker Company", bodyHtml, footerHtml);
    $("rb-cancel").addEventListener("click", closeModal);
    const saveBroker = async () => {
      const rmName = isRM() ? currentRmName() : ($("rb-rm").value || "");
      const companyName = $("rb-name").value.trim();
      if (!rmName) return showToast("Responsible RM Name is required.", "error");
      if (!companyName) return showToast("Please enter Broker Company Name.", "error");

      const exists = (Store.state.brokers || []).some(
        (b) => b.companyName.toLowerCase() === companyName.toLowerCase() && b.rmName === rmName
      );
      if (exists) return showToast(`${companyName} is already registered under ${rmName}.`, "error");

      const btn = $("rb-save");
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const broker = TD.normalizeBroker({
          id: TD.uid("brk"),
          rmName,
          companyName,
          contactPerson: $("rb-contact").value.trim(),
          contactDetails: $("rb-phone").value.trim(),
          nextFollowUpDate: $("rb-next-date").value || "",
          remarks: $("rb-remarks").value.trim()
        });
        await Store.dispatch("UPSERT_BROKER", { broker });
        closeModal();
        showToast(`${companyName} registered under ${rmName} (0/6 PENDING)!`, "success");
        renderCurrentView();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "✓ Register Broker Company";
        showToast(err.message || "Failed to register broker.", "error");
      }
    };
    $("rb-save").addEventListener("click", saveBroker);
    $("rb-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveBroker(); } });
  }

  function openQuickMilestoneModal(brokerId, code) {
    const broker = Store.state.brokers.find((b) => b.id === brokerId);
    const ms = TD.MILESTONES.find((m) => m.code === code);
    if (!broker || !ms) return;

    const bodyHtml = `
      <div class="info-callout mb-12">
        <span>📋</span>
        <div>Recording <strong>Milestone ${ms.code}: ${esc(ms.title)}</strong> for <strong>${esc(broker.companyName)}</strong> (${esc(broker.rmName)}).<br/>
        <span style="font-size:12px;">Evidence rule: ${esc(ms.evidence)}</span></div>
      </div>
      <div class="form-row-2">
        <div class="field"><label>Completion / Visit Date <span class="req">*</span></label><input type="date" id="qm-date" value="${TD.todayISO()}" /></div>
        <div class="field"><label>Number of Attendees <span class="req">*</span></label><input type="number" id="qm-count" min="1" value="1" /></div>
      </div>
      <div class="field"><label>Completion Evidence / Visit Log Reference <span class="req">*</span></label><input type="text" id="qm-evidence" placeholder="e.g., Signed Attendance Sheet / Visit Register Ref" /></div>
      <div class="form-row-2">
        <div class="field"><label>Primary Attendee Name</label><input type="text" id="qm-att-name" value="${esc(broker.contactPerson || "")}" placeholder="Attendee name" /></div>
        <div class="field"><label>Attendee Mobile Number</label><input type="text" id="qm-att-mobile" value="${esc(broker.contactDetails || "")}" placeholder="Mobile number" /></div>
      </div>
      <div class="field"><label>Remarks (Optional)</label><input type="text" id="qm-remarks" placeholder="Session notes" /></div>
    `;
    const footerHtml = `
      <button class="btn btn-outline btn-sm" id="qm-cancel">Cancel</button>
      <button class="btn btn-primary btn-sm" id="qm-save">✓ Mark Milestone ${ms.code} Complete</button>
    `;
    openModal(`Complete Milestone ${ms.code} — ${broker.companyName}`, bodyHtml, footerHtml);
    $("qm-cancel").addEventListener("click", closeModal);
    $("qm-save").addEventListener("click", async () => {
      const date = $("qm-date").value;
      const count = Number($("qm-count").value);
      const evidence = $("qm-evidence").value.trim();
      if (!date || !count || count < 1 || !evidence) {
        return showToast("Date, Attendee Count (≥1), and Evidence are mandatory.", "error");
      }
      const attName = $("qm-att-name").value.trim();
      const attMob = $("qm-att-mobile").value.trim();
      if (attMob && !isValidMobile(attMob)) {
        return showToast("Please enter a valid 10-digit attendee mobile number.", "error");
      }
      const attendees = attName ? [{ name: attName, mobile: attMob || "—" }] : [];

      try {
        await Store.dispatch("LOG_MILESTONE", {
          brokerId,
          code,
          session: { id: TD.uid("ses"), date, count, evidence, remarks: $("qm-remarks").value.trim(), attendees }
        });
        closeModal();
        showToast(`Milestone ${code} completed for ${broker.companyName}!`, "success");
        renderCurrentView();
      } catch (err) {
        showToast(err.message || "Update failed.", "error");
      }
    });
  }

  function openMilestoneDetailModal(broker, code) {
    const ms = TD.MILESTONES.find((m) => m.code === code);
    const data = broker.milestones[code];
    const sessionsHtml = (data.sessions || []).map((s, i) => `
      <div style="border:1px solid var(--border);border-radius:9px;padding:11px;margin-bottom:10px;background:var(--surface-subtle);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700;">
          <span>Session #${i + 1} &bull; ${esc(s.date)}</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="badge badge-complete">${s.count} attendee(s)</span>
            ${isVP() ? `<button type="button" class="btn btn-danger-outline btn-xs" data-del-session="${esc(s.id)}">Remove</button>` : ""}
          </div>
        </div>
        <div style="font-size:12.5px;color:#475569;margin-top:4px;">Evidence: <strong>${esc(s.evidence)}</strong></div>
        ${s.remarks ? `<div style="font-size:12px;color:#64748b;margin-top:2px;">Remarks: ${esc(s.remarks)}</div>` : ""}
        ${(s.attendees && s.attendees.length)
          ? `<div style="margin-top:6px;font-size:12px;"><strong>Attendees:</strong> ${s.attendees.map((a) => `${esc(a.name)} (${esc(a.mobile)})`).join(", ")}</div>`
          : ""}
      </div>
    `).join("");

    const bodyHtml = `
      <div style="margin-bottom:12px;">
        <span class="badge badge-complete">✓ Completed</span>
        <strong style="margin-left:8px;">${esc(broker.companyName)}</strong> (${esc(broker.rmName)})
      </div>
      <p class="field-hint mb-12">${esc(ms.title)} — Total recorded attendees: <strong>${data.attendeeCount}</strong></p>
      ${sessionsHtml}
    `;
    const footerHtml = `
      <button class="btn btn-outline btn-sm" id="md-add-another">+ Add Another Session / Attendees</button>
      <button class="btn btn-primary btn-sm" id="md-close">Close</button>
    `;
    openModal(`Milestone ${code} Verification — ${broker.companyName}`, bodyHtml, footerHtml);
    $("md-close").addEventListener("click", closeModal);
    $("md-add-another").addEventListener("click", () => {
      closeModal();
      openQuickMilestoneModal(broker.id, code);
    });
    $("modal-body").querySelectorAll("[data-del-session]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Remove this milestone session? If it's the only session, this milestone will revert to PENDING.")) return;
        try {
          await Store.dispatch("DELETE_MILESTONE_SESSION", { brokerId: broker.id, code, sessionId: btn.dataset.delSession });
          closeModal();
          showToast(`Removed session from Milestone ${code}.`, "success");
          renderCurrentView();
        } catch (err) {
          showToast(err.message || "Failed to remove session.", "error");
        }
      });
    });
  }

  function openEditBrokerModal(brokerId) {
    const b = Store.state.brokers.find((x) => x.id === brokerId);
    if (!b) return;
    const bodyHtml = `
      <div class="field">
        <label for="eb-name">Broker Company Name <span class="req">*</span></label>
        <input type="text" id="eb-name" value="${esc(b.companyName)}" ${isRM() ? "disabled" : ""} />
        ${isRM() ? `<div class="field-hint">Only VP Sales can rename a broker company; you can edit contact &amp; follow-up details below.</div>` : ""}
      </div>
      <div class="form-row-2">
        <div class="field"><label for="eb-contact">Primary Contact Person</label><input type="text" id="eb-contact" value="${esc(b.contactPerson || "")}" /></div>
        <div class="field"><label for="eb-phone">Contact Mobile / Email</label><input type="text" id="eb-phone" value="${esc(b.contactDetails || "")}" /></div>
      </div>
      <div class="form-row-2">
        <div class="field"><label for="eb-next-date">Next Planned Follow-up Date</label><input type="date" id="eb-next-date" value="${esc(b.nextFollowUpDate || "")}" /></div>
        <div class="field"><label for="eb-remarks">Remarks</label><input type="text" id="eb-remarks" value="${esc(b.remarks || "")}" /></div>
      </div>
    `;
    const footerHtml = `
      <button type="button" class="btn btn-outline btn-sm" id="eb-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="eb-save">Save Changes</button>
    `;
    openModal(`Edit Broker Details — ${b.companyName}`, bodyHtml, footerHtml);
    $("eb-cancel").addEventListener("click", closeModal);
    $("eb-save").addEventListener("click", async () => {
      const companyName = isVP() ? $("eb-name").value.trim() : b.companyName;
      if (!companyName) return showToast("Broker Company Name is required.", "error");
      const updated = Object.assign({}, b, {
        companyName,
        contactPerson: $("eb-contact").value.trim(),
        contactDetails: $("eb-phone").value.trim(),
        nextFollowUpDate: $("eb-next-date").value || "",
        remarks: $("eb-remarks").value.trim()
      });
      try {
        await Store.dispatch("UPSERT_BROKER", { broker: updated });
        closeModal();
        showToast(`Updated ${companyName}!`, "success");
        renderCurrentView();
      } catch (err) {
        showToast(err.message || "Update failed.", "error");
      }
    });
  }

  function openBrokerDetailModal(brokerId) {
    const b = Store.state.brokers.find((x) => x.id === brokerId);
    if (!b) return;
    const sc = TD.getBrokerScore(b);

    const rows = TD.MILESTONES.map((ms) => {
      const m = b.milestones[ms.code];
      return `
        <tr>
          <td><strong>${ms.code}</strong></td>
          <td>${esc(ms.title)}</td>
          <td class="center">${m.completed ? `<span class="badge badge-complete">✓ Done</span>` : `<span class="badge badge-pending">✗ Pending</span>`}</td>
          <td>${esc(m.date || "—")}</td>
          <td class="num">${m.attendeeCount || 0}</td>
          <td style="font-size:12px;">${esc(m.evidence || "—")}</td>
        </tr>
      `;
    }).join("");

    const reassignHtml = (b.reassignmentLog && b.reassignmentLog.length)
      ? `<div class="mt-12"><strong style="font-size:12.5px;">RM Reassignment History:</strong>` +
        b.reassignmentLog.map((r) => `<div class="field-hint">${esc(r.date)}: ${esc(r.from)} → ${esc(r.to)} (Approved by: ${esc(r.approvedBy)} — ${esc(r.reason)})</div>`).join("") +
        `</div>`
      : "";

    const bodyHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        <div>
          <div style="font-size:13px;color:#475569;">Responsible RM: <strong>${esc(b.rmName)}</strong> &bull; Contact: ${esc(b.contactPerson || "—")} (${esc(b.contactDetails || "—")})</div>
          <div style="font-size:12.5px;color:#64748b;margin-top:2px;">Next Follow-up: <strong>${esc(b.nextFollowUpDate || "Not set")}</strong> &bull; Total Session Attendance: <strong>${sc.totalAttendance}</strong></div>
        </div>
        <span class="badge ${sc.isComplete ? "badge-complete" : "badge-pending"}" style="font-size:13px;padding:5px 12px;">${sc.scoreText} &bull; ${sc.status}</span>
      </div>
      <div class="table-wrap">
        <table class="data-table compact-table">
          <thead><tr><th>Code</th><th>Milestone</th><th class="center">Status</th><th>Date</th><th class="num">Attendees</th><th>Evidence</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${b.remarks ? `<div class="mt-12" style="font-size:12.5px;"><strong>Remarks:</strong> ${esc(b.remarks)}</div>` : ""}
      ${reassignHtml}
    `;

    const footerHtml = isVP()
      ? `
        <button class="btn btn-danger-outline btn-sm" id="bd-delete" style="margin-right:auto;">Delete Broker</button>
        <button class="btn btn-outline btn-sm" id="bd-edit">✏️ Edit Details</button>
        <button class="btn btn-outline btn-sm" id="bd-reassign">⇄ Reassign RM</button>
        <button class="btn btn-primary btn-sm" id="bd-close">Close</button>
      `
      : `
        <button class="btn btn-outline btn-sm" id="bd-edit">✏️ Edit Details</button>
        <button class="btn btn-primary btn-sm" id="bd-close">Close</button>
      `;

    openModal(`${b.companyName} — Master Training Record`, bodyHtml, footerHtml);
    $("bd-close").addEventListener("click", closeModal);
    $("bd-edit").addEventListener("click", () => { closeModal(); openEditBrokerModal(b.id); });
    if (isVP()) {
      $("bd-reassign").addEventListener("click", () => { closeModal(); openReassignRMModal(b.id); });
      $("bd-delete").addEventListener("click", async () => {
        if (!confirm(`Delete ${b.companyName} and its milestone records?`)) return;
        await Store.dispatch("DELETE_BROKER", { brokerId: b.id });
        closeModal();
        showToast(`${b.companyName} removed.`, "success");
        renderCurrentView();
      });
    }
  }

  function openReassignRMModal(brokerId) {
    if (!isVP()) return;
    const b = Store.state.brokers.find((x) => x.id === brokerId);
    if (!b) return;
    const opts = getAllRms().map((rm) => `<option value="${esc(rm)}" ${rm === b.rmName ? "selected" : ""}>${esc(rm)}</option>`).join("");
    const bodyHtml = `
      <p class="field-hint mb-12">Per Standard Operating Rules, every broker company maps to one responsible RM and any reassignment must be approved and logged.</p>
      <div class="field"><label>Current RM</label><input type="text" value="${esc(b.rmName)}" disabled /></div>
      <div class="field"><label>New Responsible RM <span class="req">*</span></label><select id="ra-new-rm">${opts}</select></div>
      <div class="field"><label>Approved By (Project Head / VP Sales) <span class="req">*</span></label><input type="text" id="ra-approver" value="VP Sales" /></div>
      <div class="field"><label>Reason for Reassignment</label><input type="text" id="ra-reason" placeholder="e.g., Territory realignment" /></div>
    `;
    const footerHtml = `
      <button class="btn btn-outline btn-sm" id="ra-cancel">Cancel</button>
      <button class="btn btn-primary btn-sm" id="ra-save">Confirm Reassignment</button>
    `;
    openModal(`Reassign RM — ${b.companyName}`, bodyHtml, footerHtml);
    $("ra-cancel").addEventListener("click", closeModal);
    $("ra-save").addEventListener("click", async () => {
      const newRm = $("ra-new-rm").value;
      const approvedBy = $("ra-approver").value.trim();
      const reason = $("ra-reason").value.trim();
      if (newRm === b.rmName) return showToast("Please choose a different RM.", "error");
      if (!approvedBy) return showToast("Approval authority name is required.", "error");
      await Store.dispatch("REASSIGN_BROKER", { brokerId, newRm, approvedBy, reason });
      closeModal();
      showToast(`${b.companyName} reassigned from ${b.rmName} to ${newRm}.`, "success");
      renderCurrentView();
    });
  }

  /* =========================================================
     VIEW 4: ATTENDANCE MATRIX & SUPPORTING REGISTER
     ========================================================= */
  function renderAttendanceView() {
    const q = ($("att-search").value || "").trim().toLowerCase();
    const rm = isRM() ? currentRmName() : ($("att-rm-filter").value || "ALL");
    const brokers = (Store.state.brokers || []).filter((b) => {
      if (rm !== "ALL" && b.rmName !== rm) return false;
      if (q && !`${b.companyName} ${b.rmName}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const totals = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, total: 0 };
    const tbody = $("att-matrix-tbody");
    if (brokers.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" class="center" style="padding:24px;color:#64748b;">No attendance records found.</td></tr>`;
      $("att-matrix-tfoot").innerHTML = "";
    } else {
      tbody.innerHTML = brokers.map((b) => {
        const sc = TD.getBrokerScore(b);
        TD.MILESTONE_CODES.forEach((c) => { totals[c] += Number(b.milestones[c].attendeeCount) || 0; });
        totals.total += sc.totalAttendance;
        return `
          <tr>
            <td><strong>${esc(b.rmName)}</strong></td>
            <td>${esc(b.companyName)}</td>
            <td class="num">${b.milestones.A.attendeeCount || 0}</td>
            <td class="num">${b.milestones.B.attendeeCount || 0}</td>
            <td class="num">${b.milestones.C.attendeeCount || 0}</td>
            <td class="num">${b.milestones.D.attendeeCount || 0}</td>
            <td class="num">${b.milestones.E.attendeeCount || 0}</td>
            <td class="num">${b.milestones.F.attendeeCount || 0}</td>
            <td class="num"><strong>${sc.totalAttendance}</strong></td>
            <td class="num" style="color:#64748b;">${sc.uniquePeopleCount}</td>
          </tr>
        `;
      }).join("");

      $("att-matrix-tfoot").innerHTML = `
        <tr>
          <td colspan="2">TOTAL ATTENDANCES (${brokers.length} Companies)</td>
          <td class="num">${totals.A}</td><td class="num">${totals.B}</td><td class="num">${totals.C}</td>
          <td class="num">${totals.D}</td><td class="num">${totals.E}</td><td class="num">${totals.F}</td>
          <td class="num">${totals.total}</td><td></td>
        </tr>
      `;
    }

    const allReg = TD.getAttendanceRegister(Store.state);
    $("att-register-count").textContent = allReg.length;
    const rq = ($("reg-search").value || "").trim().toLowerCase();
    const rRm = isRM() ? currentRmName() : ($("reg-rm-filter").value || "ALL");
    const rMs = $("reg-ms-filter").value || "ALL";

    const filteredReg = allReg.filter((r) => {
      if (rRm !== "ALL" && r.rmName !== rRm) return false;
      if (rMs !== "ALL" && r.milestoneCode !== rMs) return false;
      if (rq && !`${r.attendeeName} ${r.mobile} ${r.brokerCompany} ${r.rmName}`.toLowerCase().includes(rq)) return false;
      return true;
    });

    const regTbody = $("att-register-tbody");
    if (filteredReg.length === 0) {
      regTbody.innerHTML = `<tr><td colspan="7" class="center" style="padding:24px;color:#64748b;">No individual attendee register entries match.</td></tr>`;
    } else {
      regTbody.innerHTML = filteredReg.map((r) => `
        <tr>
          <td>${esc(r.date)}</td>
          <td><strong>${esc(r.rmName)}</strong></td>
          <td>${esc(r.brokerCompany)}</td>
          <td><span class="badge badge-info">Milestone ${esc(r.milestoneCode)}</span></td>
          <td><strong>${esc(r.attendeeName)}</strong></td>
          <td>${esc(r.mobile)}</td>
          <td style="font-size:12px;color:#475569;">${esc(r.evidence)}</td>
        </tr>
      `).join("");
    }
  }

  /* =========================================================
     VIEW 5: DAILY RM REPORTS
     ========================================================= */
  function renderDailyReportsView() {
    const rm = isRM() ? currentRmName() : ($("dr-list-rm-filter").value || "ALL");
    const dt = $("dr-list-date-filter").value || "";
    const reports = (Store.state.dailyReports || []).filter((d) => {
      if (rm !== "ALL" && d.rmName !== rm) return false;
      if (dt && d.date !== dt) return false;
      return true;
    });

    const tbody = $("daily-reports-tbody");
    if (reports.length === 0) {
      tbody.innerHTML = `<tr><td colspan="15" class="center" style="padding:24px;color:#64748b;">No daily RM reports submitted yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = reports.map((d) => `
      <tr>
        <td><strong>${esc(d.date)}</strong></td>
        <td><strong>${esc(d.rmName)}</strong></td>
        <td class="num"><strong>${d.totalChannelPartners || 0}</strong></td>
        <td class="num">${d.newContacted || 0}</td>
        <td class="num">${(d.counts && d.counts.A) || 0}</td>
        <td class="num">${(d.counts && d.counts.B) || 0}</td>
        <td class="num">${(d.counts && d.counts.C) || 0}</td>
        <td class="num">${(d.counts && d.counts.D) || 0}</td>
        <td class="num">${(d.counts && d.counts.E) || 0}</td>
        <td class="num">${(d.counts && d.counts.F) || 0}</td>
        <td class="num">${d.totalAttendees || 0}</td>
        <td class="num"><span class="badge badge-complete">${d.fullyTrainedCount || 0}</span></td>
        <td class="num"><span class="badge badge-pending">${d.pendingCount || 0}</span></td>
        <td>${(d.followUps || []).length} planned</td>
        <td><button class="btn btn-outline btn-xs" data-view-dr="${esc(d.id)}">Open Sheet</button></td>
      </tr>
    `).join("");

    tbody.querySelectorAll("[data-view-dr]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rep = Store.state.dailyReports.find((x) => x.id === btn.dataset.viewDr);
        if (rep) openDailyReportModal(rep);
      });
    });
  }

  function openDailyReportModal(d) {
    const fuRows = (d.followUps || []).length === 0
      ? `<tr><td colspan="4" class="center" style="color:#64748b;">No pending follow-ups recorded.</td></tr>`
      : d.followUps.map((f) => `
          <tr>
            <td><strong>${esc(f.brokerCompany)}</strong></td>
            <td>${esc(f.pendingMilestones)}</td>
            <td>${esc(f.nextDate || "—")}</td>
            <td>${esc(f.remarks || "—")}</td>
          </tr>
        `).join("");

    const bodyHtml = `
      <div style="display:flex;justify-content:space-between;margin-bottom:12px;font-size:13.5px;">
        <div><strong>RM Name:</strong> ${esc(d.rmName)}</div>
        <div><strong>Reporting Date:</strong> ${esc(d.date)}</div>
      </div>
      <table class="data-table compact-table mb-16">
        <thead><tr><th>Daily Activity / Achievement</th><th class="num">Today's Count</th></tr></thead>
        <tbody>
          <tr><td><strong>Total channel partners</strong></td><td class="num"><strong>${d.totalChannelPartners || 0}</strong></td></tr>
          <tr><td>New broker companies contacted</td><td class="num"><strong>${d.newContacted || 0}</strong></td></tr>
          <tr><td>Milestone A (Current PPT)</td><td class="num">${(d.counts && d.counts.A) || 0}</td></tr>
          <tr><td>Milestone B (New PPT)</td><td class="num">${(d.counts && d.counts.B) || 0}</td></tr>
          <tr><td>Milestone C (Post-RERA PPT)</td><td class="num">${(d.counts && d.counts.C) || 0}</td></tr>
          <tr><td>Milestone D (Islands &amp; Trecento)</td><td class="num">${(d.counts && d.counts.D) || 0}</td></tr>
          <tr><td>Milestone E (Sec 129 Visit)</td><td class="num">${(d.counts && d.counts.E) || 0}</td></tr>
          <tr><td>Milestone F (Sec 150 Visit)</td><td class="num">${(d.counts && d.counts.F) || 0}</td></tr>
          <tr><td>Total people attended across sessions</td><td class="num"><strong>${d.totalAttendees || 0}</strong></td></tr>
          <tr><td>Companies completing all six milestones (6/6)</td><td class="num"><strong>${d.fullyTrainedCount || 0}</strong></td></tr>
          <tr><td>Companies pending completion</td><td class="num">${d.pendingCount || 0}</td></tr>
        </tbody>
      </table>
      <h3 style="margin:0 0 8px;font-size:14px;">Pending Broker Follow-ups</h3>
      <table class="data-table compact-table mb-12">
        <thead><tr><th>Broker Company</th><th>Pending Milestone(s)</th><th>Next Date</th><th>Remarks</th></tr></thead>
        <tbody>${fuRows}</tbody>
      </table>
      <div style="font-size:13px;margin-top:10px;"><strong>RM Remarks:</strong> ${esc(d.remarks || "—")}</div>
      <div style="font-size:13px;margin-top:6px;"><strong>RM Signature:</strong> ${esc(d.signature || d.rmName)} &nbsp;&bull;&nbsp; <strong>Date:</strong> ${esc(d.date)}</div>
    `;
    openModal(`Daily RM Report — ${d.rmName} (${d.date})`, bodyHtml);
  }

  /* =========================================================
     VIEW 6: VP TEAM, RM LOGINS & SYNC SETUP (VP ONLY)
     ========================================================= */
  function renderSettingsView() {
    if (!isVP()) return;
    $("share-rm-portal-url").value = getPortalUrl("rm");
    $("share-vp-portal-url").value = getPortalUrl("vp");
    $("vp-new-username").value = Store.session.user.username || "vp";

    const list = $("rm-accounts-list");
    const rmUsers = (Store.state.users || []).filter((u) => u.role === "rm");

    if (rmUsers.length === 0) {
      list.innerHTML = `<div class="field-hint">No RM login accounts created yet.</div>`;
      return;
    }

    list.innerHTML = rmUsers.map((u) => {
      const count = (Store.state.brokers || []).filter((b) => b.rmName === u.rmName).length;
      return `
        <div class="roster-item">
          <div>
            <strong>${esc(u.rmName)}</strong>
            <span class="badge ${u.active ? "badge-complete" : "badge-muted"}" style="margin-left:6px;">${u.active ? "Active" : "Disabled"}</span>
            <div class="roster-meta">Login username: <code>${esc(u.username)}</code> &bull; ${count} broker(s) assigned</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-xs" data-rename-rm="${esc(u.id)}" data-rm-label="${esc(u.rmName)}">✏️ Rename</button>
            <button class="btn btn-outline btn-xs" data-reset-pw="${esc(u.id)}" data-rm-label="${esc(u.rmName)}">🔑 Reset PW</button>
            <button class="btn btn-outline btn-xs" data-toggle-user="${esc(u.id)}" data-next-active="${u.active ? "0" : "1"}">${u.active ? "Disable" : "Enable"}</button>
            <button class="btn btn-danger-outline btn-xs" data-delete-user="${esc(u.id)}" ${count > 0 ? 'disabled title="Reassign brokers first" style="opacity:0.45;cursor:not-allowed;"' : ""}>Delete</button>
          </div>
        </div>
      `;
    }).join("");

    list.querySelectorAll("[data-rename-rm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.dataset.renameRm;
        const oldLabel = btn.dataset.rmLabel;
        openModal(
          `Rename RM — ${oldLabel}`,
          `<div class="field"><label>New RM Display Name <span class="req">*</span></label><input type="text" id="rename-rm-val" value="${esc(oldLabel)}" /><div class="field-hint">Updates all assigned brokers and daily reports for this RM automatically.</div></div>`,
          `<button class="btn btn-outline btn-sm" id="rn-cancel">Cancel</button><button class="btn btn-primary btn-sm" id="rn-save">Rename RM</button>`
        );
        $("rn-cancel").addEventListener("click", closeModal);
        $("rn-save").addEventListener("click", async () => {
          const newRmName = $("rename-rm-val").value.trim();
          if (!newRmName || newRmName === oldLabel) return closeModal();
          try {
            await Store.dispatch("RENAME_RM_USER", { userId: uid, newRmName });
            closeModal();
            showToast(`Renamed ${oldLabel} → ${newRmName}!`, "success");
            renderSettingsView();
            renderAllDropdowns();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });
    });

    list.querySelectorAll("[data-reset-pw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.dataset.resetPw;
        const label = btn.dataset.rmLabel;
        openModal(
          `Reset Password — ${label}`,
          `<div class="field"><label>New Password (min 4 characters) <span class="req">*</span></label><input type="text" id="reset-pw-val" placeholder="Enter new password" /></div>`,
          `<button class="btn btn-outline btn-sm" id="rp-cancel">Cancel</button><button class="btn btn-primary btn-sm" id="rp-save">Update Password</button>`
        );
        $("rp-cancel").addEventListener("click", closeModal);
        $("rp-save").addEventListener("click", async () => {
          const pw = $("reset-pw-val").value.trim();
          if (pw.length < 4) return showToast("Password must be at least 4 characters.", "error");
          try {
            await Store.dispatch("UPDATE_RM_PASSWORD", { userId: uid, password: pw });
            closeModal();
            showToast(`Password updated for ${label}!`, "success");
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });
    });

    list.querySelectorAll("[data-toggle-user]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await Store.dispatch("TOGGLE_USER_ACTIVE", { userId: btn.dataset.toggleUser, active: btn.dataset.nextActive === "1" });
          showToast("RM account status updated.", "success");
          renderSettingsView();
        } catch (err) { showToast(err.message, "error"); }
      });
    });

    list.querySelectorAll("[data-delete-user]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this RM login account?")) return;
        try {
          await Store.dispatch("DELETE_RM_USER", { userId: btn.dataset.deleteUser });
          showToast("RM account deleted.", "success");
          renderSettingsView();
          renderAllDropdowns();
        } catch (err) { showToast(err.message, "error"); }
      });
    });
  }

  /* =========================================================
     REAL-TIME AUTO-SYNC LOOP
     ========================================================= */
  async function pollLiveSync() {
    if (Store.mode !== "api" || !Store.session || document.hidden) return;
    try {
      const prevStamp = Store.state ? Store.state.updatedAt : "";
      const prevB = Store.state ? (Store.state.brokers || []).length : 0;
      const prevD = Store.state ? (Store.state.dailyReports || []).length : 0;
      await Store.refresh();
      if (!Store.session) {
        renderAuthScreen();
        return;
      }
      const nextStamp = Store.state ? Store.state.updatedAt : "";
      const nextB = Store.state ? (Store.state.brokers || []).length : 0;
      const nextD = Store.state ? (Store.state.dailyReports || []).length : 0;
      if (nextStamp !== prevStamp || nextB !== prevB || nextD !== prevD) {
        const modalOpen = !$("modal-overlay").classList.contains("hidden");
        if (!modalOpen && currentView !== "submit-form" && currentView !== "settings") {
          renderCurrentView();
        } else if (!modalOpen && currentView === "submit-form") {
          const activeTag = document.activeElement ? document.activeElement.tagName : "";
          if (!["INPUT", "TEXTAREA", "SELECT"].includes(activeTag)) {
            refreshMilestoneFormBrokers();
          }
        }
      }
    } catch (e) { /* ignore transient hiccup */ }
  }

  function startRealtimeSync() {
    if (liveSyncTimer) clearInterval(liveSyncTimer);
    if (Store.mode !== "api") return;
    liveSyncTimer = setInterval(pollLiveSync, 8000);
  }

  /* =========================================================
     WIRE UP EVENTS & BOOTSTRAP
     ========================================================= */
  function bindEvents() {
    // Login screen portal switcher
    document.querySelectorAll("[data-portal-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLoginPortal = btn.dataset.portalTab;
        $("login-error").classList.add("hidden");
        renderAuthScreen();
      });
    });
    $("login-form").addEventListener("submit", handleLoginSubmit);

    // Sidebar & Logout
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => setView(btn.dataset.view));
    });
    $("mobile-menu-btn").addEventListener("click", () => $("sidebar").classList.toggle("open"));
    $("logout-btn").addEventListener("click", handleLogout);
    $("mobile-logout-btn").addEventListener("click", handleLogout);

    $("copy-form-link-btn").addEventListener("click", () => {
      copyText(getPortalUrl("rm"), "Dedicated RM Portal Login link copied! Share with your RMs.");
    });

    $("rm-refresh-btn").addEventListener("click", async () => {
      await Store.refresh();
      renderCurrentView();
      showToast("Synced latest records.", "success");
    });

    // Sample banner (VP only)
    $("banner-clear-sample-btn").addEventListener("click", async () => {
      if (!confirm("Clear sample demo broker records and start fresh? All RM & VP login accounts will be preserved.")) return;
      await Store.dispatch("REPLACE_ALL", { state: TD.createEmptyState(Store.state.rms) });
      showToast("Cleared demo data — ready for live team entries!", "success");
      renderCurrentView();
    });
    $("banner-dismiss-btn").addEventListener("click", () => {
      Store.saveSettings({ bannerDismissed: true });
      $("sample-banner").classList.add("hidden");
    });

    // Modal
    $("modal-close-btn").addEventListener("click", closeModal);
    $("modal-overlay").addEventListener("click", (e) => { if (e.target === $("modal-overlay")) closeModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

    // VP Dashboard controls
    $("vp-rm-filter").addEventListener("change", renderVPDashboard);
    $("vp-refresh-btn").addEventListener("click", async () => {
      await Store.refresh();
      renderCurrentView();
      showToast("VP Dashboard refreshed.", "success");
    });
    $("vp-export-excel-btn").addEventListener("click", () => {
      Exp.exportFourSheetExcelWorkbook(Store.state);
      showToast("4-Sheet Excel Workbook downloaded!", "success");
    });
    $("vp-print-btn").addEventListener("click", () => window.print());
    $("export-rm-scorecard-csv").addEventListener("click", () => {
      const m = TD.computeVPMetrics(Store.state, $("vp-rm-filter").value);
      Exp.downloadCSV(
        `RM_Category_Scorecard_${TD.todayISO()}.csv`,
        ["RM Name", "Assigned", "Initiated", "A", "B", "C", "D", "E", "F", "Total Milestones", "Fully Trained (6/6)", "Pending", "Completion %", "Total Attendees"],
        m.rmScorecards.map((r) => [r.rmName, r.assigned, r.initiated, r.cats.A, r.cats.B, r.cats.C, r.cats.D, r.cats.E, r.cats.F, `${r.totalMilestonesDone}/${r.maxSlots}`, r.fullyTrained, r.pending, `${r.completionPct}%`, r.totalAttendance])
      );
      showToast("RM Scorecard CSV exported!", "success");
    });

    // Form Tabs
    document.querySelectorAll(".form-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".form-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const key = tab.dataset.formTab;
        $("milestone-form").classList.toggle("active", key === "milestone");
        $("daily-report-form").classList.toggle("active", key === "daily");
        $("new-broker-form").classList.toggle("active", key === "new-broker");
        if (key === "daily") autofillDailyReport();
      });
    });

    $("mf-rm").addEventListener("change", refreshMilestoneFormBrokers);
    $("mf-broker").addEventListener("change", handleBrokerSelectionChange);
    $("mf-add-attendee-btn").addEventListener("click", () => addAttendeeInputRow());
    $("milestone-form").addEventListener("submit", handleMilestoneFormSubmit);
    $("mf-reset-btn").addEventListener("click", () => {
      setTimeout(() => {
        $("mf-date").value = TD.todayISO();
        $("mf-milestone-code").value = "";
        $("mf-attendee-rows").innerHTML = "";
        addAttendeeInputRow();
        handleBrokerSelectionChange();
      }, 10);
    });

    $("dr-rm").addEventListener("change", autofillDailyReport);
    $("dr-date").addEventListener("change", autofillDailyReport);
    $("dr-recalc-btn").addEventListener("click", autofillDailyReport);
    $("dr-add-followup-btn").addEventListener("click", () => addFollowUpRow());
    $("daily-report-form").addEventListener("submit", handleDailyReportSubmit);

    $("new-broker-form").addEventListener("submit", handleNewBrokerSubmit);
    $("bulk-add-btn").addEventListener("click", handleBulkAddBrokers);

    // Master Matrix
    $("matrix-register-broker-btn").addEventListener("click", openRegisterBrokerModal);
    $("matrix-add-btn").addEventListener("click", () => setView("submit-form"));
    $("matrix-search").addEventListener("input", renderMasterMatrix);
    $("matrix-rm-filter").addEventListener("change", renderMasterMatrix);
    $("matrix-status-filter").addEventListener("change", renderMasterMatrix);
    $("matrix-missing-filter").addEventListener("change", renderMasterMatrix);
    $("matrix-export-csv").addEventListener("click", () => {
      const list = getFilteredMatrixBrokers();
      Exp.downloadCSV(
        `Broker_Matrix_${TD.todayISO()}.csv`,
        ["Sr.", "RM Name", "Broker Company", "Contact Person", "Contact Details", "A", "B", "C", "D", "E", "F", "Score", "Status", "Next Follow-up"],
        list.map((b, i) => {
          const sc = TD.getBrokerScore(b);
          return [
            i + 1, b.rmName, b.companyName, b.contactPerson, b.contactDetails,
            b.milestones.A.completed ? "✓" : "✗", b.milestones.B.completed ? "✓" : "✗",
            b.milestones.C.completed ? "✓" : "✗", b.milestones.D.completed ? "✓" : "✗",
            b.milestones.E.completed ? "✓" : "✗", b.milestones.F.completed ? "✓" : "✗",
            sc.scoreText, sc.status, b.nextFollowUpDate || ""
          ];
        })
      );
      showToast("Broker Matrix CSV exported!", "success");
    });

    // Attendance
    document.querySelectorAll("[data-att-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-att-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const isMatrix = btn.dataset.attTab === "matrix";
        $("att-panel-matrix").classList.toggle("hidden", !isMatrix);
        $("att-panel-register").classList.toggle("hidden", isMatrix);
      });
    });
    $("att-search").addEventListener("input", renderAttendanceView);
    $("att-rm-filter").addEventListener("change", renderAttendanceView);
    $("reg-search").addEventListener("input", renderAttendanceView);
    $("reg-rm-filter").addEventListener("change", renderAttendanceView);
    $("reg-ms-filter").addEventListener("change", renderAttendanceView);

    $("att-export-matrix-csv").addEventListener("click", () => {
      Exp.downloadCSV(
        `Attendance_Matrix_${TD.todayISO()}.csv`,
        ["RM Name", "Broker Company", "A Attendees", "B Attendees", "C Attendees", "D Attendees", "E Attendees", "F Attendees", "Total Attendance"],
        (Store.state.brokers || []).map((b) => [
          b.rmName, b.companyName,
          b.milestones.A.attendeeCount || 0, b.milestones.B.attendeeCount || 0,
          b.milestones.C.attendeeCount || 0, b.milestones.D.attendeeCount || 0,
          b.milestones.E.attendeeCount || 0, b.milestones.F.attendeeCount || 0,
          TD.getBrokerScore(b).totalAttendance
        ])
      );
      showToast("Attendance Matrix CSV exported!", "success");
    });

    $("att-export-register-csv").addEventListener("click", () => {
      const reg = TD.getAttendanceRegister(Store.state);
      Exp.downloadCSV(
        `Attendance_Register_${TD.todayISO()}.csv`,
        ["Date", "RM Name", "Broker Company", "Milestone", "Attendee Name", "Mobile Number", "Evidence"],
        reg.map((r) => [r.date, r.rmName, r.brokerCompany, r.milestoneCode, r.attendeeName, r.mobile, r.evidence])
      );
      showToast("Supporting Attendance Register CSV exported!", "success");
    });

    // Daily Reports
    $("dr-new-btn").addEventListener("click", () => {
      setView("submit-form");
      document.querySelector('[data-form-tab="daily"]').click();
    });
    $("dr-list-rm-filter").addEventListener("change", renderDailyReportsView);
    $("dr-list-date-filter").addEventListener("change", renderDailyReportsView);
    $("dr-list-clear-filter").addEventListener("click", () => {
      $("dr-list-rm-filter").value = "ALL";
      $("dr-list-date-filter").value = "";
      renderDailyReportsView();
    });
    $("dr-export-csv").addEventListener("click", () => {
      Exp.downloadCSV(
        `Daily_RM_Reports_${TD.todayISO()}.csv`,
        ["Date", "RM Name", "Total Channel Partners", "New Contacted", "A", "B", "C", "D", "E", "F", "Total Attendees", "6/6 Done", "Pending", "Remarks", "Signature"],
        (Store.state.dailyReports || []).map((d) => [
          d.date, d.rmName, d.totalChannelPartners || 0, d.newContacted || 0,
          (d.counts && d.counts.A) || 0, (d.counts && d.counts.B) || 0, (d.counts && d.counts.C) || 0,
          (d.counts && d.counts.D) || 0, (d.counts && d.counts.E) || 0, (d.counts && d.counts.F) || 0,
          d.totalAttendees || 0, d.fullyTrainedCount || 0, d.pendingCount || 0, d.remarks || "", d.signature || ""
        ])
      );
      showToast("Daily RM Reports CSV exported!", "success");
    });

    // VP Settings: RM Login Accounts & Credentials
    $("add-rm-account-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const rmName = $("new-rm-name").value.trim();
      const username = $("new-rm-username").value.trim().toLowerCase();
      const password = $("new-rm-password").value.trim();
      try {
        await Store.dispatch("CREATE_RM_USER", { rmName, username, password });
        $("new-rm-name").value = "";
        $("new-rm-username").value = "";
        $("new-rm-password").value = "";
        showToast(`Created RM login "${username}" for ${rmName}!`, "success");
        renderSettingsView();
        renderAllDropdowns();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("copy-rm-portal-btn").addEventListener("click", () => {
      copyText($("share-rm-portal-url").value, "Dedicated RM Portal Login link copied!");
    });
    $("copy-vp-portal-btn").addEventListener("click", () => {
      copyText($("share-vp-portal-url").value, "VP Sales Portal Login link copied!");
    });

    $("save-vp-creds-btn").addEventListener("click", async () => {
      const username = $("vp-new-username").value.trim().toLowerCase();
      const password = $("vp-new-password").value.trim();
      if (!username) return showToast("VP Username is required.", "error");
      if (password && password.length < 4) return showToast("New password must be at least 4 characters.", "error");
      try {
        await Store.dispatch("UPDATE_VP_CREDENTIALS", { username, password });
        $("vp-new-password").value = "";
        $("user-role-tag").textContent = `VP Executive • @${Store.session.user.username}`;
        showToast("VP credentials updated!", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("settings-export-excel").addEventListener("click", () => {
      Exp.exportFourSheetExcelWorkbook(Store.state);
      showToast("4-Sheet Excel Workbook downloaded!", "success");
    });
    $("settings-export-json").addEventListener("click", () => {
      Exp.exportJSONBackup(Store.state);
      showToast("Full JSON backup downloaded!", "success");
    });
    const recoverBtn = $("settings-recover-blob");
    if (recoverBtn) {
      recoverBtn.addEventListener("click", async () => {
        const orig = recoverBtn.textContent;
        recoverBtn.disabled = true;
        recoverBtn.textContent = "Recovering...";
        try {
          const before = (Store.state.brokers || []).length;
          await Store.dispatch("IMPORT_LEGACY_BLOBS", {});
          const after = (Store.state.brokers || []).length;
          showToast(
            after > before
              ? `Recovered ${after - before} broker(s) from old Vercel Blob into Supabase!`
              : "All recoverable Vercel Blob records are already in Supabase.",
            "success"
          );
          renderCurrentView();
        } catch (err) {
          showToast(err.message || "Recovery failed.", "error");
        } finally {
          recoverBtn.disabled = false;
          recoverBtn.textContent = orig;
        }
      });
    }
    $("settings-import-json").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(reader.result);
          await Store.dispatch("MERGE_IMPORT", { state: parsed });
          showToast("Team JSON data merged successfully!", "success");
          renderCurrentView();
        } catch (err) {
          showToast(err.message || "Invalid JSON file.", "error");
        }
        e.target.value = "";
      };
      reader.readAsText(file);
    });
    $("settings-load-sample").addEventListener("click", async () => {
      if (!confirm("Load sample demo broker records? Your RM & VP login accounts will be preserved.")) return;
      Store.saveSettings({ bannerDismissed: false });
      await Store.dispatch("REPLACE_ALL", { state: TD.createSampleState() });
      showToast("Demo sample data loaded!", "success");
      renderCurrentView();
    });
    $("settings-clear-all").addEventListener("click", async () => {
      if (!confirm("Clear ALL broker companies, attendance records, and daily reports? Your RM & VP login accounts will remain active.")) return;
      await Store.dispatch("REPLACE_ALL", { state: TD.createEmptyState(Store.state.rms) });
      showToast("All broker records cleared!", "success");
      renderCurrentView();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) pollLiveSync();
    });
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const p = (params.get("portal") || "").toLowerCase();
    if (p === "rm" || p === "vp") {
      lockedPortalParam = p;
      activeLoginPortal = p;
    } else if (params.get("mode") === "form") {
      lockedPortalParam = "rm";
      activeLoginPortal = "rm";
    }

    bindEvents();
    await Store.probeBackend();
    const restored = await Store.restoreSession();

    // If URL is locked to ?portal=rm and saved session was VP (or vice versa), show login
    if (restored && (!lockedPortalParam || Store.session.user.role === lockedPortalParam)) {
      enterAuthenticatedApp();
    } else {
      if (restored && lockedPortalParam && Store.session.user.role !== lockedPortalParam) {
        Store.logout();
      }
      renderAuthScreen();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
