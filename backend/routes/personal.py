"""Strictly Private Personal Space CRUD (Goals, Manual Tasks, Personal Skill Tracks).

Works from Day 1 regardless of whether Lead Onboarding is complete.
Leads and Admins are HARD DENIED (`403`) from ever reading another user's personal records.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser, PrivacyPolicyGuard, get_current_user
from backend.database import get_db
from backend.models.chat import MoieMessage, MoieThread
from backend.models.growth import MoieGoal, MoiePersonalTask, MoieSkillTrack
from backend.services.personal_planner import (
    assign_tasks_for_personal_goal,
    recompute_goal_progress,
)

router = APIRouter()


class PersonalGoalCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    category: str = Field(default="Self Growth", max_length=80)
    target_date: Optional[date] = None
    progress_pct: int = Field(default=0, ge=0, le=100)
    auto_generate_tasks: bool = Field(default=False)


class PersonalGoalUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=255)
    progress_pct: Optional[int] = Field(default=None, ge=0, le=100)
    status: Optional[str] = None
    target_date: Optional[date] = None


class PersonalTaskCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=300)
    category: str = Field(default="Daily Habit", max_length=80)
    goal_id: Optional[UUID] = None
    due_date: Optional[date] = None


class PersonalTaskToggle(BaseModel):
    is_completed: bool


class PersonalSkillCreate(BaseModel):
    track_name: str = Field(..., min_length=2, max_length=200)
    level_label: str = Field(default="Beginner", max_length=30)
    progress_pct: int = Field(default=30, ge=0, le=100)


class PersonalSkillUpdate(BaseModel):
    progress_pct: Optional[int] = Field(default=None, ge=0, le=100)
    level_label: Optional[str] = Field(default=None, max_length=30)


@router.get("/personal/overview")
def get_personal_overview(
    user_id: Optional[UUID] = Query(default=None, description="Must match caller; passing another user_id returns 403"),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return ONLY the current user's strictly private personal goals, tasks, and personal tracks."""
    target_id = user_id or current_user.id
    PrivacyPolicyGuard.require_personal_owner(current_user, target_id)

    goals = (
        db.query(MoieGoal)
        .filter(MoieGoal.user_id == current_user.id, MoieGoal.scope == "personal")
        .order_by(MoieGoal.created_at.desc())
        .all()
    )
    tasks = (
        db.query(MoiePersonalTask)
        .filter(MoiePersonalTask.user_id == current_user.id, MoiePersonalTask.scope == "personal")
        .order_by(MoiePersonalTask.is_completed.asc(), MoiePersonalTask.created_at.desc())
        .all()
    )
    tracks = (
        db.query(MoieSkillTrack)
        .filter(MoieSkillTrack.user_id == current_user.id, MoieSkillTrack.scope == "personal")
        .all()
    )

    completed_count = sum(1 for t in tasks if t.is_completed)
    # Build strictly personal Reflection Notes from user's own personal chat/tasks/goals
    recent_personal_msgs = (
        db.query(MoieMessage)
        .join(MoieThread, MoieMessage.thread_id == MoieThread.id)
        .filter(
            MoieThread.owner_user_id == current_user.id,
            MoieThread.scope == "personal",
        )
        .order_by(MoieMessage.created_at.desc())
        .limit(6)
        .all()
    )
    user_reflections = [m.content for m in recent_personal_msgs if m.sender == "user"][:2]
    reflection_summary = (
        f"You've completed {completed_count} of {len(tasks)} private checklist item(s) across {len(goals)} personal goal(s)."
        + (f" Recent reflection focus: \"{user_reflections[0][:110]}\"." if user_reflections else " Start a private Personal Chat anytime to generate tailored weekly reflections.")
    )

    # Daily personal study chart (last 7 days)
    from datetime import timedelta
    today = date.today()
    completed_by_day: dict[str, int] = {}
    for t in tasks:
        if t.is_completed and t.completed_at:
            d_key = t.completed_at.date().isoformat()
            completed_by_day[d_key] = completed_by_day.get(d_key, 0) + 1
    personal_chart = []
    for off in range(6, -1, -1):
        d = today - timedelta(days=off)
        personal_chart.append(
            {
                "label": d.strftime("%a"),
                "date": d.isoformat(),
                "completed": completed_by_day.get(d.isoformat(), 0),
            }
        )

    # Habit streak based on consecutive days with >= 1 completed personal task
    habit_streak = 0
    cursor = today
    while completed_by_day.get(cursor.isoformat(), 0) > 0:
        habit_streak += 1
        cursor = cursor - timedelta(days=1)

    goal_calendar = [
        {"date": g.target_date.isoformat(), "types": ["goal_target"], "label": g.title}
        for g in goals
        if g.target_date
    ]
    # Add upcoming Sunday weekly reflection reminder
    days_to_sun = (6 - today.weekday()) % 7
    goal_calendar.append(
        {
            "date": (today + timedelta(days=days_to_sun)).isoformat(),
            "types": ["reflection"],
            "label": "Weekly Private Reflection",
        }
    )

    goal_title_map = {g.id: g.title for g in goals}
    tasks_by_goal: dict[UUID, list[MoiePersonalTask]] = {}
    for t in tasks:
        if t.goal_id:
            tasks_by_goal.setdefault(t.goal_id, []).append(t)

    return {
        "scope": "personal",
        "privacy_badge": "Private — only you can see this",
        "goals": [
            {
                "id": str(g.id),
                "title": g.title,
                "category": g.category,
                "progress_pct": g.progress_pct,
                "status": g.status,
                "created_by": g.created_by,
                "target_date": g.target_date.isoformat() if g.target_date else None,
                "tasks_total": len(tasks_by_goal.get(g.id, [])),
                "tasks_done": sum(1 for x in tasks_by_goal.get(g.id, []) if x.is_completed),
            }
            for g in goals
        ],
        "tasks": [
            {
                "id": str(t.id),
                "title": t.title,
                "category": t.category,
                "source": t.source,
                "is_completed": t.is_completed,
                "due_date": t.due_date.isoformat() if t.due_date else None,
                "completed_at": t.completed_at.isoformat() if t.completed_at else None,
                "goal_id": str(t.goal_id) if t.goal_id else None,
                "goal_title": goal_title_map.get(t.goal_id) if t.goal_id else None,
            }
            for t in tasks
        ],
        "skill_tracks": [
            {
                "id": str(tr.id),
                "track_name": tr.track_name,
                "level_label": tr.level_label,
                "progress_pct": tr.progress_pct,
                "xp_points": tr.xp_points,
            }
            for tr in tracks
        ],
        "personal_chart": personal_chart,
        "goal_calendar": goal_calendar,
        "reflection_notes": {
            "summary": reflection_summary,
            "habit_streak_days": habit_streak,
            "recent_prompts": user_reflections,
        },
        "stats": {
            "total_tasks": len(tasks),
            "completed_tasks": completed_count,
            "completion_pct": int(round((completed_count / len(tasks)) * 100)) if tasks else 0,
            "active_goals": sum(1 for g in goals if g.status == "active"),
            "habit_streak_days": habit_streak,
        },
    }


@router.post("/personal/goals", status_code=201)
def create_personal_goal(
    payload: PersonalGoalCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = MoieGoal(
        user_id=current_user.id,
        scope="personal",
        title=payload.title.strip(),
        category=payload.category.strip(),
        progress_pct=payload.progress_pct,
        target_date=payload.target_date,
        status="active",
        created_by="user",
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)

    generated = []
    if payload.auto_generate_tasks:
        generated = assign_tasks_for_personal_goal(db, current_user.id, goal, use_llm=True)

    return {
        "id": str(goal.id),
        "scope": "personal",
        "title": goal.title,
        "category": goal.category,
        "progress_pct": goal.progress_pct,
        "status": goal.status,
        "target_date": goal.target_date.isoformat() if goal.target_date else None,
        "assigned_tasks_count": len(generated),
    }


@router.post("/personal/goals/{goal_id}/generate-tasks", status_code=201)
def generate_tasks_for_goal(
    goal_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """MOiE proactively generates and assigns 3-4 concrete tasks tailored to this personal goal."""
    goal = (
        db.query(MoieGoal)
        .filter(MoieGoal.id == goal_id, MoieGoal.scope == "personal")
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Personal goal not found")
    PrivacyPolicyGuard.require_personal_owner(current_user, goal.user_id)

    created = assign_tasks_for_personal_goal(db, current_user.id, goal, use_llm=True)
    recompute_goal_progress(db, goal.id)
    return {
        "goal_id": str(goal.id),
        "goal_title": goal.title,
        "created_count": len(created),
        "assigned_tasks": [
            {
                "id": str(t.id),
                "title": t.title,
                "category": t.category,
                "due_date": t.due_date.isoformat() if t.due_date else None,
                "source": t.source,
            }
            for t in created
        ],
    }


@router.patch("/personal/goals/{goal_id}")
def update_personal_goal(
    goal_id: UUID,
    payload: PersonalGoalUpdate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = (
        db.query(MoieGoal)
        .filter(MoieGoal.id == goal_id, MoieGoal.scope == "personal")
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Personal goal not found")
    PrivacyPolicyGuard.require_personal_owner(current_user, goal.user_id)

    if payload.title is not None:
        goal.title = payload.title.strip()
    if payload.progress_pct is not None:
        goal.progress_pct = payload.progress_pct
    if payload.status is not None:
        goal.status = payload.status
    if payload.target_date is not None:
        goal.target_date = payload.target_date
    db.commit()
    db.refresh(goal)
    return {
        "id": str(goal.id),
        "title": goal.title,
        "progress_pct": goal.progress_pct,
        "status": goal.status,
    }


@router.post("/personal/tasks", status_code=201)
def create_personal_task(
    payload: PersonalTaskCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = MoiePersonalTask(
        user_id=current_user.id,
        goal_id=payload.goal_id,
        scope="personal",
        title=payload.title.strip(),
        category=payload.category.strip(),
        source="user_created",
        is_completed=False,
        due_date=payload.due_date,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    if task.goal_id:
        recompute_goal_progress(db, task.goal_id)
    return {
        "id": str(task.id),
        "scope": "personal",
        "title": task.title,
        "category": task.category,
        "is_completed": task.is_completed,
        "due_date": task.due_date.isoformat() if task.due_date else None,
    }


@router.patch("/personal/tasks/{task_id}")
def toggle_personal_task(
    task_id: UUID,
    payload: PersonalTaskToggle,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = (
        db.query(MoiePersonalTask)
        .filter(MoiePersonalTask.id == task_id, MoiePersonalTask.scope == "personal")
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Personal task not found")
    PrivacyPolicyGuard.require_personal_owner(current_user, task.user_id)

    task.is_completed = payload.is_completed
    task.completed_at = datetime.now(timezone.utc) if payload.is_completed else None
    db.commit()
    db.refresh(task)
    recompute_goal_progress(db, task.goal_id)
    return {
        "id": str(task.id),
        "is_completed": task.is_completed,
        "completed_at": task.completed_at.isoformat() if task.completed_at else None,
    }


@router.delete("/personal/tasks/{task_id}")
def delete_personal_task(
    task_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = (
        db.query(MoiePersonalTask)
        .filter(MoiePersonalTask.id == task_id, MoiePersonalTask.scope == "personal")
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Personal task not found")
    PrivacyPolicyGuard.require_personal_owner(current_user, task.user_id)
    linked_goal_id = task.goal_id
    db.delete(task)
    db.commit()
    recompute_goal_progress(db, linked_goal_id)
    return {"status": "deleted", "id": str(task_id)}


@router.post("/personal/skills", status_code=201)
def create_personal_skill(
    payload: PersonalSkillCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = MoieSkillTrack(
        user_id=current_user.id,
        scope="personal",
        track_name=payload.track_name.strip(),
        level_label=payload.level_label.strip(),
        progress_pct=payload.progress_pct,
        lessons_total=10,
        lessons_done=int(round(payload.progress_pct / 10)),
        xp_points=payload.progress_pct * 2,
    )
    db.add(track)
    db.commit()
    db.refresh(track)
    return {
        "id": str(track.id),
        "track_name": track.track_name,
        "level_label": track.level_label,
        "progress_pct": track.progress_pct,
        "xp_points": track.xp_points,
    }


@router.patch("/personal/skills/{skill_id}")
def update_personal_skill(
    skill_id: UUID,
    payload: PersonalSkillUpdate,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    track = (
        db.query(MoieSkillTrack)
        .filter(MoieSkillTrack.id == skill_id, MoieSkillTrack.scope == "personal")
        .first()
    )
    if not track:
        raise HTTPException(status_code=404, detail="Personal skill not found")
    PrivacyPolicyGuard.require_personal_owner(current_user, track.user_id)
    if payload.progress_pct is not None:
        track.progress_pct = payload.progress_pct
        track.lessons_done = int(round(payload.progress_pct / 10))
        track.xp_points = payload.progress_pct * 2
    if payload.level_label is not None:
        track.level_label = payload.level_label.strip()
    db.commit()
    db.refresh(track)
    return {
        "id": str(track.id),
        "track_name": track.track_name,
        "level_label": track.level_label,
        "progress_pct": track.progress_pct,
    }
