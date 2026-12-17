"""HTTP Bridge Client for COE Hub (D:\\Coe\\moie) with clean mock/seed fallback.

In `COE_HUB_MODE=auto` (default):
- Attempts live HTTP calls to `{COE_HUB_BASE_URL}` (`http://localhost:8000`).
- Prefers the dedicated `/api/moie/*` bridge endpoints (spec §4.1). While the Hub does not
  expose them, the same payloads are built from the Hub's native REST API with a Bearer JWT
  (see `coe_hub_native.py`), so projects, teams, tasks, DSRs and bugs are real Hub data.
- Seeded mock data is used ONLY when the Hub is unreachable (connection error) in `auto`/`mock` mode.
"""

from __future__ import annotations

import threading
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID

import httpx
import jwt

from backend.config import get_settings
from backend.services.coe_hub_native import HubNativeAdapter

# Deterministic UUIDs for seeded fallback roster (matches MOIE_PLATFORM_SPEC.md examples)
MOCK_PROJECT_AIDEV_ID = UUID("11111111-1111-4111-8111-111111111101")
MOCK_PROJECT_PAYCORE_ID = UUID("11111111-1111-4111-8111-111111111102")

MOCK_LEAD_BADARI_ID = UUID("22222222-2222-4222-8222-222222222201")
MOCK_LEAD_HARIEDH_ID = UUID("22222222-2222-4222-8222-222222222202")
MOCK_MANAGER_SAMPATH_ID = UUID("22222222-2222-4222-8222-222222222299")
MOCK_TESTER_ASH_ID = UUID("33333333-3333-4333-8333-333333333301")
MOCK_TESTER_MADHU_ID = UUID("33333333-3333-4333-8333-333333333302")
MOCK_TESTER_KIRAN_ID = UUID("33333333-3333-4333-8333-333333333303")
MOCK_ADMIN_ID = UUID("44444444-4444-4444-8444-444444444401")

MOCK_SKILL_IDS = {
    "API Testing": UUID("55555555-5555-4555-8555-555555555501"),
    "Playwright Automation": UUID("55555555-5555-4555-8555-555555555502"),
    "Test Case Design": UUID("55555555-5555-4555-8555-555555555503"),
    "Security & Auth QA": UUID("55555555-5555-4555-8555-555555555504"),
    "Bug Root-Cause Analysis": UUID("55555555-5555-4555-8555-555555555505"),
    "Performance & Load QA": UUID("55555555-5555-4555-8555-555555555506"),
}

MOCK_USERS: Dict[str, Dict[str, Any]] = {
    str(MOCK_MANAGER_SAMPATH_ID): {
        "id": str(MOCK_MANAGER_SAMPATH_ID),
        "name": "Sampath Kumar",
        "email": "sampath@qa.local",
        "password": "password123",
        "role": "manager",
        "capacity_hours_per_day": 8.0,
        "presence_status": "available",
        "picture": None,
    },
    str(MOCK_LEAD_BADARI_ID): {
        "id": str(MOCK_LEAD_BADARI_ID),
        "name": "Badari N",
        "email": "badari@qa.local",
        "password": "password123",
        "role": "project_lead",
        "capacity_hours_per_day": 8.0,
        "presence_status": "available",
        "picture": None,
    },
    str(MOCK_LEAD_HARIEDH_ID): {
        "id": str(MOCK_LEAD_HARIEDH_ID),
        "name": "Hariedh",
        "email": "hariedh@qa.local",
        "password": "password123",
        "role": "project_lead",
        "capacity_hours_per_day": 8.0,
        "presence_status": "available",
        "picture": None,
    },
    str(MOCK_TESTER_ASH_ID): {
        "id": str(MOCK_TESTER_ASH_ID),
        "name": "Ash",
        "email": "ash@qa.local",
        "password": "password123",
        "role": "tester",
        "capacity_hours_per_day": 8.0,
        "presence_status": "available",
        "picture": None,
    },
    str(MOCK_TESTER_MADHU_ID): {
        "id": str(MOCK_TESTER_MADHU_ID),
        "name": "Madhu",
        "email": "madhu@qa.local",
        "password": "password123",
        "role": "tester",
        "capacity_hours_per_day": 8.0,
        "presence_status": "busy",
        "picture": None,
    },
    str(MOCK_TESTER_KIRAN_ID): {
        "id": str(MOCK_TESTER_KIRAN_ID),
        "name": "Kiran",
        "email": "kiran@qa.local",
        "password": "password123",
        "role": "tester",
        "capacity_hours_per_day": 8.0,
        "presence_status": "available",
        "picture": None,
    },
    str(MOCK_ADMIN_ID): {
        "id": str(MOCK_ADMIN_ID),
        "name": "COE Admin",
        "email": "admin@qa.local",
        "password": "password123",
        "role": "admin",
        "capacity_hours_per_day": 8.0,
        "presence_status": "available",
        "picture": None,
    },
}


class CoeHubClient:
    """Client for COE Hub auth, bridge context APIs, and shared notifications."""

    def __init__(self) -> None:
        self._user_cache: Dict[str, tuple[float, Dict[str, Any]]] = {}
        self._ctx_cache: Dict[tuple, tuple[float, Dict[str, Any]]] = {}
        self._ctx_cache_ttl_sec = 30.0
        self._ctx_lock = threading.Lock()
        self._bridge_http = httpx.Client(
            timeout=3.0,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
        self._cache_ttl_sec = 60.0
        self._last_live_check_ok: Optional[bool] = None
        self._offline_until: float = 0.0
        self._offline_cooldown_sec: float = 30.0
        # Fallback in-memory notification store when COE Hub is offline
        self._fallback_notifications: List[Dict[str, Any]] = []
        self._idempotency_keys: set[str] = set()
        # Users seen via the live Hub (id -> {name, email, role}); lets us name teammates
        self._directory: Dict[str, Dict[str, Any]] = {}
        # Recently seen user JWTs (token -> claims) used to call the Hub on background paths
        self._tokens: Dict[str, Dict[str, Any]] = {}
        self._service_token: Optional[tuple[str, float]] = None
        self._bridge_retry_at: float = 0.0
        self._native = HubNativeAdapter(
            base_url=lambda: self.settings.COE_HUB_BASE_URL,
            directory=self._directory,
            default_timezone=lambda: self.settings.DEFAULT_TIMEZONE,
        )
        self._seed_initial_notifications()

    def _seed_initial_notifications(self) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        seed_notes = [
            {
                "id": str(uuid.uuid4()),
                "user_id": str(MOCK_LEAD_BADARI_ID),
                "type": "moie_onboarding_required",
                "title": "Onboard Ash to MOiE Career Mentor",
                "body": "Ash was synced from COE Hub (AI Development). Complete her 13-dimension baseline profile to unlock her Career Agent.",
                "status": "SENT",
                "priority": "HIGH",
                "project_id": str(MOCK_PROJECT_AIDEV_ID),
                "created_at": now_iso,
                "sent_at": now_iso,
                "read_at": None,
                "metadata_": {
                    "source": "moie_platform",
                    "deep_link": f"/teams?onboard={MOCK_TESTER_ASH_ID}",
                },
            },
            {
                "id": str(uuid.uuid4()),
                "user_id": str(MOCK_LEAD_BADARI_ID),
                "type": "moie_onboarding_required",
                "title": "Onboard Madhu to MOiE Career Mentor",
                "body": "Madhu was synced from COE Hub (AI Development). Complete his onboarding baseline to activate mentoring.",
                "status": "SENT",
                "priority": "NORMAL",
                "project_id": str(MOCK_PROJECT_AIDEV_ID),
                "created_at": now_iso,
                "sent_at": now_iso,
                "read_at": None,
                "metadata_": {
                    "source": "moie_platform",
                    "deep_link": f"/teams?onboard={MOCK_TESTER_MADHU_ID}",
                },
            },
        ]
        self._fallback_notifications.extend(seed_notes)

    @property
    def settings(self):
        return get_settings()

    @property
    def is_live(self) -> bool:
        if self.settings.COE_HUB_MODE == "mock":
            return False
        return bool(self._last_live_check_ok)

    def _service_headers(self) -> Dict[str, str]:
        return {"X-API-Key": self.settings.COE_HUB_API_KEY}

    def _use_live(self) -> bool:
        if self.settings.COE_HUB_MODE == "live":
            return True
        if self.settings.COE_HUB_MODE != "auto":
            return False
        return time.time() >= self._offline_until

    def _mark_offline(self) -> None:
        self._last_live_check_ok = False
        self._offline_until = time.time() + self._offline_cooldown_sec

    def _mark_online(self) -> None:
        self._last_live_check_ok = True
        self._offline_until = 0.0

    def _allow_fallback(self) -> bool:
        return self.settings.COE_HUB_MODE in ("auto", "mock")

    # ── Token handling (live Hub calls on behalf of users) ───────────────

    @staticmethod
    def _claims(token: str) -> Dict[str, Any]:
        try:
            return jwt.decode(token, options={"verify_signature": False})
        except jwt.PyJWTError:
            return {}

    def remember_token(self, token: Optional[str]) -> None:
        """Remember a user's Hub JWT so background paths can reuse it until it expires."""
        if not token:
            return
        claims = self._claims(token)
        if not claims.get("sub"):
            return
        now = time.time()
        self._tokens = {t: c for t, c in self._tokens.items() if c.get("exp", 0) > now + 60}
        self._tokens[token] = {**claims, "_seen": now}
        if len(self._tokens) > 50:
            oldest = sorted(self._tokens, key=lambda t: self._tokens[t]["_seen"])[:-50]
            for t in oldest:
                self._tokens.pop(t, None)

    def _service_login_token(self) -> Optional[str]:
        """Optional dedicated Hub account (COE_HUB_SERVICE_EMAIL/PASSWORD) for background jobs."""
        email, password = self.settings.COE_HUB_SERVICE_EMAIL, self.settings.COE_HUB_SERVICE_PASSWORD
        if not email or not password:
            return None
        if self._service_token and self._service_token[1] > time.time() + 300:
            return self._service_token[0]
        try:
            with httpx.Client(timeout=5.0) as client:
                resp = client.post(
                    f"{self.settings.COE_HUB_BASE_URL}/api/auth/login",
                    json={"email": email, "password": password},
                )
            if resp.status_code == 200:
                token = resp.json()["access_token"]
                exp = self._claims(token).get("exp", time.time() + 3600)
                self._service_token = (token, float(exp))
                return token
        except httpx.RequestError:
            pass
        return None

    def _pick_token(self, explicit: Optional[str] = None) -> Optional[str]:
        if explicit:
            self.remember_token(explicit)
            return explicit
        svc = self._service_login_token()
        if svc:
            return svc
        now = time.time()
        rank = {"admin": 0, "manager": 0, "delivery_manager": 0, "qa_manager": 0, "project_lead": 1, "lead": 1}
        live = [(t, c) for t, c in self._tokens.items() if c.get("exp", 0) > now + 60]
        if not live:
            return None
        live.sort(key=lambda tc: (rank.get(tc[1].get("role"), 2), -tc[1]["_seen"]))
        return live[0][0]

    def _bridge_get(self, path: str, params: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
        """Try a dedicated `/api/moie/*` bridge endpoint; None if the Hub does not provide it."""
        if time.time() < self._bridge_retry_at:
            return None
        resp = self._bridge_http.get(
            f"{self.settings.COE_HUB_BASE_URL}{path}", params=params, headers=self._service_headers()
        )
        if resp.status_code == 200:
            self._mark_online()
            return resp.json()
        self._bridge_retry_at = time.time() + 600  # not deployed / key rejected: don't hammer it
        return None

    def _native_call(self, build, explicit_token: Optional[str], empty: Dict[str, Any]) -> Dict[str, Any]:
        """Build a payload from the Hub's native API with a delegated token (empty if no token)."""
        token = self._pick_token(explicit_token)
        if not token:
            return empty
        result = build(token, self._claims(token))
        self._mark_online()
        result["source"] = "coe_hub_live"
        result["bridge"] = "native"
        return result

    # ── Auth & Profile ────────────────────────────────────────────────────

    def login(self, email: str, password: str) -> Optional[Dict[str, Any]]:
        """Authenticate against COE Hub `/api/auth/login`, with seeded fallback in auto/mock mode."""
        # Always attempt live COE Hub on explicit login (unless mode == 'mock') — never let a
        # transient offline cooldown cause a real password change to fall back to MOCK_USERS.
        if self.settings.COE_HUB_MODE in ("live", "auto"):
            try:
                timeout = httpx.Timeout(connect=3.0, read=10.0, write=5.0, pool=3.0)
                with httpx.Client(timeout=timeout) as client:
                    resp = client.post(
                        f"{self.settings.COE_HUB_BASE_URL}/api/auth/login",
                        json={"email": email, "password": password},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    data = resp.json()
                    data["source"] = "coe_hub_live"
                    self.remember_token(data.get("access_token"))
                    if data.get("user_id"):
                        self._directory.setdefault(str(data["user_id"]), {}).update(
                            {"id": str(data["user_id"]), "name": data.get("name"), "email": email, "role": data.get("role")}
                        )
                    return data
                if resp.status_code in (400, 401, 403):
                    self._mark_online()
                    return None
            except httpx.RequestError:
                self._mark_offline()
                if not self._allow_fallback():
                    raise

        if not self._allow_fallback():
            return None

        # Seeded fallback login (mints exact COE Hub HS256 JWT shape)
        from backend.auth import create_access_token

        for user in MOCK_USERS.values():
            if user["email"].lower() == email.strip().lower() and user["password"] == password:
                token = create_access_token(UUID(user["id"]), user["role"])
                return {
                    "access_token": token,
                    "token_type": "bearer",
                    "user_id": user["id"],
                    "name": user["name"],
                    "email": user["email"],
                    "role": user["role"],
                    "source": "mock_fallback",
                }
        return None

    def get_user_profile(
        self,
        user_id: UUID,
        role_hint: str = "tester",
        bearer_token: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Fetch user profile from COE Hub (`/api/auth/me` or `/api/users/me`) with 60s TTL cache."""
        cache_key = str(user_id)
        now = time.time()
        cached = self._user_cache.get(cache_key)
        if cached and (now - cached[0]) < self._cache_ttl_sec:
            return cached[1]

        if bearer_token:
            self.remember_token(bearer_token)
        if self._use_live() and bearer_token:
            headers = {"Authorization": f"Bearer {bearer_token}"}
            timeout = httpx.Timeout(connect=3.0, read=8.0, write=5.0, pool=3.0)
            for path in ("/api/auth/me", "/api/users/me"):
                try:
                    with httpx.Client(timeout=timeout) as client:
                        resp = client.get(f"{self.settings.COE_HUB_BASE_URL}{path}", headers=headers)
                    if resp.status_code == 200:
                        self._mark_online()
                        raw = resp.json()
                        profile = {
                            "id": str(raw.get("id", user_id)),
                            "name": raw.get("name") or raw.get("email", "MOiE User"),
                            "email": raw.get("email", f"{user_id}@qa.local"),
                            "role": raw.get("role", role_hint),
                            "picture": raw.get("picture"),
                        }
                        self._user_cache[cache_key] = (now, profile)
                        return profile
                except httpx.RequestError:
                    self._mark_offline()
                    break

        # Live Hub directory (teammates/leads learned from roster & context calls)
        known = self._directory.get(cache_key)
        if known and known.get("name") and self._last_live_check_ok:
            profile = {
                "id": cache_key,
                "name": known["name"],
                "email": known.get("email") or f"{cache_key}@unknown",
                "role": known.get("role") or role_hint,
                "picture": None,
            }
            self._user_cache[cache_key] = (now, profile)
            return profile

        # Fallback profile lookup
        mock = MOCK_USERS.get(cache_key)
        if mock and not self._last_live_check_ok:
            profile = {
                "id": mock["id"],
                "name": mock["name"],
                "email": mock["email"],
                "role": mock["role"],
                "picture": mock.get("picture"),
            }
        else:
            profile = {
                "id": cache_key,
                "name": f"User {cache_key[:8]}",
                "email": f"user-{cache_key[:8]}@qa.local",
                "role": role_hint,
                "picture": None,
            }
        self._user_cache[cache_key] = (now, profile)
        return profile

    def list_demo_accounts(self) -> List[Dict[str, str]]:
        return [
            {
                "name": u["name"],
                "email": u["email"],
                "password": u["password"],
                "role": u["role"],
                "user_id": u["id"],
            }
            for u in MOCK_USERS.values()
        ]

    def get_mock_user_by_id(self, user_id: UUID | str) -> Optional[Dict[str, Any]]:
        return MOCK_USERS.get(str(user_id))

    # ── Bridge Endpoint 1: Roster ─────────────────────────────────────────

    def _enrich_roster_with_managers(
        self, roster: Dict[str, Any], bearer_token: Optional[str] = None
    ) -> Dict[str, Any]:
        """Enrich live COE Hub roster with account-level Manager → Lead → Project links.

        COE Hub stores Manager hierarchy in `users.manager_id`, `manager_projects`, and
        `manager_project_allocations`, exposed natively via `/api/manager/projects`,
        `/api/manager/leads`, and `/api/manager/managers`. Even when `/api/moie/roster`
        does not yet include `manager` / `managed_leads`, this merges them automatically.
        """
        projects = roster.get("projects")
        if not isinstance(projects, list):
            return roster

        # Always cache directory entries for primary/secondary leads & testers from roster
        by_pid: Dict[str, Dict[str, Any]] = {}
        for proj in projects:
            pid = str(proj.get("project_id") or "")
            if pid:
                by_pid[pid] = proj
            pl = proj.get("primary_lead")
            if isinstance(pl, dict) and pl.get("id"):
                self._directory.setdefault(str(pl["id"]), {}).update(
                    {"id": str(pl["id"]), "name": pl.get("name"), "email": pl.get("email"), "role": "project_lead"}
                )
            for sl in proj.get("secondary_leads") or []:
                if isinstance(sl, dict) and sl.get("id"):
                    self._directory.setdefault(str(sl["id"]), {}).update(
                        {"id": str(sl["id"]), "name": sl.get("name"), "email": sl.get("email"), "role": "project_lead"}
                    )
            for t in proj.get("testers") or []:
                if isinstance(t, dict) and t.get("id"):
                    self._directory.setdefault(str(t["id"]), {}).update(
                        {
                            "id": str(t["id"]),
                            "name": t.get("name"),
                            "email": t.get("email"),
                            "role": t.get("role") or "tester",
                            "presence_status": t.get("presence_status"),
                        }
                    )

        token = self._pick_token(bearer_token)
        if not token:
            return roster

        claims = self._claims(token)
        role = str(claims.get("role") or "").lower()
        caller_id = str(claims.get("sub") or "")
        headers = {"Authorization": f"Bearer {token}"}

        def _attach_manager(proj_dict: Dict[str, Any], mgr_entry: Dict[str, Any]) -> None:
            mid = str(mgr_entry["id"])
            self._directory.setdefault(mid, {}).update(
                {"id": mid, "name": mgr_entry.get("name"), "email": mgr_entry.get("email"), "role": "manager"}
            )
            cur = proj_dict.get("manager")
            if not (isinstance(cur, dict) and cur.get("id")):
                proj_dict["manager"] = {"id": mid, "name": mgr_entry.get("name"), "email": mgr_entry.get("email")}
            elif str(cur["id"]) != mid:
                secs = proj_dict.setdefault("secondary_managers", [])
                if not any(
                    (str(s.get("id")) if isinstance(s, dict) else str(s)) == mid
                    for s in secs
                ):
                    secs.append({"id": mid, "name": mgr_entry.get("name"), "email": mgr_entry.get("email")})

        def _attach_managed_lead(proj_dict: Dict[str, Any], lead_entry: Dict[str, Any]) -> None:
            lid = str(lead_entry["id"])
            self._directory.setdefault(lid, {}).update(
                {
                    "id": lid,
                    "name": lead_entry.get("name"),
                    "email": lead_entry.get("email"),
                    "role": "project_lead",
                }
            )
            ml = proj_dict.setdefault("managed_leads", [])
            if not any(str(x.get("id")) == lid for x in ml):
                ml.append({"id": lid, "name": lead_entry.get("name"), "email": lead_entry.get("email")})

        try:
            if role in ("manager", "delivery_manager", "qa_manager") and caller_id:
                mgr_info = self._directory.get(caller_id) or {"id": caller_id, "name": "Manager", "email": None}
                mgr_entry = {"id": caller_id, "name": mgr_info.get("name"), "email": mgr_info.get("email")}

                resp_p = self._bridge_http.get(f"{self.settings.COE_HUB_BASE_URL}/api/manager/projects", headers=headers)
                mgr_projs = resp_p.json() if resp_p.status_code == 200 and isinstance(resp_p.json(), list) else []
                first_mgr_pid: Optional[str] = None
                for mp in mgr_projs:
                    pid = str(mp.get("id") or "")
                    if not pid:
                        continue
                    if not first_mgr_pid:
                        first_mgr_pid = pid
                    proj_dict = by_pid.get(pid)
                    if not proj_dict:
                        proj_dict = {
                            "project_id": pid,
                            "name": mp.get("name") or "Project",
                            "code": mp.get("code") or "",
                            "status": mp.get("status") or "active",
                            "timezone": self.settings.DEFAULT_TIMEZONE,
                            "primary_lead": mp.get("primary_lead") or {},
                            "secondary_leads": [],
                            "testers": [],
                            "project_skills": [],
                        }
                        projects.append(proj_dict)
                        by_pid[pid] = proj_dict
                    _attach_manager(proj_dict, mgr_entry)

                resp_l = self._bridge_http.get(f"{self.settings.COE_HUB_BASE_URL}/api/manager/leads", headers=headers)
                mgr_leads = resp_l.json() if resp_l.status_code == 200 and isinstance(resp_l.json(), list) else []
                for ld in mgr_leads:
                    lid = str(ld.get("id") or "")
                    if not lid:
                        continue
                    lead_entry = {"id": lid, "name": ld.get("name"), "email": ld.get("email")}
                    linked_any = False
                    for lp in ld.get("projects") or []:
                        pid = str(lp.get("id") or "")
                        if not pid:
                            continue
                        proj_dict = by_pid.get(pid)
                        if not proj_dict:
                            proj_dict = {
                                "project_id": pid,
                                "name": lp.get("name") or "Project",
                                "code": lp.get("code") or "",
                                "status": lp.get("status") or "active",
                                "timezone": self.settings.DEFAULT_TIMEZONE,
                                "primary_lead": lead_entry,
                                "secondary_leads": [],
                                "testers": [],
                                "project_skills": [],
                            }
                            projects.append(proj_dict)
                            by_pid[pid] = proj_dict
                        _attach_manager(proj_dict, mgr_entry)
                        _attach_managed_lead(proj_dict, lead_entry)
                        linked_any = True
                    # If the lead reports to this manager but isn't linked to a project yet,
                    # attach them to the manager's first allocated project so onboarding still works.
                    if not linked_any and first_mgr_pid and first_mgr_pid in by_pid:
                        _attach_manager(by_pid[first_mgr_pid], mgr_entry)
                        _attach_managed_lead(by_pid[first_mgr_pid], lead_entry)

            elif role == "admin":
                resp_m = self._bridge_http.get(f"{self.settings.COE_HUB_BASE_URL}/api/manager/managers", headers=headers)
                managers = resp_m.json() if resp_m.status_code == 200 and isinstance(resp_m.json(), list) else []
                resp_l = self._bridge_http.get(f"{self.settings.COE_HUB_BASE_URL}/api/manager/leads", headers=headers)
                all_leads = resp_l.json() if resp_l.status_code == 200 and isinstance(resp_l.json(), list) else []
                lead_projects_map: Dict[str, List[Dict[str, Any]]] = {
                    str(ld["id"]): (ld.get("projects") or []) for ld in all_leads if ld.get("id")
                }

                for m in managers:
                    mid = str(m.get("id") or "")
                    if not mid:
                        continue
                    mgr_entry = {"id": mid, "name": m.get("name"), "email": m.get("email")}
                    mgr_pids = [str(pid) for pid in (m.get("project_ids") or []) if pid]
                    for pid in mgr_pids:
                        if pid in by_pid:
                            _attach_manager(by_pid[pid], mgr_entry)
                    for ld in m.get("leads") or []:
                        lid = str(ld.get("id") or "")
                        if not lid:
                            continue
                        lead_entry = {"id": lid, "name": ld.get("name"), "email": ld.get("email")}
                        l_projs = lead_projects_map.get(lid) or []
                        linked_any = False
                        for lp in l_projs:
                            pid = str(lp.get("id") or "")
                            if pid in by_pid:
                                _attach_manager(by_pid[pid], mgr_entry)
                                _attach_managed_lead(by_pid[pid], lead_entry)
                                linked_any = True
                        if not linked_any and mgr_pids and mgr_pids[0] in by_pid:
                            _attach_manager(by_pid[mgr_pids[0]], mgr_entry)
                            _attach_managed_lead(by_pid[mgr_pids[0]], lead_entry)
        except httpx.RequestError:
            pass
        except Exception:
            pass

        return roster

    def get_roster(self, bearer_token: Optional[str] = None) -> Dict[str, Any]:
        """Active projects, leads, testers and skills: `/api/moie/roster`, else built from native Hub APIs."""
        if self._use_live():
            try:
                data = self._bridge_get("/api/moie/roster")
                if data is not None:
                    data["source"] = "coe_hub_live"
                    return self._enrich_roster_with_managers(data, bearer_token=bearer_token)
                native = self._native_call(
                    lambda tok, _c: self._native.build_roster(tok),
                    bearer_token,
                    {"synced_at": datetime.now(timezone.utc).isoformat(), "projects": [],
                     "source": "coe_hub_live_no_token"},
                )
                return self._enrich_roster_with_managers(native, bearer_token=bearer_token)
            except httpx.RequestError:
                self._mark_offline()
                if not self._allow_fallback():
                    raise

        if not self._allow_fallback():
            raise RuntimeError("COE Hub /api/moie/roster is unavailable and fallback is disabled")

        return self._build_mock_roster()

    def _build_mock_roster(self) -> Dict[str, Any]:
        return {
            "synced_at": datetime.now(timezone.utc).isoformat(),
            "source": "mock_fallback",
            "projects": [
                {
                    "project_id": str(MOCK_PROJECT_AIDEV_ID),
                    "name": "AI Development",
                    "code": "AIDEV",
                    "status": "active",
                    "timezone": "Asia/Kolkata",
                    "shift_start_time": "09:00:00",
                    "shift_end_time": "18:00:00",
                    "primary_lead": {
                        "id": str(MOCK_LEAD_BADARI_ID),
                        "name": "Badari N",
                        "email": "badari@qa.local",
                    },
                    "secondary_leads": [
                        {
                            "id": str(MOCK_LEAD_HARIEDH_ID),
                            "name": "Hariedh",
                            "email": "hariedh@qa.local",
                        }
                    ],
                    "testers": [
                        {
                            "id": str(MOCK_TESTER_ASH_ID),
                            "name": "Ash",
                            "email": "ash@qa.local",
                            "role": "tester",
                            "capacity_hours_per_day": 8.0,
                            "presence_status": "available",
                        },
                        {
                            "id": str(MOCK_TESTER_MADHU_ID),
                            "name": "Madhu",
                            "email": "madhu@qa.local",
                            "role": "tester",
                            "capacity_hours_per_day": 8.0,
                            "presence_status": "busy",
                        },
                        {
                            "id": str(MOCK_TESTER_KIRAN_ID),
                            "name": "Kiran",
                            "email": "kiran@qa.local",
                            "role": "tester",
                            "capacity_hours_per_day": 8.0,
                            "presence_status": "available",
                        },
                    ],
                    "project_skills": [
                        {
                            "id": str(MOCK_SKILL_IDS["API Testing"]),
                            "name": "API Testing",
                            "description": "REST, GraphQL, contract & auth payload validation",
                        },
                        {
                            "id": str(MOCK_SKILL_IDS["Playwright Automation"]),
                            "name": "Playwright Automation",
                            "description": "End-to-end browser automation & flake triage",
                        },
                        {
                            "id": str(MOCK_SKILL_IDS["Test Case Design"]),
                            "name": "Test Case Design",
                            "description": "Boundary, negative, and risk-based test authoring",
                        },
                        {
                            "id": str(MOCK_SKILL_IDS["Security & Auth QA"]),
                            "name": "Security & Auth QA",
                            "description": "RBAC, JWT rotation, IDOR & session security checks",
                        },
                        {
                            "id": str(MOCK_SKILL_IDS["Bug Root-Cause Analysis"]),
                            "name": "Bug Root-Cause Analysis",
                            "description": "Network logs, HAR traces, DB inspection & repro isolation",
                        },
                        {
                            "id": str(MOCK_SKILL_IDS["Performance & Load QA"]),
                            "name": "Performance & Load QA",
                            "description": "Latency profiling, k6/Locust load tests & bottleneck spotting",
                        },
                    ],
                },
                {
                    "project_id": str(MOCK_PROJECT_PAYCORE_ID),
                    "name": "PayCore QA",
                    "code": "PAYCORE",
                    "status": "active",
                    "timezone": "Asia/Kolkata",
                    "shift_start_time": "09:00:00",
                    "shift_end_time": "18:00:00",
                    "manager": {
                        "id": str(MOCK_MANAGER_SAMPATH_ID),
                        "name": "Sampath Kumar",
                        "email": "sampath@qa.local",
                    },
                    "secondary_managers": [],
                    "primary_lead": {
                        "id": str(MOCK_LEAD_HARIEDH_ID),
                        "name": "Hariedh",
                        "email": "hariedh@qa.local",
                    },
                    "secondary_leads": [],
                    "testers": [
                        {
                            "id": str(MOCK_TESTER_KIRAN_ID),
                            "name": "Kiran",
                            "email": "kiran@qa.local",
                            "role": "tester",
                            "capacity_hours_per_day": 8.0,
                            "presence_status": "available",
                        },
                    ],
                    "project_skills": [
                        {
                            "id": str(MOCK_SKILL_IDS["API Testing"]),
                            "name": "API Testing",
                            "description": "REST, GraphQL, contract & auth payload validation",
                        },
                        {
                            "id": str(MOCK_SKILL_IDS["Security & Auth QA"]),
                            "name": "Security & Auth QA",
                            "description": "RBAC, JWT rotation, IDOR & session security checks",
                        },
                    ],
                },
            ],
        }

    # ── Bridge Endpoint 2: User Telemetry Context ─────────────────────────

    def get_user_context(
        self,
        user_id: UUID,
        days: int = 14,
        project_id: Optional[UUID] = None,
        bearer_token: Optional[str] = None,
        lite: bool = False,
    ) -> Dict[str, Any]:
        """14-day work signals for a tester: `/api/moie/context/user/{id}`, else built from native Hub APIs."""
        if self._use_live():
            cache_key = ("user_ctx", str(user_id), days, str(project_id or ""), lite)
            now = time.time()
            with self._ctx_lock:
                hit = self._ctx_cache.get(cache_key)
            if hit and (now - hit[0]) < self._ctx_cache_ttl_sec:
                return hit[1]

            params: Dict[str, Any] = {"days": days}
            if project_id:
                params["project_id"] = str(project_id)
            try:
                data = self._bridge_get(f"/api/moie/context/user/{user_id}", params)
                if data is not None:
                    data["source"] = "coe_hub_live"
                    with self._ctx_lock:
                        if len(self._ctx_cache) > 300:
                            self._ctx_cache.clear()
                        self._ctx_cache[cache_key] = (now, data)
                    return data
                res = self._native_call(
                    lambda tok, claims: self._native.build_user_context(
                        tok, str(user_id), days=days,
                        project_id=str(project_id) if project_id else None,
                        token_sub=claims.get("sub"),
                        lite=lite,
                    ),
                    bearer_token,
                    self._empty_user_context(user_id, days),
                )
                with self._ctx_lock:
                    if len(self._ctx_cache) > 300:
                        self._ctx_cache.clear()
                    self._ctx_cache[cache_key] = (now, res)
                return res
            except httpx.RequestError:
                self._mark_offline()
                if not self._allow_fallback():
                    raise

        return self._build_mock_user_context(user_id, days=days)

    def _empty_user_context(self, user_id: UUID, days: int) -> Dict[str, Any]:
        """Live Hub reachable but no user token seen yet: empty (not seeded) context."""
        known = self._directory.get(str(user_id), {})
        return {
            "source": "coe_hub_live_no_token",
            "user": {
                "id": str(user_id),
                "name": known.get("name") or f"User {str(user_id)[:8]}",
                "email": known.get("email") or f"{user_id}@unknown",
                "role": known.get("role") or "tester",
                "presence_status": "available",
                "capacity_hours_per_day": 8.0,
            },
            "window_days": days,
            "tasks": {"summary": {"total": 0, "pending": 0, "in_progress": 0, "submitted": 0},
                      "items": [], "monthly_completed_counts": []},
            "dsrs": {"submitted_count": 0, "streak_days": 0, "recent": []},
            "bugs": {"total_reported": 0, "by_severity": {}, "rejected_duplicate_notes_count": 0, "recent": []},
            "testsmith": {"ai_runs_total": 0, "ai_runs_approved": 0, "authored_cases_approved": 0,
                          "open_run_cases": [], "executed_results_count": 0, "review_notes": []},
            "skills": {"marks": [], "lead_evaluations": []},
            "checkpoints": {"total": 0, "no_blockers": 0, "blockers_reported": 0, "recent_blockers": []},
            "calendar_events": [],
        }

    def _build_mock_user_context(self, user_id: UUID, days: int = 14) -> Dict[str, Any]:
        uid_str = str(user_id)
        user = MOCK_USERS.get(
            uid_str,
            {
                "id": uid_str,
                "name": "QA Tester",
                "email": "tester@qa.local",
                "role": "tester",
                "presence_status": "available",
                "capacity_hours_per_day": 8.0,
            },
        )
        today = date.today()

        # Differentiate seeded skill marks slightly per teammate so radar charts look authentic
        if user_id == MOCK_TESTER_MADHU_ID:
            skill_marks = [
                {"skill_id": str(MOCK_SKILL_IDS["API Testing"]), "skill_name": "API Testing", "known": True, "level": 3},
                {"skill_id": str(MOCK_SKILL_IDS["Playwright Automation"]), "skill_name": "Playwright Automation", "known": True, "level": 4},
                {"skill_id": str(MOCK_SKILL_IDS["Test Case Design"]), "skill_name": "Test Case Design", "known": True, "level": 3},
                {"skill_id": str(MOCK_SKILL_IDS["Security & Auth QA"]), "skill_name": "Security & Auth QA", "known": False, "level": 2},
                {"skill_id": str(MOCK_SKILL_IDS["Bug Root-Cause Analysis"]), "skill_name": "Bug Root-Cause Analysis", "known": True, "level": 3},
                {"skill_id": str(MOCK_SKILL_IDS["Performance & Load QA"]), "skill_name": "Performance & Load QA", "known": False, "level": 1},
            ]
        elif user_id == MOCK_TESTER_KIRAN_ID:
            skill_marks = [
                {"skill_id": str(MOCK_SKILL_IDS["API Testing"]), "skill_name": "API Testing", "known": True, "level": 2},
                {"skill_id": str(MOCK_SKILL_IDS["Playwright Automation"]), "skill_name": "Playwright Automation", "known": False, "level": 2},
                {"skill_id": str(MOCK_SKILL_IDS["Test Case Design"]), "skill_name": "Test Case Design", "known": True, "level": 4},
                {"skill_id": str(MOCK_SKILL_IDS["Security & Auth QA"]), "skill_name": "Security & Auth QA", "known": False, "level": 1},
                {"skill_id": str(MOCK_SKILL_IDS["Bug Root-Cause Analysis"]), "skill_name": "Bug Root-Cause Analysis", "known": True, "level": 4},
                {"skill_id": str(MOCK_SKILL_IDS["Performance & Load QA"]), "skill_name": "Performance & Load QA", "known": False, "level": 2},
            ]
        else:
            skill_marks = [
                {"skill_id": str(MOCK_SKILL_IDS["API Testing"]), "skill_name": "API Testing", "known": True, "level": 4},
                {"skill_id": str(MOCK_SKILL_IDS["Playwright Automation"]), "skill_name": "Playwright Automation", "known": False, "level": 2},
                {"skill_id": str(MOCK_SKILL_IDS["Test Case Design"]), "skill_name": "Test Case Design", "known": True, "level": 4},
                {"skill_id": str(MOCK_SKILL_IDS["Security & Auth QA"]), "skill_name": "Security & Auth QA", "known": False, "level": 2},
                {"skill_id": str(MOCK_SKILL_IDS["Bug Root-Cause Analysis"]), "skill_name": "Bug Root-Cause Analysis", "known": True, "level": 3},
                {"skill_id": str(MOCK_SKILL_IDS["Performance & Load QA"]), "skill_name": "Performance & Load QA", "known": False, "level": 1},
            ]

        return {
            "source": "mock_fallback",
            "user": {
                "id": user["id"],
                "name": user["name"],
                "email": user["email"],
                "role": user["role"],
                "presence_status": user.get("presence_status", "available"),
                "capacity_hours_per_day": user.get("capacity_hours_per_day", 8.0),
                "current_allocation_pct": 85.0,
            },
            "window_days": days,
            "tasks": {
                "summary": {"total": 12, "pending": 2, "in_progress": 2, "submitted": 8},
                "items": [
                    {
                        "assignment_id": str(uuid.uuid5(user_id, "task-1")),
                        "project_id": str(MOCK_PROJECT_AIDEV_ID),
                        "change_summary": "Validate auth token refresh & RBAC isolation flow",
                        "task_type": "functional",
                        "status": "submitted",
                        "growth_note": "Stretch into security edge-case verification",
                        "rationale": "Strong API fundamentals",
                        "progress_pct": 100,
                        "is_blocked": False,
                        "created_at": (datetime.now(timezone.utc) - timedelta(days=2)).isoformat(),
                        "latest_report_answers": {"what_tested": "Token rotation & expiry"},
                    },
                    {
                        "assignment_id": str(uuid.uuid5(user_id, "task-2")),
                        "project_id": str(MOCK_PROJECT_AIDEV_ID),
                        "change_summary": "Automate TestSmith smoke suite in Playwright",
                        "task_type": "automation",
                        "status": "in_progress",
                        "growth_note": "Build reusable page object fixtures",
                        "rationale": "Closes Playwright skill gap",
                        "progress_pct": 60,
                        "is_blocked": False,
                        "created_at": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(),
                        "latest_report_answers": {"what_tested": "Login & run creation specs"},
                    },
                    {
                        "assignment_id": str(uuid.uuid5(user_id, "task-3")),
                        "project_id": str(MOCK_PROJECT_AIDEV_ID),
                        "change_summary": "Verify webhook HMAC replay handling on staging",
                        "task_type": "security",
                        "status": "pending",
                        "growth_note": "Document negative payload matrix",
                        "rationale": "Prepare for API security ownership",
                        "progress_pct": 0,
                        "is_blocked": False,
                        "created_at": datetime.now(timezone.utc).isoformat(),
                        "latest_report_answers": {},
                    },
                ],
                "monthly_completed_counts": [
                    {"month": "2026-09", "tasks": 11, "test_runs": 5, "dsrs": 19},
                    {"month": "2026-10", "tasks": 14, "test_runs": 6, "dsrs": 20},
                    {"month": "2026-11", "tasks": 18, "test_runs": 9, "dsrs": 21},
                    {"month": "2026-12", "tasks": 8, "test_runs": 4, "dsrs": 9},
                ],
            },
            "dsrs": {
                "submitted_count": 9,
                "streak_days": 5,
                "recent": [
                    {
                        "report_date": (today - timedelta(days=1)).isoformat(),
                        "tasks_accomplished": "Completed login & refresh regression suite",
                        "tomorrow_plan": "Start webhook signature edge cases",
                        "blockers": "Staging DB latency during peak load",
                        "ai_summary": "Consistent regression delivery; flagged staging latency early.",
                    }
                ],
            },
            "bugs": {
                "total_reported": 7,
                "by_severity": {"P1": 1, "P2": 3, "P3": 3},
                "rejected_duplicate_notes_count": 1,
                "recent": [
                    {
                        "id": str(uuid.uuid5(user_id, "bug-1")),
                        "title": "Session expires prematurely on background tab switch",
                        "severity": "P2",
                        "status": "open",
                        "created_at": (datetime.now(timezone.utc) - timedelta(days=3)).isoformat(),
                    }
                ],
            },
            "testsmith": {
                "ai_runs_total": 4,
                "ai_runs_approved": 3,
                "authored_cases_approved": 18,
                "open_run_cases": [
                    {
                        "run_case_id": str(uuid.uuid5(user_id, "rc-1")),
                        "run_name": "Build 4.2 Smoke",
                        "case_title": "Checkout 3DS callback fallback",
                        "current_status": "NotRun",
                    }
                ],
                "executed_results_count": 42,
                "review_notes": ["Add negative payload assertions for 422 responses"],
            },
            "skills": {
                "marks": skill_marks,
                "lead_evaluations": [
                    {
                        "feedback": "Very thorough bug repro steps; encourage stronger Playwright automation ownership.",
                        "created_at": (datetime.now(timezone.utc) - timedelta(days=10)).isoformat(),
                    }
                ],
            },
            "checkpoints": {
                "total": 10,
                "no_blockers": 8,
                "blockers_reported": 2,
                "recent_blockers": [
                    {
                        "shift_date": (today - timedelta(days=3)).isoformat(),
                        "blocker_details": "Test environment OAuth callback returning 502 intermittently",
                    }
                ],
            },
            "calendar_events": [
                {"date": (today - timedelta(days=1)).isoformat(), "types": ["dsr_submitted", "task_completed"]},
                {"date": (today - timedelta(days=3)).isoformat(), "types": ["blocker_reported", "dsr_submitted"]},
            ],
        }

    # ── Bridge Endpoint 3: Lead Team Context ──────────────────────────────

    def get_lead_team_context(
        self, lead_id: UUID, days: int = 7, bearer_token: Optional[str] = None
    ) -> Dict[str, Any]:
        if self._use_live():
            try:
                data = self._bridge_get(f"/api/moie/context/lead/{lead_id}/team", {"days": days})
                if data is not None:
                    data["source"] = "coe_hub_live"
                    return data
                return self._native_call(
                    lambda tok, claims: self._native.build_lead_team_context(
                        tok, str(lead_id), days=days, is_admin=claims.get("role") == "admin"
                    ),
                    bearer_token,
                    {"source": "coe_hub_live_no_token", "lead_id": str(lead_id), "window_days": days,
                     "operational_metrics": {}, "projects": []},
                )
            except httpx.RequestError:
                self._mark_offline()
                if not self._allow_fallback():
                    raise

        roster = self._build_mock_roster()
        return {
            "source": "mock_fallback",
            "lead_id": str(lead_id),
            "window_days": days,
            "operational_metrics": {
                "avg_approval_turnaround_hours": 3.4,
                "standup_completion_rate_pct": 92,
                "dsr_compliance_pct": 94,
                "pending_approvals_count": 3,
                "team_allocation_avg_pct": 84,
            },
            "projects": roster["projects"],
        }

    # ── Bridge Endpoint 4 & Shared Bell Notifications ─────────────────────

    def push_notification(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Push mentoring notification into COE Hub's shared notifications table."""
        idem_key = payload.get("idempotency_key")
        if self._use_live() and time.time() >= self._bridge_retry_at:
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.post(
                        f"{self.settings.COE_HUB_BASE_URL}/api/moie/notifications",
                        json=payload,
                        headers=self._service_headers(),
                    )
                if resp.status_code in (200, 201):
                    self._mark_online()
                    return resp.json()
                # Hub has no /api/moie/notifications yet: keep MOiE-originated alerts locally
                self._bridge_retry_at = time.time() + 600
            except httpx.RequestError:
                self._mark_offline()
                if not self._allow_fallback():
                    raise

        if idem_key and idem_key in self._idempotency_keys:
            return {"status": "deduplicated", "idempotency_key": idem_key}
        if idem_key:
            self._idempotency_keys.add(idem_key)

        now_iso = datetime.now(timezone.utc).isoformat()
        note = {
            "id": str(uuid.uuid4()),
            "user_id": str(payload["user_id"]),
            "type": payload["type"],
            "title": payload["title"],
            "body": payload.get("body", ""),
            "status": "SENT",
            "priority": payload.get("priority", "NORMAL"),
            "project_id": str(payload["project_id"]) if payload.get("project_id") else None,
            "created_at": now_iso,
            "sent_at": now_iso,
            "read_at": None,
            "metadata_": payload.get("metadata_", {"source": "moie_platform"}),
        }
        self._fallback_notifications.insert(0, note)
        return note

    def list_notifications(self, user_id: UUID, bearer_token: Optional[str] = None) -> List[Dict[str, Any]]:
        if self._use_live() and bearer_token:
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.get(
                        f"{self.settings.COE_HUB_BASE_URL}/api/notifications",
                        headers={"Authorization": f"Bearer {bearer_token}"},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    hub_notes = resp.json()
                    local = [n for n in self._fallback_notifications if n["user_id"] == str(user_id)]
                    merged = (hub_notes if isinstance(hub_notes, list) else []) + local
                    return sorted(merged, key=lambda n: n.get("created_at") or "", reverse=True)
            except httpx.RequestError:
                self._mark_offline()
        uid = str(user_id)
        return [n for n in self._fallback_notifications if n["user_id"] == uid]

    def unread_count(self, user_id: UUID, bearer_token: Optional[str] = None) -> int:
        if self._use_live() and bearer_token:
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.get(
                        f"{self.settings.COE_HUB_BASE_URL}/api/notifications/unread-count",
                        headers={"Authorization": f"Bearer {bearer_token}"},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    local_unread = sum(
                        1 for n in self._fallback_notifications
                        if n["user_id"] == str(user_id) and n["status"] != "READ"
                    )
                    return int(resp.json().get("unread", 0)) + local_unread
            except httpx.RequestError:
                self._mark_offline()
        uid = str(user_id)
        return sum(
            1
            for n in self._fallback_notifications
            if n["user_id"] == uid and n["status"] != "READ"
        )

    def mark_notifications_read(
        self,
        user_id: UUID,
        notification_ids: List[str],
        bearer_token: Optional[str] = None,
    ) -> int:
        local_count = self._mark_local_read(user_id, notification_ids)
        if self._use_live() and bearer_token:
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.post(
                        f"{self.settings.COE_HUB_BASE_URL}/api/notifications/read",
                        json={"notification_ids": notification_ids},
                        headers={"Authorization": f"Bearer {bearer_token}"},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    return int(resp.json().get("marked_read", 0)) + local_count
            except httpx.RequestError:
                self._mark_offline()
        return local_count

    def _mark_local_read(self, user_id: UUID, notification_ids: List[str]) -> int:
        uid = str(user_id)
        id_set = set(notification_ids)
        now_iso = datetime.now(timezone.utc).isoformat()
        count = 0
        for n in self._fallback_notifications:
            if n["user_id"] != uid:
                continue
            if not id_set or n["id"] in id_set:
                if n["status"] != "READ":
                    n["status"] = "READ"
                    n["read_at"] = now_iso
                    count += 1
        return count

    def dismiss_notification(
        self,
        user_id: UUID,
        notification_id: str,
        bearer_token: Optional[str] = None,
    ) -> bool:
        uid_local = str(user_id)
        if any(n["user_id"] == uid_local and n["id"] == notification_id for n in self._fallback_notifications):
            self._fallback_notifications = [
                n for n in self._fallback_notifications
                if not (n["user_id"] == uid_local and n["id"] == notification_id)
            ]
            return True
        if self._use_live() and bearer_token:
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.delete(
                        f"{self.settings.COE_HUB_BASE_URL}/api/notifications/{notification_id}",
                        headers={"Authorization": f"Bearer {bearer_token}"},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    return True
            except httpx.RequestError:
                self._mark_offline()

        uid = str(user_id)
        before = len(self._fallback_notifications)
        self._fallback_notifications = [
            n
            for n in self._fallback_notifications
            if not (n["user_id"] == uid and n["id"] == notification_id)
        ]
        return len(self._fallback_notifications) < before

    def clear_notifications(self, user_id: UUID, bearer_token: Optional[str] = None) -> int:
        local_before = len(self._fallback_notifications)
        self._fallback_notifications = [n for n in self._fallback_notifications if n["user_id"] != str(user_id)]
        local_cleared = local_before - len(self._fallback_notifications)
        if self._use_live() and bearer_token:
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.delete(
                        f"{self.settings.COE_HUB_BASE_URL}/api/notifications",
                        headers={"Authorization": f"Bearer {bearer_token}"},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    return int(resp.json().get("cleared", 0)) + local_cleared
            except httpx.RequestError:
                self._mark_offline()
        return local_cleared


coe_hub_client = CoeHubClient()
