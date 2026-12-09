"""Pluggable iTransform Learning Platform Adapter (api | lti_xapi | fallback) + Course Matcher."""

from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode
from uuid import UUID

from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.models.itransform import MoieITransformCatalog, MoieITransformEnrollment
from backend.models.onboarding import MoieOnboardingProfile

DEFAULT_ITRANSFORM_CATALOG: List[Dict[str, Any]] = [
    {
        "external_course_id": "ITR-API-101",
        "title": "Modern REST & GraphQL API Testing Mastery",
        "description": "Contract validation, auth token rotation edge cases, schema assertions, and automated Postman/Pytest suites.",
        "course_type": "course",
        "level": "beginner",
        "skill_tags": ["API Testing", "Security & Auth QA", "Automation"],
        "total_lessons": 18,
        "estimated_hours": 5.5,
        "deep_link_url": "https://itransform.example.com/courses/ITR-API-101",
    },
    {
        "external_course_id": "ITR-PW-201",
        "title": "Playwright E2E Automation & Resilient Locators Lab",
        "description": "Hands-on lab building flaky-free Page Object fixtures, network mocking, trace debugging, and CI parallelization.",
        "course_type": "lab",
        "level": "intermediate",
        "skill_tags": ["Playwright Automation", "Automation", "CI/CD & DevOps QA"],
        "total_lessons": 14,
        "estimated_hours": 6.0,
        "deep_link_url": "https://itransform.example.com/labs/ITR-PW-201",
    },
    {
        "external_course_id": "ITR-PW-101",
        "title": "Playwright Foundations for Manual QA Engineers",
        "description": "Step-by-step guided transition from manual test execution to TypeScript Playwright scripts.",
        "course_type": "course",
        "level": "beginner",
        "skill_tags": ["Playwright Automation", "Automation", "Test Case Design"],
        "total_lessons": 20,
        "estimated_hours": 7.0,
        "deep_link_url": "https://itransform.example.com/courses/ITR-PW-101",
    },
    {
        "external_course_id": "ITR-SEC-202",
        "title": "OWASP API Security & RBAC Vulnerability Drills",
        "description": "Practical graded assignment testing JWT expiry, IDOR isolation, broken object-level auth, and webhook replay protection.",
        "course_type": "assignment",
        "level": "intermediate",
        "skill_tags": ["Security & Auth QA", "API Testing", "Bug Root-Cause Analysis"],
        "total_lessons": 10,
        "estimated_hours": 4.0,
        "deep_link_url": "https://itransform.example.com/assignments/ITR-SEC-202",
    },
    {
        "external_course_id": "ITR-BUG-105",
        "title": "Root-Cause Bug Investigation & HAR/Log Forensics",
        "description": "Drill-based workshop on capturing deterministic repro steps, browser HAR traces, SQL diagnostics, and P1/P2 severity triage.",
        "course_type": "assignment",
        "level": "beginner",
        "skill_tags": ["Bug Root-Cause Analysis", "Bug Quality", "Test Case Design"],
        "total_lessons": 12,
        "estimated_hours": 3.5,
        "deep_link_url": "https://itransform.example.com/assignments/ITR-BUG-105",
    },
    {
        "external_course_id": "ITR-PERF-301",
        "title": "Performance & Load Testing with k6 & Latency Profiling",
        "description": "Advanced hands-on lab authoring load profiles, identifying p95 tail-latency spikes, and DB contention diagnostics.",
        "course_type": "lab",
        "level": "advanced",
        "skill_tags": ["Performance & Load QA", "API Testing"],
        "total_lessons": 16,
        "estimated_hours": 8.0,
        "deep_link_url": "https://itransform.example.com/labs/ITR-PERF-301",
    },
    {
        "external_course_id": "ITR-COMM-102",
        "title": "High-Clarity QA Communication, DSRs & Stakeholder Reporting",
        "description": "Structured crisp DSR writing, blocker escalation templates, and concise defect storytelling for engineering teams.",
        "course_type": "course",
        "level": "beginner",
        "skill_tags": ["Communication", "Leadership Prep", "Team Bonding"],
        "total_lessons": 8,
        "estimated_hours": 2.5,
        "deep_link_url": "https://itransform.example.com/courses/ITR-COMM-102",
    },
    {
        "external_course_id": "ITR-TCD-204",
        "title": "Risk-Based Test Design & Boundary Matrix Architecture",
        "description": "Advanced combinatorial testing, negative payload matrices, and exploratory charter writing for complex enterprise apps.",
        "course_type": "course",
        "level": "advanced",
        "skill_tags": ["Test Case Design", "Domain Mastery", "Leadership Prep"],
        "total_lessons": 15,
        "estimated_hours": 5.0,
        "deep_link_url": "https://itransform.example.com/courses/ITR-TCD-204",
    },
]

_STYLE_TO_COURSE_TYPE = {
    "video_courses": "course",
    "docs_guides": "course",
    "hands_on_labs": "lab",
    "pair_testing": "lab",
    "bug_drills": "assignment",
}


class ITransformSyncAdapter(ABC):
    """Pluggable adapter interface for iTransform progress synchronization."""

    mode: str = "fallback"

    @abstractmethod
    def build_launch_url(self, catalog_item: MoieITransformCatalog, enrollment_id: UUID) -> str:
        raise NotImplementedError

    @abstractmethod
    def sync_enrollment_progress(
        self,
        db: Session,
        enrollment: MoieITransformEnrollment,
        payload: Dict[str, Any],
    ) -> MoieITransformEnrollment:
        raise NotImplementedError


class FallbackITransformAdapter(ITransformSyncAdapter):
    """Phase 1/2 out-of-the-box adapter: local catalog + outbound launch tracking + manual/verified updates."""

    mode = "fallback"

    def build_launch_url(self, catalog_item: MoieITransformCatalog, enrollment_id: UUID) -> str:
        base = get_settings().ITRANSFORM_BASE_URL.rstrip("/")
        qs = urlencode(
            {
                "course_id": catalog_item.external_course_id,
                "ref": "moie",
                "enrollment_id": str(enrollment_id),
            }
        )
        return f"{base}/launch?{qs}"

    def sync_enrollment_progress(
        self,
        db: Session,
        enrollment: MoieITransformEnrollment,
        payload: Dict[str, Any],
    ) -> MoieITransformEnrollment:
        now = datetime.now(timezone.utc)
        catalog = enrollment.catalog_item
        total = max(1, catalog.total_lessons if catalog else 1)

        if "lessons_completed" in payload and payload["lessons_completed"] is not None:
            done = max(0, min(int(payload["lessons_completed"]), total))
            enrollment.lessons_completed = done
            enrollment.progress_pct = int(round((done / total) * 100))
        elif "progress_pct" in payload and payload["progress_pct"] is not None:
            pct = max(0, min(int(payload["progress_pct"]), 100))
            enrollment.progress_pct = pct
            enrollment.lessons_completed = int(round((pct / 100.0) * total))

        if "assignment_score" in payload and payload["assignment_score"] is not None:
            enrollment.assignment_score = float(payload["assignment_score"])
        if "certificate_url" in payload and payload["certificate_url"]:
            enrollment.certificate_url = str(payload["certificate_url"])

        if enrollment.progress_pct >= 100 or payload.get("status") == "completed":
            enrollment.status = "completed"
            enrollment.progress_pct = 100
            enrollment.lessons_completed = total
            enrollment.completed_at = enrollment.completed_at or now
        elif enrollment.progress_pct > 0 or enrollment.launched_at is not None:
            enrollment.status = "in_progress"

        enrollment.last_synced_at = now
        db.commit()
        db.refresh(enrollment)
        return enrollment


class ApiITransformAdapter(FallbackITransformAdapter):
    """REST API + Webhook adapter when iTransform credentials are configured."""

    mode = "api"


class LtiXapiITransformAdapter(FallbackITransformAdapter):
    """LTI Advantage / xAPI grade & completion callback adapter."""

    mode = "lti_xapi"


def get_itransform_adapter() -> ITransformSyncAdapter:
    mode = get_settings().ITRANSFORM_SYNC_MODE.lower()
    if mode == "api":
        return ApiITransformAdapter()
    if mode == "lti_xapi":
        return LtiXapiITransformAdapter()
    return FallbackITransformAdapter()


def seed_itransform_catalog(db: Session) -> int:
    """Idempotently seed default iTransform catalog courses/labs/assignments."""
    inserted = 0
    for item in DEFAULT_ITRANSFORM_CATALOG:
        exists = (
            db.query(MoieITransformCatalog)
            .filter(MoieITransformCatalog.external_course_id == item["external_course_id"])
            .first()
        )
        if not exists:
            db.add(MoieITransformCatalog(**item))
            inserted += 1
    if inserted:
        db.commit()
    return inserted


def recommend_courses_for_profile(
    db: Session,
    profile: MoieOnboardingProfile,
    coe_context: Optional[Dict[str, Any]] = None,
    limit: int = 3,
) -> List[MoieITransformEnrollment]:
    """Match & enroll top iTransform courses/labs/assignments for a tester's onboarding profile."""
    seed_itransform_catalog(db)
    catalog_items = db.query(MoieITransformCatalog).all()

    focus_tags = {t.lower() for t in (profile.growth_focus_tags or [])}
    skill_gaps = {
        skill.lower()
        for skill, score in (profile.technical_skills_json or {}).items()
        if isinstance(score, (int, float)) and score <= 2
    }
    if coe_context:
        for mark in coe_context.get("skills", {}).get("marks", []):
            if mark.get("level", 3) <= 2:
                skill_gaps.add(str(mark.get("skill_name", "")).lower())

    preferred_types = {
        _STYLE_TO_COURSE_TYPE[s]
        for s in (profile.learning_styles or [])
        if s in _STYLE_TO_COURSE_TYPE
    }
    tier = (profile.experience_tier or "beginner").lower()

    scored: List[tuple[float, MoieITransformCatalog]] = []
    for item in catalog_items:
        score = 0.0
        item_tags = {t.lower() for t in (item.skill_tags or [])}
        # Focus tag & skill gap overlap
        score += 3.5 * len(item_tags & focus_tags)
        score += 3.0 * len(item_tags & skill_gaps)
        # Experience tier match
        if item.level.lower() == tier:
            score += 2.5
        elif tier == "beginner" and item.level.lower() == "intermediate":
            score += 0.5
        elif tier == "intermediate" and item.level.lower() in ("beginner", "advanced"):
            score += 1.0
        # Learning style format alignment
        if item.course_type.lower() in preferred_types:
            score += 2.0
        # Low communication or bug quality boost
        if (profile.communication_score or 5) <= 2 and "communication" in item_tags:
            score += 3.0
        if (profile.bug_quality_score or 5) <= 2 and (
            "bug quality" in item_tags or "bug root-cause analysis" in item_tags
        ):
            score += 3.0

        scored.append((score, item))

    scored.sort(key=lambda pair: (-pair[0], pair[1].external_course_id))
    selected = [item for _, item in scored[:limit]]

    enrollments: List[MoieITransformEnrollment] = []
    due = date.today() + timedelta(days=14)
    for item in selected:
        existing = (
            db.query(MoieITransformEnrollment)
            .filter(
                MoieITransformEnrollment.user_id == profile.tester_id,
                MoieITransformEnrollment.catalog_id == item.id,
            )
            .first()
        )
        if existing:
            enrollments.append(existing)
            continue

        enr = MoieITransformEnrollment(
            user_id=profile.tester_id,
            coe_project_id=profile.coe_project_id,
            catalog_id=item.id,
            assigned_by="moie_agent",
            status="recommended",
            lessons_completed=0,
            progress_pct=0,
            due_date=due,
        )
        db.add(enr)
        enrollments.append(enr)

    db.commit()
    for e in enrollments:
        db.refresh(e)
    return enrollments
