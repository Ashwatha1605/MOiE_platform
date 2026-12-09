"""Chat thread and message models with strict scope isolation."""

import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, Index, JSON, String, Text, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from backend.database import Base

JSONBType = JSON().with_variant(JSONB(), "postgresql")


def _utcnow():
    return datetime.now(timezone.utc)


class MoieThread(Base):
    """Chat Threads (strict scope isolation: personal | career | lead_team_query)."""

    __tablename__ = "moie_threads"
    __table_args__ = (
        Index("ix_moie_threads_owner_scope", "owner_user_id", "scope"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_user_id = Column(Uuid(as_uuid=True), nullable=False)
    # Populated ONLY for Lead's Teams query chat about a teammate
    subject_user_id = Column(Uuid(as_uuid=True), nullable=True, index=True)
    coe_project_id = Column(Uuid(as_uuid=True), nullable=True)
    parent_thread_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("moie_threads.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    branched_from_message_id = Column(Uuid(as_uuid=True), nullable=True)
    scope = Column(String(20), nullable=False)  # personal | career | lead_team_query
    title = Column(String(200), nullable=False, default="New Chat")
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    messages = relationship(
        "MoieMessage",
        back_populates="thread",
        cascade="all, delete-orphan",
        order_by="MoieMessage.created_at",
    )


class MoieMessage(Base):
    """Chat Messages belonging to a scoped MOiE thread."""

    __tablename__ = "moie_messages"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    thread_id = Column(
        Uuid(as_uuid=True),
        ForeignKey("moie_threads.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sender = Column(String(20), nullable=False)  # user | assistant
    content = Column(Text, nullable=False)
    context_snapshot = Column(JSONBType, nullable=False, default=dict)
    suggested_actions = Column(JSONBType, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    thread = relationship("MoieThread", back_populates="messages")
