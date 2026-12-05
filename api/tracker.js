import crypto from "node:crypto";
import { put, list, del } from "@vercel/blob";

const MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"];
const STATE_PREFIX = "tracker/state";
const PASSWORD_SALT = "bt_v1:";

function nowISO() {
  return new Date().toISOString();
}

function hashPassword(password) {
  return crypto.createHash("sha256").update(PASSWORD_SALT + String(password || "")).digest("hex");
}

function getSigningSecret() {
  return process.env.TRACKER_AUTH_SECRET || process.env.BLOB_READ_WRITE_TOKEN || "bt_fallback_signing_key_v2";
}

function signToken(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function createDefaultUsers() {
  return [
    { id: "usr_vp", role: "vp", username: "vp", displayName: "VP Sales", rmName: "", passwordHash: hashPassword("vp@2026"), active: true },
    { id: "usr_rm1", role: "rm", username: "rm1", displayName: "RM 1", rmName: "RM 1", passwordHash: hashPassword("rm1@123"), active: true },
    { id: "usr_rm2", role: "rm", username: "rm2", displayName: "RM 2", rmName: "RM 2", passwordHash: hashPassword("rm2@123"), active: true },
    { id: "usr_rm3", role: "rm", username: "rm3", displayName: "RM 3", rmName: "RM 3", passwordHash: hashPassword("rm3@123"), active: true }
  ];
}

function createInitialSampleDb() {
  const d = (offset) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - offset);
    return dt.toISOString().slice(0, 10);
  };
  const mkMs = (spec) => {
    const ms = {};
    MILESTONE_CODES.forEach((c) => {
      if (spec[c]) {
        const s = spec[c];
        ms[c] = {
          completed: true,
          date: s.date,
          attendeeCount: s.count,
          evidence: s.evidence,
          remarks: "",
          sessions: [{ id: `ses_${c}_${s.date}`, date: s.date, count: s.count, evidence: s.evidence, remarks: "", attendees: (s.attendees || []).map((a) => ({ name: a[0], mobile: a[1] })) }]
        };
      } else {
        ms[c] = { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
      }
    });
    return ms;
  };
  const ts = nowISO();
  return {
    isSample: true,
    users: createDefaultUsers(),
    rms: ["RM 1", "RM 2", "RM 3"],
    brokers: [
      { id: "brk_abc", rmName: "RM 1", companyName: "ABC Realty", contactPerson: "Rohan Malhotra", contactDetails: "9811045210", nextFollowUpDate: "", remarks: "All 6 milestones verified & signed", reassignmentLog: [], createdAt: ts, updatedAt: ts, milestones: mkMs({ A: { date: d(10), count: 5, evidence: "Signed Attendance Sheet #A-101", attendees: [["Rohan Malhotra", "9811045210"], ["Neha Jain", "9811045211"]] }, B: { date: d(9), count: 5, evidence: "Signed Attendance Sheet #B-104", attendees: [["Rohan Malhotra", "9811045210"]] }, C: { date: d(7), count: 4, evidence: "Post-RERA Sheet #C-109", attendees: [["Rohan Malhotra", "9811045210"]] }, D: { date: d(5), count: 3, evidence: "Islands Visit Log #D-22", attendees: [["Rohan Malhotra", "9811045210"]] }, E: { date: d(3), count: 3, evidence: "Sec 129 Register #E-31", attendees: [["Rohan Malhotra", "9811045210"]] }, F: { date: d(1), count: 3, evidence: "Sec 150 Visit Log #F-19", attendees: [["Rohan Malhotra", "9811045210"]] } }) },
      { id: "brk_xyz", rmName: "RM 1", companyName: "XYZ Estate", contactPerson: "Suresh Gupta", contactDetails: "9871234001", nextFollowUpDate: d(-2), remarks: "Site visits D, E, F scheduled", reassignmentLog: [], createdAt: ts, updatedAt: ts, milestones: mkMs({ A: { date: d(8), count: 3, evidence: "Attendance Sheet #A-108", attendees: [["Suresh Gupta", "9871234001"]] }, B: { date: d(6), count: 3, evidence: "Attendance Sheet #B-112", attendees: [["Suresh Gupta", "9871234001"]] }, C: { date: d(4), count: 2, evidence: "Post-RERA Sheet #C-118", attendees: [["Suresh Gupta", "9871234001"]] } }) },
      { id: "brk_crest", rmName: "RM 1", companyName: "Crestline Homes", contactPerson: "Ankit Sharma", contactDetails: "9818877601", nextFollowUpDate: d(-1), remarks: "Only Sector 150 visit (F) remaining", reassignmentLog: [], createdAt: ts, updatedAt: ts, milestones: mkMs({ A: { date: d(9), count: 4, evidence: "Attendance Sheet #A-105", attendees: [["Ankit Sharma", "9818877601"]] }, B: { date: d(8), count: 4, evidence: "Attendance Sheet #B-107", attendees: [["Ankit Sharma", "9818877601"]] }, C: { date: d(6), count: 3, evidence: "Post-RERA Sheet #C-114", attendees: [["Ankit Sharma", "9818877601"]] }, D: { date: d(4), count: 2, evidence: "Islands Visit Log #D-27", attendees: [["Ankit Sharma", "9818877601"]] }, E: { date: d(2), count: 3, evidence: "Sec 129 Visit Log #E-35", attendees: [["Ankit Sharma", "9818877601"]] } }) },
      { id: "brk_prime", rmName: "RM 2", companyName: "Prime Realty", contactPerson: "Vikram Kapoor", contactDetails: "9910022301", nextFollowUpDate: d(-1), remarks: "Post-RERA PPT & Islands visit pending", reassignmentLog: [], createdAt: ts, updatedAt: ts, milestones: mkMs({ A: { date: d(7), count: 4, evidence: "Attendance Sheet #A-201", attendees: [["Vikram Kapoor", "9910022301"]] }, B: { date: d(5), count: 4, evidence: "Attendance Sheet #B-205", attendees: [["Vikram Kapoor", "9910022301"]] }, E: { date: d(2), count: 4, evidence: "Sec 129 Log #E-40", attendees: [["Vikram Kapoor", "9910022301"]] } }) },
      { id: "brk_urban", rmName: "RM 2", companyName: "Urban Edge Advisors", contactPerson: "Priya Deshmukh", contactDetails: "9820111200", nextFollowUpDate: "", remarks: "Fully Trained", reassignmentLog: [], createdAt: ts, updatedAt: ts, milestones: mkMs({ A: { date: d(12), count: 6, evidence: "Sheet #A-190", attendees: [["Priya Deshmukh", "9820111200"]] }, B: { date: d(11), count: 5, evidence: "Sheet #B-194", attendees: [["Priya Deshmukh", "9820111200"]] }, C: { date: d(9), count: 5, evidence: "Sheet #C-199", attendees: [["Priya Deshmukh", "9820111200"]] }, D: { date: d(6), count: 4, evidence: "Log #D-18", attendees: [["Priya Deshmukh", "9820111200"]] }, E: { date: d(4), count: 4, evidence: "Log #E-29", attendees: [["Priya Deshmukh", "9820111200"]] }, F: { date: d(2), count: 3, evidence: "Log #F-14", attendees: [["Priya Deshmukh", "9820111200"]] } }) },
      { id: "brk_aura", rmName: "RM 3", companyName: "Aura Property Consultants", contactPerson: "Kavita Bansal", contactDetails: "9999112233", nextFollowUpDate: "", remarks: "All 6 milestones complete", reassignmentLog: [], createdAt: ts, updatedAt: ts, milestones: mkMs({ A: { date: d(10), count: 4, evidence: "Sheet #A-301", attendees: [["Kavita Bansal", "9999112233"]] }, B: { date: d(8), count: 4, evidence: "Sheet #B-304", attendees: [["Kavita Bansal", "9999112233"]] }, C: { date: d(6), count: 3, evidence: "Sheet #C-309", attendees: [["Kavita Bansal", "9999112233"]] }, D: { date: d(4), count: 3, evidence: "Log #D-30", attendees: [["Kavita Bansal", "9999112233"]] }, E: { date: d(2), count: 3, evidence: "Log #E-42", attendees: [["Kavita Bansal", "9999112233"]] }, F: { date: d(0), count: 2, evidence: "Log #F-25", attendees: [["Kavita Bansal", "9999112233"]] } }) },
      { id: "brk_metro", rmName: "RM 3", companyName: "Metro Square Realty", contactPerson: "Rajiv Nanda", contactDetails: "9811223344", nextFollowUpDate: d(-2), remarks: "Post-RERA scheduled", reassignmentLog: [], createdAt: ts, updatedAt: ts, milestones: mkMs({ A: { date: d(5), count: 3, evidence: "Sheet #A-310", attendees: [["Rajiv Nanda", "9811223344"]] }, B: { date: d(3), count: 2, evidence: "Sheet #B-315", attendees: [["Rajiv Nanda", "9811223344"]] } }) }
    ],
    dailyReports: [
      { id: "dr_sample_1", date: d(1), rmName: "RM 1", newContacted: 2, counts: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 1 }, totalAttendees: 3, fullyTrainedCount: 1, pendingCount: 2, followUps: [{ brokerCompany: "XYZ Estate", pendingMilestones: "D, E, F", nextDate: d(-2), remarks: "Site visit bus confirmed" }], remarks: "ABC Realty achieved 6/6 Fully Trained.", signature: "RM 1", createdAt: ts },
      { id: "dr_sample_2", date: d(0), rmName: "RM 3", newContacted: 1, counts: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 1 }, totalAttendees: 2, fullyTrainedCount: 1, pendingCount: 1, followUps: [{ brokerCompany: "Metro Square Realty", pendingMilestones: "C, D, E, F", nextDate: d(-2), remarks: "Post-RERA booked" }], remarks: "Aura Property Consultants completed Sec 150 visit.", signature: "RM 3", createdAt: ts }
    ],
    updatedAt: ts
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

function scopeStateForUser(db, user) {
  if (user.role === "vp") {
    return {
      isSample: Boolean(db.isSample),
      rms: db.rms || [],
      users: stripSecrets(db.users),
      brokers: db.brokers || [],
      dailyReports: db.dailyReports || [],
      updatedAt: db.updatedAt || nowISO()
    };
  }
  return {
    isSample: false,
    rms: [user.rmName],
    users: [],
    brokers: (db.brokers || []).filter((b) => b.rmName === user.rmName),
    dailyReports: (db.dailyReports || []).filter((d) => d.rmName === user.rmName),
    updatedAt: db.updatedAt || nowISO()
  };
}

function applyAction(db, user, type, payload = {}) {
  const next = JSON.parse(JSON.stringify(db));
  next.updatedAt = nowISO();
  const isVP = user.role === "vp";
  const isRM = user.role === "rm";

  const vpOnly = [
    "REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "UPDATE_RMS",
    "MERGE_IMPORT", "CREATE_RM_USER", "UPDATE_RM_PASSWORD",
    "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"
  ];
  if (vpOnly.includes(type) && !isVP) {
    const err = new Error("Forbidden: VP access required.");
    err.status = 403;
    throw err;
  }

  if (type === "REPLACE_ALL" && payload.state) {
    return {
      ...payload.state,
      users: next.users,
      updatedAt: nowISO()
    };
  }

  if (type === "UPSERT_BROKER" && payload.broker) {
    const b = { ...payload.broker };
    if (isRM) b.rmName = user.rmName;
    const idx = next.brokers.findIndex((x) => x.id === b.id);
    if (idx >= 0) {
      if (isRM && next.brokers[idx].rmName !== user.rmName) {
        const err = new Error("Forbidden: Cannot edit another RM's broker.");
        err.status = 403;
        throw err;
      }
      next.brokers[idx] = b;
    } else {
      next.brokers.push(b);
    }
    if (b.rmName && !next.rms.includes(b.rmName)) next.rms.push(b.rmName);
    next.isSample = false;
  } else if (type === "BULK_ADD_BROKERS" && Array.isArray(payload.brokers)) {
    payload.brokers.forEach((raw) => {
      const b = { ...raw };
      if (isRM) b.rmName = user.rmName;
      const dup = next.brokers.find((x) => (x.companyName || "").toLowerCase() === (b.companyName || "").toLowerCase() && x.rmName === b.rmName);
      if (!dup) next.brokers.push(b);
      if (b.rmName && !next.rms.includes(b.rmName)) next.rms.push(b.rmName);
    });
    next.isSample = false;
  } else if (type === "LOG_MILESTONE" && payload.brokerId && MILESTONE_CODES.includes(payload.code)) {
    const broker = next.brokers.find((x) => x.id === payload.brokerId);
    if (!broker) {
      const err = new Error("Broker not found.");
      err.status = 404;
      throw err;
    }
    if (isRM && broker.rmName !== user.rmName) {
      const err = new Error("Forbidden: Broker belongs to another RM.");
      err.status = 403;
      throw err;
    }
    const ms = broker.milestones[payload.code] || { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
    ms.sessions = Array.isArray(ms.sessions) ? ms.sessions : [];
    ms.sessions.push(payload.session);
    ms.completed = true;
    ms.date = payload.session.date || "";
    ms.evidence = payload.session.evidence || "";
    if (payload.session.remarks) ms.remarks = payload.session.remarks;
    ms.attendeeCount = ms.sessions.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
    broker.milestones[payload.code] = ms;
    if (payload.nextFollowUpDate) broker.nextFollowUpDate = payload.nextFollowUpDate;
    if (payload.brokerRemarks) broker.remarks = payload.brokerRemarks;
    broker.updatedAt = nowISO();
    next.isSample = false;
  } else if (type === "SUBMIT_DAILY" && payload.report) {
    const rep = { id: payload.report.id || `dr_${Date.now().toString(36)}`, createdAt: nowISO(), ...payload.report };
    if (isRM) rep.rmName = user.rmName;
    next.dailyReports.unshift(rep);
    (rep.followUps || []).forEach((fu) => {
      if (fu.brokerCompany && fu.nextDate) {
        const match = next.brokers.find((b) => b.rmName === rep.rmName && (b.companyName || "").toLowerCase() === fu.brokerCompany.toLowerCase());
        if (match) {
          match.nextFollowUpDate = fu.nextDate;
          if (fu.remarks) match.remarks = fu.remarks;
        }
      }
    });
    next.isSample = false;
  } else if (type === "REASSIGN_BROKER" && payload.brokerId) {
    const broker = next.brokers.find((x) => x.id === payload.brokerId);
    if (broker) {
      const prevRm = broker.rmName;
      broker.rmName = payload.newRm;
      broker.reassignmentLog = broker.reassignmentLog || [];
      broker.reassignmentLog.push({ date: nowISO().slice(0, 10), from: prevRm, to: payload.newRm, approvedBy: payload.approvedBy || "", reason: payload.reason || "" });
      broker.updatedAt = nowISO();
      if (payload.newRm && !next.rms.includes(payload.newRm)) next.rms.push(payload.newRm);
      next.isSample = false;
    }
  } else if (type === "DELETE_BROKER" && payload.brokerId) {
    next.brokers = next.brokers.filter((x) => x.id !== payload.brokerId);
  } else if (type === "CREATE_RM_USER") {
    const rmName = (payload.rmName || "").trim();
    const username = (payload.username || "").trim().toLowerCase();
    const password = String(payload.password || "");
    if (!rmName || !username || password.length < 4) throw new Error("RM Name, Username, and Password (min 4 chars) required.");
    if (next.users.some((u) => u.username.toLowerCase() === username)) throw new Error(`Username "${username}" already exists.`);
    next.users.push({ id: `usr_${Date.now().toString(36)}`, role: "rm", username, displayName: rmName, rmName, passwordHash: hashPassword(password), active: true });
    if (!next.rms.includes(rmName)) next.rms.push(rmName);
  } else if (type === "UPDATE_RM_PASSWORD") {
    const u = next.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (!u) throw new Error("RM account not found.");
    if (!payload.password || String(payload.password).length < 4) throw new Error("Password must be at least 4 characters.");
    u.passwordHash = hashPassword(payload.password);
  } else if (type === "TOGGLE_USER_ACTIVE") {
    const u = next.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (u) u.active = Boolean(payload.active);
  } else if (type === "DELETE_RM_USER") {
    const u = next.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (u) {
      if (next.brokers.some((b) => b.rmName === u.rmName)) throw new Error("Reassign this RM's brokers before deleting.");
      next.users = next.users.filter((x) => x.id !== payload.userId);
      next.rms = next.rms.filter((r) => r !== u.rmName);
    }
  } else if (type === "UPDATE_VP_CREDENTIALS") {
    const vp = next.users.find((x) => x.role === "vp");
    if (!vp) throw new Error("VP account not found.");
    const newUname = (payload.username || vp.username).trim().toLowerCase();
    if (newUname !== vp.username && next.users.some((x) => x.username.toLowerCase() === newUname)) throw new Error("Username already taken.");
    vp.username = newUname;
    if (payload.password && String(payload.password).length >= 4) vp.passwordHash = hashPassword(payload.password);
  } else if (type === "MERGE_IMPORT" && payload.state) {
    const inc = payload.state;
    (inc.rms || []).forEach((rm) => { if (rm && !next.rms.includes(rm)) next.rms.push(rm); });
    (inc.brokers || []).forEach((incB) => {
      const existing = next.brokers.find((b) => b.id === incB.id || ((b.companyName || "").toLowerCase() === (incB.companyName || "").toLowerCase() && b.rmName === incB.rmName));
      if (!existing) next.brokers.push(incB);
      else {
        MILESTONE_CODES.forEach((c) => {
          const incMs = (incB.milestones || {})[c];
          const curMs = (existing.milestones || {})[c];
          if (incMs && incMs.completed && (!curMs || !curMs.completed)) existing.milestones[c] = incMs;
        });
      }
    });
    const knownDr = new Set((next.dailyReports || []).map((d) => d.id));
    (inc.dailyReports || []).forEach((d) => { if (!knownDr.has(d.id)) next.dailyReports.push(d); });
    next.isSample = false;
  }

  return next;
}

async function readOrSeedDb() {
  const { blobs } = await list({ prefix: STATE_PREFIX });
  if (!blobs || blobs.length === 0) {
    const initial = createInitialSampleDb();
    await saveDb(initial, []);
    return { db: initial, blobs: [] };
  }
  blobs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  const resp = await fetch(blobs[0].url, { cache: "no-store" });
  const db = await resp.json();
  if (!Array.isArray(db.users) || db.users.length === 0) {
    db.users = createDefaultUsers();
    await saveDb(db, blobs);
  }
  return { db, blobs };
}

async function saveDb(db, oldBlobs) {
  await put(`${STATE_PREFIX}.json`, JSON.stringify(db), {
    access: "public",
    addRandomSuffix: true,
    contentType: "application/json",
    cacheControlMaxAge: 0
  });
  if (oldBlobs && oldBlobs.length > 1) {
    await del(oldBlobs.slice(1).map((b) => b.url)).catch(() => {});
  }
}

function getAuthUser(req, db) {
  const hdr = req.headers.authorization || "";
  const token = hdr.startsWith("Bearer ") ? hdr.slice(7).trim() : "";
  const claims = verifyToken(token);
  if (!claims) return null;
  const user = (db.users || []).find((u) => u.id === claims.id && u.active !== false);
  return user || null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({ ok: false, error: "Vercel Blob storage not connected." });
  }

  try {
    // Public health ping (no data leaked)
    if (req.method === "GET" && (req.query?.ping === "1" || String(req.url || "").includes("ping=1"))) {
      return res.status(200).json({ ok: true, mode: "vercel-blob" });
    }

    const { db, blobs } = await readOrSeedDb();

    if (req.method === "GET") {
      const user = getAuthUser(req, db);
      if (!user) return res.status(401).json({ ok: false, error: "Authentication required." });
      return res.status(200).json({
        ok: true,
        user: stripSecrets([user])[0],
        state: scopeStateForUser(db, user)
      });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const { type, payload = {} } = body;

      if (type === "LOGIN") {
        const uname = String(payload.username || "").trim().toLowerCase();
        const pw = String(payload.password || "");
        const portalRole = payload.portalRole === "vp" ? "vp" : "rm";
        const user = (db.users || []).find((u) => u.username.toLowerCase() === uname);
        if (!user || user.active === false) {
          return res.status(401).json({ ok: false, error: "Account not found or disabled." });
        }
        if (user.role !== portalRole) {
          return res.status(403).json({
            ok: false,
            error: portalRole === "vp"
              ? "Access denied: This account is an RM account, not a VP Sales account."
              : "Please sign in through the VP Sales Login portal for VP accounts."
          });
        }
        if (user.passwordHash !== hashPassword(pw)) {
          return res.status(401).json({ ok: false, error: "Incorrect password." });
        }
        const safeUser = stripSecrets([user])[0];
        const token = signToken({ id: user.id, role: user.role, rmName: user.rmName || "", iat: Date.now() });
        return res.status(200).json({
          ok: true,
          token,
          user: safeUser,
          state: scopeStateForUser(db, user)
        });
      }

      const user = getAuthUser(req, db);
      if (!user) return res.status(401).json({ ok: false, error: "Authentication required." });

      const updated = applyAction(db, user, type, payload);
      await saveDb(updated, blobs);

      const refreshedUser = updated.users.find((u) => u.id === user.id) || user;
      const respObj = {
        ok: true,
        user: stripSecrets([refreshedUser])[0],
        state: scopeStateForUser(updated, refreshedUser)
      };
      if (type === "UPDATE_VP_CREDENTIALS") {
        respObj.token = signToken({ id: refreshedUser.id, role: refreshedUser.role, rmName: "", iat: Date.now() });
      }
      return res.status(200).json(respObj);
    }

    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  } catch (err) {
    return res.status(err.status || 400).json({ ok: false, error: err?.message || "Request error" });
  }
}
