#!/usr/bin/env python3
"""
Zero-dependency local & office Wi-Fi server for Broker Training Tracker
with strict Server-Side Role-Based Auth (Dedicated RM Login & VP Login).

Usage:
    python3 server.py [port]
"""

import base64
import hashlib
import hmac
import json
import os
import socket
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT_DIR / "public"
DATA_DIR = ROOT_DIR / "data"
STORE_FILE = DATA_DIR / "store.json"
LOCK = threading.Lock()
MILESTONE_CODES = ["A", "B", "C", "D", "E", "F"]
PASSWORD_SALT = "bt_v1:"
SIGNING_SECRET = os.environ.get("TRACKER_AUTH_SECRET", "bt_local_signing_secret_v2").encode("utf-8")


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def hash_password(pw):
    return hashlib.sha256((PASSWORD_SALT + str(pw or "")).encode("utf-8")).hexdigest()


def b64url_encode(raw_bytes):
    return base64.urlsafe_b64encode(raw_bytes).rstrip(b"=").decode("ascii")


def b64url_decode(s):
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode((s + pad).encode("ascii"))


def sign_token(payload_obj):
    encoded = b64url_encode(json.dumps(payload_obj, separators=(",", ":")).encode("utf-8"))
    sig = b64url_encode(hmac.new(SIGNING_SECRET, encoded.encode("ascii"), hashlib.sha256).digest())
    return f"{encoded}.{sig}"


def verify_token(token):
    if not token or "." not in token:
        return None
    try:
        encoded, sig = token.split(".", 1)
        expected = b64url_encode(hmac.new(SIGNING_SECRET, encoded.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        return json.loads(b64url_decode(encoded).decode("utf-8"))
    except Exception:
        return None


def default_users():
    return [
        {"id": "usr_vp", "role": "vp", "username": "vp", "displayName": "VP Sales", "rmName": "", "passwordHash": hash_password("vp@2026"), "active": True},
        {"id": "usr_rm1", "role": "rm", "username": "rm1", "displayName": "RM 1", "rmName": "RM 1", "passwordHash": hash_password("rm1@123"), "active": True},
        {"id": "usr_rm2", "role": "rm", "username": "rm2", "displayName": "RM 2", "rmName": "RM 2", "passwordHash": hash_password("rm2@123"), "active": True},
        {"id": "usr_rm3", "role": "rm", "username": "rm3", "displayName": "RM 3", "rmName": "RM 3", "passwordHash": hash_password("rm3@123"), "active": True},
    ]


def create_initial_sample_db():
    def d(offset):
        return (datetime.now() - timedelta(days=offset)).strftime("%Y-%m-%d")

    def mk_ms(spec):
        ms = {}
        for c in MILESTONE_CODES:
            if c in spec:
                s = spec[c]
                ms[c] = {
                    "completed": True,
                    "date": s["date"],
                    "attendeeCount": s["count"],
                    "evidence": s["evidence"],
                    "remarks": "",
                    "sessions": [{
                        "id": f"ses_{c}_{s['date']}",
                        "date": s["date"],
                        "count": s["count"],
                        "evidence": s["evidence"],
                        "remarks": "",
                        "attendees": [{"name": a[0], "mobile": a[1]} for a in s.get("attendees", [])]
                    }]
                }
            else:
                ms[c] = {"completed": False, "date": "", "attendeeCount": 0, "evidence": "", "remarks": "", "sessions": []}
        return ms

    ts = now_iso()
    return {
        "isSample": True,
        "users": default_users(),
        "rms": ["RM 1", "RM 2", "RM 3"],
        "brokers": [
            {"id": "brk_abc", "rmName": "RM 1", "companyName": "ABC Realty", "contactPerson": "Rohan Malhotra", "contactDetails": "9811045210", "nextFollowUpDate": "", "remarks": "All 6 milestones verified & signed", "reassignmentLog": [], "createdAt": ts, "updatedAt": ts, "milestones": mk_ms({"A": {"date": d(10), "count": 5, "evidence": "Signed Sheet #A-101", "attendees": [("Rohan Malhotra", "9811045210"), ("Neha Jain", "9811045211")]}, "B": {"date": d(9), "count": 5, "evidence": "Sheet #B-104", "attendees": [("Rohan Malhotra", "9811045210")]}, "C": {"date": d(7), "count": 4, "evidence": "Post-RERA #C-109", "attendees": [("Rohan Malhotra", "9811045210")]}, "D": {"date": d(5), "count": 3, "evidence": "Islands Log #D-22", "attendees": [("Rohan Malhotra", "9811045210")]}, "E": {"date": d(3), "count": 3, "evidence": "Sec 129 #E-31", "attendees": [("Rohan Malhotra", "9811045210")]}, "F": {"date": d(1), "count": 3, "evidence": "Sec 150 #F-19", "attendees": [("Rohan Malhotra", "9811045210")]}})},
            {"id": "brk_xyz", "rmName": "RM 1", "companyName": "XYZ Estate", "contactPerson": "Suresh Gupta", "contactDetails": "9871234001", "nextFollowUpDate": d(-2), "remarks": "Site visits D, E, F scheduled", "reassignmentLog": [], "createdAt": ts, "updatedAt": ts, "milestones": mk_ms({"A": {"date": d(8), "count": 3, "evidence": "Sheet #A-108", "attendees": [("Suresh Gupta", "9871234001")]}, "B": {"date": d(6), "count": 3, "evidence": "Sheet #B-112", "attendees": [("Suresh Gupta", "9871234001")]}, "C": {"date": d(4), "count": 2, "evidence": "Sheet #C-118", "attendees": [("Suresh Gupta", "9871234001")]}})},
            {"id": "brk_crest", "rmName": "RM 1", "companyName": "Crestline Homes", "contactPerson": "Ankit Sharma", "contactDetails": "9818877601", "nextFollowUpDate": d(-1), "remarks": "Only Sector 150 visit (F) remaining", "reassignmentLog": [], "createdAt": ts, "updatedAt": ts, "milestones": mk_ms({"A": {"date": d(9), "count": 4, "evidence": "Sheet #A-105", "attendees": [("Ankit Sharma", "9818877601")]}, "B": {"date": d(8), "count": 4, "evidence": "Sheet #B-107", "attendees": [("Ankit Sharma", "9818877601")]}, "C": {"date": d(6), "count": 3, "evidence": "Sheet #C-114", "attendees": [("Ankit Sharma", "9818877601")]}, "D": {"date": d(4), "count": 2, "evidence": "Islands Log #D-27", "attendees": [("Ankit Sharma", "9818877601")]}, "E": {"date": d(2), "count": 3, "evidence": "Sec 129 #E-35", "attendees": [("Ankit Sharma", "9818877601")]}})},
            {"id": "brk_prime", "rmName": "RM 2", "companyName": "Prime Realty", "contactPerson": "Vikram Kapoor", "contactDetails": "9910022301", "nextFollowUpDate": d(-1), "remarks": "Post-RERA & Islands pending", "reassignmentLog": [], "createdAt": ts, "updatedAt": ts, "milestones": mk_ms({"A": {"date": d(7), "count": 4, "evidence": "Sheet #A-201", "attendees": [("Vikram Kapoor", "9910022301")]}, "B": {"date": d(5), "count": 4, "evidence": "Sheet #B-205", "attendees": [("Vikram Kapoor", "9910022301")]}, "E": {"date": d(2), "count": 4, "evidence": "Sec 129 #E-40", "attendees": [("Vikram Kapoor", "9910022301")]}})},
            {"id": "brk_urban", "rmName": "RM 2", "companyName": "Urban Edge Advisors", "contactPerson": "Priya Deshmukh", "contactDetails": "9820111200", "nextFollowUpDate": "", "remarks": "Fully Trained", "reassignmentLog": [], "createdAt": ts, "updatedAt": ts, "milestones": mk_ms({"A": {"date": d(12), "count": 6, "evidence": "Sheet #A-190", "attendees": [("Priya Deshmukh", "9820111200")]}, "B": {"date": d(11), "count": 5, "evidence": "Sheet #B-194", "attendees": [("Priya Deshmukh", "9820111200")]}, "C": {"date": d(9), "count": 5, "evidence": "Sheet #C-199", "attendees": [("Priya Deshmukh", "9820111200")]}, "D": {"date": d(6), "count": 4, "evidence": "Log #D-18", "attendees": [("Priya Deshmukh", "9820111200")]}, "E": {"date": d(4), "count": 4, "evidence": "Log #E-29", "attendees": [("Priya Deshmukh", "9820111200")]}, "F": {"date": d(2), "count": 3, "evidence": "Log #F-14", "attendees": [("Priya Deshmukh", "9820111200")]}})},
            {"id": "brk_aura", "rmName": "RM 3", "companyName": "Aura Property Consultants", "contactPerson": "Kavita Bansal", "contactDetails": "9999112233", "nextFollowUpDate": "", "remarks": "Completed F today", "reassignmentLog": [], "createdAt": ts, "updatedAt": ts, "milestones": mk_ms({"A": {"date": d(10), "count": 4, "evidence": "Sheet #A-301", "attendees": [("Kavita Bansal", "9999112233")]}, "B": {"date": d(8), "count": 4, "evidence": "Sheet #B-304", "attendees": [("Kavita Bansal", "9999112233")]}, "C": {"date": d(6), "count": 3, "evidence": "Sheet #C-309", "attendees": [("Kavita Bansal", "9999112233")]}, "D": {"date": d(4), "count": 3, "evidence": "Log #D-30", "attendees": [("Kavita Bansal", "9999112233")]}, "E": {"date": d(2), "count": 3, "evidence": "Log #E-42", "attendees": [("Kavita Bansal", "9999112233")]}, "F": {"date": d(0), "count": 2, "evidence": "Log #F-25", "attendees": [("Kavita Bansal", "9999112233")]}})},
            {"id": "brk_metro", "rmName": "RM 3", "companyName": "Metro Square Realty", "contactPerson": "Rajiv Nanda", "contactDetails": "9811223344", "nextFollowUpDate": d(-2), "remarks": "Post-RERA scheduled", "reassignmentLog": [], "createdAt": ts, "updatedAt": ts, "milestones": mk_ms({"A": {"date": d(5), "count": 3, "evidence": "Sheet #A-310", "attendees": [("Rajiv Nanda", "9811223344")]}, "B": {"date": d(3), "count": 2, "evidence": "Sheet #B-315", "attendees": [("Rajiv Nanda", "9811223344")]}})},
        ],
        "dailyReports": [
            {"id": "dr_sample_1", "date": d(1), "rmName": "RM 1", "newContacted": 2, "counts": {"A": 0, "B": 0, "C": 0, "D": 0, "E": 0, "F": 1}, "totalAttendees": 3, "fullyTrainedCount": 1, "pendingCount": 2, "followUps": [{"brokerCompany": "XYZ Estate", "pendingMilestones": "D, E, F", "nextDate": d(-2), "remarks": "Site visit bus confirmed"}], "remarks": "ABC Realty achieved 6/6 Fully Trained.", "signature": "RM 1", "createdAt": ts},
            {"id": "dr_sample_2", "date": d(0), "rmName": "RM 3", "newContacted": 1, "counts": {"A": 0, "B": 0, "C": 0, "D": 0, "E": 0, "F": 1}, "totalAttendees": 2, "fullyTrainedCount": 1, "pendingCount": 1, "followUps": [{"brokerCompany": "Metro Square Realty", "pendingMilestones": "C, D, E, F", "nextDate": d(-2), "remarks": "Post-RERA booked"}], "remarks": "Aura Property Consultants finished final Sec 150 visit.", "signature": "RM 3", "createdAt": ts},
        ],
        "updatedAt": ts,
    }


def load_or_seed_store():
    if STORE_FILE.exists():
        try:
            with STORE_FILE.open("r", encoding="utf-8") as f:
                db = json.load(f)
            if not db.get("users"):
                db["users"] = default_users()
                save_store(db)
            return db
        except Exception:
            pass
    db = create_initial_sample_db()
    save_store(db)
    return db


def save_store(db):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STORE_FILE.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(db, f, indent=2, ensure_ascii=False)
    tmp.replace(STORE_FILE)


def strip_secrets(users):
    return [
        {
            "id": u["id"],
            "role": u["role"],
            "username": u["username"],
            "displayName": u["displayName"],
            "rmName": u.get("rmName", ""),
            "active": u.get("active", True) is not False,
        }
        for u in (users or [])
    ]


def scope_state(db, user):
    if user["role"] == "vp":
        return {
            "isSample": bool(db.get("isSample")),
            "rms": db.get("rms", []),
            "users": strip_secrets(db.get("users", [])),
            "brokers": db.get("brokers", []),
            "dailyReports": db.get("dailyReports", []),
            "updatedAt": db.get("updatedAt", now_iso()),
        }
    rm_name = user.get("rmName", "")
    return {
        "isSample": False,
        "rms": [rm_name],
        "users": [],
        "brokers": [b for b in db.get("brokers", []) if b.get("rmName") == rm_name],
        "dailyReports": [d for d in db.get("dailyReports", []) if d.get("rmName") == rm_name],
        "updatedAt": db.get("updatedAt", now_iso()),
    }


class ApiError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def apply_action(db, user, action_type, payload):
    is_vp = user["role"] == "vp"
    is_rm = user["role"] == "rm"
    vp_only = {
        "REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "UPDATE_RMS",
        "MERGE_IMPORT", "CREATE_RM_USER", "UPDATE_RM_PASSWORD",
        "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"
    }
    if action_type in vp_only and not is_vp:
        raise ApiError("Forbidden: VP access required.", 403)

    db["updatedAt"] = now_iso()

    if action_type == "REPLACE_ALL":
        inc = dict(payload.get("state") or {})
        inc["users"] = db["users"]
        inc["updatedAt"] = now_iso()
        return inc

    if action_type == "UPSERT_BROKER":
        b = dict(payload["broker"])
        if is_rm:
            b["rmName"] = user["rmName"]
        idx = next((i for i, x in enumerate(db["brokers"]) if x.get("id") == b.get("id")), -1)
        if idx >= 0:
            if is_rm and db["brokers"][idx].get("rmName") != user["rmName"]:
                raise ApiError("Forbidden: Cannot edit another RM's broker.", 403)
            db["brokers"][idx] = b
        else:
            db["brokers"].append(b)
        if b.get("rmName") and b["rmName"] not in db["rms"]:
            db["rms"].append(b["rmName"])
        db["isSample"] = False

    elif action_type == "BULK_ADD_BROKERS":
        for raw in payload.get("brokers", []):
            b = dict(raw)
            if is_rm:
                b["rmName"] = user["rmName"]
            dup = any(x.get("companyName", "").lower() == b.get("companyName", "").lower() and x.get("rmName") == b.get("rmName") for x in db["brokers"])
            if not dup:
                db["brokers"].append(b)
            if b.get("rmName") and b["rmName"] not in db["rms"]:
                db["rms"].append(b["rmName"])
        db["isSample"] = False

    elif action_type == "LOG_MILESTONE":
        broker = next((x for x in db["brokers"] if x.get("id") == payload.get("brokerId")), None)
        if not broker:
            raise ApiError("Broker not found.", 404)
        if is_rm and broker.get("rmName") != user["rmName"]:
            raise ApiError("Forbidden: Broker belongs to another RM.", 403)
        code = payload.get("code")
        session = payload.get("session")
        if code in MILESTONE_CODES and session:
            ms = broker.setdefault("milestones", {}).setdefault(code, {"completed": False, "date": "", "attendeeCount": 0, "evidence": "", "remarks": "", "sessions": []})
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
            db["isSample"] = False

    elif action_type == "SUBMIT_DAILY":
        rep = dict(payload.get("report") or {})
        if is_rm:
            rep["rmName"] = user["rmName"]
        rep.setdefault("id", f"dr_{int(time.time() * 1000)}")
        rep.setdefault("createdAt", now_iso())
        db.setdefault("dailyReports", []).insert(0, rep)
        for fu in rep.get("followUps", []):
            comp = (fu.get("brokerCompany") or "").lower()
            if comp and fu.get("nextDate"):
                for b in db["brokers"]:
                    if b.get("rmName") == rep.get("rmName") and b.get("companyName", "").lower() == comp:
                        b["nextFollowUpDate"] = fu["nextDate"]
                        if fu.get("remarks"):
                            b["remarks"] = fu["remarks"]
        db["isSample"] = False

    elif action_type == "REASSIGN_BROKER":
        broker = next((x for x in db["brokers"] if x.get("id") == payload.get("brokerId")), None)
        if broker:
            prev_rm = broker.get("rmName", "")
            new_rm = payload.get("newRm", "")
            broker["rmName"] = new_rm
            broker.setdefault("reassignmentLog", []).append({
                "date": datetime.now().strftime("%Y-%m-%d"),
                "from": prev_rm, "to": new_rm,
                "approvedBy": payload.get("approvedBy", ""),
                "reason": payload.get("reason", "")
            })
            broker["updatedAt"] = now_iso()
            if new_rm and new_rm not in db["rms"]:
                db["rms"].append(new_rm)
            db["isSample"] = False

    elif action_type == "DELETE_BROKER":
        db["brokers"] = [x for x in db["brokers"] if x.get("id") != payload.get("brokerId")]

    elif action_type == "CREATE_RM_USER":
        rm_name = (payload.get("rmName") or "").strip()
        uname = (payload.get("username") or "").strip().lower()
        pw = str(payload.get("password") or "")
        if not rm_name or not uname or len(pw) < 4:
            raise ApiError("RM Name, Username, and Password (min 4 chars) are required.")
        if any(u["username"].lower() == uname for u in db["users"]):
            raise ApiError(f'Username "{uname}" already exists.')
        db["users"].append({
            "id": f"usr_{int(time.time() * 1000)}",
            "role": "rm", "username": uname, "displayName": rm_name,
            "rmName": rm_name, "passwordHash": hash_password(pw), "active": True
        })
        if rm_name not in db["rms"]:
            db["rms"].append(rm_name)

    elif action_type == "UPDATE_RM_PASSWORD":
        u = next((x for x in db["users"] if x["id"] == payload.get("userId") and x["role"] == "rm"), None)
        if not u:
            raise ApiError("RM account not found.", 404)
        pw = str(payload.get("password") or "")
        if len(pw) < 4:
            raise ApiError("Password must be at least 4 characters.")
        u["passwordHash"] = hash_password(pw)

    elif action_type == "TOGGLE_USER_ACTIVE":
        u = next((x for x in db["users"] if x["id"] == payload.get("userId") and x["role"] == "rm"), None)
        if u:
            u["active"] = bool(payload.get("active"))

    elif action_type == "DELETE_RM_USER":
        u = next((x for x in db["users"] if x["id"] == payload.get("userId") and x["role"] == "rm"), None)
        if u:
            if any(b.get("rmName") == u["rmName"] for b in db["brokers"]):
                raise ApiError("Reassign this RM's brokers before deleting.")
            db["users"] = [x for x in db["users"] if x["id"] != u["id"]]
            db["rms"] = [r for r in db["rms"] if r != u["rmName"]]

    elif action_type == "UPDATE_VP_CREDENTIALS":
        vp = next((x for x in db["users"] if x["role"] == "vp"), None)
        if not vp:
            raise ApiError("VP account not found.", 404)
        new_u = (payload.get("username") or vp["username"]).strip().lower()
        if new_u != vp["username"] and any(x["username"].lower() == new_u for x in db["users"]):
            raise ApiError("Username already taken.")
        vp["username"] = new_u
        pw = str(payload.get("password") or "")
        if len(pw) >= 4:
            vp["passwordHash"] = hash_password(pw)

    elif action_type == "MERGE_IMPORT":
        inc = payload.get("state") or {}
        for rm in inc.get("rms", []):
            if rm and rm not in db["rms"]:
                db["rms"].append(rm)
        for inc_b in inc.get("brokers", []):
            existing = next((b for b in db["brokers"] if b.get("id") == inc_b.get("id") or (b.get("companyName", "").lower() == inc_b.get("companyName", "").lower() and b.get("rmName") == inc_b.get("rmName"))), None)
            if not existing:
                db["brokers"].append(inc_b)
            else:
                for c in MILESTONE_CODES:
                    inc_ms = (inc_b.get("milestones") or {}).get(c) or {}
                    cur_ms = (existing.get("milestones") or {}).get(c) or {}
                    if inc_ms.get("completed") and not cur_ms.get("completed"):
                        existing["milestones"][c] = inc_ms
        known_dr = {d.get("id") for d in db.get("dailyReports", [])}
        for d in inc.get("dailyReports", []):
            if d.get("id") not in known_dr:
                db.setdefault("dailyReports", []).append(d)
        db["isSample"] = False

    return db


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

    def get_auth_user(self, db):
        hdr = self.headers.get("Authorization", "")
        token = hdr[7:].strip() if hdr.startswith("Bearer ") else ""
        claims = verify_token(token)
        if not claims:
            return None
        return next((u for u in db.get("users", []) if u["id"] == claims.get("id") and u.get("active", True) is not False), None)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/tracker":
            qs = parse_qs(parsed.query)
            if qs.get("ping") == ["1"]:
                self.send_json(200, {"ok": True, "mode": "python-local"})
                return
            with LOCK:
                db = load_or_seed_store()
            user = self.get_auth_user(db)
            if not user:
                self.send_json(401, {"ok": False, "error": "Authentication required."})
                return
            self.send_json(200, {"ok": True, "user": strip_secrets([user])[0], "state": scope_state(db, user)})
            return
        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/tracker":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
                action_type = body.get("type")
                payload = body.get("payload") or {}

                with LOCK:
                    db = load_or_seed_store()
                    if action_type == "LOGIN":
                        uname = str(payload.get("username") or "").strip().lower()
                        pw = str(payload.get("password") or "")
                        portal_role = "vp" if payload.get("portalRole") == "vp" else "rm"
                        user = next((u for u in db["users"] if u["username"].lower() == uname), None)
                        if not user or user.get("active", True) is False:
                            self.send_json(401, {"ok": False, "error": "Account not found or disabled."})
                            return
                        if user["role"] != portal_role:
                            msg = "Access denied: This account is an RM account, not a VP Sales account." if portal_role == "vp" else "Please use the VP Sales Login portal for VP accounts."
                            self.send_json(403, {"ok": False, "error": msg})
                            return
                        if user["passwordHash"] != hash_password(pw):
                            self.send_json(401, {"ok": False, "error": "Incorrect password."})
                            return
                        token = sign_token({"id": user["id"], "role": user["role"], "rmName": user.get("rmName", ""), "iat": int(time.time())})
                        self.send_json(200, {"ok": True, "token": token, "user": strip_secrets([user])[0], "state": scope_state(db, user)})
                        return

                    user = self.get_auth_user(db)
                    if not user:
                        self.send_json(401, {"ok": False, "error": "Authentication required."})
                        return
                    updated = apply_action(db, user, action_type, payload)
                    save_store(updated)
                    refreshed_user = next((u for u in updated["users"] if u["id"] == user["id"]), user)
                    resp = {"ok": True, "user": strip_secrets([refreshed_user])[0], "state": scope_state(updated, refreshed_user)}
                    if action_type == "UPDATE_VP_CREDENTIALS":
                        resp["token"] = sign_token({"id": refreshed_user["id"], "role": refreshed_user["role"], "rmName": "", "iat": int(time.time())})
                    self.send_json(200, resp)
            except ApiError as exc:
                self.send_json(exc.status, {"ok": False, "error": str(exc)})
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
    print("=" * 66)
    print("  Broker Training Tracker — Dual-Portal Role-Isolated Server")
    print("=" * 66)
    print(f"  VP Sales Portal:  http://localhost:{port}/?portal=vp")
    print(f"  RM Portal (LAN):  http://{lan_ip}:{port}/?portal=rm")
    print(f"  Data file:        {STORE_FILE}")
    print("=" * 66)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
