"""Onboarding, project roster sync, and 15-day lead feedback models."""

import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from backend.database import Base

JSONBType = JSON().with_variant(JSONB(), "postgresql")


def _utcnow():
    return datetime.now(timezone.utc)


class MoieProjectSync(Base):
    """Synced COE Hub project & roster mirror."""

    __tablename__ = "moie_project_sync"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    coe_project_id = Column(Uuid(as_uuid=True), unique=True, nullable=False, index=True)
    name = Column(String(200), nullable=False)
    code = Column(String(30), nullable=False)
    primary_lead_id = Column(Uuid(as_uuid=True), nullable=True)
    secondary_lead_ids = Column(JSONBType, nullable=False, default=list)
    manager_id = Column(Uuid(as_uuid=True), nullable=True, index=True)
    secondary_manager_ids = Column(JSONBType, nullable=False, default=list)
    project_skills = Column(JSONBType, nullable=False, default=list)
    timezone = Column(String(50), nullable=False, default="Asia/Kolkata")
    status = Column(String(20), nullable=False, default="active")
    last_synced_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class MoieOnboardingProfile(Base):
    """Gated Lead Onboarding Profile (one per tester per project)."""

    __tablename__ = "moie_onboarding_profiles"
    __table_args__ = (
        UniqueConstraint("tester_id", "coe_project_id", name="uq_moie_onboarding_tester_project"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tester_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    coe_project_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    onboarded_by_lead_id = Column(Uuid(as_uuid=True), nullable=True)
    # tester (onboarded by Project Lead) | project_lead (onboarded by Manager)
    subject_role = Column(String(30), nullable=False, default="tester", index=True)
    # pending_onboarding | active | archived
    status = Column(String(30), nullable=False, default="pending_onboarding")

    # 13 Multi-Visual Dimensions
    productivity_baseline_pct = Column(SmallInteger, nullable=True)   # 0..100
    productivity_target_pct = Column(SmallInteger, nullable=True)     # 0..100
    proactiveness_score = Column(SmallInteger, nullable=True)         # 1..5
    communication_score = Column(SmallInteger, nullable=True)         # 1..5
    experience_tier = Column(String(20), nullable=True)               # beginner | intermediate | advanced
    team_bonding_score = Column(SmallInteger, nullable=True)          # 1..5
    domain_knowledge_pct = Column(SmallInteger, nullable=True)        # 0..100
    bug_quality_score = Column(SmallInteger, nullable=True)           # 1..5
    time_reliability_score = Column(SmallInteger, nullable=True)      # 1..5
    adaptability_score = Column(SmallInteger, nullable=True)          # 1..5
    technical_skills_json = Column(JSONBType, nullable=False, default=dict)
    learning_styles = Column(JSONBType, nullable=False, default=list)
    growth_focus_tags = Column(JSONBType, nullable=False, default=list)
    lead_notes = Column(Text, nullable=False, default="")

    initialized_at = Column(DateTime(timezone=True), nullable=True)
    next_feedback_due_date = Column(Date, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    feedback_cycles = relationship(
        "MoieLeadFeedbackCycle",
        back_populates="onboarding_profile",
        cascade="all, delete-orphan",
        order_by="MoieLeadFeedbackCycle.cycle_number",
    )


class MoieLeadFeedbackCycle(Base):
    """15-Day Lead Feedback Cycles with before/after score deltas."""

    __tablename__ = "moie_lead_feedback_cycles"
    __table_args__ = (
        UniqueConstraint(
            "onboarding_profile_id",
            "cycle_number",
            name="uq_moie_feedback_profile_cycle",
        ),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    onboarding_profile_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("moie_onboarding_profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    submitted_by_lead_id = Column(Uuid(as_uuid=True), nullable=True)
    cycle_number = Column(Integer, nullable=False)
    status = Column(String(20), nullable=False, default="pending")  # pending | submitted | overdue
    due_date = Column(Date, nullable=False)
    updated_scores_json = Column(JSONBType, nullable=False, default=dict)
    delta_scores_json = Column(JSONBType, nullable=False, default=dict)
    improvement_notes = Column(Text, nullable=False, default="")
    next_15d_focus = Column(Text, nullable=False, default="")
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    onboarding_profile = relationship("MoieOnboardingProfile", back_populates="feedback_cycles")
