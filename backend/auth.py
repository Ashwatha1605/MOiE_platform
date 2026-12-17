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

MANAGER_ROLES = ("manager", "delivery_manager", "qa_manager")
PROJECT_LEAD_ROLES = ("project_lead", "lead")
LEAD_ROLES = ("project_lead", "lead", "manager", "delivery_manager", "qa_manager", "admin")


class AuthenticatedUser(BaseModel):
    id: UUID
    name: str
    email: str
    role: str  # tester | project_lead | lead | manager | delivery_manager | qa_manager | admin
    picture: Optional[str] = None
    raw_token: Optional[str] = None

    @property
    def is_manager(self) -> bool:
        return self.role in MANAGER_ROLES

    @property
    def is_lead(self) -> bool:
        return self.role in PROJECT_LEAD_ROLES

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def can_manage_leads(self) -> bool:
        return self.is_manager or self.is_admin

    @property
    def can_manage_teams(self) -> bool:
        return self.role in LEAD_ROLES

    @property
    def managed_subject_role(self) -> Optional[str]:
        """Managers manage Project Leads; Project Leads manage Testers; Admins manage both."""
        if self.is_manager:
            return "project_lead"
        if self.is_lead:
            return "tester"
        return None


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
        """Return coe_project_ids managed by current_user:
        - Admin: all active projects
        - Manager: projects where current_user is Primary/Secondary Manager
        - Project Lead: projects where current_user is Primary/Secondary Lead
        """
        projects = db.query(MoieProjectSync).filter(MoieProjectSync.status == "active").all()
        if current_user.is_admin:
            return [p.coe_project_id for p in projects]

        uid_str = str(current_user.id)
        managed: list[UUID] = []
        for p in projects:
            if current_user.is_manager:
                sec_mgrs = [str(x) for x in (p.secondary_manager_ids or [])]
                if p.manager_id == current_user.id or uid_str in sec_mgrs:
                    managed.append(p.coe_project_id)
            else:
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

        uid_str = str(current_user.id)
        if current_user.is_manager:
            sec_mgrs = [str(x) for x in (project.secondary_manager_ids or [])]
            if project.manager_id == current_user.id or uid_str in sec_mgrs:
                return project
        else:
            sec_ids = [str(x) for x in (project.secondary_lead_ids or [])]
            if project.primary_lead_id == current_user.id or uid_str in sec_ids:
                return project

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not an assigned manager or project lead for this project.",
        )

    @classmethod
    def require_teammate_career_access(
        cls,
        db: Session,
        current_user: AuthenticatedUser,
        teammate_id: UUID,
        coe_project_id: Optional[UUID] = None,
    ) -> MoieOnboardingProfile:
        """Verify current_user can access a direct report's CAREER telemetry / onboarding profile.

        Hierarchy enforcement:
        - Manager -> manages `subject_role == 'project_lead'` profiles on their managed projects.
        - Project Lead -> manages `subject_role == 'tester'` profiles on their managed projects.
        - Admin -> can access either.
        """
        cls.require_lead_or_admin(current_user)
        managed_projects = cls.lead_managed_project_ids(db, current_user)
        if not managed_projects:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No managed projects found for this user.",
            )

        query = db.query(MoieOnboardingProfile).filter(
            MoieOnboardingProfile.tester_id == teammate_id,
            MoieOnboardingProfile.coe_project_id.in_(managed_projects),
        )
        if current_user.managed_subject_role is not None:
            query = query.filter(
                MoieOnboardingProfile.subject_role == current_user.managed_subject_role
            )
        if coe_project_id is not None:
            if coe_project_id not in managed_projects:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not manage the specified project.",
                )
            query = query.filter(MoieOnboardingProfile.coe_project_id == coe_project_id)

        profile = query.order_by(MoieOnboardingProfile.updated_at.desc()).first()
        if not profile:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have career access to this direct report.",
            )
        return profile

    @staticmethod
    def has_lead_career_gate(db: Session, current_user: AuthenticatedUser) -> tuple[bool, Optional[MoieOnboardingProfile]]:
        """Check whether a Project Lead is gated awaiting Manager onboarding.

        Returns `(is_unlocked, active_or_latest_profile)`:
        - If a Manager is assigned (one or more `subject_role == 'project_lead'` rows exist for this Lead):
          unlocked ONLY if at least one row has `status == 'active'`.
        - If NO Manager has been assigned yet in COE Hub (0 rows): unlocked so existing Leads aren't blocked
          until COE Hub / Admin assigns a Manager.
        """
        lead_profiles = (
            db.query(MoieOnboardingProfile)
            .filter(
                MoieOnboardingProfile.tester_id == current_user.id,
                MoieOnboardingProfile.subject_role == "project_lead",
                MoieOnboardingProfile.status != "archived",
            )
            .order_by(MoieOnboardingProfile.updated_at.desc())
            .all()
        )
        if not lead_profiles:
            return True, None
        active = next((p for p in lead_profiles if p.status == "active"), None)
        if active:
            return True, active
        return False, lead_profiles[0]

    @classmethod
    def assert_career_space_unlocked(
        cls,
        db: Session,
        current_user: AuthenticatedUser,
        coe_project_id: Optional[UUID] = None,
    ) -> Optional[MoieOnboardingProfile]:
        """Enforce hierarchical Career Space onboarding gates:
        - Managers & Admins: always unlocked.
        - Project Leads: gated if a Manager is assigned to their project and has not yet onboarded them
          (their My Teams workspace for managing Testers remains ALWAYS unlocked!).
        - Testers: gated until their Project Lead submits onboarding (`status == 'active'`).
        """
        if current_user.is_manager or current_user.is_admin:
            return None

        if current_user.is_lead:
            unlocked, lead_prof = cls.has_lead_career_gate(db, current_user)
            if not unlocked:
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail="Your Leadership Career Mentor is awaiting Manager Onboarding. Your My Teams workspace (to manage testers) and Personal tab are ready to use!",
                )
            return lead_prof

        query = db.query(MoieOnboardingProfile).filter(
            MoieOnboardingProfile.tester_id == current_user.id,
            MoieOnboardingProfile.subject_role == "tester",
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
