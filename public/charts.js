/* =========================================================
   Broker Training Tracker — Lightweight SVG Charts & Heatmap
   ========================================================= */

(function (global) {
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderRMCompletionChart(container, rmScorecards) {
    if (!container) return;
    if (!rmScorecards || rmScorecards.length === 0) {
      container.innerHTML = `<div class="chart-empty">No RM data available yet.</div>`;
      return;
    }

    const rowH = 44;
    const padTop = 18;
    const padBottom = 34;
    const labelW = 110;
    const rightPad = 92;
    const width = 520;
    const barMaxW = width - labelW - rightPad;
    const height = padTop + rmScorecards.length * rowH + padBottom;
    const maxAssigned = Math.max(1, ...rmScorecards.map((r) => r.assigned));

    let rowsSvg = "";
    rmScorecards.forEach((rm, idx) => {
      const y = padTop + idx * rowH;
      const totalW = rm.assigned > 0 ? Math.max(4, (rm.assigned / maxAssigned) * barMaxW) : 0;
      const doneW = rm.assigned > 0 ? (rm.fullyTrained / maxAssigned) * barMaxW : 0;
      const pendW = Math.max(0, totalW - doneW);
      const pctColor = rm.completionPct >= 75 ? "#047857" : rm.completionPct >= 40 ? "#b45309" : "#be123c";

      rowsSvg += `
        <g transform="translate(0, ${y})">
          <text x="${labelW - 10}" y="19" text-anchor="end" font-size="12.5" font-weight="700" fill="#0f172a">${esc(rm.rmName)}</text>
          <rect x="${labelW}" y="5" width="${barMaxW}" height="22" rx="6" fill="#f1f5f9"></rect>
          ${doneW > 0 ? `<rect x="${labelW}" y="5" width="${doneW}" height="22" rx="6" fill="#10b981"><title>${esc(rm.rmName)}: ${rm.fullyTrained} Fully Trained (6/6)</title></rect>` : ""}
          ${pendW > 0 ? `<rect x="${labelW + doneW}" y="5" width="${pendW}" height="22" rx="${doneW > 0 ? 0 : 6}" fill="#f59e0b" opacity="0.82"><title>${esc(rm.rmName)}: ${rm.pending} Pending (0–5/6)</title></rect>` : ""}
          <text x="${labelW + barMaxW + 10}" y="16" font-size="12.5" font-weight="800" fill="${pctColor}">${rm.completionPct}%</text>
          <text x="${labelW + barMaxW + 10}" y="29" font-size="10.5" fill="#64748b">${rm.fullyTrained}/${rm.assigned} done</text>
        </g>
      `;
    });

    const legendY = height - 12;
    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" style="max-width:${width}px; height:auto; display:block;">
        ${rowsSvg}
        <g transform="translate(${labelW}, ${legendY})">
          <rect x="0" y="-9" width="10" height="10" rx="2" fill="#10b981"></rect>
          <text x="15" y="0" font-size="11" fill="#475569">Fully Trained (6/6)</text>
          <rect x="135" y="-9" width="10" height="10" rx="2" fill="#f59e0b" opacity="0.85"></rect>
          <text x="150" y="0" font-size="11" fill="#475569">Pending (0–5/6)</text>
        </g>
      </svg>
    `;
  }

  function renderMilestoneFunnelChart(container, milestoneCounts, totalAssigned) {
    if (!container) return;
    const milestones = global.TrackerData.MILESTONES;
    if (totalAssigned === 0) {
      container.innerHTML = `<div class="chart-empty">Add broker companies to see Milestone A–F funnel.</div>`;
      return;
    }

    const rowH = 38;
    const padTop = 10;
    const padBottom = 14;
    const labelW = 158;
    const rightPad = 82;
    const width = 540;
    const barMaxW = width - labelW - rightPad;
    const height = padTop + milestones.length * rowH + padBottom;

    let svgRows = "";
    milestones.forEach((ms, i) => {
      const count = milestoneCounts[ms.code] || 0;
      const pct = totalAssigned > 0 ? Math.round((count / totalAssigned) * 100) : 0;
      const barW = totalAssigned > 0 ? Math.max(count > 0 ? 6 : 0, (count / totalAssigned) * barMaxW) : 0;
      const y = padTop + i * rowH;

      svgRows += `
        <g transform="translate(0, ${y})">
          <rect x="0" y="5" width="22" height="22" rx="5" fill="${ms.color}"></rect>
          <text x="11" y="20" text-anchor="middle" font-size="11.5" font-weight="800" fill="#fff">${ms.code}</text>
          <text x="30" y="20" font-size="12" font-weight="600" fill="#1e293b">${esc(ms.shortTitle)}</text>
          <rect x="${labelW}" y="6" width="${barMaxW}" height="20" rx="6" fill="#f1f5f9"></rect>
          <rect x="${labelW}" y="6" width="${barW}" height="20" rx="6" fill="${ms.color}" opacity="0.9">
            <title>${esc(ms.title)}: ${count}/${totalAssigned} companies (${pct}%)</title>
          </rect>
          <text x="${labelW + barMaxW + 8}" y="20" font-size="12" font-weight="700" fill="#0f172a">${count}/${totalAssigned} (${pct}%)</text>
        </g>
      `;
    });

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" style="max-width:${width}px; height:auto; display:block;">
        ${svgRows}
      </svg>
    `;
  }

  function heatColor(pct) {
    if (pct === 0) return { bg: "#f8fafc", fg: "#94a3b8" };
    if (pct < 35) return { bg: "#fee2e2", fg: "#991b1b" };
    if (pct < 65) return { bg: "#fef3c7", fg: "#92400e" };
    if (pct < 90) return { bg: "#dbeafe", fg: "#1e40af" };
    return { bg: "#d1fae5", fg: "#065f46" };
  }

  function renderRMHeatmap(container, rmScorecards) {
    if (!container) return;
    if (!rmScorecards || rmScorecards.length === 0) {
      container.innerHTML = `<div class="chart-empty">No RM data to compare yet.</div>`;
      return;
    }

    const milestones = global.TrackerData.MILESTONES;
    const headCells = milestones
      .map((m) => `<th title="${esc(m.title)}">${m.code}<br><span style="font-weight:500;font-size:10px;color:#64748b;">${esc(m.shortTitle.split(" ")[0])}</span></th>`)
      .join("");

    const rows = rmScorecards
      .map((rm) => {
        const cells = milestones
          .map((m) => {
            const c = rm.cats[m.code] || 0;
            const pct = rm.assigned > 0 ? Math.round((c / rm.assigned) * 100) : 0;
            const col = heatColor(pct);
            return `<td class="heatmap-cell" style="background:${col.bg}; color:${col.fg};" title="${esc(rm.rmName)} — ${esc(m.title)}: ${c}/${rm.assigned} (${pct}%)">${pct}%<div style="font-size:10px;font-weight:600;opacity:0.85;">${c}/${rm.assigned}</div></td>`;
          })
          .join("");
        return `<tr><td style="font-weight:700;padding:6px 8px;white-space:nowrap;">${esc(rm.rmName)}</td>${cells}</tr>`;
      })
      .join("");

    container.innerHTML = `
      <table class="heatmap-table">
        <thead><tr><th>RM</th>${headCells}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  global.TrackerCharts = {
    renderRMCompletionChart,
    renderMilestoneFunnelChart,
    renderRMHeatmap
  };
})(window);
