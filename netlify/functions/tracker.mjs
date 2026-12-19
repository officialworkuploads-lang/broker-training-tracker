import crypto from "node:crypto";
import { getStore, getDeployStore } from "@netlify/blobs";

const MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"];
const PASSWORD_SALT = "bt_v1:";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function nowISO() { return new Date().toISOString(); }
function hashPassword(pw) { return crypto.createHash("sha256").update(PASSWORD_SALT + String(pw || "")).digest("hex"); }
function getSecret() { return globalThis.Netlify?.env?.get?.("TRACKER_AUTH_SECRET") || process.env.TRACKER_AUTH_SECRET || "bt_netlify_secret_v2"; }

function signToken(user) {
  const payloadObj = { id: user.id, role: user.role, rmName: user.rmName || "", pwVer: String(user.passwordHash || "").slice(0, 8), iat: Date.now(), exp: Date.now() + TOKEN_TTL_MS };
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (claims.exp && Date.now() > Number(claims.exp)) return null;
    return claims;
  } catch { return null; }
}

const DEFAULT_RM_NAMES = [
  "UTTAM", "DIVYA", "ANKUR", "LOKESH", "GAUTAM", "ASHWIN",
  "TANYA", "MEENAKSHI", "SHEEBA", "SHIVAM", "PRASHANT", "NEHA", "JENNY"
];

function defaultUsers() {
  return [
    { id: "usr_vp", role: "vp", username: "vp", displayName: "VP Sales", rmName: "", passwordHash: hashPassword("vp@2026"), active: true },
    ...DEFAULT_RM_NAMES.map((name) => {
      const u = name.toLowerCase();
      return { id: `usr_${u}`, role: "rm", username: u, displayName: name, rmName: name, passwordHash: hashPassword(`${u}@123`), active: true };
    })
  ];
}

function openStore(context) {
  const deployCtx = context?.deploy?.context || process.env.CONTEXT || "production";
  return deployCtx !== "production"
    ? getDeployStore({ name: "broker-training-tracker-v2", consistency: "strong" })
    : getStore({ name: "broker-training-tracker-v2", consistency: "strong" });
}

function stripSecrets(users) {
  return (users || []).map((u) => ({ id: u.id, role: u.role, username: u.username, displayName: u.displayName, rmName: u.rmName || "", active: u.active !== false }));
}

function deriveActiveRms(users, brokers) {
  const set = new Set();
  (users || []).forEach((u) => { if (u.role === "rm" && u.rmName) set.add(u.rmName); });
  (brokers || []).forEach((b) => { if (b.rmName) set.add(b.rmName); });
  return Array.from(set);
}

function scopeState(db, user) {
  if (user.role === "vp") {
    const users = stripSecrets(db.users);
    const brokers = db.brokers || [];
    return { isSample: Boolean(db.isSample), rms: deriveActiveRms(users, brokers), users, brokers, dailyReports: db.dailyReports || [], updatedAt: db.updatedAt || nowISO() };
  }
  return { isSample: false, rms: [user.rmName], users: [], brokers: (db.brokers || []).filter((b) => b.rmName === user.rmName), dailyReports: (db.dailyReports || []).filter((d) => d.rmName === user.rmName), updatedAt: db.updatedAt || nowISO() };
}

function recalcMilestone(ms) {
  const sessions = Array.isArray(ms.sessions) ? ms.sessions : [];
  if (!sessions.length) return { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
  const latest = sessions[sessions.length - 1];
  return { completed: true, date: latest.date || "", evidence: latest.evidence || "", remarks: latest.remarks || ms.remarks || "", attendeeCount: sessions.reduce((s, x) => s + (Number(x.count) || 0), 0), sessions };
}

async function loadDb(store) {
  let meta = await store.get("meta/core", { type: "json", consistency: "strong" });
  if (!meta) {
    meta = { isSample: false, users: defaultUsers(), rms: ["RM 1", "RM 2", "RM 3"], updatedAt: nowISO() };
    await store.setJSON("meta/core", meta);
  }
  const [bList, dList] = await Promise.all([store.list({ prefix: "brokers/" }), store.list({ prefix: "daily/" })]);
  const [brokers, daily] = await Promise.all([
    Promise.all(bList.blobs.map((x) => store.get(x.key, { type: "json", consistency: "strong" }))),
    Promise.all(dList.blobs.map((x) => store.get(x.key, { type: "json", consistency: "strong" })))
  ]);
  return {
    isSample: Boolean(meta.isSample),
    users: Array.isArray(meta.users) && meta.users.length ? meta.users : defaultUsers(),
    rms: Array.isArray(meta.rms) ? meta.rms : [],
    brokers: brokers.filter(Boolean),
    dailyReports: daily.filter(Boolean).sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    updatedAt: meta.updatedAt || nowISO()
  };
}

export default async (req, context) => {
  const url = new URL(req.url);
  const store = openStore(context);
  const db = await loadDb(store);

  if (req.method === "GET" && url.searchParams.get("ping") === "1") {
    const vp = db.users.find((u) => u.role === "vp");
    const hasDefVp = Boolean(vp && vp.passwordHash === hashPassword("vp@2026"));
    return Response.json({ ok: true, mode: "netlify-blobs", showDemoCreds: Boolean(db.isSample && hasDefVp) }, { headers: { "Cache-Control": "no-store" } });
  }

  const authHdr = req.headers.get("authorization") || "";
  const token = authHdr.startsWith("Bearer ") ? authHdr.slice(7).trim() : "";
  const claims = verifyToken(token);
  const authUser = claims ? db.users.find((u) => u.id === claims.id && u.active !== false && (!claims.pwVer || claims.pwVer === String(u.passwordHash || "").slice(0, 8))) : null;

  if (req.method === "GET") {
    if (!authUser) return Response.json({ ok: false, error: "Session expired or invalid." }, { status: 401 });
    return Response.json({ ok: true, user: stripSecrets([authUser])[0], state: scopeState(db, authUser) }, { headers: { "Cache-Control": "no-store" } });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const { type, payload = {} } = body;

    if (type === "LOGIN") {
      const uname = String(payload.username || "").trim().toLowerCase();
      const pw = String(payload.password || "");
      const portalRole = payload.portalRole === "vp" ? "vp" : "rm";
      const user = db.users.find((u) => u.username.toLowerCase() === uname);
      if (!user || user.active === false) return Response.json({ ok: false, error: "Account not found or disabled." }, { status: 401 });
      if (user.role !== portalRole) return Response.json({ ok: false, error: portalRole === "vp" ? "Access denied: Not a VP account." : "Use VP Login portal." }, { status: 403 });
      if (user.passwordHash !== hashPassword(pw)) return Response.json({ ok: false, error: "Incorrect password." }, { status: 401 });
      return Response.json({ ok: true, token: signToken(user), user: stripSecrets([user])[0], state: scopeState(db, user) });
    }

    if (!authUser) return Response.json({ ok: false, error: "Session expired or invalid." }, { status: 401 });

    const isVP = authUser.role === "vp";
    const isRM = authUser.role === "rm";
    const vpOnly = new Set(["REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "DELETE_MILESTONE_SESSION", "UPDATE_RMS", "MERGE_IMPORT", "CREATE_RM_USER", "RENAME_RM_USER", "UPDATE_RM_PASSWORD", "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"]);
    if (vpOnly.has(type) && !isVP) return Response.json({ ok: false, error: "Forbidden: VP access required." }, { status: 403 });

    const ts = nowISO();
    const saveMeta = () => store.setJSON("meta/core", { isSample: Boolean(db.isSample), users: db.users, rms: db.rms, updatedAt: ts });

    if (type === "REPLACE_ALL" && payload.state) {
      const [bList, dList] = await Promise.all([store.list({ prefix: "brokers/" }), store.list({ prefix: "daily/" })]);
      await Promise.all([...bList.blobs, ...dList.blobs].map((x) => store.delete(x.key)));
      db.isSample = Boolean(payload.state.isSample);
      db.brokers = payload.state.brokers || [];
      db.dailyReports = payload.state.dailyReports || [];
      await Promise.all([
        ...db.brokers.map((b) => store.setJSON(`brokers/${b.id}`, b)),
        ...db.dailyReports.map((d) => store.setJSON(`daily/${d.id}`, d)),
        saveMeta()
      ]);
    } else if (type === "UPSERT_BROKER" && payload.broker) {
      const b = { ...payload.broker, companyName: String(payload.broker.companyName || "").trim(), updatedAt: ts };
      if (!b.companyName) return Response.json({ ok: false, error: "Broker Company Name is required." }, { status: 400 });
      if (isRM) b.rmName = authUser.rmName;
      const dup = db.brokers.find((x) => x.id !== b.id && (x.companyName || "").trim().toLowerCase() === b.companyName.toLowerCase());
      if (dup) return Response.json({ ok: false, error: `"${b.companyName}" is already registered under ${dup.rmName}.` }, { status: 400 });
      const idx = db.brokers.findIndex((x) => x.id === b.id);
      if (idx >= 0) {
        if (isRM && db.brokers[idx].rmName !== authUser.rmName) return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
        db.brokers[idx] = b;
      } else { b.createdAt = ts; db.brokers.push(b); }
      if (b.rmName && !db.rms.includes(b.rmName)) db.rms.push(b.rmName);
      db.isSample = false;
      await Promise.all([store.setJSON(`brokers/${b.id}`, b), saveMeta()]);
    } else if (type === "BULK_ADD_BROKERS" && Array.isArray(payload.brokers)) {
      const added = [];
      for (const raw of payload.brokers) {
        const b = { ...raw, companyName: String(raw.companyName || "").trim(), createdAt: ts, updatedAt: ts };
        if (!b.companyName) continue;
        if (isRM) b.rmName = authUser.rmName;
        if (!db.brokers.some((x) => (x.companyName || "").trim().toLowerCase() === b.companyName.toLowerCase())) {
          db.brokers.push(b); added.push(b);
          if (b.rmName && !db.rms.includes(b.rmName)) db.rms.push(b.rmName);
        }
      }
      db.isSample = false;
      await Promise.all([...added.map((b) => store.setJSON(`brokers/${b.id}`, b)), saveMeta()]);
    } else if (type === "LOG_MILESTONE" && payload.brokerId && MILESTONE_CODES.includes(payload.code)) {
      const b = db.brokers.find((x) => x.id === payload.brokerId);
      if (!b) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
      if (isRM && b.rmName !== authUser.rmName) return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
      const ms = b.milestones[payload.code] || { sessions: [] };
      ms.sessions = Array.isArray(ms.sessions) ? ms.sessions : [];
      ms.sessions.push(payload.session);
      b.milestones[payload.code] = recalcMilestone(ms);
      if (payload.nextFollowUpDate) b.nextFollowUpDate = payload.nextFollowUpDate;
      if (payload.brokerRemarks) b.remarks = payload.brokerRemarks;
      b.updatedAt = ts; db.isSample = false;
      await Promise.all([store.setJSON(`brokers/${b.id}`, b), saveMeta()]);
    } else if (type === "DELETE_MILESTONE_SESSION" && payload.brokerId && MILESTONE_CODES.includes(payload.code)) {
      const b = db.brokers.find((x) => x.id === payload.brokerId);
      if (b && b.milestones[payload.code]) {
        b.milestones[payload.code].sessions = (b.milestones[payload.code].sessions || []).filter((s) => s.id !== payload.sessionId);
        b.milestones[payload.code] = recalcMilestone(b.milestones[payload.code]);
        b.updatedAt = ts;
        await Promise.all([store.setJSON(`brokers/${b.id}`, b), saveMeta()]);
      }
    } else if (type === "SUBMIT_DAILY" && payload.report) {
      const rmName = isRM ? authUser.rmName : payload.report.rmName;
      const date = payload.report.date;
      const idx = db.dailyReports.findIndex((d) => d.rmName === rmName && d.date === date);
      const id = idx >= 0 ? db.dailyReports[idx].id : `dr_${rmName.replace(/\W+/g, "_")}_${date}`;
      const rep = { ...payload.report, id, rmName, updatedAt: ts, createdAt: idx >= 0 ? db.dailyReports[idx].createdAt : ts };
      if (idx >= 0) db.dailyReports[idx] = rep; else db.dailyReports.unshift(rep);
      db.isSample = false;
      await Promise.all([store.setJSON(`daily/${rep.id}`, rep), saveMeta()]);
    } else if (type === "REASSIGN_BROKER") {
      const b = db.brokers.find((x) => x.id === payload.brokerId);
      if (b) {
        b.reassignmentLog = b.reassignmentLog || [];
        b.reassignmentLog.push({ date: ts.slice(0, 10), from: b.rmName, to: payload.newRm, approvedBy: payload.approvedBy || "", reason: payload.reason || "" });
        b.rmName = payload.newRm; b.updatedAt = ts;
        if (!db.rms.includes(payload.newRm)) db.rms.push(payload.newRm);
        await Promise.all([store.setJSON(`brokers/${b.id}`, b), saveMeta()]);
      }
    } else if (type === "DELETE_BROKER") {
      db.brokers = db.brokers.filter((x) => x.id !== payload.brokerId);
      await Promise.all([store.delete(`brokers/${payload.brokerId}`), saveMeta()]);
    } else if (type === "CREATE_RM_USER") {
      const rmName = String(payload.rmName || "").trim();
      const uname = String(payload.username || "").trim().toLowerCase();
      if (db.users.some((u) => u.username.toLowerCase() === uname)) return Response.json({ ok: false, error: `Username "${uname}" already exists.` }, { status: 400 });
      if (db.users.some((u) => u.role === "rm" && (u.rmName || "").trim().toLowerCase() === rmName.toLowerCase())) return Response.json({ ok: false, error: `RM "${rmName}" already exists.` }, { status: 400 });
      db.users.push({ id: `usr_${Date.now().toString(36)}`, role: "rm", username: uname, displayName: rmName, rmName, passwordHash: hashPassword(payload.password), active: true });
      if (!db.rms.includes(rmName)) db.rms.push(rmName);
      await saveMeta();
    } else if (type === "RENAME_RM_USER") {
      const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
      const newName = String(payload.newRmName || "").trim();
      if (u && newName) {
        const oldName = u.rmName; u.rmName = newName; u.displayName = newName;
        db.rms = db.rms.map((r) => (r === oldName ? newName : r));
        const bUp = db.brokers.filter((b) => b.rmName === oldName).map((b) => { b.rmName = newName; return store.setJSON(`brokers/${b.id}`, b); });
        const dUp = db.dailyReports.filter((d) => d.rmName === oldName).map((d) => { d.rmName = newName; return store.setJSON(`daily/${d.id}`, d); });
        await Promise.all([...bUp, ...dUp, saveMeta()]);
      }
    } else if (type === "UPDATE_RM_PASSWORD") {
      const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
      if (u) { u.passwordHash = hashPassword(payload.password); await saveMeta(); }
    } else if (type === "TOGGLE_USER_ACTIVE") {
      const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
      if (u) { u.active = Boolean(payload.active); await saveMeta(); }
    } else if (type === "DELETE_RM_USER") {
      const u = db.users.find((x) => x.id === payload.userId && x.role === "rm");
      if (u) {
        if (db.brokers.some((b) => b.rmName === u.rmName)) return Response.json({ ok: false, error: "Reassign brokers first." }, { status: 400 });
        db.users = db.users.filter((x) => x.id !== payload.userId);
        db.rms = db.rms.filter((r) => r !== u.rmName);
        await saveMeta();
      }
    } else if (type === "UPDATE_VP_CREDENTIALS") {
      const vp = db.users.find((x) => x.role === "vp");
      if (vp) {
        if (payload.username) vp.username = payload.username.trim().toLowerCase();
        if (payload.password && payload.password.length >= 4) vp.passwordHash = hashPassword(payload.password);
        db.isSample = false;
        await saveMeta();
      }
    }

    const refreshed = db.users.find((u) => u.id === authUser.id) || authUser;
    const resp = { ok: true, user: stripSecrets([refreshed])[0], state: scopeState(db, refreshed) };
    if (type === "UPDATE_VP_CREDENTIALS") resp.token = signToken(refreshed);
    return Response.json(resp, { headers: { "Cache-Control": "no-store" } });
  }

  return new Response("Method Not Allowed", { status: 405 });
};

export const config = { path: "/api/tracker", method: ["GET", "POST"] };
