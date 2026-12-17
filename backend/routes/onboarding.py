"""Gated Lead Onboarding (13 Multi-Visual Dimensions) and 15-Day Feedback routes."""

from __future__ import annotations

from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, PrivacyPolicyGuard, get_current_user, require_lead_user
from backend.database import get_db
from backend.models.growth import MoieAuditReport
from backend.models.onboarding import MoieOnboardingProfile, MoieProjectSync
from backend.services.audit_report_service import serialize_audit_report_summary
from backend.services.coe_hub_client import coe_hub_client
from backend.services.onboarding_service import (
    Feedback15DaySubmission,
    OnboardingSubmission,
    assign_project_manager,
    serialize_onboarding_profile,
    snapshot_profile_scores,
    submit_15day_feedback,
    submit_onboarding_profile,
    sync_roster_from_coe_hub,
)

router = APIRouter()


@router.post("/onboarding/sync-roster")
def trigger_roster_sync(
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Sync active projects & teammates from COE Hub into MOiE."""
    return sync_roster_from_coe_hub(db, bearer_token=current_user.raw_token)


class AssignManagerRequest(BaseModel):
    manager_id: UUID
    secondary_manager_ids: Optional[List[UUID]] = Field(default=None)


@router.post("/onboarding/projects/{coe_project_id}/assign-manager")
def assign_manager_to_project(
    coe_project_id: UUID,
    payload: AssignManagerRequest,
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Assign a Manager to a synced COE Hub project (Manager/Admin only) and create pending Lead onboarding profiles."""
    if not current_user.can_manage_leads:
        raise HTTPException(
            status_code=403,
            detail="Only Managers or Admins can assign a Manager to a project.",
        )
    try:
        return assign_project_manager(
            db,
            coe_project_id=coe_project_id,
            manager_id=payload.manager_id,
            secondary_manager_ids=payload.secondary_manager_ids,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/onboarding/run-15day-check")
def trigger_15day_feedback_scheduler(
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Manually trigger the daily 15-day feedback & weekly digest check (Lead/Admin)."""
    from backend.services.scheduler import generate_weekly_career_digests, run_15day_feedback_check
    fb = run_15day_feedback_check(db)
    digests = generate_weekly_career_digests(db)
    return {"feedback_check": fb, "weekly_digests": digests}


@router.get("/onboarding/me")
def get_my_onboarding_status(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return the signed-in user's own onboarding status & active career baseline."""
    profiles = (
        db.query(MoieOnboardingProfile)
        .filter(MoieOnboardingProfile.tester_id == current_user.id)
        .order_by(MoieOnboardingProfile.updated_at.desc())
        .all()
    )
    projects_by_id = {
        p.coe_project_id: p
        for p in db.query(MoieProjectSync).all()
    }
    serialized = []
    for prof in profiles:
        data = serialize_onboarding_profile(prof)
        proj = projects_by_id.get(prof.coe_project_id)
        data["project_name"] = proj.name if proj else "Assigned Project"
        data["project_code"] = proj.code if proj else "PRJ"
        serialized.append(data)

    unlocked = current_user.can_manage_teams or any(p.status == "active" for p in profiles)
    return {
        "user_id": str(current_user.id),
        "career_unlocked": unlocked,
        "status": "active" if unlocked else (profiles[0].status if profiles else "pending_onboarding"),
        "profiles": serialized,
    }


@router.get("/onboarding/profile/{tester_id}")
def get_teammate_onboarding_profile(
    tester_id: UUID,
    coe_project_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Fetch a teammate's onboarding profile + COE Hub ProjectSkill pre-fill seeds for the 13-dimension modal."""
    profile = PrivacyPolicyGuard.require_teammate_career_access(
        db, current_user, tester_id, coe_project_id=coe_project_id
    )
    project = (
        db.query(MoieProjectSync)
        .filter(MoieProjectSync.coe_project_id == profile.coe_project_id)
        .first()
    )
    coe_context = coe_hub_client.get_user_context(
        tester_id,
        days=14,
        project_id=profile.coe_project_id,
        bearer_token=current_user.raw_token,
    )
    user_meta = coe_context.get("user", {})

    # Pre-seed technical skills from COE Hub ProjectSkill + TesterSkillMark when empty
    seeded_skills = dict(profile.technical_skills_json or {})
    if project:
        for s in project.project_skills or []:
            if isinstance(s, dict) and s.get("name") and s["name"] not in seeded_skills:
                seeded_skills[s["name"]] = 2
    for mark in coe_context.get("skills", {}).get("marks", []):
        sname = mark.get("skill_name")
        if sname and sname not in seeded_skills:
            seeded_skills[sname] = max(1, min(5, int(mark.get("level", 2))))

    return {
        "tester": {
            "id": str(tester_id),
            "name": user_meta.get("name", f"Tester {str(tester_id)[:6]}"),
            "email": user_meta.get("email", ""),
            "presence_status": user_meta.get("presence_status", "available"),
            "current_allocation_pct": user_meta.get("current_allocation_pct", 80.0),
        },
        "project": {
            "coe_project_id": str(profile.coe_project_id),
            "name": project.name if project else "Project",
            "code": project.code if project else "PRJ",
            "project_skills": project.project_skills if project else [],
        },
        "profile": serialize_onboarding_profile(profile),
        "seeded_technical_skills": seeded_skills,
        "coe_skill_marks": coe_context.get("skills", {}).get("marks", []),
        "recent_evaluations": coe_context.get("skills", {}).get("lead_evaluations", []),
        "feedback_cycles": [
            {
                "id": str(c.id),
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


@router.post("/onboarding/profile/{tester_id}")
def save_teammate_onboarding_profile(
    tester_id: UUID,
    payload: OnboardingSubmission,
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Submit the 13-dimension onboarding profile -> unlocks tester's Career Agent & builds initial roadmap."""
    profile = PrivacyPolicyGuard.require_teammate_career_access(
        db, current_user, tester_id, coe_project_id=payload.coe_project_id
    )
    return submit_onboarding_profile(db, profile, current_user, payload)


def _audit_gate_status(db: Session, profile: MoieOnboardingProfile):
    """Determine the active 15-day cycle number and whether its 15-Day Audit Report exists."""
    pending = [c for c in (profile.feedback_cycles or []) if c.status in ("pending", "overdue")]
    submitted = [c for c in (profile.feedback_cycles or []) if c.status == "submitted"]
    if pending:
        current_cycle = min(c.cycle_number for c in pending)
    else:
        current_cycle = (max(c.cycle_number for c in submitted) + 1) if submitted else 1

    latest_report = (
        db.query(MoieAuditReport)
        .filter(
            MoieAuditReport.user_id == profile.tester_id,
            MoieAuditReport.coe_project_id == profile.coe_project_id,
        )
        .order_by(MoieAuditReport.cycle_number.desc())
        .first()
    )
    audit_ready = bool(latest_report and latest_report.cycle_number >= current_cycle)
    return current_cycle, audit_ready, latest_report


@router.get("/onboarding/profile/{tester_id}/feedback")
def get_15day_feedback_prefill(
    tester_id: UUID,
    coe_project_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Return pre-filled prior scores, 15-day audit readiness gate, and cycle history."""
    profile = PrivacyPolicyGuard.require_teammate_career_access(
        db, current_user, tester_id, coe_project_id=coe_project_id
    )
    if profile.status != "active":
        raise HTTPException(status_code=400, detail="Complete baseline onboarding before submitting 15-day feedback.")
    current_cycle, audit_ready, latest_report = _audit_gate_status(db, profile)
    return {
        "profile_id": str(profile.id),
        "tester_id": str(profile.tester_id),
        "current_cycle_number": current_cycle,
        "audit_report_ready": audit_ready,
        "latest_audit_report": serialize_audit_report_summary(latest_report) if latest_report else None,
        "previous_scores": snapshot_profile_scores(profile),
        "growth_focus_tags": profile.growth_focus_tags or [],
        "next_feedback_due_date": (
            profile.next_feedback_due_date.isoformat() if profile.next_feedback_due_date else None
        ),
        "cycles": [
            {
                "cycle_number": c.cycle_number,
                "status": c.status,
                "due_date": c.due_date.isoformat(),
                "delta_scores_json": c.delta_scores_json,
                "improvement_notes": c.improvement_notes,
                "next_15d_focus": c.next_15d_focus,
                "submitted_at": c.submitted_at.isoformat() if c.submitted_at else None,
            }
            for c in profile.feedback_cycles
        ],
    }


@router.post("/onboarding/profile/{tester_id}/feedback")
def post_15day_feedback(
    tester_id: UUID,
    payload: Feedback15DaySubmission,
    coe_project_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(require_lead_user),
    db: Session = Depends(get_db),
):
    """Submit a 15-day delta check-in (ONLY allowed after the 15-Day Audit Report for this cycle exists)."""
    profile = PrivacyPolicyGuard.require_teammate_career_access(
        db, current_user, tester_id, coe_project_id=coe_project_id
    )
    if profile.status != "active":
        raise HTTPException(status_code=400, detail="Teammate must be onboarded before 15-day feedback.")
    current_cycle, audit_ready, _ = _audit_gate_status(db, profile)
    if not audit_ready:
        raise HTTPException(
            status_code=409,
            detail=f"Generate and review the 15-Day AI Mentoring Audit Report for Cycle #{current_cycle} before submitting 15-day feedback.",
        )
    return submit_15day_feedback(db, profile, current_user, payload)
