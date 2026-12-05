import crypto from "node:crypto";
import { getStore, getDeployStore } from "@netlify/blobs";

const MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"];
const PASSWORD_SALT = "bt_v1:";

function nowISO() {
  return new Date().toISOString();
}

function hashPassword(pw) {
  return crypto.createHash("sha256").update(PASSWORD_SALT + String(pw || "")).digest("hex");
}

function getSecret() {
  return (globalThis.Netlify?.env?.get?.("TRACKER_AUTH_SECRET")) || process.env.TRACKER_AUTH_SECRET || "bt_netlify_secret_v2";
}

function signToken(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function defaultUsers() {
  return [
    { id: "usr_vp", role: "vp", username: "vp", displayName: "VP Sales", rmName: "", passwordHash: hashPassword("vp@2026"), active: true },
    { id: "usr_rm1", role: "rm", username: "rm1", displayName: "RM 1", rmName: "RM 1", passwordHash: hashPassword("rm1@123"), active: true },
    { id: "usr_rm2", role: "rm", username: "rm2", displayName: "RM 2", rmName: "RM 2", passwordHash: hashPassword("rm2@123"), active: true },
    { id: "usr_rm3", role: "rm", username: "rm3", displayName: "RM 3", rmName: "RM 3", passwordHash: hashPassword("rm3@123"), active: true }
  ];
}

function openStore(context) {
  const deployCtx = context?.deploy?.context || process.env.CONTEXT || "production";
  if (deployCtx !== "production") {
    return getDeployStore({ name: "broker-training-tracker-v2", consistency: "strong" });
  }
  return getStore({ name: "broker-training-tracker-v2", consistency: "strong" });
}

function stripSecrets(users) {
  return (users || []).map((u) => ({
    id: u.id, role: u.role, username: u.username, displayName: u.displayName, rmName: u.rmName || "", active: u.active !== false
  }));
}

function scopeState(db, user) {
  if (user.role === "vp") {
    return {
      isSample: Boolean(db.isSample), rms: db.rms || [], users: stripSecrets(db.users),
      brokers: db.brokers || [], dailyReports: db.dailyReports || [], updatedAt: db.updatedAt || nowISO()
    };
  }
  return {
    isSample: false, rms: [user.rmName], users: [],
    brokers: (db.brokers || []).filter((b) => b.rmName === user.rmName),
    dailyReports: (db.dailyReports || []).filter((d) => d.rmName === user.rmName),
    updatedAt: db.updatedAt || nowISO()
  };
}

async function loadOrSeedDb(store) {
  let db = await store.get("db/state", { type: "json", consistency: "strong" });
  if (!db) {
    db = { isSample: false, users: defaultUsers(), rms: ["RM 1", "RM 2", "RM 3"], brokers: [], dailyReports: [], updatedAt: nowISO() };
    await store.setJSON("db/state", db);
  }
  if (!Array.isArray(db.users) || !db.users.length) {
    db.users = defaultUsers();
    await store.setJSON("db/state", db);
  }
  return db;
}

export default async (req, context) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.get("ping") === "1") {
    return Response.json({ ok: true, mode: "netlify-blobs" }, { headers: { "Cache-Control": "no-store" } });
  }

  const store = openStore(context);
  const db = await loadOrSeedDb(store);

  const authHdr = req.headers.get("authorization") || "";
  const token = authHdr.startsWith("Bearer ") ? authHdr.slice(7).trim() : "";
  const claims = verifyToken(token);
  const authUser = claims ? (db.users || []).find((u) => u.id === claims.id && u.active !== false) : null;

  if (req.method === "GET") {
    if (!authUser) return Response.json({ ok: false, error: "Authentication required." }, { status: 401 });
    return Response.json({ ok: true, user: stripSecrets([authUser])[0], state: scopeState(db, authUser) }, { headers: { "Cache-Control": "no-store" } });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const { type, payload = {} } = body;

    if (type === "LOGIN") {
      const uname = String(payload.username || "").trim().toLowerCase();
      const pw = String(payload.password || "");
      const portalRole = payload.portalRole === "vp" ? "vp" : "rm";
      const user = (db.users || []).find((u) => u.username.toLowerCase() === uname);
      if (!user || user.active === false) return Response.json({ ok: false, error: "Account not found or disabled." }, { status: 401 });
      if (user.role !== portalRole) return Response.json({ ok: false, error: portalRole === "vp" ? "Access denied: Not a VP account." : "Use VP Login portal." }, { status: 403 });
      if (user.passwordHash !== hashPassword(pw)) return Response.json({ ok: false, error: "Incorrect password." }, { status: 401 });
      const tok = signToken({ id: user.id, role: user.role, rmName: user.rmName || "", iat: Date.now() });
      return Response.json({ ok: true, token: tok, user: stripSecrets([user])[0], state: scopeState(db, user) });
    }

    if (!authUser) return Response.json({ ok: false, error: "Authentication required." }, { status: 401 });

    const isVP = authUser.role === "vp";
    const isRM = authUser.role === "rm";
    const vpOnly = new Set(["REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "UPDATE_RMS", "MERGE_IMPORT", "CREATE_RM_USER", "UPDATE_RM_PASSWORD", "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"]);
    if (vpOnly.has(type) && !isVP) return Response.json({ ok: false, error: "Forbidden: VP access required." }, { status: 403 });

    db.updatedAt = nowISO();
    if (type === "REPLACE_ALL" && payload.state) {
      const next = { ...payload.state, users: db.users, updatedAt: nowISO() };
      await store.setJSON("db/state", next);
      return Response.json({ ok: true, user: stripSecrets([authUser])[0], state: scopeState(next, authUser) });
    }
    if (type === "UPSERT_BROKER" && payload.broker) {
      const b = { ...payload.broker };
      if (isRM) b.rmName = authUser.rmName;
      const idx = db.brokers.findIndex((x) => x.id === b.id);
      if (idx >= 0) {
        if (isRM && db.brokers[idx].rmName !== authUser.rmName) return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
        db.brokers[idx] = b;
      } else db.brokers.push(b);
      if (b.rmName && !db.rms.includes(b.rmName)) db.rms.push(b.rmName);
    } else if (type === "BULK_ADD_BROKERS" && Array.isArray(payload.brokers)) {
      payload.brokers.forEach((raw) => {
        const b = { ...raw };
        if (isRM) b.rmName = authUser.rmName;
        if (!db.brokers.some((x) => x.companyName.toLowerCase() === b.companyName.toLowerCase() && x.rmName === b.rmName)) db.brokers.push(b);
      });
    } else if (type === "LOG_MILESTONE" && payload.brokerId && MILESTONE_CODES.includes(payload.code)) {
      const b = db.brokers.find((x) => x.id === payload.brokerId);
      if (!b) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
      if (isRM && b.rmName !== authUser.rmName) return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
      const ms = b.milestones[payload.code] || { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
      ms.sessions.push(payload.session);
      ms.completed = true; ms.date = payload.session.date; ms.evidence = payload.session.evidence;
      ms.attendeeCount = ms.sessions.reduce((s, x) => s + (Number(x.count) || 0), 0);
      b.milestones[payload.code] = ms;
      if (payload.nextFollowUpDate) b.nextFollowUpDate = payload.nextFollowUpDate;
    } else if (type === "SUBMIT_DAILY" && payload.report) {
      const rep = { id: `dr_${Date.now().toString(36)}`, createdAt: nowISO(), ...payload.report };
      if (isRM) rep.rmName = authUser.rmName;
      db.dailyReports.unshift(rep);
    } else if (type === "REASSIGN_BROKER") {
      const b = db.brokers.find((x) => x.id === payload.brokerId);
      if (b) { b.rmName = payload.newRm; if (!db.rms.includes(payload.newRm)) db.rms.push(payload.newRm); }
    } else if (type === "DELETE_BROKER") {
      db.brokers = db.brokers.filter((x) => x.id !== payload.brokerId);
    } else if (type === "CREATE_RM_USER") {
      const rmName = (payload.rmName || "").trim();
      const uname = (payload.username || "").trim().toLowerCase();
      db.users.push({ id: `usr_${Date.now().toString(36)}`, role: "rm", username: uname, displayName: rmName, rmName, passwordHash: hashPassword(payload.password), active: true });
      if (!db.rms.includes(rmName)) db.rms.push(rmName);
    } else if (type === "UPDATE_RM_PASSWORD") {
      const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
      if (u) u.passwordHash = hashPassword(payload.password);
    } else if (type === "TOGGLE_USER_ACTIVE") {
      const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
      if (u) u.active = Boolean(payload.active);
    } else if (type === "DELETE_RM_USER") {
      db.users = db.users.filter((x) => x.id !== payload.userId);
    } else if (type === "UPDATE_VP_CREDENTIALS") {
      const vp = db.users.find((x) => x.role === "vp");
      if (vp) {
        if (payload.username) vp.username = payload.username.trim().toLowerCase();
        if (payload.password && payload.password.length >= 4) vp.passwordHash = hashPassword(payload.password);
      }
    }

    await store.setJSON("db/state", db);
    const refreshed = db.users.find((u) => u.id === authUser.id) || authUser;
    return Response.json({ ok: true, user: stripSecrets([refreshed])[0], state: scopeState(db, refreshed) }, { headers: { "Cache-Control": "no-store" } });
  }

  return new Response("Method Not Allowed", { status: 405 });
};

export const config = { path: "/api/tracker", method: ["GET", "POST"] };
