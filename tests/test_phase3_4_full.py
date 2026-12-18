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
    MOCK_LEAD_HARIEDH_ID,
    MOCK_MANAGER_SAMPATH_ID,
    MOCK_PROJECT_AIDEV_ID,
    MOCK_PROJECT_PAYCORE_ID,
    MOCK_TESTER_ASH_ID,
    MOCK_TESTER_KIRAN_ID,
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


def test_manager_to_lead_to_tester_hierarchy_and_privacy(client):
    """3-Tier Manager -> Project Lead -> Tester hierarchy:
    - Manager manages Project Leads (not Testers directly).
    - Project Lead under a Manager has Career Space locked until Manager onboards them,
      YET retains full access to Personal Space AND My Teams (to onboard & manage Testers).
    - Tester's Career Space unlocks only when their Project Lead onboards them.
    - Hard Privacy Wall: Manager cannot access Lead's or Tester's Personal Space.
    - COE Hub future-readiness: Manager can be assigned to an existing project without a
      COE Hub manager field yet via POST /api/onboarding/projects/{id}/assign-manager.
    """
    mgr_h = _hdr(MOCK_MANAGER_SAMPATH_ID, "manager")
    lead_h = _hdr(MOCK_LEAD_HARIEDH_ID, "project_lead")
    tester_h = _hdr(MOCK_TESTER_KIRAN_ID, "tester")

    # 1. Manager sees Project Lead Hariedh (subject_role=project_lead) on PAYCORE,
    #    and does NOT directly see Tester Kiran in Manager's overview.
    mgr_overview = client.get("/api/teams/overview", headers=mgr_h)
    assert mgr_overview.status_code == 200
    mgr_data = mgr_overview.json()
    assert mgr_data["managing_role"] == "project_lead"
    mgr_ids = {t["tester_id"] for t in mgr_data["teammates"]}
    assert str(MOCK_LEAD_HARIEDH_ID) in mgr_ids
    assert str(MOCK_TESTER_KIRAN_ID) not in mgr_ids
    hariedh_card = next(t for t in mgr_data["teammates"] if t["tester_id"] == str(MOCK_LEAD_HARIEDH_ID))
    assert hariedh_card["subject_role"] == "project_lead"
    assert hariedh_card["onboarding_status"] == "pending_onboarding"

    # Manager cannot directly open Tester Kiran's career progress (Testers belong to their Lead)
    assert client.get(
        f"/api/teams/{MOCK_TESTER_KIRAN_ID}/progress",
        params={"coe_project_id": str(MOCK_PROJECT_PAYCORE_ID)},
        headers=mgr_h,
    ).status_code == 403

    # 2. Before Manager onboards Hariedh:
    #    - Hariedh's /api/auth/me reports career_unlocked = False
    #    - Hariedh's Career Dashboard (/api/dashboard/lead) is LOCKED (locked_by = "manager")
    #    - Hariedh's Career Chat thread creation returns 423 Locked
    me_lead_before = client.get("/api/auth/me", headers=lead_h)
    assert me_lead_before.status_code == 200
    assert me_lead_before.json()["career_unlocked"] is False
    assert me_lead_before.json()["can_manage_teams"] is True

    lead_dash_locked = client.get("/api/dashboard/lead", headers=lead_h)
    assert lead_dash_locked.status_code == 200
    assert lead_dash_locked.json()["locked"] is True
    assert lead_dash_locked.json()["locked_by"] == "manager"

    lead_career_chat_locked = client.post(
        "/api/chat/threads",
        headers=lead_h,
        json={"scope": "career", "title": "My leadership growth"},
    )
    assert lead_career_chat_locked.status_code == 423

    # 3. YET Hariedh STILL has full access to:
    #    (a) Personal Space (100% private)
    #    (b) My Teams (to view & onboard Tester Kiran on PAYCORE!)
    lead_personal = client.post(
        "/api/personal/goals",
        headers=lead_h,
        json={"title": "Private marathon training for Hariedh"},
    )
    assert lead_personal.status_code == 201

    lead_teams = client.get("/api/teams/overview", headers=lead_h)
    assert lead_teams.status_code == 200
    assert lead_teams.json()["managing_role"] == "tester"
    lead_teammate_ids = {t["tester_id"] for t in lead_teams.json()["teammates"]}
    assert str(MOCK_TESTER_KIRAN_ID) in lead_teammate_ids

    # Kiran is locked before Hariedh onboards him
    assert client.get("/api/dashboard?scope=career", headers=tester_h).json()["locked"] is True

    # Hariedh onboards Tester Kiran while Hariedh's own Career space is still pending Manager!
    onboard_kiran = client.post(
        f"/api/onboarding/profile/{MOCK_TESTER_KIRAN_ID}",
        headers=lead_h,
        json={
            "coe_project_id": str(MOCK_PROJECT_PAYCORE_ID),
            "productivity_baseline_pct": 55,
            "productivity_target_pct": 80,
            "proactiveness_score": 4,
            "communication_score": 4,
            "experience_tier": "intermediate",
            "team_bonding_score": 4,
            "technical_skills_json": {"Payment Flows": 3, "API Testing": 4},
            "domain_knowledge_pct": 65,
            "bug_quality_score": 4,
            "time_reliability_score": 4,
            "adaptability_score": 4,
            "learning_styles": ["hands_on_labs"],
            "growth_focus_tags": ["Payment Flows"],
            "lead_notes": "Solid API skills, deepen payment reconciliation edge cases.",
        },
    )
    assert onboard_kiran.status_code == 200

    # Kiran's Career Space is now UNLOCKED!
    assert client.get("/api/dashboard?scope=career", headers=tester_h).json().get("locked") is not True

    # 4. Now Manager Sampath onboards Project Lead Hariedh -> Hariedh's Career Space UNLOCKS!
    onboard_hariedh = client.post(
        f"/api/onboarding/profile/{MOCK_LEAD_HARIEDH_ID}",
        headers=mgr_h,
        json={
            "coe_project_id": str(MOCK_PROJECT_PAYCORE_ID),
            "productivity_baseline_pct": 70,
            "productivity_target_pct": 90,
            "proactiveness_score": 5,
            "communication_score": 4,
            "experience_tier": "advanced",
            "team_bonding_score": 5,
            "technical_skills_json": {"Delivery Governance": 4, "Test Architecture": 3},
            "domain_knowledge_pct": 80,
            "bug_quality_score": 4,
            "time_reliability_score": 5,
            "adaptability_score": 4,
            "learning_styles": ["docs_guides"],
            "growth_focus_tags": ["Leadership Prep"],
            "lead_notes": "Strong delivery discipline; focus on cross-project test architecture.",
        },
    )
    assert onboard_hariedh.status_code == 200
    assert onboard_hariedh.json()["profile"]["subject_role"] == "project_lead"

    me_lead_after = client.get("/api/auth/me", headers=lead_h)
    assert me_lead_after.status_code == 200
    assert me_lead_after.json()["career_unlocked"] is True

    lead_dash_unlocked = client.get("/api/dashboard/lead", headers=lead_h)
    assert lead_dash_unlocked.status_code == 200
    assert lead_dash_unlocked.json().get("locked") is not True

    lead_career_chat_unlocked = client.post(
        "/api/chat/threads",
        headers=lead_h,
        json={"scope": "career", "title": "My leadership growth"},
    )
    assert lead_career_chat_unlocked.status_code == 201

    # 5. Manager can run 15-Day Audit for Hariedh, is gated (409) before audit on feedback,
    #    and HARD PRIVACY WALL prevents Manager from ever seeing Hariedh's private marathon goal.
    fb_payload = {
        "coe_project_id": str(MOCK_PROJECT_PAYCORE_ID),
        "productivity_baseline_pct": 76,
        "productivity_target_pct": 92,
        "proactiveness_score": 5,
        "communication_score": 5,
        "experience_tier": "advanced",
        "team_bonding_score": 5,
        "technical_skills_json": {"Delivery Governance": 5, "Test Architecture": 4},
        "domain_knowledge_pct": 85,
        "bug_quality_score": 4,
        "time_reliability_score": 5,
        "adaptability_score": 5,
        "learning_styles": ["docs_guides"],
        "growth_focus_tags": ["Leadership Prep"],
        "lead_notes": "Great first 15-day cycle!",
        "feedback_summary": "Strong upward trend in governance and test architecture.",
    }
    pre_audit_fb = client.post(
        f"/api/onboarding/profile/{MOCK_LEAD_HARIEDH_ID}/feedback",
        params={"coe_project_id": str(MOCK_PROJECT_PAYCORE_ID)},
        headers=mgr_h,
        json=fb_payload,
    )
    assert pre_audit_fb.status_code == 409

    audit_resp = client.post(
        f"/api/teams/{MOCK_LEAD_HARIEDH_ID}/audit-reports/generate",
        params={"coe_project_id": str(MOCK_PROJECT_PAYCORE_ID)},
        headers=mgr_h,
        json={"force_new_cycle": False},
    )
    assert audit_resp.status_code == 201
    audit_body = audit_resp.json()
    assert "marathon" not in (audit_body["markdown"] + str(audit_body["report"])).lower()

    post_audit_fb = client.post(
        f"/api/onboarding/profile/{MOCK_LEAD_HARIEDH_ID}/feedback",
        params={"coe_project_id": str(MOCK_PROJECT_PAYCORE_ID)},
        headers=mgr_h,
        json=fb_payload,
    )
    assert post_audit_fb.status_code == 200

    # Manager is HARD BLOCKED (403) from creating a personal thread for Hariedh
    assert client.post(
        "/api/chat/threads",
        headers=mgr_h,
        json={"scope": "personal", "subject_user_id": str(MOCK_LEAD_HARIEDH_ID)},
    ).status_code == 403

    # 6. Future-ready COE Hub bridge: Manager can assign themselves to an existing project
    #    (AIDEV) that doesn't have a manager_id from COE Hub yet -> creates pending_onboarding
    #    profiles for its Primary & Secondary Leads.
    assign_resp = client.post(
        f"/api/onboarding/projects/{MOCK_PROJECT_AIDEV_ID}/assign-manager",
        headers=mgr_h,
        json={"manager_id": str(MOCK_MANAGER_SAMPATH_ID)},
    )
    assert assign_resp.status_code == 200
    assert assign_resp.json()["new_lead_profiles_created"] >= 1
    # Now Badari (Primary Lead of AIDEV) is gated until Sampath onboards him
    badari_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")
    assert client.get("/api/dashboard/lead", headers=badari_h).json()["locked"] is True
    # But Badari STILL has full access to manage his testers on AIDEV!
    assert client.get("/api/teams/overview", headers=badari_h).status_code == 200


def test_coe_hub_native_manager_enrichment_syncs_exact_managed_leads(test_db, monkeypatch):
    """Verify `_enrich_roster_with_managers` merges COE Hub's `/api/manager/projects` and
    `/api/manager/leads` onto `/api/moie/roster` (which doesn't include `manager` yet),
    syncing ONLY the exact reporting-line leads under the Manager and gating that Lead's Career space.
    """
    from types import SimpleNamespace
    from uuid import UUID
    from backend.auth import AuthenticatedUser, PrivacyPolicyGuard
    from backend.models.onboarding import MoieOnboardingProfile, MoieProjectSync
    from backend.services.coe_hub_client import coe_hub_client

    mgr_id = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1")
    badari_id = UUID("8dd63ad2-f6d9-4333-b2c2-e4e6155f9b90")
    other_lead_id = UUID("2b3a2772-03dc-44a6-ae4d-c4ac38b6caa2")
    proj_id = UUID("7c66d618-1da6-4c23-9148-f21790cf2e00")

    base_roster = {
        "synced_at": "2026-12-15T05:00:00+00:00",
        "source": "coe_hub_live",
        "projects": [
            {
                "project_id": str(proj_id),
                "name": "AI development",
                "code": "AI",
                "status": "active",
                "timezone": "Asia/Kolkata",
                "primary_lead": {"id": str(badari_id), "name": "Badari N", "email": "badari@qa.local"},
                "secondary_leads": [{"id": str(other_lead_id), "name": "Demo Lead", "email": "lead@qa.test"}],
                "testers": [],
                "project_skills": [{"id": "s1", "name": "API Testing", "description": ""}],
            }
        ],
    }

    class FakeHttp:
        def get(self, url, headers=None, params=None):
            if url.endswith("/api/manager/projects"):
                return SimpleNamespace(
                    status_code=200,
                    json=lambda: [{"id": str(proj_id), "name": "AI development", "code": "AI", "status": "active"}],
                )
            if url.endswith("/api/manager/leads"):
                return SimpleNamespace(
                    status_code=200,
                    json=lambda: [
                        {
                            "id": str(badari_id),
                            "name": "Badari N",
                            "email": "badari@qa.local",
                            "projects": [{"id": str(proj_id), "name": "AI development", "code": "AI", "status": "active"}],
                        }
                    ],
                )
            return SimpleNamespace(status_code=404, json=lambda: {})

    mgr_token = create_access_token(mgr_id, "manager")
    monkeypatch.setattr(coe_hub_client, "_bridge_http", FakeHttp())
    enriched = coe_hub_client._enrich_roster_with_managers(base_roster, bearer_token=mgr_token)

    p0 = enriched["projects"][0]
    assert p0["manager"]["id"] == str(mgr_id)
    assert [l["id"] for l in p0["managed_leads"]] == [str(badari_id)]

    monkeypatch.setattr(coe_hub_client, "get_roster", lambda bearer_token=None: enriched)
    sync_roster_from_coe_hub(test_db, bearer_token=mgr_token, allow_archive=True)

    proj_row = test_db.query(MoieProjectSync).filter(MoieProjectSync.coe_project_id == proj_id).first()
    assert proj_row is not None
    assert proj_row.manager_id == mgr_id

    lead_profiles = (
        test_db.query(MoieOnboardingProfile)
        .filter(
            MoieOnboardingProfile.coe_project_id == proj_id,
            MoieOnboardingProfile.subject_role == "project_lead",
        )
        .all()
    )
    assert [lp.tester_id for lp in lead_profiles] == [badari_id]
    assert lead_profiles[0].status == "pending_onboarding"

    # Badari's Career space is now gated waiting for Manager onboarding!
    badari_user = AuthenticatedUser(
        id=badari_id,
        role="project_lead",
        name="Badari N",
        email="badari@qa.local",
    )
    unlocked, prof = PrivacyPolicyGuard.has_lead_career_gate(test_db, badari_user)
    assert unlocked is False
    assert prof is not None and prof.tester_id == badari_id


def test_v2_system_prompts_and_role_framing(client):
    """Verify Version 2.0 centralized prompts are wired across all 5 agent touchpoints
    with role-aware Manager/Lead framing, evidence rules, and report prompt_version tagging.
    """
    from backend.prompts import AUDIT_REPORT_SYSTEM_PROMPT, PROMPT_VERSION, build_personal_goal_task_prompt
    from backend.services.agent_orchestrator import _build_system_prompt

    assert PROMPT_VERSION == "2.0"

    # 1. Personal Growth Coach v2.0
    p_prompt = _build_system_prompt(
        "personal",
        {"user": {"name": "Ash"}, "personal_goals": [{"title": "Morning Mobility"}], "personal_tasks": []},
        user_message="Help me build a skincare routine",
    )
    assert "GOAL DEVELOPMENT PROTOCOL" in p_prompt
    assert "Progress Measurement" in p_prompt
    assert "STRICT PRIVACY" in p_prompt
    assert "Morning Mobility" in p_prompt

    # 2. Career Mentor v2.0 (opportunity-sufficiency & evidence rules)
    c_prompt = _build_system_prompt(
        "career",
        {"user": {"name": "Ash", "role": "tester"}, "career_goals": [], "coe_hub_14d": {}, "itransform_enrollments": []},
        user_message="How am I progressing?",
    )
    assert "Low activity does not automatically indicate a skill gap" in c_prompt
    assert "Distinguish skill gaps from opportunity gaps" in c_prompt
    assert "Role: QA Tester" in c_prompt

    # 3. Teams Advisor v2.0 (explicit Manager -> Project Lead framing)
    t_prompt = _build_system_prompt(
        "lead_team_query",
        {
            "reviewer_role": "manager",
            "subject_role": "project_lead",
            "teammate": {"name": "Hariedh"},
            "coe_hub_14d": {},
            "itransform_enrollments": [],
        },
        user_message="How is Hariedh doing?",
    )
    assert "REVIEWER ROLE: Manager" in t_prompt
    assert "SUBJECT: Hariedh (Role: Project Lead)" in t_prompt
    assert "Do not apply Tester-level expectations to Project Leads" in t_prompt

    # 4. Audit Analyst v2.0 + prompt_version stored on generated report
    assert "STEP 1 — IDENTIFY THE SUBJECT" in AUDIT_REPORT_SYSTEM_PROMPT
    assert "STEP 4 — COMPARE REVIEW CYCLES" in AUDIT_REPORT_SYSTEM_PROMPT
    _onboard_ash(client)
    lead_h = _hdr(MOCK_LEAD_BADARI_ID, "project_lead")
    audit = client.post(
        f"/api/teams/{MOCK_TESTER_ASH_ID}/audit-reports/generate",
        headers=lead_h,
        json={"force_new_cycle": False},
    )
    assert audit.status_code == 201
    assert audit.json()["report"]["header"]["prompt_version"] == "2.0"

    # 5. Personal Goal Daily Task Generator v2.0
    g_prompt = build_personal_goal_task_prompt("Learn watercolor sketching")
    assert "Personal Goal Action Planner" in g_prompt
    assert "Learn watercolor sketching" in g_prompt
    assert "offset_days" in g_prompt








