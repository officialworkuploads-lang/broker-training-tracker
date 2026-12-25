import crypto from "node:crypto";
import { put, list, del } from "@vercel/blob";

const MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"];
const PASSWORD_SALT = "bt_v1:";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const META_PREFIX = "tracker/v2/meta/";
const BROKER_PREFIX = "tracker/v2/brokers/";
const DAILY_PREFIX = "tracker/v2/daily/";
const LEGACY_STATE_PREFIX = "tracker/state";

const DEFAULT_RM_NAMES = [
  "UTTAM", "DIVYA", "ANKUR", "LOKESH", "GAUTAM", "ASHWIN",
  "TANYA", "MEENAKSHI", "SHEEBA", "SHIVAM", "PRASHANT", "NEHA", "JENNY"
];

function nowISO() {
  return new Date().toISOString();
}

function hashPassword(password) {
  return crypto.createHash("sha256").update(PASSWORD_SALT + String(password || "")).digest("hex");
}

function getSigningSecret() {
  return (
    process.env.TRACKER_AUTH_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.BLOB_READ_WRITE_TOKEN ||
    "bt_fallback_signing_key_v2"
  );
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

function decryptJsonWithSecret(rawObj, secretStr) {
  if (!rawObj || typeof rawObj !== "object") return null;
  if (rawObj.enc !== "aes-256-gcm") return rawObj;
  const key = crypto.createHash("sha256").update("bt_enc_v2:" + secretStr).digest();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(rawObj.iv, "base64"));
  decipher.setAuthTag(Buffer.from(rawObj.tag, "base64"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(rawObj.data, "base64")), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8"));
}

function decryptJson(rawObj) {
  return decryptJsonWithSecret(rawObj, getSigningSecret());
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

function createDefaultUsers() {
  return [
    { id: "usr_vp", role: "vp", username: "vp", displayName: "VP Sales", rmName: "", passwordHash: hashPassword("vp@2026"), active: true },
    ...DEFAULT_RM_NAMES.map((name) => {
      const u = name.toLowerCase();
      return { id: `usr_${u}`, role: "rm", username: u, displayName: name, rmName: name, passwordHash: hashPassword(`${u}@123`), active: true };
    })
  ];
}

function createInitialDb() {
  return {
    isSample: false,
    users: createDefaultUsers(),
    rms: [...DEFAULT_RM_NAMES],
    brokers: [],
    dailyReports: [],
    updatedAt: nowISO()
  };
}

function safeKey(str) {
  return String(str || "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

function makeErr(msg, status) {
  const err = new Error(msg);
  err.status = status || 400;
  return err;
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

/* =========================================================================
   BACKEND ADAPTER A: SUPABASE POSTGRESQL (FREE TIER — ZERO EXTRA DEPS)
   Activates automatically when SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY are set
   ========================================================================= */
function hasSupabase() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function sbReq(path, { method = "GET", body, prefer } = {}) {
  const base = process.env.SUPABASE_URL.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: "application/json"
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (prefer) headers["Prefer"] = prefer;

  const res = await fetch(`${base}/rest/v1/${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store"
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let parsedMsg = errText;
    try { parsedMsg = JSON.parse(errText).message || errText; } catch {}
    throw makeErr(`Supabase error (${res.status}): ${parsedMsg}`, res.status >= 400 && res.status < 500 ? 400 : 500);
  }
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

function userToRow(u) {
  return {
    id: u.id,
    role: u.role,
    username: u.username,
    display_name: u.displayName,
    rm_name: u.rmName || "",
    password_hash: u.passwordHash,
    active: u.active !== false,
    updated_at: nowISO()
  };
}

function rowToUser(r) {
  return {
    id: r.id,
    role: r.role,
    username: r.username,
    displayName: r.display_name,
    rmName: r.rm_name || "",
    passwordHash: r.password_hash,
    active: r.active !== false
  };
}

function brokerToRow(b) {
  return {
    id: b.id,
    rm_name: b.rmName || "",
    company_name: b.companyName || "",
    contact_person: b.contactPerson || "",
    contact_details: b.contactDetails || "",
    next_follow_up_date: b.nextFollowUpDate || "",
    remarks: b.remarks || "",
    milestones: b.milestones || {},
    reassignment_log: Array.isArray(b.reassignmentLog) ? b.reassignmentLog : [],
    created_at: b.createdAt || nowISO(),
    updated_at: b.updatedAt || nowISO()
  };
}

function rowToBroker(r) {
  return {
    id: r.id,
    rmName: r.rm_name || "",
    companyName: r.company_name || "",
    contactPerson: r.contact_person || "",
    contactDetails: r.contact_details || "",
    nextFollowUpDate: r.next_follow_up_date || "",
    remarks: r.remarks || "",
    milestones: r.milestones || {},
    reassignmentLog: Array.isArray(r.reassignment_log) ? r.reassignment_log : [],
    createdAt: r.created_at || nowISO(),
    updatedAt: r.updated_at || nowISO()
  };
}

function dailyToRow(d) {
  return {
    id: d.id,
    report_date: d.date,
    rm_name: d.rmName,
    total_channel_partners: Number(d.totalChannelPartners) || 0,
    new_contacted: Number(d.newContacted) || 0,
    counts: d.counts || { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 },
    total_attendees: Number(d.totalAttendees) || 0,
    fully_trained_count: Number(d.fullyTrainedCount) || 0,
    pending_count: Number(d.pendingCount) || 0,
    follow_ups: Array.isArray(d.followUps) ? d.followUps : [],
    remarks: d.remarks || "",
    signature: d.signature || "",
    created_at: d.createdAt || nowISO(),
    updated_at: d.updatedAt || nowISO()
  };
}

function rowToDaily(r) {
  return {
    id: r.id,
    date: r.report_date,
    rmName: r.rm_name,
    totalChannelPartners: Number(r.total_channel_partners) || 0,
    newContacted: Number(r.new_contacted) || 0,
    counts: r.counts || { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 },
    totalAttendees: Number(r.total_attendees) || 0,
    fullyTrainedCount: Number(r.fully_trained_count) || 0,
    pendingCount: Number(r.pending_count) || 0,
    followUps: Array.isArray(r.follow_ups) ? r.follow_ups : [],
    remarks: r.remarks || "",
    signature: r.signature || "",
    createdAt: r.created_at || nowISO(),
    updatedAt: r.updated_at || nowISO()
  };
}

const SupabaseAdapter = {
  mode: "supabase-postgres",

  async readOrSeedDb() {
    let [uRows, bRows, dRows] = await Promise.all([
      sbReq("tracker_users?select=*&order=created_at.asc"),
      sbReq("tracker_brokers?select=*&order=created_at.asc"),
      sbReq("tracker_daily_reports?select=*&order=report_date.desc")
    ]);

    if (!Array.isArray(uRows) || uRows.length === 0) {
      const defaults = createDefaultUsers();
      await sbReq("tracker_users", {
        method: "POST",
        body: defaults.map(userToRow),
        prefer: "resolution=merge-duplicates"
      });
      uRows = await sbReq("tracker_users?select=*&order=created_at.asc");
    }

    const users = (uRows || []).map(rowToUser);
    const brokers = (bRows || []).map(rowToBroker);
    const dailyReports = (dRows || []).map(rowToDaily);
    const latestTs = [
      ...brokers.map((b) => b.updatedAt || ""),
      ...dailyReports.map((d) => d.updatedAt || "")
    ].sort().pop() || nowISO();

    return {
      isSample: false,
      users,
      rms: deriveActiveRms(users, brokers),
      brokers,
      dailyReports,
      updatedAt: latestTs
    };
  },

  async saveUser(u) {
    await sbReq("tracker_users?on_conflict=id", {
      method: "POST",
      body: userToRow(u),
      prefer: "resolution=merge-duplicates"
    });
  },

  async deleteUser(userId) {
    await sbReq(`tracker_users?id=eq.${encodeURIComponent(userId)}`, { method: "DELETE" });
  },

  async saveBrokers(listBrokers) {
    if (!listBrokers.length) return;
    await sbReq("tracker_brokers?on_conflict=id", {
      method: "POST",
      body: listBrokers.map(brokerToRow),
      prefer: "resolution=merge-duplicates"
    });
  },

  async deleteBroker(brokerId) {
    await sbReq(`tracker_brokers?id=eq.${encodeURIComponent(brokerId)}`, { method: "DELETE" });
  },

  async saveDailyReports(listReports) {
    if (!listReports.length) return;
    await sbReq("tracker_daily_reports?on_conflict=id", {
      method: "POST",
      body: listReports.map(dailyToRow),
      prefer: "resolution=merge-duplicates"
    });
  },

  async clearBrokersAndDaily() {
    await Promise.all([
      sbReq("tracker_brokers?id=neq.__none__", { method: "DELETE" }),
      sbReq("tracker_daily_reports?id=neq.__none__", { method: "DELETE" })
    ]);
  },

  async saveMeta() {
    // Metadata lives relationally in tracker_users — no extra meta row needed
  }
};

/* =========================================================================
   BACKEND ADAPTER B: ENCRYPTED PER-ENTITY VERCEL BLOB (FALLBACK)
   ========================================================================= */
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
  return decryptJson(await resp.json());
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
  if (oldBlobs.length > 0) await del(oldBlobs.map((b) => b.url)).catch(() => {});
}

async function deleteEntityFolder(prefixFolder, entityKey) {
  const oldBlobs = await listAllBlobs(`${prefixFolder}${safeKey(entityKey)}/`);
  if (oldBlobs.length > 0) await del(oldBlobs.map((b) => b.url)).catch(() => {});
}

function latestPerFolder(blobs, basePrefix) {
  const byFolder = new Map();
  for (const b of blobs) {
    const folder = b.pathname.slice(basePrefix.length).split("/")[0];
    if (!folder) continue;
    const prev = byFolder.get(folder);
    if (!prev || new Date(b.uploadedAt).getTime() > new Date(prev.uploadedAt).getTime()) {
      byFolder.set(folder, b);
    }
  }
  return Array.from(byFolder.values());
}

const VercelBlobAdapter = {
  mode: "vercel-blob",

  async readOrSeedDb() {
    const [metaBlobs, brokerBlobs, dailyBlobs] = await Promise.all([
      listAllBlobs(META_PREFIX),
      listAllBlobs(BROKER_PREFIX),
      listAllBlobs(DAILY_PREFIX)
    ]);

    const latestMeta = latestPerFolder(metaBlobs, META_PREFIX)[0];
    if (!latestMeta) {
      const legacyBlobs = await listAllBlobs(LEGACY_STATE_PREFIX);
      let seedDb;
      if (legacyBlobs.length > 0) {
        legacyBlobs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
        seedDb = (await fetchBlobJson(legacyBlobs[0].url)) || createInitialDb();
        if (!Array.isArray(seedDb.users) || !seedDb.users.length) seedDb.users = createDefaultUsers();
        await this.saveMeta(seedDb);
        await this.saveBrokers(seedDb.brokers || []);
        await this.saveDailyReports(seedDb.dailyReports || []);
        await del(legacyBlobs.map((b) => b.url)).catch(() => {});
      } else {
        seedDb = createInitialDb();
        await this.saveMeta(seedDb);
      }
      return seedDb;
    }

    const meta = (await fetchBlobJson(latestMeta.url)) || createInitialDb();
    if (!Array.isArray(meta.users) || meta.users.length === 0) meta.users = createDefaultUsers();

    const [brokers, dailyReports] = await Promise.all([
      Promise.all(latestPerFolder(brokerBlobs, BROKER_PREFIX).map((b) => fetchBlobJson(b.url))),
      Promise.all(latestPerFolder(dailyBlobs, DAILY_PREFIX).map((d) => fetchBlobJson(d.url)))
    ]);

    return {
      isSample: Boolean(meta.isSample),
      users: meta.users,
      rms: Array.isArray(meta.rms) ? meta.rms : [],
      brokers: brokers.filter(Boolean).sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || "")),
      dailyReports: dailyReports.filter(Boolean).sort((a, b) => (b.date || "").localeCompare(a.date || "")),
      updatedAt: meta.updatedAt || nowISO()
    };
  },

  async saveMeta(db) {
    await putEncryptedEntity(META_PREFIX, "core", {
      isSample: Boolean(db.isSample), users: db.users, rms: db.rms, updatedAt: db.updatedAt || nowISO()
    });
  },

  async saveUser(_u, db) { await this.saveMeta(db); },
  async deleteUser(_uid, db) { await this.saveMeta(db); },
  async saveBrokers(listBrokers) {
    await Promise.all(listBrokers.map((b) => putEncryptedEntity(BROKER_PREFIX, b.id, b)));
  },
  async deleteBroker(brokerId) { await deleteEntityFolder(BROKER_PREFIX, brokerId); },
  async saveDailyReports(listReports) {
    await Promise.all(listReports.map((d) => putEncryptedEntity(DAILY_PREFIX, d.id, d)));
  },
  async clearBrokersAndDaily() {
    const [bBlobs, dBlobs] = await Promise.all([listAllBlobs(BROKER_PREFIX), listAllBlobs(DAILY_PREFIX)]);
    const urls = [...bBlobs, ...dBlobs].map((x) => x.url);
    if (urls.length) await del(urls).catch(() => {});
  }
};

/* =========================================================================
   UNIFIED ROLE-ISOLATED BUSINESS ACTIONS
   ========================================================================= */
async function applyAndPersist(adapter, db, user, type, payload = {}) {
  const isVP = user.role === "vp";
  const isRM = user.role === "rm";
  const ts = nowISO();

  const vpOnly = [
    "REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "DELETE_MILESTONE_SESSION",
    "UPDATE_RMS", "MERGE_IMPORT", "IMPORT_LEGACY_BLOBS", "CREATE_RM_USER", "RENAME_RM_USER",
    "UPDATE_RM_PASSWORD", "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"
  ];
  if (vpOnly.includes(type) && !isVP) throw makeErr("Forbidden: VP access required.", 403);

  db.updatedAt = ts;

  if (type === "REPLACE_ALL" && payload.state) {
    await adapter.clearBrokersAndDaily();
    db.isSample = Boolean(payload.state.isSample);
    db.brokers = Array.isArray(payload.state.brokers) ? payload.state.brokers : [];
    db.dailyReports = Array.isArray(payload.state.dailyReports) ? payload.state.dailyReports : [];
    db.rms = deriveActiveRms(db.users, db.brokers);
    await Promise.all([
      adapter.saveBrokers(db.brokers),
      adapter.saveDailyReports(db.dailyReports),
      adapter.saveMeta(db)
    ]);
    return db;
  }

  if (type === "UPSERT_BROKER" && payload.broker) {
    const b = { ...payload.broker };
    b.companyName = String(b.companyName || "").trim();
    if (!b.companyName) throw makeErr("Broker Company Name is required.");
    if (isRM) b.rmName = user.rmName;

    const dup = db.brokers.find((x) => x.id !== b.id && (x.companyName || "").trim().toLowerCase() === b.companyName.toLowerCase());
    if (dup) throw makeErr(`"${b.companyName}" is already registered under ${dup.rmName}. Each broker company can only be mapped to one RM.`);

    const idx = db.brokers.findIndex((x) => x.id === b.id);
    if (idx >= 0) {
      if (isRM && db.brokers[idx].rmName !== user.rmName) throw makeErr("Forbidden: Cannot edit another RM's broker.", 403);
      b.updatedAt = ts;
      db.brokers[idx] = b;
    } else {
      b.createdAt = b.createdAt || ts;
      b.updatedAt = ts;
      db.brokers.push(b);
    }
    db.isSample = false;
    db.rms = deriveActiveRms(db.users, db.brokers);
    await Promise.all([adapter.saveBrokers([b]), adapter.saveMeta(db)]);
    return db;
  }

  if (type === "BULK_ADD_BROKERS" && Array.isArray(payload.brokers)) {
    const added = [];
    for (const raw of payload.brokers) {
      const b = { ...raw };
      b.companyName = String(b.companyName || "").trim();
      if (!b.companyName) continue;
      if (isRM) b.rmName = user.rmName;
      if (db.brokers.some((x) => (x.companyName || "").trim().toLowerCase() === b.companyName.toLowerCase())) continue;
      b.createdAt = ts;
      b.updatedAt = ts;
      db.brokers.push(b);
      added.push(b);
    }
    db.isSample = false;
    db.rms = deriveActiveRms(db.users, db.brokers);
    await Promise.all([adapter.saveBrokers(added), adapter.saveMeta(db)]);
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
    await Promise.all([adapter.saveBrokers([broker]), adapter.saveMeta(db)]);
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
      await Promise.all([adapter.saveBrokers([broker]), adapter.saveMeta(db)]);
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
      adapter.saveDailyReports([rep]),
      adapter.saveBrokers(touchedBrokers),
      adapter.saveMeta(db)
    ]);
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
    db.isSample = false;
    db.rms = deriveActiveRms(db.users, db.brokers);
    await Promise.all([adapter.saveBrokers([broker]), adapter.saveMeta(db)]);
    return db;
  }

  if (type === "DELETE_BROKER" && payload.brokerId) {
    db.brokers = db.brokers.filter((x) => x.id !== payload.brokerId);
    db.rms = deriveActiveRms(db.users, db.brokers);
    await Promise.all([adapter.deleteBroker(payload.brokerId), adapter.saveMeta(db)]);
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
    const newUser = { id: `usr_${Date.now().toString(36)}`, role: "rm", username, displayName: rmName, rmName, passwordHash: hashPassword(password), active: true };
    db.users.push(newUser);
    db.rms = deriveActiveRms(db.users, db.brokers);
    await adapter.saveUser(newUser, db);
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
    const changedBrokers = [];
    const changedDaily = [];
    db.brokers.forEach((b) => { if (b.rmName === oldName) { b.rmName = newName; b.updatedAt = ts; changedBrokers.push(b); } });
    db.dailyReports.forEach((d) => { if (d.rmName === oldName) { d.rmName = newName; d.updatedAt = ts; changedDaily.push(d); } });
    db.rms = deriveActiveRms(db.users, db.brokers);
    await Promise.all([
      adapter.saveUser(u, db),
      adapter.saveBrokers(changedBrokers),
      adapter.saveDailyReports(changedDaily)
    ]);
    return db;
  }

  if (type === "UPDATE_RM_PASSWORD") {
    const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (!u) throw makeErr("RM account not found.", 404);
    if (!payload.password || String(payload.password).length < 4) throw makeErr("Password must be at least 4 characters.");
    u.passwordHash = hashPassword(payload.password);
    await adapter.saveUser(u, db);
    return db;
  }

  if (type === "TOGGLE_USER_ACTIVE") {
    const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (u) {
      u.active = Boolean(payload.active);
      await adapter.saveUser(u, db);
    }
    return db;
  }

  if (type === "DELETE_RM_USER") {
    const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
    if (u) {
      if (db.brokers.some((b) => b.rmName === u.rmName)) throw makeErr("Reassign this RM's brokers before deleting.");
      db.users = db.users.filter((x) => x.id !== payload.userId);
      db.rms = deriveActiveRms(db.users, db.brokers);
      await adapter.deleteUser(u.id, db);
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
    await adapter.saveUser(vp, db);
    return db;
  }

  if (type === "IMPORT_LEGACY_BLOBS") {
    const urls = Array.isArray(payload.urls) && payload.urls.length ? payload.urls : [
      "https://xt1p82ye8yonluwi.public.blob.vercel-storage.com/tracker/v2/brokers/brk_mxu6b8x0_efefb/v-OCBCNPcVkmC9oiRji79XzrvTduiW3G.json",
      "https://xt1p82ye8yonluwi.public.blob.vercel-storage.com/tracker/v2/brokers/brk_mxue4y8p_86zbh/v-J0imgGR1zyiX0bTfYw98oj3SH8usQQ.json"
    ];
    const candidateSecrets = [
      process.env.TRACKER_AUTH_SECRET,
      process.env.BLOB_READ_WRITE_TOKEN,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      "bt_fallback_signing_key_v2"
    ].filter(Boolean);

    const recovered = [];
    const errors = [];
    for (const u of urls) {
      try {
        const r = await fetch(u, { cache: "no-store" });
        if (!r.ok) {
          errors.push(`HTTP ${r.status} on ${u.split("/").slice(-2).join("/")}`);
          continue;
        }
        const raw = await r.json();
        let dec = null;
        for (const sec of candidateSecrets) {
          try { dec = decryptJsonWithSecret(raw, sec); break; } catch {}
        }
        if (dec && dec.companyName) {
          const existing = db.brokers.find(
            (b) => b.id === dec.id || (b.companyName || "").trim().toLowerCase() === dec.companyName.trim().toLowerCase()
          );
          if (!existing) {
            db.brokers.push(dec);
            recovered.push(dec);
          }
        } else {
          errors.push(`Could not decrypt ${u.split("/").slice(-2).join("/")}`);
        }
      } catch (e) {
        errors.push(`${e?.message || "Fetch error"} on ${u.split("/").slice(-2).join("/")}`);
      }
    }
    if (recovered.length > 0) {
      db.rms = deriveActiveRms(db.users, db.brokers);
      await adapter.saveBrokers(recovered);
    } else if (errors.length > 0) {
      throw makeErr(`Could not fetch old Vercel Blobs: ${errors.join("; ")}`, 502);
    }
    return db;
  }

  if (type === "MERGE_IMPORT" && payload.state) {
    const inc = payload.state;
    const touchedBrokers = [];
    const touchedDaily = [];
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
    db.rms = deriveActiveRms(db.users, db.brokers);
    await Promise.all([
      adapter.saveBrokers(touchedBrokers),
      adapter.saveDailyReports(touchedDaily),
      adapter.saveMeta(db)
    ]);
    return db;
  }

  return db;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");

  const useSupabase = hasSupabase();
  if (!useSupabase && !process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({
      ok: false,
      error: "No cloud database configured. Connect Supabase (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) or Vercel Blob."
    });
  }

  const adapter = useSupabase ? SupabaseAdapter : VercelBlobAdapter;

  try {
    // Fast-path health ping: avoid scanning all brokers/daily_reports on cold start!
    if (req.method === "GET" && (req.query?.ping === "1" || String(req.url || "").includes("ping=1"))) {
      if (useSupabase) {
        // Ultra-fast 1-row permission/connectivity check
        await sbReq("tracker_users?select=id&limit=1");
        return res.status(200).json({ ok: true, mode: "supabase-postgres", showDemoCreds: false });
      }
      return res.status(200).json({ ok: true, mode: "vercel-blob", showDemoCreds: false });
    }

    const db = await adapter.readOrSeedDb();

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

      const updated = await applyAndPersist(adapter, db, user, type, payload);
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
