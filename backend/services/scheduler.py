"""APScheduler jobs for the 15-Day Lead Feedback Loop & Weekly Career Digests (Section 7)."""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.database import SessionLocal
from backend.models.growth import MoieWeeklyDigest
from backend.models.itransform import MoieITransformEnrollment
from backend.models.onboarding import (
    MoieLeadFeedbackCycle,
    MoieOnboardingProfile,
    MoieProjectSync,
)
from backend.services.audit_report_service import generate_15day_audit_report
from backend.services.coe_hub_client import coe_hub_client
from backend.services.onboarding_service import snapshot_profile_scores

logger = logging.getLogger(__name__)
_scheduler = None


def run_15day_feedback_check(db: Session, as_of: Optional[date] = None) -> Dict[str, Any]:
    """Daily 09:30 Asia/Kolkata job: find due active profiles, ensure cycle row, notify Primary Lead."""
    today = as_of or date.today()
    due_profiles = (
        db.query(MoieOnboardingProfile)
        .filter(
            MoieOnboardingProfile.status == "active",
            MoieOnboardingProfile.next_feedback_due_date.isnot(None),
            MoieOnboardingProfile.next_feedback_due_date <= today,
        )
        .all()
    )

    projects_by_id = {p.coe_project_id: p for p in db.query(MoieProjectSync).all()}
    notified = 0
    cycles_created = 0
    audits_generated = 0

    for profile in due_profiles:
        pending = (
            db.query(MoieLeadFeedbackCycle)
            .filter(
                MoieLeadFeedbackCycle.onboarding_profile_id == profile.id,
                MoieLeadFeedbackCycle.status.in_(("pending", "overdue")),
            )
            .order_by(MoieLeadFeedbackCycle.cycle_number.desc())
            .first()
        )
        if not pending:
            last_c = (
                db.query(MoieLeadFeedbackCycle)
                .filter(MoieLeadFeedbackCycle.onboarding_profile_id == profile.id)
                .order_by(MoieLeadFeedbackCycle.cycle_number.desc())
                .first()
            )
            next_num = (last_c.cycle_number + 1) if last_c else 1
            pending = MoieLeadFeedbackCycle(
                onboarding_profile_id=profile.id,
                cycle_number=next_num,
                status="overdue" if profile.next_feedback_due_date < today else "pending",
                due_date=profile.next_feedback_due_date,
                updated_scores_json=snapshot_profile_scores(profile),
                delta_scores_json={},
            )
            db.add(pending)
            db.flush()
            cycles_created += 1
        elif pending.due_date < today and pending.status == "pending":
            pending.status = "overdue"

        # Auto-generate the 15-Day AI Mentoring Progress & Interaction Audit Report for the Lead
        audit_summary_hint = ""
        try:
            audit_report = generate_15day_audit_report(
                db,
                profile,
                generated_by="scheduler_15d",
                as_of=today,
                use_llm=False,
            )
            audits_generated += 1
            comp = audit_report.comparison_json or {}
            if comp.get("has_previous"):
                audit_summary_hint = (
                    f" Audit ready ({audit_report.overall_assessment}: "
                    f"{len(comp.get('improved') or [])} improved ↑, {len(comp.get('decreased') or [])} decreased ↓)."
                )
            else:
                audit_summary_hint = f" Baseline 15-day audit ready ({audit_report.overall_assessment})."
        except Exception as exc:
            logger.warning("Failed to auto-generate 15-day audit for %s: %s", profile.tester_id, exc)

        proj = projects_by_id.get(profile.coe_project_id)
        recipient_id = None
        if profile.subject_role == "project_lead":
            if proj and proj.manager_id:
                recipient_id = str(proj.manager_id)
            elif proj and proj.secondary_manager_ids:
                recipient_id = str(proj.secondary_manager_ids[0])
        else:
            if proj and proj.primary_lead_id:
                recipient_id = str(proj.primary_lead_id)
            elif proj and proj.secondary_lead_ids:
                recipient_id = str(proj.secondary_lead_ids[0])

        if recipient_id:
            tester_info = coe_hub_client.get_user_profile(profile.tester_id)
            tester_name = tester_info.get("name", "Teammate")
            coe_hub_client.push_notification(
                {
                    "user_id": recipient_id,
                    "type": "moie_15d_feedback_due",
                    "title": f"15-Day Audit & Feedback Ready: {tester_name}",
                    "body": f"Your 15-day MOiE audit report for {tester_name} is ready.{audit_summary_hint} Review it and submit your 15-day pulse update.",
                    "priority": "NORMAL",
                    "project_id": str(profile.coe_project_id),
                    "idempotency_key": f"moie-15d-feedback-{profile.id}-cycle-{pending.cycle_number}",
                    "metadata_": {
                        "source": "moie_platform",
                        "deep_link": f"/teams?feedback={profile.tester_id}&cycle={pending.cycle_number}",
                    },
                }
            )
            notified += 1

    db.commit()
    return {
        "checked_date": today.isoformat(),
        "due_profiles": len(due_profiles),
        "cycles_created": cycles_created,
        "audits_generated": audits_generated,
        "notifications_sent": notified,
    }


def generate_weekly_career_digests(db: Session, as_of: Optional[date] = None) -> Dict[str, Any]:
    """Generate career-only weekly digests (ZERO personal data) for all active testers."""
    today = as_of or date.today()
    week_start = today - timedelta(days=today.weekday())
    profiles = (
        db.query(MoieOnboardingProfile)
        .filter(MoieOnboardingProfile.status == "active")
        .all()
    )
    updated = 0
    for profile in profiles:
        coe_ctx = coe_hub_client.get_user_context(
            profile.tester_id, days=7, project_id=profile.coe_project_id
        )
        enrollments = (
            db.query(MoieITransformEnrollment)
            .filter(MoieITransformEnrollment.user_id == profile.tester_id)
            .all()
        )
        tasks_sum = coe_ctx.get("tasks", {}).get("summary", {})
        dsrs = coe_ctx.get("dsrs", {})
        blockers = coe_ctx.get("checkpoints", {}).get("recent_blockers", [])
        tester_name = coe_ctx.get("user", {}).get("name", "Teammate")

        work_metrics = {
            "tasks_total": tasks_sum.get("total", 0),
            "tasks_submitted": tasks_sum.get("submitted", 0),
            "tasks_in_progress": tasks_sum.get("in_progress", 0),
            "dsr_streak_days": dsrs.get("streak_days", 0),
            "bugs_reported": coe_ctx.get("bugs", {}).get("total_reported", 0),
        }
        itr_metrics = {
            "total": len(enrollments),
            "in_progress": sum(1 for e in enrollments if e.status == "in_progress"),
            "completed": sum(1 for e in enrollments if e.status == "completed"),
        }
        summary = (
            f"{tester_name} submitted {work_metrics['tasks_submitted']}/{work_metrics['tasks_total']} tasks "
            f"with a {work_metrics['dsr_streak_days']}-day DSR streak and {itr_metrics['completed']} completed "
            f"iTransform module(s)."
        )

        digest = (
            db.query(MoieWeeklyDigest)
            .filter(
                MoieWeeklyDigest.user_id == profile.tester_id,
                MoieWeeklyDigest.coe_project_id == profile.coe_project_id,
                MoieWeeklyDigest.week_start == week_start,
            )
            .first()
        )
        if not digest:
            digest = MoieWeeklyDigest(
                user_id=profile.tester_id,
                coe_project_id=profile.coe_project_id,
                week_start=week_start,
            )
            db.add(digest)

        digest.work_metrics = work_metrics
        digest.itransform_metrics = itr_metrics
        digest.career_summary = summary
        digest.improvement_areas = [b.get("blocker_details", "") for b in blockers[:3]] or (
            digest.improvement_areas or []
        )
        digest.generated_at = datetime.now(timezone.utc)
        updated += 1

    db.commit()
    return {"week_start": week_start.isoformat(), "digests_updated": updated}


def _scheduled_daily_job() -> None:
    db = SessionLocal()
    try:
        run_15day_feedback_check(db)
        generate_weekly_career_digests(db)
    except Exception as exc:
        logger.warning("Scheduled MOiE job failed: %s", exc)
    finally:
        db.close()


def start_scheduler() -> None:
    global _scheduler
    settings = get_settings()
    if not settings.ENABLE_SCHEDULER or _scheduler is not None:
        return
    try:
        from apscheduler.schedulers.background import BackgroundScheduler
        from apscheduler.triggers.cron import CronTrigger

        sched = BackgroundScheduler(timezone=settings.DEFAULT_TIMEZONE)
        sched.add_job(
            _scheduled_daily_job,
            CronTrigger(hour=9, minute=30, timezone=settings.DEFAULT_TIMEZONE),
            id="moie_daily_15d_feedback_check",
            replace_existing=True,
        )
        sched.start()
        _scheduler = sched
    except ImportError:
        logger.info("APScheduler not installed; scheduled jobs remain triggerable via API.")


def stop_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        try:
            _scheduler.shutdown(wait=False)
        except Exception:
            pass
        _scheduler = None
