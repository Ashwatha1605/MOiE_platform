"""Adapter that builds MOiE bridge payloads from COE Hub's *native* REST API.

The MOiE spec (§4.1) asks COE Hub to expose `/api/moie/roster`, `/api/moie/context/...` bridge
endpoints. Until those exist in the Hub, this adapter produces the same payload shapes by calling
endpoints the Hub already has (`/api/projects/`, `/api/projects/{id}/testers`, `allocated-tasks`,
`reports`, `/api/standup/dsrs`, `/api/bugs/project/{id}`, `skill-matrix`, `/api/test-cases/history`,
`/api/testers/{id}/evaluations`) using a Bearer JWT, so the Hub's own RBAC decides what is visible.

All methods take the Bearer token to use. Connection failures raise `httpx.RequestError`; HTTP
errors (401/403/404) degrade to "no data" for that sub-resource.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

import httpx

OPEN_STATUSES = ("pending", "in_progress")
PENDING_APPROVAL_BUG_STATES = ("pending approval", "submitted")


def _parse_dt(value: Any) -> Optional[datetime]:
    if not value or not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _parse_date(value: Any) -> Optional[date]:
    if not value or not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def _workdays_between(start: date, end: date) -> int:
    n, d = 0, start
    while d <= end:
        if d.weekday() < 5:
            n += 1
        d += timedelta(days=1)
    return n


def _prev_workday(d: date) -> date:
    d -= timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def _streak(dates: set[date], today: date) -> int:
    """Consecutive working days with a DSR, ending today or the last working day."""
    if not dates:
        return 0
    cursor = today
    while cursor.weekday() >= 5:
        cursor -= timedelta(days=1)
    if cursor not in dates:
        cursor = _prev_workday(cursor)
        if cursor not in dates:
            return 0
    n = 0
    while cursor in dates:
        n += 1
        cursor = _prev_workday(cursor)
    return n


def _day_buckets(today: date) -> tuple[list[date], list[tuple[str, date, date]]]:
    """Last 7 days, plus four trailing 7-day windows (Wk -3 … This Wk) ending today."""
    daily = [today - timedelta(days=o) for o in range(6, -1, -1)]
    weekly = []
    for i, label in enumerate(("Wk -3", "Wk -2", "Wk -1", "This Wk")):
        end = today - timedelta(days=7 * (3 - i))
        weekly.append((label, end - timedelta(days=6), end))
    return daily, weekly


def _count_on(dates: List[Optional[date]], start: date, end: date) -> int:
    return sum(1 for d in dates if d and start <= d <= end)


class HubNativeAdapter:
    def __init__(
        self,
        base_url: Callable[[], str],
        directory: Dict[str, Dict[str, Any]],
        timeout: float = 8.0,
        cache_ttl: float = 45.0,
        default_timezone: Callable[[], str] = lambda: "Asia/Kolkata",
    ) -> None:
        self._base_url = base_url
        self._directory = directory  # shared user directory (id -> {name,email,role,...})
        self._timeout = timeout
        self._ttl = cache_ttl
        self._tz = default_timezone
        self._cache: Dict[tuple, tuple[float, Any]] = {}
        self._cache_lock = threading.Lock()
        self._inflight: Dict[tuple, threading.Lock] = {}
        self._http = httpx.Client(
            timeout=self._timeout,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )

    # ── HTTP ──────────────────────────────────────────────────────────────

    def _get(self, token: str, path: str, params: Optional[Dict[str, Any]] = None) -> Any:
        key = (token, path, tuple(sorted((params or {}).items())))
        now = time.time()
        with self._cache_lock:
            hit = self._cache.get(key)
            if hit and now - hit[0] < self._ttl:
                return hit[1]
            key_lock = self._inflight.setdefault(key, threading.Lock())
        with key_lock:
            now = time.time()
            with self._cache_lock:
                hit = self._cache.get(key)
            if hit and now - hit[0] < self._ttl:
                return hit[1]
            resp = self._http.get(
                f"{self._base_url()}{path}",
                params=params,
                headers={"Authorization": f"Bearer {token}"},
            )
            data = resp.json() if resp.status_code == 200 else None
            with self._cache_lock:
                if len(self._cache) > 500:
                    self._cache.clear()
                    self._inflight.clear()
                self._cache[key] = (time.time(), data)
            return data

    def _remember(self, uid: Any, name: Any, email: Any, role: str = "tester", **extra: Any) -> None:
        if not uid:
            return
        entry = self._directory.setdefault(str(uid), {})
        entry.update({"id": str(uid), "name": name or entry.get("name"), "email": email or entry.get("email"), "role": role or entry.get("role")})
        entry.update({k: v for k, v in extra.items() if v is not None})

    def _projects(self, token: str) -> List[Dict[str, Any]]:
        data = self._get(token, "/api/projects/")
        return data if isinstance(data, list) else []

    def _testers(self, token: str, project_id: str) -> List[Dict[str, Any]]:
        data = self._get(token, f"/api/projects/{project_id}/testers")
        testers = data if isinstance(data, list) else []
        for t in testers:
            self._remember(t.get("id"), t.get("name"), t.get("email"), t.get("role", "tester"),
                           presence_status=(t.get("presence") or {}).get("status"))
        return testers

    @staticmethod
    def _lead_ids(project: Dict[str, Any]) -> List[str]:
        ids = [str(project["lead_id"])] if project.get("lead_id") else []
        ids += [str(x) for x in (project.get("secondary_lead_ids") or [])]
        ids += [str(s["id"]) for s in (project.get("secondary_leads") or []) if isinstance(s, dict) and s.get("id")]
        return list(dict.fromkeys(ids))

    # ── Roster ────────────────────────────────────────────────────────────

    def build_roster(self, token: str, only_lead_id: Optional[str] = None) -> Dict[str, Any]:
        out: List[Dict[str, Any]] = []
        for p in self._projects(token):
            pid = str(p["id"])
            leads = self._lead_ids(p)
            if only_lead_id and only_lead_id not in leads:
                continue
            primary = None
            if p.get("lead_id"):
                primary = {"id": str(p["lead_id"]), "name": p.get("lead_name"), "email": p.get("lead_email")}
                self._remember(primary["id"], primary["name"], primary["email"], "project_lead")
            secondary = []
            for s in p.get("secondary_leads") or []:
                if isinstance(s, dict) and s.get("id"):
                    secondary.append({"id": str(s["id"]), "name": s.get("name"), "email": s.get("email")})
                    self._remember(s["id"], s.get("name"), s.get("email"), "project_lead")

            # Manager-ready extraction: automatically picks up COE Hub manager fields once added
            raw_mgr = p.get("manager") or p.get("primary_manager")
            primary_manager = None
            if isinstance(raw_mgr, dict) and raw_mgr.get("id"):
                primary_manager = {
                    "id": str(raw_mgr["id"]),
                    "name": raw_mgr.get("name"),
                    "email": raw_mgr.get("email"),
                }
            elif p.get("manager_id"):
                primary_manager = {
                    "id": str(p["manager_id"]),
                    "name": p.get("manager_name"),
                    "email": p.get("manager_email"),
                }
            if primary_manager:
                self._remember(primary_manager["id"], primary_manager.get("name"), primary_manager.get("email"), "manager")

            secondary_managers = []
            for sm in (p.get("secondary_managers") or p.get("managers") or []):
                if isinstance(sm, dict) and sm.get("id"):
                    sm_id = str(sm["id"])
                    if primary_manager and sm_id == primary_manager["id"]:
                        continue
                    secondary_managers.append({"id": sm_id, "name": sm.get("name"), "email": sm.get("email")})
                    self._remember(sm_id, sm.get("name"), sm.get("email"), "manager")
                elif isinstance(sm, str) and sm:
                    if not primary_manager or sm != primary_manager["id"]:
                        secondary_managers.append({"id": sm})

            testers = [
                {
                    "id": str(t["id"]),
                    "name": t.get("name"),
                    "email": t.get("email"),
                    "role": t.get("role", "tester"),
                    "capacity_hours_per_day": 8.0,
                    "presence_status": (t.get("presence") or {}).get("status", "available"),
                }
                for t in self._testers(token, pid)
                if t.get("status", "active") == "active"
            ]
            skills = self._get(token, f"/api/projects/{pid}/skills")
            out.append(
                {
                    "project_id": pid,
                    "name": p.get("name"),
                    "code": p.get("code") or (p.get("name") or "")[:6].upper(),
                    "status": "active" if (p.get("status") or "active") == "active" else "closed",
                    "timezone": self._tz(),
                    "shift_start_time": p.get("shift_start_time"),
                    "shift_end_time": p.get("shift_end_time"),
                    "manager": primary_manager or {},
                    "secondary_managers": secondary_managers,
                    "primary_lead": primary or {},
                    "secondary_leads": secondary,
                    "testers": testers,
                    "project_skills": [
                        {"id": str(s["id"]), "name": s.get("name"), "description": s.get("description") or ""}
                        for s in (skills if isinstance(skills, list) else [])
                    ],
                }
            )
        return {"synced_at": datetime.now(timezone.utc).isoformat(), "projects": out}

    # ── Per-user context ──────────────────────────────────────────────────

    def build_user_context(
        self,
        token: str,
        user_id: str,
        days: int = 14,
        project_id: Optional[str] = None,
        token_sub: Optional[str] = None,
        lite: bool = False,
    ) -> Dict[str, Any]:
        uid = str(user_id)
        now = datetime.now(timezone.utc)
        today = now.date()
        cutoff = now - timedelta(days=days)

        projects = self._projects(token)
        if project_id:
            projects = [p for p in projects if str(p["id"]) == str(project_id)] or [{"id": str(project_id)}]
        else:
            member = [
                p for p in projects
                if uid in self._lead_ids(p) or any(str(t["id"]) == uid for t in self._testers(token, str(p["id"])))
            ]
            projects = member or projects

        tasks: List[Dict[str, Any]] = []
        reports: List[Dict[str, Any]] = []
        dsrs: List[Dict[str, Any]] = []
        bugs: List[Dict[str, Any]] = []
        runs: List[Dict[str, Any]] = []
        marks: Dict[str, Dict[str, Any]] = {}
        user_row: Optional[Dict[str, Any]] = None

        for p in projects:
            pid = str(p["id"])
            # Fetch project-scoped resources concurrently (reusing keep-alive pool + 45s cache)
            fetch_jobs: Dict[str, tuple[str, Optional[Dict[str, Any]]]] = {
                "testers": (f"/api/projects/{pid}/testers", None),
                "allocated": (f"/api/projects/{pid}/allocated-tasks", None),
                "reports": (f"/api/projects/{pid}/reports", None),
                "dsrs": ("/api/standup/dsrs", {"project_id": pid, "limit": 200}),
            }
            if token_sub == uid:
                fetch_jobs["own"] = (f"/api/projects/{pid}/my-assignments", None)
            if not lite:
                fetch_jobs["bugs"] = (f"/api/bugs/project/{pid}", None)
                fetch_jobs["runs"] = ("/api/test-cases/history", {"project_id": pid, "limit": 200})
                fetch_jobs["matrix"] = (f"/api/projects/{pid}/skill-matrix", None)

            fetched: Dict[str, Any] = {}
            with ThreadPoolExecutor(max_workers=len(fetch_jobs)) as pool:
                futs = {k: pool.submit(self._get, token, path, prm) for k, (path, prm) in fetch_jobs.items()}
                for k, fut in futs.items():
                    fetched[k] = fut.result()

            raw_testers = fetched.get("testers")
            p_testers = raw_testers if isinstance(raw_testers, list) else []
            for t in p_testers:
                self._remember(t.get("id"), t.get("name"), t.get("email"), t.get("role", "tester"),
                               presence_status=(t.get("presence") or {}).get("status"))
                if str(t.get("id")) == uid:
                    user_row = t

            allocated = fetched.get("allocated")
            own = fetched.get("own")
            own_by_id = {str(a["id"]): a for a in own or [] if isinstance(a, dict)}
            for a in allocated if isinstance(allocated, list) else []:
                if str(a.get("tester_id")) != uid:
                    continue
                extra = own_by_id.get(str(a.get("id")), {})
                tasks.append({**a, "project_id": pid, "growth_note": extra.get("growth_note", ""),
                              "change_summary": a.get("task") or extra.get("change_summary")})
            if not isinstance(allocated, list) and own:
                tasks += [{**a, "project_id": pid, "task": a.get("change_summary")} for a in own]

            for r in fetched.get("reports") or []:
                if str(r.get("tester_id")) == uid:
                    reports.append(r)
            for d in fetched.get("dsrs") or []:
                if str(d.get("tester_id")) == uid:
                    dsrs.append(d)
            for b in fetched.get("bugs") or []:
                if str(b.get("reported_by")) == uid:
                    bugs.append(b)
            for r in fetched.get("runs") or []:
                if str(r.get("user_id")) == uid:
                    runs.append(r)

            matrix = fetched.get("matrix")
            if isinstance(matrix, dict):
                names = {str(s["id"]): s.get("name") for s in matrix.get("skills", [])}
                for row in matrix.get("rows", []):
                    if str(row.get("tester_id")) != uid:
                        continue
                    for cell in row.get("cells", []):
                        sid = str(cell.get("skill_id"))
                        if names.get(sid):
                            known = bool(cell.get("known"))
                            level = cell.get("level") or (3 if known else 1)
                            marks[sid] = {"skill_id": sid, "skill_name": names[sid], "known": known,
                                          "level": max(1, min(5, int(level)))}

        # ── tasks
        latest_report: Dict[str, Dict[str, Any]] = {}
        for r in sorted(reports, key=lambda x: x.get("created_at") or ""):
            latest_report[str(r.get("assignment_id"))] = r

        def task_item(t: Dict[str, Any]) -> Dict[str, Any]:
            rep = latest_report.get(str(t.get("id")))
            status = t.get("status") or "pending"
            progress = t.get("progress_pct")
            if progress is None:
                progress = rep.get("progress_pct") if rep else (100 if status == "submitted" else 0)
            return {
                "assignment_id": str(t.get("id")),
                "project_id": t.get("project_id"),
                "change_summary": t.get("change_summary") or t.get("task") or "",
                "task_type": t.get("task_type") or "functional",
                "status": status,
                "growth_note": t.get("growth_note") or "",
                "rationale": t.get("rationale") or "",
                "progress_pct": progress,
                "is_blocked": bool(t.get("is_blocked") or (rep or {}).get("is_blocked")),
                "created_at": t.get("created_at"),
                "latest_report_answers": (rep or {}).get("answers") or {},
            }

        in_window = [t for t in tasks if (_parse_dt(t.get("created_at")) or now) >= cutoff]
        items = sorted((task_item(t) for t in in_window), key=lambda i: i["created_at"] or "", reverse=True)
        counts = Counter(i["status"] for i in items)
        summary = {"total": len(items), "pending": counts.get("pending", 0),
                   "in_progress": counts.get("in_progress", 0), "submitted": counts.get("submitted", 0)}

        months = []
        y, m = today.year, today.month
        for _ in range(4):
            months.append(f"{y:04d}-{m:02d}")
            m -= 1
            if m == 0:
                y, m = y - 1, 12
        months.reverse()

        def month_count(rows: List[Dict[str, Any]], field: str, month: str) -> int:
            return sum(1 for r in rows if str(r.get(field) or "").startswith(month))

        submitted_tasks = [t for t in tasks if t.get("status") == "submitted"]
        approved_runs = [r for r in runs if r.get("approval_status") == "Approved"]
        monthly = [
            {"month": mo, "tasks": month_count(submitted_tasks, "created_at", mo),
             "test_runs": month_count(approved_runs, "created_at", mo), "dsrs": month_count(dsrs, "report_date", mo)}
            for mo in months
        ]

        # ── DSRs
        dsr_in_window = [d for d in dsrs if (_parse_date(d.get("report_date")) or today) >= cutoff.date()]
        dsr_dates = {d for d in (_parse_date(x.get("report_date")) for x in dsrs) if d}
        recent_dsrs = sorted(dsr_in_window, key=lambda d: d.get("report_date") or "", reverse=True)[:5]
        dsr_blockers = [d for d in dsr_in_window if (d.get("blockers") or "").strip()]

        # ── Bugs
        sev = Counter(b.get("severity") or "P3" for b in bugs)
        recent_bugs = sorted(bugs, key=lambda b: b.get("created_at") or "", reverse=True)[:5]

        # ── Calendar
        cal: Dict[str, set] = {}
        for d in dsr_in_window:
            cal.setdefault(str(d.get("report_date"))[:10], set()).add("dsr_submitted")
        for d in dsr_blockers:
            cal.setdefault(str(d.get("report_date"))[:10], set()).add("blocker_reported")
        for r in reports:
            day = str(r.get("created_at") or "")[:10]
            if day and (_parse_date(day) or today) >= cutoff.date():
                cal.setdefault(day, set()).add("task_completed" if (r.get("progress_pct") or 0) >= 100 else "task_updated")
                if r.get("is_blocked"):
                    cal[day].add("blocker_reported")

        evaluations = [] if lite else self._get(token, f"/api/testers/{uid}/evaluations")
        evaluations = evaluations if isinstance(evaluations, list) else []

        # ── user block
        directory = self._directory.get(uid, {})
        user: Dict[str, Any] = {
            "id": uid,
            "name": (user_row or {}).get("name") or directory.get("name") or f"User {uid[:8]}",
            "email": (user_row or {}).get("email") or directory.get("email") or f"{uid}@unknown",
            "role": (user_row or {}).get("role") or directory.get("role") or "tester",
            "presence_status": ((user_row or {}).get("presence") or {}).get("status") or directory.get("presence_status") or "available",
            "capacity_hours_per_day": 8.0,
        }
        if token_sub == uid:
            me = self._get(token, "/api/users/me")
            if isinstance(me, dict):
                user.update(
                    name=me.get("name") or user["name"], email=me.get("email") or user["email"],
                    role=me.get("role") or user["role"],
                    capacity_hours_per_day=me.get("capacity_hours_per_day") or 8.0,
                    presence_status=(me.get("presence") or {}).get("status") or user["presence_status"],
                )
                if me.get("capacity_pct") is not None:
                    user["current_allocation_pct"] = float(me["capacity_pct"])
        self._remember(uid, user["name"], user["email"], user["role"])

        report_days = [(_parse_dt(r.get("created_at")) or now).date() for r in reports]
        run_days = [(_parse_dt(r.get("created_at")) or now).date() for r in runs]
        dsr_days = [_parse_date(d.get("report_date")) for d in dsrs]
        daily_days, weekly_windows = _day_buckets(today)
        activity = {
            "daily": [
                {"label": d.strftime("%a"), "tasks": _count_on(report_days, d, d),
                 "test_runs": _count_on(run_days, d, d), "dsrs": _count_on(dsr_days, d, d)}
                for d in daily_days
            ],
            "weekly": [
                {"label": label, "tasks": _count_on(report_days, a, b),
                 "test_runs": _count_on(run_days, a, b), "dsrs": _count_on(dsr_days, a, b)}
                for label, a, b in weekly_windows
            ],
        }

        return {
            "user": user,
            "window_days": days,
            "tasks": {"summary": summary, "items": items[:50], "monthly_completed_counts": monthly,
                      "activity": activity},
            "dsrs": {
                "submitted_count": len(dsr_in_window),
                "streak_days": _streak(dsr_dates, today),
                "recent": [
                    {"report_date": d.get("report_date"), "tasks_accomplished": d.get("tasks_accomplished") or "",
                     "tomorrow_plan": d.get("tomorrow_plan") or "", "blockers": d.get("blockers") or "",
                     "ai_summary": d.get("ai_summary") or d.get("summary") or ""}
                    for d in recent_dsrs
                ],
            },
            "bugs": {
                "total_reported": len(bugs),
                "by_severity": dict(sev),
                "rejected_duplicate_notes_count": 0,
                "recent": [
                    {"id": str(b.get("id")), "title": b.get("title"), "severity": b.get("severity"),
                     "status": b.get("status"), "created_at": b.get("created_at")}
                    for b in recent_bugs
                ],
            },
            "testsmith": {
                "ai_runs_total": len(runs),
                "ai_runs_approved": len(approved_runs),
                "authored_cases_approved": sum(int(r.get("test_cases_count") or 0) for r in approved_runs),
                "open_run_cases": [],
                "executed_results_count": 0,
                "review_notes": [],
            },
            "skills": {
                "marks": list(marks.values()),
                "lead_evaluations": [
                    {"feedback": e.get("feedback", ""), "created_at": e.get("created_at")} for e in evaluations[:5]
                ],
            },
            "checkpoints": {
                "total": len(dsr_in_window),
                "no_blockers": len(dsr_in_window) - len(dsr_blockers),
                "blockers_reported": len(dsr_blockers),
                "recent_blockers": [
                    {"shift_date": d.get("report_date"), "blocker_details": d.get("blockers")} for d in dsr_blockers[:3]
                ],
            },
            "calendar_events": [{"date": k, "types": sorted(v)} for k, v in sorted(cal.items(), reverse=True)],
        }

    # ── Lead team context ─────────────────────────────────────────────────

    def build_lead_team_context(self, token: str, lead_id: str, days: int = 7, is_admin: bool = False) -> Dict[str, Any]:
        lid = str(lead_id)
        roster = self.build_roster(token, only_lead_id=None if is_admin else lid)
        now = datetime.now(timezone.utc)
        today = now.date()
        cutoff = now - timedelta(days=days)

        expected = actual = pending = 0
        turnarounds: List[float] = []
        alloc_days: List[Optional[date]] = []
        approval_days: List[Optional[date]] = []
        standup_days: List[Optional[date]] = []
        for proj in roster["projects"]:
            pid = proj["project_id"]
            tester_ids = {t["id"] for t in proj["testers"]}
            expected += len(tester_ids) * _workdays_between(cutoff.date(), today)
            seen = set()
            for d in self._get(token, "/api/standup/dsrs", {"project_id": pid, "limit": 500}) or []:
                rd = _parse_date(d.get("report_date"))
                if rd and rd >= cutoff.date() and str(d.get("tester_id")) in tester_ids:
                    seen.add((str(d["tester_id"]), rd))
                if rd and str(d.get("tester_id")) in tester_ids:
                    standup_days.append(rd)
            actual += len(seen)
            for a in self._get(token, f"/api/projects/{pid}/allocations") or []:
                alloc_days.append((_parse_dt(a.get("created_at")) or now).date())
            for b in self._get(token, f"/api/bugs/project/{pid}") or []:
                state = str((b.get("dynamic_fields") or {}).get("approval_status") or "").lower()
                if state in PENDING_APPROVAL_BUG_STATES:
                    pending += 1
            for r in self._get(token, "/api/test-cases/history", {"project_id": pid, "limit": 200}) or []:
                if r.get("approval_status") == "Submitted":
                    pending += 1
                sub, app = _parse_dt(r.get("submitted_at")), _parse_dt(r.get("approved_at"))
                if app:
                    approval_days.append(app.date())
                if sub and app and app >= cutoff:
                    turnarounds.append((app - sub).total_seconds() / 3600)

        ops: Dict[str, Any] = {"pending_approvals_count": pending}
        if expected:
            pct = min(100, round(100 * actual / expected))
            ops["dsr_compliance_pct"] = pct
            ops["standup_completion_rate_pct"] = pct  # a DSR is the standup's output
        if turnarounds:
            ops["avg_approval_turnaround_hours"] = round(sum(turnarounds) / len(turnarounds), 1)
        _, weekly_windows = _day_buckets(today)
        activity_weekly = [
            {"label": label, "allocations": _count_on(alloc_days, a, b),
             "approvals": _count_on(approval_days, a, b), "standups": _count_on(standup_days, a, b)}
            for label, a, b in weekly_windows
        ]
        return {"lead_id": lid, "window_days": days, "operational_metrics": ops,
                "activity_weekly": activity_weekly, "projects": roster["projects"]}
