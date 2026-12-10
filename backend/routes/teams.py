"""Lead Teams Workspace routes — strictly CAREER-scoped, ZERO personal access."""

from __future__ import annotations

from datetime import date
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, PrivacyPolicyGuard, require_lead_user
from backend.database import get_db
from backend.models.growth import MoieGoal, MoieSkillTrack, MoieWeeklyDigest
from backend.models.itransform import MoieITransformEnrollment
from backend.models.onboarding import MoieOnboardingProfile, MoieProjectSync
from backend.services.coe_hub_client import coe_hub_client
from backend.services.itransform_adapter import get_itransform_adapter
from backend.services.onboarding_service import serialize_onboarding_profile

router = APIRouter()


@router.get("/teams/overview")
def get_teams_overview(
    scope: Optional[str] = Query(default="career"),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Auto-populated Lead Teams folder grid with Onboarding Progress Banner & KPIs.

    Hard rule: Rejects any `scope=personal` attempt and queries only `scope == 'career'`.
    """
    PrivacyPolicyGuard.forbid_personal_scope_on_team_route(scope)

    managed_project_ids = PrivacyPolicyGuard.lead_managed_project_ids(db, current_user)
    projects = (
        db.query(MoieProjectSync)
        .filter(MoieProjectSync.coe_project_id.in_(managed_project_ids))
        .all()
        if managed_project_ids
        else []
    )
    project_map = {p.coe_project_id: p for p in projects}

    profiles = (
        db.query(MoieOnboardingProfile)
        .filter(
            MoieOnboardingProfile.coe_project_id.in_(managed_project_ids),
            MoieOnboardingProfile.status != "archived",
        )
        .all()
        if managed_project_ids
        else []
    )

    today = date.today()
    teammates: List[Dict[str, Any]] = []
    onboarded_count = 0
    feedback_due_count = 0
    blockers_total = 0
    tasks_done_total = 0

    for prof in profiles:
        proj = project_map.get(prof.coe_project_id)
        coe_ctx = coe_hub_client.get_user_context(
            prof.tester_id,
            days=7,
            project_id=prof.coe_project_id,
            bearer_token=current_user.raw_token,
        )
        user_info = coe_ctx.get("user", {})
        tasks_summary = coe_ctx.get("tasks", {}).get("summary", {})
        blockers_count = coe_ctx.get("checkpoints", {}).get("blockers_reported", 0)
        dsr_streak = coe_ctx.get("dsrs", {}).get("streak_days", 0)

        is_onboarded = prof.status == "active"
        if is_onboarded:
            onboarded_count += 1
        is_feedback_due = bool(
            is_onboarded and prof.next_feedback_due_date and today >= prof.next_feedback_due_date
        )
        if is_feedback_due:
            feedback_due_count += 1

        blockers_total += blockers_count
        tasks_done_total += int(tasks_summary.get("submitted", 0))

        # Status badge priority
        if not is_onboarded:
            badge = "Pending Onboarding"
        elif is_feedback_due:
            badge = "15-Day Feedback Due"
        elif blockers_count > 0:
            badge = "Blocked"
        else:
            badge = "On Track"

        # Strictly career-only ORM query
        career_tracks = (
            db.query(MoieSkillTrack)
            .filter(
                MoieSkillTrack.user_id == prof.tester_id,
                MoieSkillTrack.coe_project_id == prof.coe_project_id,
                MoieSkillTrack.scope == "career",
            )
            .all()
        )
        avg_track_pct = (
            int(round(sum(t.progress_pct for t in career_tracks) / len(career_tracks)))
            if career_tracks
            else 0
        )

        teammates.append(
            {
                "tester_id": str(prof.tester_id),
                "name": user_info.get("name", f"Teammate {str(prof.tester_id)[:6]}"),
                "email": user_info.get("email", ""),
                "presence_status": user_info.get("presence_status", "available"),
                "allocation_pct": user_info.get("current_allocation_pct", 80.0),
                "project_id": str(prof.coe_project_id),
                "project_name": proj.name if proj else "Project",
                "project_code": proj.code if proj else "PRJ",
                "onboarding_status": prof.status,
                "status_badge": badge,
                "feedback_due": is_feedback_due,
                "next_feedback_due_date": (
                    prof.next_feedback_due_date.isoformat() if prof.next_feedback_due_date else None
                ),
                "experience_tier": prof.experience_tier,
                "productivity_baseline_pct": prof.productivity_baseline_pct,
                "productivity_target_pct": prof.productivity_target_pct,
                "growth_focus_tags": prof.growth_focus_tags or [],
                "weekly_tasks_submitted": tasks_summary.get("submitted", 0),
                "weekly_tasks_total": tasks_summary.get("total", 0),
                "dsr_streak_days": dsr_streak,
                "blockers_count": blockers_count,
                "career_progress_pct": avg_track_pct,
            }
        )

    lead_ctx = coe_hub_client.get_lead_team_context(
        current_user.id, days=7, bearer_token=current_user.raw_token
    )
    return {
        "scope": "career",
        "privacy_notice": "Teams view shows career telemetry, onboarding progress, and structured career digests only. Personal spaces are strictly isolated.",
        "onboarding_banner": {
            "onboarded": onboarded_count,
            "total": len(teammates),
            "pending": len(teammates) - onboarded_count,
            "feedback_due": feedback_due_count,
        },
        "team_kpis": {
            "tasks_done": tasks_done_total,
            "dsr_compliance_pct": lead_ctx.get("operational_metrics", {}).get("dsr_compliance_pct"),
            "active_blockers": blockers_total,
            "pending_approvals": lead_ctx.get("operational_metrics", {}).get("pending_approvals_count", 0),
        },
        "projects": [
            {
                "coe_project_id": str(p.coe_project_id),
                "name": p.name,
                "code": p.code,
                "skills_count": len(p.project_skills or []),
            }
            for p in projects
        ],
        "teammates": teammates,
    }


@router.get("/teams/{teammate_id}/progress")
def get_teammate_career_progress(
    teammate_id: UUID,
    scope: Optional[str] = Query(default="career"),
    coe_project_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Teammate Folder -> Tab 1: Progress & Growth (HARD-CODED `scope == 'career'` at ORM layer)."""
    PrivacyPolicyGuard.forbid_personal_scope_on_team_route(scope)
    profile = PrivacyPolicyGuard.require_teammate_career_access(
        db, current_user, teammate_id, coe_project_id=coe_project_id
    )

    coe_ctx = coe_hub_client.get_user_context(
        teammate_id,
        days=14,
        project_id=profile.coe_project_id,
        bearer_token=current_user.raw_token,
    )

    # Hard-coded `scope == 'career'` on every ORM query — NEVER touches `personal`
    career_tracks = (
        db.query(MoieSkillTrack)
        .filter(
            MoieSkillTrack.user_id == teammate_id,
            MoieSkillTrack.coe_project_id == profile.coe_project_id,
            MoieSkillTrack.scope == "career",
        )
        .all()
    )
    career_goals = (
        db.query(MoieGoal)
        .filter(
            MoieGoal.user_id == teammate_id,
            MoieGoal.coe_project_id == profile.coe_project_id,
            MoieGoal.scope == "career",
        )
        .all()
    )
    latest_digest = (
        db.query(MoieWeeklyDigest)
        .filter(
            MoieWeeklyDigest.user_id == teammate_id,
            MoieWeeklyDigest.coe_project_id == profile.coe_project_id,
        )
        .order_by(MoieWeeklyDigest.week_start.desc())
        .first()
    )
    enrollments = (
        db.query(MoieITransformEnrollment)
        .filter(
            MoieITransformEnrollment.user_id == teammate_id,
            MoieITransformEnrollment.coe_project_id == profile.coe_project_id,
        )
        .all()
    )
    adapter = get_itransform_adapter()

    return {
        "scope": "career",
        "teammate": coe_ctx.get("user", {"id": str(teammate_id)}),
        "onboarding_profile": serialize_onboarding_profile(profile),
        "weekly_digest": {
            "week_start": latest_digest.week_start.isoformat() if latest_digest else None,
            "career_summary": latest_digest.career_summary if latest_digest else "",
            "learned_highlights": latest_digest.learned_highlights if latest_digest else [],
            "improvement_areas": latest_digest.improvement_areas if latest_digest else [],
            "next_suggestions": latest_digest.next_suggestions if latest_digest else [],
        },
        "career_tracks": [
            {
                "id": str(t.id),
                "track_name": t.track_name,
                "level_label": t.level_label,
                "lessons_done": t.lessons_done,
                "lessons_total": t.lessons_total,
                "progress_pct": t.progress_pct,
                "xp_points": t.xp_points,
            }
            for t in career_tracks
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
        "itransform_enrollments": [
            {
                "id": str(e.id),
                "title": e.catalog_item.title if e.catalog_item else "",
                "course_type": e.catalog_item.course_type if e.catalog_item else "course",
                "level": e.catalog_item.level if e.catalog_item else "beginner",
                "status": e.status,
                "lessons_completed": e.lessons_completed,
                "total_lessons": e.catalog_item.total_lessons if e.catalog_item else 1,
                "progress_pct": e.progress_pct,
                "launch_url": adapter.build_launch_url(e.catalog_item, e.id) if e.catalog_item else "",
            }
            for e in enrollments
        ],
        "coe_telemetry": {
            "tasks": coe_ctx.get("tasks", {}),
            "dsrs": coe_ctx.get("dsrs", {}),
            "bugs": coe_ctx.get("bugs", {}),
            "checkpoints": coe_ctx.get("checkpoints", {}),
        },
        "feedback_cycles": [
            {
                "cycle_number": c.cycle_number,
                "status": c.status,
                "due_date": c.due_date.isoformat(),
                "updated_scores_json": c.updated_scores_json,
                "delta_scores_json": c.delta_scores_json,
                "improvement_notes": c.improvement_notes,
                "next_15d_focus": c.next_15d_focus,
                "submitted_at": c.submitted_at.isoformat() if c.submitted_at else None,
            }
            for c in profile.feedback_cycles
        ],
    }
