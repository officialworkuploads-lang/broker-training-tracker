/* =========================================================
   Broker Training & Project Familiarisation Tracker
   Data Model, Rules Engine, Role-Based Auth & Real-Time Sync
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
  const STORAGE_KEY = "broker_training_tracker_v2";
  const SESSION_KEY = "broker_training_tracker_session_v2";
  const SETTINGS_KEY = "broker_training_tracker_settings_v2";
  const PASSWORD_SALT = "bt_v1:";

  /* ---------- Pure-JS SHA-256 (works on http, https & file://) ---------- */
  function sha256(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const maxWord = Math.pow(2, 32);
    let result = "";
    const words = [];
    const asciiBitLength = ascii.length * 8;

    let hash = sha256._h || [];
    const k = sha256._k || [];
    let primeCounter = k.length;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    sha256._h = hash.slice();
    sha256._k = k;
    hash = hash.slice(0, 8);

    // UTF-8 encode
    const utf8 = unescape(encodeURIComponent(ascii));
    const msg = utf8 + "\x80";
    let padded = msg;
    while ((padded.length % 64) - 56) padded += "\x00";
    for (let i = 0; i < padded.length; i++) {
      const j = padded.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    const bitLen = utf8.length * 8;
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen | 0;

    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice();
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }

    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? "0" : "") + b.toString(16);
      }
    }
    return result;
  }

  function hashPassword(password) {
    return sha256(PASSWORD_SALT + String(password || ""));
  }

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

  const DEFAULT_RM_NAMES = [
    "UTTAM", "DIVYA", "ANKUR", "LOKESH", "GAUTAM", "ASHWIN",
    "TANYA", "MEENAKSHI", "SHEEBA", "SHIVAM", "PRASHANT", "NEHA", "JENNY"
  ];

  function createDefaultUsers() {
    return [
      { id: "usr_vp", role: "vp", username: "vp", displayName: "VP Sales", rmName: "", passwordHash: hashPassword("vp@2026"), active: true },
      ...DEFAULT_RM_NAMES.map((name) => {
        const u = name.toLowerCase();
        return { id: `usr_${u}`, role: "rm", username: u, displayName: name, rmName: name, passwordHash: hashPassword(`${u}@123`), active: true };
      })
    ];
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

  function createSampleState(existingUsers) {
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
        attendees: (attendees || []).map((a) => ({ name: a[0], mobile: a[1] }))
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
        id, rmName, companyName, contactPerson, contactDetails,
        nextFollowUpDate: nextFollowUpDate || "",
        remarks: remarks || "",
        milestones: ms
      });
    }

    const brokers = [
      mkBroker("brk_abc", "RM 1", "ABC Realty", "Rohan Malhotra", "9811045210", {
        A: { date: d(10), count: 5, evidence: "Signed Attendance Sheet #A-101", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"], ["Karan Verma", "9811045212"]] },
        B: { date: d(9), count: 5, evidence: "Signed Attendance Sheet #B-104", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"], ["Deepak Saini", "9811045213"]] },
        C: { date: d(7), count: 4, evidence: "Post-RERA Sheet #C-109", attendees: [["Rohan Malhotra", "9811045210"], ["Karan Verma", "9811045212"]] },
        D: { date: d(5), count: 3, evidence: "Islands & Trecento Visit Log #D-22", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"], ["Karan Verma", "9811045212"]] },
        E: { date: d(3), count: 3, evidence: "Sec 129 SEC Register #E-31", attendees: [["Rohan Malhotra", "9811045210"], ["Deepak Saini", "9811045213"]] },
        F: { date: d(1), count: 3, evidence: "Sec 150 Office Visit Log #F-19", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"]] }
      }, "", "All 6 milestones verified & signed"),

      mkBroker("brk_xyz", "RM 1", "XYZ Estate", "Suresh Gupta", "9871234001", {
        A: { date: d(8), count: 3, evidence: "Attendance Sheet #A-108", attendees: [["Suresh Gupta", "9871234001"], ["Pooja Mehta", "9871234002"]] },
        B: { date: d(6), count: 3, evidence: "Attendance Sheet #B-112", attendees: [["Suresh Gupta", "9871234001"], ["Amit Tyagi", "9871234003"]] },
        C: { date: d(4), count: 2, evidence: "Post-RERA Sheet #C-118", attendees: [["Suresh Gupta", "9871234001"], ["Pooja Mehta", "9871234002"]] }
      }, d(-2), "Site visits D, E, F scheduled this week"),

      mkBroker("brk_crest", "RM 1", "Crestline Homes", "Ankit Sharma", "9818877601", {
        A: { date: d(9), count: 4, evidence: "Attendance Sheet #A-105", attendees: [["Ankit Sharma", "9818877601"], ["Meera Nair", "9818877602"]] },
        B: { date: d(8), count: 4, evidence: "Attendance Sheet #B-107", attendees: [["Ankit Sharma", "9818877601"]] },
        C: { date: d(6), count: 3, evidence: "Post-RERA Sheet #C-114", attendees: [["Ankit Sharma", "9818877601"], ["Meera Nair", "9818877602"]] },
        D: { date: d(4), count: 2, evidence: "Islands Visit Log #D-27", attendees: [["Ankit Sharma", "9818877601"]] },
        E: { date: d(2), count: 3, evidence: "Sec 129 Visit Log #E-35", attendees: [["Ankit Sharma", "9818877601"], ["Meera Nair", "9818877602"]] }
      }, d(-1), "Only Sector 150 visit (F) remaining"),

      mkBroker("brk_prime", "RM 2", "Prime Realty", "Vikram Kapoor", "9910022301", {
        A: { date: d(7), count: 4, evidence: "Attendance Sheet #A-201", attendees: [["Vikram Kapoor", "9910022301"], ["Ritika Arora", "9910022302"]] },
        B: { date: d(5), count: 4, evidence: "Attendance Sheet #B-205", attendees: [["Vikram Kapoor", "9910022301"], ["Ritika Arora", "9910022302"]] },
        E: { date: d(2), count: 4, evidence: "Sec 129 Experience Centre Log #E-40", attendees: [["Vikram Kapoor", "9910022301"], ["Sahil Khanna", "9910022303"]] }
      }, d(-1), "Post-RERA PPT & Islands visit pending"),

      mkBroker("brk_urban", "RM 2", "Urban Edge Advisors", "Priya Deshmukh", "9820111200", {
        A: { date: d(12), count: 6, evidence: "Attendance Sheet #A-190", attendees: [["Priya Deshmukh", "9820111200"], ["Nikhil Rao", "9820111201"]] },
        B: { date: d(11), count: 5, evidence: "Attendance Sheet #B-194", attendees: [["Priya Deshmukh", "9820111200"]] },
        C: { date: d(9), count: 5, evidence: "Post-RERA Sheet #C-199", attendees: [["Priya Deshmukh", "9820111200"], ["Nikhil Rao", "9820111201"]] },
        D: { date: d(6), count: 4, evidence: "Islands & Trecento Log #D-18", attendees: [["Priya Deshmukh", "9820111200"]] },
        E: { date: d(4), count: 4, evidence: "Sec 129 Log #E-29", attendees: [["Priya Deshmukh", "9820111200"], ["Nikhil Rao", "9820111201"]] },
        F: { date: d(2), count: 3, evidence: "Sec 150 Log #F-14", attendees: [["Priya Deshmukh", "9820111200"]] }
      }, "", "Fully Trained & certified"),

      mkBroker("brk_zenith", "RM 2", "Zenith Spaces", "Manish Tiwari", "9810998800", {
        A: { date: d(11), count: 3, evidence: "Attendance Sheet #A-195", attendees: [["Manish Tiwari", "9810998800"]] },
        B: { date: d(10), count: 3, evidence: "Attendance Sheet #B-198", attendees: [["Manish Tiwari", "9810998800"]] },
        C: { date: d(8), count: 3, evidence: "Post-RERA Sheet #C-202", attendees: [["Manish Tiwari", "9810998800"]] },
        D: { date: d(5), count: 2, evidence: "Islands Visit Log #D-24", attendees: [["Manish Tiwari", "9810998800"]] },
        E: { date: d(3), count: 2, evidence: "Sec 129 Visit Log #E-33", attendees: [["Manish Tiwari", "9810998800"]] },
        F: { date: d(1), count: 2, evidence: "Sec 150 Visit Log #F-21", attendees: [["Manish Tiwari", "9810998800"]] }
      }, "", "All milestones completed"),

      mkBroker("brk_aura", "RM 3", "Aura Property Consultants", "Kavita Bansal", "9999112233", {
        A: { date: d(10), count: 4, evidence: "Attendance Sheet #A-301", attendees: [["Kavita Bansal", "9999112233"], ["Tarun Joshi", "9999112234"]] },
        B: { date: d(8), count: 4, evidence: "Attendance Sheet #B-304", attendees: [["Kavita Bansal", "9999112233"]] },
        C: { date: d(6), count: 3, evidence: "Post-RERA Sheet #C-309", attendees: [["Kavita Bansal", "9999112233"], ["Tarun Joshi", "9999112234"]] },
        D: { date: d(4), count: 3, evidence: "Islands Visit Log #D-30", attendees: [["Kavita Bansal", "9999112233"]] },
        E: { date: d(2), count: 3, evidence: "Sec 129 Visit Log #E-42", attendees: [["Kavita Bansal", "9999112233"]] },
        F: { date: d(0), count: 2, evidence: "Sec 150 Visit Log #F-25", attendees: [["Kavita Bansal", "9999112233"], ["Tarun Joshi", "9999112234"]] }
      }, "", "Completed F today"),

      mkBroker("brk_metro", "RM 3", "Metro Square Realty", "Rajiv Nanda", "9811223344", {
        A: { date: d(5), count: 3, evidence: "Attendance Sheet #A-310", attendees: [["Rajiv Nanda", "9811223344"]] },
        B: { date: d(3), count: 2, evidence: "Attendance Sheet #B-315", attendees: [["Rajiv Nanda", "9811223344"]] }
      }, d(-2), "Post-RERA session scheduled"),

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

    const users = Array.isArray(existingUsers) && existingUsers.length ? existingUsers : createDefaultUsers();
    const rms = Array.from(new Set(users.filter((u) => u.role === "rm").map((u) => u.rmName).concat(["RM 1", "RM 2", "RM 3"])));

    return {
      isSample: true,
      users,
      rms,
      brokers,
      dailyReports,
      updatedAt: new Date().toISOString()
    };
  }

  function createEmptyState(keepRms, keepUsers) {
    const users = Array.isArray(keepUsers) && keepUsers.length ? keepUsers : createDefaultUsers();
    const rms = Array.isArray(keepRms) && keepRms.length
      ? keepRms
      : users.filter((u) => u.role === "rm").map((u) => u.rmName);
    return {
      isSample: false,
      users,
      rms,
      brokers: [],
      dailyReports: [],
      updatedAt: new Date().toISOString()
    };
  }

  function stripSecrets(users) {
    return (users || []).map((u) => ({
      id: u.id,
      role: u.role,
      username: u.username,
      displayName: u.displayName,
      rmName: u.rmName || "",
      active: u.active !== false
    }));
  }

  function deriveActiveRms(users, brokers) {
    const set = new Set();
    (users || []).forEach((u) => { if (u.role === "rm" && u.rmName) set.add(u.rmName); });
    (brokers || []).forEach((b) => { if (b.rmName) set.add(b.rmName); });
    return Array.from(set);
  }

  function scopeStateForUser(fullState, user) {
    if (!fullState || !user) return null;
    if (user.role === "vp") {
      const brokers = (fullState.brokers || []).map(normalizeBroker);
      const users = stripSecrets(fullState.users);
      return {
        isSample: Boolean(fullState.isSample),
        rms: deriveActiveRms(users, brokers),
        users,
        brokers,
        dailyReports: fullState.dailyReports || [],
        updatedAt: fullState.updatedAt || new Date().toISOString()
      };
    }
    // Strictly isolate RM to ONLY their own brokers & daily reports
    const rmName = user.rmName;
    return {
      isSample: false,
      rms: [rmName],
      users: [],
      brokers: (fullState.brokers || []).filter((b) => b.rmName === rmName).map(normalizeBroker),
      dailyReports: (fullState.dailyReports || []).filter((d) => d.rmName === rmName),
      updatedAt: fullState.updatedAt || new Date().toISOString()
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
      if (m && m.completed) count += 1;
      else pendingCodes.push(code);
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

    const rmSet = new Set();
    if (Array.isArray(state.users) && state.users.some((u) => u.role === "rm")) {
      state.users.forEach((u) => { if (u.role === "rm" && u.rmName) rmSet.add(u.rmName); });
    } else {
      (state.rms || []).forEach((r) => { if (r) rmSet.add(r); });
    }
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

      return {
        rmName,
        assigned,
        initiated: rmInitiated,
        cats,
        totalMilestonesDone,
        maxSlots,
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

  /* ---------- Role-Aware Storage & Cloud Sync Engine ---------- */
  const TrackerStore = {
    mode: "local", // "api" | "local"
    showDemoCreds: false,
    cloudError: "",
    session: null, // { token, user: { id, role, username, displayName, rmName } }
    state: null,   // Scoped state for logged-in user
    settings: { bannerDismissed: false },

    loadSettings() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw) this.settings = Object.assign(this.settings, JSON.parse(raw));
      } catch (e) { /* ignore */ }
      return this.settings;
    },

    saveSettings(patch) {
      this.settings = Object.assign(this.settings, patch);
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch (e) { /* ignore */ }
    },

    loadFullLocalDb() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
            parsed.users = createDefaultUsers();
          }
          parsed.brokers = Array.isArray(parsed.brokers) ? parsed.brokers.map(normalizeBroker) : [];
          parsed.dailyReports = Array.isArray(parsed.dailyReports) ? parsed.dailyReports : [];
          parsed.rms = Array.isArray(parsed.rms) ? parsed.rms : [];
          return parsed;
        }
      } catch (e) { /* ignore */ }
      const fresh = createSampleState();
      this.saveFullLocalDb(fresh);
      return fresh;
    },

    saveFullLocalDb(db) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch (e) { /* ignore */ }
    },

    saveSession(session) {
      this.session = session;
      try {
        if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        else sessionStorage.removeItem(SESSION_KEY);
      } catch (e) { /* ignore */ }
    },

    loadSavedSession() {
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },

    async probeBackend() {
      this.loadSettings();
      this.cloudError = "";
      const isHttps = window.location.protocol === "https:";
      const isHttp = window.location.protocol === "http:" || isHttps;

      if (isHttp) {
        // Retry once with generous 12s timeout to handle serverless cold starts cleanly
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 12000);
            const res = await fetch("/api/tracker?ping=1", {
              headers: { Accept: "application/json" },
              cache: "no-store",
              signal: ctrl.signal
            });
            clearTimeout(timer);
            if (res.ok) {
              const payload = await res.json();
              if (payload && payload.ok) {
                this.mode = "api";
                this.cloudError = "";
                this.showDemoCreds = Boolean(payload.showDemoCreds);
                return true;
              }
            } else if (res.status >= 400) {
              const errBody = await res.json().catch(() => ({}));
              this.cloudError = errBody.error || `Cloud sync API returned HTTP ${res.status}.`;
              if (res.status === 404 && !isHttps) break; // static local server without API
            }
          } catch (e) {
            if (attempt === 1 && isHttps) {
              this.cloudError = "Slow network or server waking up — please tap Sign In or refresh to reconnect.";
            }
          }
        }

        // CRITICAL: On live HTTPS cloud deployments, NEVER silently fall back to localStorage!
        // Always stay in API mode so RM entries never get trapped offline on their own phone.
        if (isHttps) {
          this.mode = "api";
          this.showDemoCreds = false;
          return false;
        }
      }

      this.mode = "local";
      const db = this.loadFullLocalDb();
      const vp = (db.users || []).find((u) => u.role === "vp");
      this.showDemoCreds = Boolean(db.isSample && vp && vp.passwordHash === hashPassword("vp@2026"));
      return false;
    },

    async restoreSession() {
      const saved = this.loadSavedSession();
      if (!saved || !saved.user) return false;
      this.session = saved;

      if (this.mode === "api") {
        try {
          const res = await fetch("/api/tracker", {
            headers: {
              Accept: "application/json",
              Authorization: `Bearer ${saved.token}`
            }
          });
          if (res.ok) {
            const data = await res.json();
            if (data && data.ok && data.state) {
              this.session.user = data.user || saved.user;
              this.saveSession(this.session);
              this.state = data.state;
              return true;
            }
          }
        } catch (e) { /* fall through */ }
        this.logout();
        return false;
      }

      // Local mode verification
      const db = this.loadFullLocalDb();
      const match = db.users.find((u) => u.id === saved.user.id && u.active !== false);
      if (!match) {
        this.logout();
        return false;
      }
      this.session = { token: "local", user: stripSecrets([match])[0] };
      this.state = scopeStateForUser(db, this.session.user);
      return true;
    },

    async login(portalRole, username, password) {
      const uname = (username || "").trim().toLowerCase();
      const pw = String(password || "");
      if (!uname || !pw) return { ok: false, error: "Please enter both username and password." };

      if (this.mode === "api") {
        try {
          const res = await fetch("/api/tracker", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "LOGIN",
              payload: { portalRole, username: uname, password: pw }
            })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            return { ok: false, error: data.error || "Invalid username or password." };
          }
          this.saveSession({ token: data.token, user: data.user });
          this.state = data.state;
          this.cloudError = "";
          return { ok: true, user: data.user };
        } catch (e) {
          return { ok: false, error: "Unable to reach server. Please try again." };
        }
      }

      // Local mode auth
      const db = this.loadFullLocalDb();
      const user = db.users.find((u) => u.username.toLowerCase() === uname);
      if (!user || user.active === false) {
        return { ok: false, error: "Account not found or disabled." };
      }
      if (user.role !== portalRole) {
        return {
          ok: false,
          error: portalRole === "vp"
            ? "Access denied: This account is an RM account, not a VP Sales account."
            : "Please use the VP Sales Login tab for VP accounts."
        };
      }
      if (user.passwordHash !== hashPassword(pw)) {
        return { ok: false, error: "Incorrect password. Please try again." };
      }

      const safeUser = stripSecrets([user])[0];
      this.saveSession({ token: "local", user: safeUser });
      this.state = scopeStateForUser(db, safeUser);
      return { ok: true, user: safeUser };
    },

    logout() {
      this.saveSession(null);
      this.state = null;
    },

    async refresh() {
      if (!this.session) return null;
      if (this.mode === "api") {
        const res = await fetch("/api/tracker", {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${this.session.token}`
          }
        });
        if (res.status === 401) {
          this.logout();
          return null;
        }
        if (res.ok) {
          const data = await res.json();
          if (data && data.state) {
            this.state = data.state;
          }
        }
      } else {
        const db = this.loadFullLocalDb();
        this.state = scopeStateForUser(db, this.session.user);
      }
      return this.state;
    },

    applyActionToFullDb(db, user, type, payload) {
      const next = JSON.parse(JSON.stringify(db));
      next.updatedAt = new Date().toISOString();
      const isVP = user.role === "vp";
      const isRM = user.role === "rm";

      // Strict role guard
      const vpOnlyActions = [
        "REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "DELETE_MILESTONE_SESSION",
        "UPDATE_RMS", "MERGE_IMPORT", "CREATE_RM_USER", "RENAME_RM_USER",
        "UPDATE_RM_PASSWORD", "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"
      ];
      if (vpOnlyActions.includes(type) && !isVP) {
        throw new Error("Permission denied: VP access required.");
      }

      if (type === "REPLACE_ALL") {
        const incoming = payload.state || {};
        incoming.users = next.users; // Always preserve user logins!
        return incoming;
      }

      if (type === "UPSERT_BROKER") {
        const b = normalizeBroker(payload.broker);
        if (!b.companyName) throw new Error("Broker Company Name is required.");
        if (isRM) b.rmName = user.rmName; // Force RM ownership
        const dup = next.brokers.find((x) => x.id !== b.id && x.companyName.toLowerCase() === b.companyName.toLowerCase());
        if (dup) throw new Error(`"${b.companyName}" is already registered under ${dup.rmName}. Each broker company can only be mapped to one RM.`);
        const idx = next.brokers.findIndex((x) => x.id === b.id);
        if (idx >= 0) {
          if (isRM && next.brokers[idx].rmName !== user.rmName) throw new Error("Cannot edit another RM's broker.");
          next.brokers[idx] = b;
        } else {
          next.brokers.push(b);
        }
        if (b.rmName && !next.rms.includes(b.rmName)) next.rms.push(b.rmName);
        next.isSample = false;
        return next;
      }

      if (type === "BULK_ADD_BROKERS") {
        (payload.brokers || []).forEach((raw) => {
          const b = normalizeBroker(raw);
          if (!b.companyName) return;
          if (isRM) b.rmName = user.rmName;
          const dup = next.brokers.find((x) => x.companyName.toLowerCase() === b.companyName.toLowerCase());
          if (!dup) next.brokers.push(b);
          if (b.rmName && !next.rms.includes(b.rmName)) next.rms.push(b.rmName);
        });
        next.isSample = false;
        return next;
      }

      if (type === "LOG_MILESTONE") {
        const { brokerId, code, session, nextFollowUpDate, brokerRemarks } = payload;
        const broker = next.brokers.find((x) => x.id === brokerId);
        if (!broker) throw new Error("Broker not found.");
        if (isRM && broker.rmName !== user.rmName) throw new Error("Permission denied: Broker belongs to another RM.");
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

      if (type === "DELETE_MILESTONE_SESSION") {
        const { brokerId, code, sessionId } = payload;
        const broker = next.brokers.find((x) => x.id === brokerId);
        if (!broker) throw new Error("Broker not found.");
        const ms = broker.milestones[code];
        if (ms && Array.isArray(ms.sessions)) {
          ms.sessions = ms.sessions.filter((s) => s.id !== sessionId);
          if (ms.sessions.length === 0) {
            broker.milestones[code] = { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
          } else {
            const latest = ms.sessions[ms.sessions.length - 1];
            ms.completed = true;
            ms.date = latest.date || "";
            ms.evidence = latest.evidence || "";
            ms.attendeeCount = ms.sessions.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
          }
          broker.updatedAt = new Date().toISOString();
        }
        return next;
      }

      if (type === "SUBMIT_DAILY") {
        const rmName = isRM ? user.rmName : payload.report.rmName;
        const dt = payload.report.date;
        const existingIdx = next.dailyReports.findIndex((d) => d.rmName === rmName && d.date === dt);
        const report = Object.assign(
          { id: existingIdx >= 0 ? next.dailyReports[existingIdx].id : uid("dr"), createdAt: existingIdx >= 0 ? next.dailyReports[existingIdx].createdAt : new Date().toISOString() },
          payload.report,
          { rmName, updatedAt: new Date().toISOString() }
        );
        if (existingIdx >= 0) next.dailyReports[existingIdx] = report;
        else next.dailyReports.unshift(report);
        next.dailyReports.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
        (report.followUps || []).forEach((fu) => {
          if (fu.brokerCompany && fu.nextDate) {
            const match = next.brokers.find((b) => b.rmName === rmName && b.companyName.toLowerCase() === fu.brokerCompany.toLowerCase());
            if (match) {
              match.nextFollowUpDate = fu.nextDate;
              if (fu.remarks) match.remarks = fu.remarks;
            }
          }
        });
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
        broker.reassignmentLog.push({ date: todayISO(), from: prevRm, to: newRm, approvedBy, reason });
        broker.updatedAt = new Date().toISOString();
        if (newRm && !next.rms.includes(newRm)) next.rms.push(newRm);
        next.isSample = false;
        return next;
      }

      if (type === "DELETE_BROKER") {
        next.brokers = next.brokers.filter((x) => x.id !== payload.brokerId);
        return next;
      }

      if (type === "CREATE_RM_USER") {
        const rmName = (payload.rmName || "").trim();
        const username = (payload.username || "").trim().toLowerCase();
        const password = String(payload.password || "");
        if (!rmName || !username || password.length < 4) {
          throw new Error("RM Name, Username, and Password (min 4 chars) are required.");
        }
        if (next.users.some((u) => u.username.toLowerCase() === username)) {
          throw new Error(`Username "${username}" already exists.`);
        }
        if (next.users.some((u) => u.role === "rm" && (u.rmName || "").trim().toLowerCase() === rmName.toLowerCase())) {
          throw new Error(`An RM account named "${rmName}" already exists (names are case-insensitive).`);
        }
        next.users.push({
          id: uid("usr"), role: "rm", username, displayName: rmName, rmName,
          passwordHash: hashPassword(password), active: true
        });
        if (!next.rms.includes(rmName)) next.rms.push(rmName);
        return next;
      }

      if (type === "RENAME_RM_USER") {
        const u = next.users.find((x) => x.id === payload.userId && x.role === "rm");
        if (!u) throw new Error("RM account not found.");
        const newName = (payload.newRmName || "").trim();
        if (!newName) throw new Error("New RM Name is required.");
        if (next.users.some((x) => x.id !== u.id && x.role === "rm" && (x.rmName || "").trim().toLowerCase() === newName.toLowerCase())) {
          throw new Error(`RM "${newName}" already exists.`);
        }
        const oldName = u.rmName;
        u.rmName = newName;
        u.displayName = newName;
        next.rms = next.rms.map((r) => (r === oldName ? newName : r));
        next.brokers.forEach((b) => { if (b.rmName === oldName) b.rmName = newName; });
        next.dailyReports.forEach((d) => { if (d.rmName === oldName) d.rmName = newName; });
        return next;
      }

      if (type === "UPDATE_RM_PASSWORD") {
        const u = next.users.find((x) => x.id === payload.userId && x.role === "rm");
        if (!u) throw new Error("RM user not found.");
        if (!payload.password || String(payload.password).length < 4) throw new Error("Password must be at least 4 characters.");
        u.passwordHash = hashPassword(payload.password);
        return next;
      }

      if (type === "TOGGLE_USER_ACTIVE") {
        const u = next.users.find((x) => x.id === payload.userId && x.role === "rm");
        if (u) u.active = Boolean(payload.active);
        return next;
      }

      if (type === "DELETE_RM_USER") {
        const u = next.users.find((x) => x.id === payload.userId && x.role === "rm");
        if (u) {
          const hasBrokers = next.brokers.some((b) => b.rmName === u.rmName);
          if (hasBrokers) throw new Error("Reassign this RM's brokers before deleting their account.");
          next.users = next.users.filter((x) => x.id !== payload.userId);
          next.rms = next.rms.filter((r) => r !== u.rmName);
        }
        return next;
      }

      if (type === "UPDATE_VP_CREDENTIALS") {
        const vp = next.users.find((x) => x.role === "vp");
        if (!vp) throw new Error("VP account not found.");
        const newUname = (payload.username || vp.username).trim().toLowerCase();
        if (newUname !== vp.username && next.users.some((x) => x.username.toLowerCase() === newUname)) {
          throw new Error("That username is already taken.");
        }
        vp.username = newUname;
        if (payload.password && String(payload.password).length >= 4) {
          vp.passwordHash = hashPassword(payload.password);
        }
        next.isSample = false;
        return next;
      }

      if (type === "MERGE_IMPORT") {
        const inc = payload.state || {};
        (inc.rms || []).forEach((rm) => { if (rm && !next.rms.includes(rm)) next.rms.push(rm); });
        (inc.brokers || []).forEach((raw) => {
          const incB = normalizeBroker(raw);
          const existing = next.brokers.find(
            (b) => b.id === incB.id || (b.companyName.toLowerCase() === incB.companyName.toLowerCase() && b.rmName === incB.rmName)
          );
          if (!existing) next.brokers.push(incB);
          else {
            MILESTONE_CODES.forEach((c) => {
              const incMs = incB.milestones[c];
              const curMs = existing.milestones[c];
              if (incMs && incMs.completed && (!curMs || !curMs.completed)) {
                existing.milestones[c] = incMs;
              } else if (incMs && incMs.completed && curMs && curMs.completed) {
                const known = new Set((curMs.sessions || []).map((s) => s.id));
                (incMs.sessions || []).forEach((s) => { if (!known.has(s.id)) curMs.sessions.push(s); });
                curMs.attendeeCount = curMs.sessions.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
              }
            });
            if (incB.nextFollowUpDate) existing.nextFollowUpDate = incB.nextFollowUpDate;
          }
        });
        const existingDrIds = new Set(next.dailyReports.map((d) => d.id));
        (inc.dailyReports || []).forEach((d) => { if (!existingDrIds.has(d.id)) next.dailyReports.push(d); });
        next.dailyReports.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
        next.isSample = false;
        return next;
      }

      return next;
    },

    async dispatch(type, payload) {
      if (!this.session) throw new Error("Not signed in.");

      if (this.mode === "api") {
        const res = await fetch("/api/tracker", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.session.token}`
          },
          body: JSON.stringify({ type, payload })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Action failed.");
        }
        if (data.state) this.state = data.state;
        if (data.token && data.user) {
          this.saveSession({ token: data.token, user: data.user });
        }
        return this.state;
      }

      // Local mode
      const db = this.loadFullLocalDb();
      const updatedDb = this.applyActionToFullDb(db, this.session.user, type, payload);
      this.saveFullLocalDb(updatedDb);
      if (type === "UPDATE_VP_CREDENTIALS") {
        const vp = updatedDb.users.find((x) => x.role === "vp");
        if (vp) this.saveSession({ token: "local", user: stripSecrets([vp])[0] });
      }
      this.state = scopeStateForUser(updatedDb, this.session.user);
      return this.state;
    }
  };

  global.TrackerData = {
    MILESTONES,
    MILESTONE_CODES,
    uid,
    todayISO,
    hashPassword,
    createDefaultUsers,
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
