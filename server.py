#!/usr/bin/env python3
"""
Zero-dependency local & office Wi-Fi server for Broker Training Tracker
with strict Server-Side Role-Based Auth, Token Expiry/Revocation,
Duplicate Protection, Daily Report Upsert & Edit/Session Controls.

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
TOKEN_TTL_SEC = 7 * 24 * 60 * 60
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


def sign_token(user):
    now_sec = int(time.time())
    payload_obj = {
        "id": user["id"],
        "role": user["role"],
        "rmName": user.get("rmName", ""),
        "pwVer": str(user.get("passwordHash", ""))[:8],
        "iat": now_sec,
        "exp": now_sec + TOKEN_TTL_SEC,
    }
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
        claims = json.loads(b64url_decode(encoded).decode("utf-8"))
        if claims.get("exp") and int(time.time()) > int(claims["exp"]):
            return None
        return claims
    except Exception:
        return None


DEFAULT_RM_NAMES = [
    "UTTAM", "DIVYA", "ANKUR", "LOKESH", "GAUTAM", "ASHWIN",
    "TANYA", "MEENAKSHI", "SHEEBA", "SHIVAM", "PRASHANT", "NEHA", "JENNY"
]


def default_users():
    users = [
        {"id": "usr_vp", "role": "vp", "username": "vp", "displayName": "VP Sales", "rmName": "", "passwordHash": hash_password("vp@2026"), "active": True},
    ]
    for name in DEFAULT_RM_NAMES:
        u = name.lower()
        users.append({
            "id": f"usr_{u}", "role": "rm", "username": u,
            "displayName": name, "rmName": name,
            "passwordHash": hash_password(f"{u}@123"), "active": True
        })
    return users


def create_initial_sample_db():
    return {
        "isSample": False,
        "users": default_users(),
        "rms": list(DEFAULT_RM_NAMES),
        "brokers": [],
        "dailyReports": [],
        "updatedAt": now_iso(),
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
            "id": u["id"], "role": u["role"], "username": u["username"],
            "displayName": u["displayName"], "rmName": u.get("rmName", ""),
            "active": u.get("active", True) is not False,
        }
        for u in (users or [])
    ]


def derive_active_rms(users, brokers):
    seen = []
    for u in (users or []):
        if u.get("role") == "rm" and u.get("rmName") and u["rmName"] not in seen:
            seen.append(u["rmName"])
    for b in (brokers or []):
        if b.get("rmName") and b["rmName"] not in seen:
            seen.append(b["rmName"])
    return seen


def scope_state(db, user):
    if user["role"] == "vp":
        users = strip_secrets(db.get("users", []))
        brokers = db.get("brokers", [])
        return {
            "isSample": bool(db.get("isSample")),
            "rms": derive_active_rms(users, brokers),
            "users": users,
            "brokers": brokers,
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


def recalc_milestone(ms):
    sessions = ms.get("sessions") or []
    if not sessions:
        return {"completed": False, "date": "", "attendeeCount": 0, "evidence": "", "remarks": "", "sessions": []}
    latest = sessions[-1]
    return {
        "completed": True,
        "date": latest.get("date", ""),
        "evidence": latest.get("evidence", ""),
        "remarks": latest.get("remarks") or ms.get("remarks", ""),
        "attendeeCount": sum(int(s.get("count") or 0) for s in sessions),
        "sessions": sessions,
    }


class ApiError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def apply_action(db, user, action_type, payload):
    is_vp = user["role"] == "vp"
    is_rm = user["role"] == "rm"
    vp_only = {
        "REPLACE_ALL", "REASSIGN_BROKER", "DELETE_BROKER", "DELETE_MILESTONE_SESSION",
        "UPDATE_RMS", "MERGE_IMPORT", "CREATE_RM_USER", "RENAME_RM_USER",
        "UPDATE_RM_PASSWORD", "TOGGLE_USER_ACTIVE", "DELETE_RM_USER", "UPDATE_VP_CREDENTIALS"
    }
    if action_type in vp_only and not is_vp:
        raise ApiError("Forbidden: VP access required.", 403)

    ts = now_iso()
    db["updatedAt"] = ts

    if action_type == "REPLACE_ALL":
        inc = dict(payload.get("state") or {})
        inc["users"] = db["users"]
        inc["updatedAt"] = ts
        return inc

    if action_type == "UPSERT_BROKER":
        b = dict(payload["broker"])
        b["companyName"] = str(b.get("companyName") or "").strip()
        if not b["companyName"]:
            raise ApiError("Broker Company Name is required.")
        if is_rm:
            b["rmName"] = user["rmName"]
        dup = next(
            (x for x in db["brokers"] if x.get("id") != b.get("id") and (x.get("companyName") or "").strip().lower() == b["companyName"].lower()),
            None
        )
        if dup:
            raise ApiError(f'"{b["companyName"]}" is already registered under {dup.get("rmName")}. Each broker company can only be mapped to one RM.')
        idx = next((i for i, x in enumerate(db["brokers"]) if x.get("id") == b.get("id")), -1)
        if idx >= 0:
            if is_rm and db["brokers"][idx].get("rmName") != user["rmName"]:
                raise ApiError("Forbidden: Cannot edit another RM's broker.", 403)
            b["updatedAt"] = ts
            db["brokers"][idx] = b
        else:
            b.setdefault("createdAt", ts)
            b["updatedAt"] = ts
            db["brokers"].append(b)
        if b.get("rmName") and b["rmName"] not in db["rms"]:
            db["rms"].append(b["rmName"])
        db["isSample"] = False

    elif action_type == "BULK_ADD_BROKERS":
        for raw in payload.get("brokers", []):
            b = dict(raw)
            b["companyName"] = str(b.get("companyName") or "").strip()
            if not b["companyName"]:
                continue
            if is_rm:
                b["rmName"] = user["rmName"]
            dup = any((x.get("companyName") or "").strip().lower() == b["companyName"].lower() for x in db["brokers"])
            if not dup:
                b["createdAt"] = ts
                b["updatedAt"] = ts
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
            broker["milestones"][code] = recalc_milestone(ms)
            if payload.get("nextFollowUpDate"):
                broker["nextFollowUpDate"] = payload["nextFollowUpDate"]
            if payload.get("brokerRemarks"):
                broker["remarks"] = payload["brokerRemarks"]
            broker["updatedAt"] = ts
            db["isSample"] = False

    elif action_type == "DELETE_MILESTONE_SESSION":
        broker = next((x for x in db["brokers"] if x.get("id") == payload.get("brokerId")), None)
        if not broker:
            raise ApiError("Broker not found.", 404)
        code = payload.get("code")
        if code in MILESTONE_CODES and code in broker.get("milestones", {}):
            ms = broker["milestones"][code]
            ms["sessions"] = [s for s in (ms.get("sessions") or []) if s.get("id") != payload.get("sessionId")]
            broker["milestones"][code] = recalc_milestone(ms)
            broker["updatedAt"] = ts

    elif action_type == "SUBMIT_DAILY":
        rep = dict(payload.get("report") or {})
        rm_name = user["rmName"] if is_rm else rep.get("rmName", "")
        rep["rmName"] = rm_name
        dt = rep.get("date", "")
        existing_idx = next((i for i, d in enumerate(db.get("dailyReports", [])) if d.get("rmName") == rm_name and d.get("date") == dt), -1)
        if existing_idx >= 0:
            rep["id"] = db["dailyReports"][existing_idx]["id"]
            rep["createdAt"] = db["dailyReports"][existing_idx].get("createdAt", ts)
            rep["updatedAt"] = ts
            db["dailyReports"][existing_idx] = rep
        else:
            rep.setdefault("id", f"dr_{int(time.time() * 1000)}")
            rep["createdAt"] = ts
            rep["updatedAt"] = ts
            db.setdefault("dailyReports", []).insert(0, rep)
        db["dailyReports"].sort(key=lambda x: x.get("date", ""), reverse=True)
        for fu in rep.get("followUps", []):
            comp = (fu.get("brokerCompany") or "").lower()
            if comp and fu.get("nextDate"):
                for b in db["brokers"]:
                    if b.get("rmName") == rm_name and b.get("companyName", "").lower() == comp:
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
            broker["updatedAt"] = ts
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
        if any(u["role"] == "rm" and (u.get("rmName") or "").strip().lower() == rm_name.lower() for u in db["users"]):
            raise ApiError(f'An RM account named "{rm_name}" already exists (names are case-insensitive).')
        db["users"].append({
            "id": f"usr_{int(time.time() * 1000)}",
            "role": "rm", "username": uname, "displayName": rm_name,
            "rmName": rm_name, "passwordHash": hash_password(pw), "active": True
        })
        if rm_name not in db["rms"]:
            db["rms"].append(rm_name)

    elif action_type == "RENAME_RM_USER":
        u = next((x for x in db["users"] if x["id"] == payload.get("userId") and x["role"] == "rm"), None)
        if not u:
            raise ApiError("RM account not found.", 404)
        new_name = (payload.get("newRmName") or "").strip()
        if not new_name:
            raise ApiError("New RM Name is required.")
        if any(x["id"] != u["id"] and x["role"] == "rm" and (x.get("rmName") or "").strip().lower() == new_name.lower() for x in db["users"]):
            raise ApiError(f'RM "{new_name}" already exists.')
        old_name = u["rmName"]
        u["rmName"] = new_name
        u["displayName"] = new_name
        db["rms"] = [new_name if r == old_name else r for r in db["rms"]]
        for b in db["brokers"]:
            if b.get("rmName") == old_name:
                b["rmName"] = new_name
        for d in db["dailyReports"]:
            if d.get("rmName") == old_name:
                d["rmName"] = new_name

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
        db["isSample"] = False

    elif action_type == "MERGE_IMPORT":
        inc = payload.get("state") or {}
        for rm in inc.get("rms", []):
            if rm and rm not in db["rms"]:
                db["rms"].append(rm)
        for inc_b in inc.get("brokers", []):
            existing = next((b for b in db["brokers"] if b.get("id") == inc_b.get("id") or (b.get("companyName", "").lower() == inc_b.get("companyName", "").lower())), None)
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

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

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
        user = next((u for u in db.get("users", []) if u["id"] == claims.get("id") and u.get("active", True) is not False), None)
        if not user:
            return None
        if claims.get("pwVer") and claims["pwVer"] != str(user.get("passwordHash", ""))[:8]:
            return None
        return user

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/tracker":
            qs = parse_qs(parsed.query)
            with LOCK:
                db = load_or_seed_store()
            if qs.get("ping") == ["1"]:
                vp = next((u for u in db.get("users", []) if u["role"] == "vp"), None)
                has_def_vp = bool(vp and vp.get("passwordHash") == hash_password("vp@2026"))
                self.send_json(200, {"ok": True, "mode": "python-local", "showDemoCreds": bool(db.get("isSample") and has_def_vp)})
                return
            user = self.get_auth_user(db)
            if not user:
                self.send_json(401, {"ok": False, "error": "Session expired or invalid. Please sign in again."})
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
                        self.send_json(200, {"ok": True, "token": sign_token(user), "user": strip_secrets([user])[0], "state": scope_state(db, user)})
                        return

                    user = self.get_auth_user(db)
                    if not user:
                        self.send_json(401, {"ok": False, "error": "Session expired or invalid. Please sign in again."})
                        return
                    updated = apply_action(db, user, action_type, payload)
                    save_store(updated)
                    refreshed_user = next((u for u in updated["users"] if u["id"] == user["id"]), user)
                    resp = {"ok": True, "user": strip_secrets([refreshed_user])[0], "state": scope_state(updated, refreshed_user)}
                    if action_type == "UPDATE_VP_CREDENTIALS":
                        resp["token"] = sign_token(refreshed_user)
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
    print("  Broker Training Tracker — Dual-Portal Hardened Server")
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
