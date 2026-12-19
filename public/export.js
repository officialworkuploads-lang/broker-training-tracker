/* =========================================================
   Broker Training Tracker — 4-Sheet Excel, CSV & JSON Export
   ========================================================= */

(function (global) {
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 150);
  }

  function csvCell(val) {
    const s = val == null ? "" : String(val);
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function downloadCSV(filename, headers, rows) {
    const lines = [headers.map(csvCell).join(",")];
    rows.forEach((r) => lines.push(r.map(csvCell).join(",")));
    // UTF-8 BOM ensures Excel renders ✓ and ✗ cleanly
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    downloadBlob(blob, filename);
  }

  function xmlEsc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function buildWorksheetXml(name, rows) {
    const safeName = name.replace(/[\\/*?:[\]]/g, "").slice(0, 31);
    let rowsXml = "";
    rows.forEach((row) => {
      const styleId = row._style || "";
      const cells = Array.isArray(row) ? row : row.cells;
      rowsXml += "<Row>";
      cells.forEach((cell) => {
        const isNum = typeof cell === "number" && !Number.isNaN(cell);
        const type = isNum ? "Number" : "String";
        const sAttr = styleId ? ` ss:StyleID="${styleId}"` : "";
        rowsXml += `<Cell${sAttr}><Data ss:Type="${type}">${xmlEsc(cell)}</Data></Cell>`;
      });
      rowsXml += "</Row>\n";
    });
    return `<Worksheet ss:Name="${xmlEsc(safeName)}"><Table>\n${rowsXml}</Table></Worksheet>\n`;
  }

  function exportFourSheetExcelWorkbook(state) {
    const TD = global.TrackerData;
    const metrics = TD.computeVPMetrics(state, "ALL");
    const register = TD.getAttendanceRegister(state);
    const stamp = TD.todayISO();

    // Sheet 1: Master Broker Database
    const s1Rows = [
      { _style: "Header", cells: ["Sr.", "RM Name", "Broker Company", "Contact Person", "Contact Details", "A (Current PPT)", "B (New PPT)", "C (Post-RERA)", "D (Islands Visit)", "E (Sec 129 Visit)", "F (Sec 150 Visit)", "Score", "Status", "Pending Milestones", "Next Follow-up Date", "Remarks"] }
    ];
    (state.brokers || []).forEach((b, i) => {
      const sc = TD.getBrokerScore(b);
      s1Rows.push([
        i + 1,
        b.rmName,
        b.companyName,
        b.contactPerson || "",
        b.contactDetails || "",
        b.milestones.A.completed ? "✓" : "✗",
        b.milestones.B.completed ? "✓" : "✗",
        b.milestones.C.completed ? "✓" : "✗",
        b.milestones.D.completed ? "✓" : "✗",
        b.milestones.E.completed ? "✓" : "✗",
        b.milestones.F.completed ? "✓" : "✗",
        sc.scoreText,
        sc.status,
        sc.pendingCodes.join(", ") || "None",
        b.nextFollowUpDate || "",
        b.remarks || ""
      ]);
    });

    // Sheet 2: Milestone Tracker & Attendance Matrix + Supporting Register
    const s2Rows = [
      { _style: "Section", cells: ["BROKER-COMPANY ATTENDANCE MATRIX (Milestone-wise Session Attendances)"] },
      { _style: "Header", cells: ["RM Name", "Broker Company", "A Attendees", "B Attendees", "C Attendees", "D Attendees", "E Attendees", "F Attendees", "Total Attendance", "A Date / Evidence", "B Date / Evidence", "C Date / Evidence", "D Date / Evidence", "E Date / Evidence", "F Date / Evidence"] }
    ];
    (state.brokers || []).forEach((b) => {
      const sc = TD.getBrokerScore(b);
      const fmtEv = (code) => {
        const m = b.milestones[code];
        return m && m.completed ? `${m.date} (${m.evidence || "Verified"})` : "Pending";
      };
      s2Rows.push([
        b.rmName,
        b.companyName,
        b.milestones.A.attendeeCount || 0,
        b.milestones.B.attendeeCount || 0,
        b.milestones.C.attendeeCount || 0,
        b.milestones.D.attendeeCount || 0,
        b.milestones.E.attendeeCount || 0,
        b.milestones.F.attendeeCount || 0,
        sc.totalAttendance,
        fmtEv("A"), fmtEv("B"), fmtEv("C"), fmtEv("D"), fmtEv("E"), fmtEv("F")
      ]);
    });
    s2Rows.push([]);
    s2Rows.push({ _style: "Section", cells: ["SUPPORTING ATTENDANCE REGISTER (Individual Attendees)"] });
    s2Rows.push({ _style: "Header", cells: ["Date", "RM Name", "Broker Company", "Milestone", "Attendee Name", "Mobile Number", "Evidence / Visit Log"] });
    register.forEach((r) => {
      s2Rows.push([r.date, r.rmName, r.brokerCompany, r.milestoneCode, r.attendeeName, r.mobile, r.evidence]);
    });

    // Sheet 3: RM Daily Reporting
    const s3Rows = [
      { _style: "Header", cells: ["Date", "RM Name", "Total Channel Partners", "New Contacted", "Milestone A", "Milestone B", "Milestone C", "Milestone D", "Milestone E", "Milestone F", "Total Attendees", "6/6 Completed", "Pending Count", "Pending Follow-ups", "RM Remarks", "RM Signature"] }
    ];
    (state.dailyReports || []).forEach((dr) => {
      const fuText = (dr.followUps || [])
        .map((f) => `${f.brokerCompany} [${f.pendingMilestones}] -> ${f.nextDate || "TBD"} (${f.remarks || ""})`)
        .join(" | ");
      s3Rows.push([
        dr.date,
        dr.rmName,
        Number(dr.totalChannelPartners) || 0,
        Number(dr.newContacted) || 0,
        Number(dr.counts && dr.counts.A) || 0,
        Number(dr.counts && dr.counts.B) || 0,
        Number(dr.counts && dr.counts.C) || 0,
        Number(dr.counts && dr.counts.D) || 0,
        Number(dr.counts && dr.counts.E) || 0,
        Number(dr.counts && dr.counts.F) || 0,
        Number(dr.totalAttendees) || 0,
        Number(dr.fullyTrainedCount) || 0,
        Number(dr.pendingCount) || 0,
        fuText,
        dr.remarks || "",
        dr.signature || ""
      ]);
    });

    // Sheet 4: VP Dashboard
    const s4Rows = [
      { _style: "Section", cells: ["VP SALES — MANAGEMENT DASHBOARD", `Generated: ${stamp}`] },
      { _style: "Header", cells: ["KPI", "Value", "Definition / Notes"] },
      ["Total Broker Companies Assigned", metrics.totalAssigned, "Count of companies allocated to all RMs"],
      ["Companies Initiated", metrics.initiated, "Companies with at least one milestone completed"],
      ["A – Training 1 (Current PPT)", metrics.milestoneCounts.A, "Companies completing Current PPT"],
      ["B – Training 2 (New PPT)", metrics.milestoneCounts.B, "Companies completing New PPT"],
      ["C – Training 3 (Post-RERA PPT)", metrics.milestoneCounts.C, "Companies completing Post-RERA PPT"],
      ["D – Islands & Trecento Visits", metrics.milestoneCounts.D, "Companies completing physical visit"],
      ["E – Sector 129 Visits", metrics.milestoneCounts.E, "Companies completing physical visit"],
      ["F – Sector 150 Visits", metrics.milestoneCounts.F, "Companies completing physical visit"],
      ["Fully Trained Companies (6/6)", metrics.fullyTrained, "All six milestones (A–F) completed"],
      ["Pending Companies (0–5/6)", metrics.pending, "Fewer than six milestones completed"],
      ["Training Completion %", `${metrics.completionPct}%`, "Fully trained / total assigned x 100"],
      ["Total Milestone Attendances", metrics.totalAttendance, "Sum of attendees across all milestones"],
      [],
      { _style: "Section", cells: ["RM-WISE CATEGORY ACHIEVEMENT & PERFORMANCE SCORECARD"] },
      { _style: "Header", cells: ["RM Name", "Companies Assigned", "Initiated", "A", "B", "C", "D", "E", "F", "Total Milestones Done", "Fully Trained (6/6)", "Pending", "Completion %", "Total Attendees"] }
    ];
    metrics.rmScorecards.forEach((rm) => {
      s4Rows.push([
        rm.rmName,
        rm.assigned,
        rm.initiated,
        rm.cats.A, rm.cats.B, rm.cats.C, rm.cats.D, rm.cats.E, rm.cats.F,
        `${rm.totalMilestonesDone}/${rm.maxSlots}`,
        rm.fullyTrained,
        rm.pending,
        `${rm.completionPct}%`,
        rm.totalAttendance
      ]);
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#1E40AF" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="Section">
      <Font ss:Bold="1" ss:Size="12" ss:Color="#0F172A"/>
      <Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  ${buildWorksheetXml("1. Master Broker Database", s1Rows)}
  ${buildWorksheetXml("2. Milestone & Attendance", s2Rows)}
  ${buildWorksheetXml("3. RM Daily Reporting", s3Rows)}
  ${buildWorksheetXml("4. VP Dashboard", s4Rows)}
</Workbook>`;

    const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" });
    downloadBlob(blob, `Broker_Training_Tracker_VP_Report_${stamp}.xls`);
  }

  function exportJSONBackup(state) {
    const stamp = global.TrackerData.todayISO();
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    downloadBlob(blob, `broker-training-backup-${stamp}.json`);
  }

  global.TrackerExport = {
    downloadCSV,
    exportFourSheetExcelWorkbook,
    exportJSONBackup
  };
})(window);
