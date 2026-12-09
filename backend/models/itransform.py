"""iTransform learning catalog and per-user enrollment models."""

import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    Date,
    DateTime,
    Float,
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


class MoieITransformCatalog(Base):
    """Synced iTransform courses, labs, and graded assignments."""

    __tablename__ = "moie_itransform_catalog"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    external_course_id = Column(String(120), unique=True, nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False, default="")
    course_type = Column(String(30), nullable=False, default="course")  # course | assignment | lab
    level = Column(String(20), nullable=False, default="beginner")      # beginner | intermediate | advanced
    skill_tags = Column(JSONBType, nullable=False, default=list)
    total_lessons = Column(Integer, nullable=False, default=1)
    estimated_hours = Column(Float, nullable=False, default=1.0)
    deep_link_url = Column(String(1024), nullable=False)
    synced_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    enrollments = relationship(
        "MoieITransformEnrollment",
        back_populates="catalog_item",
        cascade="all, delete-orphan",
    )


class MoieITransformEnrollment(Base):
    """Per-user iTransform course/assignment recommendation and progress."""

    __tablename__ = "moie_itransform_enrollments"
    __table_args__ = (
        UniqueConstraint("user_id", "catalog_id", name="uq_moie_itransform_user_catalog"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), nullable=False, index=True)
    coe_project_id = Column(Uuid(as_uuid=True), nullable=True)
    catalog_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("moie_itransform_catalog.id", ondelete="CASCADE"),
        nullable=False,
    )
    assigned_by = Column(String(20), nullable=False, default="moie_agent")  # moie_agent | lead | self
    status = Column(String(20), nullable=False, default="recommended")      # recommended | in_progress | completed
    lessons_completed = Column(Integer, nullable=False, default=0)
    progress_pct = Column(SmallInteger, nullable=False, default=0)
    assignment_score = Column(Float, nullable=True)
    due_date = Column(Date, nullable=True)
    certificate_url = Column(String(1024), nullable=True)
    launched_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    last_synced_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    catalog_item = relationship("MoieITransformCatalog", back_populates="enrollments")
