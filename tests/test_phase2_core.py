"""Comprehensive Phase 2 test suite for MOiE Mentoring Platform.

Covers:
1. Shared COE Hub HS256 JWT Auth + login/me + demo accounts
2. Hard PrivacyPolicyGuard isolation (personal vs career at API & ORM layer)
3. HMAC-SHA256 Webhook verification + all 5 COE Hub event handlers
4. Roster sync + Gated Onboarding lifecycle (pending_onboarding -> active)
5. All 13 Multi-Visual Onboarding Dimensions validation + Initialization Pipeline
   (Top 3 Skill Tracks, Career Goal/Practice Tasks, iTransform Matching, 15-Day Cycle)
6. 15-Day Delta Feedback computation & agent recalibration
7. iTransform fallback catalog, deep-link launch, and progress sync
"""

from __future__ import annotations

import json
import os
import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Ensure mock mode during deterministic unit/integration tests
os.environ["COE_HUB_MODE"] = "mock"
os.environ["DATABASE_URL"] = "sqlite://"

from backend.auth import create_access_token
from backend.database import Base, get_db
from backend.main import app
from backend.models import (
    MoieGoal,
    MoieITransformEnrollment,
    MoieLeadFeedbackCycle,
    MoieOnboardingProfile,
    MoiePersonalTask,
    MoieSkillTrack,
    MoieWeeklyDigest,
)
from backend.services.coe_hub_client import (
    MOCK_ADMIN_ID,
    MOCK_LEAD_BADARI_ID,
    MOCK_LEAD_HARIEDH_ID,
    MOCK_PROJECT_AIDEV_ID,
    MOCK_TESTER_ASH_ID,
    MOCK_TESTER_MADHU_ID,
)
from backend.services.onboarding_service import sync_roster_from_coe_hub
from backend.services.webhook_handler import compute_hmac_signature


@pytest.fixture()
def test_db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client(test_db):
    def override_get_db():
        try:
            yield test_db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    # Seed roster cleanly for each test
    sync_roster_from_coe_hub(test_db)
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _auth_header(user_id, role: str) -> dict:
    token = create_access_token(user_id, role)
    return {"Authorization": f"Bearer {token}"}


def _valid_13_dim_payload() -> dict:
    return {
        "coe_project_id": str(MOCK_PROJECT_AIDEV_ID),
        "productivity_baseline_pct": 62,
        "productivity_target_pct": 88,
        "proactiveness_score": 4,
        "communication_score": 3,
        "experience_tier": "intermediate",
        "team_bonding_score": 4,
        "technical_skills_json": {
            "API Testing": 4,
            "Playwright Automation": 2,
            "Test Case Design": 4,
            "Security & Auth QA": 2,
            "Bug Root-Cause Analysis": 3,
        },
        "domain_knowledge_pct": 70,
        "bug_quality_score": 4,
        "time_reliability_score": 5,
        "adaptability_score": 4,
        "learning_styles": ["hands_on_labs", "bug_drills"],
        "growth_focus_tags": ["Playwright Automation", "Security & Auth QA"],
        "lead_notes": "Strengths: thorough API edge cases. Blind Spots: Playwright fixtures.",
    }


def test_shared_auth_login_and_me(client):
    resp = client.post(
        "/api/auth/login",
        json={"email": "ash@qa.local", "password": "password123"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["role"] == "tester"
    assert body["user_id"] == str(MOCK_TESTER_ASH_ID)
    assert "access_token" in body

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    me_body = me.json()
    assert me_body["career_agent_status"] == "pending_onboarding"
    assert me_body["career_unlocked"] is False


def test_gated_onboarding_blocks_career_until_lead_submits_but_allows_personal(client, test_db):
    ash_headers = _auth_header(MOCK_TESTER_ASH_ID, "tester")

    # 1. Career tab is locked while pending_onboarding
    career_before = client.get("/api/dashboard?scope=career", headers=ash_headers)
    assert career_before.status_code == 200
    assert career_before.json()["locked"] is True

    # 2. Personal tab works immediately from Day 1!
    g_resp = client.post(
        "/api/personal/goals",
        headers=ash_headers,
        json={"title": "Practice mindfulness 15m", "category": "Wellness"},
    )
    assert g_resp.status_code == 201
    t_resp = client.post(
        "/api/personal/tasks",
        headers=ash_headers,
        json={"title": "Read 20 pages before sleep", "category": "Habit"},
    )
    assert t_resp.status_code == 201
    task_id = t_resp.json()["id"]

    tick = client.patch(
        f"/api/personal/tasks/{task_id}",
        headers=ash_headers,
        json={"is_completed": True},
    )
    assert tick.status_code == 200
    assert tick.json()["is_completed"] is True

    # 3. Lead submits 13-dimension onboarding profile -> unlocks Ash's Career Agent
    lead_headers = _auth_header(MOCK_LEAD_BADARI_ID, "project_lead")
    sub = client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}",
        headers=lead_headers,
        json=_valid_13_dim_payload(),
    )
    assert sub.status_code == 200
    res = sub.json()
    assert res["profile"]["status"] == "active"
    assert len(res["initialization"]["top_tracks"]) == 3
    assert len(res["initialization"]["recommended_courses"]) == 3

    # 4. Career dashboard is now unlocked with Top 3 Tracks + iTransform courses
    career_after = client.get("/api/dashboard?scope=career", headers=ash_headers)
    assert career_after.status_code == 200
    after_body = career_after.json()
    assert after_body["locked"] is False
    assert len(after_body["top_tracks"]) == 3
    assert len(after_body["itransform_courses"]) == 3

    # Verify Cycle 1 15-day feedback cycle scheduled
    cycle = test_db.query(MoieLeadFeedbackCycle).first()
    assert cycle is not None
    assert cycle.cycle_number == 1
    assert cycle.status == "pending"
    assert cycle.due_date > date.today()


def test_hard_privacy_policy_guard_blocks_lead_and_admin_from_personal(client, test_db):
    ash_headers = _auth_header(MOCK_TESTER_ASH_ID, "tester")
    lead_headers = _auth_header(MOCK_LEAD_BADARI_ID, "project_lead")
    admin_headers = _auth_header(MOCK_ADMIN_ID, "admin")
    madhu_headers = _auth_header(MOCK_TESTER_MADHU_ID, "tester")

    # Ash creates strictly private personal goal & task
    g = client.post(
        "/api/personal/goals",
        headers=ash_headers,
        json={"title": "Secret Personal Journal Goal"},
    ).json()
    t = client.post(
        "/api/personal/tasks",
        headers=ash_headers,
        json={"title": "Secret Personal Therapy Reminder"},
    ).json()

    # Lead & Admin attempting to read Ash's personal space -> HARD 403
    assert client.get(f"/api/personal/overview?user_id={MOCK_TESTER_ASH_ID}", headers=lead_headers).status_code == 403
    assert client.get(f"/api/personal/overview?user_id={MOCK_TESTER_ASH_ID}", headers=admin_headers).status_code == 403
    assert client.patch(f"/api/personal/goals/{g['id']}", headers=lead_headers, json={"progress_pct": 50}).status_code == 403
    assert client.patch(f"/api/personal/tasks/{t['id']}", headers=admin_headers, json={"is_completed": True}).status_code == 403
    assert client.delete(f"/api/personal/tasks/{t['id']}", headers=lead_headers).status_code == 403

    # Lead attempting to pass scope=personal to Teams endpoints -> HARD 403
    assert client.get("/api/teams/overview?scope=personal", headers=lead_headers).status_code == 403
    assert client.get(f"/api/teams/{MOCK_TESTER_ASH_ID}/progress?scope=personal", headers=lead_headers).status_code == 403

    # Tester attempting to access Teams endpoints -> HARD 403
    assert client.get("/api/teams/overview", headers=madhu_headers).status_code == 403
    assert client.get(f"/api/teams/{MOCK_TESTER_ASH_ID}/progress", headers=madhu_headers).status_code == 403

    # Lead reading Ash's career progress NEVER contains any personal titles
    client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}",
        headers=lead_headers,
        json=_valid_13_dim_payload(),
    )
    prog = client.get(f"/api/teams/{MOCK_TESTER_ASH_ID}/progress", headers=lead_headers)
    assert prog.status_code == 200
    serialized = json.dumps(prog.json())
    assert "Secret Personal Journal Goal" not in serialized
    assert "Secret Personal Therapy Reminder" not in serialized


def test_secondary_lead_can_access_managed_team(client):
    sec_lead_headers = _auth_header(MOCK_LEAD_HARIEDH_ID, "project_lead")
    res = client.get("/api/teams/overview", headers=sec_lead_headers)
    assert res.status_code == 200
    # 3 testers on AIDEV (secondary lead) + 1 tester on PAYCORE (primary lead)
    assert res.json()["onboarding_banner"]["total"] == 4


def test_onboarding_validation_rejects_invalid_ranges(client):
    lead_headers = _auth_header(MOCK_LEAD_BADARI_ID, "project_lead")
    bad = _valid_13_dim_payload()
    bad["productivity_baseline_pct"] = 90
    bad["productivity_target_pct"] = 70  # target < baseline should fail
    r1 = client.post(f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}", headers=lead_headers, json=bad)
    assert r1.status_code == 422

    bad2 = _valid_13_dim_payload()
    bad2["technical_skills_json"] = {"API Testing": 9}  # out of 1..5
    r2 = client.post(f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}", headers=lead_headers, json=bad2)
    assert r2.status_code == 422


def test_hmac_webhook_signature_and_five_events(client, test_db):
    # Missing/invalid signature -> 401
    bad_resp = client.post(
        "/api/webhooks/coe-hub",
        content=b'{"event_type":"task.updated"}',
        headers={"Content-Type": "application/json", "X-MOiE-Signature": "sha256=deadbeef"},
    )
    assert bad_resp.status_code == 401

    # First onboard Ash so career tracks exist for XP accrual
    lead_headers = _auth_header(MOCK_LEAD_BADARI_ID, "project_lead")
    client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}",
        headers=lead_headers,
        json=_valid_13_dim_payload(),
    )

    events = [
        {
            "event_id": str(uuid.uuid4()),
            "event_type": "task.updated",
            "project_id": str(MOCK_PROJECT_AIDEV_ID),
            "user_id": str(MOCK_TESTER_ASH_ID),
            "payload": {"assignment_id": "a1", "status": "submitted", "change_summary": "Verified OAuth flow"},
        },
        {
            "event_id": str(uuid.uuid4()),
            "event_type": "dsr.submitted",
            "project_id": str(MOCK_PROJECT_AIDEV_ID),
            "user_id": str(MOCK_TESTER_ASH_ID),
            "payload": {"tasks_accomplished": "Completed Playwright login fixtures"},
        },
        {
            "event_id": str(uuid.uuid4()),
            "event_type": "approval.completed",
            "project_id": str(MOCK_PROJECT_AIDEV_ID),
            "user_id": str(MOCK_TESTER_ASH_ID),
            "payload": {"entity_type": "TestSmith Run", "title": "Build 4.2 Smoke"},
        },
        {
            "event_id": str(uuid.uuid4()),
            "event_type": "checkpoint.blocker_reported",
            "project_id": str(MOCK_PROJECT_AIDEV_ID),
            "user_id": str(MOCK_TESTER_ASH_ID),
            "payload": {"blocker_details": "Staging Redis timeout during webhook test"},
        },
        {
            "event_id": str(uuid.uuid4()),
            "event_type": "project.team_updated",
            "project_id": str(MOCK_PROJECT_AIDEV_ID),
            "user_id": str(MOCK_LEAD_BADARI_ID),
            "payload": {},
        },
    ]

    for ev in events:
        raw = json.dumps(ev).encode("utf-8")
        sig = compute_hmac_signature(raw)
        resp = client.post(
            "/api/webhooks/coe-hub",
            content=raw,
            headers={"Content-Type": "application/json", "X-MOiE-Signature": sig},
        )
        assert resp.status_code == 200
        assert resp.json()["status"] == "processed"

    digest = test_db.query(MoieWeeklyDigest).filter(MoieWeeklyDigest.user_id == MOCK_TESTER_ASH_ID).first()
    assert digest is not None
    assert digest.work_metrics.get("approvals_completed", 0) >= 1
    assert any("Staging Redis timeout" in a for a in (digest.improvement_areas or []))


def test_15day_feedback_delta_and_itransform_launch_progress(client):
    lead_headers = _auth_header(MOCK_LEAD_BADARI_ID, "project_lead")
    ash_headers = _auth_header(MOCK_TESTER_ASH_ID, "tester")

    # Onboard first
    onb = client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}",
        headers=lead_headers,
        json=_valid_13_dim_payload(),
    ).json()

    # Launch first iTransform course & update progress in fallback mode
    enrollment_id = onb["initialization"]["recommended_courses"][0]["enrollment_id"]
    launch = client.post(f"/api/itransform/enrollments/{enrollment_id}/launch", headers=ash_headers)
    assert launch.status_code == 200
    assert "ref=moie" in launch.json()["launch_url"]
    assert launch.json()["status"] == "in_progress"

    prog = client.patch(
        f"/api/itransform/enrollments/{enrollment_id}/progress",
        headers=ash_headers,
        json={"progress_pct": 100, "assignment_score": 95.0},
    )
    assert prog.status_code == 200
    assert prog.json()["status"] == "completed"

    # Submitting 15-day feedback BEFORE generating the 15-day audit report MUST be blocked (409)
    prefill_before = client.get(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}/feedback",
        headers=lead_headers,
    )
    assert prefill_before.status_code == 200
    assert prefill_before.json()["audit_report_ready"] is False

    fb_payload = {
        "productivity_baseline_pct": 75,  # +13%
        "productivity_target_pct": 92,    # +4%
        "proactiveness_score": 5,         # +1
        "communication_score": 4,         # +1
        "experience_tier": "intermediate",
        "team_bonding_score": 4,          # same
        "technical_skills_json": {
            "API Testing": 4,
            "Playwright Automation": 4,   # +2
            "Test Case Design": 4,
            "Security & Auth QA": 3,      # +1
            "Bug Root-Cause Analysis": 3,
        },
        "domain_knowledge_pct": 80,       # +10%
        "bug_quality_score": 4,
        "time_reliability_score": 5,
        "adaptability_score": 5,          # +1
        "improvement_notes": "Owned Playwright smoke suite independently!",
        "next_15d_focus": "Lead security negative payload reviews",
    }
    blocked_fb = client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}/feedback",
        headers=lead_headers,
        json=fb_payload,
    )
    assert blocked_fb.status_code == 409

    # Generate Cycle #1 15-Day Audit Report -> unlocks feedback AND appears on Lead & Tester Calendars
    gen_audit = client.post(
        f"/api/teams/{MOCK_TESTER_ASH_ID}/audit-reports/generate",
        headers=lead_headers,
        json={"force_new_cycle": False},
    )
    assert gen_audit.status_code == 201

    lead_dash = client.get("/api/dashboard/lead", headers=lead_headers).json()
    cal_types = {m["type"] for m in lead_dash["calendar_milestones"]}
    assert "audit_report" in cal_types
    assert "feedback" in cal_types

    ash_dash = client.get("/api/dashboard?scope=career", headers=ash_headers).json()
    ash_cal_types = {t for ev in ash_dash["calendar_events"] for t in (ev.get("types") or [])}
    assert "audit_report" in ash_cal_types
    assert "feedback" in ash_cal_types

    fb = client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}/feedback",
        headers=lead_headers,
        json=fb_payload,
    )
    assert fb.status_code == 200
    fb_body = fb.json()
    assert fb_body["cycle_number"] == 1
    assert fb_body["deltas"]["proactiveness_score"]["direction"] == "up"
    assert fb_body["deltas"]["proactiveness_score"]["delta"] == 1
    assert fb_body["deltas"]["technical_skills_json"]["Playwright Automation"]["delta"] == 2


def test_multi_project_tester_stays_unlocked_when_onboarded_on_one_project(client, test_db):
    from datetime import datetime, timedelta, timezone
    from backend.models.onboarding import MoieOnboardingProfile
    from backend.services.coe_hub_client import MOCK_PROJECT_PAYCORE_ID

    lead_headers = _auth_header(MOCK_LEAD_BADARI_ID, "project_lead")
    ash_headers = _auth_header(MOCK_TESTER_ASH_ID, "tester")

    # 1. Lead onboards Ash on AI Development -> status = active
    onb = client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}",
        headers=lead_headers,
        json=_valid_13_dim_payload(),
    )
    assert onb.status_code == 200

    # 2. A newer pending_onboarding row exists for Ash on a 2nd project (e.g. from roster sync)
    newer_ts = datetime.now(timezone.utc) + timedelta(minutes=5)
    test_db.add(
        MoieOnboardingProfile(
            tester_id=MOCK_TESTER_ASH_ID,
            coe_project_id=MOCK_PROJECT_PAYCORE_ID,
            status="pending_onboarding",
            technical_skills_json={"API Testing": 2},
            updated_at=newer_ts,
        )
    )
    test_db.commit()

    # 3. Ash's Career Dashboard & Career Chat MUST stay UNLOCKED using the active profile!
    dash = client.get("/api/dashboard?scope=career", headers=ash_headers)
    assert dash.status_code == 200
    assert dash.json()["locked"] is False

    thr = client.post("/api/chat/threads", headers=ash_headers, json={"scope": "career"})
    assert thr.status_code == 201

