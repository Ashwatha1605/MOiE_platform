"""Dashboard endpoints for Tester Career, Personal (private), and Lead Career views (Section 10)."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, PrivacyPolicyGuard, get_current_user, require_lead_user
from backend.database import get_db
from backend.models.growth import MoieAuditReport, MoieGoal, MoiePersonalTask, MoieSkillTrack, MoieWeeklyDigest
from backend.models.itransform import MoieITransformEnrollment
from backend.models.onboarding import MoieOnboardingProfile, MoieProjectSync
from backend.services.coe_hub_client import coe_hub_client
from backend.services.itransform_adapter import get_itransform_adapter
from backend.services.onboarding_service import serialize_onboarding_profile

router = APIRouter()


def _build_activity_series(coe_ctx: Dict[str, Any]) -> Dict[str, List[Dict[str, Any]]]:
    live_activity = coe_ctx.get("tasks", {}).get("activity")
    monthly = coe_ctx.get("tasks", {}).get("monthly_completed_counts")
    if monthly is None:
        monthly = [
            {"month": "2026-09", "tasks": 11, "test_runs": 5, "dsrs": 19},
            {"month": "2026-10", "tasks": 14, "test_runs": 6, "dsrs": 20},
            {"month": "2026-11", "tasks": 18, "test_runs": 9, "dsrs": 21},
            {"month": "2026-12", "tasks": 8, "test_runs": 4, "dsrs": 9},
        ]
    monthly_out = [
        {
            "label": m.get("month", ""),
            "tasks": m.get("tasks", 0),
            "test_runs": m.get("test_runs", 0),
            "dsrs": m.get("dsrs", 0),
        }
        for m in monthly
    ]
    if live_activity:  # real COE Hub activity (daily / trailing-week counts)
        return {"daily": live_activity["daily"], "weekly": live_activity["weekly"], "monthly": monthly_out}
    today = date.today()
    daily = []
    for offset in range(6, -1, -1):
        d = today - timedelta(days=offset)
        daily.append(
            {
                "label": d.strftime("%a"),
                "tasks": 2 if d.weekday() < 5 else 0,
                "test_runs": 1 if d.weekday() in (0, 2, 4) else 0,
                "dsrs": 1 if d.weekday() < 5 else 0,
            }
        )
    weekly = [
        {"label": "Wk -3", "tasks": 5, "test_runs": 2, "dsrs": 5},
        {"label": "Wk -2", "tasks": 7, "test_runs": 3, "dsrs": 5},
        {"label": "Wk -1", "tasks": 6, "test_runs": 4, "dsrs": 4},
        {
            "label": "This Wk",
            "tasks": coe_ctx.get("tasks", {}).get("summary", {}).get("submitted", 4),
            "test_runs": max(1, coe_ctx.get("testsmith", {}).get("ai_runs_approved", 2)),
            "dsrs": min(5, coe_ctx.get("dsrs", {}).get("submitted_count", 4)),
        },
    ]
    return {
        "daily": daily,
        "weekly": weekly,
        "monthly": monthly_out,
    }


@router.get("/dashboard")
def get_dashboard(
    scope: Literal["career", "personal"] = Query(default="career"),
    coe_project_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if scope == "personal":
        from backend.routes.personal import get_personal_overview
        return get_personal_overview(user_id=None, current_user=current_user, db=db)

    if not current_user.can_manage_teams:
        q = db.query(MoieOnboardingProfile).filter(
            MoieOnboardingProfile.tester_id == current_user.id
        )
        if coe_project_id:
            q = q.filter(MoieOnboardingProfile.coe_project_id == coe_project_id)
            profile = q.order_by(MoieOnboardingProfile.updated_at.desc()).first()
        else:
            # Prefer an active onboarded profile across any project so a pending/archived
            # row on another project never locks out an already-onboarded tester.
            profile = (
                q.filter(MoieOnboardingProfile.status == "active")
                .order_by(MoieOnboardingProfile.updated_at.desc())
                .first()
            )
            if not profile:
                profile = q.order_by(MoieOnboardingProfile.updated_at.desc()).first()
        if not profile or profile.status != "active":
            return {
                "scope": "career",
                "locked": True,
                "status": profile.status if profile else "pending_onboarding",
                "message": "Your Project Lead is setting up your personalized Career Mentoring baseline — check back shortly! Your Private Personal tab is ready to use right now.",
            }
    else:
        profile = None

    coe_ctx = coe_hub_client.get_user_context(
        current_user.id,
        days=14,
        project_id=profile.coe_project_id if profile else coe_project_id,
        bearer_token=current_user.raw_token,
    )
    tracks = (
        db.query(MoieSkillTrack)
        .filter(
            MoieSkillTrack.user_id == current_user.id,
            MoieSkillTrack.scope == "career",
        )
        .order_by(MoieSkillTrack.updated_at.desc())
        .limit(3)
        .all()
    )
    enrollments = (
        db.query(MoieITransformEnrollment)
        .filter(MoieITransformEnrollment.user_id == current_user.id)
        .all()
    )
    practice_tasks = (
        db.query(MoiePersonalTask)
        .filter(
            MoiePersonalTask.user_id == current_user.id,
            MoiePersonalTask.scope == "career_practice",
        )
        .order_by(MoiePersonalTask.is_completed.asc(), MoiePersonalTask.created_at.desc())
        .all()
    )
    career_goals = (
        db.query(MoieGoal)
        .filter(
            MoieGoal.user_id == current_user.id,
            MoieGoal.scope == "career",
        )
        .order_by(MoieGoal.created_at.desc())
        .all()
    )
    digest = (
        db.query(MoieWeeklyDigest)
        .filter(MoieWeeklyDigest.user_id == current_user.id)
        .order_by(MoieWeeklyDigest.week_start.desc())
        .first()
    )

    adapter = get_itransform_adapter()
    completed_courses_xp = sum(120 for e in enrollments if e.status == "completed")
    total_xp = (
        sum(t.xp_points or 0 for t in tracks)
        + (coe_ctx.get("dsrs", {}).get("streak_days", 0) * 20)
        + completed_courses_xp
    )

    # Radar before/after evolution from baseline vs latest 15-day feedback
    radar_evolution: List[Dict[str, Any]] = []
    if profile:
        current_skills = profile.technical_skills_json or {}
        first_cycle = profile.feedback_cycles[0] if profile.feedback_cycles else None
        baseline_skills = (
            (first_cycle.delta_scores_json or {}).get("technical_skills_json", {})
            if first_cycle and first_cycle.status == "submitted"
            else {}
        )
        for skill, score in current_skills.items():
            before_val = (
                baseline_skills.get(skill, {}).get("before", score)
                if isinstance(baseline_skills.get(skill), dict)
                else score
            )
            radar_evolution.append({"skill": skill, "baseline": before_val, "current": score})

    # Calendar events combining COE Hub events + course due dates + next 15-day check-in
    calendar_events = list(coe_ctx.get("calendar_events") or [])
    for e in enrollments:
        if e.due_date:
            calendar_events.append(
                {"date": e.due_date.isoformat(), "types": ["course_due"], "label": e.catalog_item.title if e.catalog_item else "iTransform"}
            )
    if profile and profile.next_feedback_due_date:
        due_iso = profile.next_feedback_due_date.isoformat()
        calendar_events.append(
            {"date": due_iso, "types": ["audit_report"], "label": "15-Day AI Audit Report Auto-Generates"}
        )
        calendar_events.append(
            {"date": due_iso, "types": ["feedback"], "label": "15-Day Lead Feedback (After Audit Report)"}
        )

    return {
        "scope": "career",
        "locked": False,
        "status": "active",
        "user": {
            "id": str(current_user.id),
            "name": current_user.name,
            "role": current_user.role,
        },
        "onboarding_profile": serialize_onboarding_profile(profile) if profile else None,
        "top_tracks": [
            {
                "id": str(t.id),
                "track_name": t.track_name,
                "level_label": t.level_label,
                "lessons_done": t.lessons_done,
                "lessons_total": t.lessons_total,
                "progress_pct": t.progress_pct,
                "xp_points": t.xp_points,
            }
            for t in tracks
        ],
        "activity_chart": _build_activity_series(coe_ctx),
        "radar_evolution": radar_evolution,
        "calendar_events": calendar_events,
        "itransform_courses": [
            {
                "id": str(e.id),
                "title": e.catalog_item.title if e.catalog_item else "",
                "course_type": e.catalog_item.course_type if e.catalog_item else "course",
                "level": e.catalog_item.level if e.catalog_item else "beginner",
                "status": e.status,
                "lessons_completed": e.lessons_completed,
                "total_lessons": e.catalog_item.total_lessons if e.catalog_item else 1,
                "progress_pct": e.progress_pct,
                "assignment_score": e.assignment_score,
                "certificate_url": e.certificate_url,
                "due_date": e.due_date.isoformat() if e.due_date else None,
                "launch_url": adapter.build_launch_url(e.catalog_item, e.id) if e.catalog_item else "",
            }
            for e in enrollments
        ],
        "career_practice_tasks": [
            {
                "id": str(pt.id),
                "title": pt.title,
                "category": pt.category,
                "is_completed": pt.is_completed,
                "due_date": pt.due_date.isoformat() if pt.due_date else None,
            }
            for pt in practice_tasks
        ],
        "career_goals": [
            {
                "id": str(g.id),
                "title": g.title,
                "category": g.category,
                "progress_pct": g.progress_pct,
                "status": g.status,
                "target_date": g.target_date.isoformat() if g.target_date else None,
            }
            for g in career_goals
        ],
        "skill_rank": {
            "xp_points": total_xp,
            "level": max(1, total_xp // 250 + 1),
            "badges": [
                b
                for b in [
                    "5-Day DSR Streak" if coe_ctx.get("dsrs", {}).get("streak_days", 0) >= 5 else None,
                    "Career Agent Active" if profile and profile.status == "active" else None,
                    "Bug Hunter" if coe_ctx.get("bugs", {}).get("total_reported", 0) >= 5 else None,
                    "iTransform Finisher" if any(e.status == "completed" for e in enrollments) else None,
                ]
                if b
            ],
        },
        "coe_telemetry": coe_ctx,
        "ai_insights": {
            "learned_highlights": digest.learned_highlights if digest else [],
            "improvement_areas": digest.improvement_areas if digest else [],
            "next_suggestions": digest.next_suggestions if digest else [],
        },
    }


@router.get("/dashboard/lead")
def get_lead_career_dashboard(
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Lead / Manager — Career Dashboard (own leadership growth, operational health & pending actions).

    If current_user is a Project Lead managed by a Manager who hasn't onboarded them yet,
    returns `locked: True` (while their My Teams tab for managing Testers remains fully unlocked!).
    """
    if current_user.is_lead:
        unlocked, lead_prof = PrivacyPolicyGuard.has_lead_career_gate(db, current_user)
        if not unlocked:
            return {
                "scope": "career",
                "locked": True,
                "locked_by": "manager",
                "status": lead_prof.status if lead_prof else "pending_onboarding",
                "message": "Your Manager is setting up your Leadership Career Mentoring baseline — check back shortly! Your My Teams workspace (to onboard and manage your testers) and your Private Personal tab are ready to use right now.",
            }

    managed_ids = PrivacyPolicyGuard.lead_managed_project_ids(db, current_user)
    lead_ctx = coe_hub_client.get_lead_team_context(
        current_user.id, days=14, bearer_token=current_user.raw_token
    )
    ops = lead_ctx.get("operational_metrics", {})

    prof_q = db.query(MoieOnboardingProfile).filter(
        MoieOnboardingProfile.coe_project_id.in_(managed_ids),
        MoieOnboardingProfile.status != "archived",
    )
    if current_user.managed_subject_role is not None:
        prof_q = prof_q.filter(MoieOnboardingProfile.subject_role == current_user.managed_subject_role)
    profiles = prof_q.all() if managed_ids else []
    today = date.today()
    pending_onboarding = [p for p in profiles if p.status == "pending_onboarding"]
    feedback_due = [
        p for p in profiles if p.status == "active" and p.next_feedback_due_date and today >= p.next_feedback_due_date
    ]

    pending_actions: List[Dict[str, Any]] = []
    for p in pending_onboarding:
        u = coe_hub_client.get_user_profile(p.tester_id)
        pending_actions.append(
            {
                "id": f"onb-{p.id}",
                "type": "onboarding",
                "title": f"Complete 13-dimension onboarding for {u['name']}",
                "status": "pending",
                "tester_id": str(p.tester_id),
                "project_id": str(p.coe_project_id),
            }
        )
    audit_reports = (
        db.query(MoieAuditReport)
        .filter(MoieAuditReport.coe_project_id.in_(managed_ids))
        .order_by(MoieAuditReport.cycle_number.desc())
        .all()
        if managed_ids
        else []
    )
    latest_audit_by_key: Dict[tuple, MoieAuditReport] = {}
    for ar in audit_reports:
        k = (ar.user_id, ar.coe_project_id)
        if k not in latest_audit_by_key:
            latest_audit_by_key[k] = ar

    for p in feedback_due:
        u = coe_hub_client.get_user_profile(p.tester_id)
        submitted_cnt = sum(1 for c in (p.feedback_cycles or []) if c.status == "submitted")
        next_cycle_num = submitted_cnt + 1
        latest_ar = latest_audit_by_key.get((p.tester_id, p.coe_project_id))
        has_audit = bool(latest_ar and latest_ar.cycle_number >= next_cycle_num)
        pending_actions.append(
            {
                "id": f"fb-{p.id}",
                "type": "feedback_15d",
                "title": (
                    f"Review Cycle #{latest_ar.cycle_number} 15-day audit & submit feedback for {u['name']}"
                    if has_audit
                    else f"Generate 15-day audit report first, then submit feedback for {u['name']}"
                ),
                "status": "due",
                "audit_report_ready": has_audit,
                "tester_id": str(p.tester_id),
                "project_id": str(p.coe_project_id),
            }
        )
    if ops.get("pending_approvals_count", 0) > 0:
        pending_actions.append(
            {
                "id": "coe-approvals",
                "type": "coe_approval",
                "title": f"Review {ops['pending_approvals_count']} pending Bugsy / TestSmith approval(s) in COE Hub",
                "status": "pending",
            }
        )

    # Metrics the Hub could not compute (e.g. no approvals yet) stay None instead of a made-up default
    raw_sla = ops.get("avg_approval_turnaround_hours")
    sla_hours = float(raw_sla) if raw_sla is not None else None
    sla_score = (
        max(40, min(100, int(round(100 - max(0.0, sla_hours - 1.5) * 8)))) if sla_hours is not None else None
    )
    standup_rate = int(ops["standup_completion_rate_pct"]) if ops.get("standup_completion_rate_pct") is not None else None
    dsr_rate = int(ops["dsr_compliance_pct"]) if ops.get("dsr_compliance_pct") is not None else None
    load_pct = ops.get("team_allocation_avg_pct")
    onboard_pct = (
        int(round(((len(profiles) - len(pending_onboarding)) / len(profiles)) * 100))
        if profiles
        else 100
    )
    health_parts = [v for v in (sla_score, standup_rate, dsr_rate) if v is not None]
    operational_health = int(round(sum(health_parts) / len(health_parts))) if health_parts else 0

    return {
        "user": {"id": str(current_user.id), "name": current_user.name, "role": current_user.role},
        "focus_tracks": [
            {
                "title": "Review Turnaround SLA",
                "metric": f"{sla_hours}h avg" if sla_hours is not None else "No approvals yet",
                "progress_pct": sla_score or 0,
                "subtitle": "Bugsy & TestSmith approval velocity",
            },
            {
                "title": "Team Onboarding & Upskilling",
                "metric": f"{len(profiles) - len(pending_onboarding)}/{len(profiles)} active",
                "progress_pct": onboard_pct,
                "subtitle": "MOiE baseline + iTransform adoption",
            },
            {
                "title": "Delegation & Allocation Balance",
                "metric": f"{load_pct}% avg load" if load_pct is not None else "Load data unavailable",
                "progress_pct": min(100, int(load_pct)) if load_pct is not None else 0,
                "subtitle": "Balanced sprint distribution",
            },
        ],
        "operational_health": {
            "score": operational_health,
            "avg_approval_turnaround_hours": sla_hours,
            "standup_completion_rate_pct": standup_rate,
            "dsr_compliance_pct": dsr_rate,
            "pending_approvals_count": ops.get("pending_approvals_count", 0),
        },
        "activity_chart": lead_ctx.get("activity_weekly")
        or [
            {"label": "Wk -3", "allocations": 3, "approvals": 9, "standups": 5},
            {"label": "Wk -2", "allocations": 4, "approvals": 12, "standups": 5},
            {"label": "Wk -1", "allocations": 3, "approvals": 11, "standups": 4},
            {"label": "This Wk", "allocations": 2, "approvals": 8, "standups": 4},
        ],
        "pending_actions": pending_actions,
        "calendar_milestones": [
            {"date": today.isoformat(), "label": "Daily Standup & Task Sync", "type": "standup"},
            {"date": (today + timedelta(days=2)).isoformat(), "label": "Weekly Status Report (WSR) Cutoff", "type": "wsr"},
            *[
                {
                    "date": ar.period_end.isoformat(),
                    "label": f"15-Day Audit Ready (Cycle #{ar.cycle_number}): {coe_hub_client.get_user_profile(ar.user_id)['name']} — Review before feedback",
                    "type": "audit_report",
                }
                for ar in audit_reports[:10]
            ],
            *[
                item
                for p in profiles
                if p.next_feedback_due_date
                for item in (
                    {
                        "date": p.next_feedback_due_date.isoformat(),
                        "label": f"15-Day Audit Report: {coe_hub_client.get_user_profile(p.tester_id)['name']} (Step 1)",
                        "type": "audit_report",
                    },
                    {
                        "date": p.next_feedback_due_date.isoformat(),
                        "label": f"15-Day Lead Feedback (After Audit): {coe_hub_client.get_user_profile(p.tester_id)['name']} (Step 2)",
                        "type": "feedback",
                    },
                )
            ],
        ],
    }


class PracticeTaskToggle(BaseModel):
    is_completed: bool


@router.patch("/dashboard/practice-tasks/{task_id}")
def toggle_career_practice_task(
    task_id: UUID,
    payload: PracticeTaskToggle,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = (
        db.query(MoiePersonalTask)
        .filter(
            MoiePersonalTask.id == task_id,
            MoiePersonalTask.user_id == current_user.id,
            MoiePersonalTask.scope == "career_practice",
        )
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Career practice task not found")
    task.is_completed = payload.is_completed
    task.completed_at = datetime.now(timezone.utc) if payload.is_completed else None
    db.commit()
    return {"id": str(task.id), "is_completed": task.is_completed}


class CareerGoalProgressUpdate(BaseModel):
    progress_pct: int


@router.patch("/dashboard/career-goals/{goal_id}")
def update_career_goal_progress(
    goal_id: UUID,
    payload: CareerGoalProgressUpdate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = (
        db.query(MoieGoal)
        .filter(
            MoieGoal.id == goal_id,
            MoieGoal.user_id == current_user.id,
            MoieGoal.scope == "career",
        )
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Career goal not found")
    pct = max(0, min(100, int(payload.progress_pct)))
    goal.progress_pct = pct
    goal.status = "completed" if pct >= 100 else "active"
    db.commit()
    return {"id": str(goal.id), "progress_pct": goal.progress_pct, "status": goal.status}
