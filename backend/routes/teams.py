"""Lead Teams Workspace routes — strictly CAREER-scoped, ZERO personal access."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, PrivacyPolicyGuard, require_lead_user
from backend.database import get_db
from backend.models.growth import MoieAuditReport, MoieGoal, MoieSkillTrack, MoieWeeklyDigest
from backend.models.itransform import MoieITransformEnrollment
from backend.models.onboarding import MoieOnboardingProfile, MoieProjectSync
from backend.services.audit_report_service import (
    generate_15day_audit_report,
    render_audit_report_html,
    serialize_audit_report_full,
    serialize_audit_report_summary,
)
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
    if current_user.is_manager and not managed_project_ids:
        # Auto-sync once when a Manager opens Teams before any project/lead has been synced
        try:
            from backend.services.onboarding_service import sync_roster_from_coe_hub
            sync_roster_from_coe_hub(db, bearer_token=current_user.raw_token, allow_archive=True)
            managed_project_ids = PrivacyPolicyGuard.lead_managed_project_ids(db, current_user)
        except Exception:
            pass
    projects = (
        db.query(MoieProjectSync)
        .filter(MoieProjectSync.coe_project_id.in_(managed_project_ids))
        .all()
        if managed_project_ids
        else []
    )
    project_map = {p.coe_project_id: p for p in projects}

    prof_q = db.query(MoieOnboardingProfile).filter(
        MoieOnboardingProfile.coe_project_id.in_(managed_project_ids),
        MoieOnboardingProfile.status != "archived",
    )
    if current_user.managed_subject_role is not None:
        prof_q = prof_q.filter(
            MoieOnboardingProfile.subject_role == current_user.managed_subject_role
        )
    profiles = prof_q.all() if managed_project_ids else []

    today = date.today()
    teammates: List[Dict[str, Any]] = []
    onboarded_count = 0
    feedback_due_count = 0
    blockers_total = 0
    tasks_done_total = 0

    # Batch-load all career skill tracks for managed projects in ONE SQL query (avoid N+1)
    all_career_tracks = (
        db.query(MoieSkillTrack)
        .filter(
            MoieSkillTrack.coe_project_id.in_(managed_project_ids),
            MoieSkillTrack.scope == "career",
        )
        .all()
        if managed_project_ids
        else []
    )
    tracks_by_key: Dict[tuple, List[MoieSkillTrack]] = {}
    for tr in all_career_tracks:
        tracks_by_key.setdefault((tr.user_id, tr.coe_project_id), []).append(tr)

    # Fetch all teammate COE Hub contexts + Lead team operational metrics in parallel!
    coe_ctx_by_profile: Dict[UUID, Dict[str, Any]] = {}
    lead_ctx: Dict[str, Any] = {}
    with ThreadPoolExecutor(max_workers=min(10, max(2, len(profiles) + 1))) as pool:
        lead_fut = pool.submit(
            coe_hub_client.get_lead_team_context,
            current_user.id,
            7,
            current_user.raw_token,
        )
        prof_futs = {
            prof.id: pool.submit(
                coe_hub_client.get_user_context,
                prof.tester_id,
                7,
                prof.coe_project_id,
                current_user.raw_token,
                True,  # lite=True skips per-tester evaluations/matrix/runs not needed on overview cards
            )
            for prof in profiles
        }
        for pid_key, fut in prof_futs.items():
            try:
                coe_ctx_by_profile[pid_key] = fut.result()
            except Exception:
                coe_ctx_by_profile[pid_key] = {}
        try:
            lead_ctx = lead_fut.result()
        except Exception:
            lead_ctx = {}

    for prof in profiles:
        proj = project_map.get(prof.coe_project_id)
        coe_ctx = coe_ctx_by_profile.get(prof.id) or {}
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

        career_tracks = tracks_by_key.get((prof.tester_id, prof.coe_project_id), [])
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
                "subject_role": prof.subject_role or "tester",
                "role_label": "Project Lead" if (prof.subject_role == "project_lead") else "QA Tester",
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

    # Deterministic ordering: show onboarded teammates first (15-Day Due -> Blocked -> On Track),
    # followed by Pending Onboarding — avoids PostgreSQL heap-update order pushing newly onboarded
    # teammates to the bottom of Overview's Roster slice.
    badge_rank = {
        "15-Day Feedback Due": 0,
        "Blocked": 1,
        "On Track": 2,
        "Pending Onboarding": 3,
    }
    teammates.sort(
        key=lambda t: (
            0 if t["onboarding_status"] == "active" else 1,
            badge_rank.get(t["status_badge"], 9),
            (t["name"] or "").lower(),
        )
    )

    return {
        "scope": "career",
        "managing_role": current_user.managed_subject_role or "all",
        "managing_label": (
            "Project Leads"
            if current_user.is_manager
            else ("Leads & Testers" if current_user.is_admin else "Testers")
        ),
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


# ── 15-Day AI Mentoring Progress & Interaction Audit Reports (Career-Only) ──

class GenerateAuditRequest(BaseModel):
    force_new_cycle: bool = False


@router.get("/teams/{teammate_id}/audit-reports")
def list_teammate_audit_reports(
    teammate_id: UUID,
    scope: Optional[str] = Query(default="career"),
    coe_project_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """List all 15-day career audit reports for a managed teammate (newest first)."""
    PrivacyPolicyGuard.forbid_personal_scope_on_team_route(scope)
    profile = PrivacyPolicyGuard.require_teammate_career_access(
        db, current_user, teammate_id, coe_project_id=coe_project_id
    )
    reports = (
        db.query(MoieAuditReport)
        .filter(
            MoieAuditReport.user_id == teammate_id,
            MoieAuditReport.coe_project_id == profile.coe_project_id,
        )
        .order_by(MoieAuditReport.cycle_number.desc())
        .all()
    )
    return {
        "scope": "career",
        "teammate_id": str(teammate_id),
        "coe_project_id": str(profile.coe_project_id),
        "reports": [serialize_audit_report_summary(r) for r in reports],
        "latest": serialize_audit_report_full(reports[0]) if reports else None,
    }


@router.post("/teams/{teammate_id}/audit-reports/generate", status_code=201)
def generate_teammate_audit_report(
    teammate_id: UUID,
    body: Optional[GenerateAuditRequest] = None,
    scope: Optional[str] = Query(default="career"),
    coe_project_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Generate (or refresh) the 15-Day AI Mentoring Audit Report for a teammate (Career-only)."""
    PrivacyPolicyGuard.forbid_personal_scope_on_team_route(scope)
    profile = PrivacyPolicyGuard.require_teammate_career_access(
        db, current_user, teammate_id, coe_project_id=coe_project_id
    )
    report = generate_15day_audit_report(
        db,
        profile,
        generated_by="lead_manual",
        bearer_token=current_user.raw_token,
        force_new_cycle=bool(body and body.force_new_cycle),
        use_llm=True,
    )
    return serialize_audit_report_full(report)


@router.get("/teams/{teammate_id}/audit-reports/{report_id}")
def get_teammate_audit_report(
    teammate_id: UUID,
    report_id: UUID,
    scope: Optional[str] = Query(default="career"),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Return full structured JSON + Markdown for a specific 15-day audit report."""
    PrivacyPolicyGuard.forbid_personal_scope_on_team_route(scope)
    PrivacyPolicyGuard.require_teammate_career_access(db, current_user, teammate_id)
    report = (
        db.query(MoieAuditReport)
        .filter(MoieAuditReport.id == report_id, MoieAuditReport.user_id == teammate_id)
        .first()
    )
    if not report:
        raise HTTPException(status_code=404, detail="Audit report not found")
    return serialize_audit_report_full(report)


@router.get("/teams/{teammate_id}/audit-reports/{report_id}/document", response_class=HTMLResponse)
def download_teammate_audit_document(
    teammate_id: UUID,
    report_id: UUID,
    scope: Optional[str] = Query(default="career"),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Return a clean, printable white-paper HTML document (Save as PDF ready) for the Lead."""
    PrivacyPolicyGuard.forbid_personal_scope_on_team_route(scope)
    PrivacyPolicyGuard.require_teammate_career_access(db, current_user, teammate_id)
    report = (
        db.query(MoieAuditReport)
        .filter(MoieAuditReport.id == report_id, MoieAuditReport.user_id == teammate_id)
        .first()
    )
    if not report:
        raise HTTPException(status_code=404, detail="Audit report not found")
    return HTMLResponse(content=render_audit_report_html(report))
