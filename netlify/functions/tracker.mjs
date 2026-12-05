import { getStore, getDeployStore } from "@netlify/blobs";

const MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"];

function openStore(context) {
  // Use site-wide store in production; deploy-scoped store in previews so previews never overwrite live team data.
  const deployCtx = context?.deploy?.context || process.env.CONTEXT || "production";
  if (deployCtx !== "production") {
    return getDeployStore({ name: "broker-training-tracker", consistency: "strong" });
  }
  return getStore({ name: "broker-training-tracker", consistency: "strong" });
}

async function loadState(store) {
  const meta = await store.get("meta/info", { type: "json", consistency: "strong" });
  if (!meta) return null;

  const [brokerList, dailyList] = await Promise.all([
    store.list({ prefix: "brokers/" }),
    store.list({ prefix: "daily/" })
  ]);

  const brokers = (
    await Promise.all(brokerList.blobs.map((b) => store.get(b.key, { type: "json", consistency: "strong" })))
  ).filter(Boolean);

  const dailyReports = (
    await Promise.all(dailyList.blobs.map((d) => store.get(d.key, { type: "json", consistency: "strong" })))
  ).filter(Boolean);

  brokers.sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  dailyReports.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  return {
    isSample: Boolean(meta.isSample),
    rms: Array.isArray(meta.rms) && meta.rms.length ? meta.rms : ["RM 1", "RM 2", "RM 3"],
    brokers,
    dailyReports,
    updatedAt: meta.updatedAt || new Date().toISOString()
  };
}

async function replaceAll(store, state) {
  await store.deleteAll();
  const meta = {
    isSample: Boolean(state.isSample),
    rms: Array.isArray(state.rms) && state.rms.length ? state.rms : ["RM 1", "RM 2", "RM 3"],
    updatedAt: new Date().toISOString()
  };
  await store.setJSON("meta/info", meta);
  await Promise.all([
    ...(state.brokers || []).map((b) => store.setJSON(`brokers/${b.id}`, b)),
    ...(state.dailyReports || []).map((d) => store.setJSON(`daily/${d.id}`, d))
  ]);
}

export default async (req, context) => {
  const store = openStore(context);

  if (req.method === "GET") {
    const state = await loadState(store);
    return Response.json(
      { initialized: state !== null, state },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
    }

    const { type, payload = {} } = body || {};
    const now = new Date().toISOString();

    if (type === "REPLACE_ALL" && payload.state) {
      await replaceAll(store, payload.state);
      const next = await loadState(store);
      return Response.json({ ok: true, state: next });
    }

    let meta = (await store.get("meta/info", { type: "json", consistency: "strong" })) || {
      isSample: false,
      rms: ["RM 1", "RM 2", "RM 3"],
      updatedAt: now
    };

    if (type === "UPSERT_BROKER" && payload.broker) {
      const b = payload.broker;
      await store.setJSON(`brokers/${b.id}`, b);
      if (b.rmName && !meta.rms.includes(b.rmName)) meta.rms.push(b.rmName);
      meta.isSample = false;
      meta.updatedAt = now;
      await store.setJSON("meta/info", meta);
    } else if (type === "BULK_ADD_BROKERS" && Array.isArray(payload.brokers)) {
      await Promise.all(
        payload.brokers.map((b) => {
          if (b.rmName && !meta.rms.includes(b.rmName)) meta.rms.push(b.rmName);
          return store.setJSON(`brokers/${b.id}`, b);
        })
      );
      meta.isSample = false;
      meta.updatedAt = now;
      await store.setJSON("meta/info", meta);
    } else if (type === "LOG_MILESTONE" && payload.brokerId && MILESTONE_CODES.includes(payload.code)) {
      const broker = await store.get(`brokers/${payload.brokerId}`, { type: "json", consistency: "strong" });
      if (broker) {
        const ms = broker.milestones[payload.code] || { completed: false, date: "", attendeeCount: 0, evidence: "", remarks: "", sessions: [] };
        ms.sessions = Array.isArray(ms.sessions) ? ms.sessions : [];
        ms.sessions.push(payload.session);
        ms.completed = true;
        ms.date = payload.session.date;
        ms.evidence = payload.session.evidence;
        if (payload.session.remarks) ms.remarks = payload.session.remarks;
        ms.attendeeCount = ms.sessions.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
        broker.milestones[payload.code] = ms;
        if (payload.nextFollowUpDate) broker.nextFollowUpDate = payload.nextFollowUpDate;
        if (payload.brokerRemarks) broker.remarks = payload.brokerRemarks;
        broker.updatedAt = now;
        await store.setJSON(`brokers/${broker.id}`, broker);
        meta.isSample = false;
        meta.updatedAt = now;
        await store.setJSON("meta/info", meta);
      }
    } else if (type === "REASSIGN_BROKER" && payload.brokerId) {
      const broker = await store.get(`brokers/${payload.brokerId}`, { type: "json", consistency: "strong" });
      if (broker) {
        const prevRm = broker.rmName;
        broker.rmName = payload.newRm;
        broker.reassignmentLog = broker.reassignmentLog || [];
        broker.reassignmentLog.push({
          date: now.slice(0, 10),
          from: prevRm,
          to: payload.newRm,
          approvedBy: payload.approvedBy || "",
          reason: payload.reason || ""
        });
        broker.updatedAt = now;
        await store.setJSON(`brokers/${broker.id}`, broker);
        if (payload.newRm && !meta.rms.includes(payload.newRm)) meta.rms.push(payload.newRm);
        meta.isSample = false;
        meta.updatedAt = now;
        await store.setJSON("meta/info", meta);
      }
    } else if (type === "DELETE_BROKER" && payload.brokerId) {
      await store.delete(`brokers/${payload.brokerId}`);
      meta.updatedAt = now;
      await store.setJSON("meta/info", meta);
    } else if (type === "SUBMIT_DAILY" && payload.report) {
      const rep = {
        id: payload.report.id || `dr_${Date.now().toString(36)}`,
        createdAt: now,
        ...payload.report
      };
      await store.setJSON(`daily/${rep.id}`, rep);
      if (Array.isArray(rep.followUps) && rep.followUps.length > 0) {
        const brokerList = await store.list({ prefix: "brokers/" });
        const allBrokers = (
          await Promise.all(brokerList.blobs.map((b) => store.get(b.key, { type: "json", consistency: "strong" })))
        ).filter(Boolean);
        await Promise.all(
          rep.followUps.map(async (fu) => {
            if (!fu.brokerCompany || !fu.nextDate) return;
            const match = allBrokers.find(
              (b) => b.rmName === rep.rmName && (b.companyName || "").toLowerCase() === fu.brokerCompany.toLowerCase()
            );
            if (match) {
              match.nextFollowUpDate = fu.nextDate;
              if (fu.remarks) match.remarks = fu.remarks;
              match.updatedAt = now;
              await store.setJSON(`brokers/${match.id}`, match);
            }
          })
        );
      }
      meta.isSample = false;
      meta.updatedAt = now;
      await store.setJSON("meta/info", meta);
    } else if (type === "UPDATE_RMS" && Array.isArray(payload.rms)) {
      meta.rms = payload.rms;
      meta.updatedAt = now;
      await store.setJSON("meta/info", meta);
    } else if (type === "MERGE_IMPORT" && payload.state) {
      const inc = payload.state;
      (inc.rms || []).forEach((rm) => { if (!meta.rms.includes(rm)) meta.rms.push(rm); });
      await Promise.all([
        ...(inc.brokers || []).map((b) => store.setJSON(`brokers/${b.id}`, b)),
        ...(inc.dailyReports || []).map((d) => store.setJSON(`daily/${d.id}`, d))
      ]);
      meta.isSample = false;
      meta.updatedAt = now;
      await store.setJSON("meta/info", meta);
    }

    const updated = await loadState(store);
    return Response.json({ ok: true, state: updated }, { headers: { "Cache-Control": "no-store" } });
  }

  return new Response("Method Not Allowed", { status: 405 });
};

export const config = {
  path: "/api/tracker",
  method: ["GET", "POST"]
};
