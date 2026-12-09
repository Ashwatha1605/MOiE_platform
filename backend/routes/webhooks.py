"""Webhook receivers for COE Hub (HMAC-SHA256 verified) and iTransform."""

from __future__ import annotations

import json
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.database import get_db
from backend.models.itransform import MoieITransformEnrollment
from backend.services.itransform_adapter import get_itransform_adapter
from backend.services.webhook_handler import handle_coe_hub_event, verify_hmac_signature

router = APIRouter()


@router.post("/webhooks/coe-hub")
async def receive_coe_hub_webhook(
    request: Request,
    x_moie_signature: Optional[str] = Header(default=None, alias="X-MOiE-Signature"),
    db: Session = Depends(get_db),
):
    """Receive HMAC-signed real-time events from COE Hub."""
    raw_body = await request.body()
    if not verify_hmac_signature(raw_body, x_moie_signature):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-MOiE-Signature",
        )
    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Malformed JSON payload")

    return handle_coe_hub_event(db, event)


@router.post("/webhooks/itransform")
async def receive_itransform_webhook(
    request: Request,
    x_itransform_signature: Optional[str] = Header(default=None, alias="X-iTransform-Signature"),
    db: Session = Depends(get_db),
):
    """Receive course progress / completion callbacks from iTransform."""
    raw_body = await request.body()
    secret = get_settings().ITRANSFORM_WEBHOOK_SECRET
    if secret and not verify_hmac_signature(raw_body, x_itransform_signature, secret=secret):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-iTransform-Signature",
        )

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Malformed JSON payload")

    enrollment_id = payload.get("enrollment_id")
    if not enrollment_id:
        raise HTTPException(status_code=400, detail="enrollment_id is required")

    enrollment = (
        db.query(MoieITransformEnrollment)
        .filter(MoieITransformEnrollment.id == UUID(str(enrollment_id)))
        .first()
    )
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment not found")

    adapter = get_itransform_adapter()
    updated = adapter.sync_enrollment_progress(db, enrollment, payload)
    return {
        "status": "synced",
        "enrollment_id": str(updated.id),
        "progress_pct": updated.progress_pct,
        "enrollment_status": updated.status,
    }
