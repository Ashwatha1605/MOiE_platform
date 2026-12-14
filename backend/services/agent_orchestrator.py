"""AI Mentoring Agent Orchestrator (Section 11):
- TesterCareerMentor  (scope = 'career')
- PersonalGrowthCoach (scope = 'personal' — strictly isolated)
- LeadTeamsAdvisor    (scope = 'lead_team_query' — ZERO personal data)

Features:
- Real-time Ollama token streaming (ChatGPT-like live typing) via `stream_mentor_reply`
- Rich natural-language COE Hub telemetry injection for Career & Lead modes
- Smart goal & task extraction: automatically creates Personal/Career Goals & Tasks
  when the user asks ("create a goal...", "add to my checklist...") and attaches
  tailored 1-click action chips otherwise.
"""

from __future__ import annotations

import json
import os
import re
from datetime import date, timedelta
from typing import Any, Dict, Generator, List, Optional, Tuple
from uuid import UUID

import httpx
from sqlalchemy.orm import Session

from backend.auth import AuthenticatedUser
from backend.config import get_settings
from backend.models.chat import MoieMessage, MoieThread
from backend.models.growth import MoieGoal, MoiePersonalTask, MoieSkillTrack, MoieWeeklyDigest
from backend.models.itransform import MoieITransformEnrollment
from backend.models.onboarding import MoieOnboardingProfile
from backend.services.coe_hub_client import coe_hub_client
from backend.services.onboarding_service import serialize_onboarding_profile
from backend.services.personal_planner import get_personal_blueprint


def _ollama_disabled() -> bool:
    if os.environ.get("MOIE_DISABLE_OLLAMA", "").lower() in ("1", "true", "yes"):
        return True
    settings = get_settings()
    if settings.COE_HUB_MODE == "mock" and os.environ.get("PYTEST_CURRENT_TEST"):
        return True
    return False


# ── Context Builders (Strict Privacy Wall Enforced) ───────────────────────

def _build_career_context(
    db: Session,
    user: AuthenticatedUser,
    coe_project_id: Optional[UUID] = None,
) -> Dict[str, Any]:
    q = db.query(MoieOnboardingProfile).filter(MoieOnboardingProfile.tester_id == user.id)
    if coe_project_id:
        q = q.filter(MoieOnboardingProfile.coe_project_id == coe_project_id)
        profile = q.order_by(MoieOnboardingProfile.updated_at.desc()).first()
    else:
        profile = (
            q.filter(MoieOnboardingProfile.status == "active")
            .order_by(MoieOnboardingProfile.updated_at.desc())
            .first()
        )
        if not profile:
            profile = q.order_by(MoieOnboardingProfile.updated_at.desc()).first()

    coe_ctx = coe_hub_client.get_user_context(
        user.id, days=14, project_id=profile.coe_project_id if profile else coe_project_id
    )
    enrollments = (
        db.query(MoieITransformEnrollment)
        .filter(MoieITransformEnrollment.user_id == user.id)
        .all()
    )
    tracks = (
        db.query(MoieSkillTrack)
        .filter(MoieSkillTrack.user_id == user.id, MoieSkillTrack.scope == "career")
        .all()
    )
    career_goals = (
        db.query(MoieGoal)
        .filter(MoieGoal.user_id == user.id, MoieGoal.scope == "career")
        .all()
    )
    latest_cycle = (
        profile.feedback_cycles[-1] if profile and profile.feedback_cycles else None
    )

    return {
        "scope": "career",
        "user": {"name": user.name, "role": user.role},
        "coe_project_id": str(profile.coe_project_id) if profile else (str(coe_project_id) if coe_project_id else None),
        "onboarding_profile": serialize_onboarding_profile(profile) if profile else None,
        "latest_15d_deltas": latest_cycle.delta_scores_json if latest_cycle else {},
        "coe_hub_14d": coe_ctx,
        "career_tracks": [
            {"track_name": t.track_name, "progress_pct": t.progress_pct, "level": t.level_label}
            for t in tracks
        ],
        "career_goals": [
            {"title": g.title, "progress_pct": g.progress_pct, "status": g.status}
            for g in career_goals
        ],
        "itransform_enrollments": [
            {
                "enrollment_id": str(e.id),
                "title": e.catalog_item.title if e.catalog_item else "",
                "status": e.status,
                "progress_pct": e.progress_pct,
                "course_type": e.catalog_item.course_type if e.catalog_item else "course",
            }
            for e in enrollments
        ],
    }


def _build_personal_context(db: Session, user: AuthenticatedUser) -> Dict[str, Any]:
    """Strictly Personal scope — ZERO COE Hub work telemetry or career data."""
    goals = (
        db.query(MoieGoal)
        .filter(MoieGoal.user_id == user.id, MoieGoal.scope == "personal")
        .all()
    )
    tasks = (
        db.query(MoiePersonalTask)
        .filter(MoiePersonalTask.user_id == user.id, MoiePersonalTask.scope == "personal")
        .all()
    )
    tracks = (
        db.query(MoieSkillTrack)
        .filter(MoieSkillTrack.user_id == user.id, MoieSkillTrack.scope == "personal")
        .all()
    )
    return {
        "scope": "personal",
        "user": {"name": user.name},
        "personal_goals": [
            {"title": g.title, "category": g.category, "progress_pct": g.progress_pct, "status": g.status}
            for g in goals
        ],
        "personal_tasks": [
            {"title": t.title, "category": t.category, "is_completed": t.is_completed}
            for t in tasks
        ],
        "personal_tracks": [
            {"track_name": tr.track_name, "progress_pct": tr.progress_pct}
            for tr in tracks
        ],
    }


def _build_lead_team_context(
    db: Session,
    teammate_id: UUID,
    coe_project_id: Optional[UUID] = None,
) -> Dict[str, Any]:
    """Strictly Career + COE Hub + Digests — ZERO personal data ever queried."""
    q = db.query(MoieOnboardingProfile).filter(MoieOnboardingProfile.tester_id == teammate_id)
    if coe_project_id:
        q = q.filter(MoieOnboardingProfile.coe_project_id == coe_project_id)
    profile = q.order_by(MoieOnboardingProfile.updated_at.desc()).first()

    proj_id = profile.coe_project_id if profile else coe_project_id
    coe_ctx = coe_hub_client.get_user_context(teammate_id, days=14, project_id=proj_id)

    digests = (
        db.query(MoieWeeklyDigest)
        .filter(MoieWeeklyDigest.user_id == teammate_id)
        .order_by(MoieWeeklyDigest.week_start.desc())
        .limit(3)
        .all()
    )
    enrollments = (
        db.query(MoieITransformEnrollment)
        .filter(MoieITransformEnrollment.user_id == teammate_id)
        .all()
    )
    career_tracks = (
        db.query(MoieSkillTrack)
        .filter(MoieSkillTrack.user_id == teammate_id, MoieSkillTrack.scope == "career")
        .all()
    )

    return {
        "scope": "lead_team_query",
        "teammate": coe_ctx.get("user", {"id": str(teammate_id)}),
        "onboarding_profile": serialize_onboarding_profile(profile) if profile else None,
        "feedback_history": [
            {
                "cycle_number": c.cycle_number,
                "status": c.status,
                "improvement_notes": c.improvement_notes,
                "next_15d_focus": c.next_15d_focus,
            }
            for c in (profile.feedback_cycles if profile else [])
        ],
        "weekly_digests": [
            {
                "week_start": d.week_start.isoformat(),
                "career_summary": d.career_summary,
                "learned_highlights": d.learned_highlights,
                "improvement_areas": d.improvement_areas,
            }
            for d in digests
        ],
        "career_tracks": [
            {"track_name": t.track_name, "progress_pct": t.progress_pct}
            for t in career_tracks
        ],
        "itransform_enrollments": [
            {
                "title": e.catalog_item.title if e.catalog_item else "",
                "status": e.status,
                "progress_pct": e.progress_pct,
            }
            for e in enrollments
        ],
        "coe_hub_14d": coe_ctx,
    }


# ── Compact Human-Readable Prompt Formatting (Fast + High-Quality for 1B-8B LLMs) ──

def _format_coe_hub_brief(coe: Dict[str, Any], profile: Optional[Dict[str, Any]], courses: List[Dict[str, Any]]) -> str:
    tasks = coe.get("tasks", {})
    tsum = tasks.get("summary", {})
    task_lines = []
    for t in (tasks.get("items") or [])[:5]:
        summary = str(t.get("change_summary") or "").strip()
        status = str(t.get("status") or "pending").replace("_", " ")
        growth = str(t.get("growth_note") or "").strip()
        line = f"  - {summary} [{status}]"
        if growth:
            line += f" — growth focus: {growth}"
        task_lines.append(line)

    dsrs = coe.get("dsrs", {})
    dsr_recent = (dsrs.get("recent") or [])[:2]
    dsr_lines = [
        f"  - {d.get('report_date')}: {d.get('tasks_accomplished', '')[:110]}"
        + (f" (blocker: {d.get('blockers')})" if d.get("blockers") else "")
        for d in dsr_recent
    ]
    bugs = coe.get("bugs", {})
    ts = coe.get("testsmith", {})
    blockers = [b.get("blocker_details") for b in (coe.get("checkpoints", {}).get("recent_blockers") or [])[:3] if b.get("blocker_details")]
    skills_map = (profile or {}).get("technical_skills_json") or {}
    skill_gaps = [f"{k} ({v}/5)" for k, v in skills_map.items() if isinstance(v, (int, float)) and v <= 2]
    focus_tags = (profile or {}).get("growth_focus_tags") or []
    lead_notes = (profile or {}).get("lead_notes") or ""
    course_lines = [f"  - {c['title']} ({c['progress_pct']}% done)" for c in courses[:3]]

    parts = [
        f"Work Summary (last 14 days): {tsum.get('submitted', 0)} of {tsum.get('total', 0)} tasks completed, {tsum.get('in_progress', 0)} in progress, {tsum.get('pending', 0)} pending.",
        "Assigned Tasks:\n" + ("\n".join(task_lines) if task_lines else "  - No tasks assigned yet"),
        f"Daily Reporting: {dsrs.get('streak_days', 0)}-day DSR streak ({dsrs.get('submitted_count', 0)} reports submitted).",
    ]
    if dsr_lines:
        parts.append("Recent Daily Reports:\n" + "\n".join(dsr_lines))
    parts.append(
        f"Quality Telemetry: {bugs.get('total_reported', 0)} bugs filed; {ts.get('executed_results_count', 0)} test runs executed; {ts.get('authored_cases_approved', 0)} test cases approved."
    )
    if blockers:
        parts.append(f"Reported Blockers: {'; '.join(str(b) for b in blockers)}")
    if skill_gaps:
        parts.append(f"Key Skill Gaps: {', '.join(skill_gaps)}")
    if focus_tags:
        parts.append(f"30-60 Day Growth Focus: {', '.join(focus_tags)}")
    if lead_notes:
        parts.append(f"Lead Coaching Notes: {lead_notes[:260]}")
    if course_lines:
        parts.append("Recommended iTransform Courses:\n" + "\n".join(course_lines))
    return "\n".join(parts)


def _is_personal_goal_or_skill_query(user_message: str) -> bool:
    if not user_message:
        return False
    low = user_message.strip().lower()
    if len(low) <= 18 and re.fullmatch(r"(hi|hey|hello|yo|sup|good morning|good evening|how are you|thanks|thank you)[!.? ]*", low):
        return False
    return bool(
        re.search(
            r"\b(goal|goals|routine|skincare|skin|gaming|game|esports|aim|skill|skills|habit|habits|plan|learn|develop|build|improve|master|workout|fitness|diet|food|nutrition|sleep|focus|read|meditat|course|courses|product|products|gear|cook|guitar|music|photo|hobby)\b",
            low,
        )
    )


def _build_system_prompt(scope: str, ctx: Dict[str, Any], user_message: str = "") -> str:
    if scope == "personal":
        name = ctx["user"]["name"]
        goals = ctx.get("personal_goals") or []
        tasks = ctx.get("personal_tasks") or []
        extra = ""
        if goals or tasks:
            goals_str = ", ".join(g["title"] for g in goals[:5]) or "none"
            tasks_str = ", ".join(t["title"] for t in tasks[:5] if not t["is_completed"]) or "none"
            extra = f"\n(Background context — only mention if relevant: user's saved goals: {goals_str}; open checklist items: {tasks_str}.)"

        blueprint_guide = ""
        if _is_personal_goal_or_skill_query(user_message):
            bp = get_personal_blueprint(user_message)
            blueprint_guide = (
                "\n\nREFERENCE GUIDE FOR THIS TOPIC (weave these specifics naturally into your answer — do NOT skip any of the 4 sections):\n"
                f"- Goals to Achieve: {'; '.join(bp['goals'])}\n"
                f"- Courses & Learning Resources: {'; '.join(bp['courses'])}\n"
                f"- Products / Tools / Gear: {'; '.join(bp['products'])}\n"
                f"- Actionable Tasks: {'; '.join(t['title'] for t in bp['tasks'])}"
            )

        return (
            f"You are MOiE, {name}'s warm, proactive AI friend and personal mentor (like ChatGPT). "
            "Talk freely and naturally like a supportive, knowledgeable friend on any topic.\n"
            "IMPORTANT STYLE RULES:\n"
            "- If the user just says 'hi' or chats casually, reply warmly in 1-2 short friendly sentences.\n"
            "- Whenever the user wants to build a routine, develop a skill, or reach a goal (e.g., skincare routine, gaming skill, fitness, nutrition, learning a hobby), "
            "BE PROACTIVE and give a complete, well-structured action plan covering ALL 4 sections clearly with Markdown headings/bullets:\n"
            "  1. **Goals to Achieve** (2-3 clear milestones)\n"
            "  2. **Recommended Courses & Guides** (specific courses, playlists, or training tracks)\n"
            "  3. **Recommended Products / Tools / Gear** (specific product types, ingredients, or gear essentials)\n"
            "  4. **Tasks to Follow** (3-4 concrete daily/weekly action steps with exact durations)\n"
            "- DO NOT deflect or ask the user open-ended questions like 'What do you want to try?' or 'Which resonates with you?' — "
            "give specific, practical suggestions right away and finish every sentence cleanly.\n"
            "- NEVER announce 'this is your 100% private space' or recite '0/0 tasks' unless asked."
            f"{extra}{blueprint_guide}"
        )

    if scope == "lead_team_query":
        tm = ctx.get("teammate") or {}
        t_name = tm.get("name", "Teammate")
        brief = _format_coe_hub_brief(
            ctx.get("coe_hub_14d") or {},
            ctx.get("onboarding_profile"),
            ctx.get("itransform_enrollments") or [],
        )
        return (
            f"You are MOiE LeadTeamsAdvisor, a sharp QA leadership assistant (like ChatGPT) answering a Project Lead's "
            f"question about teammate {t_name}. Ground every point strictly in the live COE Hub career telemetry below. "
            "You NEVER have access to personal chats or goals. Be concise, constructive, and actionable.\n\n"
            f"LIVE COE HUB TELEMETRY FOR {t_name}:\n{brief}"
        )

    # TesterCareerMentor
    name = ctx["user"]["name"]
    brief = _format_coe_hub_brief(
        ctx.get("coe_hub_14d") or {},
        ctx.get("onboarding_profile"),
        ctx.get("itransform_enrollments") or [],
    )
    c_goals = ctx.get("career_goals") or []
    goals_str = ", ".join(f"{g['title']} ({g['progress_pct']}%)" for g in c_goals[:4]) or "none yet"
    return (
        f"You are MOiE, {name}'s smart, work-aware QA Career Mentor (like ChatGPT). "
        "Talk naturally and directly answer what the user asks, grounding your coaching and career goal "
        "suggestions in their REAL COE Hub activity below. "
        "RULES: Do NOT mechanically restate every field or repeat raw tags. Keep your response tight, complete, "
        "and easy to read (1 brief intro sentence, 3-4 punchy actionable bullets highlighting top priorities and "
        "measurable career goals, and 1 short follow-up question). Always finish your last sentence completely.\n\n"
        f"CURRENT CAREER GOALS: {goals_str}\n"
        f"LIVE COE HUB ACTIVITY:\n{brief}"
    )


# ── Intent Detection, Auto-Creation & Smart Suggestion Chips ──────────────

_CREATE_INTENT_RE = re.compile(
    r"\b(create|add|set|make|save|schedule|start|build|develop|improve|master|assign|want to|working on|trying to|help me|i want)\b.{0,55}\b(goal|goals|task|tasks|habit|habits|checklist|plan|target|routine|skincare|skin|gaming|game|esports|aim|skill|skills|fit|fitness|healthy|learn|read|study|workout|diet|food|focus|sleep|hobby|music|guitar|cook|photo)\b",
    re.IGNORECASE,
)


def _clean_title(raw: str, max_len: int = 72) -> str:
    txt = re.sub(r"[*`#]", "", raw or "").strip(" :.-,;")
    # Strip trailing incomplete connectors like "such as", "for", "with", "to"
    txt = re.sub(r",?\s*\b(such as|like|including|with|for|and|or|to|the|a|an)$", "", txt, flags=re.IGNORECASE).strip(" :.-,;")
    if len(txt) <= max_len:
        return txt
    cut = txt[:max_len].rsplit(" ", 1)[0].strip(" :.-,;")
    return re.sub(r",?\s*\b(such as|like|with|for|and|or|to|the|a|an)$", "", cut, flags=re.IGNORECASE).strip(" :.-,;")


def _extract_concrete_ideas(reply_text: str, user_message: str, scope: str, ctx: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Extract crisp, complete goal/task suggestions from the AI reply (and user prompt)."""
    bullets: List[str] = []
    for raw in reply_text.splitlines():
        line = raw.strip()
        m = re.match(r"^(?:[-•*]|\d+[.)])\s+\*\*([^*]{4,80})\*\*", line)
        if m:
            bullets.append(m.group(1))
            continue
        m2 = re.match(r"^(?:[-•*]|\d+[.)])\s+([^:.]{6,75}):", line)
        if m2:
            bullets.append(m2.group(1))

    clean_ideas: List[str] = []
    seen = set()
    for b in bullets:
        cleaned = _clean_title(b, max_len=68)
        if len(cleaned) >= 5 and cleaned.lower() not in seen:
            seen.add(cleaned.lower())
            clean_ideas.append(cleaned)

    explicit_topic = None
    for pat in (
        r"(?:goal|habit|task|checklist|plan)\s+(?:to|for|about|on|:)\s+([^\n.?!]{4,80})",
        r"(?:working on|want to|trying to|help me|looking to)\s+([^\n.?!]{5,75})",
        r"\b(?:build|develop|improve|master|start)\s+(?:a\s+|my\s+)?([^\n.?!]{4,75})",
    ):
        m_topic = re.search(pat, user_message, re.IGNORECASE)
        if m_topic:
            explicit_topic = _clean_title(m_topic.group(1), max_len=68)
            if explicit_topic:
                break

    suggested_actions: List[Dict[str, Any]] = []
    auto_create_specs: List[Dict[str, Any]] = []
    wants_auto_create = bool(_CREATE_INTENT_RE.search(user_message))

    if scope == "personal":
        goal_topic_re = re.compile(
            r"\b(goal|habit|routine|skincare|skin|gaming|game|esports|aim|checklist|plan|learn|study|practice|develop|improve|master|focus|build|workout|fitness|food|diet|read|meditat|journal|project|skill|hobby|course|product)\b",
            re.IGNORECASE,
        )
        is_casual = (
            not wants_auto_create
            and not explicit_topic
            and not goal_topic_re.search(user_message)
            and len(clean_ideas) == 0
        )
        if is_casual:
            return [], []

        primary_goal = explicit_topic or (clean_ideas[0] if clean_ideas else "Build a 20-minute daily self-growth habit")
        bp_match = get_personal_blueprint(f"{user_message} {primary_goal}")
        goal_category = bp_match.get("category") or "Personal Growth"
        bp_tasks = bp_match.get("tasks") or []
        primary_task = (
            bp_tasks[0]["title"]
            if bp_tasks
            else (
                clean_ideas[1]
                if len(clean_ideas) > 1
                else (f"Spend 20 mins on: {explicit_topic}" if explicit_topic else "Complete one 15-min focus session today")
            )
        )
        if wants_auto_create:
            if "task" in user_message.lower() or "checklist" in user_message.lower() or "habit" in user_message.lower():
                auto_create_specs.append(
                    {"action": "create_personal_task", "payload": {"title": primary_goal if explicit_topic else primary_task, "category": goal_category}}
                )
            if "goal" in user_message.lower() or "plan" in user_message.lower() or "routine" in user_message.lower() or "skill" in user_message.lower() or not auto_create_specs:
                auto_create_specs.append(
                    {"action": "create_personal_goal", "payload": {"title": primary_goal, "category": goal_category}}
                )

        suggested_actions.append(
            {
                "action": "create_personal_goal",
                "label": f"+ Create Goal & Plan: {primary_goal[:32]}",
                "payload": {"title": primary_goal, "category": goal_category},
            }
        )
        suggested_actions.append(
            {
                "action": "create_personal_task",
                "label": f"+ Add Checklist: {primary_task[:34]}",
                "payload": {"title": primary_task, "category": bp_tasks[0]["category"] if bp_tasks else "Daily Habit"},
            }
        )
        if len(bp_tasks) > 2:
            suggested_actions.append(
                {
                    "action": "create_personal_task",
                    "label": f"+ Add Course Task: {bp_tasks[2]['title'][:32]}",
                    "payload": {"title": bp_tasks[2]["title"], "category": bp_tasks[2].get("category", "Course")},
                }
            )
        elif len(clean_ideas) > 2:
            suggested_actions.append(
                {
                    "action": "create_personal_task",
                    "label": f"+ Add Habit: {clean_ideas[2][:34]}",
                    "payload": {"title": clean_ideas[2], "category": "Self Growth"},
                }
            )
    elif scope == "career":
        profile = ctx.get("onboarding_profile") or {}
        focus_tags = profile.get("growth_focus_tags") or []
        coe_tasks = (ctx.get("coe_hub_14d") or {}).get("tasks", {}).get("items") or []
        top_skill = focus_tags[0] if focus_tags else "QA Automation & API Depth"
        goal_title = explicit_topic or (clean_ideas[0] if clean_ideas else f"Master {top_skill} on current sprint deliverables")
        drill_title = (
            clean_ideas[1]
            if len(clean_ideas) > 1
            else (
                f"Apply stretch verification on: {coe_tasks[0]['change_summary'][:55]}"
                if coe_tasks
                else f"30-min focused practice drill: {top_skill}"
            )
        )
        if wants_auto_create:
            if "goal" in user_message.lower() or "plan" in user_message.lower():
                auto_create_specs.append(
                    {
                        "action": "create_career_goal",
                        "payload": {
                            "title": goal_title,
                            "category": "Career Growth",
                            "coe_project_id": ctx.get("coe_project_id"),
                        },
                    }
                )
            if "task" in user_message.lower() or "drill" in user_message.lower() or not auto_create_specs:
                auto_create_specs.append(
                    {
                        "action": "create_career_practice_task",
                        "payload": {"title": drill_title, "category": "Career Stretch"},
                    }
                )

        suggested_actions.append(
            {
                "action": "create_career_goal",
                "label": f"+ Set Career Goal: {goal_title[:34]}",
                "payload": {
                    "title": goal_title,
                    "category": "Career Growth",
                    "coe_project_id": ctx.get("coe_project_id"),
                },
            }
        )
        suggested_actions.append(
            {
                "action": "create_career_practice_task",
                "label": f"+ Add Stretch Task: {drill_title[:32]}",
                "payload": {"title": drill_title, "category": "Career Stretch"},
            }
        )
    else:
        tm = ctx.get("teammate") or {}
        profile = ctx.get("onboarding_profile") or {}
        skills = profile.get("technical_skills_json") or {}
        gaps = [k for k, v in skills.items() if isinstance(v, (int, float)) and v <= 2]
        suggested_actions.append(
            {
                "action": "recommend_stretch_note",
                "label": f"Suggested Stretch: {gaps[0] if gaps else 'Automation Ownership'}",
                "payload": {"teammate_id": tm.get("id"), "skill": gaps[0] if gaps else "Automation"},
            }
        )

    return suggested_actions, auto_create_specs


def _apply_auto_actions(
    db: Session,
    current_user: AuthenticatedUser,
    auto_specs: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    created: List[Dict[str, Any]] = []
    for spec in auto_specs:
        res = execute_suggested_action(db, current_user, spec["action"], spec["payload"])
        if res.get("status") == "created":
            created.append(res)
    return created


# ── Conversational Fallbacks (only used if Ollama is offline or in pytest) ──

def _conversational_fallback(scope: str, user_message: str, ctx: Dict[str, Any]) -> str:
    msg_l = user_message.lower()
    if scope == "personal":
        name = ctx["user"]["name"]
        if len(msg_l.strip()) <= 18 and re.fullmatch(r"(hi|hey|hello|yo|sup|good morning|good evening)[!.? ]*", msg_l.strip()):
            return f"Hey **{name}**! Good to see you — tell me any goal, routine, or skill you want to build (like skincare, gaming, fitness, or learning something new) and I'll map out the courses, products, goals, and tasks for you."
        if any(w in msg_l for w in ("what all", "what can", "ideas", "tell me")) and not _is_personal_goal_or_skill_query(user_message):
            return (
                f"Here are a few things I can plan and set up for you right away, **{name}**:\n\n"
                "- **Skincare & Self-Care Routines**: I'll suggest dermatologist-backed guides, core products (cleanser, serum, moisturizer, SPF), milestone goals, and daily AM/PM tasks.\n"
                "- **Gaming & Competitive Skills**: I'll recommend aim/strategy courses, gear & settings setup, rank milestones, and daily warm-up + VoD review tasks.\n"
                "- **Health, Fitness & Hobbies**: Tell me what you want to reach — I'll assign the exact courses, essentials, goals, and checklist tasks straight to your dashboard."
            )
        bp = get_personal_blueprint(user_message)
        goals_md = "\n".join(f"- **{g}**" for g in bp["goals"])
        courses_md = "\n".join(f"- {c}" for c in bp["courses"])
        products_md = "\n".join(f"- {p}" for p in bp["products"])
        tasks_md = "\n".join(f"- **{t['category']}**: {t['title']}" for t in bp["tasks"])
        return (
            f"Awesome goal, **{name}**! Here is a complete starter blueprint tailored for **{user_message.strip()[:80]}**:\n\n"
            f"### Goals to Achieve\n{goals_md}\n\n"
            f"### Recommended Courses & Guides\n{courses_md}\n\n"
            f"### Recommended Products / Tools / Gear\n{products_md}\n\n"
            f"### Daily & Weekly Tasks to Follow\n{tasks_md}"
        )

    if scope == "lead_team_query":
        tm = ctx.get("teammate") or {}
        t_name = tm.get("name", "Teammate")
        coe = ctx.get("coe_hub_14d") or {}
        tsum = coe.get("tasks", {}).get("summary", {})
        dsrs = coe.get("dsrs", {})
        blockers = coe.get("checkpoints", {}).get("recent_blockers", [])
        profile = ctx.get("onboarding_profile") or {}
        skills = profile.get("technical_skills_json") or {}
        gaps = [k for k, v in skills.items() if isinstance(v, (int, float)) and v <= 2]
        return (
            f"Here is the latest COE Hub career snapshot for **{t_name}** *(career telemetry & digests only)*:\n\n"
            f"- **Delivery (14d)**: `{tsum.get('submitted', 0)}/{tsum.get('total', 0)}` tasks submitted, `{tsum.get('in_progress', 0)}` in progress, `{dsrs.get('streak_days', 0)}-day` DSR streak.\n"
            f"- **Blockers**: {blockers[0].get('blocker_details') if blockers else 'No active checkpoint blockers reported.'}\n"
            f"- **Recommended Next Stretch**: Focus on **{gaps[0] if gaps else 'Automation & Security edge cases'}** with a paired review."
        )

    # Career fallback grounded in live COE Hub activity
    name = ctx["user"]["name"]
    coe = ctx.get("coe_hub_14d") or {}
    tsum = coe.get("tasks", {}).get("summary", {})
    items = coe.get("tasks", {}).get("items") or []
    open_tasks = [t for t in items if t.get("status") != "submitted"]
    courses = ctx.get("itransform_enrollments") or []
    profile = ctx.get("onboarding_profile") or {}
    focus = profile.get("growth_focus_tags") or []
    lines = [
        f"Based on your live **COE Hub** activity, here is what I recommend next, **{name}**:\n",
        f"- **Current Sprint Progress**: You have `{tsum.get('submitted', 0)}/{tsum.get('total', 0)}` tasks submitted and a `{coe.get('dsrs', {}).get('streak_days', 0)}-day` DSR streak.",
    ]
    if open_tasks:
        lines.append(
            f"- **Top Work Priority**: Focus on *{open_tasks[0]['change_summary']}* (`{open_tasks[0]['status']}`). Stretch goal: {open_tasks[0].get('growth_note') or 'add thorough negative/edge-case test coverage'}."
        )
    if focus:
        lines.append(f"- **Career Growth Goal**: Build measurable depth in **{', '.join(focus[:2])}** over the next 30 days.")
    if courses:
        lines.append(f"- **iTransform Upskilling**: Make progress on *{courses[0]['title']}* (`{courses[0]['progress_pct']}%` done).")
    lines.append("\nWant me to save any of these as a **Career Goal** or **Stretch Task**? Just say *\"Create a career goal for...\"* or click a chip below!")
    return "\n".join(lines)


# ── Ollama Sync & Streaming Calls ─────────────────────────────────────────

def _prepare_prompt_and_history(
    db: Session,
    thread: MoieThread,
    current_user: AuthenticatedUser,
    user_message: str = "",
) -> Tuple[str, List[Dict[str, str]], Dict[str, Any]]:
    prev_msgs = (
        db.query(MoieMessage)
        .filter(MoieMessage.thread_id == thread.id)
        .order_by(MoieMessage.created_at.desc())
        .limit(12)
        .all()
    )
    history = []
    for m in reversed(prev_msgs):
        # Skip legacy static fallback replies (even with Markdown bold asterisks)
        normalized = (m.content or "").replace("*", "").lower()
        if m.sender == "assistant" and (
            "personal growth space (only you can see this)" in normalized
            or "reflection on your note: keep your routine sustainable" in normalized
        ):
            continue
        history.append({"role": "assistant" if m.sender == "assistant" else "user", "content": m.content})
    history = history[-8:]

    if thread.scope == "personal":
        ctx = _build_personal_context(db, current_user)
    elif thread.scope == "lead_team_query":
        if not thread.subject_user_id:
            raise ValueError("lead_team_query thread requires subject_user_id")
        ctx = _build_lead_team_context(db, thread.subject_user_id, coe_project_id=thread.coe_project_id)
    else:
        ctx = _build_career_context(db, current_user, coe_project_id=thread.coe_project_id)

    system_prompt = _build_system_prompt(thread.scope, ctx, user_message=user_message)
    return system_prompt, history, ctx


def _call_ollama_sync(system_prompt: str, history: List[Dict[str, str]], user_message: str) -> Optional[str]:
    if _ollama_disabled():
        return None
    settings = get_settings()
    messages = [{"role": "system", "content": system_prompt}, *history, {"role": "user", "content": user_message}]
    try:
        with httpx.Client(timeout=75.0) as client:
            resp = client.post(
                f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat",
                json={
                    "model": settings.OLLAMA_CHAT_MODEL,
                    "keep_alive": "30m",
                    "messages": messages,
                    "stream": False,
                    "options": {"temperature": 0.6, "num_predict": 1024},
                },
            )
        if resp.status_code == 200:
            text = (resp.json().get("message") or {}).get("content", "").strip()
            if text:
                return text
    except Exception:
        return None
    return None


def generate_mentor_reply(
    db: Session,
    thread: MoieThread,
    current_user: AuthenticatedUser,
    user_message: str,
) -> Tuple[str, Dict[str, Any], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Non-streaming reply generator (used by POST /messages and tests)."""
    system_prompt, history, ctx = _prepare_prompt_and_history(db, thread, current_user, user_message=user_message)
    llm_reply = _call_ollama_sync(system_prompt, history, user_message)
    reply_text = llm_reply or _conversational_fallback(thread.scope, user_message, ctx)
    suggested_actions, auto_specs = _extract_concrete_ideas(reply_text, user_message, thread.scope, ctx)
    created_items = _apply_auto_actions(db, current_user, auto_specs)
    return reply_text, ctx, suggested_actions, created_items


def stream_mentor_tokens(
    db: Session,
    thread: MoieThread,
    current_user: AuthenticatedUser,
    user_message: str,
) -> Generator[Dict[str, Any], None, None]:
    """Yield live token deltas from Ollama (ChatGPT typing experience), then final actions/created items."""
    system_prompt, history, ctx = _prepare_prompt_and_history(db, thread, current_user, user_message=user_message)
    full_chunks: List[str] = []

    if not _ollama_disabled():
        settings = get_settings()
        messages = [
            {"role": "system", "content": system_prompt},
            *history,
            {"role": "user", "content": user_message},
        ]
        try:
            with httpx.Client(timeout=httpx.Timeout(connect=5.0, read=75.0, write=10.0, pool=5.0)) as client:
                with client.stream(
                    "POST",
                    f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat",
                    json={
                        "model": settings.OLLAMA_CHAT_MODEL,
                        "keep_alive": "30m",
                        "messages": messages,
                        "stream": True,
                        "options": {"temperature": 0.6, "num_predict": 1024},
                    },
                ) as resp:
                    if resp.status_code == 200:
                        for line in resp.iter_lines():
                            if not line:
                                continue
                            try:
                                chunk = json.loads(line)
                            except Exception:
                                continue
                            token = (chunk.get("message") or {}).get("content") or ""
                            if token:
                                full_chunks.append(token)
                                yield {"type": "token", "token": token}
                            if chunk.get("done"):
                                break
        except Exception:
            pass

    if not full_chunks:
        fallback = _conversational_fallback(thread.scope, user_message, ctx)
        full_chunks.append(fallback)
        yield {"type": "token", "token": fallback}

    full_text = "".join(full_chunks).strip()
    suggested_actions, auto_specs = _extract_concrete_ideas(full_text, user_message, thread.scope, ctx)
    created_items = _apply_auto_actions(db, current_user, auto_specs)
    yield {
        "type": "final",
        "content": full_text,
        "context": ctx,
        "suggested_actions": suggested_actions,
        "created_items": created_items,
    }


def execute_suggested_action(
    db: Session,
    current_user: AuthenticatedUser,
    action: str,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    """Execute mentor goal/task/course actions strictly within scope boundaries."""
    if action == "create_personal_task":
        task = MoiePersonalTask(
            user_id=current_user.id,
            scope="personal",
            title=str(payload.get("title") or "Personal practice habit")[:300],
            category=str(payload.get("category") or "Self Growth")[:80],
            source="agent_suggested",
            is_completed=False,
            due_date=date.today() + timedelta(days=2),
        )
        db.add(task)
        db.commit()
        db.refresh(task)
        return {"status": "created", "entity": "personal_task", "id": str(task.id), "title": task.title}

    if action == "create_personal_goal":
        from backend.services.personal_planner import assign_tasks_for_personal_goal
        title = str(payload.get("title") or "Personal learning goal")[:255]
        # Avoid creating duplicate goals with identical title
        existing = (
            db.query(MoieGoal)
            .filter(
                MoieGoal.user_id == current_user.id,
                MoieGoal.scope == "personal",
                MoieGoal.title.ilike(title),
            )
            .first()
        )
        if existing:
            assigned = assign_tasks_for_personal_goal(db, current_user.id, existing, use_llm=False)
            return {
                "status": "created" if assigned else "exists",
                "entity": "personal_goal",
                "id": str(existing.id),
                "title": existing.title,
                "assigned_tasks_count": len(assigned),
            }
        goal = MoieGoal(
            user_id=current_user.id,
            scope="personal",
            title=title,
            category=str(payload.get("category") or "Personal Growth")[:80],
            progress_pct=0,
            target_date=date.today() + timedelta(days=30),
            status="active",
            created_by="moie_agent",
        )
        db.add(goal)
        db.commit()
        db.refresh(goal)
        assigned = assign_tasks_for_personal_goal(db, current_user.id, goal, use_llm=False)
        return {
            "status": "created",
            "entity": "personal_goal",
            "id": str(goal.id),
            "title": goal.title,
            "assigned_tasks_count": len(assigned),
        }

    if action == "create_career_goal":
        coe_proj_raw = payload.get("coe_project_id")
        coe_proj_uuid = UUID(str(coe_proj_raw)) if coe_proj_raw else None
        goal = MoieGoal(
            user_id=current_user.id,
            coe_project_id=coe_proj_uuid,
            scope="career",
            title=str(payload.get("title") or "Career skill milestone")[:255],
            category=str(payload.get("category") or "Career Growth")[:80],
            progress_pct=10,
            target_date=date.today() + timedelta(days=30),
            status="active",
            created_by="moie_agent",
        )
        db.add(goal)
        db.commit()
        db.refresh(goal)
        return {"status": "created", "entity": "career_goal", "id": str(goal.id), "title": goal.title}

    if action == "create_career_practice_task":
        task = MoiePersonalTask(
            user_id=current_user.id,
            scope="career_practice",
            title=str(payload.get("title") or "Career stretch drill")[:300],
            category=str(payload.get("category") or "Career Stretch")[:80],
            source="agent_suggested",
            is_completed=False,
            due_date=date.today() + timedelta(days=3),
        )
        db.add(task)
        db.commit()
        db.refresh(task)
        return {"status": "created", "entity": "career_practice_task", "id": str(task.id), "title": task.title}

    if action == "assign_itransform_course" and payload.get("catalog_id") and payload.get("teammate_id"):
        teammate_id = UUID(str(payload["teammate_id"]))
        catalog_id = UUID(str(payload["catalog_id"]))
        existing = (
            db.query(MoieITransformEnrollment)
            .filter(
                MoieITransformEnrollment.user_id == teammate_id,
                MoieITransformEnrollment.catalog_id == catalog_id,
            )
            .first()
        )
        if not existing:
            enr = MoieITransformEnrollment(
                user_id=teammate_id,
                catalog_id=catalog_id,
                assigned_by="lead",
                status="recommended",
                due_date=date.today() + timedelta(days=14),
            )
            db.add(enr)
            db.commit()
            db.refresh(enr)
            return {"status": "assigned", "entity": "itransform_enrollment", "id": str(enr.id)}
        return {"status": "already_enrolled", "entity": "itransform_enrollment", "id": str(existing.id)}

    return {"status": "noop", "action": action}
