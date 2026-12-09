"""HTTP Bridge Client for COE Hub (D:\\Coe\\moie) with clean mock/seed fallback.

In `COE_HUB_MODE=auto` (default):
- Attempts live HTTP calls to `{COE_HUB_BASE_URL}` (`http://localhost:8000`).
- If COE Hub is offline or `moie_bridge` endpoints are not deployed yet (404/connection error),
  transparently serves deterministic seeded data matching Section 4.1 contracts so MOiE Platform
  runs end-to-end immediately and switches to live COE Hub automatically once available.
"""

from __future__ import annotations

import time
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID

import httpx

from backend.config import get_settings

# Deterministic UUIDs for seeded fallback roster (matches MOIE_PLATFORM_SPEC.md examples)
MOCK_PROJECT_AIDEV_ID = UUID("11111111-1111-4111-8111-111111111101")
MOCK_PROJECT_PAYCORE_ID = UUID("11111111-1111-4111-8111-111111111102")

MOCK_LEAD_BADARI_ID = UUID("22222222-2222-4222-8222-222222222201")
MOCK_LEAD_HARIEDH_ID = UUID("22222222-2222-4222-8222-222222222202")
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
        self._cache_ttl_sec = 60.0
        self._last_live_check_ok: Optional[bool] = None
        self._offline_until: float = 0.0
        self._offline_cooldown_sec: float = 30.0
        # Fallback in-memory notification store when COE Hub is offline
        self._fallback_notifications: List[Dict[str, Any]] = []
        self._idempotency_keys: set[str] = set()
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

    # ── Auth & Profile ────────────────────────────────────────────────────

    def login(self, email: str, password: str) -> Optional[Dict[str, Any]]:
        """Authenticate against COE Hub `/api/auth/login`, with seeded fallback in auto/mock mode."""
        if self._use_live():
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.post(
                        f"{self.settings.COE_HUB_BASE_URL}/api/auth/login",
                        json={"email": email, "password": password},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    data = resp.json()
                    data["source"] = "coe_hub_live"
                    return data
                if resp.status_code == 401:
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

        if self._use_live() and bearer_token:
            headers = {"Authorization": f"Bearer {bearer_token}"}
            for path in ("/api/auth/me", "/api/users/me"):
                try:
                    with httpx.Client(timeout=1.0) as client:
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

        # Fallback profile lookup
        mock = MOCK_USERS.get(cache_key)
        if mock:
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

    def get_roster(self) -> Dict[str, Any]:
        """Fetch active projects, leads, testers, and skills from COE Hub `/api/moie/roster`."""
        if self._use_live():
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.get(
                        f"{self.settings.COE_HUB_BASE_URL}/api/moie/roster",
                        headers=self._service_headers(),
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    data = resp.json()
                    data["source"] = "coe_hub_live"
                    return data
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
                }
            ],
        }

    # ── Bridge Endpoint 2: User Telemetry Context ─────────────────────────

    def get_user_context(
        self,
        user_id: UUID,
        days: int = 14,
        project_id: Optional[UUID] = None,
    ) -> Dict[str, Any]:
        """Fetch 14-day COE Hub work signals for a tester."""
        if self._use_live():
            params: Dict[str, Any] = {"days": days}
            if project_id:
                params["project_id"] = str(project_id)
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.get(
                        f"{self.settings.COE_HUB_BASE_URL}/api/moie/context/user/{user_id}",
                        params=params,
                        headers=self._service_headers(),
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    data = resp.json()
                    data["source"] = "coe_hub_live"
                    return data
            except httpx.RequestError:
                self._mark_offline()
                if not self._allow_fallback():
                    raise

        return self._build_mock_user_context(user_id, days=days)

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

    def get_lead_team_context(self, lead_id: UUID, days: int = 7) -> Dict[str, Any]:
        if self._use_live():
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.get(
                        f"{self.settings.COE_HUB_BASE_URL}/api/moie/context/lead/{lead_id}/team",
                        params={"days": days},
                        headers=self._service_headers(),
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    data = resp.json()
                    data["source"] = "coe_hub_live"
                    return data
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
        if self._use_live():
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
                    return resp.json()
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
                    return int(resp.json().get("unread", 0))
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
                    return int(resp.json().get("marked_read", 0))
            except httpx.RequestError:
                self._mark_offline()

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
        if self._use_live() and bearer_token:
            try:
                with httpx.Client(timeout=1.0) as client:
                    resp = client.delete(
                        f"{self.settings.COE_HUB_BASE_URL}/api/notifications",
                        headers={"Authorization": f"Bearer {bearer_token}"},
                    )
                if resp.status_code == 200:
                    self._mark_online()
                    return int(resp.json().get("cleared", 0))
            except httpx.RequestError:
                self._mark_offline()

        uid = str(user_id)
        before = len(self._fallback_notifications)
        self._fallback_notifications = [n for n in self._fallback_notifications if n["user_id"] != uid]
        return before - len(self._fallback_notifications)


coe_hub_client = CoeHubClient()
