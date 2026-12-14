"""Phase 3 & Phase 4 end-to-end tests:
- 3 Scoped AI Mentoring Personas (PersonalGrowthCoach, TesterCareerMentor, LeadTeamsAdvisor)
- Hard Privacy Isolation on Chat Threads & Advisor Output
- Career Chat 423 Gate until Lead Onboarding completes
- Lead Career Dashboard (/api/dashboard/lead)
- 15-Day Feedback Scheduler (run_15day_feedback_check) & Weekly Digest generator
- Lead 1-click iTransform course verification
"""

from __future__ import annotations

import os
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ["COE_HUB_MODE"] = "mock"
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["MOIE_DISABLE_OLLAMA"] = "true"

from backend.auth import create_access_token
from backend.database import Base, get_db
from backend.main import app
from backend.models import MoieOnboardingProfile, MoieWeeklyDigest
from backend.services.coe_hub_client import (
    MOCK_LEAD_BADARI_ID,
    MOCK_PROJECT_AIDEV_ID,
    MOCK_TESTER_ASH_ID,
)
from backend.services.onboarding_service import sync_roster_from_coe_hub
from backend.services.scheduler import generate_weekly_career_digests, run_15day_feedback_check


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
    sync_roster_from_coe_hub(test_db)
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _hdr(uid, role: str) -> dict:
    return {"Authorization": f"Bearer {create_access_token(uid, role)}"}


def _onboard_ash(client):
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")
    resp = client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_ASH_ID}",
        headers=lead_h,
        json={
            "coe_project_id": str(MOCK_PROJECT_AIDEV_ID),
            "productivity_baseline_pct": 60,
            "productivity_target_pct": 85,
            "proactiveness_score": 4,
            "communication_score": 3,
            "experience_tier": "intermediate",
            "team_bonding_score": 4,
            "technical_skills_json": {"API Testing": 4, "Playwright Automation": 2},
            "domain_knowledge_pct": 70,
            "bug_quality_score": 4,
            "time_reliability_score": 4,
            "adaptability_score": 4,
            "learning_styles": ["hands_on_labs"],
            "growth_focus_tags": ["Playwright Automation"],
            "lead_notes": "Great API depth, coach on Playwright fixtures.",
        },
    )
    assert resp.status_code == 200
    return resp.json()


def test_mentoring_chats_privacy_wall_and_gate(client):
    ash_h = _hdr(MOCK_TESTER_ASH_ID, "tester")
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")

    # 1. Career chat is gated (423 Locked) before Lead submits onboarding
    locked = client.post("/api/chat/threads", headers=ash_h, json={"scope": "career"})
    assert locked.status_code == 423

    # 2. Personal chat works immediately from Day 1
    p_thread = client.post("/api/chat/threads", headers=ash_h, json={"scope": "personal"})
    assert p_thread.status_code == 201
    p_tid = p_thread.json()["id"]

    p_msg = client.post(
        f"/api/chat/threads/{p_tid}/messages",
        headers=ash_h,
        json={"content": "Private secret: I am preparing for a marathon and piano recital"},
    )
    assert p_msg.status_code == 201
    assert "private" in p_msg.json()["assistant_message"]["content"].lower()

    # Lead trying to read Ash's personal thread -> HARD 403
    assert client.get(f"/api/chat/threads/{p_tid}/messages", headers=lead_h).status_code == 403

    # 3. Onboard Ash -> Career chat unlocks
    _onboard_ash(client)
    c_thread = client.post("/api/chat/threads", headers=ash_h, json={"scope": "career"})
    assert c_thread.status_code == 201
    c_tid = c_thread.json()["id"]
    c_msg = client.post(
        f"/api/chat/threads/{c_tid}/messages",
        headers=ash_h,
        json={"content": "What should I focus on this week?"},
    )
    assert c_msg.status_code == 201
    assert "COE Hub" in c_msg.json()["assistant_message"]["content"]

    # Lead cannot read Ash's verbatim career chat thread -> 403
    assert client.get(f"/api/chat/threads/{c_tid}/messages", headers=lead_h).status_code == 403

    # 4. Lead opens Scoped Teams Query chat about Ash (reads ONLY career telemetry/digests, ZERO personal)
    l_thread = client.post(
        "/api/chat/threads",
        headers=lead_h,
        json={
            "scope": "lead_team_query",
            "subject_user_id": str(MOCK_TESTER_ASH_ID),
            "coe_project_id": str(MOCK_PROJECT_AIDEV_ID),
        },
    )
    assert l_thread.status_code == 201
    l_tid = l_thread.json()["id"]
    l_msg = client.post(
        f"/api/chat/threads/{l_tid}/messages",
        headers=lead_h,
        json={"content": "What did Ash accomplish this week?"},
    )
    assert l_msg.status_code == 201
    reply = l_msg.json()["assistant_message"]["content"]
    assert "Ash" in reply
    assert "marathon" not in reply.lower()
    assert "piano" not in reply.lower()


def test_chat_action_execution_and_lead_dashboard(client):
    ash_h = _hdr(MOCK_TESTER_ASH_ID, "tester")
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")

    act = client.post(
        "/api/chat/actions/execute",
        headers=ash_h,
        json={"action": "create_personal_task", "payload": {"title": "20m deep breathing"}},
    )
    assert act.status_code == 200
    assert act.json()["status"] == "created"

    lead_dash = client.get("/api/dashboard/lead", headers=lead_h)
    assert lead_dash.status_code == 200
    body = lead_dash.json()
    assert body["operational_health"]["score"] > 0
    assert len(body["focus_tracks"]) == 3
    assert len(body["pending_actions"]) >= 1


def test_phase4_15day_scheduler_and_lead_verify_itransform(client, test_db):
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")
    onb = _onboard_ash(client)

    # Simulate 15 days elapsed -> due date is today
    profile = (
        test_db.query(MoieOnboardingProfile)
        .filter(MoieOnboardingProfile.tester_id == MOCK_TESTER_ASH_ID)
        .first()
    )
    profile.next_feedback_due_date = date.today()
    test_db.commit()

    fb_res = run_15day_feedback_check(test_db, as_of=date.today())
    assert fb_res["due_profiles"] == 1
    assert fb_res["notifications_sent"] == 1

    dig_res = generate_weekly_career_digests(test_db)
    assert dig_res["digests_updated"] >= 1
    assert test_db.query(MoieWeeklyDigest).count() >= 1

    # Lead 1-click verify iTransform enrollment completion
    enr_id = onb["initialization"]["recommended_courses"][0]["enrollment_id"]
    ver = client.post(f"/api/itransform/enrollments/{enr_id}/verify", headers=lead_h)
    assert ver.status_code == 200
    assert ver.json()["status"] == "completed"
    assert ver.json()["progress_pct"] == 100


def test_chat_naming_branching_and_privacy_isolation(client):
    ash_h = _hdr(MOCK_TESTER_ASH_ID, "tester")
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")

    # 1. Create a custom-named personal chat
    t = client.post(
        "/api/chat/threads",
        headers=ash_h,
        json={"scope": "personal", "title": "Morning Study Plan"},
    )
    assert t.status_code == 201
    tid = t.json()["id"]
    assert t.json()["title"] == "Morning Study Plan"

    # 2. Rename the chat
    renamed = client.patch(
        f"/api/chat/threads/{tid}",
        headers=ash_h,
        json={"title": "Deep Focus Routine"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Deep Focus Routine"

    # Lead cannot rename or branch Ash's personal chat -> HARD 403
    assert client.patch(f"/api/chat/threads/{tid}", headers=lead_h, json={"title": "Hacked"}).status_code == 403
    assert client.post(f"/api/chat/threads/{tid}/branch", headers=lead_h, json={"title": "Spy Branch"}).status_code == 403

    # 3. Send 2 exchanges, then branch right from the 1st assistant reply
    m1 = client.post(f"/api/chat/threads/{tid}/messages", headers=ash_h, json={"content": "First step: waking at 6am"}).json()
    m2 = client.post(f"/api/chat/threads/{tid}/messages", headers=ash_h, json={"content": "Second step: evening run"}).json()
    first_reply_id = m1["assistant_message"]["id"]

    branch = client.post(
        f"/api/chat/threads/{tid}/branch",
        headers=ash_h,
        json={"title": "Weekend Alternative", "from_message_id": first_reply_id},
    )
    assert branch.status_code == 201
    b_body = branch.json()
    assert b_body["thread"]["title"] == "Weekend Alternative"
    assert b_body["thread"]["parent_thread_id"] == tid
    assert b_body["thread"]["branched_from_message_id"] == first_reply_id
    assert b_body["thread"]["scope"] == "personal"
    # Copied ONLY up to the 1st exchange (2 messages), NOT the 2nd exchange!
    assert len(b_body["messages"]) == 2
    assert "6am" in b_body["messages"][0]["content"]
    assert all("evening run" not in m["content"] for m in b_body["messages"])

    # Branched personal chat stays strictly private from Lead -> 403
    b_tid = b_body["thread"]["id"]
    assert client.get(f"/api/chat/threads/{b_tid}/messages", headers=lead_h).status_code == 403

    # Delete branch cleanly
    deleted = client.delete(f"/api/chat/threads/{b_tid}", headers=ash_h)
    assert deleted.status_code == 200


def test_chat_auto_creates_goals_and_streams_sse(client):
    ash_h = _hdr(MOCK_TESTER_ASH_ID, "tester")

    # 1. Personal chat auto-creates a Personal Goal when asked
    p_tid = client.post("/api/chat/threads", headers=ash_h, json={"scope": "personal"}).json()["id"]
    p_stream = client.post(
        f"/api/chat/threads/{p_tid}/messages/stream",
        headers=ash_h,
        json={"content": "Please create a goal to read 20 minutes every morning"},
    )
    assert p_stream.status_code == 200
    assert "text/event-stream" in p_stream.headers["content-type"]
    assert '"type": "done"' in p_stream.text

    # Confirm goal actually exists in Personal Overview
    ov = client.get("/api/personal/overview", headers=ash_h).json()
    assert any("read 20 minutes" in g["title"].lower() for g in ov["goals"])

    # 2. Career chat auto-creates a Career Goal grounded in COE Hub activity
    _onboard_ash(client)
    c_tid = client.post("/api/chat/threads", headers=ash_h, json={"scope": "career"}).json()["id"]
    c_resp = client.post(
        f"/api/chat/threads/{c_tid}/messages",
        headers=ash_h,
        json={"content": "Create a career goal to master Playwright automation fixtures"},
    )
    assert c_resp.status_code == 201
    created = c_resp.json()["assistant_message"]["created_items"]
    assert any(item["entity"] == "career_goal" for item in created)


def test_personal_goal_auto_task_assignment_and_progress_sync(client):
    ash_h = _hdr(MOCK_TESTER_ASH_ID, "tester")
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")

    # 1. Create a Personal Goal with auto_generate_tasks=True -> MOiE assigns 3-4 linked starter tasks
    g_resp = client.post(
        "/api/personal/goals",
        headers=ash_h,
        json={
            "title": "Build a healthy routine including food",
            "category": "Health & Nutrition",
            "auto_generate_tasks": True,
        },
    )
    assert g_resp.status_code == 201
    g_body = g_resp.json()
    goal_id = g_body["id"]
    assert g_body["assigned_tasks_count"] >= 3

    # 2. Personal overview returns linked goal_title, category, source='agent_suggested', and tasks_total
    ov = client.get("/api/personal/overview", headers=ash_h).json()
    goal_row = next(g for g in ov["goals"] if g["id"] == goal_id)
    assert goal_row["tasks_total"] == g_body["assigned_tasks_count"]
    assert goal_row["tasks_done"] == 0
    assert goal_row["progress_pct"] == 0

    linked_tasks = [t for t in ov["tasks"] if t["goal_id"] == goal_id]
    assert len(linked_tasks) == g_body["assigned_tasks_count"]
    assert all(t["source"] == "agent_suggested" for t in linked_tasks)
    assert all(t["goal_title"] == "Build a healthy routine including food" for t in linked_tasks)
    assert all(t["due_date"] is not None for t in linked_tasks)

    # 3. Lead is HARD DENIED (403) from generating tasks for Ash's personal goal
    lead_gen = client.post(f"/api/personal/goals/{goal_id}/generate-tasks", headers=lead_h)
    assert lead_gen.status_code == 403

    # 4. Completing 1 linked task automatically recomputes the goal's progress_pct
    first_task_id = linked_tasks[0]["id"]
    t_resp = client.patch(
        f"/api/personal/tasks/{first_task_id}",
        headers=ash_h,
        json={"is_completed": True},
    )
    assert t_resp.status_code == 200

    ov_after = client.get("/api/personal/overview", headers=ash_h).json()
    goal_after = next(g for g in ov_after["goals"] if g["id"] == goal_id)
    assert goal_after["tasks_done"] == 1
    assert goal_after["progress_pct"] == int(round((1 / len(linked_tasks)) * 100))

    # 5. Creating a second goal without auto_generate_tasks, then triggering 1-click MOiE assignment
    g2_resp = client.post(
        "/api/personal/goals",
        headers=ash_h,
        json={"title": "Run a 5K comfortably", "category": "Fitness", "auto_generate_tasks": False},
    )
    assert g2_resp.status_code == 201
    g2_id = g2_resp.json()["id"]
    assert g2_resp.json()["assigned_tasks_count"] == 0

    gen2 = client.post(f"/api/personal/goals/{g2_id}/generate-tasks", headers=ash_h)
    assert gen2.status_code == 201
    assert gen2.json()["created_count"] >= 3


def test_personal_coach_skincare_and_gaming_full_blueprints(client):
    ash_h = _hdr(MOCK_TESTER_ASH_ID, "tester")
    tid = client.post("/api/chat/threads", headers=ash_h, json={"scope": "personal"}).json()["id"]

    # 1. Skincare routine request -> suggests courses, products, goals, tasks & auto-creates goal + tasks
    skin_resp = client.post(
        f"/api/chat/threads/{tid}/messages",
        headers=ash_h,
        json={"content": "I want to build a skincare routine"},
    )
    assert skin_resp.status_code == 201
    skin_msg = skin_resp.json()["assistant_message"]
    skin_text = skin_msg["content"].lower()
    assert "goals to achieve" in skin_text
    assert "courses" in skin_text
    assert "products" in skin_text
    assert "spf" in skin_text or "cleanser" in skin_text
    assert any(item["entity"] == "personal_goal" and item["assigned_tasks_count"] >= 4 for item in skin_msg["created_items"])

    # 2. Gaming skill request -> suggests aim/strategy courses, gaming gear, rank goals & auto-creates goal + tasks
    game_resp = client.post(
        f"/api/chat/threads/{tid}/messages",
        headers=ash_h,
        json={"content": "I want to develop my gaming skill"},
    )
    assert game_resp.status_code == 201
    game_msg = game_resp.json()["assistant_message"]
    game_text = game_msg["content"].lower()
    assert "goals to achieve" in game_text
    assert "courses" in game_text
    assert "products" in game_text or "gear" in game_text
    assert "aim lab" in game_text
    assert any(item["entity"] == "personal_goal" and item["assigned_tasks_count"] >= 4 for item in game_msg["created_items"])

    # 3. Verify both goals & their Course/Products/Routine tasks exist in Personal Overview
    ov = client.get("/api/personal/overview", headers=ash_h).json()
    goal_categories = {g["category"] for g in ov["goals"]}
    assert "Skincare & Wellness" in goal_categories
    assert "Gaming & Esports" in goal_categories
    task_categories = {t["category"] for t in ov["tasks"]}
    assert "Skincare" in task_categories
    assert "Gaming" in task_categories
    assert "Course" in task_categories
    assert "Products" in task_categories or "Gear Setup" in task_categories


def test_15day_audit_report_generation_deltas_and_privacy_wall(client, test_db):
    ash_h = _hdr(MOCK_TESTER_ASH_ID, "tester")
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")

    onb = _onboard_ash(client)

    # Plant strictly PRIVATE personal chat + personal goal (MUST NEVER appear in Lead's audit report!)
    client.post("/api/personal/goals", headers=ash_h, json={"title": "Secret Guitar Marathon Plan"})
    p_tid = client.post("/api/chat/threads", headers=ash_h, json={"scope": "personal"}).json()["id"]
    client.post(
        f"/api/chat/threads/{p_tid}/messages",
        headers=ash_h,
        json={"content": "Private secret ukulele skincare diary entry"},
    )

    # 1. Automated 15-day scheduler generates Cycle #1 Audit Report when due
    profile = (
        test_db.query(MoieOnboardingProfile)
        .filter(MoieOnboardingProfile.tester_id == MOCK_TESTER_ASH_ID)
        .first()
    )
    profile.next_feedback_due_date = date.today()
    test_db.commit()

    fb_res = run_15day_feedback_check(test_db, as_of=date.today())
    assert fb_res["audits_generated"] == 1

    # 2. Lead fetches list -> Cycle #1 baseline exists; Tester is forbidden (403); scope=personal is forbidden (403)
    assert client.get(f"/api/teams/{MOCK_TESTER_ASH_ID}/audit-reports", headers=ash_h).status_code == 403
    assert client.get(f"/api/teams/{MOCK_TESTER_ASH_ID}/audit-reports?scope=personal", headers=lead_h).status_code == 403

    lst = client.get(f"/api/teams/{MOCK_TESTER_ASH_ID}/audit-reports", headers=lead_h)
    assert lst.status_code == 200
    body1 = lst.json()
    assert len(body1["reports"]) == 1
    c1 = body1["latest"]
    assert c1["cycle_number"] == 1
    assert c1["comparison"]["has_previous"] is False
    # Privacy check on Cycle #1 JSON & Markdown
    raw_c1 = (c1["markdown"] + str(c1["report"])).lower()
    assert "guitar" not in raw_c1
    assert "ukulele" not in raw_c1

    # 3. Simulate 15 days of progress + a regression before Cycle #2:
    #    - Ash engages in Career Chat (IMPROVES career_chat_sessions & career_user_messages)
    #    - Ash finishes an iTransform course (IMPROVES itransform_avg_pct)
    #    - Lead lowers domain_knowledge_pct from 70 -> 55 in 15-day feedback (DECREASES domain_knowledge_pct)
    c_tid = client.post("/api/chat/threads", headers=ash_h, json={"scope": "career"}).json()["id"]
    client.post(
        f"/api/chat/threads/{c_tid}/messages",
        headers=ash_h,
        json={"content": "How can I improve Playwright API automation fixtures for our workflow?"},
    )
    enr_id = onb["initialization"]["recommended_courses"][0]["enrollment_id"]
    client.post(f"/api/itransform/enrollments/{enr_id}/verify", headers=lead_h)
    profile.domain_knowledge_pct = 55
    test_db.commit()

    # 4. Generate Cycle #2 -> verifies automatic Improved (↑) AND Decreased (↓) comparison vs Cycle #1
    c2_resp = client.post(
        f"/api/teams/{MOCK_TESTER_ASH_ID}/audit-reports/generate",
        headers=lead_h,
        json={"force_new_cycle": True},
    )
    assert c2_resp.status_code == 201
    c2 = c2_resp.json()
    assert c2["cycle_number"] == 2
    assert c2["comparison"]["has_previous"] is True
    assert c2["comparison"]["previous_cycle_number"] == 1
    assert len(c2["comparison"]["improved"]) >= 2
    assert any(x["key"] == "domain_knowledge_pct" for x in c2["comparison"]["decreased"])

    # 5. Printable white-paper HTML document renders all Sections A-J + Improved/Decreased and leaks ZERO personal info
    doc_resp = client.get(
        f"/api/teams/{MOCK_TESTER_ASH_ID}/audit-reports/{c2['id']}/document",
        headers=lead_h,
    )
    assert doc_resp.status_code == 200
    assert "text/html" in doc_resp.headers["content-type"]
    html_text = doc_resp.text
    assert "SECTION A" in html_text
    assert "SECTION J" in html_text
    assert "MANAGER ATTENTION REQUIRED" in html_text
    assert "What Improved" in html_text
    assert "What Decreased" in html_text
    assert "guitar" not in html_text.lower()
    assert "ukulele" not in html_text.lower()





