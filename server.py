#!/usr/bin/env python3
"""
Zero-dependency local & office Wi-Fi server for Broker Training Tracker.
Serves static files from ./public and persists shared team submissions to ./data/store.json.

Usage:
    python3 server.py [port]
"""

import json
import os
import socket
import sys
import threading
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT_DIR / "public"
DATA_DIR = ROOT_DIR / "data"
STORE_FILE = DATA_DIR / "store.json"
LOCK = threading.Lock()
MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"]


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def load_store():
    if not STORE_FILE.exists():
        return None
    try:
        with STORE_FILE.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def save_store(state):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STORE_FILE.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)
    tmp.replace(STORE_FILE)


def apply_action(state, action_type, payload):
    if action_type == "REPLACE_ALL":
        return payload.get("state") or state

    if state is None:
        state = {"isSample": False, "rms": ["RM 1", "RM 2", "RM 3"], "brokers": [], "dailyReports": []}

    state["updatedAt"] = now_iso()

    if action_type == "UPSERT_BROKER":
        b = payload["broker"]
        idx = next((i for i, x in enumerate(state["brokers"]) if x.get("id") == b.get("id")), -1)
        if idx >= 0:
            state["brokers"][idx] = b
        else:
            state["brokers"].append(b)
        rm = (b.get("rmName") or "").strip()
        if rm and rm not in state["rms"]:
            state["rms"].append(rm)
        state["isSample"] = False

    elif action_type == "BULK_ADD_BROKERS":
        for b in payload.get("brokers", []):
            dup = any(
                x.get("companyName", "").lower() == b.get("companyName", "").lower()
                and x.get("rmName") == b.get("rmName")
                for x in state["brokers"]
            )
            if not dup:
                state["brokers"].append(b)
            rm = (b.get("rmName") or "").strip()
            if rm and rm not in state["rms"]:
                state["rms"].append(rm)
        state["isSample"] = False

    elif action_type == "LOG_MILESTONE":
        broker_id = payload.get("brokerId")
        code = payload.get("code")
        session = payload.get("session")
        broker = next((x for x in state["brokers"] if x.get("id") == broker_id), None)
        if broker and code in MILESTONE_CODES and session:
            ms = broker.setdefault("milestones", {}).setdefault(
                code, {"completed": False, "date": "", "attendeeCount": 0, "evidence": "", "remarks": "", "sessions": []}
            )
            ms.setdefault("sessions", []).append(session)
            ms["completed"] = True
            ms["date"] = session.get("date", "")
            ms["evidence"] = session.get("evidence", "")
            if session.get("remarks"):
                ms["remarks"] = session["remarks"]
            ms["attendeeCount"] = sum(int(s.get("count") or 0) for s in ms["sessions"])
            if payload.get("nextFollowUpDate"):
                broker["nextFollowUpDate"] = payload["nextFollowUpDate"]
            if payload.get("brokerRemarks"):
                broker["remarks"] = payload["brokerRemarks"]
            broker["updatedAt"] = now_iso()
            state["isSample"] = False

    elif action_type == "REASSIGN_BROKER":
        broker = next((x for x in state["brokers"] if x.get("id") == payload.get("brokerId")), None)
        if broker:
            prev_rm = broker.get("rmName", "")
            new_rm = payload.get("newRm", "")
            broker["rmName"] = new_rm
            broker.setdefault("reassignmentLog", []).append({
                "date": datetime.now().strftime("%Y-%m-%d"),
                "from": prev_rm,
                "to": new_rm,
                "approvedBy": payload.get("approvedBy", ""),
                "reason": payload.get("reason", "")
            })
            broker["updatedAt"] = now_iso()
            if new_rm and new_rm not in state["rms"]:
                state["rms"].append(new_rm)
            state["isSample"] = False

    elif action_type == "DELETE_BROKER":
        bid = payload.get("brokerId")
        state["brokers"] = [x for x in state["brokers"] if x.get("id") != bid]

    elif action_type == "SUBMIT_DAILY":
        rep = dict(payload.get("report") or {})
        rep.setdefault("id", f"dr_{int(datetime.now().timestamp() * 1000)}")
        rep.setdefault("createdAt", now_iso())
        state.setdefault("dailyReports", []).insert(0, rep)
        for fu in rep.get("followUps", []):
            comp = (fu.get("brokerCompany") or "").lower()
            if comp and fu.get("nextDate"):
                for b in state["brokers"]:
                    if b.get("rmName") == rep.get("rmName") and b.get("companyName", "").lower() == comp:
                        b["nextFollowUpDate"] = fu["nextDate"]
                        if fu.get("remarks"):
                            b["remarks"] = fu["remarks"]
        state["isSample"] = False

    elif action_type == "UPDATE_RMS":
        state["rms"] = payload.get("rms") or state["rms"]

    elif action_type == "MERGE_IMPORT":
        inc = payload.get("state") or {}
        for rm in inc.get("rms", []):
            if rm and rm not in state["rms"]:
                state["rms"].append(rm)
        for inc_b in inc.get("brokers", []):
            existing = next(
                (
                    b for b in state["brokers"]
                    if b.get("id") == inc_b.get("id")
                    or (b.get("companyName", "").lower() == inc_b.get("companyName", "").lower() and b.get("rmName") == inc_b.get("rmName"))
                ),
                None
            )
            if not existing:
                state["brokers"].append(inc_b)
            else:
                for c in MILESTONE_CODES:
                    inc_ms = (inc_b.get("milestones") or {}).get(c) or {}
                    cur_ms = (existing.get("milestones") or {}).get(c) or {}
                    if inc_ms.get("completed") and not cur_ms.get("completed"):
                        existing["milestones"][c] = inc_ms
                    elif inc_ms.get("completed") and cur_ms.get("completed"):
                        known = {s.get("id") for s in cur_ms.get("sessions", [])}
                        for s in inc_ms.get("sessions", []):
                            if s.get("id") not in known:
                                cur_ms.setdefault("sessions", []).append(s)
                        cur_ms["attendeeCount"] = sum(int(s.get("count") or 0) for s in cur_ms.get("sessions", []))
                if inc_b.get("nextFollowUpDate"):
                    existing["nextFollowUpDate"] = inc_b["nextFollowUpDate"]
        known_dr = {d.get("id") for d in state.get("dailyReports", [])}
        for d in inc.get("dailyReports", []):
            if d.get("id") not in known_dr:
                state.setdefault("dailyReports", []).append(d)
        state["dailyReports"].sort(key=lambda x: x.get("date", ""), reverse=True)
        state["isSample"] = False

    return state


class TrackerHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/tracker":
            with LOCK:
                state = load_store()
            self.send_json(200, {"initialized": state is not None, "state": state})
            return
        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        if path == "/api/tracker":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
                action_type = body.get("type")
                payload = body.get("payload") or {}
                with LOCK:
                    current = load_store()
                    updated = apply_action(current, action_type, payload)
                    if updated is not None:
                        save_store(updated)
                self.send_json(200, {"ok": True, "state": updated})
            except Exception as exc:
                self.send_json(400, {"ok": False, "error": str(exc)})
            return
        self.send_error(404, "Not Found")

    def log_message(self, fmt, *args):
        sys.stdout.write("[tracker] " + (fmt % args) + "\n")
        sys.stdout.flush()


def get_lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "localhost"


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    server = ThreadingHTTPServer(("0.0.0.0", port), TrackerHandler)
    lan_ip = get_lan_ip()
    print("=" * 64)
    print("  Broker Training & Project Familiarisation Tracker")
    print("=" * 64)
    print(f"  VP Dashboard (this computer): http://localhost:{port}/")
    print(f"  RM Form Link (office Wi-Fi):  http://{lan_ip}:{port}/?mode=form")
    print(f"  Data saved automatically to:  {STORE_FILE}")
    print("  Press Ctrl+C to stop.")
    print("=" * 64)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
