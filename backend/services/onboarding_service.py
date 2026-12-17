"""Roster Sync, 13-Dimension Gated Lead Onboarding, Initialization Pipeline & 15-Day Delta Engine."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser
from backend.models.growth import MoieGoal, MoiePersonalTask, MoieSkillTrack, MoieWeeklyDigest
from backend.models.onboarding import (
    MoieLeadFeedbackCycle,
    MoieOnboardingProfile,
    MoieProjectSync,
)
from backend.services.coe_hub_client import coe_hub_client
from backend.services.itransform_adapter import (
    get_itransform_adapter,
    recommend_courses_for_profile,
)

VALID_LEARNING_STYLES = {
    "video_courses",
    "hands_on_labs",
    "pair_testing",
    "docs_guides",
    "bug_drills",
}

SCALAR_SCORE_KEYS = (
    "productivity_baseline_pct",
    "productivity_target_pct",
    "proactiveness_score",
    "communication_score",
    "team_bonding_score",
    "domain_knowledge_pct",
    "bug_quality_score",
    "time_reliability_score",
    "adaptability_score",
)


class OnboardingSubmission(BaseModel):
    """Strict validator for all 13 Multi-Visual Lead Onboarding Dimensions (Section 6.2)."""

    coe_project_id: Optional[UUID] = None
    # 1. Productivity & Growth Boost Bar (0..100)
    productivity_baseline_pct: int = Field(..., ge=0, le=100)
    productivity_target_pct: int = Field(..., ge=0, le=100)
    # 2. Proactiveness (1..5)
    proactiveness_score: int = Field(..., ge=1, le=5)
    # 3. Communication (1..5)
    communication_score: int = Field(..., ge=1, le=5)
    # 4. Experience Level
    experience_tier: Literal["beginner", "intermediate", "advanced"]
    # 5. Team Bonding & Interaction (1..5)
    team_bonding_score: int = Field(..., ge=1, le=5)
    # 6. Technical Skills Radar (1..5 per skill)
    technical_skills_json: Dict[str, int] = Field(default_factory=dict)
    # 7. Domain & Product Understanding (0..100)
    domain_knowledge_pct: int = Field(..., ge=0, le=100)
    # 8. Bug Quality & Analytical Depth (1..5)
    bug_quality_score: int = Field(..., ge=1, le=5)
    # 9. Time Management & Reliability (1..5)
    time_reliability_score: int = Field(..., ge=1, le=5)
    # 10. Adaptability & Learning Agility (1..5)
    adaptability_score: int = Field(..., ge=1, le=5)
    # 11. Preferred Learning Style (multi-select icon cards)
    learning_styles: List[str] = Field(..., min_length=1)
    # 12. Next 30-60 Day Growth Focus (Top 2-3 tags)
    growth_focus_tags: List[str] = Field(..., min_length=1, max_length=5)
    # 13. Additional Lead Insights
    lead_notes: str = Field(default="", max_length=3000)

    @field_validator("technical_skills_json")
    @classmethod
    def _validate_skills(cls, v: Dict[str, int]) -> Dict[str, int]:
        cleaned: Dict[str, int] = {}
        for skill, score in v.items():
            name = skill.strip()
            if not name:
                continue
            if not (1 <= int(score) <= 5):
                raise ValueError(f"Skill '{name}' score must be between 1 and 5")
            cleaned[name] = int(score)
        return cleaned

    @field_validator("learning_styles")
    @classmethod
    def _validate_styles(cls, v: List[str]) -> List[str]:
        invalid = [s for s in v if s not in VALID_LEARNING_STYLES]
        if invalid:
            raise ValueError(f"Invalid learning_styles: {invalid}")
        return list(dict.fromkeys(v))

    @field_validator("growth_focus_tags")
    @classmethod
    def _validate_tags(cls, v: List[str]) -> List[str]:
        cleaned = [t.strip() for t in v if t and t.strip()]
        if not cleaned:
            raise ValueError("Select at least one growth focus tag")
        return list(dict.fromkeys(cleaned))

    @model_validator(mode="after")
    def _validate_productivity_range(self):
        if self.productivity_target_pct < self.productivity_baseline_pct:
            raise ValueError("productivity_target_pct must be >= productivity_baseline_pct")
        return self


class Feedback15DaySubmission(BaseModel):
    """15-Day Delta Check-in submission."""

    productivity_baseline_pct: int = Field(..., ge=0, le=100)
    productivity_target_pct: int = Field(..., ge=0, le=100)
    proactiveness_score: int = Field(..., ge=1, le=5)
    communication_score: int = Field(..., ge=1, le=5)
    experience_tier: Literal["beginner", "intermediate", "advanced"]
    team_bonding_score: int = Field(..., ge=1, le=5)
    technical_skills_json: Dict[str, int] = Field(default_factory=dict)
    domain_knowledge_pct: int = Field(..., ge=0, le=100)
    bug_quality_score: int = Field(..., ge=1, le=5)
    time_reliability_score: int = Field(..., ge=1, le=5)
    adaptability_score: int = Field(..., ge=1, le=5)
    growth_focus_tags: Optional[List[str]] = None
    improvement_notes: str = Field(default="", max_length=2000)
    next_15d_focus: str = Field(default="", max_length=2000)


def _current_week_start(today: Optional[date] = None) -> date:
    d = today or date.today()
    return d - timedelta(days=d.weekday())


def snapshot_profile_scores(profile: MoieOnboardingProfile) -> Dict[str, Any]:
    return {
        "productivity_baseline_pct": profile.productivity_baseline_pct or 50,
        "productivity_target_pct": profile.productivity_target_pct or 75,
        "proactiveness_score": profile.proactiveness_score or 3,
        "communication_score": profile.communication_score or 3,
        "experience_tier": profile.experience_tier or "beginner",
        "team_bonding_score": profile.team_bonding_score or 3,
        "domain_knowledge_pct": profile.domain_knowledge_pct or 50,
        "bug_quality_score": profile.bug_quality_score or 3,
        "time_reliability_score": profile.time_reliability_score or 3,
        "adaptability_score": profile.adaptability_score or 3,
        "technical_skills_json": dict(profile.technical_skills_json or {}),
    }


def compute_score_deltas(
    before: Dict[str, Any],
    after: Dict[str, Any],
) -> Dict[str, Any]:
    """Compute scalar & per-skill radar deltas with up/same/down directions."""
    deltas: Dict[str, Any] = {}
    for key in SCALAR_SCORE_KEYS:
        b = int(before.get(key, 0) or 0)
        a = int(after.get(key, 0) or 0)
        diff = a - b
        deltas[key] = {
            "before": b,
            "after": a,
            "delta": diff,
            "direction": "up" if diff > 0 else ("down" if diff < 0 else "same"),
        }

    before_skills = before.get("technical_skills_json") or {}
    after_skills = after.get("technical_skills_json") or {}
    skill_deltas: Dict[str, Any] = {}
    for skill in sorted(set(before_skills.keys()) | set(after_skills.keys())):
        b = int(before_skills.get(skill, 0) or 0)
        a = int(after_skills.get(skill, b) or 0)
        diff = a - b
        skill_deltas[skill] = {
            "before": b,
            "after": a,
            "delta": diff,
            "direction": "up" if diff > 0 else ("down" if diff < 0 else "same"),
        }
    deltas["technical_skills_json"] = skill_deltas
    return deltas


def sync_roster_from_coe_hub(
    db: Session,
    roster_override: Optional[Dict[str, Any]] = None,
    bearer_token: Optional[str] = None,
    allow_archive: bool = True,
) -> Dict[str, Any]:
    """Sync active projects & teammates from COE Hub into `moie_project_sync` and `moie_onboarding_profiles`."""
    roster = (
        roster_override
        if roster_override is not None
        else coe_hub_client.get_roster(bearer_token=bearer_token)
    )
    now = datetime.now(timezone.utc)
    synced_projects = 0
    new_pending_profiles = 0
    archived_profiles = 0

    for proj in roster.get("projects", []):
        coe_project_id = UUID(str(proj["project_id"]))
        primary_lead = proj.get("primary_lead") or {}
        primary_lead_id = UUID(str(primary_lead["id"])) if primary_lead.get("id") else None
        secondary_lead_ids = [
            str(sl["id"]) for sl in (proj.get("secondary_leads") or []) if sl.get("id")
        ]

        # Manager-ready extraction (automatically handles upcoming COE Hub manager fields)
        raw_mgr = proj.get("manager") or proj.get("primary_manager") or {}
        incoming_manager_id = (
            UUID(str(raw_mgr["id"]))
            if isinstance(raw_mgr, dict) and raw_mgr.get("id")
            else (UUID(str(proj["manager_id"])) if proj.get("manager_id") else None)
        )
        incoming_sec_mgr_ids = [
            str(sm["id"]) if isinstance(sm, dict) else str(sm)
            for sm in (proj.get("secondary_managers") or proj.get("secondary_manager_ids") or [])
            if (isinstance(sm, dict) and sm.get("id")) or (isinstance(sm, str) and sm)
        ]

        project_skills = proj.get("project_skills") or []

        sync_row = (
            db.query(MoieProjectSync)
            .filter(MoieProjectSync.coe_project_id == coe_project_id)
            .first()
        )
        if not sync_row:
            sync_row = MoieProjectSync(
                coe_project_id=coe_project_id,
                name=proj["name"],
                code=proj["code"],
                primary_lead_id=primary_lead_id,
                secondary_lead_ids=secondary_lead_ids,
                manager_id=incoming_manager_id,
                secondary_manager_ids=incoming_sec_mgr_ids,
                project_skills=project_skills,
                timezone=proj.get("timezone", "Asia/Kolkata"),
                status=proj.get("status", "active"),
                last_synced_at=now,
            )
            db.add(sync_row)
        else:
            sync_row.name = proj["name"]
            sync_row.code = proj["code"]
            sync_row.primary_lead_id = primary_lead_id
            sync_row.secondary_lead_ids = secondary_lead_ids
            # Preserve MOiE-assigned manager if COE Hub hasn't started sending manager fields yet
            if incoming_manager_id is not None:
                sync_row.manager_id = incoming_manager_id
            if incoming_sec_mgr_ids:
                sync_row.secondary_manager_ids = incoming_sec_mgr_ids
            sync_row.project_skills = project_skills
            sync_row.timezone = proj.get("timezone", "Asia/Kolkata")
            sync_row.status = proj.get("status", "active")
            sync_row.last_synced_at = now
        synced_projects += 1

        effective_manager_id = sync_row.manager_id
        effective_sec_mgrs = list(sync_row.secondary_manager_ids or [])

        active_tester_ids: set[UUID] = set()
        default_skill_map = {
            str(s["name"]): 2 for s in project_skills if isinstance(s, dict) and s.get("name")
        }

        for tester in proj.get("testers") or []:
            tester_id = UUID(str(tester["id"]))
            active_tester_ids.add(tester_id)
            profile = (
                db.query(MoieOnboardingProfile)
                .filter(
                    MoieOnboardingProfile.tester_id == tester_id,
                    MoieOnboardingProfile.coe_project_id == coe_project_id,
                )
                .first()
            )
            if not profile:
                # Seed initial radar from COE Hub project skills
                seeded_skills = dict(default_skill_map)
                try:
                    ctx = coe_hub_client.get_user_context(
                        tester_id, days=14, project_id=coe_project_id, bearer_token=bearer_token
                    )
                    for mark in ctx.get("skills", {}).get("marks", []):
                        sname = mark.get("skill_name")
                        if sname:
                            seeded_skills[sname] = max(1, min(5, int(mark.get("level", 2))))
                except Exception:
                    pass

                profile = MoieOnboardingProfile(
                    tester_id=tester_id,
                    coe_project_id=coe_project_id,
                    subject_role="tester",
                    status="pending_onboarding",
                    technical_skills_json=seeded_skills,
                )
                db.add(profile)
                new_pending_profiles += 1

                if primary_lead_id:
                    coe_hub_client.push_notification(
                        {
                            "user_id": str(primary_lead_id),
                            "type": "moie_onboarding_required",
                            "title": f"Onboard {tester.get('name', 'Teammate')} to MOiE",
                            "body": f"{tester.get('name', 'A tester')} was synced from {proj['name']}. Complete the 13-dimension onboarding profile to unlock their Career Agent.",
                            "priority": "NORMAL",
                            "project_id": str(coe_project_id),
                            "idempotency_key": f"moie-onboard-req-{coe_project_id}-{tester_id}",
                            "metadata_": {
                                "source": "moie_platform",
                                "deep_link": f"/teams?onboard={tester_id}",
                            },
                        }
                    )
            elif profile.status == "archived":
                profile.status = "pending_onboarding"
                profile.updated_at = now

        # Manager -> Lead hierarchy: if this project has a Manager, ensure managed Project Leads
        # have a `subject_role='project_lead'` onboarding profile managed by the Manager!
        active_lead_ids: set[UUID] = set()
        if effective_manager_id or effective_sec_mgrs:
            lead_entries: List[tuple[UUID, str]] = []
            explicit_managed_leads = proj.get("managed_leads")
            if isinstance(explicit_managed_leads, list) and explicit_managed_leads:
                # Exact reporting-line leads from COE Hub `/api/manager/leads` or `/api/manager/managers`
                for ml in explicit_managed_leads:
                    if isinstance(ml, dict) and ml.get("id"):
                        ml_uuid = UUID(str(ml["id"]))
                        if all(x[0] != ml_uuid for x in lead_entries):
                            lead_entries.append((ml_uuid, ml.get("name") or "Project Lead"))
            else:
                # Fallback when manager is attached directly at the project level without explicit lead list
                if primary_lead_id:
                    lead_entries.append((primary_lead_id, primary_lead.get("name") or "Project Lead"))
                for sl in proj.get("secondary_leads") or []:
                    if sl.get("id"):
                        sl_uuid = UUID(str(sl["id"]))
                        if all(x[0] != sl_uuid for x in lead_entries):
                            lead_entries.append((sl_uuid, sl.get("name") or "Project Lead"))

            lead_default_skills = dict(default_skill_map) or {
                "Team Upskilling & Coaching": 3,
                "Review Turnaround SLA": 3,
                "Delegation & Sprint Planning": 3,
                "Quality Governance": 3,
            }
            notify_mgr_id = str(effective_manager_id or effective_sec_mgrs[0])

            for lead_uuid, lead_name in lead_entries:
                active_lead_ids.add(lead_uuid)
                lead_profile = (
                    db.query(MoieOnboardingProfile)
                    .filter(
                        MoieOnboardingProfile.tester_id == lead_uuid,
                        MoieOnboardingProfile.coe_project_id == coe_project_id,
                    )
                    .first()
                )
                if not lead_profile:
                    lead_profile = MoieOnboardingProfile(
                        tester_id=lead_uuid,
                        coe_project_id=coe_project_id,
                        subject_role="project_lead",
                        status="pending_onboarding",
                        technical_skills_json=lead_default_skills,
                    )
                    db.add(lead_profile)
                    new_pending_profiles += 1

                    coe_hub_client.push_notification(
                        {
                            "user_id": notify_mgr_id,
                            "type": "moie_onboarding_required",
                            "title": f"Onboard Lead {lead_name} to MOiE",
                            "body": f"Project Lead {lead_name} was synced from {proj['name']}. Complete their 13-dimension baseline to unlock their Leadership Career Space.",
                            "priority": "NORMAL",
                            "project_id": str(coe_project_id),
                            "idempotency_key": f"moie-lead-onboard-req-{coe_project_id}-{lead_uuid}",
                            "metadata_": {
                                "source": "moie_platform",
                                "deep_link": f"/teams?onboard={lead_uuid}",
                            },
                        }
                    )
                else:
                    if lead_profile.subject_role != "project_lead":
                        lead_profile.subject_role = "project_lead"
                    if lead_profile.status == "archived":
                        lead_profile.status = "pending_onboarding"
                        lead_profile.updated_at = now

        # Archive testers/leads removed from project (or closed project) — only when syncing with
        # full Manager/Lead/Admin/Service visibility, never from a partial Tester-scoped token.
        if allow_archive:
            existing_profiles = (
                db.query(MoieOnboardingProfile)
                .filter(MoieOnboardingProfile.coe_project_id == coe_project_id)
                .all()
            )
            for existing in existing_profiles:
                if existing.subject_role == "project_lead":
                    removed = bool(active_lead_ids and existing.tester_id not in active_lead_ids)
                else:
                    removed = bool(active_tester_ids and existing.tester_id not in active_tester_ids)
                if proj.get("status") == "closed" or removed:
                    if existing.status != "archived":
                        existing.status = "archived"
                        existing.updated_at = now
                        archived_profiles += 1

    db.commit()
    return {
        "synced_projects": synced_projects,
        "new_pending_profiles": new_pending_profiles,
        "archived_profiles": archived_profiles,
        "source": roster.get("source", "unknown"),
    }


def _seed_initial_growth_plan(
    db: Session,
    profile: MoieOnboardingProfile,
    coe_context: Dict[str, Any],
) -> Dict[str, Any]:
    """Generate Top 3 Career Skill Tracks, initial career goal/practice tasks, iTransform courses, and baseline digest."""
    tier_label = (profile.experience_tier or "beginner").capitalize()

    # Determine Top 3 tracks: growth focus tags first, then lowest-scored technical skills
    focus_candidates = list(profile.growth_focus_tags or [])
    sorted_skills = sorted(
        (profile.technical_skills_json or {}).items(),
        key=lambda kv: (kv[1], kv[0]),
    )
    for skill_name, _ in sorted_skills:
        if skill_name not in focus_candidates:
            focus_candidates.append(skill_name)
    top_tracks = focus_candidates[:3] or ["API Testing", "Playwright Automation", "Bug Root-Cause Analysis"]

    created_tracks: List[MoieSkillTrack] = []
    for idx, track_name in enumerate(top_tracks):
        existing = (
            db.query(MoieSkillTrack)
            .filter(
                MoieSkillTrack.user_id == profile.tester_id,
                MoieSkillTrack.coe_project_id == profile.coe_project_id,
                MoieSkillTrack.scope == "career",
                MoieSkillTrack.track_name == track_name,
            )
            .first()
        )
        skill_score = (profile.technical_skills_json or {}).get(track_name, 2)
        base_pct = min(85, max(10, int(skill_score) * 15))
        lessons_total = 12 + idx * 4
        lessons_done = int(round((base_pct / 100.0) * lessons_total))
        if not existing:
            track = MoieSkillTrack(
                user_id=profile.tester_id,
                coe_project_id=profile.coe_project_id,
                scope="career",
                track_name=track_name,
                level_label=tier_label,
                lessons_total=lessons_total,
                lessons_done=lessons_done,
                progress_pct=base_pct,
                xp_points=skill_score * 50,
            )
            db.add(track)
            created_tracks.append(track)
        else:
            existing.level_label = tier_label
            existing.updated_at = datetime.now(timezone.utc)
            created_tracks.append(existing)

    # Create primary 30-60 day career goal if not present
    goal_title = f"30-60 Day Focus: {', '.join(top_tracks[:2])}"
    existing_goal = (
        db.query(MoieGoal)
        .filter(
            MoieGoal.user_id == profile.tester_id,
            MoieGoal.coe_project_id == profile.coe_project_id,
            MoieGoal.scope == "career",
            MoieGoal.created_by == "moie_agent",
        )
        .first()
    )
    if not existing_goal:
        goal = MoieGoal(
            user_id=profile.tester_id,
            coe_project_id=profile.coe_project_id,
            scope="career",
            title=goal_title,
            category="Career Roadmap",
            progress_pct=15,
            target_date=date.today() + timedelta(days=45),
            status="active",
            created_by="moie_agent",
        )
        db.add(goal)
        db.flush()
    else:
        goal = existing_goal
        goal.title = goal_title

    # Seed first-week agent-suggested career practice tasks
    existing_practice = (
        db.query(MoiePersonalTask)
        .filter(
            MoiePersonalTask.user_id == profile.tester_id,
            MoiePersonalTask.scope == "career_practice",
            MoiePersonalTask.source == "agent_suggested",
        )
        .count()
    )
    if existing_practice == 0:
        starter_tasks = [
            f"Complete baseline gap review for {top_tracks[0]}",
            f"Apply one stretch checklist item from {top_tracks[min(1, len(top_tracks) - 1)]} on this week's COE Hub task",
            "Write a crisp outcome + blocker summary in today's DSR",
        ]
        for idx, t in enumerate(starter_tasks):
            db.add(
                MoiePersonalTask(
                    user_id=profile.tester_id,
                    goal_id=goal.id,
                    scope="career_practice",
                    title=t,
                    category="Career Stretch",
                    source="agent_suggested",
                    is_completed=False,
                    due_date=date.today() + timedelta(days=idx + 2),
                )
            )

    # Match & recommend iTransform courses/labs/assignments
    enrollments = recommend_courses_for_profile(db, profile, coe_context=coe_context, limit=3)

    # Upsert initial weekly digest (career-only Professional Progress Memory for Lead Teams tab)
    week_start = _current_week_start()
    digest = (
        db.query(MoieWeeklyDigest)
        .filter(
            MoieWeeklyDigest.user_id == profile.tester_id,
            MoieWeeklyDigest.coe_project_id == profile.coe_project_id,
            MoieWeeklyDigest.week_start == week_start,
        )
        .first()
    )
    tasks_summary = coe_context.get("tasks", {}).get("summary", {})
    dsrs_summary = coe_context.get("dsrs", {})
    bugs_summary = coe_context.get("bugs", {})
    work_metrics = {
        "tasks_total": tasks_summary.get("total", 0),
        "tasks_submitted": tasks_summary.get("submitted", 0),
        "tasks_in_progress": tasks_summary.get("in_progress", 0),
        "dsr_streak_days": dsrs_summary.get("streak_days", 0),
        "bugs_reported": bugs_summary.get("total_reported", 0),
        "productivity_baseline_pct": profile.productivity_baseline_pct,
        "productivity_target_pct": profile.productivity_target_pct,
    }
    itransform_metrics = {
        "recommended_count": len(enrollments),
        "in_progress_count": sum(1 for e in enrollments if e.status == "in_progress"),
        "completed_count": sum(1 for e in enrollments if e.status == "completed"),
    }
    tester_name = coe_context.get("user", {}).get("name", "Teammate")
    summary_text = (
        f"{tester_name} has been onboarded to MOiE Career Mentor ({tier_label} tier). "
        f"Current productivity baseline is {profile.productivity_baseline_pct}% with a target boost to "
        f"{profile.productivity_target_pct}%. Active 30-60 day focus: {', '.join(top_tracks)}."
    )
    if not digest:
        digest = MoieWeeklyDigest(
            user_id=profile.tester_id,
            coe_project_id=profile.coe_project_id,
            week_start=week_start,
            work_metrics=work_metrics,
            itransform_metrics=itransform_metrics,
            career_summary=summary_text,
            learned_highlights=[f"Baseline strength in {k}" for k, v in (profile.technical_skills_json or {}).items() if v >= 4][:3],
            improvement_areas=[f"Close skill gap in {k} (level {v}/5)" for k, v in sorted_skills if v <= 2][:3],
            next_suggestions=[f"Launch iTransform: {e.catalog_item.title}" for e in enrollments if e.catalog_item][:3],
        )
        db.add(digest)
    else:
        digest.work_metrics = work_metrics
        digest.itransform_metrics = itransform_metrics
        digest.career_summary = summary_text
        digest.generated_at = datetime.now(timezone.utc)

    db.commit()
    adapter = get_itransform_adapter()
    return {
        "top_tracks": [t.track_name for t in created_tracks],
        "recommended_courses": [
            {
                "enrollment_id": str(e.id),
                "title": e.catalog_item.title if e.catalog_item else "",
                "course_type": e.catalog_item.course_type if e.catalog_item else "course",
                "level": e.catalog_item.level if e.catalog_item else "beginner",
                "launch_url": adapter.build_launch_url(e.catalog_item, e.id) if e.catalog_item else "",
            }
            for e in enrollments
        ],
    }


def submit_onboarding_profile(
    db: Session,
    profile: MoieOnboardingProfile,
    lead_user: AuthenticatedUser,
    payload: OnboardingSubmission,
) -> Dict[str, Any]:
    """Save 13-dimension baseline, unlock Tester's Career Agent, generate roadmap & schedule 15-day loop."""
    now = datetime.now(timezone.utc)
    due_15d = date.today() + timedelta(days=15)

    profile.onboarded_by_lead_id = lead_user.id
    profile.status = "active"
    profile.productivity_baseline_pct = payload.productivity_baseline_pct
    profile.productivity_target_pct = payload.productivity_target_pct
    profile.proactiveness_score = payload.proactiveness_score
    profile.communication_score = payload.communication_score
    profile.experience_tier = payload.experience_tier
    profile.team_bonding_score = payload.team_bonding_score
    profile.technical_skills_json = payload.technical_skills_json
    profile.domain_knowledge_pct = payload.domain_knowledge_pct
    profile.bug_quality_score = payload.bug_quality_score
    profile.time_reliability_score = payload.time_reliability_score
    profile.adaptability_score = payload.adaptability_score
    profile.learning_styles = payload.learning_styles
    profile.growth_focus_tags = payload.growth_focus_tags
    profile.lead_notes = payload.lead_notes.strip()
    profile.initialized_at = profile.initialized_at or now
    profile.next_feedback_due_date = due_15d
    profile.updated_at = now

    # Schedule Cycle 1 15-Day Lead Feedback row if none exists
    cycle1 = (
        db.query(MoieLeadFeedbackCycle)
        .filter(
            MoieLeadFeedbackCycle.onboarding_profile_id == profile.id,
            MoieLeadFeedbackCycle.cycle_number == 1,
        )
        .first()
    )
    if not cycle1:
        db.add(
            MoieLeadFeedbackCycle(
                onboarding_profile_id=profile.id,
                cycle_number=1,
                status="pending",
                due_date=due_15d,
                updated_scores_json=snapshot_profile_scores(profile),
                delta_scores_json={},
            )
        )

    db.commit()
    db.refresh(profile)

    coe_context = coe_hub_client.get_user_context(
        profile.tester_id,
        days=14,
        project_id=profile.coe_project_id,
    )
    plan = _seed_initial_growth_plan(db, profile, coe_context)

    coe_hub_client.push_notification(
        {
            "user_id": str(profile.tester_id),
            "type": "moie_agent_initialized",
            "title": "Your MOiE Career Mentor is Ready!",
            "body": f"{lead_user.name} completed your onboarding profile. Your Career Dashboard, Top 3 Growth Tracks, and iTransform recommendations are now unlocked.",
            "priority": "HIGH",
            "project_id": str(profile.coe_project_id),
            "idempotency_key": f"moie-agent-init-{profile.id}",
            "metadata_": {
                "source": "moie_platform",
                "deep_link": "/career",
            },
        }
    )

    return {
        "profile": serialize_onboarding_profile(profile),
        "initialization": plan,
    }


def submit_15day_feedback(
    db: Session,
    profile: MoieOnboardingProfile,
    lead_user: AuthenticatedUser,
    payload: Feedback15DaySubmission,
) -> Dict[str, Any]:
    """Record a 15-day delta check-in, recalibrate tracks/courses, and schedule the next cycle."""
    now = datetime.now(timezone.utc)
    before_scores = snapshot_profile_scores(profile)
    after_scores = {
        "productivity_baseline_pct": payload.productivity_baseline_pct,
        "productivity_target_pct": payload.productivity_target_pct,
        "proactiveness_score": payload.proactiveness_score,
        "communication_score": payload.communication_score,
        "experience_tier": payload.experience_tier,
        "team_bonding_score": payload.team_bonding_score,
        "domain_knowledge_pct": payload.domain_knowledge_pct,
        "bug_quality_score": payload.bug_quality_score,
        "time_reliability_score": payload.time_reliability_score,
        "adaptability_score": payload.adaptability_score,
        "technical_skills_json": payload.technical_skills_json or before_scores["technical_skills_json"],
    }
    deltas = compute_score_deltas(before_scores, after_scores)

    # Find pending cycle or allocate next cycle_number
    pending_cycle = (
        db.query(MoieLeadFeedbackCycle)
        .filter(
            MoieLeadFeedbackCycle.onboarding_profile_id == profile.id,
            MoieLeadFeedbackCycle.status.in_(("pending", "overdue")),
        )
        .order_by(MoieLeadFeedbackCycle.cycle_number.asc())
        .first()
    )
    if pending_cycle:
        cycle = pending_cycle
    else:
        last_cycle = (
            db.query(MoieLeadFeedbackCycle)
            .filter(MoieLeadFeedbackCycle.onboarding_profile_id == profile.id)
            .order_by(MoieLeadFeedbackCycle.cycle_number.desc())
            .first()
        )
        next_num = (last_cycle.cycle_number + 1) if last_cycle else 1
        cycle = MoieLeadFeedbackCycle(
            onboarding_profile_id=profile.id,
            cycle_number=next_num,
            due_date=date.today(),
        )
        db.add(cycle)

    cycle.submitted_by_lead_id = lead_user.id
    cycle.status = "submitted"
    cycle.updated_scores_json = after_scores
    cycle.delta_scores_json = deltas
    cycle.improvement_notes = payload.improvement_notes.strip()
    cycle.next_15d_focus = payload.next_15d_focus.strip()
    cycle.submitted_at = now

    # Apply updated scores to profile and schedule next 15-day due date
    next_due = date.today() + timedelta(days=15)
    profile.productivity_baseline_pct = payload.productivity_baseline_pct
    profile.productivity_target_pct = payload.productivity_target_pct
    profile.proactiveness_score = payload.proactiveness_score
    profile.communication_score = payload.communication_score
    profile.experience_tier = payload.experience_tier
    profile.team_bonding_score = payload.team_bonding_score
    profile.domain_knowledge_pct = payload.domain_knowledge_pct
    profile.bug_quality_score = payload.bug_quality_score
    profile.time_reliability_score = payload.time_reliability_score
    profile.adaptability_score = payload.adaptability_score
    profile.technical_skills_json = after_scores["technical_skills_json"]
    if payload.growth_focus_tags:
        profile.growth_focus_tags = payload.growth_focus_tags
    profile.next_feedback_due_date = next_due
    profile.updated_at = now

    # Queue next pending cycle
    next_cycle_num = cycle.cycle_number + 1
    db.add(
        MoieLeadFeedbackCycle(
            onboarding_profile_id=profile.id,
            cycle_number=next_cycle_num,
            status="pending",
            due_date=next_due,
            updated_scores_json=after_scores,
            delta_scores_json={},
        )
    )
    db.commit()
    db.refresh(profile)
    db.refresh(cycle)

    coe_context = coe_hub_client.get_user_context(
        profile.tester_id,
        days=15,
        project_id=profile.coe_project_id,
    )
    recalibration = _seed_initial_growth_plan(db, profile, coe_context)

    coe_hub_client.push_notification(
        {
            "user_id": str(profile.tester_id),
            "type": "moie_growth_nudge",
            "title": "15-Day Growth Plan Refreshed!",
            "body": f"{lead_user.name} shared your 15-day pulse feedback. Check your updated skill radar and next recommended iTransform courses.",
            "priority": "NORMAL",
            "project_id": str(profile.coe_project_id),
            "idempotency_key": f"moie-15d-recal-{profile.id}-c{cycle.cycle_number}",
            "metadata_": {"source": "moie_platform", "deep_link": "/career"},
        }
    )

    return {
        "cycle_number": cycle.cycle_number,
        "deltas": deltas,
        "next_feedback_due_date": next_due.isoformat(),
        "profile": serialize_onboarding_profile(profile),
        "recalibration": recalibration,
    }


def assign_project_manager(
    db: Session,
    coe_project_id: UUID,
    manager_id: UUID,
    secondary_manager_ids: Optional[List[UUID]] = None,
) -> Dict[str, Any]:
    """Assign a Manager to a synced project (usable immediately before COE Hub exposes manager_id).

    Automatically creates `pending_onboarding` profiles (`subject_role='project_lead'`) for the
    project's Primary & Secondary Leads so the Manager can onboard them and gate their Career Space.
    """
    project = (
        db.query(MoieProjectSync)
        .filter(MoieProjectSync.coe_project_id == coe_project_id)
        .first()
    )
    if not project:
        raise ValueError("Synced project not found")

    project.manager_id = manager_id
    if secondary_manager_ids is not None:
        project.secondary_manager_ids = [str(x) for x in secondary_manager_ids]
    project.last_synced_at = datetime.now(timezone.utc)

    lead_ids: List[UUID] = []
    if project.primary_lead_id:
        lead_ids.append(project.primary_lead_id)
    for sl_str in project.secondary_lead_ids or []:
        try:
            sl_u = UUID(str(sl_str))
            if sl_u not in lead_ids:
                lead_ids.append(sl_u)
        except ValueError:
            pass

    default_skills = {
        str(s["name"]): 2 for s in (project.project_skills or []) if isinstance(s, dict) and s.get("name")
    } or {
        "Team Upskilling & Coaching": 3,
        "Review Turnaround SLA": 3,
        "Delegation & Sprint Planning": 3,
    }

    created_lead_profiles: List[str] = []
    for lid in lead_ids:
        existing = (
            db.query(MoieOnboardingProfile)
            .filter(
                MoieOnboardingProfile.tester_id == lid,
                MoieOnboardingProfile.coe_project_id == coe_project_id,
            )
            .first()
        )
        if not existing:
            db.add(
                MoieOnboardingProfile(
                    tester_id=lid,
                    coe_project_id=coe_project_id,
                    subject_role="project_lead",
                    status="pending_onboarding",
                    technical_skills_json=default_skills,
                )
            )
            created_lead_profiles.append(str(lid))
        else:
            existing.subject_role = "project_lead"

    db.commit()
    return {
        "coe_project_id": str(coe_project_id),
        "manager_id": str(manager_id),
        "secondary_manager_ids": list(project.secondary_manager_ids or []),
        "leads_linked": [str(x) for x in lead_ids],
        "new_lead_profiles_created": len(created_lead_profiles),
    }


def serialize_onboarding_profile(profile: MoieOnboardingProfile) -> Dict[str, Any]:
    return {
        "id": str(profile.id),
        "tester_id": str(profile.tester_id),
        "coe_project_id": str(profile.coe_project_id),
        "onboarded_by_lead_id": str(profile.onboarded_by_lead_id) if profile.onboarded_by_lead_id else None,
        "subject_role": profile.subject_role or "tester",
        "status": profile.status,
        "productivity_baseline_pct": profile.productivity_baseline_pct,
        "productivity_target_pct": profile.productivity_target_pct,
        "proactiveness_score": profile.proactiveness_score,
        "communication_score": profile.communication_score,
        "experience_tier": profile.experience_tier,
        "team_bonding_score": profile.team_bonding_score,
        "domain_knowledge_pct": profile.domain_knowledge_pct,
        "bug_quality_score": profile.bug_quality_score,
        "time_reliability_score": profile.time_reliability_score,
        "adaptability_score": profile.adaptability_score,
        "technical_skills_json": profile.technical_skills_json or {},
        "learning_styles": profile.learning_styles or [],
        "growth_focus_tags": profile.growth_focus_tags or [],
        "lead_notes": profile.lead_notes or "",
        "initialized_at": profile.initialized_at.isoformat() if profile.initialized_at else None,
        "next_feedback_due_date": (
            profile.next_feedback_due_date.isoformat() if profile.next_feedback_due_date else None
        ),
        "updated_at": profile.updated_at.isoformat() if profile.updated_at else None,
    }
