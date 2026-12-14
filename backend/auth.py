"""Shared COE Hub HS256 JWT authentication & centralized PrivacyPolicyGuard."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWTError
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.database import get_db
from backend.models.onboarding import MoieOnboardingProfile, MoieProjectSync
from backend.services.coe_hub_client import coe_hub_client

security = HTTPBearer(auto_error=False)

LEAD_ROLES = ("project_lead", "lead", "admin")


class AuthenticatedUser(BaseModel):
    id: UUID
    name: str
    email: str
    role: str  # tester | project_lead | lead | admin
    picture: Optional[str] = None
    raw_token: Optional[str] = None

    @property
    def is_lead(self) -> bool:
        return self.role in ("project_lead", "lead")

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def can_manage_teams(self) -> bool:
        return self.role in LEAD_ROLES


def create_access_token(user_id: UUID, role: str) -> str:
    """Create a COE-Hub-compatible HS256 JWT token."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expire = now + timedelta(hours=settings.ACCESS_TOKEN_EXPIRE_HOURS)
    payload = {
        "sub": str(user_id),
        "role": role,
        "iat": int(now.timestamp()),
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_token(token: str) -> dict:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> AuthenticatedUser:
    """Validate COE Hub HS256 JWT locally and hydrate metadata with 60s cache."""
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_token(credentials.credentials)
    sub = payload.get("sub")
    role = payload.get("role", "tester")
    if not sub:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload")

    try:
        user_uuid = UUID(str(sub))
    except (ValueError, TypeError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid user id in token")

    profile = coe_hub_client.get_user_profile(
        user_uuid,
        role_hint=role,
        bearer_token=credentials.credentials,
    )
    return AuthenticatedUser(
        id=user_uuid,
        name=profile["name"],
        email=profile["email"],
        role=profile.get("role", role),
        picture=profile.get("picture"),
        raw_token=credentials.credentials,
    )


class PrivacyPolicyGuard:
    """Centralized Hard Privacy & RBAC Firewall (Section 3.2).

    Non-negotiable invariants:
    1. `personal` space belongs strictly to `owner_user_id == current_user.id`.
       Leads and Admins receive 403 on any attempt to access another user's personal space.
    2. `/api/teams/*` and Lead onboarding/feedback endpoints operate strictly on `scope == 'career'`
       and verify the Lead manages a shared synced project with the teammate.
    3. Testers cannot access any other user's personal or career data.
    """

    @staticmethod
    def require_personal_owner(current_user: AuthenticatedUser, target_user_id: UUID) -> None:
        if current_user.id != target_user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Personal space is strictly private and cannot be accessed by leads, admins, or other users.",
            )

    @staticmethod
    def forbid_personal_scope_on_team_route(scope: Optional[str]) -> None:
        if scope is not None and scope.lower() == "personal":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Team and lead endpoints are hard-blocked from reading or querying personal scope.",
            )

    @staticmethod
    def require_lead_or_admin(current_user: AuthenticatedUser) -> AuthenticatedUser:
        if not current_user.can_manage_teams:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Project lead or admin access required.",
            )
        return current_user

    @staticmethod
    def lead_managed_project_ids(db: Session, current_user: AuthenticatedUser) -> list[UUID]:
        """Return coe_project_ids where current_user is Primary Lead, Secondary Lead, or Admin."""
        projects = db.query(MoieProjectSync).filter(MoieProjectSync.status == "active").all()
        if current_user.is_admin:
            return [p.coe_project_id for p in projects]

        uid_str = str(current_user.id)
        managed: list[UUID] = []
        for p in projects:
            sec_ids = [str(x) for x in (p.secondary_lead_ids or [])]
            if p.primary_lead_id == current_user.id or uid_str in sec_ids:
                managed.append(p.coe_project_id)
        return managed

    @classmethod
    def require_project_lead_access(
        cls,
        db: Session,
        current_user: AuthenticatedUser,
        coe_project_id: UUID,
    ) -> MoieProjectSync:
        cls.require_lead_or_admin(current_user)
        project = (
            db.query(MoieProjectSync)
            .filter(MoieProjectSync.coe_project_id == coe_project_id)
            .first()
        )
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Synced project not found")

        if current_user.is_admin:
            return project

        sec_ids = [str(x) for x in (project.secondary_lead_ids or [])]
        if project.primary_lead_id == current_user.id or str(current_user.id) in sec_ids:
            return project

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a primary or secondary lead for this project.",
        )

    @classmethod
    def require_teammate_career_access(
        cls,
        db: Session,
        current_user: AuthenticatedUser,
        teammate_id: UUID,
        coe_project_id: Optional[UUID] = None,
    ) -> MoieOnboardingProfile:
        """Verify current_user can access a teammate's CAREER telemetry / onboarding profile."""
        cls.require_lead_or_admin(current_user)
        managed_projects = cls.lead_managed_project_ids(db, current_user)
        if not managed_projects:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No managed projects found for this lead.",
            )

        query = db.query(MoieOnboardingProfile).filter(
            MoieOnboardingProfile.tester_id == teammate_id,
            MoieOnboardingProfile.coe_project_id.in_(managed_projects),
        )
        if coe_project_id is not None:
            if coe_project_id not in managed_projects:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not manage the specified project.",
                )
            query = query.filter(MoieOnboardingProfile.coe_project_id == coe_project_id)

        profile = query.first()
        if not profile:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have career access to this teammate.",
            )
        return profile

    @staticmethod
    def assert_career_space_unlocked(
        db: Session,
        current_user: AuthenticatedUser,
        coe_project_id: Optional[UUID] = None,
    ) -> Optional[MoieOnboardingProfile]:
        """Testers' Career space remains gated until their Lead submits onboarding (`status == 'active'`).

        Leads & Admins always have access to their own Career dashboard.
        """
        if current_user.can_manage_teams:
            return None

        query = db.query(MoieOnboardingProfile).filter(
            MoieOnboardingProfile.tester_id == current_user.id
        )
        if coe_project_id:
            query = query.filter(MoieOnboardingProfile.coe_project_id == coe_project_id)
            profile = query.order_by(MoieOnboardingProfile.updated_at.desc()).first()
        else:
            profile = (
                query.filter(MoieOnboardingProfile.status == "active")
                .order_by(MoieOnboardingProfile.updated_at.desc())
                .first()
            )
            if not profile:
                profile = query.order_by(MoieOnboardingProfile.updated_at.desc()).first()
        if not profile or profile.status != "active":
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail="Your Career Mentoring Agent is awaiting Lead Onboarding. Your Personal tab is ready to use!",
            )
        return profile


def require_lead_user(
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> AuthenticatedUser:
    return PrivacyPolicyGuard.require_lead_or_admin(current_user)
