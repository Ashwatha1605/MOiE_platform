"""Automated 15-Day AI Mentoring Progress & Interaction Audit Generator.

Implements the Sampath AI Mentoring Framework audit structure (Sections A–J + Manager Attention
Required) PLUS automated cycle-over-cycle delta comparison (What Improved ↑ / What Decreased ↓ /
Unchanged →) against the previous 15-day report so Project Leads have a crisp, evidence-based
document right before giving their 15-day pulse feedback.

HARD PRIVACY GUARANTEE:
- Queries ONLY `scope == 'career'` threads/messages, `scope == 'career'` goals/tracks,
  `scope == 'career_practice'` stretch tasks, iTransform enrollments, onboarding/15-day profiles,
  and live COE Hub work telemetry.
- NEVER queries or mentions any `scope == 'personal'` thread, goal, skill, or task.
"""

from __future__ import annotations

import html
import os
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from uuid import UUID

import httpx
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.models.chat import MoieMessage, MoieThread
from backend.models.growth import (
    MoieAuditReport,
    MoieGoal,
    MoiePersonalTask,
    MoieSkillTrack,
    MoieWeeklyDigest,
)
from backend.models.itransform import MoieITransformEnrollment
from backend.models.onboarding import (
    MoieLeadFeedbackCycle,
    MoieOnboardingProfile,
    MoieProjectSync,
)
from backend.services.coe_hub_client import coe_hub_client

# Verbatim Sampath AI Mentoring Framework Audit System Prompt used when enriching executive commentary
AUDIT_REPORT_SYSTEM_PROMPT = (
    "SMART PROMPT: AI MENTORING PROGRESS & INTERACTION AUDIT (Manager Review – Sampath AI Mentoring Framework).\n"
    "Generate concise, strictly evidence-based executive mentoring commentary for a Project Lead reviewing a tester's "
    "15-day career progress. NEVER fabricate counts, dates, or competencies. Distinguish self-reported statements from "
    "independently verified COE Hub work telemetry. Highlight what improved vs. what decreased compared to the prior "
    "15-day cycle. Keep it crisp, objective, and actionable (4-6 sentences max)."
)

MATURITY_LABELS = {
    1: "L1 – Beginner",
    2: "L2 – Developing",
    3: "L3 – Independent",
    4: "L4 – Proactive",
    5: "L5 – Strategic",
}

_TECH_RE = re.compile(
    r"\b(api|playwright|selenium|automation|sql|bug|defect|testsmith|fixture|ci|webhook|auth|security|performance|load|architecture|script|code|pipeline|regression|endpoint)\b",
    re.IGNORECASE,
)
_PRODUCT_RE = re.compile(
    r"\b(idea|improve|proposal|innovat|reusable|workflow|user|ux|product|ecosystem|optimize|gap|suggest|design|metric|analytics|framework)\b",
    re.IGNORECASE,
)
_PROGRESS_RE = re.compile(
    r"\b(progress|status|completed|done|finished|weekly|update|summary|review|blocker|blocked|stuck|dsr|sprint|milestone)\b",
    re.IGNORECASE,
)
_CONCEPT_KEYWORDS = [
    ("API Testing & Contracts", r"\b(api|rest|graphql|postman|contract|endpoint)\b"),
    ("Playwright / Test Automation", r"\b(playwright|selenium|automation|fixture|e2e|script)\b"),
    ("Bug Root-Cause & Defect Quality", r"\b(bug|defect|root[- ]cause|repro|triage)\b"),
    ("Security & Auth QA", r"\b(auth|jwt|oauth|security|permission|rbac|privacy)\b"),
    ("Performance & Reliability", r"\b(performance|load|latency|timeout|retry|circuit|resilien)\b"),
    ("TestSmith & Test Case Design", r"\b(testsmith|test case|edge[- ]case|negative|coverage)\b"),
    ("System Architecture & Integrations", r"\b(architecture|webhook|sync|integration|microservice|adapter)\b"),
    ("Data Analytics & Metrics", r"\b(analytics|metric|trend|dashboard|insight|delta)\b"),
]


def _fmt_date(d: date) -> str:
    return d.strftime("%d %B %Y").lstrip("0")


def _level_from_score(score_1_to_5: Optional[int], default: int = 2) -> int:
    if score_1_to_5 is None:
        return default
    return max(1, min(5, int(score_1_to_5)))


def _compute_competencies(
    profile: MoieOnboardingProfile,
    metrics: Dict[str, Any],
    coe_ctx: Dict[str, Any],
    prev_report: Optional[MoieAuditReport],
) -> List[Dict[str, Any]]:
    """Derive evidence-based L1–L5 competency rows (never fabricating where evidence is absent)."""
    skills_map = profile.technical_skills_json or {}
    avg_tech = (
        round(sum(int(v) for v in skills_map.values() if isinstance(v, (int, float))) / max(1, len(skills_map)))
        if skills_map
        else None
    )
    tier_map = {"beginner": 1, "intermediate": 3, "advanced": 4}
    tier_base = tier_map.get((profile.experience_tier or "").lower(), 2)

    prev_levels: Dict[str, Optional[int]] = {}
    if prev_report and isinstance(prev_report.metrics_snapshot, dict):
        prev_levels = prev_report.metrics_snapshot.get("competency_levels") or {}

    tasks_sub = metrics["tasks_submitted"]
    tasks_tot = metrics["tasks_total"]
    dsr_streak = metrics["dsr_streak_days"]
    bugs = metrics["bugs_reported"]
    ts_runs = metrics["testsmith_runs"]
    ts_cases = metrics["testsmith_cases_approved"]
    user_msgs = metrics["career_user_messages"]
    tech_msgs = metrics["technical_discussions"]
    prod_msgs = metrics["product_discussions"]
    itr_done = metrics["itransform_completed"]
    itr_avg = metrics["itransform_avg_pct"]
    prac_done = metrics["practice_tasks_done"]
    prac_tot = metrics["practice_tasks_total"]

    def _row(
        name: str,
        level: Optional[int],
        latest_evidence: str,
        progress_note: str,
    ) -> Dict[str, Any]:
        prev_lvl = prev_levels.get(name)
        initial_ev = (
            f"Cycle #{prev_report.cycle_number}: {MATURITY_LABELS[prev_lvl]}"
            if prev_report and prev_lvl in MATURITY_LABELS
            else (f"Onboarding baseline ({profile.experience_tier or 'unrated'} tier)" if profile.initialized_at else "Not established")
        )
        delta = (level - prev_lvl) if (level is not None and prev_lvl is not None) else None
        direction = (
            "up" if (delta is not None and delta > 0)
            else ("down" if (delta is not None and delta < 0) else ("same" if delta == 0 else "new"))
        )
        return {
            "competency": name,
            "initial_evidence": initial_ev,
            "latest_evidence": latest_evidence,
            "level_num": level,
            "current_maturity": f"{MATURITY_LABELS[level]} (provisional)" if level in MATURITY_LABELS else "Not Assessed",
            "previous_level_num": prev_lvl,
            "delta": delta,
            "direction": direction,
            "progress": progress_note,
        }

    # 1. Technical understanding
    tech_lvl = _level_from_score(avg_tech, tier_base) if (avg_tech is not None or ts_runs > 0) else None
    # 2. Technical reasoning
    reason_lvl = (
        min(5, max(2, _level_from_score(profile.bug_quality_score, 2) + (1 if tech_msgs >= 3 else 0)))
        if (profile.bug_quality_score is not None or tech_msgs > 0)
        else None
    )
    # 3. Requirement analysis
    req_lvl = (
        _level_from_score(round(((profile.domain_knowledge_pct or 50) / 20.0)), 2)
        if profile.domain_knowledge_pct is not None
        else None
    )
    # 4. Independent problem-solving
    indep_lvl = (
        _level_from_score(profile.proactiveness_score, 2)
        if profile.proactiveness_score is not None
        else None
    )
    # 5. Product thinking
    prod_lvl = (
        min(5, max(2, (profile.adaptability_score or 2) + (1 if prod_msgs >= 2 else 0)))
        if (prod_msgs > 0 or (profile.domain_knowledge_pct or 0) >= 65)
        else None
    )
    # 6. Innovation and ideation
    innov_lvl = (
        min(5, 2 + (1 if prod_msgs >= 2 else 0) + (1 if metrics["career_goals_user_created"] >= 1 else 0))
        if (prod_msgs > 0 or metrics["career_goals_user_created"] > 0)
        else None
    )
    # 7. Documentation
    doc_lvl = (
        min(5, max(2, (profile.communication_score or 2) + (1 if dsr_streak >= 5 else 0)))
        if (dsr_streak > 0 or metrics["dsr_submitted_count"] > 0 or profile.communication_score is not None)
        else None
    )
    # 8. Task ownership
    comp_rate = metrics["task_completion_pct"]
    own_lvl = (
        min(5, max(1, (profile.time_reliability_score or 2) + (1 if comp_rate >= 75 and tasks_tot > 0 else 0)))
        if (tasks_tot > 0 or profile.time_reliability_score is not None)
        else None
    )
    # 9. Testing and validation
    qa_lvl = (
        min(5, max(1, (profile.bug_quality_score or 2) + (1 if (ts_runs >= 3 or bugs >= 2 or ts_cases >= 1) else 0)))
        if (ts_runs > 0 or bugs > 0 or ts_cases > 0 or profile.bug_quality_score is not None)
        else None
    )
    # 10. Communication and collaboration
    comm_scores = [s for s in (profile.communication_score, profile.team_bonding_score) if s is not None]
    comm_lvl = _level_from_score(round(sum(comm_scores) / len(comm_scores)), 2) if comm_scores else None
    # 11. Application of AI / Learning skills
    ai_lvl = (
        min(5, max(2, 2 + (1 if (user_msgs >= 3 or itr_done >= 1 or itr_avg >= 50) else 0) + (1 if prac_done >= 2 else 0)))
        if (user_msgs > 0 or itr_avg > 0 or prac_done > 0)
        else None
    )

    skills_preview = ", ".join(f"{k} ({v}/5)" for k, v in list(skills_map.items())[:4]) or "No skill marks recorded"
    return [
        _row(
            "Technical understanding",
            tech_lvl,
            f"Lead radar avg {avg_tech}/5 ({skills_preview}); {ts_runs} TestSmith runs executed",
            "Backed by Lead skill radar & COE Hub execution" if tech_lvl else "Insufficient evidence",
        ),
        _row(
            "Technical reasoning",
            reason_lvl,
            f"Bug quality {profile.bug_quality_score or 'N/A'}/5; {tech_msgs} technical Career Chat question(s)",
            "Active technical inquiry in Career Chat" if tech_msgs > 0 else "Grounded in Lead bug-depth rating",
        ),
        _row(
            "Requirement analysis",
            req_lvl,
            f"Domain mastery {profile.domain_knowledge_pct or 0}%; {ts_cases} test case(s) approved",
            "Domain mastery calibrated by Lead" if req_lvl else "Not yet assessed",
        ),
        _row(
            "Independent problem-solving",
            indep_lvl,
            f"Proactiveness {profile.proactiveness_score or 'N/A'}/5; {metrics['blockers_count']} blocker(s) raised",
            "Consistent proactiveness baseline" if indep_lvl else "Not yet assessed",
        ),
        _row(
            "Product thinking",
            prod_lvl,
            f"{prod_msgs} product/workflow improvement discussion(s); domain {profile.domain_knowledge_pct or 0}%",
            "Exploring improvements beyond immediate tickets" if prod_msgs > 0 else "Needs stronger product-level questioning",
        ),
        _row(
            "Innovation and ideation",
            innov_lvl,
            f"{metrics['career_goals_user_created']} self-initiated career goal(s); {prod_msgs} ideation turn(s)",
            "Demonstrating initiative in mentoring chat" if innov_lvl else "No recorded ideation evidence in period",
        ),
        _row(
            "Documentation",
            doc_lvl,
            f"{metrics['dsr_submitted_count']} DSR(s) submitted ({dsr_streak}-day streak); communication {profile.communication_score or 'N/A'}/5",
            "Strong daily reporting consistency" if dsr_streak >= 4 else "DSR consistency can be strengthened",
        ),
        _row(
            "Task ownership",
            own_lvl,
            f"{tasks_sub}/{tasks_tot} COE Hub tasks completed ({comp_rate}%); reliability {profile.time_reliability_score or 'N/A'}/5",
            "Strong delivery ownership" if comp_rate >= 70 else "Follow-through on open tasks needed",
        ),
        _row(
            "Testing and validation",
            qa_lvl,
            f"{bugs} bug(s) filed; {ts_runs} TestSmith run(s); {ts_cases} approved case(s); bug quality {profile.bug_quality_score or 'N/A'}/5",
            "Verified COE Hub QA telemetry" if (ts_runs > 0 or bugs > 0) else "Grounded in Lead baseline only",
        ),
        _row(
            "Communication and collaboration",
            comm_lvl,
            f"Communication {profile.communication_score or 'N/A'}/5; Team bonding {profile.team_bonding_score or 'N/A'}/5",
            "Lead-calibrated collaboration baseline" if comm_lvl else "Not yet assessed",
        ),
        _row(
            "Application of AI & upskilling",
            ai_lvl,
            f"{user_msgs} Career Chat prompt(s); {itr_done} iTransform course(s) completed ({itr_avg}% avg); {prac_done}/{prac_tot} stretch tasks done",
            "Actively using MOiE + iTransform" if (user_msgs > 0 or itr_avg > 0) else "No Career Chat or iTransform activity recorded yet",
        ),
    ]


def _compute_cycle_comparison(
    prev_report: Optional[MoieAuditReport],
    current_metrics: Dict[str, Any],
    competencies: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Compare current 15-day audit against the previous report to highlight Improved ↑ vs Decreased ↓."""
    if not prev_report:
        return {
            "has_previous": False,
            "previous_cycle_number": None,
            "previous_period": None,
            "improved": [],
            "decreased": [],
            "unchanged": [],
            "metric_deltas": {},
            "summary_line": "Baseline 15-Day Audit (Cycle #1) — future 15-day reports will automatically highlight what improved and what decreased compared to this baseline.",
        }

    prev_m = prev_report.metrics_snapshot or {}
    improved: List[Dict[str, Any]] = []
    decreased: List[Dict[str, Any]] = []
    unchanged: List[Dict[str, Any]] = []
    metric_deltas: Dict[str, Dict[str, Any]] = {}

    # (key, label, suffix, higher_is_better)
    tracked = [
        ("task_completion_pct", "Task Completion Rate", "%", True),
        ("tasks_submitted", "COE Hub Tasks Completed", "", True),
        ("dsr_streak_days", "DSR Consistency Streak", "d", True),
        ("testsmith_runs", "TestSmith Runs Executed", "", True),
        ("bugs_reported", "Bugs Reported", "", True),
        ("career_chat_sessions", "Career Mentoring Sessions", "", True),
        ("career_user_messages", "Career Mentor Prompts Sent", "", True),
        ("avg_track_pct", "Career Skill Tracks Avg", "%", True),
        ("itransform_avg_pct", "iTransform Course Progress", "%", True),
        ("practice_tasks_done", "MOiE Stretch Tasks Completed", "", True),
        ("productivity_baseline_pct", "Lead Productivity Rating", "%", True),
        ("domain_knowledge_pct", "Lead Domain Mastery", "%", True),
        ("blockers_count", "Active Blockers", "", False),  # Fewer blockers = improvement!
    ]

    for key, label, suffix, higher_is_better in tracked:
        before = prev_m.get(key)
        after = current_metrics.get(key)
        if before is None or after is None:
            continue
        b_val = int(round(float(before)))
        a_val = int(round(float(after)))
        diff = a_val - b_val
        if diff == 0:
            direction = "same"
        elif (diff > 0 and higher_is_better) or (diff < 0 and not higher_is_better):
            direction = "up"
        else:
            direction = "down"

        entry = {
            "metric": label,
            "key": key,
            "before": f"{b_val}{suffix}",
            "after": f"{a_val}{suffix}",
            "delta": diff,
            "delta_label": f"{'+' if diff > 0 else ''}{diff}{suffix}",
            "direction": direction,
            "note": (
                f"{label} improved from {b_val}{suffix} to {a_val}{suffix} ({'+' if diff > 0 else ''}{diff}{suffix})"
                if direction == "up"
                else (
                    f"{label} decreased/worsened from {b_val}{suffix} to {a_val}{suffix} ({'+' if diff > 0 else ''}{diff}{suffix})"
                    if direction == "down"
                    else f"{label} remained steady at {a_val}{suffix}"
                )
            ),
        }
        metric_deltas[key] = entry
        if direction == "up":
            improved.append(entry)
        elif direction == "down":
            decreased.append(entry)
        else:
            unchanged.append(entry)

    # Also track competency L1-L5 movements
    for c in competencies:
        if c["delta"] is not None and c["delta"] != 0:
            item = {
                "metric": f"Competency: {c['competency']}",
                "key": f"comp_{c['competency'].lower().replace(' ', '_')}",
                "before": f"L{c['previous_level_num']}",
                "after": f"L{c['level_num']}",
                "delta": c["delta"],
                "delta_label": f"{'+' if c['delta'] > 0 else ''}{c['delta']} level",
                "direction": "up" if c["delta"] > 0 else "down",
                "note": (
                    f"{c['competency']} advanced from L{c['previous_level_num']} to L{c['level_num']}"
                    if c["delta"] > 0
                    else f"{c['competency']} dropped from L{c['previous_level_num']} to L{c['level_num']}"
                ),
            }
            if c["delta"] > 0:
                improved.append(item)
            else:
                decreased.append(item)

    # Also track Lead technical skill radar shifts if available
    prev_skills = prev_m.get("technical_skills_json") or {}
    curr_skills = current_metrics.get("technical_skills_json") or {}
    for sk in sorted(set(prev_skills.keys()) & set(curr_skills.keys())):
        b_sk = int(prev_skills[sk])
        a_sk = int(curr_skills[sk])
        diff = a_sk - b_sk
        if diff != 0:
            item = {
                "metric": f"Skill Radar: {sk}",
                "key": f"skill_{sk.lower().replace(' ', '_')}",
                "before": f"{b_sk}/5",
                "after": f"{a_sk}/5",
                "delta": diff,
                "delta_label": f"{'+' if diff > 0 else ''}{diff}",
                "direction": "up" if diff > 0 else "down",
                "note": f"Technical skill '{sk}' moved from {b_sk}/5 to {a_sk}/5 ({'+' if diff > 0 else ''}{diff})",
            }
            if diff > 0:
                improved.append(item)
            else:
                decreased.append(item)

    summary_line = (
        f"Compared to Cycle #{prev_report.cycle_number} ({_fmt_date(prev_report.period_start)} – {_fmt_date(prev_report.period_end)}): "
        f"{len(improved)} area(s) improved ↑, {len(decreased)} area(s) decreased ↓, {len(unchanged)} steady →."
    )

    return {
        "has_previous": True,
        "previous_cycle_number": prev_report.cycle_number,
        "previous_period": f"{_fmt_date(prev_report.period_start)} – {_fmt_date(prev_report.period_end)}",
        "improved": improved,
        "decreased": decreased,
        "unchanged": unchanged,
        "metric_deltas": metric_deltas,
        "summary_line": summary_line,
    }


def _determine_overall_assessment(
    metrics: Dict[str, Any],
    comparison: Dict[str, Any],
) -> Tuple[str, str]:
    """Classify overall progress strictly from observed evidence."""
    total_signals = (
        metrics["tasks_total"]
        + metrics["dsr_submitted_count"]
        + metrics["career_user_messages"]
        + metrics["testsmith_runs"]
        + metrics["itransform_total"]
    )
    if total_signals == 0:
        return (
            "Insufficient Evidence to Assess",
            "No COE Hub tasks, DSRs, TestSmith runs, or Career Chat interactions were recorded in this 15-day window.",
        )

    comp_pct = metrics["task_completion_pct"]
    dsr_streak = metrics["dsr_streak_days"]
    blockers = metrics["blockers_count"]
    user_msgs = metrics["career_user_messages"]
    itr_avg = metrics["itransform_avg_pct"]
    imp_count = len(comparison.get("improved") or [])
    dec_count = len(comparison.get("decreased") or [])

    if comp_pct >= 75 and dsr_streak >= 4 and blockers <= 1 and (user_msgs >= 2 or itr_avg >= 50) and dec_count <= imp_count:
        return (
            "Strong Progress",
            f"High delivery execution ({metrics['tasks_submitted']}/{metrics['tasks_total']} tasks, {comp_pct}%), "
            f"consistent reporting ({dsr_streak}-day DSR streak), and active upskilling/mentoring engagement.",
        )
    if (comp_pct < 40 and metrics["tasks_total"] >= 2) or blockers >= 3 or (comparison.get("has_previous") and dec_count >= imp_count + 2):
        return (
            "Progress Needs Attention",
            f"Notable delivery or regression signals detected ({comp_pct}% task completion, {blockers} active blocker(s), "
            f"{dec_count} decreased metric(s) vs. prior cycle) requiring targeted Lead support.",
        )
    return (
        "Steady Progress",
        f"Consistent work activity observed ({metrics['tasks_submitted']}/{metrics['tasks_total']} tasks, "
        f"{dsr_streak}-day DSR streak, {user_msgs} Career Chat interaction(s)), with clear next opportunities in upskilling and validation.",
    )


def _try_ollama_executive_commentary(
    tester_name: str,
    period_label: str,
    overall_assessment: str,
    metrics: Dict[str, Any],
    comparison: Dict[str, Any],
    focus_tags: List[str],
) -> Optional[str]:
    """Optionally enrich executive narrative via local Ollama (strictly grounded; skipped in pytest)."""
    if os.environ.get("MOIE_DISABLE_OLLAMA", "").lower() in ("1", "true", "yes"):
        return None
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return None
    settings = get_settings()
    imp = "; ".join(x["note"] for x in (comparison.get("improved") or [])[:4]) or "none yet (baseline cycle)"
    dec = "; ".join(x["note"] for x in (comparison.get("decreased") or [])[:4]) or "none"
    user_prompt = (
        f"Trainee: {tester_name} | Period: {period_label} | Overall: {overall_assessment}\n"
        f"Verified 15-day COE Hub work: {metrics['tasks_submitted']}/{metrics['tasks_total']} tasks ({metrics['task_completion_pct']}%), "
        f"{metrics['dsr_streak_days']}-day DSR streak ({metrics['dsr_submitted_count']} DSRs), "
        f"{metrics['testsmith_runs']} TestSmith runs, {metrics['bugs_reported']} bugs filed, {metrics['blockers_count']} blocker(s).\n"
        f"MOiE Career Chat engagement: {metrics['career_chat_sessions']} session(s), {metrics['career_user_messages']} message(s) across {len(metrics['active_chat_dates'])} active day(s).\n"
        f"Upskilling: {metrics['itransform_completed']}/{metrics['itransform_total']} iTransform completed ({metrics['itransform_avg_pct']}% avg), "
        f"{metrics['practice_tasks_done']}/{metrics['practice_tasks_total']} MOiE stretch tasks completed.\n"
        f"Focus areas: {', '.join(focus_tags) or 'general QA'}.\n"
        f"Improved vs previous cycle: {imp}\n"
        f"Decreased vs previous cycle: {dec}\n"
        "Write a crisp 4-sentence manager executive commentary summarizing trajectory, strengths, what improved/decreased, and immediate Lead focus."
    )
    try:
        with httpx.Client(timeout=18.0) as client:
            resp = client.post(
                f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat",
                json={
                    "model": settings.OLLAMA_CHAT_MODEL,
                    "keep_alive": "30m",
                    "messages": [
                        {"role": "system", "content": AUDIT_REPORT_SYSTEM_PROMPT},
                        {"role": "user", "content": user_prompt},
                    ],
                    "stream": False,
                    "options": {"temperature": 0.35, "num_predict": 240},
                },
            )
        if resp.status_code == 200:
            text = (resp.json().get("message") or {}).get("content", "").strip()
            if len(text) >= 40:
                return text
    except Exception:
        return None
    return None


def _render_markdown(report: Dict[str, Any]) -> str:
    h = report["header"]
    comp = report["cycle_comparison"]
    sa = report["section_a"]
    sb = report["section_b"]
    sc = report["section_c"]
    sd = report["section_d"]
    se = report["section_e"]
    sf = report["section_f"]
    sg = report["section_g"]
    sh = report["section_h"]
    si = report["section_i"]
    sj = report["section_j"]
    ma = report["manager_attention"]

    lines = [
        f"# {h['title']}",
        "",
        f"**Manager Review:** {h['framework']}  ",
        f"**Trainee:** {h['trainee_name']} ({h['project_name']})  ",
        f"**Audit Cycle:** Cycle #{h['cycle_number']}  ",
        f"**Reporting Period:** {h['reporting_period']}  ",
        f"**Overall Assessment:** **{h['overall_assessment']}**  ",
        f"**Privacy Guarantee:** {h['privacy_note']}",
        "",
        "---",
        "",
        "## Cycle-over-Cycle Comparison (What Improved vs. What Decreased)",
        comp["summary_line"],
        "",
    ]
    if comp["has_previous"]:
        lines.append("### What Improved (↑)")
        lines.extend([f"- **{x['metric']}**: {x['before']} → {x['after']} ({x['delta_label']})" for x in comp["improved"]] or ["- No metric improvements recorded vs. previous cycle."])
        lines.append("\n### What Decreased / Regressed (↓)")
        lines.extend([f"- **{x['metric']}**: {x['before']} → {x['after']} ({x['delta_label']})" for x in comp["decreased"]] or ["- No regressions recorded vs. previous cycle."])
        lines.append("")

    lines += [
        "---",
        "",
        "## Evidence and Reporting Scope",
        report["evidence_scope"]["summary"],
        "",
        "**Reporting Limitations:**",
        *[f"- {lim}" for lim in report["evidence_scope"]["limitations"]],
        "",
        "## SECTION A – INTERACTION AND ENGAGEMENT ANALYSIS",
        sa["observations"],
        "",
        "| Metric | Observation |",
        "| :--- | :--- |",
        *[f"| {row['metric']} | {row['observation']} |" for row in sa["summary_table"]],
        "",
        "## SECTION B – MENTORING GUIDANCE ADOPTION",
        "| Mentoring Recommendation | Trainee's Response | Action Taken | Current Status | Evidence |",
        "| :--- | :--- | :--- | :--- | :--- |",
        *[f"| {r['recommendation']} | {r['response']} | {r['action_taken']} | {r['status']} | {r['evidence']} |" for r in sb["rows"]],
        "",
        "## SECTION C – TECHNICAL AND PROFESSIONAL DEVELOPMENT",
        "| Competency | Initial Evidence | Latest Evidence | Current Maturity | Delta | Progress |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
        *[
            f"| {r['competency']} | {r['initial_evidence']} | {r['latest_evidence']} | {r['current_maturity']} | "
            f"{'↑ +' + str(r['delta']) if (r['delta'] or 0) > 0 else ('↓ ' + str(r['delta']) if (r['delta'] or 0) < 0 else ('→ Same' if r['delta'] == 0 else 'Baseline'))} | {r['progress']} |"
            for r in sc["competencies"]
        ],
        "",
        "## SECTION D – TASK OWNERSHIP AND EXECUTION",
        "| Task / Activity | Commitment | Latest Update | Validation Status | Pending Action |",
        "| :--- | :--- | :--- | :--- | :--- |",
        *[f"| {r['task']} | {r['commitment']} | {r['latest_update']} | {r['validation_status']} | {r['pending_action']} |" for r in sd["rows"]],
        "",
        "## SECTION E – INNOVATION AND PRODUCT CONTRIBUTION",
        "| Innovation / Proposal | Problem Addressed | Expected Value | Current Status | Demonstrated Impact |",
        "| :--- | :--- | :--- | :--- | :--- |",
        *[f"| {r['proposal']} | {r['problem']} | {r['expected_value']} | {r['status']} | {r['impact']} |" for r in se["rows"]],
        "",
        "## SECTION F – LEARNING AND KNOWLEDGE APPLICATION",
        "**Concepts Explored:** " + (", ".join(sf["concepts_explored"]) or "None observed in Career Chat"),
        "",
        "**Practical Application:**",
        *[f"- {x}" for x in sf["practical_application"]],
        "",
        "**Areas Requiring Further Learning:**",
        *[f"- {x}" for x in sf["further_learning"]],
        "",
        "## SECTION G – MENTORING EFFECTIVENESS",
        "**Doing Well:**",
        *[f"- {x}" for x in sg["doing_well"]],
        "",
        "**Recommended Adjustments:**",
        *[f"- {x}" for x in sg["adjustments"]],
        "",
        "## SECTION H – STRENGTHS, DEVELOPMENT GAPS AND RISKS",
        "**Demonstrated Strengths:**",
        *[f"- {x}" for x in sh["strengths"]],
        "",
        "**Development Opportunities:**",
        *[f"- {x}" for x in sh["opportunities"]],
        "",
        "**Execution Risks:**",
        "| Risk | Evidence | Recommended Response |",
        "| :--- | :--- | :--- |",
        *[f"| {r['risk']} | {r['evidence']} | {r['response']} |" for r in sh["execution_risks"]],
        "",
        "## SECTION I – NEXT 30-DAY DEVELOPMENT PLAN",
        "| Priority | Development Objective | Recommended Action | Expected Outcome | Success Measure |",
        "| :--- | :--- | :--- | :--- | :--- |",
        *[f"| {r['priority']} | {r['objective']} | {r['action']} | {r['expected_outcome']} | {r['success_measure']} |" for r in si["objectives"]],
        "",
        "## SECTION J – MANAGER EXECUTIVE SUMMARY",
        f"**Overall Assessment:** {sj['overall_assessment']}",
        "",
        sj["commentary"],
        "",
        f"**Overall Rationale:** {sj['rationale']}",
        "",
        "---",
        "",
        "## MANAGER ATTENTION REQUIRED",
        "**Three Areas Lead Should Review:**",
        *[f"{i + 1}. **{a['title']}:** {a['detail']}" for i, a in enumerate(ma["review_areas"])],
        "",
        "**Pending Commitments Requiring Follow-Up:**",
        *[f"- {p}" for p in ma["pending_commitments"]],
        "",
        f"**Single Highest-Priority Development Objective (Next 30 Days):** {ma['top_30d_objective']}",
    ]
    return "\n".join(lines)


def generate_15day_audit_report(
    db: Session,
    profile: MoieOnboardingProfile,
    *,
    generated_by: str = "lead_manual",
    as_of: Optional[date] = None,
    bearer_token: Optional[str] = None,
    force_new_cycle: bool = False,
    use_llm: bool = True,
) -> MoieAuditReport:
    """Build & persist a strictly Career-only 15-Day AI Mentoring Audit Report with prior-cycle deltas."""
    end_date = as_of or date.today()
    start_date = end_date - timedelta(days=14)
    cutoff_dt = datetime.combine(start_date, datetime.min.time(), tzinfo=timezone.utc)

    # 1. Determine previous report & cycle number
    existing_reports = (
        db.query(MoieAuditReport)
        .filter(
            MoieAuditReport.user_id == profile.tester_id,
            MoieAuditReport.coe_project_id == profile.coe_project_id,
        )
        .order_by(MoieAuditReport.cycle_number.desc())
        .all()
    )
    latest_existing = existing_reports[0] if existing_reports else None

    if latest_existing and not force_new_cycle and (end_date - latest_existing.period_end).days < 12:
        # Refresh current cycle report in place, comparing against the cycle BEFORE it
        target_report = latest_existing
        cycle_number = latest_existing.cycle_number
        prev_report = existing_reports[1] if len(existing_reports) > 1 else None
    else:
        target_report = None
        cycle_number = (latest_existing.cycle_number + 1) if latest_existing else 1
        prev_report = latest_existing

    # 2. Fetch STRICTLY CAREER-ONLY data (HARD PRIVACY WALL: zero personal queries!)
    project = (
        db.query(MoieProjectSync)
        .filter(MoieProjectSync.coe_project_id == profile.coe_project_id)
        .first()
    )
    project_name = project.name if project else "Assigned Project"
    project_code = project.code if project else "PRJ"

    coe_ctx = coe_hub_client.get_user_context(
        profile.tester_id,
        days=15,
        project_id=profile.coe_project_id,
        bearer_token=bearer_token,
    )
    user_info = coe_ctx.get("user") or {}
    tester_name = user_info.get("name") or f"Tester {str(profile.tester_id)[:6]}"

    # STRICTLY scope == 'career' threads & messages ONLY (NEVER 'personal'!)
    career_threads = (
        db.query(MoieThread)
        .filter(
            MoieThread.owner_user_id == profile.tester_id,
            MoieThread.scope == "career",
        )
        .order_by(MoieThread.updated_at.desc())
        .all()
    )
    career_thread_ids = [t.id for t in career_threads]
    career_messages: List[MoieMessage] = []
    if career_thread_ids:
        all_career_msgs = (
            db.query(MoieMessage)
            .filter(MoieMessage.thread_id.in_(career_thread_ids))
            .order_by(MoieMessage.created_at.asc())
            .all()
        )
        for m in all_career_msgs:
            ts = m.created_at
            if ts and ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            if not ts or ts >= cutoff_dt:
                career_messages.append(m)

    user_career_msgs = [m for m in career_messages if m.sender == "user"]
    asst_career_msgs = [m for m in career_messages if m.sender == "assistant"]
    active_thread_ids_in_period = {m.thread_id for m in career_messages}
    active_chat_dates = sorted(
        {m.created_at.date().isoformat() for m in user_career_msgs if m.created_at}
    )

    tech_discussions = sum(1 for m in user_career_msgs if _TECH_RE.search(m.content or ""))
    product_discussions = sum(1 for m in user_career_msgs if _PRODUCT_RE.search(m.content or ""))
    progress_discussions = sum(1 for m in user_career_msgs if _PROGRESS_RE.search(m.content or ""))

    # Career goals, stretch tasks, tracks, enrollments, feedback cycles (all strictly career!)
    career_goals = (
        db.query(MoieGoal)
        .filter(MoieGoal.user_id == profile.tester_id, MoieGoal.scope == "career")
        .order_by(MoieGoal.created_at.desc())
        .all()
    )
    practice_tasks = (
        db.query(MoiePersonalTask)
        .filter(MoiePersonalTask.user_id == profile.tester_id, MoiePersonalTask.scope == "career_practice")
        .order_by(MoiePersonalTask.created_at.desc())
        .all()
    )
    career_tracks = (
        db.query(MoieSkillTrack)
        .filter(
            MoieSkillTrack.user_id == profile.tester_id,
            MoieSkillTrack.scope == "career",
        )
        .order_by(MoieSkillTrack.updated_at.desc())
        .all()
    )
    enrollments = (
        db.query(MoieITransformEnrollment)
        .filter(MoieITransformEnrollment.user_id == profile.tester_id)
        .all()
    )
    feedback_cycles = (
        db.query(MoieLeadFeedbackCycle)
        .filter(MoieLeadFeedbackCycle.onboarding_profile_id == profile.id)
        .order_by(MoieLeadFeedbackCycle.cycle_number.desc())
        .all()
    )

    # 3. Aggregate verified metrics snapshot
    tasks_info = coe_ctx.get("tasks") or {}
    tasks_sum = tasks_info.get("summary") or {}
    task_items = tasks_info.get("items") or []
    tasks_total = int(tasks_sum.get("total", len(task_items)) or 0)
    tasks_submitted = int(tasks_sum.get("submitted", 0) or 0)
    tasks_in_progress = int(tasks_sum.get("in_progress", 0) or 0)
    tasks_pending = int(tasks_sum.get("pending", 0) or 0)
    task_completion_pct = int(round((tasks_submitted / tasks_total) * 100)) if tasks_total > 0 else 0

    dsrs = coe_ctx.get("dsrs") or {}
    dsr_streak = int(dsrs.get("streak_days", 0) or 0)
    dsr_submitted = int(dsrs.get("submitted_count", 0) or 0)

    bugs_info = coe_ctx.get("bugs") or {}
    bugs_reported = int(bugs_info.get("total_reported", 0) or 0)

    ts_info = coe_ctx.get("testsmith") or {}
    ts_runs = int(ts_info.get("executed_results_count", 0) or 0)
    ts_cases = int(ts_info.get("authored_cases_approved", 0) or 0)

    checkpoints = coe_ctx.get("checkpoints") or {}
    recent_blockers = checkpoints.get("recent_blockers") or []
    blockers_count = int(checkpoints.get("blockers_reported", len(recent_blockers)) or 0)

    avg_track_pct = (
        int(round(sum(t.progress_pct for t in career_tracks) / len(career_tracks)))
        if career_tracks
        else 0
    )
    itr_total = len(enrollments)
    itr_completed = sum(1 for e in enrollments if e.status == "completed")
    itr_in_progress = sum(1 for e in enrollments if e.status == "in_progress")
    itr_avg_pct = (
        int(round(sum(e.progress_pct for e in enrollments) / itr_total))
        if itr_total > 0
        else 0
    )
    prac_total = len(practice_tasks)
    prac_done = sum(1 for t in practice_tasks if t.is_completed)

    metrics: Dict[str, Any] = {
        "tasks_total": tasks_total,
        "tasks_submitted": tasks_submitted,
        "tasks_in_progress": tasks_in_progress,
        "tasks_pending": tasks_pending,
        "task_completion_pct": task_completion_pct,
        "dsr_streak_days": dsr_streak,
        "dsr_submitted_count": dsr_submitted,
        "bugs_reported": bugs_reported,
        "testsmith_runs": ts_runs,
        "testsmith_cases_approved": ts_cases,
        "blockers_count": blockers_count,
        "career_chat_sessions": len(active_thread_ids_in_period),
        "career_user_messages": len(user_career_msgs),
        "career_assistant_messages": len(asst_career_msgs),
        "active_chat_dates": active_chat_dates,
        "technical_discussions": tech_discussions,
        "product_discussions": product_discussions,
        "progress_discussions": progress_discussions,
        "avg_track_pct": avg_track_pct,
        "itransform_total": itr_total,
        "itransform_completed": itr_completed,
        "itransform_in_progress": itr_in_progress,
        "itransform_avg_pct": itr_avg_pct,
        "practice_tasks_total": prac_total,
        "practice_tasks_done": prac_done,
        "career_goals_total": len(career_goals),
        "career_goals_user_created": sum(1 for g in career_goals if g.created_by == "user"),
        "productivity_baseline_pct": profile.productivity_baseline_pct or 0,
        "productivity_target_pct": profile.productivity_target_pct or 0,
        "domain_knowledge_pct": profile.domain_knowledge_pct or 0,
        "technical_skills_json": dict(profile.technical_skills_json or {}),
    }

    # 4. Build competencies & cycle-over-cycle deltas
    competencies = _compute_competencies(profile, metrics, coe_ctx, prev_report)
    metrics["competency_levels"] = {
        c["competency"]: c["level_num"] for c in competencies if c["level_num"] is not None
    }
    comparison = _compute_cycle_comparison(prev_report, metrics, competencies)
    overall_assessment, rationale = _determine_overall_assessment(metrics, comparison)

    period_label = f"{_fmt_date(start_date)} – {_fmt_date(end_date)}"
    focus_tags = list(profile.growth_focus_tags or [])
    skills_sorted = sorted(
        (profile.technical_skills_json or {}).items(),
        key=lambda kv: (int(kv[1]), kv[0]),
    )
    top_gap_skill = skills_sorted[0][0] if skills_sorted else (focus_tags[0] if focus_tags else "Test Automation")

    # 5. Assemble Sections A – J + Manager Attention Required
    # Section A: Interaction & Engagement
    if len(user_career_msgs) == 0:
        a_obs = (
            f"No Career Chat interactions were recorded for {tester_name} during {period_label}. "
            "Lack of chat activity is not interpreted as poor technical performance; work delivery evidence below "
            "is drawn directly from live COE Hub telemetry."
        )
    else:
        sample_topics = [t.title for t in career_threads if t.id in active_thread_ids_in_period][:3]
        a_obs = (
            f"{tester_name} engaged in {len(active_thread_ids_in_period)} Career Mentoring thread(s) with "
            f"{len(user_career_msgs)} prompt(s) across {len(active_chat_dates)} active date(s) "
            f"({', '.join(active_chat_dates[:5])}). Threads included: {', '.join(sample_topics) or 'Career Mentoring'}. "
            f"Discussions covered {tech_discussions} technical topic(s), {product_discussions} product/improvement inquiry(ies), "
            f"and {progress_discussions} status/blocker check-in(s)."
        )

    unresolved_followups = []
    if prac_total > prac_done:
        unresolved_followups.append(f"{prac_total - prac_done} open MOiE stretch task(s)")
    if itr_total > itr_completed:
        unresolved_followups.append(f"{itr_total - itr_completed} incomplete iTransform module(s)")
    if blockers_count > 0:
        unresolved_followups.append(f"{blockers_count} reported COE Hub blocker(s)")

    section_a = {
        "observations": a_obs,
        "summary_table": [
            {"metric": "Total accessible Career Chat sessions", "observation": str(len(active_thread_ids_in_period))},
            {"metric": "Active Career Chat dates", "observation": ", ".join(active_chat_dates) if active_chat_dates else "None in this 15-day window"},
            {"metric": "Trainee-initiated Career prompts", "observation": f"{len(user_career_msgs)} message(s)"},
            {"metric": "MOiE mentor responses & nudges", "observation": f"{len(asst_career_msgs)} reply(ies); {prac_total} stretch task(s) recommended"},
            {"metric": "Technical discussions", "observation": f"{tech_discussions} prompt(s) referencing QA/engineering concepts"},
            {"metric": "Product / innovation discussions", "observation": f"{product_discussions} prompt(s) exploring improvements or workflows"},
            {"metric": "Progress / blocker discussions", "observation": f"{progress_discussions} prompt(s) + {dsr_submitted} COE Hub DSR(s)"},
            {"metric": "Unresolved follow-ups", "observation": "; ".join(unresolved_followups) if unresolved_followups else "None outstanding"},
        ],
        "engagement_quality": {
            "initiative": "Proactive Career Chat usage demonstrated" if len(user_career_msgs) >= 3 else ("Initial engagement observed" if len(user_career_msgs) > 0 else "No Career Chat sessions initiated yet"),
            "depth": f"{tech_discussions} technical and {product_discussions} product-oriented prompts recorded" if len(user_career_msgs) > 0 else "Insufficient chat evidence to score discussion depth",
            "progress_communication": f"{dsr_submitted} DSR submission(s) ({dsr_streak}-day streak) verified via COE Hub",
            "blocker_communication": f"{blockers_count} blocker(s) surfaced in COE Hub checkpoints" if blockers_count > 0 else "No active blockers raised in checkpoints",
        },
    }

    # Section B: Mentoring Guidance Adoption
    guidance_rows: List[Dict[str, str]] = []
    for t in practice_tasks[:4]:
        guidance_rows.append(
            {
                "recommendation": t.title,
                "response": "Tracked in Career Stretch Checklist",
                "action_taken": "Completed by tester" if t.is_completed else "Pending completion",
                "status": "Completed – self-reported" if t.is_completed else "In progress",
                "evidence": f"Completed at {t.completed_at.date().isoformat()}" if (t.is_completed and t.completed_at) else f"Due {t.due_date.isoformat() if t.due_date else 'Unscheduled'}",
            }
        )
    for enr in enrollments[:3]:
        title = enr.catalog_item.title if enr.catalog_item else "Recommended iTransform Course"
        st = (
            "Completed – evidence reviewed" if enr.status == "completed"
            else ("In progress" if enr.status == "in_progress" else "Not yet addressed")
        )
        guidance_rows.append(
            {
                "recommendation": f"Complete iTransform: {title}",
                "response": f"Enrolled ({enr.status})",
                "action_taken": f"{enr.progress_pct}% progress recorded",
                "status": st,
                "evidence": f"iTransform tracker ({enr.progress_pct}% done" + (f", score {enr.assignment_score}%" if enr.assignment_score is not None else "") + ")",
            }
        )
    if not guidance_rows:
        guidance_rows.append(
            {
                "recommendation": f"Focus 30–60 day growth on {top_gap_skill}",
                "response": "Onboarding baseline active",
                "action_taken": "Awaiting initial stretch task / course launch",
                "status": "Not yet addressed",
                "evidence": "Onboarding profile",
            }
        )

    section_b = {
        "rows": guidance_rows,
        "positive_evidence": [
            f"Completed {prac_done}/{prac_total} MOiE-suggested career stretch task(s)." if prac_total > 0 else "Onboarding roadmap initialized for Career Space.",
            f"Achieved {itr_avg_pct}% average completion across {itr_total} matched iTransform course(s)." if itr_total > 0 else "iTransform course catalog ready for enrollment.",
            f"Sustained a {dsr_streak}-day DSR reporting streak in COE Hub." if dsr_streak > 0 else "COE Hub work telemetry connected cleanly.",
        ],
        "evidence_gaps": [
            x for x in [
                "No Career Chat sessions recorded yet to verify qualitative reflection." if len(user_career_msgs) == 0 else "",
                f"{itr_total - itr_completed} recommended iTransform module(s) remain unfinished." if itr_total > itr_completed else "",
                "Lead 15-day pulse validation required to confirm real-world skill transfer.",
            ] if x
        ],
    }

    # Section C: Technical & Professional Development
    section_c = {
        "competencies": competencies,
        "interpretation": (
            f"Strongest observed baseline areas are {', '.join(k for k, v in skills_sorted[-2:]) or 'general QA'}. "
            f"Primary technical focus area remains {top_gap_skill}. "
            + (comparison["summary_line"] if comparison["has_previous"] else "This cycle establishes the initial L1–L5 audit baseline.")
        ),
    }

    # Section D: Task Ownership & Execution
    task_rows: List[Dict[str, str]] = []
    for item in task_items[:8]:
        st_raw = str(item.get("status") or "pending").lower()
        val_status = (
            "Completed – evidence reviewed (COE Hub)" if st_raw in ("submitted", "completed", "approved")
            else ("In progress (COE Hub)" if st_raw == "in_progress" else "Pending")
        )
        task_rows.append(
            {
                "task": str(item.get("change_summary") or item.get("task") or "Assigned COE Hub Task")[:120],
                "commitment": f"COE Hub Allocation ({item.get('task_type') or 'Sprint Task'})",
                "latest_update": f"Status: {st_raw.replace('_', ' ')}" + (f" · Growth note: {item.get('growth_note')}" if item.get("growth_note") else ""),
                "validation_status": val_status,
                "pending_action": "Verified in COE Hub" if st_raw in ("submitted", "completed", "approved") else "Complete delivery & log outcome in DSR",
            }
        )
    for b in recent_blockers[:3]:
        b_txt = str(b.get("blocker_details") or "").strip()
        if b_txt:
            task_rows.append(
                {
                    "task": f"Blocker: {b_txt[:100]}",
                    "commitment": "Checkpoint Blocker Escalation",
                    "latest_update": f"Reported on {b.get('created_at', 'recent checkpoint')[:10]}",
                    "validation_status": "Open blocker",
                    "pending_action": "Lead unblock / pair triage",
                }
            )
    if not task_rows:
        task_rows.append(
            {
                "task": "COE Hub Sprint Assignments",
                "commitment": f"Assigned to {project_name}",
                "latest_update": "No COE Hub tasks recorded in this 15-day window",
                "validation_status": "Not Assessed",
                "pending_action": "Confirm active sprint allocations in COE Hub",
            }
        )

    section_d = {
        "rows": task_rows,
        "assessment": (
            f"Verified COE Hub telemetry shows {tasks_submitted}/{tasks_total} task(s) completed ({task_completion_pct}%), "
            f"{tasks_in_progress} in progress, {tasks_pending} pending, and {blockers_count} reported blocker(s)."
        ),
    }

    # Section E: Innovation & Product Contribution
    innov_rows: List[Dict[str, str]] = []
    for g in career_goals[:3]:
        innov_rows.append(
            {
                "proposal": g.title,
                "problem": f"Closing skill/delivery gap in {g.category}",
                "expected_value": f"Target completion by {g.target_date.isoformat() if g.target_date else 'this quarter'}",
                "status": "Completed" if g.status == "completed" else f"In progress ({g.progress_pct}%)",
                "impact": f"Created by {'tester' if g.created_by == 'user' else 'MOiE mentor'} · {g.progress_pct}% progress",
            }
        )
    if product_discussions > 0:
        innov_rows.append(
            {
                "proposal": "Career Chat Workflow & Product Improvement Inquiries",
                "problem": "Identifying workflow optimizations beyond ticket execution",
                "expected_value": "Higher QA leverage and reusable team patterns",
                "status": "Discussed in Career Chat",
                "impact": f"{product_discussions} improvement-oriented prompt(s) observed",
            }
        )
    if not innov_rows:
        innov_rows.append(
            {
                "proposal": "No standalone innovation proposals recorded yet",
                "problem": "N/A",
                "expected_value": "Encourage 1 reusable QA improvement proposal next cycle",
                "status": "Not yet initiated",
                "impact": "None yet",
            }
        )
    section_e = {"rows": innov_rows}

    # Section F: Learning & Knowledge Application
    combined_chat_text = " ".join(m.content or "" for m in user_career_msgs)
    concepts_explored = [label for label, pat in _CONCEPT_KEYWORDS if re.search(pat, combined_chat_text, re.IGNORECASE)]
    for tr in career_tracks[:3]:
        if tr.track_name not in concepts_explored:
            concepts_explored.append(f"{tr.track_name} ({tr.progress_pct}%)")

    further_learning = [f"Close skill gap in {k} (currently {v}/5)" for k, v in skills_sorted if int(v) <= 2][:3]
    if not further_learning:
        further_learning = [f"Advance depth in {top_gap_skill} via hands-on sprint stretch work"]
    if itr_total > itr_completed:
        further_learning.append(f"Finish remaining {itr_total - itr_completed} assigned iTransform course(s) and verify with Lead")

    section_f = {
        "concepts_explored": concepts_explored,
        "practical_application": [
            f"Executed {ts_runs} TestSmith run(s) and gained approval on {ts_cases} test case(s)." if (ts_runs or ts_cases) else "Awaiting live TestSmith execution metrics in COE Hub.",
            f"Filed {bugs_reported} defect report(s) on {project_name}." if bugs_reported else "No defect reports logged in this 15-day window.",
            f"Completed {prac_done}/{prac_total} MOiE career stretch drill(s) and {itr_completed}/{itr_total} iTransform module(s).",
        ],
        "further_learning": further_learning,
    }

    # Section G: Mentoring Effectiveness
    section_g = {
        "doing_well": [
            "Grounding Career Mentor advice directly in live 15-day COE Hub tasks, DSR streaks, and Lead coaching notes.",
            "Enforcing hard privacy isolation (Personal Space excluded completely from all Lead reports and queries).",
            "Automatically matching iTransform courses and stretch tasks to onboarding skill gaps.",
        ],
        "gaps": [
            x for x in [
                "Trainee had zero Career Chat sessions in this window — mentor should prompt a lightweight weekly check-in." if len(user_career_msgs) == 0 else "",
                f"{prac_total - prac_done} stretch task(s) remain uncompleted — tighten scope into smaller 20-min steps." if prac_total > prac_done else "",
                "Cycle-over-cycle deltas require Lead 15-day pulse submission to confirm skill transfer on live deliverables.",
            ] if x
        ] or ["Mentoring cadence is active; continue verifying code/test artifacts during 15-day reviews."],
        "adjustments": [
            f"Prioritize hands-on sprint tasks targeting {top_gap_skill} over passive course watching.",
            "Ask the tester to share 1 concrete blocker or technical trade-off per week in Career Chat.",
            "Review iTransform progress during the 15-day pulse check-in and verify completed modules in 1 click.",
        ],
    }

    # Section H: Strengths, Development Gaps & Risks
    strengths = [
        x for x in [
            f"Strong COE Hub task completion ({tasks_submitted}/{tasks_total}, {task_completion_pct}%)." if task_completion_pct >= 65 and tasks_total > 0 else "",
            f"Reliable daily reporting habit ({dsr_streak}-day DSR streak)." if dsr_streak >= 3 else "",
            f"Baseline technical strength in {', '.join(k for k, v in skills_sorted if int(v) >= 4)[:80]}." if any(int(v) >= 4 for _, v in skills_sorted) else "",
            f"Active Career Chat engagement ({len(user_career_msgs)} prompts across {len(active_chat_dates)} days)." if len(user_career_msgs) >= 2 else "",
            f"Consistent Lead-rated domain mastery ({profile.domain_knowledge_pct}%)." if (profile.domain_knowledge_pct or 0) >= 65 else "",
        ] if x
    ] or ["Onboarded to MOiE Career Space with clear baseline expectations."]

    opportunities = [
        f"Strengthen {top_gap_skill} (currently rated {skills_sorted[0][1]}/5 on Lead radar)." if skills_sorted else f"Build depth in {top_gap_skill}.",
        f"Increase iTransform course completion from {itr_avg_pct}% to >= 80%." if itr_total > 0 and itr_avg_pct < 80 else "Apply learned course techniques to a live sprint deliverable.",
        "Increase regular Career Chat check-ins to surface blockers early and convert advice into measurable goals." if len(user_career_msgs) < 3 else "Translate Career Chat discussions into reusable team QA artifacts.",
    ]

    exec_risks: List[Dict[str, str]] = []
    if blockers_count > 0:
        exec_risks.append({
            "risk": "Unresolved delivery blockers",
            "evidence": f"{blockers_count} blocker(s) logged in COE Hub checkpoints",
            "response": "Triage blockers in next standup and pair on root cause",
        })
    if task_completion_pct < 50 and tasks_total > 0:
        exec_risks.append({
            "risk": "Low sprint task closure rate",
            "evidence": f"Only {tasks_submitted}/{tasks_total} tasks submitted ({task_completion_pct}%)",
            "response": "Break large allocations into smaller milestones with mid-sprint checkpoints",
        })
    if comparison.get("decreased"):
        top_dec = ", ".join(x["metric"] for x in comparison["decreased"][:3])
        exec_risks.append({
            "risk": "Cycle-over-cycle regression",
            "evidence": f"Decreased vs Cycle #{comparison['previous_cycle_number']}: {top_dec}",
            "response": "Discuss root cause during 15-day pulse check-in and rebalance workload",
        })
    if not exec_risks:
        exec_risks.append({
            "risk": "Validation & transfer gap",
            "evidence": "Self-reported course/stretch progress needs Lead verification on live PRs/runs",
            "response": "Use the 15-day pulse check-in to verify real-world application",
        })

    section_h = {
        "strengths": strengths,
        "opportunities": opportunities,
        "execution_risks": exec_risks,
        "engagement_risk": (
            "Zero Career Chat sessions recorded in this 15-day window — encourage a short weekly mentoring reflection."
            if len(user_career_msgs) == 0
            else f"Active on {len(active_chat_dates)} day(s) in Career Chat and {dsr_submitted} DSR day(s) in COE Hub."
        ),
        "potential": f"Strong trajectory toward {profile.productivity_target_pct or 85}% target velocity and deeper ownership of {', '.join(focus_tags[:2]) or top_gap_skill}.",
    }

    # Section I: Next 30-Day Development Plan
    next_itr_title = (
        next((e.catalog_item.title for e in enrollments if e.status != "completed" and e.catalog_item), None)
        or f"Targeted {top_gap_skill} Lab"
    )
    section_i = {
        "period": f"{_fmt_date(end_date + timedelta(days=1))} – {_fmt_date(end_date + timedelta(days=30))}",
        "objectives": [
            {
                "priority": "1 – High",
                "objective": f"Close primary technical gap: {top_gap_skill}",
                "action": f"Pair on 1 sprint task requiring {top_gap_skill} and complete '{next_itr_title}'",
                "expected_outcome": f"Raise {top_gap_skill} rating by +1 level by next 15-day cycle",
                "success_measure": "Lead-verified deliverable in COE Hub + >= 80% course completion",
            },
            {
                "priority": "2 – High",
                "objective": "Sustain sprint delivery & DSR consistency",
                "action": "Maintain >= 80% on-time task closure and submit daily DSRs with clear outcomes/blockers",
                "expected_outcome": "Predictable sprint execution and faster blocker resolution",
                "success_measure": ">= 80% task completion rate & >= 5-day DSR streak",
            },
            {
                "priority": "3 – Medium",
                "objective": "Apply mentoring guidance in active work",
                "action": "Complete assigned MOiE Career Stretch tasks and run 1 weekly Career Chat check-in",
                "expected_outcome": "Continuous closed-loop coaching tied to live sprint tasks",
                "success_measure": "100% of assigned stretch drills closed + >= 4 weekly check-ins",
            },
            {
                "priority": "4 – Medium",
                "objective": "Elevate QA depth & documentation quality",
                "action": "Include crisp root-cause notes in Bugsy/COE Hub defects and peer-reviewed test cases in TestSmith",
                "expected_outcome": "Higher first-pass approval rate and lower rework",
                "success_measure": ">= 90% test-case approval & positive Lead bug-quality delta",
            },
            {
                "priority": "5 – Medium",
                "objective": "Contribute 1 reusable QA improvement",
                "action": "Propose 1 repeatable checklist, fixture, or workflow improvement for the team",
                "expected_outcome": "Shift from ticket execution to proactive team impact",
                "success_measure": "1 documented team improvement reviewed by Project Lead",
            },
        ],
    }

    # Section J: Manager Executive Summary (optionally enriched by Ollama)
    llm_commentary = (
        _try_ollama_executive_commentary(tester_name, period_label, overall_assessment, metrics, comparison, focus_tags)
        if use_llm
        else None
    )
    fallback_commentary = (
        f"During {period_label} on {project_name}, {tester_name} completed {tasks_submitted}/{tasks_total} COE Hub tasks "
        f"({task_completion_pct}%), maintained a {dsr_streak}-day DSR streak, executed {ts_runs} TestSmith run(s), "
        f"and logged {len(user_career_msgs)} Career Chat mentoring prompt(s). "
        f"{comparison['summary_line']} "
        f"Recommended next focus is closing the {top_gap_skill} gap and verifying iTransform progress during the 15-day pulse check-in."
    )
    section_j = {
        "overall_assessment": overall_assessment,
        "commentary": llm_commentary or fallback_commentary,
        "rationale": rationale,
        "highlights": strengths[:3],
        "pending_commitments": unresolved_followups or ["Complete next 15-day Lead pulse check-in"],
        "recommended_focus": f"Focus the next 15–30 days on {top_gap_skill}, clearing active blockers, and completing '{next_itr_title}'.",
    }

    # Manager Attention Required
    review_areas = [
        {
            "title": "15-Day Delta Calibration",
            "detail": (
                f"Review the {len(comparison['improved'])} improved (↑) and {len(comparison['decreased'])} decreased (↓) metrics "
                "from this cycle and submit your 15-day pulse scores."
                if comparison["has_previous"]
                else f"Validate this baseline cycle for {tester_name} and submit Cycle #1 15-day pulse scores."
            ),
        },
        {
            "title": f"Skill Gap Sponsorship ({top_gap_skill})",
            "detail": f"Allocate 1 low-risk stretch task involving {top_gap_skill} paired with a brief review.",
        },
        {
            "title": "Blockers & Upskilling Verification",
            "detail": (
                f"Triage {blockers_count} active COE Hub blocker(s) and verify iTransform completions in 1 click."
                if blockers_count > 0
                else f"Verify progress on {itr_total} assigned iTransform course(s) ({itr_avg_pct}% avg)."
            ),
        },
    ]
    manager_attention = {
        "review_areas": review_areas,
        "pending_commitments": unresolved_followups or ["No overdue commitments — schedule next 15-day review."],
        "top_30d_objective": f"Demonstrate measurable improvement in {top_gap_skill} via 1 Lead-verified COE Hub deliverable and >= 80% completion of '{next_itr_title}'.",
        "lead_feedback_status": (
            f"Last 15-day cycle submitted on {feedback_cycles[0].submitted_at.date().isoformat()}"
            if feedback_cycles and feedback_cycles[0].status == "submitted" and feedback_cycles[0].submitted_at
            else "Awaiting Lead 15-day pulse check-in"
        ),
    }

    report_payload: Dict[str, Any] = {
        "header": {
            "title": f"AI Mentoring Progress & Interaction Audit – {tester_name}",
            "framework": "Sampath AI Mentoring Framework · MOiE 15-Day Auto-Audit",
            "trainee_name": tester_name,
            "trainee_email": user_info.get("email", ""),
            "project_name": project_name,
            "project_code": project_code,
            "cycle_number": cycle_number,
            "reporting_period": period_label,
            "assessment_type": "Automated 15-day evidence-based career review",
            "overall_assessment": overall_assessment,
            "privacy_note": "Career telemetry & Career Chat only — Personal Space is strictly excluded and never queried.",
        },
        "evidence_scope": {
            "summary": (
                f"This report synthesizes verified 15-day COE Hub work telemetry ({coe_ctx.get('source', 'live')}), "
                "Lead onboarding & 15-day pulse baselines, iTransform course progress, and Career-scoped MOiE mentoring interactions."
            ),
            "categories": [
                "Work telemetry evidence: Verified COE Hub tasks, DSRs, TestSmith runs, bugs, and blockers.",
                "Conversation evidence: Dated Career-scoped MOiE mentoring threads only (Personal Space excluded).",
                "Lead calibration evidence: 13-dimension onboarding profile and 15-day feedback cycles.",
                "Not Assessed: Competencies lacking direct observed evidence are explicitly marked rather than assumed.",
            ],
            "limitations": [
                f"Reporting window covers {period_label} (15 days).",
                "Personal Space chats, goals, and habits are excluded by hard privacy firewall (PrivacyPolicyGuard).",
                "Source code PR quality outside COE Hub/TestSmith is not directly audited.",
                "Self-reported MOiE stretch tasks are distinguished from COE Hub-verified deliveries.",
            ],
        },
        "cycle_comparison": comparison,
        "metrics_snapshot": metrics,
        "section_a": section_a,
        "section_b": section_b,
        "section_c": section_c,
        "section_d": section_d,
        "section_e": section_e,
        "section_f": section_f,
        "section_g": section_g,
        "section_h": section_h,
        "section_i": section_i,
        "section_j": section_j,
        "manager_attention": manager_attention,
    }

    md = _render_markdown(report_payload)
    now = datetime.now(timezone.utc)

    if target_report is None:
        target_report = MoieAuditReport(
            user_id=profile.tester_id,
            coe_project_id=profile.coe_project_id,
            onboarding_profile_id=profile.id,
            cycle_number=cycle_number,
            period_start=start_date,
            period_end=end_date,
            overall_assessment=overall_assessment,
            metrics_snapshot=metrics,
            comparison_json=comparison,
            report_json=report_payload,
            report_markdown=md,
            generated_by=generated_by,
            generated_at=now,
        )
        db.add(target_report)
    else:
        target_report.period_start = start_date
        target_report.period_end = end_date
        target_report.overall_assessment = overall_assessment
        target_report.metrics_snapshot = metrics
        target_report.comparison_json = comparison
        target_report.report_json = report_payload
        target_report.report_markdown = md
        target_report.generated_by = generated_by
        target_report.generated_at = now

    db.commit()
    db.refresh(target_report)
    return target_report


def serialize_audit_report_summary(r: MoieAuditReport) -> Dict[str, Any]:
    comp = r.comparison_json or {}
    return {
        "id": str(r.id),
        "user_id": str(r.user_id),
        "coe_project_id": str(r.coe_project_id),
        "cycle_number": r.cycle_number,
        "period_start": r.period_start.isoformat(),
        "period_end": r.period_end.isoformat(),
        "reporting_period": f"{_fmt_date(r.period_start)} – {_fmt_date(r.period_end)}",
        "overall_assessment": r.overall_assessment,
        "improved_count": len(comp.get("improved") or []),
        "decreased_count": len(comp.get("decreased") or []),
        "comparison_summary": comp.get("summary_line", ""),
        "generated_by": r.generated_by,
        "generated_at": r.generated_at.isoformat() if r.generated_at else None,
    }


def serialize_audit_report_full(r: MoieAuditReport) -> Dict[str, Any]:
    return {
        **serialize_audit_report_summary(r),
        "metrics_snapshot": r.metrics_snapshot or {},
        "comparison": r.comparison_json or {},
        "report": r.report_json or {},
        "markdown": r.report_markdown or "",
    }


def render_audit_report_html(r: MoieAuditReport) -> str:
    """Render a crisp, print/PDF-ready white-paper HTML document matching the manager audit format."""
    rep = r.report_json or {}
    h = rep.get("header") or {}
    ev = rep.get("evidence_scope") or {}
    comp = rep.get("cycle_comparison") or {}
    sa = rep.get("section_a") or {}
    sb = rep.get("section_b") or {}
    sc = rep.get("section_c") or {}
    sd = rep.get("section_d") or {}
    se = rep.get("section_e") or {}
    sf = rep.get("section_f") or {}
    sg = rep.get("section_g") or {}
    sh = rep.get("section_h") or {}
    si = rep.get("section_i") or {}
    sj = rep.get("section_j") or {}
    ma = rep.get("manager_attention") or {}

    def e(val: Any) -> str:
        return html.escape(str(val if val is not None else ""))

    def table_html(headers: List[str], rows: List[List[str]]) -> str:
        ths = "".join(f"<th>{e(x)}</th>" for x in headers)
        trs = "".join(
            "<tr>" + "".join(f"<td>{cell}</td>" for cell in row) + "</tr>"
            for row in rows
        )
        return f"<table><thead><tr>{ths}</tr></thead><tbody>{trs}</tbody></table>"

    def delta_pill(direction: str, label: str) -> str:
        cls = "pill-up" if direction == "up" else ("pill-down" if direction == "down" else "pill-same")
        arrow = "↑ " if direction == "up" else ("↓ " if direction == "down" else "→ ")
        return f'<span class="pill {cls}">{arrow}{e(label)}</span>'

    comp_block = f"<p>{e(comp.get('summary_line', ''))}</p>"
    if comp.get("has_previous"):
        imp_items = "".join(
            f"<li>{delta_pill('up', x['delta_label'])} <b>{e(x['metric'])}</b>: {e(x['before'])} → {e(x['after'])}</li>"
            for x in (comp.get("improved") or [])
        ) or "<li>No metric improvements recorded compared to the previous cycle.</li>"
        dec_items = "".join(
            f"<li>{delta_pill('down', x['delta_label'])} <b>{e(x['metric'])}</b>: {e(x['before'])} → {e(x['after'])}</li>"
            for x in (comp.get("decreased") or [])
        ) or "<li>No regressions recorded compared to the previous cycle.</li>"
        comp_block += (
            '<div class="delta-grid">'
            f'<div class="delta-box up"><h4>What Improved (↑)</h4><ul>{imp_items}</ul></div>'
            f'<div class="delta-box down"><h4>What Decreased / Regressed (↓)</h4><ul>{dec_items}</ul></div>'
            "</div>"
        )

    sec_a_tbl = table_html(
        ["Metric", "Observation"],
        [[e(row["metric"]), e(row["observation"])] for row in (sa.get("summary_table") or [])],
    )
    sec_b_tbl = table_html(
        ["Mentoring Recommendation", "Trainee's Response", "Action Taken", "Current Status", "Evidence"],
        [[e(x["recommendation"]), e(x["response"]), e(x["action_taken"]), e(x["status"]), e(x["evidence"])] for x in (sb.get("rows") or [])],
    )
    sec_c_tbl = table_html(
        ["Competency", "Initial Evidence", "Latest Evidence", "Current Maturity", "Change", "Progress"],
        [
            [
                e(x["competency"]),
                e(x["initial_evidence"]),
                e(x["latest_evidence"]),
                e(x["current_maturity"]),
                delta_pill(
                    x.get("direction", "same"),
                    f"+{x['delta']}" if (x.get("delta") or 0) > 0 else (str(x["delta"]) if (x.get("delta") or 0) < 0 else ("Same" if x.get("delta") == 0 else "Baseline")),
                ),
                e(x["progress"]),
            ]
            for x in (sc.get("competencies") or [])
        ],
    )
    sec_d_tbl = table_html(
        ["Task / Activity", "Commitment", "Latest Update", "Validation Status", "Pending Action"],
        [[e(x["task"]), e(x["commitment"]), e(x["latest_update"]), e(x["validation_status"]), e(x["pending_action"])] for x in (sd.get("rows") or [])],
    )
    sec_e_tbl = table_html(
        ["Innovation / Proposal", "Problem Addressed", "Expected Value", "Current Status", "Demonstrated Impact"],
        [[e(x["proposal"]), e(x["problem"]), e(x["expected_value"]), e(x["status"]), e(x["impact"])] for x in (se.get("rows") or [])],
    )
    sec_h_tbl = table_html(
        ["Risk", "Evidence", "Recommended Response"],
        [[e(x["risk"]), e(x["evidence"]), e(x["response"])] for x in (sh.get("execution_risks") or [])],
    )
    sec_i_tbl = table_html(
        ["Priority", "Development Objective", "Recommended Action", "Expected Outcome", "Success Measure"],
        [[e(x["priority"]), e(x["objective"]), e(x["action"]), e(x["expected_outcome"]), e(x["success_measure"])] for x in (si.get("objectives") or [])],
    )

    def ul(items: List[str]) -> str:
        return "<ul>" + "".join(f"<li>{e(i)}</li>" for i in (items or [])) + "</ul>"

    review_ol = "<ol>" + "".join(
        f"<li><b>{e(a['title'])}:</b> {e(a['detail'])}</li>" for a in (ma.get("review_areas") or [])
    ) + "</ol>"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>{e(h.get('title', 'MOiE 15-Day Audit Report'))}</title>
<style>
  body {{ font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif; color: #111827; background: #f8fafc; margin: 0; padding: 28px 18px; line-height: 1.55; }}
  .doc {{ max-width: 900px; margin: 0 auto; background: #ffffff; padding: 44px 52px; border-radius: 10px; box-shadow: 0 6px 28px rgba(15,23,42,0.08); }}
  .toolbar {{ max-width: 900px; margin: 0 auto 14px; display: flex; justify-content: flex-end; gap: 10px; }}
  .print-btn {{ background: #111827; color: #fff; border: none; padding: 9px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 13px; }}
  h1 {{ font-size: 22px; margin: 0 0 12px; color: #0f172a; }}
  h2 {{ font-size: 14.5px; text-transform: uppercase; letter-spacing: 0.04em; color: #0f172a; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 5px; margin: 28px 0 12px; page-break-after: avoid; }}
  h4 {{ margin: 0 0 8px; font-size: 13px; }}
  .meta {{ font-size: 13px; line-height: 1.7; border-bottom: 2px solid #94a3b8; padding-bottom: 14px; margin-bottom: 20px; }}
  .privacy {{ display: inline-block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 3px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600; margin-top: 6px; }}
  table {{ width: 100%; border-collapse: collapse; margin: 10px 0 16px; font-size: 12.2px; }}
  th {{ text-align: left; background: #f1f5f9; color: #0f172a; padding: 8px 9px; border-bottom: 1.5px solid #cbd5e1; font-weight: 700; }}
  td {{ padding: 8px 9px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }}
  .delta-grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 12px 0; }}
  .delta-box {{ border-radius: 8px; padding: 12px 14px; font-size: 12.5px; }}
  .delta-box.up {{ background: #ecfdf5; border: 1px solid #a7f3d0; }}
  .delta-box.down {{ background: #fef2f2; border: 1px solid #fecaca; }}
  .delta-box ul {{ margin: 0; padding-left: 18px; }}
  .delta-box li {{ margin-bottom: 4px; }}
  .pill {{ display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }}
  .pill-up {{ background: #dcfce7; color: #166534; }}
  .pill-down {{ background: #fee2e2; color: #991b1b; }}
  .pill-same {{ background: #f1f5f9; color: #475569; }}
  .exec-box {{ background: #f8fafc; border-left: 4px solid #4f46e5; padding: 14px 16px; border-radius: 6px; margin: 10px 0; }}
  @media print {{
    body {{ background: #fff; padding: 0; }}
    .toolbar {{ display: none; }}
    .doc {{ box-shadow: none; padding: 18px 24px; max-width: none; }}
  }}
</style>
</head>
<body>
  <div class="toolbar">
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="doc">
    <h1>{e(h.get('title'))}</h1>
    <div class="meta">
      <div><b>Manager Review:</b> {e(h.get('framework'))}</div>
      <div><b>Trainee:</b> {e(h.get('trainee_name'))} · <b>Project:</b> {e(h.get('project_name'))} ({e(h.get('project_code'))})</div>
      <div><b>Audit Cycle:</b> Cycle #{e(h.get('cycle_number'))} · <b>Reporting Period:</b> {e(h.get('reporting_period'))}</div>
      <div><b>Assessment Type:</b> {e(h.get('assessment_type'))}</div>
      <div><b>Overall Assessment:</b> <b>{e(h.get('overall_assessment'))}</b></div>
      <span class="privacy">✓ {e(h.get('privacy_note'))}</span>
    </div>

    <h2>15-Day Cycle Comparison — What Improved vs. What Decreased</h2>
    {comp_block}

    <h2>Evidence and Reporting Scope</h2>
    <p>{e(ev.get('summary'))}</p>
    {ul(ev.get('categories') or [])}
    <p><b>Reporting Limitations:</b></p>
    {ul(ev.get('limitations') or [])}

    <h2>SECTION A – INTERACTION AND ENGAGEMENT ANALYSIS</h2>
    <p>{e(sa.get('observations'))}</p>
    {sec_a_tbl}

    <h2>SECTION B – MENTORING GUIDANCE ADOPTION</h2>
    {sec_b_tbl}
    <p><b>Positive Evidence:</b></p>{ul(sb.get('positive_evidence') or [])}
    <p><b>Evidence Gaps:</b></p>{ul(sb.get('evidence_gaps') or [])}

    <h2>SECTION C – TECHNICAL AND PROFESSIONAL DEVELOPMENT</h2>
    {sec_c_tbl}
    <p><b>Development Interpretation:</b> {e(sc.get('interpretation'))}</p>

    <h2>SECTION D – TASK OWNERSHIP AND EXECUTION</h2>
    {sec_d_tbl}
    <p><b>Task Execution Assessment:</b> {e(sd.get('assessment'))}</p>

    <h2>SECTION E – INNOVATION AND PRODUCT CONTRIBUTION</h2>
    {sec_e_tbl}

    <h2>SECTION F – LEARNING AND KNOWLEDGE APPLICATION</h2>
    <p><b>Concepts Explored:</b> {e(', '.join(sf.get('concepts_explored') or []) or 'None recorded')}</p>
    <p><b>Practical Application:</b></p>{ul(sf.get('practical_application') or [])}
    <p><b>Areas Requiring Further Learning:</b></p>{ul(sf.get('further_learning') or [])}

    <h2>SECTION G – MENTORING EFFECTIVENESS</h2>
    <p><b>What the Mentoring Agent Is Doing Well:</b></p>{ul(sg.get('doing_well') or [])}
    <p><b>Where Effectiveness Is Not Yet Demonstrated:</b></p>{ul(sg.get('gaps') or [])}
    <p><b>Recommended Adjustments:</b></p>{ul(sg.get('adjustments') or [])}

    <h2>SECTION H – STRENGTHS, DEVELOPMENT GAPS AND RISKS</h2>
    <p><b>Demonstrated Strengths:</b></p>{ul(sh.get('strengths') or [])}
    <p><b>Development Opportunities:</b></p>{ul(sh.get('opportunities') or [])}
    {sec_h_tbl}
    <p><b>Engagement Assessment:</b> {e(sh.get('engagement_risk'))}</p>
    <p><b>Potential:</b> {e(sh.get('potential'))}</p>

    <h2>SECTION I – NEXT 30-DAY DEVELOPMENT PLAN</h2>
    <p><b>Plan Window:</b> {e(si.get('period'))}</p>
    {sec_i_tbl}

    <h2>SECTION J – MANAGER EXECUTIVE SUMMARY</h2>
    <div class="exec-box">
      <div><b>Overall Assessment: {e(sj.get('overall_assessment'))}</b></div>
      <p>{e(sj.get('commentary'))}</p>
      <div><b>Rationale:</b> {e(sj.get('rationale'))}</div>
    </div>
    <p><b>Recommended Focus (Next 30 Days):</b> {e(sj.get('recommended_focus'))}</p>

    <h2>MANAGER ATTENTION REQUIRED</h2>
    <p><b>Three Most Important Areas to Review:</b></p>
    {review_ol}
    <p><b>Pending Commitments Requiring Follow-Up:</b></p>
    {ul(ma.get('pending_commitments') or [])}
    <p><b>Single Highest-Priority Development Objective (Next 30 Days):</b> {e(ma.get('top_30d_objective'))}</p>
    <p><b>Lead Feedback Status:</b> {e(ma.get('lead_feedback_status'))}</p>
  </div>
</body>
</html>"""
