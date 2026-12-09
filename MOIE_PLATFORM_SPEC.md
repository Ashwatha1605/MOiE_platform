# MOiE Mentoring Platform — Master Architecture, Integration & Implementation Specification

> **Purpose of this document:** Self-contained technical handoff & engineering specification for building the **MOiE Mentoring Platform** in a **separate repository** (e.g. `moie-platform`) while integrating seamlessly with the existing **COE Hub** repository (`D:\Coe\moie`, branch `coe_hub` / `MOiE`) and the **iTransform** learning platform.
>
> **How to use this file in a new folder/chat:** Place this file in the root of your new repository and instruct the AI assistant: *"Read `MOIE_PLATFORM_SPEC.md` and implement Phase 1 (or the requested phase)."*

---

## 1. Product Vision & Core Principles

The **MOiE Mentoring Platform** is an AI-powered personal growth, career mentoring, and non-micromanaging team-progress platform built for QA teams already using **COE Hub** (Task Allocation, Bugsy, TestSmith, DSR/WSR, Progress Checkpoints, Skill Matrix, Resource Management, and the MOiE Notification System).

### Core Product Guarantees
1. **Zero Duplicate Work Entry:** Testers never manually re-log office work in MOiE. When tasks, DSRs, test runs, or bug/test-case approvals update in COE Hub, MOiE dashboards **auto-tick** and the AI mentoring agent automatically ingests that context.
2. **Strict Personal vs. Career Privacy Wall:** Every user (both Tester and Lead) has a **Personal Space (`scope = 'personal'`)** and a **Career Space (`scope = 'career'`)**. Personal chats, goals, skills, and checklists are **100% private** — enforced at both database query and API authorization layers so Leads and Admins can never read or summarize them.
3. **Non-Micromanaging Team Visibility:** Leads get an auto-populated **Teams** tab with folders per teammate (e.g., `Ash`, `Madhu`). Instead of raw surveillance or verbatim chat spying, Leads see concise **progress dashboards, skill growth, blocker patterns, iTransform upskilling progress, and a scoped AI query chat** (*"What did Ash accomplish this week?"*).
4. **Gated Lead Onboarding:** When a project and team are created in COE Hub, they auto-sync to MOiE — **but each tester's Career Mentoring Agent remains locked (`pending_onboarding`) until the Project Lead completes a rich multi-visualization baseline onboarding profile.** Submitting that profile initializes the agent and generates the tester's first tailored growth plan, tasks, and iTransform courses.
5. **15-Day Continuous Feedback Loop:** Every 15 days, MOiE prompts the Lead for a 2-minute delta check-in (pre-filled with prior scores), showing visual deltas (`↑ / → / ↓`) and recalibrating the mentoring agent's recommendations.
6. **Closed-Loop iTransform Learning Integration:** MOiE recommends courses and assignments from **iTransform**, provides 1-click deep-link redirects into iTransform, and tracks completion/progress back on the MOiE dashboard and inside the mentoring agent's memory.

---

## 2. Repository, Runtime & Database Topology

Keep the two repositories decoupled at the code and database level; communicate strictly via **Shared Auth**, **HTTP Bridge APIs**, and **HMAC-Signed Webhooks**.

| System | Repository Path | Local Ports | PostgreSQL Database | Owns |
|---|---|---|---|---|
| **COE Hub** *(Existing)* | `D:\Coe\moie` | Backend `:8000` · Frontend `:5173` | `qa_rbac_test` | `users`, `projects`, `user_projects`, `task_allocations`, `task_assignments`, `assignment_reports`, `dsr_submissions`, `standup_workflows`, `bug_reports`, `test_case_runs`, `test_cases`, `run_cases`, `test_results`, `project_skills`, `tester_skill_marks`, `tester_evaluations`, `progress_checkpoints`, `notifications`, `user_presence`, `rm_allocations`, `api_keys` |
| **MOiE Platform** *(New Repo)* | e.g. `D:\Coe\moie-platform` | Backend `:8001` · Frontend `:5174` | `moie_mentor` *(separate DB on same Postgres instance)* | `moie_project_sync`, `moie_onboarding_profiles`, `moie_lead_feedback_cycles`, `moie_threads`, `moie_messages`, `moie_goals`, `moie_personal_tasks`, `moie_skill_tracks`, `moie_weekly_digests`, `moie_itransform_catalog`, `moie_itransform_enrollments` |

### Side-by-Side `.env` Configuration

#### A. Additions to `coe_hub/.env` (`D:\Coe\moie\.env`)
```env
# Allow MOiE Platform frontend to make credentialed calls (Login + Shared Notification Bell)
CORS_ALLOW_ORIGINS=http://localhost:5173,http://localhost:5174

# MOiE Platform Bridge & Webhook Settings (leave MOIE_WEBHOOK_URL blank to run COE Hub standalone)
MOIE_SERVICE_API_KEY=qai_live_replace_with_strong_random_key
MOIE_WEBHOOK_URL=http://localhost:8001/api/webhooks/coe-hub
MOIE_WEBHOOK_SECRET=replace_with_strong_hmac_secret
```

#### B. New `moie-platform/.env`
```env
# Own PostgreSQL database (isolated from COE Hub schema migrations)
DATABASE_URL=postgresql://postgres:<your-password>@localhost:5432/moie_mentor

# Connection to COE Hub
COE_HUB_BASE_URL=http://localhost:8000
COE_HUB_API_KEY=qai_live_replace_with_strong_random_key
MOIE_WEBHOOK_SECRET=replace_with_strong_hmac_secret

# Shared JWT Auth (MUST match COE Hub's SECRET_KEY and ALGORITHM for seamless login)
SECRET_KEY=<same-SECRET_KEY-as-coe_hub>
ALGORITHM=HS256

# CORS for MOiE Frontend
CORS_ALLOW_ORIGINS=http://localhost:5174,http://localhost:5173

# Local LLM (Ollama — same instance already running for COE Hub)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_CHAT_MODEL=llama3.2:3b
OLLAMA_FAST_MODEL=llama3.2:1b
OLLAMA_EMBED_MODEL=nomic-embed-text:latest

# Timezone (matches COE Hub shift default)
DEFAULT_TIMEZONE=Asia/Kolkata

# iTransform Learning Platform Integration
ITRANSFORM_BASE_URL=https://itransform.example.com
ITRANSFORM_API_KEY=
ITRANSFORM_WEBHOOK_SECRET=
ITRANSFORM_SYNC_MODE=fallback  # api | lti_xapi | fallback
```

---

## 3. Shared Authentication, RBAC & Privacy Firewall

### 3.1 Authentication Reuse (Zero Duplicate Users)
COE Hub (`D:\Coe\moie\backend\auth.py`) already implements dual-mode authentication:
1. **HS256 JWT Bearer Token** (`sub` = `user.id` UUID string, `role` = `tester | project_lead | admin`, `iat`, `exp`) issued by `POST /api/auth/login`.
2. **Enterprise OIDC / SSO BFF Session Cookie** (`SSO_ENABLED=true` in `backend/config.py`).

**How `moie-platform` authenticates users:**
- **Phase 1 (Local / JWT):** MOiE Frontend submits login credentials to `POST {COE_HUB_BASE_URL}/api/auth/login` (or MOiE Backend proxies `/api/auth/login` → COE Hub) and stores the returned JWT. MOiE Backend validates the JWT locally using the shared `SECRET_KEY` + `ALGORITHM=HS256`, and caches user profile metadata (`id`, `name`, `email`, `role`, `picture`) from `GET {COE_HUB_BASE_URL}/api/auth/me` (60s TTL).
- **Phase 2 (SSO):** When corporate OIDC is enabled, both apps authenticate against the same IdP (`OIDC_ISSUER`) or share a parent-domain session cookie (`*.company.com`). Users can click **"Open MOiE Mentor ↗"** inside COE Hub and arrive authenticated automatically.

### 3.2 Hard Privacy & RBAC Matrix

Every MOiE route enforces a centralized `PrivacyPolicyGuard` dependency:

| Actor | Own `personal` Space | Own `career` Space | Managed Teammates' `career` Space & COE Telemetry | Managed Teammates' `personal` Space | Other Teams' Data |
|---|---|---|---|---|---|
| **Tester** | Full Read/Write | Full Read/Write *(after Lead onboarding)* | Denied (`403`) | Denied (`403`) | Denied (`403`) |
| **Project Lead** *(Primary or Secondary)* | Full Read/Write | Full Read/Write | Read Progress Dashboard, Digests, iTransform, COE Telemetry + Write Onboarding & 15-Day Feedback + Ask Scoped Agent | **HARD DENIED (`403` + DB `WHERE scope = 'career'`)** | Denied (`403`) |
| **Admin** | Full Read/Write | Full Read/Write | Read Org/Project Career Telemetry | **HARD DENIED (`403`)** | Project-scoped career telemetry only |

> **Non-Negotiable Rule:** Any query serving `/api/teams/*` MUST hard-code `scope == "career"` at the ORM query layer — never rely only on frontend hiding.

---

## 4. COE Hub Integration Contract (Bridge API + Webhooks)

To connect `coe_hub` (`D:\Coe\moie`) to `moie-platform`, add **only two lightweight files** in `coe_hub`:
1. `backend/routes/moie_bridge.py` (registered in `backend/routes/__init__.py`)
2. `backend/services/moie_webhook.py` (called asynchronously on 5 lifecycle mutations)

### 4.1 Bridge API Endpoints in `coe_hub`
All endpoints require `X-API-Key: {MOIE_SERVICE_API_KEY}` (service-to-service) OR a valid user Bearer JWT (with strict self/lead authorization checks).

#### Endpoint 1 — `GET /api/moie/roster`
Returns active projects, Primary/Secondary leads, assigned testers, and project skills so MOiE auto-creates projects & `pending_onboarding` folders.
```json
{
  "synced_at": "2026-12-09T09:30:00Z",
  "projects": [
    {
      "project_id": "uuid",
      "name": "AI development",
      "code": "AIDEV",
      "status": "active",
      "timezone": "Asia/Kolkata",
      "shift_start_time": "09:00:00",
      "shift_end_time": "18:00:00",
      "primary_lead": { "id": "uuid", "name": "Badari N", "email": "badari@qa.local" },
      "secondary_leads": [
        { "id": "uuid", "name": "Hariedh", "email": "hariedh@qa.local" }
      ],
      "testers": [
        {
          "id": "uuid",
          "name": "Ash",
          "email": "ash@qa.local",
          "role": "tester",
          "capacity_hours_per_day": 8.0,
          "presence_status": "available"
        }
      ],
      "project_skills": [
        { "id": "uuid", "name": "API Testing", "description": "REST & GraphQL validation" },
        { "id": "uuid", "name": "Playwright Automation", "description": "E2E UI automation" }
      ]
    }
  ]
}
```

#### Endpoint 2 — `GET /api/moie/context/user/{user_id}?days=14&project_id={optional}`
Aggregates all reusable COE Hub work signals for a single tester (feeds both Career Dashboard and Tester/Lead Mentoring Agents).
```json
{
  "user": {
    "id": "uuid",
    "name": "Ash",
    "email": "ash@qa.local",
    "role": "tester",
    "presence_status": "available",
    "capacity_hours_per_day": 8.0,
    "current_allocation_pct": 85.0
  },
  "window_days": 14,
  "tasks": {
    "summary": { "total": 12, "pending": 2, "in_progress": 2, "submitted": 8 },
    "items": [
      {
        "assignment_id": "uuid",
        "project_id": "uuid",
        "change_summary": "Validate auth token refresh flow",
        "task_type": "functional",
        "status": "submitted",
        "growth_note": "Stretch into security edge-case verification",
        "rationale": "Strong API fundamentals",
        "progress_pct": 100,
        "is_blocked": false,
        "created_at": "2026-12-07T04:00:00Z",
        "latest_report_answers": { "what_tested": "Token rotation & expiry" }
      }
    ],
    "monthly_completed_counts": [
      { "month": "2026-10", "tasks": 14, "test_runs": 6, "dsrs": 20 },
      { "month": "2026-11", "tasks": 18, "test_runs": 9, "dsrs": 21 }
    ]
  },
  "dsrs": {
    "submitted_count": 9,
    "streak_days": 5,
    "recent": [
      {
        "report_date": "2026-12-08",
        "tasks_accomplished": "Completed login & refresh regression",
        "tomorrow_plan": "Start payment webhook edge cases",
        "blockers": "Staging DB latency",
        "ai_summary": "..."
      }
    ]
  },
  "bugs": {
    "total_reported": 7,
    "by_severity": { "P1": 1, "P2": 3, "P3": 3 },
    "rejected_duplicate_notes_count": 1,
    "recent": [
      { "id": "uuid", "title": "Session expires on tab switch", "severity": "P2", "status": "open", "created_at": "..." }
    ]
  },
  "testsmith": {
    "ai_runs_total": 4,
    "ai_runs_approved": 3,
    "authored_cases_approved": 18,
    "open_run_cases": [
      { "run_case_id": "uuid", "run_name": "Build 4.2 Smoke", "case_title": "Checkout 3DS flow", "current_status": "NotRun" }
    ],
    "executed_results_count": 42,
    "review_notes": ["Add negative payload assertions for 422 responses"]
  },
  "skills": {
    "marks": [
      { "skill_id": "uuid", "skill_name": "API Testing", "known": true, "level": 4 },
      { "skill_id": "uuid", "skill_name": "Playwright Automation", "known": false, "level": 1 }
    ],
    "lead_evaluations": [
      { "feedback": "Very thorough bug repro steps; encourage more automation ownership.", "created_at": "..." }
    ]
  },
  "checkpoints": {
    "total": 10,
    "no_blockers": 8,
    "blockers_reported": 2,
    "recent_blockers": [
      { "shift_date": "2026-12-06", "blocker_details": "Test environment OAuth callback failing" }
    ]
  },
  "calendar_events": [
    { "date": "2026-12-08", "types": ["dsr_submitted", "task_completed"] },
    { "date": "2026-12-06", "types": ["blocker_reported", "dsr_submitted"] }
  ]
}
```

#### Endpoint 3 — `GET /api/moie/context/lead/{lead_id}/team?days=7`
Returns all projects where `lead_id` is Primary Lead (`Project.lead_id`) or Secondary Lead (`Project.secondary_leads`), each teammate's summary strip, and the Lead's own operational metrics (approval turnaround SLA, standup cadence, pending approvals).

#### Endpoint 4 — `POST /api/moie/notifications`
Allows `moie-platform` to push mentoring notifications directly into COE Hub's `notifications` table (reusing shift/presence eligibility and Primary-first lead routing):
```json
{
  "user_id": "uuid",
  "type": "moie_15d_feedback_due",
  "title": "15-Day Feedback Due: Ash",
  "body": "Time for your 2-minute 15-day pulse update for Ash so MOiE can refresh her growth plan.",
  "priority": "NORMAL",
  "project_id": "uuid",
  "idempotency_key": "moie-15d-feedback-{profile_id}-cycle-2",
  "metadata_": {
    "source": "moie_platform",
    "deep_link": "/teams/{ash_id}/feedback?cycle=2"
  }
}
```
New notification types to support in COE Hub's `NOTIFICATION_TYPES`:
- `moie_onboarding_required` (Lead alert when a new tester is synced from COE Hub)
- `moie_agent_initialized` (Tester alert once Lead submits onboarding profile)
- `moie_15d_feedback_due` (Lead alert every 15 days)
- `moie_growth_nudge` (Tester milestone/learning nudge)
- `moie_weekly_reflection` (Weekly personal/career reflection prompt)
- `moie_course_assigned` (When MOiE or Lead recommends an iTransform course/assignment)

### 4.2 Real-Time Webhooks (`coe_hub` → `moie-platform`)
`backend/services/moie_webhook.py` sends fire-and-forget async `POST {MOIE_WEBHOOK_URL}` requests (timeout 3s, 1 retry, completely no-op when `MOIE_WEBHOOK_URL` is unset).

- **Header Signature:** `X-MOiE-Signature: sha256=<HMAC_SHA256(MOIE_WEBHOOK_SECRET, raw_body)>`
- **Envelope Format:**
```json
{
  "event_id": "uuid",
  "event_type": "task.updated",
  "occurred_at": "2026-12-09T09:45:00Z",
  "project_id": "uuid",
  "user_id": "uuid",
  "actor_id": "uuid",
  "payload": {}
}
```
- **5 Triggered Events:**
  1. `project.team_updated` *(fired in `routes/projects.py`)* → Creates/updates `moie_project_sync` and inserts `moie_onboarding_profiles` (`status = 'pending_onboarding'`) for newly added testers; sends `moie_onboarding_required` to Primary Lead.
  2. `task.updated` *(fired in `routes/task_allocation.py`)* → Refreshes cached Career Dashboard snapshot; **auto-ticks** completed tasks (`status == 'submitted'`) and updates completion bar charts.
  3. `dsr.submitted` *(fired in `routes/reports.py`)* → Updates calendar dot, DSR streak XP, and invalidates weekly digest cache.
  4. `approval.completed` *(fired on Bugsy / TestSmith approvals)* → Awards XP/badges and refreshes quality profile.
  5. `checkpoint.blocker_reported` *(fired in `routes/checkpoints.py`)* → Surfaces blocker alert in Lead's `Teams` folder and triggers blocker coaching suggestion for tester.

### 4.3 Shared Notification Bell Reuse
MOiE Frontend points its Notification Bell component directly at COE Hub's existing notification routes (using the same Bearer JWT + CORS):
- `GET {COE_HUB_BASE_URL}/api/notifications`
- `GET {COE_HUB_BASE_URL}/api/notifications/unread-count`
- `POST {COE_HUB_BASE_URL}/api/notifications/read`
- `DELETE {COE_HUB_BASE_URL}/api/notifications/{id}` *(per-item `×` dismiss)*
- `DELETE {COE_HUB_BASE_URL}/api/notifications` *(Clear all)*

---

## 5. Exact COE Hub Models Reused (Reference Map)

| COE Hub Model (`D:\Coe\moie\backend\models\`) | Key Columns Read | Consumed By in MOiE |
|---|---|---|
| `task_allocation.py` (`TaskAssignment`, `TaskAllocationSnapshot`) | `change_summary`, `task_type`, `status`, `rationale`, `growth_note`, `bug_id`, `created_at` | Auto-ticking Upcoming Submissions, Monthly Bar Chart, Agent Context |
| `assignment_report.py` (`AssignmentReport`) | `progress_pct`, `is_blocked`, `questions`, `answers`, `created_at` | Agent task-substance understanding, Stuck-task detection |
| `standup.py` (`DsrSubmission`, `StandupWorkflow`) | `tasks_accomplished`, `tomorrow_plan`, `ai_summary`, `blockers`, `bugs_reported`, `test_cases_executed`, `report_date` | Weekly accomplishments digest, Calendar dots, Streak XP |
| `project_skill.py` (`ProjectSkill`, `TesterSkillMark`) | `name`, `description`, `known`, `level` (1–5) | Pre-seeds Lead Onboarding Technical Skills Radar, Skill Rank card, Gap-based iTransform matching |
| `tester_skill.py` (`TesterEvaluation`) | `feedback`, `created_by`, `created_at` | Career Agent coaching tone & improvement areas |
| `bug_report.py` (`BugReport`) | `title`, `severity`, `status`, `dynamic_fields`, `created_at` | Bug quality insights, Severity mix in Lead Teams view |
| `test_case.py` (`TestCaseRun`, `GeneratedTestCase`) | `coverage_level`, `approval_status`, `submitted_at`, `approved_at` | Approval rate, Lead SLA metric, Quality XP |
| `test_management.py` (`TestCase`, `TestRun`, `RunCase`, `TestResult`) | `status`, `review_note`, `current_status`, `duration_ms`, `executed_at` | Open Test Runs in Upcoming Submissions, Execution velocity |
| `checkpoint.py` (`ProgressCheckpoint`) | `response` (`NO_BLOCKERS` / `BLOCKER_REPORTED`), `blocker_details`, `shift_date` | Recurring blocker detection, Lead early-risk alert |
| `notification.py` (`Notification`) | `type`, `status`, `priority`, `metadata_`, `sent_at`, `read_at` | Shared Notification Bell + event audit timeline |
| `user.py`, `presence.py`, `resource_alloc.py` | `role`, `capacity_hours_per_day`, `UserPresence.status`, `RmAllocation.allocation_pct` | Workload/burnout guardrails (no heavy nudges on OOO or 100% load) |
| `project.py` (`Project`, `UserProject`) | `lead_id`, `secondary_leads`, `project_role`, `shift_start_time`, `shift_end_time`, `timezone` | Auto-populated Lead `Teams` folders & shift-aware scheduling |

---

## 6. Gated Lead Onboarding & Multi-Visualization Profile Form

### 6.1 Gated Activation Flow
1. Project & team members are created/updated in COE Hub → webhook `project.team_updated` (or periodic `GET /api/moie/roster` sync) creates `moie_onboarding_profiles` rows with `status = 'pending_onboarding'`.
2. **While `pending_onboarding`:**
   - The **Tester** can immediately use their **Personal Tab** (private chat, personal goals, personal tasks).
   - The Tester's **Career Tab** displays a friendly waiting card: *"Your Project Lead is setting up your personalized Career Mentoring baseline — check back shortly!"*
   - The **Project Lead** sees an **Onboarding Progress Banner** in `Teams` (`Onboarded: 2 / 5 teammates`) with a bright **"Onboard Tester"** action on each pending teammate card.
3. **When the Lead submits the Onboarding Form for a tester:**
   - `moie_onboarding_profiles.status` transitions to `'active'` and `initialized_at` is stamped.
   - `MOiE` immediately invokes the **Initialization Pipeline**:
     1. Merges Lead Onboarding Profile + COE Hub `ProjectSkill` / `TesterSkillMark` + recent COE Hub history.
     2. Generates the tester's **Initial Career Growth Roadmap** (Top 3 Skill Tracks + first week's career stretch tips + recommended **iTransform** courses/assignments).
     3. Schedules the first **15-Day Lead Feedback Cycle** (`due_date = today + 15 days`).
     4. Sends `moie_agent_initialized` notification to the tester.

### 6.2 All 13 Lead Onboarding Dimensions & Distinct UI Visualizations

Every field uses a distinct interactive visual widget (never a monotonous list of plain dropdowns):

| # | Field Key | Display Label | Distinct Visualization Component | Range / Values | Agent & Dashboard Usage |
|---|---|---|---|---|---|
| 1 | `productivity_baseline_pct` & `productivity_target_pct` | **Productivity & Growth Boost Bar** | **Draggable Dual-Handle Gradient Momentum Bar** (shows baseline + glowing boost zone as Lead drags target higher, with live velocity label) | `0–100%` | Sets target output curve on Career Dashboard and paces daily recommended workload. |
| 2 | `proactiveness_score` | **Proactiveness** | **5-Step Segmented Energy Pulse Meter** (vertical rising bars shifting amber → emerald) | `1 Reactive` · `2 Prompted` · `3 Self-Starter` · `4 Proactive` · `5 Ownership Driver` | Coaches ownership behaviors (early clarification, exploratory testing, bug triage initiative). |
| 3 | `communication_score` | **Communication** | **Semi-Circular Radial Gauge / Dial** (draggable arc with clarity badge) | `1–5` | Shapes DSR writing tips, bug description clarity coaching, and communication courses on iTransform. |
| 4 | `experience_tier` | **Experience Level** | **3-Tier Illustrated Stepper Cards** (icon + level description cards) | `beginner` · `intermediate` · `advanced` | Filters iTransform course difficulty and tunes agent explanation depth. |
| 5 | `team_bonding_score` | **Team Bonding & Interaction** | **5-Node Interactive Peer Connection Ring** (nodes illuminate & connect as score rises) | `1 Solo` · `2 Cooperative` · `3 Collaborative` · `4 Team Glue` · `5 Peer Mentor` | Suggests pair testing, team demos, or peer-review mentoring habits. |
| 6 | `technical_skills_json` | **Technical Skills** | **Interactive Live Radar / Spider Chart + Clickable Skill Chips** (pre-populated from COE Hub `ProjectSkill` & `TesterSkillMark`) | `1–5` per project skill | Identifies concrete skill gaps (`<= 2`), populates Top 3 Growth Track cards, and selects iTransform technical courses. |
| 7 | `domain_knowledge_pct` | **Domain & Product Understanding** | **Circular Mastery Ring / Donut Dial** | `0–100%` | Recommends product/domain walkthroughs and spec-focused exploratory charters. |
| 8 | `bug_quality_score` | **Bug Quality & Analytical Depth** | **Horizontal Precision Spectrum Bar** | `1 Basic` → `5 Root-Cause Investigator` | Focuses Bugsy coaching on repro clarity, log attachment, and edge-case discovery. |
| 9 | `time_reliability_score` | **Time Management & Reliability** | **On-Time Consistency Speedometer Gauge** | `1 Needs Structure` → `5 Highly Reliable` | Adjusts task chunking size and reminder style. |
| 10 | `adaptability_score` | **Adaptability & Learning Agility** | **5-Bolt Spark Stepper** | `1 Steady` → `5 Rapid Learner` | Controls how fast the agent introduces stretch tasks & advanced modules. |
| 11 | `learning_styles` | **Preferred Learning Style** | **Multi-Select Visual Icon Cards** | `video_courses`, `hands_on_labs`, `pair_testing`, `docs_guides`, `bug_drills` | Ranks iTransform recommendations by format (e.g., labs vs. videos). |
| 12 | `growth_focus_tags` | **Next 30–60 Day Growth Focus** | **Priority Tag Picker (Select Top 2–3)** | Project skills + soft skills (e.g., `API Testing`, `Automation`, `Communication`, `Leadership Prep`) | Sets the active theme for Career Chat and dashboard tracks until the next 15-day review. |
| 13 | `lead_notes` | **Additional Lead Insights** | **Rich Free-Text Box** with clickable prompt chips (*Strengths*, *Blind Spots*, *Best Coaching Style*, *Career Ambition*) | Free text (max 3000 chars) | Injected directly into the Career Mentoring Agent's system prompt context. |

---

## 7. 15-Day Lead Feedback Loop

1. **Automated Scheduler (APScheduler in `moie-platform`):** Runs daily at 09:30 `Asia/Kolkata`. For every active `moie_onboarding_profiles` row where `today >= next_feedback_due_date`, creates a pending `moie_lead_feedback_cycles` row (`cycle_number = prev + 1`) and calls COE Hub's `POST /api/moie/notifications` (`type = 'moie_15d_feedback_due'`, routed to the project's Primary Lead / active Secondary Lead).
2. **2-Minute Delta UI:** When the Lead clicks the notification or opens `Teams → Ash → 15-Day Feedback`:
   - Every visual control (Productivity bar, Proactiveness meter, Communication gauge, Team Bonding ring, Tech Skills Radar, etc.) is **pre-filled with the previous cycle's values**.
   - As the Lead drags any control, live delta chips appear (`↑ +1`, `↑ +15%`, `→ Same`, `↓ -1`) alongside a **Before vs. After Radar Overlay**.
   - Two concise text inputs: **"What improved in the last 15 days?"** and **"Focus for the next 15 days?"**.
3. **Agent Recalibration on Submit:**
   - Computes and stores `delta_scores_json`.
   - Re-runs the Mentoring Agent with **(a) 15-day feedback deltas + (b) last 15 days of COE Hub work telemetry + (c) iTransform course completions**.
   - Refreshes the tester's Growth Tracks, recommends next-level iTransform courses/assignments, updates the before/after trend chart on both Lead and Tester dashboards, and schedules `due_date = today + 15 days` for the next cycle.

---

## 8. iTransform Learning Platform Integration

### 8.1 Course & Assignment Recommendation Flow
1. **Catalog Sync (`moie_itransform_catalog`):** Stores available iTransform courses, hands-on labs, and graded assignments (`external_course_id`, `title`, `course_type`, `level`, `skill_tags`, `total_lessons`, `deep_link_url`).
2. **Matching Engine:** Ranks catalog entries by:
   - Skill tag overlap with `growth_focus_tags` + COE Hub `ProjectSkill` gaps (`level <= 2`)
   - Experience tier alignment (`beginner` / `intermediate` / `advanced`)
   - `learning_styles` preference (`course` vs. `lab` vs. `assignment`)
   - Recent COE Hub friction (e.g., repeated `ProgressCheckpoint` blockers or `TestCase.review_note` feedback)
3. **Seamless 1-Click Redirect:** Clicking any course/assignment card in MOiE opens iTransform in a new tab using a deep link:
   `{ITRANSFORM_BASE_URL}/launch?course_id={external_course_id}&ref=moie&enrollment_id={enrollment_id}`
   *(Passes SSO token/email when corporate SSO is shared).*

### 8.2 Progress Tracking Back into MOiE (3 Pluggable Adapters)
Implement a clean adapter interface `ITransformSyncAdapter` so you can start immediately and upgrade when iTransform API credentials are provided:
- **Adapter A (`api`):** Periodic poll (`GET /api/users/{email}/enrollments`) + webhook receiver (`POST /api/webhooks/itransform`) receiving `lessons_completed`, `progress_pct`, `assignment_score`, `completed_at`.
- **Adapter B (`lti_xapi`):** Receives standard xAPI / LTI Advantage grade & completion callbacks.
- **Adapter C (`fallback` — Phase 1 ready out of the box):** Admin/Lead uploads/imports iTransform catalog (JSON/CSV with URLs & lesson counts); MOiE tracks outbound launches (`in_progress`), lets the tester update lesson progress / attach completion certificate, and optionally lets the Lead verify completion in 1 click.

### 8.3 Closed-Loop Dashboard & Agent Updates
- Completed lessons & `%` populate the **Top 3 Growth Track Hero Cards** (`Progress: 78% · 30 lessons`).
- Assigned iTransform assignments appear in **Upcoming Submissions** alongside COE Hub work tasks and auto-tick when completed.
- Completing a course awards **Skill Rank XP + Badges**, informs the MOiE Agent to level up future suggestions (e.g., Beginner → Intermediate), and appears in the Lead's `Teams → Teammate Progress` tab.

---

## 9. MOiE Platform Database Schema (`moie_mentor` PostgreSQL)

All tables use `UUID` primary keys (`uuid4`) and `TIMESTAMP WITH TIME ZONE` (`UTC`), referencing COE Hub `user_id` and `project_id` UUIDs (no cross-DB FK constraints — logical UUID references kept in sync via webhooks/roster API).

```sql
-- 1. Synced COE Hub project & roster mirror
CREATE TABLE moie_project_sync (
    id UUID PRIMARY KEY,
    coe_project_id UUID UNIQUE NOT NULL,
    name VARCHAR(200) NOT NULL,
    code VARCHAR(30) NOT NULL,
    primary_lead_id UUID,
    secondary_lead_ids JSONB NOT NULL DEFAULT '[]',
    project_skills JSONB NOT NULL DEFAULT '[]',
    timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Gated Lead Onboarding Profile (one per tester per project)
CREATE TABLE moie_onboarding_profiles (
    id UUID PRIMARY KEY,
    tester_id UUID NOT NULL,
    coe_project_id UUID NOT NULL,
    onboarded_by_lead_id UUID,
    status VARCHAR(30) NOT NULL DEFAULT 'pending_onboarding', -- pending_onboarding | active | archived
    productivity_baseline_pct SMALLINT,
    productivity_target_pct SMALLINT,
    proactiveness_score SMALLINT,       -- 1..5
    communication_score SMALLINT,       -- 1..5
    experience_tier VARCHAR(20),        -- beginner | intermediate | advanced
    team_bonding_score SMALLINT,        -- 1..5
    domain_knowledge_pct SMALLINT,      -- 0..100
    bug_quality_score SMALLINT,         -- 1..5
    time_reliability_score SMALLINT,    -- 1..5
    adaptability_score SMALLINT,        -- 1..5
    technical_skills_json JSONB NOT NULL DEFAULT '{}', -- {"API Testing": 3, "Playwright": 1}
    learning_styles JSONB NOT NULL DEFAULT '[]',
    growth_focus_tags JSONB NOT NULL DEFAULT '[]',
    lead_notes TEXT NOT NULL DEFAULT '',
    initialized_at TIMESTAMPTZ,
    next_feedback_due_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tester_id, coe_project_id)
);

-- 3. 15-Day Lead Feedback Cycles (delta tracking)
CREATE TABLE moie_lead_feedback_cycles (
    id UUID PRIMARY KEY,
    onboarding_profile_id UUID NOT NULL REFERENCES moie_onboarding_profiles(id) ON DELETE CASCADE,
    submitted_by_lead_id UUID,
    cycle_number INTEGER NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending | submitted | overdue
    due_date DATE NOT NULL,
    updated_scores_json JSONB NOT NULL DEFAULT '{}',
    delta_scores_json JSONB NOT NULL DEFAULT '{}',
    improvement_notes TEXT NOT NULL DEFAULT '',
    next_15d_focus TEXT NOT NULL DEFAULT '',
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (onboarding_profile_id, cycle_number)
);

-- 4. Chat Threads (strict scope isolation: personal | career | lead_team_query)
CREATE TABLE moie_threads (
    id UUID PRIMARY KEY,
    owner_user_id UUID NOT NULL,
    subject_user_id UUID,                 -- populated ONLY for Lead's Teams query chat about a teammate
    coe_project_id UUID,
    scope VARCHAR(20) NOT NULL,           -- personal | career | lead_team_query
    title VARCHAR(200) NOT NULL DEFAULT 'New Chat',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ix_moie_threads_owner_scope ON moie_threads (owner_user_id, scope);

-- 5. Chat Messages
CREATE TABLE moie_messages (
    id UUID PRIMARY KEY,
    thread_id UUID NOT NULL REFERENCES moie_threads(id) ON DELETE CASCADE,
    sender VARCHAR(20) NOT NULL,          -- user | assistant
    content TEXT NOT NULL,
    context_snapshot JSONB NOT NULL DEFAULT '{}',
    suggested_actions JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. User Goals (personal or career)
CREATE TABLE moie_goals (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    coe_project_id UUID,
    scope VARCHAR(20) NOT NULL,           -- personal | career
    title VARCHAR(255) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'General',
    progress_pct SMALLINT NOT NULL DEFAULT 0,
    target_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'active', -- active | completed | paused
    created_by VARCHAR(20) NOT NULL DEFAULT 'user', -- user | moie_agent
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Personal & Agent-Suggested Practice Tasks (manual tick)
CREATE TABLE moie_personal_tasks (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    goal_id UUID REFERENCES moie_goals(id) ON DELETE SET NULL,
    scope VARCHAR(20) NOT NULL DEFAULT 'personal', -- personal | career_practice
    title VARCHAR(300) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'Practice',
    source VARCHAR(20) NOT NULL DEFAULT 'user_created', -- user_created | agent_suggested
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    due_date DATE,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Skill Tracks & Gamification XP
CREATE TABLE moie_skill_tracks (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    coe_project_id UUID,
    coe_project_skill_id UUID,
    scope VARCHAR(20) NOT NULL,           -- personal | career
    track_name VARCHAR(200) NOT NULL,
    level_label VARCHAR(30) NOT NULL DEFAULT 'Beginner',
    lessons_total INTEGER NOT NULL DEFAULT 10,
    lessons_done INTEGER NOT NULL DEFAULT 0,
    progress_pct SMALLINT NOT NULL DEFAULT 0,
    xp_points INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Weekly Career Digests (powers fast Lead Teams summaries without raw chat exposure)
CREATE TABLE moie_weekly_digests (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    coe_project_id UUID NOT NULL,
    week_start DATE NOT NULL,
    work_metrics JSONB NOT NULL DEFAULT '{}',
    itransform_metrics JSONB NOT NULL DEFAULT '{}',
    career_summary TEXT NOT NULL DEFAULT '',
    learned_highlights JSONB NOT NULL DEFAULT '[]',
    improvement_areas JSONB NOT NULL DEFAULT '[]',
    next_suggestions JSONB NOT NULL DEFAULT '[]',
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, coe_project_id, week_start)
);

-- 10. iTransform Course Catalog & User Enrollments
CREATE TABLE moie_itransform_catalog (
    id UUID PRIMARY KEY,
    external_course_id VARCHAR(120) UNIQUE NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    course_type VARCHAR(30) NOT NULL DEFAULT 'course', -- course | assignment | lab
    level VARCHAR(20) NOT NULL DEFAULT 'beginner',     -- beginner | intermediate | advanced
    skill_tags JSONB NOT NULL DEFAULT '[]',
    total_lessons INTEGER NOT NULL DEFAULT 1,
    estimated_hours REAL NOT NULL DEFAULT 1.0,
    deep_link_url VARCHAR(1024) NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE moie_itransform_enrollments (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    coe_project_id UUID,
    catalog_id UUID NOT NULL REFERENCES moie_itransform_catalog(id) ON DELETE CASCADE,
    assigned_by VARCHAR(20) NOT NULL DEFAULT 'moie_agent', -- moie_agent | lead | self
    status VARCHAR(20) NOT NULL DEFAULT 'recommended',     -- recommended | in_progress | completed
    lessons_completed INTEGER NOT NULL DEFAULT 0,
    progress_pct SMALLINT NOT NULL DEFAULT 0,
    assignment_score REAL,
    due_date DATE,
    certificate_url VARCHAR(1024),
    launched_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, catalog_id)
);
```

---

## 10. Dashboard & UI Architecture (5 Views)

Follow the clean modern dashboard layout: Left Icon/Label Sidebar, Top Bar (`Career` / `Personal` Switcher, Search, **Shared Notification Bell**, Profile), Dark Hero Banner with Top 3 Progress Cards, Coral Bar Chart Card, Yellow Skill Rank Card, Blue Checklist Table Card, Mint Calendar Card, and AI Insights Strip.

1. **Tester — Career Dashboard (Auto-Synced):**
   - Hero Banner + Top 3 Active Growth/iTransform Track Cards (`Progress %` + `Lessons` + 1-click **"Launch on iTransform ↗"** or **"Chat with MOiE"**).
   - Tasks Completed Bar Chart (`Daily / Weekly / Monthly` toggle) from COE Hub `TaskAssignment` + `RunCase` + `DsrSubmission`.
   - Skill Rank, XP & Badges Card (from `TesterSkillMark`, DSR streaks, approved bugs/TCs, iTransform completions) + expandable Radar Chart (showing 15-day evolution).
   - Upcoming Submissions Table (**Auto-ticks** COE Hub `TaskAssignment`s, open `RunCase`s, daily DSR, and assigned iTransform assignments).
   - Activity & Milestone Calendar (DSRs, checkpoints, blockers, course due dates).
   - MOiE AI Insights Strip (*What You Learned*, *Focus Areas*, *Next Suggested Drill/Course*).
2. **Tester & Lead — Personal Dashboard (🔒 Strictly Private):**
   - Same visual layout with a visible **🔒 Private — Only You Can See This** pill.
   - Personal goals/tracks, manually-ticked daily checklist, personal skill wishlist, personal study bar chart, and Private Mentoring Chat where user can ask MOiE to create practice tasks.
3. **Lead — Career Dashboard:**
   - Lead's own operational metrics: approval turnaround SLA (Bugsy & TestSmith), standup cadence, team allocation balance, auto-ticking pending Lead actions (pending onboarding forms, 15-day feedback due, pending COE Hub approvals).
4. **Lead — Teams Dashboard:**
   - **Overview Grid:** Onboarding progress banner (`Onboarded: X / N`), Team KPI strip, and auto-populated teammate folder cards (`Ash`, `Madhu`, ...) with live presence, weekly task ring, status badge (`Pending Onboarding`, `15-Day Feedback Due`, `On Track`, `Blocked`, `Missing DSR`).
   - **Inside Teammate Folder (e.g. `Ash`):**
     - **Tab 1 — Progress & Growth:** Weekly AI accomplishment digest, task trend chart, Before/After 15-Day Skill Radar overlay, iTransform course progress, recurring blocker alerts, and **Edit Onboarding / Submit 15-Day Feedback** button.
     - **Tab 2 — Ask MOiE About Ash:** Scoped Q&A chat (*"What did Ash accomplish this week?"*, *"Where is she blocked?"*, *"Suggest her next stretch task or iTransform course"*). Strictly reads COE Hub telemetry + Onboarding/15d cycles + iTransform + `career` digests.

---

## 11. AI Mentoring Agent Personas & Prompt Contracts

| Agent Mode | Scope | Context Injected Into System Prompt | Allowed Tools |
|---|---|---|---|
| **`TesterCareerMentor`** | `career` | Onboarding profile + latest 15-day feedback deltas + 14-day COE Hub JSON (`GET /api/moie/context/user/{id}`) + iTransform enrollments & catalog matches + last 10 career chat messages | `recommend_itransform_course`, `create_career_practice_task`, `update_skill_track_note` |
| **`PersonalGrowthCoach`** | `personal` | ONLY user's `scope = 'personal'` goals, personal tasks, personal skill tracks, and personal chat history | `create_personal_task`, `create_personal_goal`, `suggest_study_plan` |
| **`LeadTeamsAdvisor`** | `lead_team_query` | Teammate's Onboarding profile + 15-day feedback history + COE Hub JSON + iTransform enrollments + `moie_weekly_digests` (**ZERO `personal` data**) | `summarize_period`, `recommend_next_stretch_task`, `assign_itransform_course` |

---

## 12. Suggested New Repo Structure (`moie-platform/`)

```text
moie-platform/
├── MOIE_PLATFORM_SPEC.md          # Copy of this specification
├── .env
├── backend/
│   ├── main.py                    # FastAPI app + CORS + APScheduler (15-day feedback & weekly digest)
│   ├── config.py                  # Pydantic Settings (.env loader)
│   ├── database.py                # SQLAlchemy engine for moie_mentor DB
│   ├── auth.py                    # Shared JWT verifier + PrivacyPolicyGuard
│   ├── models/
│   │   ├── onboarding.py          # MoieProjectSync, MoieOnboardingProfile, MoieLeadFeedbackCycle
│   │   ├── chat.py                # MoieThread, MoieMessage
│   │   ├── growth.py              # MoieGoal, MoiePersonalTask, MoieSkillTrack, MoieWeeklyDigest
│   │   └── itransform.py          # MoieITransformCatalog, MoieITransformEnrollment
│   ├── services/
│   │   ├── coe_hub_client.py      # HTTP client for /api/moie/roster, /context/*, /notifications
│   │   ├── webhook_handler.py     # HMAC verification + handlers for 5 COE Hub events
│   │   ├── onboarding_service.py  # Profile validation, delta computation, agent initialization
│   │   ├── agent_orchestrator.py  # TesterCareerMentor, PersonalGrowthCoach, LeadTeamsAdvisor
│   │   ├── itransform_adapter.py  # Pluggable API / LTI / Fallback sync + deep-link builder
│   │   └── scheduler.py           # Daily 15-day feedback trigger + weekly digest generator
│   └── routes/
│       ├── auth.py                # Login proxy to COE Hub + /me
│       ├── webhooks.py            # POST /api/webhooks/coe-hub & /itransform
│       ├── onboarding.py          # GET/POST onboarding profile + 15-day feedback endpoints
│       ├── dashboard.py           # GET /api/dashboard?scope=career|personal & /api/dashboard/lead
│       ├── chat.py                # Personal, Career & Lead Team Query chat endpoints
│       ├── personal.py            # CRUD for personal goals, tasks, skills
│       ├── teams.py               # Lead Teams folders, teammate progress & scoped Q&A
│       └── itransform.py          # Catalog, recommendations, launch redirect, progress update
└── frontend/
    ├── package.json               # React + Vite + Lucide + Recharts (for bar/radar/radial visuals)
    └── src/
        ├── api/client.js          # Talks to :8001 (MOiE) + :8000 (COE Hub Auth & Shared Bell)
        ├── components/
        │   ├── SharedNotificationBell.jsx
        │   ├── OnboardingModal.jsx          # 13 multi-visual controls (slider, pulse, gauge, radar, etc.)
        │   ├── Feedback15DayModal.jsx       # Pre-filled delta controls + Before/After radar overlay
        │   └── ITransformCourseCard.jsx     # Deep-link redirect + progress bar
        └── pages/
            ├── CareerDashboard.jsx
            ├── PersonalDashboard.jsx
            ├── MentoringChat.jsx
            ├── LeadCareerDashboard.jsx
            └── LeadTeamsWorkspace.jsx       # Folder grid (Ash, Madhu) + Progress Tab + Scoped Q&A
```

---

## 13. Phased Build Checklist

- **Phase 1 — COE Hub Bridge (`D:\Coe\moie`):**
  1. Add `backend/routes/moie_bridge.py` (4 endpoints: `/roster`, `/context/user/{id}`, `/context/lead/{id}/team`, `/notifications`).
  2. Add `backend/services/moie_webhook.py` and hook into `projects.py`, `task_allocation.py`, `reports.py`, Bugsy/TestSmith approvals, and `checkpoints.py`.
  3. Update `CORS_ALLOW_ORIGINS` and add `MOIE_*` settings in `backend/config.py` + `.env`.
- **Phase 2 — MOiE Platform Core & Gated Onboarding (`moie-platform`):**
  1. Scaffold FastAPI + React/Vite + `moie_mentor` DB schema + shared JWT login + `PrivacyPolicyGuard`.
  2. Implement roster sync + webhook receiver + **13-dimension Multi-Visualization Lead Onboarding Form** + agent initialization gate.
- **Phase 3 — Dashboards, Mentoring Chats & Teams Workspace (`moie-platform`):**
  1. Build Tester Career Dashboard (auto-ticking COE Hub items, bar chart, skill rank, calendar), Personal Dashboard (🔒 Private), Lead Career Dashboard, and Lead Teams Folders (`Ash`, `Madhu`).
  2. Wire `TesterCareerMentor`, `PersonalGrowthCoach`, and `LeadTeamsAdvisor` with live COE Hub context injection.
- **Phase 4 — 15-Day Feedback Loop & iTransform Integration (`moie-platform`):**
  1. Add APScheduler 15-day feedback reminders (via COE Hub Notification Bell) + delta feedback UI + before/after radar overlay.
  2. Integrate iTransform course catalog, AI course matcher, 1-click deep-link redirect, and pluggable progress sync adapter.
