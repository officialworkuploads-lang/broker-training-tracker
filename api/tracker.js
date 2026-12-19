import crypto from "node:crypto";
import { put, list, del } from "@vercel/blob";

const MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"];
const PASSWORD_SALT = "bt_v1:";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const META_PREFIX = "tracker/v2/meta/";
const BROKER_PREFIX = "tracker/v2/brokers/";
const DAILY_PREFIX = "tracker/v2/daily/";
const LEGACY_STATE_PREFIX = "tracker/state";

function nowISO() {
  return new Date().toISOString();
}

function hashPassword(password) {
  return crypto.createHash("sha256").update(PASSWORD_SALT + String(password || "")).digest("hex");
}

function getSigningSecret() {
  return process.env.TRACKER_AUTH_SECRET || process.env.BLOB_READ_WRITE_TOKEN || "bt_fallback_signing_key_v2";
}

function getEncryptionKey() {
  return crypto.createHash("sha256").update("bt_enc_v2:" + getSigningSecret()).digest();
}

function encryptJson(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(obj), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    enc: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: encrypted.toString("base64")
  });
}

function decryptJson(rawObj) {
  if (!rawObj || typeof rawObj !== "object") return null;
  if (rawObj.enc !== "aes-256-gcm") return rawObj; // Backwards-compatible with legacy unencrypted JSON
  const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), Buffer.from(rawObj.iv, "base64"));
  decipher.setAuthTag(Buffer.from(rawObj.tag, "base64"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(rawObj.data, "base64")), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8"));
}

function signToken(user) {
  const payloadObj = {
    id: user.id,
    role: user.role,
    rmName: user.rmName || "",
    pwVer: String(user.passwordHash || "").slice(0, 8),
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS
  };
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
    const claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (claims.exp && Date.now() > Number(claims.exp)) return null;
    return claims;
  } catch {
    return null;
  }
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

function createInitialSampleDb() {
  const ts = nowISO();
  return {
    isSample: false,
    users: createDefaultUsers(),
    rms: [...DEFAULT_RM_NAMES],
    brokers: [],
    dailyReports: [],
    updatedAt: ts
  };
}

function safeKey(str) {
  return String(str || "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

/* ---------- Per-Entity Encrypted Vercel Blob Store ---------- */
async function listAllBlobs(prefix) {
  const all = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    all.push(...(page.blobs || []));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return all;
}

async function fetchBlobJson(url) {
  const resp = await fetch(url, { cache: "no-store" });
  if (!resp.ok) return null;
  const raw = await resp.json();
  return decryptJson(raw);
}

async function putEncryptedEntity(prefixFolder, entityKey, obj) {
  const folder = `${prefixFolder}${safeKey(entityKey)}/`;
  const oldBlobs = await listAllBlobs(folder);
  await put(`${folder}v.json`, encryptJson(obj), {
    access: "public",
    addRandomSuffix: true,
    contentType: "application/json",
    cacheControlMaxAge: 0
  });
  if (oldBlobs.length > 0) {
    await del(oldBlobs.map((b) => b.url)).catch(() => {});
  }
}

async function deleteEntityFolder(prefixFolder, entityKey) {
  const oldBlobs = await listAllBlobs(`${prefixFolder}${safeKey(entityKey)}/`);
  if (oldBlobs.length > 0) {
    await del(oldBlobs.map((b) => b.url)).catch(() => {});
  }
}

function latestPerFolder(blobs, basePrefix) {
  const byFolder = new Map();
  for (const b of blobs) {
    const rel = b.pathname.slice(basePrefix.length);
    const folder = rel.split("/")[0];
    if (!folder) continue;
    const prev = byFolder.get(folder);
    if (!prev || new Date(b.uploadedAt).getTime() > new Date(prev.uploadedAt).getTime()) {
      byFolder.set(folder, b);
    }
  }
  return Array.from(byFolder.values());
}

async function persistFullDb(db) {
  const meta = { isSample: Boolean(db.isSample), users: db.users, rms: db.rms, updatedAt: db.updatedAt || nowISO() };
  await putEncryptedEntity(META_PREFIX, "core", meta);
  await Promise.all([
    ...(db.brokers || []).map((b) => putEncryptedEntity(BROKER_PREFIX, b.id, b)),
    ...(db.dailyReports || []).map((d) => putEncryptedEntity(DAILY_PREFIX, d.id, d))
  ]);
}

async function readOrSeedDb() {
  const [metaBlobs, brokerBlobs, dailyBlobs] = await Promise.all([
    listAllBlobs(META_PREFIX),
    listAllBlobs(BROKER_PREFIX),
    listAllBlobs(DAILY_PREFIX)
  ]);

  const latestMeta = latestPerFolder(metaBlobs, META_PREFIX)[0];
  if (!latestMeta) {
    // Check if legacy single-blob state exists and migrate transparently
    const legacyBlobs = await listAllBlobs(LEGACY_STATE_PREFIX);
    let seedDb;
    if (legacyBlobs.length > 0) {
      legacyBlobs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
      seedDb = (await fetchBlobJson(legacyBlobs[0].url)) || createInitialSampleDb();
      if (!Array.isArray(seedDb.users) || !seedDb.users.length) seedDb.users = createDefaultUsers();
      await persistFullDb(seedDb);
      await del(legacyBlobs.map((b) => b.url)).catch(() => {});
    } else {
      seedDb = createInitialSampleDb();
      await persistFullDb(seedDb);
    }
    return seedDb;
  }

  const meta = (await fetchBlobJson(latestMeta.url)) || { isSample: false, users: createDefaultUsers(), rms: ["RM 1", "RM 2", "RM 3"], updatedAt: nowISO() };
  if (!Array.isArray(meta.users) || meta.users.length === 0) meta.users = createDefaultUsers();

  const latestBrokers = latestPerFolder(brokerBlobs, BROKER_PREFIX);
  const latestDaily = latestPerFolder(dailyBlobs, DAILY_PREFIX);

  const [brokers, dailyReports] = await Promise.all([
    Promise.all(latestBrokers.map((b) => fetchBlobJson(b.url))),
    Promise.all(latestDaily.map((d) => fetchBlobJson(d.url)))
  ]);

  const cleanBrokers = brokers.filter(Boolean).sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  const cleanDaily = dailyReports.filter(Boolean).sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  return {
    isSample: Boolean(meta.isSample),
    users: meta.users,
    rms: Array.isArray(meta.rms) ? meta.rms : [],
    brokers: cleanBrokers,
    dailyReports: cleanDaily,
    updatedAt: meta.updatedAt || nowISO()
  };
}

function stripSecrets(users) {
  return (users || []).map((u) => ({
    id: u.id, role: u.role, username: u.username, displayName: u.displayName, rmName: u.rmName || "", active: u.active !== false
  }));
}

function deriveActiveRms(users, brokers) {
  const set = new Set();
  (users || []).forEach((u) => { if (u.role === "rm" && u.rmName) set.add(u.rmName); });
  (brokers || []).forEach((b) => { if (b.rmName) set.add(b.rmName); });
  return Array.from(set);
}

function scopeStateForUser(db, user) {
  if (user.role === "vp") {
    const brokers = db.brokers || [];
    const users = stripSecrets(db.users);
    return {
      isSample: Boolean(db.isSample),
      rms: deriveActiveRms(users, brokers),
      users,
      brokers,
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

function getAuthUser(req, db) {
  const hdr = req.headers.authorization || "";
  const token = hdr.startsWith("Bearer ") ? hdr.slice(7).trim() : "";
  const claims = verifyToken(token);
  if (!claims) return null;
  const user = (db.users || []).find((u) => u.id === claims.id && u.active !== false);
  if (!user) return null;
  if (claims.pwVer && claims.pwVer !== String(user.passwordHash || "").slice(0, 8)) return null;
  return user;
}

function recalcMilestone(ms) {
  const sessions = Array.isArray(ms.sessions) ? ms.sessions : [];
  if (sessions.length === 0) {
    return { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
  }
  const latest = sessions[sessions.length - 1];
  return {
    completed: true,
    date: latest.date || "",
    evidence: latest.evidence || "",
    remarks: latest.remarks || ms.remarks || "",
    attendeeCount: sessions.reduce((sum, s) => sum + (Number(s.count) || 0), 0),
    sessions
  };
}

function makeErr(msg, status) {
  const err = new Error(msg);
  err.status = status || 400;
  return err;
}

async function applyAndPersist(db, user, type, payload = {}) {
  const isVP = user.role === "vp";
  const isRM = user.role === "rm";
  const ts = nowISO();

  const vpOnly = [
    "REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "DELETE_MILESTONE_SESSION",
    "UPDATE_RMS", "MERGE_IMPORT", "CREATE_RM_USER", "RENAME_RM_USER",
    "UPDATE_RM_PASSWORD", "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"
  ];
  if (vpOnly.includes(type) && !isVP) throw makeErr("Forbidden: VP access required.", 403);

  const saveMeta = async () => {
    db.updatedAt = ts;
    await putEncryptedEntity(META_PREFIX, "core", {
      isSample: Boolean(db.isSample), users: db.users, rms: db.rms, updatedAt: db.updatedAt
    });
  };

  if (type === "REPLACE_ALL" && payload.state) {
    const oldBrokerBlobs = await listAllBlobs(BROKER_PREFIX);
    const oldDailyBlobs = await listAllBlobs(DAILY_PREFIX);
    const toDelete = [...oldBrokerBlobs, ...oldDailyBlobs].map((b) => b.url);
    if (toDelete.length) await del(toDelete).catch(() => {});

    db.isSample = Boolean(payload.state.isSample);
    db.rms = Array.isArray(payload.state.rms) && payload.state.rms.length ? payload.state.rms : db.rms;
    db.brokers = Array.isArray(payload.state.brokers) ? payload.state.brokers : [];
    db.dailyReports = Array.isArray(payload.state.dailyReports) ? payload.state.dailyReports : [];
    db.updatedAt = ts;
    await persistFullDb(db);
    return db;
  }

  if (type === "UPSERT_BROKER" && payload.broker) {
    const b = { ...payload.broker };
    b.companyName = String(b.companyName || "").trim();
    if (!b.companyName) throw makeErr("Broker Company Name is required.");
    if (isRM) b.rmName = user.rmName;

    const idx = db.brokers.findIndex((x) => x.id === b.id);
    const dup = db.brokers.find((x) => x.id !== b.id && (x.companyName || "").trim().toLowerCase() === b.companyName.toLowerCase());
    if (dup) {
      throw makeErr(`"${b.companyName}" is already registered under ${dup.rmName}. Each broker company can only be mapped to one RM.`);
    }

    if (idx >= 0) {
      if (isRM && db.brokers[idx].rmName !== user.rmName) throw makeErr("Forbidden: Cannot edit another RM's broker.", 403);
      b.updatedAt = ts;
      db.brokers[idx] = b;
    } else {
      b.createdAt = b.createdAt || ts;
      b.updatedAt = ts;
      db.brokers.push(b);
    }
    if (b.rmName && !db.rms.includes(b.rmName)) db.rms.push(b.rmName);
    db.isSample = false;
    await putEncryptedEntity(BROKER_PREFIX, b.id, b);
    await saveMeta();
    return db;
  }

  if (type === "BULK_ADD_BROKERS" && Array.isArray(payload.brokers)) {
    const added = [];
    for (const raw of payload.brokers) {
      const b = { ...raw };
      b.companyName = String(b.companyName || "").trim();
      if (!b.companyName) continue;
      if (isRM) b.rmName = user.rmName;
      const dup = db.brokers.find((x) => (x.companyName || "").trim().toLowerCase() === b.companyName.toLowerCase());
      if (dup) continue;
      b.createdAt = ts;
      b.updatedAt = ts;
      db.brokers.push(b);
      added.push(b);
      if (b.rmName && !db.rms.includes(b.rmName)) db.rms.push(b.rmName);
    }
    db.isSample = false;
    await Promise.all(added.map((b) => putEncryptedEntity(BROKER_PREFIX, b.id, b)));
    await saveMeta();
    return db;
  }

  if (type === "LOG_MILESTONE" && payload.brokerId && MILESTONE_CODES.includes(payload.code)) {
    const broker = db.brokers.find((x) => x.id === payload.brokerId);
    if (!broker) throw makeErr("Broker not found.", 404);
    if (isRM && broker.rmName !== user.rmName) throw makeErr("Forbidden: Broker belongs to another RM.", 403);
    const ms = broker.milestones[payload.code] || { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
    ms.sessions = Array.isArray(ms.sessions) ? ms.sessions : [];
    ms.sessions.push(payload.session);
    broker.milestones[payload.code] = recalcMilestone(ms);
    if (payload.nextFollowUpDate) broker.nextFollowUpDate = payload.nextFollowUpDate;
    if (payload.brokerRemarks) broker.remarks = payload.brokerRemarks;
    broker.updatedAt = ts;
    db.isSample = false;
    await putEncryptedEntity(BROKER_PREFIX, broker.id, broker);
    await saveMeta();
    return db;
  }

  if (type === "DELETE_MILESTONE_SESSION" && payload.brokerId && MILESTONE_CODES.includes(payload.code)) {
    const broker = db.brokers.find((x) => x.id === payload.brokerId);
    if (!broker) throw makeErr("Broker not found.", 404);
    const ms = broker.milestones[payload.code];
    if (ms && Array.isArray(ms.sessions)) {
      ms.sessions = ms.sessions.filter((s) => s.id !== payload.sessionId);
      broker.milestones[payload.code] = recalcMilestone(ms);
      broker.updatedAt = ts;
      await putEncryptedEntity(BROKER_PREFIX, broker.id, broker);
      await saveMeta();
    }
    return db;
  }

  if (type === "SUBMIT_DAILY" && payload.report) {
    const rmName = isRM ? user.rmName : payload.report.rmName;
    const date = payload.report.date;
    const existingIdx = db.dailyReports.findIndex((d) => d.rmName === rmName && d.date === date);
    const repId = existingIdx >= 0 ? db.dailyReports[existingIdx].id : `dr_${safeKey(rmName)}_${safeKey(date)}`;
    const rep = {
      ...payload.report,
      id: repId,
      rmName,
      updatedAt: ts,
      createdAt: existingIdx >= 0 ? db.dailyReports[existingIdx].createdAt : ts
    };
    if (existingIdx >= 0) db.dailyReports[existingIdx] = rep;
    else db.dailyReports.unshift(rep);
    db.dailyReports.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    const touchedBrokers = [];
    (rep.followUps || []).forEach((fu) => {
      if (fu.brokerCompany && fu.nextDate) {
        const match = db.brokers.find((b) => b.rmName === rmName && (b.companyName || "").toLowerCase() === fu.brokerCompany.toLowerCase());
        if (match) {
          match.nextFollowUpDate = fu.nextDate;
          if (fu.remarks) match.remarks = fu.remarks;
          match.updatedAt = ts;
          touchedBrokers.push(match);
        }
      }
    });
    db.isSample = false;
    await Promise.all([
      putEncryptedEntity(DAILY_PREFIX, rep.id, rep),
      ...touchedBrokers.map((b) => putEncryptedEntity(BROKER_PREFIX, b.id, b))
    ]);
    await saveMeta();
    return db;
  }

  if (type === "REASSIGN_BROKER" && payload.brokerId) {
    const broker = db.brokers.find((x) => x.id === payload.brokerId);
    if (!broker) throw makeErr("Broker not found.", 404);
    const prevRm = broker.rmName;
    broker.rmName = payload.newRm;
    broker.reassignmentLog = broker.reassignmentLog || [];
    broker.reassignmentLog.push({ date: ts.slice(0, 10), from: prevRm, to: payload.newRm, approvedBy: payload.approvedBy || "", reason: payload.reason || "" });
    broker.updatedAt = ts;
    if (payload.newRm && !db.rms.includes(payload.newRm)) db.rms.push(payload.newRm);
    db.isSample = false;
    await putEncryptedEntity(BROKER_PREFIX, broker.id, broker);
    await saveMeta();
    return db;
  }

  if (type === "DELETE_BROKER" && payload.brokerId) {
    db.brokers = db.brokers.filter((x) => x.id !== payload.brokerId);
    await deleteEntityFolder(BROKER_PREFIX, payload.brokerId);
    await saveMeta();
    return db;
  }

  if (type === "CREATE_RM_USER") {
    const rmName = String(payload.rmName || "").trim();
    const username = String(payload.username || "").trim().toLowerCase();
    const password = String(payload.password || "");
    if (!rmName || !username || password.length < 4) throw makeErr("RM Name, Username, and Password (min 4 chars) are required.");
    if (db.users.some((u) => u.username.toLowerCase() === username)) throw makeErr(`Username "${username}" already exists.`);
    if (db.users.some((u) => u.role === "rm" && (u.rmName || "").trim().toLowerCase() === rmName.toLowerCase())) {
      throw makeErr(`An RM account named "${rmName}" already exists (names are case-insensitive).`);
    }
    db.users.push({ id: `usr_${Date.now().toString(36)}`, role: "rm", username, displayName: rmName, rmName, passwordHash: hashPassword(password), active: true });
    if (!db.rms.includes(rmName)) db.rms.push(rmName);
    await saveMeta();
    return db;
  }

  if (type === "RENAME_RM_USER") {
    const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (!u) throw makeErr("RM account not found.", 404);
    const newName = String(payload.newRmName || "").trim();
    if (!newName) throw makeErr("New RM Name is required.");
    if (db.users.some((x) => x.id !== u.id && x.role === "rm" && (x.rmName || "").trim().toLowerCase() === newName.toLowerCase())) {
      throw makeErr(`RM "${newName}" already exists.`);
    }
    const oldName = u.rmName;
    u.rmName = newName;
    u.displayName = newName;
    db.rms = db.rms.map((r) => (r === oldName ? newName : r));
    const changedBrokers = [];
    const changedDaily = [];
    db.brokers.forEach((b) => { if (b.rmName === oldName) { b.rmName = newName; b.updatedAt = ts; changedBrokers.push(b); } });
    db.dailyReports.forEach((d) => { if (d.rmName === oldName) { d.rmName = newName; changedDaily.push(d); } });
    await Promise.all([
      ...changedBrokers.map((b) => putEncryptedEntity(BROKER_PREFIX, b.id, b)),
      ...changedDaily.map((d) => putEncryptedEntity(DAILY_PREFIX, d.id, d))
    ]);
    await saveMeta();
    return db;
  }

  if (type === "UPDATE_RM_PASSWORD") {
    const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (!u) throw makeErr("RM account not found.", 404);
    if (!payload.password || String(payload.password).length < 4) throw makeErr("Password must be at least 4 characters.");
    u.passwordHash = hashPassword(payload.password);
    await saveMeta();
    return db;
  }

  if (type === "TOGGLE_USER_ACTIVE") {
    const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (u) u.active = Boolean(payload.active);
    await saveMeta();
    return db;
  }

  if (type === "DELETE_RM_USER") {
    const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (u) {
      if (db.brokers.some((b) => b.rmName === u.rmName)) throw makeErr("Reassign this RM's brokers before deleting.");
      db.users = db.users.filter((x) => x.id !== payload.userId);
      db.rms = db.rms.filter((r) => r !== u.rmName);
      await saveMeta();
    }
    return db;
  }

  if (type === "UPDATE_VP_CREDENTIALS") {
    const vp = db.users.find((x) => x.role === "vp");
    if (!vp) throw makeErr("VP account not found.", 404);
    const newUname = String(payload.username || vp.username).trim().toLowerCase();
    if (newUname !== vp.username && db.users.some((x) => x.username.toLowerCase() === newUname)) throw makeErr("Username already taken.");
    vp.username = newUname;
    if (payload.password && String(payload.password).length >= 4) vp.passwordHash = hashPassword(payload.password);
    db.isSample = false;
    await saveMeta();
    return db;
  }

  if (type === "MERGE_IMPORT" && payload.state) {
    const inc = payload.state;
    const touchedBrokers = [];
    const touchedDaily = [];
    (inc.rms || []).forEach((rm) => { if (rm && !db.rms.includes(rm)) db.rms.push(rm); });
    (inc.brokers || []).forEach((incB) => {
      const existing = db.brokers.find((b) => b.id === incB.id || (b.companyName || "").toLowerCase() === (incB.companyName || "").toLowerCase());
      if (!existing) {
        db.brokers.push(incB);
        touchedBrokers.push(incB);
      } else {
        MILESTONE_CODES.forEach((c) => {
          const incMs = (incB.milestones || {})[c];
          const curMs = (existing.milestones || {})[c];
          if (incMs && incMs.completed && (!curMs || !curMs.completed)) existing.milestones[c] = incMs;
        });
        touchedBrokers.push(existing);
      }
    });
    const knownDr = new Set((db.dailyReports || []).map((d) => d.id));
    (inc.dailyReports || []).forEach((d) => {
      if (!knownDr.has(d.id)) { db.dailyReports.push(d); touchedDaily.push(d); }
    });
    db.isSample = false;
    await Promise.all([
      ...touchedBrokers.map((b) => putEncryptedEntity(BROKER_PREFIX, b.id, b)),
      ...touchedDaily.map((d) => putEncryptedEntity(DAILY_PREFIX, d.id, d))
    ]);
    await saveMeta();
    return db;
  }

  return db;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({ ok: false, error: "Vercel Blob storage not connected." });
  }

  try {
    const db = await readOrSeedDb();

    if (req.method === "GET" && (req.query?.ping === "1" || String(req.url || "").includes("ping=1"))) {
      const vp = (db.users || []).find((u) => u.role === "vp");
      const hasDefaultVpPw = Boolean(vp && vp.passwordHash === hashPassword("vp@2026"));
      return res.status(200).json({ ok: true, mode: "vercel-blob", showDemoCreds: Boolean(db.isSample && hasDefaultVpPw) });
    }

    if (req.method === "GET") {
      const user = getAuthUser(req, db);
      if (!user) return res.status(401).json({ ok: false, error: "Session expired or invalid. Please sign in again." });
      return res.status(200).json({ ok: true, user: stripSecrets([user])[0], state: scopeStateForUser(db, user) });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const { type, payload = {} } = body;

      if (type === "LOGIN") {
        const uname = String(payload.username || "").trim().toLowerCase();
        const pw = String(payload.password || "");
        const portalRole = payload.portalRole === "vp" ? "vp" : "rm";
        const user = (db.users || []).find((u) => u.username.toLowerCase() === uname);
        if (!user || user.active === false) return res.status(401).json({ ok: false, error: "Account not found or disabled." });
        if (user.role !== portalRole) {
          return res.status(403).json({
            ok: false,
            error: portalRole === "vp"
              ? "Access denied: This account is an RM account, not a VP Sales account."
              : "Please sign in through the VP Sales Login portal for VP accounts."
          });
        }
        if (user.passwordHash !== hashPassword(pw)) return res.status(401).json({ ok: false, error: "Incorrect password." });
        return res.status(200).json({
          ok: true,
          token: signToken(user),
          user: stripSecrets([user])[0],
          state: scopeStateForUser(db, user)
        });
      }

      const user = getAuthUser(req, db);
      if (!user) return res.status(401).json({ ok: false, error: "Session expired or invalid. Please sign in again." });

      const updated = await applyAndPersist(db, user, type, payload);
      const refreshedUser = updated.users.find((u) => u.id === user.id) || user;
      const respObj = { ok: true, user: stripSecrets([refreshedUser])[0], state: scopeStateForUser(updated, refreshedUser) };
      if (type === "UPDATE_VP_CREDENTIALS") respObj.token = signToken(refreshedUser);
      return res.status(200).json(respObj);
    }

    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  } catch (err) {
    return res.status(err.status || 400).json({ ok: false, error: err?.message || "Request error" });
  }
}
