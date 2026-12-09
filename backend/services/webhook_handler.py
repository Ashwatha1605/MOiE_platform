"""HMAC-SHA256 Webhook Verification & 5 COE Hub Real-Time Event Handlers (Section 4.2)."""

from __future__ import annotations

import hashlib
import hmac
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.models.growth import MoieSkillTrack, MoieWeeklyDigest
from backend.models.onboarding import MoieProjectSync
from backend.services.coe_hub_client import coe_hub_client
from backend.services.onboarding_service import sync_roster_from_coe_hub

# In-memory event_id deduplication ring for idempotency
_PROCESSED_EVENT_IDS: set[str] = set()


def compute_hmac_signature(raw_body: bytes, secret: Optional[str] = None) -> str:
    key = (secret if secret is not None else get_settings().MOIE_WEBHOOK_SECRET).encode("utf-8")
    digest = hmac.new(key, raw_body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def verify_hmac_signature(
    raw_body: bytes,
    signature_header: Optional[str],
    secret: Optional[str] = None,
) -> bool:
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = compute_hmac_signature(raw_body, secret=secret)
    return hmac.compare_digest(expected, signature_header.strip())


def _get_or_create_weekly_digest(
    db: Session,
    user_id: UUID,
    coe_project_id: UUID,
) -> MoieWeeklyDigest:
    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    digest = (
        db.query(MoieWeeklyDigest)
        .filter(
            MoieWeeklyDigest.user_id == user_id,
            MoieWeeklyDigest.coe_project_id == coe_project_id,
            MoieWeeklyDigest.week_start == week_start,
        )
        .first()
    )
    if not digest:
        digest = MoieWeeklyDigest(
            user_id=user_id,
            coe_project_id=coe_project_id,
            week_start=week_start,
            work_metrics={},
            itransform_metrics={},
            career_summary="",
            learned_highlights=[],
            improvement_areas=[],
            next_suggestions=[],
        )
        db.add(digest)
        db.flush()
    return digest


def _award_career_xp(db: Session, user_id: UUID, coe_project_id: UUID, xp_delta: int) -> None:
    track = (
        db.query(MoieSkillTrack)
        .filter(
            MoieSkillTrack.user_id == user_id,
            MoieSkillTrack.coe_project_id == coe_project_id,
            MoieSkillTrack.scope == "career",
        )
        .order_by(MoieSkillTrack.updated_at.desc())
        .first()
    )
    if track:
        track.xp_points = (track.xp_points or 0) + xp_delta
        track.updated_at = datetime.now(timezone.utc)


def handle_coe_hub_event(db: Session, event: Dict[str, Any]) -> Dict[str, Any]:
    """Dispatch one of the 5 COE Hub webhook events cleanly and idempotently."""
    event_id = str(event.get("event_id") or "")
    event_type = str(event.get("event_type") or "")
    payload = event.get("payload") or {}

    if event_id and event_id in _PROCESSED_EVENT_IDS:
        return {"status": "duplicate_ignored", "event_id": event_id, "event_type": event_type}
    if event_id:
        _PROCESSED_EVENT_IDS.add(event_id)

    project_id = UUID(str(event["project_id"])) if event.get("project_id") else None
    user_id = UUID(str(event["user_id"])) if event.get("user_id") else None

    if event_type == "project.team_updated":
        # Allow payload to carry inline project snapshot or re-pull from roster API
        roster_override = {"projects": [payload["project"]], "source": "webhook"} if payload.get("project") else None
        result = sync_roster_from_coe_hub(db, roster_override=roster_override)
        return {"status": "processed", "event_type": event_type, "result": result}

    if event_type == "task.updated":
        if user_id and project_id:
            digest = _get_or_create_weekly_digest(db, user_id, project_id)
            metrics = dict(digest.work_metrics or {})
            task_status = str(payload.get("status", "")).lower()
            if task_status == "submitted":
                metrics["tasks_submitted"] = int(metrics.get("tasks_submitted", 0)) + 1
                _award_career_xp(db, user_id, project_id, 25)
            metrics["last_task_event"] = payload.get("change_summary") or payload.get("assignment_id")
            digest.work_metrics = metrics
            digest.generated_at = datetime.now(timezone.utc)
            db.commit()
        return {"status": "processed", "event_type": event_type, "auto_ticked": payload.get("status") == "submitted"}

    if event_type == "dsr.submitted":
        if user_id and project_id:
            digest = _get_or_create_weekly_digest(db, user_id, project_id)
            metrics = dict(digest.work_metrics or {})
            metrics["dsr_submitted_count"] = int(metrics.get("dsr_submitted_count", 0)) + 1
            metrics["dsr_streak_days"] = int(metrics.get("dsr_streak_days", 0)) + 1
            digest.work_metrics = metrics
            highlights = list(digest.learned_highlights or [])
            if payload.get("tasks_accomplished"):
                highlights.append(str(payload["tasks_accomplished"])[:180])
                digest.learned_highlights = highlights[-5:]
            digest.generated_at = datetime.now(timezone.utc)
            _award_career_xp(db, user_id, project_id, 15)
            db.commit()
        return {"status": "processed", "event_type": event_type, "xp_awarded": 15}

    if event_type == "approval.completed":
        if user_id and project_id:
            digest = _get_or_create_weekly_digest(db, user_id, project_id)
            metrics = dict(digest.work_metrics or {})
            metrics["approvals_completed"] = int(metrics.get("approvals_completed", 0)) + 1
            digest.work_metrics = metrics
            highlights = list(digest.learned_highlights or [])
            entity = payload.get("entity_type", "submission")
            highlights.append(f"Approved {entity}: {payload.get('title', 'quality milestone')}")
            digest.learned_highlights = highlights[-5:]
            digest.generated_at = datetime.now(timezone.utc)
            _award_career_xp(db, user_id, project_id, 30)
            db.commit()
        return {"status": "processed", "event_type": event_type, "xp_awarded": 30}

    if event_type == "checkpoint.blocker_reported":
        blocker_text = str(payload.get("blocker_details") or "Unresolved blocker reported in checkpoint")
        if user_id and project_id:
            digest = _get_or_create_weekly_digest(db, user_id, project_id)
            areas = list(digest.improvement_areas or [])
            areas.append(f"Blocker flagged: {blocker_text[:180]}")
            digest.improvement_areas = areas[-5:]
            digest.generated_at = datetime.now(timezone.utc)
            db.commit()

            # Coach tester & alert Primary Lead via COE Hub notification bell
            coe_hub_client.push_notification(
                {
                    "user_id": str(user_id),
                    "type": "moie_growth_nudge",
                    "title": "MOiE Blocker Coaching Tip",
                    "body": f"Noted your blocker ({blocker_text[:100]}). Open Career Chat for a quick isolation checklist.",
                    "priority": "NORMAL",
                    "project_id": str(project_id),
                    "idempotency_key": f"moie-blocker-tip-{event_id or user_id}",
                    "metadata_": {"source": "moie_platform", "deep_link": "/career"},
                }
            )
            proj = (
                db.query(MoieProjectSync)
                .filter(MoieProjectSync.coe_project_id == project_id)
                .first()
            )
            if proj and proj.primary_lead_id:
                coe_hub_client.push_notification(
                    {
                        "user_id": str(proj.primary_lead_id),
                        "type": "moie_growth_nudge",
                        "title": "Teammate Blocker Surfaced in Teams",
                        "body": f"Blocker reported: {blocker_text[:140]}",
                        "priority": "HIGH",
                        "project_id": str(project_id),
                        "idempotency_key": f"moie-lead-blocker-{event_id or user_id}",
                        "metadata_": {"source": "moie_platform", "deep_link": f"/teams/{user_id}"},
                    }
                )
        return {"status": "processed", "event_type": event_type, "blocker_logged": True}

    return {"status": "ignored_unknown_event", "event_type": event_type}
