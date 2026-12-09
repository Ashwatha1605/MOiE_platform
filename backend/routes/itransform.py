"""iTransform Learning Platform catalog, recommendations, launch redirect, and fallback progress updates."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, get_current_user
from backend.database import get_db
from backend.models.itransform import MoieITransformCatalog, MoieITransformEnrollment
from backend.services.itransform_adapter import get_itransform_adapter, seed_itransform_catalog

router = APIRouter()


class ProgressUpdateRequest(BaseModel):
    lessons_completed: Optional[int] = Field(default=None, ge=0)
    progress_pct: Optional[int] = Field(default=None, ge=0, le=100)
    assignment_score: Optional[float] = Field(default=None, ge=0, le=100)
    certificate_url: Optional[str] = None
    status: Optional[str] = None


@router.get("/itransform/catalog")
def list_catalog(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seed_itransform_catalog(db)
    items = db.query(MoieITransformCatalog).order_by(MoieITransformCatalog.external_course_id).all()
    return [
        {
            "id": str(c.id),
            "external_course_id": c.external_course_id,
            "title": c.title,
            "description": c.description,
            "course_type": c.course_type,
            "level": c.level,
            "skill_tags": c.skill_tags,
            "total_lessons": c.total_lessons,
            "estimated_hours": c.estimated_hours,
            "deep_link_url": c.deep_link_url,
        }
        for c in items
    ]


@router.post("/itransform/enrollments/{enrollment_id}/launch")
def launch_itransform_course(
    enrollment_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enrollment = (
        db.query(MoieITransformEnrollment)
        .filter(
            MoieITransformEnrollment.id == enrollment_id,
            MoieITransformEnrollment.user_id == current_user.id,
        )
        .first()
    )
    if not enrollment or not enrollment.catalog_item:
        raise HTTPException(status_code=404, detail="Enrollment not found")

    if enrollment.status == "recommended":
        enrollment.status = "in_progress"
    enrollment.launched_at = enrollment.launched_at or datetime.now(timezone.utc)
    db.commit()

    adapter = get_itransform_adapter()
    return {
        "enrollment_id": str(enrollment.id),
        "status": enrollment.status,
        "launch_url": adapter.build_launch_url(enrollment.catalog_item, enrollment.id),
        "sync_mode": adapter.mode,
    }


@router.patch("/itransform/enrollments/{enrollment_id}/progress")
def update_enrollment_progress(
    enrollment_id: UUID,
    payload: ProgressUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enrollment = (
        db.query(MoieITransformEnrollment)
        .filter(MoieITransformEnrollment.id == enrollment_id)
        .first()
    )
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment not found")
    if enrollment.user_id != current_user.id and not current_user.can_manage_teams:
        raise HTTPException(status_code=403, detail="Not authorized to update this enrollment")

    adapter = get_itransform_adapter()
    updated = adapter.sync_enrollment_progress(db, enrollment, payload.model_dump(exclude_none=True))
    return {
        "enrollment_id": str(updated.id),
        "status": updated.status,
        "lessons_completed": updated.lessons_completed,
        "progress_pct": updated.progress_pct,
        "assignment_score": updated.assignment_score,
        "completed_at": updated.completed_at.isoformat() if updated.completed_at else None,
    }


@router.post("/itransform/enrollments/{enrollment_id}/verify")
def lead_verify_course_completion(
    enrollment_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Lead 1-click verification in fallback mode: marks course 100% completed & awards XP."""
    if not current_user.can_manage_teams:
        raise HTTPException(status_code=403, detail="Only leads or admins can verify completions")
    enrollment = (
        db.query(MoieITransformEnrollment)
        .filter(MoieITransformEnrollment.id == enrollment_id)
        .first()
    )
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment not found")
    adapter = get_itransform_adapter()
    updated = adapter.sync_enrollment_progress(db, enrollment, {"status": "completed", "progress_pct": 100})
    return {
        "enrollment_id": str(updated.id),
        "status": updated.status,
        "progress_pct": updated.progress_pct,
        "verified_by": current_user.name,
    }
