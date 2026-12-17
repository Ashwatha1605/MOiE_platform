"""Authentication routes (COE Hub login proxy + /me) and Shared Notification Bell proxy."""

from __future__ import annotations

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, get_current_user
from backend.config import get_settings
from backend.database import get_db
from backend.models.onboarding import MoieOnboardingProfile
from backend.services.coe_hub_client import coe_hub_client

router = APIRouter()


class LoginRequest(BaseModel):
    email: str
    password: str


class MarkReadRequest(BaseModel):
    notification_ids: List[str] = Field(default_factory=list)


@router.post("/auth/login")
def login(req: LoginRequest, db: Session = Depends(get_db)):
    """Proxy login to COE Hub `/api/auth/login` (with seamless seeded fallback when offline)."""
    result = coe_hub_client.login(req.email, req.password)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    # Ensure roster is synced on login so Lead Teams & Tester Gate state are up to date immediately
    try:
        from backend.auth import LEAD_ROLES
        from backend.services.onboarding_service import sync_roster_from_coe_hub
        sync_roster_from_coe_hub(
            db,
            bearer_token=result.get("access_token"),
            allow_archive=(result.get("role") in LEAD_ROLES),
        )
    except Exception:
        pass

    return result


@router.get("/auth/me")
def get_me(
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return authenticated user identity, Career Agent lock state, role hierarchy, and COE Hub mode."""
    from backend.auth import PrivacyPolicyGuard

    if current_user.is_manager or current_user.is_admin:
        has_active_onboarding = True
        primary_status = "active"
    elif current_user.is_lead:
        has_active_onboarding, lead_prof = PrivacyPolicyGuard.has_lead_career_gate(db, current_user)
        primary_status = "active" if has_active_onboarding else (lead_prof.status if lead_prof else "pending_onboarding")
    else:
        profiles = (
            db.query(MoieOnboardingProfile)
            .filter(
                MoieOnboardingProfile.tester_id == current_user.id,
                MoieOnboardingProfile.subject_role == "tester",
            )
            .all()
        )
        has_active_onboarding = any(p.status == "active" for p in profiles)
        primary_status = (
            "active"
            if has_active_onboarding
            else (profiles[0].status if profiles else "pending_onboarding")
        )

    return {
        "id": str(current_user.id),
        "name": current_user.name,
        "email": current_user.email,
        "role": current_user.role,
        "picture": current_user.picture,
        "is_manager": current_user.is_manager,
        "is_lead": current_user.is_lead,
        "can_manage_leads": current_user.can_manage_leads,
        "can_manage_teams": current_user.can_manage_teams,
        "managed_subject_role": current_user.managed_subject_role,
        "career_agent_status": primary_status,
        "career_unlocked": has_active_onboarding,
        "coe_hub_live": coe_hub_client.is_live,
        "coe_hub_mode": get_settings().COE_HUB_MODE,
    }


@router.get("/auth/demo-accounts")
def demo_accounts():
    """Expose seeded demo accounts when running in auto/mock fallback mode."""
    settings = get_settings()
    if settings.COE_HUB_MODE == "live" and coe_hub_client.is_live:
        return {"enabled": False, "accounts": []}
    return {
        "enabled": True,
        "coe_hub_live": coe_hub_client.is_live,
        "accounts": coe_hub_client.list_demo_accounts(),
    }


# ── Shared Notification Bell Proxy ────────────────────────────────────────

@router.get("/notifications")
def list_notifications(current_user: AuthenticatedUser = Depends(get_current_user)):
    return coe_hub_client.list_notifications(current_user.id, bearer_token=current_user.raw_token)


@router.get("/notifications/unread-count")
def notifications_unread_count(current_user: AuthenticatedUser = Depends(get_current_user)):
    return {"unread": coe_hub_client.unread_count(current_user.id, bearer_token=current_user.raw_token)}


@router.post("/notifications/read")
def mark_notifications_read(
    req: MarkReadRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    count = coe_hub_client.mark_notifications_read(
        current_user.id,
        req.notification_ids,
        bearer_token=current_user.raw_token,
    )
    return {"marked_read": count}


@router.delete("/notifications/{notification_id}")
def dismiss_notification(
    notification_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    ok = coe_hub_client.dismiss_notification(
        current_user.id,
        notification_id,
        bearer_token=current_user.raw_token,
    )
    if not ok:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"status": "ok", "dismissed": True}


@router.delete("/notifications")
def clear_notifications(current_user: AuthenticatedUser = Depends(get_current_user)):
    cleared = coe_hub_client.clear_notifications(current_user.id, bearer_token=current_user.raw_token)
    return {"status": "ok", "cleared": cleared}
