"""User goals, personal/practice tasks, skill tracks, and weekly career digests."""

import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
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


class MoieGoal(Base):
    """User Goals (personal or career)."""

    __tablename__ = "moie_goals"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    coe_project_id = Column(Uuid(as_uuid=True), nullable=True)
    scope = Column(String(20), nullable=False, index=True)  # personal | career
    title = Column(String(255), nullable=False)
    category = Column(String(80), nullable=False, default="General")
    progress_pct = Column(SmallInteger, nullable=False, default=0)
    target_date = Column(Date, nullable=True)
    status = Column(String(20), nullable=False, default="active")  # active | completed | paused
    created_by = Column(String(20), nullable=False, default="user")  # user | moie_agent
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    tasks = relationship("MoiePersonalTask", back_populates="goal")


class MoiePersonalTask(Base):
    """Personal & Agent-Suggested Practice Tasks (manual tick)."""

    __tablename__ = "moie_personal_tasks"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    goal_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("moie_goals.id", ondelete="SET NULL"),
        nullable=True,
    )
    scope = Column(String(20), nullable=False, default="personal", index=True)  # personal | career_practice
    title = Column(String(300), nullable=False)
    category = Column(String(80), nullable=False, default="Practice")
    source = Column(String(20), nullable=False, default="user_created")  # user_created | agent_suggested
    is_completed = Column(Boolean, nullable=False, default=False)
    due_date = Column(Date, nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    goal = relationship("MoieGoal", back_populates="tasks")


class MoieSkillTrack(Base):
    """Skill Tracks & Gamification XP."""

    __tablename__ = "moie_skill_tracks"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    coe_project_id = Column(Uuid(as_uuid=True), nullable=True)
    coe_project_skill_id = Column(Uuid(as_uuid=True), nullable=True)
    scope = Column(String(20), nullable=False, index=True)  # personal | career
    track_name = Column(String(200), nullable=False)
    level_label = Column(String(30), nullable=False, default="Beginner")
    lessons_total = Column(Integer, nullable=False, default=10)
    lessons_done = Column(Integer, nullable=False, default=0)
    progress_pct = Column(SmallInteger, nullable=False, default=0)
    xp_points = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)


class MoieWeeklyDigest(Base):
    """Weekly Career Digests (Professional Progress Memory read by Leads)."""

    __tablename__ = "moie_weekly_digests"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "coe_project_id",
            "week_start",
            name="uq_moie_weekly_digest_user_proj_week",
        ),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    coe_project_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    week_start = Column(Date, nullable=False)
    work_metrics = Column(JSONBType, nullable=False, default=dict)
    itransform_metrics = Column(JSONBType, nullable=False, default=dict)
    career_summary = Column(Text, nullable=False, default="")
    learned_highlights = Column(JSONBType, nullable=False, default=list)
    improvement_areas = Column(JSONBType, nullable=False, default=list)
    next_suggestions = Column(JSONBType, nullable=False, default=list)
    generated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class MoieAuditReport(Base):
    """Auto-generated 15-Day AI Mentoring Progress & Interaction Audit (Career-Only, Manager Review)."""

    __tablename__ = "moie_audit_reports"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "coe_project_id",
            "cycle_number",
            name="uq_moie_audit_report_user_proj_cycle",
        ),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    coe_project_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    onboarding_profile_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("moie_onboarding_profiles.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    cycle_number = Column(Integer, nullable=False, default=1)
    period_start = Column(Date, nullable=False)
    period_end = Column(Date, nullable=False)
    overall_assessment = Column(String(60), nullable=False, default="Steady Progress")
    metrics_snapshot = Column(JSONBType, nullable=False, default=dict)
    comparison_json = Column(JSONBType, nullable=False, default=dict)
    report_json = Column(JSONBType, nullable=False, default=dict)
    report_markdown = Column(Text, nullable=False, default="")
    generated_by = Column(String(30), nullable=False, default="scheduler_15d")  # scheduler_15d | lead_manual
    generated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

