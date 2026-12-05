/* =========================================================
   Broker Training & Project Familiarisation Tracker — Data & Rules Engine
   ========================================================= */

(function (global) {
  const MILESTONES = [
    {
      code: "A",
      shortTitle: "Current PPT",
      title: "Training 1 – Current PPT",
      type: "Presentation",
      color: "#2563eb",
      evidence: "Current project presentation delivered; attendance recorded."
    },
    {
      code: "B",
      shortTitle: "New PPT",
      title: "Training 2 – New PPT",
      type: "Presentation",
      color: "#4f46e5",
      evidence: "New presentation (shared in the previous day's session) delivered; attendance recorded."
    },
    {
      code: "C",
      shortTitle: "Post-RERA PPT",
      title: "Training 3 – Post-RERA PPT",
      type: "Presentation",
      color: "#7c3aed",
      evidence: "Post-RERA presentation delivered; attendance recorded."
    },
    {
      code: "D",
      shortTitle: "Islands & Trecento",
      title: "Visit – The Islands & Trecento",
      type: "Site Visit",
      color: "#0891b2",
      evidence: "Physical visit completed and visit date recorded."
    },
    {
      code: "E",
      shortTitle: "Sec 129 Centre",
      title: "Visit – Sector 129 Sales Experience Centre",
      type: "Site Visit",
      color: "#059669",
      evidence: "Physical visit completed and visit date recorded."
    },
    {
      code: "F",
      shortTitle: "Sec 150 Office",
      title: "Visit – Sector 150 Sales Office",
      type: "Site Visit",
      color: "#d97706",
      evidence: "Physical visit completed and visit date recorded."
    }
  ];

  const MILESTONE_CODES = MILESTONES.map((m) => m.code);
  const STORAGE_KEY = "broker_training_tracker_v1";
  const SETTINGS_KEY = "broker_training_tracker_settings_v1";

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function emptyMilestones() {
    const obj = {};
    MILESTONE_CODES.forEach((c) => {
      obj[c] = {
        completed: false,
        date: "",
        attendeeCount: 0,
        evidence: "",
        remarks: "",
        sessions: []
      };
    });
    return obj;
  }

  function normalizeBroker(raw) {
    const milestones = emptyMilestones();
    MILESTONE_CODES.forEach((c) => {
      const src = raw.milestones && raw.milestones[c] ? raw.milestones[c] : {};
      const sessions = Array.isArray(src.sessions) ? src.sessions : [];
      const count = Number(src.attendeeCount) || 0;
      const completed = Boolean(src.completed) && Boolean(src.date) && count > 0;
      milestones[c] = {
        completed,
        date: src.date || "",
        attendeeCount: count,
        evidence: src.evidence || "",
        remarks: src.remarks || "",
        sessions
      };
    });
    return {
      id: raw.id || uid("brk"),
      rmName: (raw.rmName || "").trim(),
      companyName: (raw.companyName || "").trim(),
      contactPerson: (raw.contactPerson || "").trim(),
      contactDetails: (raw.contactDetails || "").trim(),
      nextFollowUpDate: raw.nextFollowUpDate || "",
      remarks: raw.remarks || "",
      milestones,
      reassignmentLog: Array.isArray(raw.reassignmentLog) ? raw.reassignmentLog : [],
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || new Date().toISOString()
    };
  }

  function createSampleState() {
    const d = (offsetDays) => {
      const dt = new Date();
      dt.setDate(dt.getDate() - offsetDays);
      return dt.toISOString().slice(0, 10);
    };

    function mkSession(date, count, evidence, attendees, remarks) {
      return {
        id: uid("ses"),
        date,
        count,
        evidence,
        remarks: remarks || "",
        attendees: (attendees || []).map((a) => ({
          name: a[0],
          mobile: a[1]
        }))
      };
    }

    function mkBroker(id, rmName, companyName, contactPerson, contactDetails, msSpec, nextFollowUpDate, remarks) {
      const ms = emptyMilestones();
      Object.keys(msSpec || {}).forEach((code) => {
        const spec = msSpec[code];
        const session = mkSession(spec.date, spec.count, spec.evidence, spec.attendees, spec.remarks);
        ms[code] = {
          completed: true,
          date: spec.date,
          attendeeCount: spec.count,
          evidence: spec.evidence,
          remarks: spec.remarks || "",
          sessions: [session]
        };
      });
      return normalizeBroker({
        id,
        rmName,
        companyName,
        contactPerson,
        contactDetails,
        nextFollowUpDate: nextFollowUpDate || "",
        remarks: remarks || "",
        milestones: ms
      });
    }

    const brokers = [
      // Exact sample row 1 from spec: RM 1 | ABC Realty | 6/6 Complete | Attendees: 5,5,4,3,3,3 = 23
      mkBroker("brk_abc", "RM 1", "ABC Realty", "Rohan Malhotra", "9811045210", {
        A: { date: d(10), count: 5, evidence: "Signed Attendance Sheet #A-101", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"], ["Karan Verma", "9811045212"]] },
        B: { date: d(9), count: 5, evidence: "Signed Attendance Sheet #B-104", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"], ["Deepak Saini", "9811045213"]] },
        C: { date: d(7), count: 4, evidence: "Post-RERA Sheet #C-109", attendees: [["Rohan Malhotra", "9811045210"], ["Karan Verma", "9811045212"]] },
        D: { date: d(5), count: 3, evidence: "Islands & Trecento Visit Log #D-22", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"], ["Karan Verma", "9811045212"]] },
        E: { date: d(3), count: 3, evidence: "Sec 129 SEC Register #E-31", attendees: [["Rohan Malhotra", "9811045210"], ["Deepak Saini", "9811045213"]] },
        F: { date: d(1), count: 3, evidence: "Sec 150 Office Visit Log #F-19", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"]] }
      }, "", "All 6 milestones verified & signed"),

      // Exact sample row 2 from spec: RM 1 | XYZ Estate | 3/6 Pending | Attendees: 3,3,2,0,0,0 = 8
      mkBroker("brk_xyz", "RM 1", "XYZ Estate", "Suresh Gupta", "9871234001", {
        A: { date: d(8), count: 3, evidence: "Attendance Sheet #A-108", attendees: [["Suresh Gupta", "9871234001"], ["Pooja Mehta", "9871234002"]] },
        B: { date: d(6), count: 3, evidence: "Attendance Sheet #B-112", attendees: [["Suresh Gupta", "9871234001"], ["Amit Tyagi", "9871234003"]] },
        C: { date: d(4), count: 2, evidence: "Post-RERA Sheet #C-118", attendees: [["Suresh Gupta", "9871234001"], ["Pooja Mehta", "9871234002"]] }
      }, d(-2), "Site visits D, E, F scheduled this week"),

      // Additional RM 1 broker (5/6 - close to completion)
      mkBroker("brk_crest", "RM 1", "Crestline Homes", "Ankit Sharma", "9818877601", {
        A: { date: d(9), count: 4, evidence: "Attendance Sheet #A-105", attendees: [["Ankit Sharma", "9818877601"], ["Meera Nair", "9818877602"]] },
        B: { date: d(8), count: 4, evidence: "Attendance Sheet #B-107", attendees: [["Ankit Sharma", "9818877601"]] },
        C: { date: d(6), count: 3, evidence: "Post-RERA Sheet #C-114", attendees: [["Ankit Sharma", "9818877601"], ["Meera Nair", "9818877602"]] },
        D: { date: d(4), count: 2, evidence: "Islands Visit Log #D-27", attendees: [["Ankit Sharma", "9818877601"]] },
        E: { date: d(2), count: 3, evidence: "Sec 129 Visit Log #E-35", attendees: [["Ankit Sharma", "9818877601"], ["Meera Nair", "9818877602"]] }
      }, d(-1), "Only Sector 150 visit (F) remaining"),

      // Exact sample row 3 from spec: RM 2 | Prime Realty | 3/6 Pending | Attendees: 4,4,0,0,4,0 = 12
      mkBroker("brk_prime", "RM 2", "Prime Realty", "Vikram Kapoor", "9910022301", {
        A: { date: d(7), count: 4, evidence: "Attendance Sheet #A-201", attendees: [["Vikram Kapoor", "9910022301"], ["Ritika Arora", "9910022302"]] },
        B: { date: d(5), count: 4, evidence: "Attendance Sheet #B-205", attendees: [["Vikram Kapoor", "9910022301"], ["Ritika Arora", "9910022302"]] },
        E: { date: d(2), count: 4, evidence: "Sec 129 Experience Centre Log #E-40", attendees: [["Vikram Kapoor", "9910022301"], ["Sahil Khanna", "9910022303"]] }
      }, d(-1), "Post-RERA PPT & Islands visit pending"),

      // Additional RM 2 broker (6/6 Complete)
      mkBroker("brk_urban", "RM 2", "Urban Edge Advisors", "Priya Deshmukh", "9820111200", {
        A: { date: d(12), count: 6, evidence: "Attendance Sheet #A-190", attendees: [["Priya Deshmukh", "9820111200"], ["Nikhil Rao", "9820111201"]] },
        B: { date: d(11), count: 5, evidence: "Attendance Sheet #B-194", attendees: [["Priya Deshmukh", "9820111200"]] },
        C: { date: d(9), count: 5, evidence: "Post-RERA Sheet #C-199", attendees: [["Priya Deshmukh", "9820111200"], ["Nikhil Rao", "9820111201"]] },
        D: { date: d(6), count: 4, evidence: "Islands & Trecento Log #D-18", attendees: [["Priya Deshmukh", "9820111200"]] },
        E: { date: d(4), count: 4, evidence: "Sec 129 Log #E-29", attendees: [["Priya Deshmukh", "9820111200"], ["Nikhil Rao", "9820111201"]] },
        F: { date: d(2), count: 3, evidence: "Sec 150 Log #F-14", attendees: [["Priya Deshmukh", "9820111200"]] }
      }, "", "Fully Trained & certified"),

      // Additional RM 2 broker (6/6 Complete)
      mkBroker("brk_zenith", "RM 2", "Zenith Spaces", "Manish Tiwari", "9810998800", {
        A: { date: d(11), count: 3, evidence: "Attendance Sheet #A-195", attendees: [["Manish Tiwari", "9810998800"]] },
        B: { date: d(10), count: 3, evidence: "Attendance Sheet #B-198", attendees: [["Manish Tiwari", "9810998800"]] },
        C: { date: d(8), count: 3, evidence: "Post-RERA Sheet #C-202", attendees: [["Manish Tiwari", "9810998800"]] },
        D: { date: d(5), count: 2, evidence: "Islands Visit Log #D-24", attendees: [["Manish Tiwari", "9810998800"]] },
        E: { date: d(3), count: 2, evidence: "Sec 129 Visit Log #E-33", attendees: [["Manish Tiwari", "9810998800"]] },
        F: { date: d(1), count: 2, evidence: "Sec 150 Visit Log #F-21", attendees: [["Manish Tiwari", "9810998800"]] }
      }, "", "All milestones completed"),

      // RM 3 broker 1 (6/6 Complete)
      mkBroker("brk_aura", "RM 3", "Aura Property Consultants", "Kavita Bansal", "9999112233", {
        A: { date: d(10), count: 4, evidence: "Attendance Sheet #A-301", attendees: [["Kavita Bansal", "9999112233"], ["Tarun Joshi", "9999112234"]] },
        B: { date: d(8), count: 4, evidence: "Attendance Sheet #B-304", attendees: [["Kavita Bansal", "9999112233"]] },
        C: { date: d(6), count: 3, evidence: "Post-RERA Sheet #C-309", attendees: [["Kavita Bansal", "9999112233"], ["Tarun Joshi", "9999112234"]] },
        D: { date: d(4), count: 3, evidence: "Islands Visit Log #D-30", attendees: [["Kavita Bansal", "9999112233"]] },
        E: { date: d(2), count: 3, evidence: "Sec 129 Visit Log #E-42", attendees: [["Kavita Bansal", "9999112233"]] },
        F: { date: d(0), count: 2, evidence: "Sec 150 Visit Log #F-25", attendees: [["Kavita Bansal", "9999112233"], ["Tarun Joshi", "9999112234"]] }
      }, "", "Completed F today"),

      // RM 3 broker 2 (2/6 Pending)
      mkBroker("brk_metro", "RM 3", "Metro Square Realty", "Rajiv Nanda", "9811223344", {
        A: { date: d(5), count: 3, evidence: "Attendance Sheet #A-310", attendees: [["Rajiv Nanda", "9811223344"]] },
        B: { date: d(3), count: 2, evidence: "Attendance Sheet #B-315", attendees: [["Rajiv Nanda", "9811223344"]] }
      }, d(-2), "Post-RERA session scheduled"),

      // RM 3 broker 3 (0/6 Not started yet - assigned)
      mkBroker("brk_pinnacle", "RM 3", "Pinnacle Estates", "Alok Singh", "9811556677", {}, d(-3), "Initial orientation call completed; Training 1 scheduled")
    ];

    const dailyReports = [
      {
        id: "dr_sample_1",
        date: d(1),
        rmName: "RM 1",
        newContacted: 2,
        counts: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 1 },
        totalAttendees: 3,
        fullyTrainedCount: 1,
        pendingCount: 2,
        followUps: [
          { brokerCompany: "XYZ Estate", pendingMilestones: "D, E, F", nextDate: d(-2), remarks: "Site visit bus confirmed" },
          { brokerCompany: "Crestline Homes", pendingMilestones: "F", nextDate: d(-1), remarks: "Sec 150 office visit at 11 AM" }
        ],
        remarks: "ABC Realty achieved 6/6 Fully Trained status.",
        signature: "RM 1",
        createdAt: new Date().toISOString()
      },
      {
        id: "dr_sample_2",
        date: d(0),
        rmName: "RM 3",
        newContacted: 1,
        counts: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 1 },
        totalAttendees: 2,
        fullyTrainedCount: 1,
        pendingCount: 2,
        followUps: [
          { brokerCompany: "Metro Square Realty", pendingMilestones: "C, D, E, F", nextDate: d(-2), remarks: "Post-RERA deck booked" },
          { brokerCompany: "Pinnacle Estates", pendingMilestones: "A, B, C, D, E, F", nextDate: d(-3), remarks: "Kickoff session planned" }
        ],
        remarks: "Aura Property Consultants finished final Sec 150 visit.",
        signature: "RM 3",
        createdAt: new Date().toISOString()
      }
    ];

    return {
      isSample: true,
      rms: ["RM 1", "RM 2", "RM 3"],
      brokers,
      dailyReports,
      updatedAt: new Date().toISOString()
    };
  }

  function createEmptyState(keepRms) {
    return {
      isSample: false,
      rms: Array.isArray(keepRms) && keepRms.length ? keepRms : ["RM 1", "RM 2", "RM 3"],
      brokers: [],
      dailyReports: [],
      updatedAt: new Date().toISOString()
    };
  }

  /* ---------- Metrics & Rules Calculations ---------- */
  function getBrokerScore(broker) {
    let count = 0;
    let totalAttendance = 0;
    const pendingCodes = [];
    const uniqueSet = new Set();

    MILESTONE_CODES.forEach((code) => {
      const m = broker.milestones && broker.milestones[code];
      if (m && m.completed) {
        count += 1;
      } else {
        pendingCodes.push(code);
      }
      if (m) {
        totalAttendance += Number(m.attendeeCount) || 0;
        (m.sessions || []).forEach((s) => {
          (s.attendees || []).forEach((a) => {
            const key = ((a.mobile || "").replace(/\D/g, "") || (a.name || "").trim().toLowerCase());
            if (key) uniqueSet.add(key);
          });
        });
      }
    });

    const isComplete = count === 6;
    return {
      count,
      scoreText: `${count}/6`,
      isComplete,
      status: isComplete ? "FULLY TRAINED" : "PENDING",
      pendingCodes,
      totalAttendance,
      uniquePeopleCount: uniqueSet.size
    };
  }

  function getAttendanceRegister(state) {
    const rows = [];
    (state.brokers || []).forEach((broker) => {
      MILESTONE_CODES.forEach((code) => {
        const m = broker.milestones[code];
        if (!m) return;
        (m.sessions || []).forEach((ses) => {
          if (ses.attendees && ses.attendees.length > 0) {
            ses.attendees.forEach((att) => {
              rows.push({
                date: ses.date || m.date,
                rmName: broker.rmName,
                brokerCompany: broker.companyName,
                milestoneCode: code,
                attendeeName: att.name || "(Unnamed)",
                mobile: att.mobile || "—",
                evidence: ses.evidence || m.evidence || "—"
              });
            });
          } else if (ses.count > 0) {
            rows.push({
              date: ses.date || m.date,
              rmName: broker.rmName,
              brokerCompany: broker.companyName,
              milestoneCode: code,
              attendeeName: `${ses.count} attendee(s) (names not itemized)`,
              mobile: "—",
              evidence: ses.evidence || m.evidence || "—"
            });
          }
        });
      });
    });
    rows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    return rows;
  }

  function computeVPMetrics(state, rmFilter) {
    const allBrokers = state.brokers || [];
    const brokers = rmFilter && rmFilter !== "ALL"
      ? allBrokers.filter((b) => b.rmName === rmFilter)
      : allBrokers;

    const totalAssigned = brokers.length;
    let initiated = 0;
    let fullyTrained = 0;
    let pending = 0;
    let totalAttendance = 0;
    const milestoneCounts = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };

    brokers.forEach((b) => {
      const sc = getBrokerScore(b);
      if (sc.count > 0) initiated += 1;
      if (sc.isComplete) fullyTrained += 1;
      else pending += 1;
      totalAttendance += sc.totalAttendance;
      MILESTONE_CODES.forEach((c) => {
        if (b.milestones[c] && b.milestones[c].completed) milestoneCounts[c] += 1;
      });
    });

    const completionPct = totalAssigned > 0 ? Math.round((fullyTrained / totalAssigned) * 100) : 0;

    // Build RM list (union of configured RMs + any RMs present in broker records)
    const rmSet = new Set(state.rms || []);
    allBrokers.forEach((b) => { if (b.rmName) rmSet.add(b.rmName); });
    const rmNames = Array.from(rmSet).filter((name) => !rmFilter || rmFilter === "ALL" || name === rmFilter);

    const rmScorecards = rmNames.map((rmName) => {
      const rmBrokers = allBrokers.filter((b) => b.rmName === rmName);
      const assigned = rmBrokers.length;
      let rmInitiated = 0;
      let rmFullyTrained = 0;
      let rmPending = 0;
      let rmAttendance = 0;
      let totalMilestonesDone = 0;
      const cats = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };

      rmBrokers.forEach((b) => {
        const sc = getBrokerScore(b);
        if (sc.count > 0) rmInitiated += 1;
        if (sc.isComplete) rmFullyTrained += 1;
        else rmPending += 1;
        rmAttendance += sc.totalAttendance;
        totalMilestonesDone += sc.count;
        MILESTONE_CODES.forEach((c) => {
          if (b.milestones[c] && b.milestones[c].completed) cats[c] += 1;
        });
      });

      const pct = assigned > 0 ? Math.round((rmFullyTrained / assigned) * 100) : 0;
      const maxSlots = assigned * 6;
      const categoriesActive = MILESTONE_CODES.filter((c) => cats[c] > 0).length;

      return {
        rmName,
        assigned,
        initiated: rmInitiated,
        cats,
        totalMilestonesDone,
        maxSlots,
        categoriesActive,
        fullyTrained: rmFullyTrained,
        pending: rmPending,
        completionPct: pct,
        totalAttendance: rmAttendance
      };
    });

    return {
      totalAssigned,
      initiated,
      fullyTrained,
      pending,
      completionPct,
      totalAttendance,
      milestoneCounts,
      rmScorecards
    };
  }

  /* ---------- Storage & Cloud Sync Adapter ---------- */
  const TrackerStore = {
    mode: "local", // "api" | "gas" | "local"
    state: null,
    settings: {
      vpPin: "",
      gasUrl: "",
      bannerDismissed: false
    },

    loadSettings() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw) {
          this.settings = Object.assign(this.settings, JSON.parse(raw));
        }
      } catch (e) { /* ignore */ }
      return this.settings;
    },

    saveSettings(patch) {
      this.settings = Object.assign(this.settings, patch);
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
      } catch (e) { /* ignore */ }
    },

    saveLocalCache(state) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (e) { /* ignore */ }
    },

    loadLocalCache() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return this.sanitizeState(parsed);
        }
      } catch (e) { /* ignore */ }
      return null;
    },

    sanitizeState(data) {
      if (!data || typeof data !== "object") return createSampleState();
      const brokers = Array.isArray(data.brokers) ? data.brokers.map(normalizeBroker) : [];
      const dailyReports = Array.isArray(data.dailyReports) ? data.dailyReports : [];
      const rms = Array.isArray(data.rms) && data.rms.length ? data.rms : ["RM 1", "RM 2", "RM 3"];
      return {
        isSample: Boolean(data.isSample),
        rms,
        brokers,
        dailyReports,
        updatedAt: data.updatedAt || new Date().toISOString()
      };
    },

    async init() {
      this.loadSettings();

      // 1. Try native /api/tracker (works on Netlify Functions & local Python server)
      if (window.location.protocol === "http:" || window.location.protocol === "https:") {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 2200);
          const res = await fetch("/api/tracker", {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: ctrl.signal
          });
          clearTimeout(timer);
          if (res.ok) {
            const payload = await res.json();
            this.mode = "api";
            if (payload && payload.initialized) {
              this.state = this.sanitizeState(payload.state);
            } else {
              // First-ever load on fresh server: seed sample state once
              this.state = createSampleState();
              await this.dispatch("REPLACE_ALL", { state: this.state });
            }
            this.saveLocalCache(this.state);
            return this.state;
          }
        } catch (e) {
          // No /api/tracker available, fall through
        }
      }

      // 2. Try Google Apps Script URL if configured
      if (this.settings.gasUrl) {
        try {
          const res = await fetch(this.settings.gasUrl);
          if (res.ok) {
            const payload = await res.json();
            this.mode = "gas";
            this.state = this.sanitizeState(payload);
            this.saveLocalCache(this.state);
            return this.state;
          }
        } catch (e) {
          // Fall back to local cache
        }
      }

      // 3. Fallback to Local Browser Storage
      this.mode = "local";
      const cached = this.loadLocalCache();
      if (cached) {
        this.state = cached;
      } else {
        this.state = createSampleState();
        this.saveLocalCache(this.state);
      }
      return this.state;
    },

    async refresh() {
      if (this.mode === "api") {
        const res = await fetch("/api/tracker", { headers: { Accept: "application/json" } });
        if (res.ok) {
          const payload = await res.json();
          if (payload && payload.state) {
            this.state = this.sanitizeState(payload.state);
            this.saveLocalCache(this.state);
          }
        }
      } else if (this.mode === "gas" && this.settings.gasUrl) {
        const res = await fetch(this.settings.gasUrl);
        if (res.ok) {
          const payload = await res.json();
          this.state = this.sanitizeState(payload);
          this.saveLocalCache(this.state);
        }
      }
      return this.state;
    },

    applyActionLocally(state, type, payload) {
      const next = JSON.parse(JSON.stringify(state));
      next.updatedAt = new Date().toISOString();

      if (type === "REPLACE_ALL") {
        return this.sanitizeState(payload.state);
      }

      if (type === "UPSERT_BROKER") {
        const b = normalizeBroker(payload.broker);
        const idx = next.brokers.findIndex((x) => x.id === b.id);
        if (idx >= 0) next.brokers[idx] = b;
        else next.brokers.push(b);
        if (b.rmName && !next.rms.includes(b.rmName)) next.rms.push(b.rmName);
        next.isSample = false;
        return next;
      }

      if (type === "BULK_ADD_BROKERS") {
        (payload.brokers || []).forEach((raw) => {
          const b = normalizeBroker(raw);
          const dup = next.brokers.find(
            (x) => x.companyName.toLowerCase() === b.companyName.toLowerCase() && x.rmName === b.rmName
          );
          if (!dup) next.brokers.push(b);
          if (b.rmName && !next.rms.includes(b.rmName)) next.rms.push(b.rmName);
        });
        next.isSample = false;
        return next;
      }

      if (type === "LOG_MILESTONE") {
        const { brokerId, code, session, nextFollowUpDate, brokerRemarks } = payload;
        const broker = next.brokers.find((x) => x.id === brokerId);
        if (!broker) return next;
        const ms = broker.milestones[code] || { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
        ms.sessions = Array.isArray(ms.sessions) ? ms.sessions : [];
        ms.sessions.push(session);
        ms.completed = true;
        ms.date = session.date;
        ms.evidence = session.evidence;
        ms.remarks = session.remarks || ms.remarks;
        ms.attendeeCount = ms.sessions.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
        broker.milestones[code] = ms;
        if (nextFollowUpDate) broker.nextFollowUpDate = nextFollowUpDate;
        if (brokerRemarks) broker.remarks = brokerRemarks;
        broker.updatedAt = new Date().toISOString();
        next.isSample = false;
        return next;
      }

      if (type === "REASSIGN_BROKER") {
        const { brokerId, newRm, approvedBy, reason } = payload;
        const broker = next.brokers.find((x) => x.id === brokerId);
        if (!broker) return next;
        const prevRm = broker.rmName;
        broker.rmName = newRm;
        broker.reassignmentLog = broker.reassignmentLog || [];
        broker.reassignmentLog.push({
          date: todayISO(),
          from: prevRm,
          to: newRm,
          approvedBy,
          reason
        });
        broker.updatedAt = new Date().toISOString();
        if (newRm && !next.rms.includes(newRm)) next.rms.push(newRm);
        next.isSample = false;
        return next;
      }

      if (type === "DELETE_BROKER") {
        next.brokers = next.brokers.filter((x) => x.id !== payload.brokerId);
        return next;
      }

      if (type === "SUBMIT_DAILY") {
        const report = Object.assign({ id: uid("dr"), createdAt: new Date().toISOString() }, payload.report);
        next.dailyReports.unshift(report);
        // Also update nextFollowUpDate on matching brokers if provided
        (report.followUps || []).forEach((fu) => {
          if (fu.brokerCompany && fu.nextDate) {
            const match = next.brokers.find(
              (b) => b.rmName === report.rmName && b.companyName.toLowerCase() === fu.brokerCompany.toLowerCase()
            );
            if (match) {
              match.nextFollowUpDate = fu.nextDate;
              if (fu.remarks) match.remarks = fu.remarks;
            }
          }
        });
        next.isSample = false;
        return next;
      }

      if (type === "UPDATE_RMS") {
        next.rms = payload.rms;
        return next;
      }

      if (type === "MERGE_IMPORT") {
        const incoming = this.sanitizeState(payload.state);
        incoming.rms.forEach((rm) => { if (!next.rms.includes(rm)) next.rms.push(rm); });
        incoming.brokers.forEach((inc) => {
          const existing = next.brokers.find(
            (b) => b.id === inc.id || (b.companyName.toLowerCase() === inc.companyName.toLowerCase() && b.rmName === inc.rmName)
          );
          if (!existing) {
            next.brokers.push(inc);
          } else {
            // Merge milestones: keep completed ones and newer sessions
            MILESTONE_CODES.forEach((c) => {
              const incMs = inc.milestones[c];
              const curMs = existing.milestones[c];
              if (incMs && incMs.completed && (!curMs || !curMs.completed)) {
                existing.milestones[c] = incMs;
              } else if (incMs && incMs.completed && curMs && curMs.completed) {
                const knownIds = new Set((curMs.sessions || []).map((s) => s.id));
                (incMs.sessions || []).forEach((s) => {
                  if (!knownIds.has(s.id)) curMs.sessions.push(s);
                });
                curMs.attendeeCount = curMs.sessions.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
              }
            });
            if (inc.nextFollowUpDate) existing.nextFollowUpDate = inc.nextFollowUpDate;
          }
        });
        const existingDrIds = new Set(next.dailyReports.map((d) => d.id));
        incoming.dailyReports.forEach((d) => {
          if (!existingDrIds.has(d.id)) next.dailyReports.push(d);
        });
        next.dailyReports.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
        next.isSample = false;
        return next;
      }

      return next;
    },

    async dispatch(type, payload) {
      // Optimistically apply locally first
      this.state = this.applyActionLocally(this.state, type, payload);
      this.saveLocalCache(this.state);

      if (this.mode === "api") {
        try {
          const res = await fetch("/api/tracker", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type, payload })
          });
          if (res.ok) {
            const data = await res.json();
            if (data && data.state) {
              this.state = this.sanitizeState(data.state);
              this.saveLocalCache(this.state);
            }
          }
        } catch (e) {
          console.warn("API sync failed; retained locally:", e);
        }
      } else if (this.mode === "gas" && this.settings.gasUrl) {
        try {
          await fetch(this.settings.gasUrl, {
            method: "POST",
            mode: "no-cors",
            headers: { "Content-Type": "text/plain" },
            body: JSON.stringify({ type, payload, state: this.state })
          });
        } catch (e) {
          console.warn("Google Sheets webhook push failed:", e);
        }
      }

      return this.state;
    }
  };

  global.TrackerData = {
    MILESTONES,
    MILESTONE_CODES,
    uid,
    todayISO,
    emptyMilestones,
    normalizeBroker,
    createSampleState,
    createEmptyState,
    getBrokerScore,
    getAttendanceRegister,
    computeVPMetrics,
    Store: TrackerStore
  };
})(window);
