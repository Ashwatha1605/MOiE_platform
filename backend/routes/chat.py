"""Scoped AI Mentoring Chat routes: Personal (private), Career (gated), and Lead Teams Q&A.

Supports custom thread naming/renaming, deleting, and ChatGPT-style conversation branching
(forking a new thread from any specific message while strictly preserving scope & privacy).
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, PrivacyPolicyGuard, get_current_user
from backend.database import get_db
from backend.models.chat import MoieMessage, MoieThread
from backend.services.agent_orchestrator import (
    execute_suggested_action,
    generate_mentor_reply,
    stream_mentor_tokens,
)

router = APIRouter()


class ThreadCreateRequest(BaseModel):
    scope: Literal["personal", "career", "lead_team_query"]
    title: Optional[str] = Field(default=None, max_length=200)
    subject_user_id: Optional[UUID] = None
    coe_project_id: Optional[UUID] = None


class ThreadUpdateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)


class ThreadBranchRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    from_message_id: Optional[UUID] = None


class MessageCreateRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=4000)


class ActionExecuteRequest(BaseModel):
    action: str
    payload: Dict[str, Any] = Field(default_factory=dict)


def _serialize_thread(
    t: MoieThread,
    message_count: Optional[int] = None,
    last_message_preview: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "id": str(t.id),
        "scope": t.scope,
        "title": t.title,
        "subject_user_id": str(t.subject_user_id) if t.subject_user_id else None,
        "coe_project_id": str(t.coe_project_id) if t.coe_project_id else None,
        "parent_thread_id": str(t.parent_thread_id) if t.parent_thread_id else None,
        "branched_from_message_id": (
            str(t.branched_from_message_id) if t.branched_from_message_id else None
        ),
        "message_count": message_count if message_count is not None else len(t.messages or []),
        "last_message_preview": last_message_preview or "",
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
    }


def _authorize_thread_access(
    db: Session,
    current_user: AuthenticatedUser,
    thread: MoieThread,
) -> None:
    if thread.scope == "personal":
        PrivacyPolicyGuard.require_personal_owner(current_user, thread.owner_user_id)
        return
    if thread.scope == "career":
        if thread.owner_user_id != current_user.id:
            raise HTTPException(
                status_code=403,
                detail="Verbatim career chat threads are private to the owner; leads view weekly career digests.",
            )
        PrivacyPolicyGuard.assert_career_space_unlocked(db, current_user, thread.coe_project_id)
        return
    if thread.scope == "lead_team_query":
        if thread.owner_user_id != current_user.id:
            raise HTTPException(status_code=403, detail="Not authorized to access another lead's query thread.")
        if not thread.subject_user_id:
            raise HTTPException(status_code=400, detail="Missing subject teammate on thread")
        PrivacyPolicyGuard.require_teammate_career_access(
            db, current_user, thread.subject_user_id, coe_project_id=thread.coe_project_id
        )


@router.get("/chat/threads")
def list_threads(
    scope: Literal["personal", "career", "lead_team_query"] = Query(...),
    subject_user_id: Optional[UUID] = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if scope == "personal":
        if subject_user_id and subject_user_id != current_user.id:
            PrivacyPolicyGuard.require_personal_owner(current_user, subject_user_id)
    elif scope == "career":
        PrivacyPolicyGuard.assert_career_space_unlocked(db, current_user)
    elif scope == "lead_team_query":
        PrivacyPolicyGuard.require_lead_or_admin(current_user)
        if subject_user_id:
            PrivacyPolicyGuard.require_teammate_career_access(db, current_user, subject_user_id)

    q = db.query(MoieThread).filter(
        MoieThread.owner_user_id == current_user.id,
        MoieThread.scope == scope,
    )
    if scope == "lead_team_query" and subject_user_id:
        q = q.filter(MoieThread.subject_user_id == subject_user_id)

    threads = q.order_by(MoieThread.updated_at.desc()).all()
    out = []
    for t in threads:
        msgs = t.messages or []
        last_preview = msgs[-1].content[:72] if msgs else ""
        out.append(_serialize_thread(t, message_count=len(msgs), last_message_preview=last_preview))
    return out


@router.post("/chat/threads", status_code=201)
def create_thread(
    req: ThreadCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if req.scope == "personal":
        if req.subject_user_id and req.subject_user_id != current_user.id:
            PrivacyPolicyGuard.require_personal_owner(current_user, req.subject_user_id)
    elif req.scope == "career":
        PrivacyPolicyGuard.assert_career_space_unlocked(db, current_user, req.coe_project_id)
    elif req.scope == "lead_team_query":
        if not req.subject_user_id:
            raise HTTPException(status_code=400, detail="subject_user_id is required for lead_team_query")
        PrivacyPolicyGuard.require_teammate_career_access(
            db, current_user, req.subject_user_id, coe_project_id=req.coe_project_id
        )

    default_titles = {
        "personal": "New Private Chat",
        "career": "New Career Chat",
        "lead_team_query": "Teammate Progress Q&A",
    }
    thread = MoieThread(
        owner_user_id=current_user.id,
        subject_user_id=req.subject_user_id if req.scope == "lead_team_query" else None,
        coe_project_id=req.coe_project_id,
        scope=req.scope,
        title=(req.title or default_titles[req.scope]).strip(),
    )
    db.add(thread)
    db.commit()
    db.refresh(thread)
    return _serialize_thread(thread)


@router.patch("/chat/threads/{thread_id}")
def rename_thread(
    thread_id: UUID,
    req: ThreadUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Rename a chat thread owned by the current user."""
    thread = db.query(MoieThread).filter(MoieThread.id == thread_id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found")
    _authorize_thread_access(db, current_user, thread)

    clean = req.title.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Chat title cannot be empty")
    thread.title = clean
    thread.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(thread)
    return _serialize_thread(thread)


@router.delete("/chat/threads/{thread_id}")
def delete_thread(
    thread_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete a chat thread owned by the current user."""
    thread = db.query(MoieThread).filter(MoieThread.id == thread_id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found")
    _authorize_thread_access(db, current_user, thread)
    db.delete(thread)
    db.commit()
    return {"status": "deleted", "id": str(thread_id)}


@router.post("/chat/threads/{thread_id}/branch", status_code=201)
def branch_thread(
    thread_id: UUID,
    req: ThreadBranchRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a branched chat thread copying history up to `from_message_id` (or full thread).

    Strictly preserves `owner_user_id`, `scope`, `subject_user_id`, and `coe_project_id`.
    """
    parent = db.query(MoieThread).filter(MoieThread.id == thread_id).first()
    if not parent:
        raise HTTPException(status_code=404, detail="Parent thread not found")
    _authorize_thread_access(db, current_user, parent)

    parent_msgs = (
        db.query(MoieMessage)
        .filter(MoieMessage.thread_id == parent.id)
        .order_by(MoieMessage.created_at.asc())
        .all()
    )

    msgs_to_copy = parent_msgs
    branch_msg_id = parent_msgs[-1].id if parent_msgs else None

    if req.from_message_id is not None:
        cutoff_idx = next(
            (idx for idx, m in enumerate(parent_msgs) if m.id == req.from_message_id),
            None,
        )
        if cutoff_idx is None:
            raise HTTPException(status_code=404, detail="Branch point message not found in thread")
        msgs_to_copy = parent_msgs[: cutoff_idx + 1]
        branch_msg_id = req.from_message_id

    branch_title = (
        req.title.strip()
        if req.title and req.title.strip()
        else f"Branch: {parent.title}"[:200]
    )

    new_thread = MoieThread(
        owner_user_id=parent.owner_user_id,
        subject_user_id=parent.subject_user_id,
        coe_project_id=parent.coe_project_id,
        parent_thread_id=parent.id,
        branched_from_message_id=branch_msg_id,
        scope=parent.scope,
        title=branch_title,
    )
    db.add(new_thread)
    db.flush()

    copied_messages = []
    for orig in msgs_to_copy:
        clone = MoieMessage(
            thread_id=new_thread.id,
            sender=orig.sender,
            content=orig.content,
            context_snapshot=dict(orig.context_snapshot or {}),
            suggested_actions=list(orig.suggested_actions or []),
            created_at=orig.created_at,
        )
        db.add(clone)
        copied_messages.append(clone)

    db.commit()
    db.refresh(new_thread)
    for m in copied_messages:
        db.refresh(m)

    return {
        "thread": _serialize_thread(new_thread),
        "messages": [
            {
                "id": str(m.id),
                "sender": m.sender,
                "content": m.content,
                "suggested_actions": m.suggested_actions or [],
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in copied_messages
        ],
    }


@router.get("/chat/threads/{thread_id}/messages")
def list_messages(
    thread_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    thread = db.query(MoieThread).filter(MoieThread.id == thread_id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found")
    _authorize_thread_access(db, current_user, thread)

    parent_title = None
    if thread.parent_thread_id:
        parent = db.query(MoieThread).filter(MoieThread.id == thread.parent_thread_id).first()
        if parent:
            parent_title = parent.title

    thread_data = _serialize_thread(thread)
    thread_data["parent_thread_title"] = parent_title

    return {
        "thread": thread_data,
        "messages": [
            {
                "id": str(m.id),
                "sender": m.sender,
                "content": m.content,
                "suggested_actions": m.suggested_actions or [],
                "created_items": (m.context_snapshot or {}).get("created_items", []),
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in thread.messages
        ],
    }


@router.post("/chat/threads/{thread_id}/messages", status_code=201)
def post_message(
    thread_id: UUID,
    req: MessageCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    thread = db.query(MoieThread).filter(MoieThread.id == thread_id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found")
    _authorize_thread_access(db, current_user, thread)

    user_msg = MoieMessage(
        thread_id=thread.id,
        sender="user",
        content=req.content.strip(),
        context_snapshot={},
        suggested_actions=[],
    )
    db.add(user_msg)
    db.flush()

    reply_text, context_snap, suggested_actions, created_items = generate_mentor_reply(
        db, thread, current_user, req.content.strip()
    )

    safe_snapshot = {
        "scope": context_snap.get("scope"),
        "created_items": created_items,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    assistant_msg = MoieMessage(
        thread_id=thread.id,
        sender="assistant",
        content=reply_text,
        context_snapshot=safe_snapshot,
        suggested_actions=suggested_actions,
    )
    db.add(assistant_msg)
    if thread.title in (
        "New Chat",
        "New Private Chat",
        "New Career Chat",
        "Private Personal Coaching",
        "Career Mentoring Session",
        "Teammate Progress Q&A",
        "Teammate Career Progress Q&A",
    ):
        thread.title = req.content.strip()[:60]
    thread.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user_msg)
    db.refresh(assistant_msg)

    return {
        "user_message": {
            "id": str(user_msg.id),
            "sender": "user",
            "content": user_msg.content,
            "created_at": user_msg.created_at.isoformat(),
        },
        "assistant_message": {
            "id": str(assistant_msg.id),
            "sender": "assistant",
            "content": assistant_msg.content,
            "suggested_actions": assistant_msg.suggested_actions or [],
            "created_items": created_items,
            "created_at": assistant_msg.created_at.isoformat(),
        },
    }


@router.post("/chat/threads/{thread_id}/messages/stream")
def post_message_stream(
    thread_id: UUID,
    req: MessageCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Stream ChatGPT-style live tokens via SSE, save both messages, and auto-create requested goals/tasks."""
    thread = db.query(MoieThread).filter(MoieThread.id == thread_id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found")
    _authorize_thread_access(db, current_user, thread)

    clean_text = req.content.strip()
    user_msg = MoieMessage(
        thread_id=thread.id,
        sender="user",
        content=clean_text,
        context_snapshot={},
        suggested_actions=[],
    )
    db.add(user_msg)
    db.commit()
    db.refresh(user_msg)

    def event_stream():
        yield f"data: {json.dumps({'type': 'user_saved', 'user_message': {'id': str(user_msg.id), 'sender': 'user', 'content': user_msg.content, 'created_at': user_msg.created_at.isoformat()}})}\n\n"

        final_payload = None
        for ev in stream_mentor_tokens(db, thread, current_user, clean_text):
            if ev["type"] == "token":
                yield f"data: {json.dumps({'type': 'token', 'token': ev['token']})}\n\n"
            elif ev["type"] == "final":
                final_payload = ev

        if final_payload is None:
            final_payload = {
                "content": "I'm ready to help — tell me what goal you'd like to work on!",
                "context": {"scope": thread.scope},
                "suggested_actions": [],
                "created_items": [],
            }

        assistant_msg = MoieMessage(
            thread_id=thread.id,
            sender="assistant",
            content=final_payload["content"],
            context_snapshot={
                "scope": final_payload["context"].get("scope"),
                "response_source": final_payload["context"].get("response_source"),
                "ai_generated": final_payload["context"].get("ai_generated"),
                "model_name": final_payload["context"].get("model_name"),
                "created_items": final_payload["created_items"],
                "generated_at": datetime.now(timezone.utc).isoformat(),
            },
            suggested_actions=final_payload["suggested_actions"],
        )
        db.add(assistant_msg)
        if thread.title in (
            "New Chat",
            "New Private Chat",
            "New Career Chat",
            "Private Personal Coaching",
            "Career Mentoring Session",
            "Teammate Progress Q&A",
            "Teammate Career Progress Q&A",
        ):
            thread.title = clean_text[:60]
        thread.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(assistant_msg)

        done_event = {
            "type": "done",
            "thread_title": thread.title,
            "assistant_message": {
                "id": str(assistant_msg.id),
                "sender": "assistant",
                "content": assistant_msg.content,
                "suggested_actions": assistant_msg.suggested_actions or [],
                "created_items": final_payload["created_items"],
                "created_at": assistant_msg.created_at.isoformat(),
            },
        }
        yield f"data: {json.dumps(done_event)}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/chat/actions/execute")
def run_chat_action(
    req: ActionExecuteRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if req.action == "assign_itransform_course":
        PrivacyPolicyGuard.require_lead_or_admin(current_user)
    return execute_suggested_action(db, current_user, req.action, req.payload)
