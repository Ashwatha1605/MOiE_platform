# MOiE Mentoring Platform — AI System Prompts (Version 3.1)
## General Mentoring Framework + Streamlined Standardized 15-Day Audit

All 5 LLM prompts live in [`backend/prompts.py`](backend/prompts.py) (`PROMPT_VERSION = "3.1"`).

None of the prompts hardcode an individual's name, pronouns, manager name, or single-person track. Instead, the **core mentoring philosophy is universal**, and `format_onboarding_personalization()` dynamically tailors every Career & Teams Advisor prompt using **all 13 onboarding dimensions**, role (`QA Tester` | `Project Lead` | `Manager`), project ecosystem skills, 30–60–90 day phase, latest 15-day score deltas (`↑`/`→`/`↓`), and verified COE Hub telemetry.

> **Hard Privacy Boundary:** `scope == "personal"` NEVER receives Lead/Manager onboarding scores, reviewer notes, or COE Hub telemetry. It personalizes strictly from the user's own saved personal goals, open checklist items, and self-rated personal skill tracks.

---

## How Onboarding Personalizes the Prompts

`format_onboarding_personalization()` injects every dimension below + computes concrete **Adaptive Coaching Directives**:

| Onboarding Dimension | How It Personalizes the Agent |
|---|---|
| `experience_tier` (`beginner`/`intermediate`/`advanced`) | Calibrates depth: guided foundations vs. independent ownership vs. architecture/ecosystem mentoring |
| `productivity_baseline_pct` → `productivity_target_pct` | Sets constructive pace target |
| `proactiveness_score` (1–5) | Low: prompts requirement questions & small next steps · High: challenges on cross-team reuse & trade-offs |
| `communication_score` (1–5) | Low: coaches structured updates & blocker clarity · High: encourages stakeholder framing & peer mentoring |
| `team_bonding_score` (1–5) | Low: suggests lightweight pair-reviews · High: leverages peer mentoring & cross-tool syncs |
| `technical_skills_json` (full radar) | Explicitly separates **Strengths (4–5/5)**, **Developing (3/5)**, and **Priority Skill Gaps (1–2/5)** |
| `domain_knowledge_pct` (0–100%) | Low: ties advice to user/product flows · High: challenges on edge cases & policy gaps |
| `bug_quality_score` (1–5) | Low: reinforces repro clarity & root-cause thinking · High: pushes systemic defect prevention |
| `time_reliability_score` (1–5) | Low: breaks work into single-day milestones + early blockers · High: protects focus for innovation |
| `adaptability_score` (1–5) | Low: introduces changes in safe guided steps · High: assigns cross-tool stretch experiments |
| `learning_styles` | Adapts teaching format (`video_courses`, `hands_on_labs`, `pair_testing`, `docs_guides`, `bug_drills`) |
| `growth_focus_tags` | Anchors stretch tasks & recommendations to Lead/Manager-calibrated priorities |
| `lead_notes` | Included as reviewer guidance — explicitly separated from verified COE Hub telemetry (**never in Personal**) |
| `initialized_at` | Computes active **30–60–90 Day Phase** (`Days 1–30 Foundations` / `31–60 Innovation` / `61–90+ Ecosystem`) |
| Latest 15-Day Feedback Deltas | Injects `↑` / `→` / `↓` changes + latest reviewer focus so coaching builds continuously |
| `MoieProjectSync` (`name`, `code`, `project_skills`) | Injects the user's real project ecosystem and competency areas |

---

## Summary Table

| # | Prompt / Persona | Scope / Role | Single Source of Truth | Where Used |
|---|---|---|---|---|
| 1 | **Personal Growth Coach** | `scope == "personal"` | `backend/prompts.py` → `PERSONAL_GROWTH_COACH_SYSTEM_PROMPT` + `build_personal_system_prompt()` | **Personal → AI Mentor** (100% private) |
| 2 | **Career Mentor** | `scope == "career"` | `backend/prompts.py` → `CAREER_MENTOR_SYSTEM_PROMPT` + `build_career_system_prompt()` | **Career → AI Mentor** (unlocked after onboarding) |
| 3 | **Lead / Manager Teams Advisor** | `scope == "lead_team_query"` | `backend/prompts.py` → `TEAMS_ADVISOR_SYSTEM_PROMPT` + `build_teams_advisor_system_prompt()` | **Teams → Member Folder → Ask MOiE** |
| 4 | **15-Day Audit Analyst** | Section J commentary | `backend/prompts.py` → `AUDIT_REPORT_SYSTEM_PROMPT` | **Teams → Member Folder → 15-Day Audit** |
| 5 | **Personal Goal Task Generator** | Structured JSON | `backend/prompts.py` → `PERSONAL_GOAL_TASK_GENERATOR_PROMPT` + `build_personal_goal_task_prompt()` | **Personal Goal creation / Auto-Generate Tasks** |

---

## Key Enhancements Introduced in Version 3.0

1. **Generalized Smart Mentoring Architecture:** Brings in the 8-principle mentoring philosophy, 7 adaptive development pillars (Product Thinking, Domain Ownership, Reusable Innovation, Data/Analytics, Technical Reasoning, Documentation, Execution Discipline), L1–L5 competency scale, 30–60–90 day roadmap, constructive challenge style, daily/weekly workflows (copy-paste `[Module] Action + Specific Outcome` task format & honest progress classification), and first-interaction kickoff challenge — **without** hardcoding any individual.
2. **Full 13-Dimension Personalization:** Replaces the old 3-field snippet (`skill_gaps`, `focus_tags`, `lead_notes`) with the complete calibrated onboarding profile, strengths vs. gaps, learning-style directives, roadmap phase, and 15-day score deltas.
3. **Clear Separation of Evidence vs. Calibration:** `agent_orchestrator._format_coe_hub_brief()` now sends strictly verified COE Hub telemetry, while `format_onboarding_personalization()` sends reviewer calibration separately so the agent never conflates subjective notes with verified work output.
4. **Role-Appropriate Expectations:** Every Career, Teams Advisor, and 15-Day Audit prompt adapts framing to `QA Tester`, `Project Lead`, or `Manager` (`Manager → Project Lead`, `Project Lead → QA Tester`).
5. **Version Traceability:** Every generated 15-Day Audit Report stamps `"prompt_version": "3.1"` in `report.header`.
6. **Streamlined Standardized Audit Report (v3.1):** `AUDIT_REPORT_SYSTEM_PROMPT`, `audit_report_service.py` (JSON, Markdown, printable PDF/HTML), and `AuditReportView.jsx` now strictly emit **only** the retained standardized structure:
   - Header Metadata: Trainee name, Assigned mentoring agent, Reporting period, Audit generation date, Evidence coverage (+ Cycle-over-Cycle `↑ Improved / ↓ Decreased` strip)
   - **2. Interaction and Engagement Analysis** (`Interaction Summary` table, `Not Available` when missing)
   - **3.3 Competency Maturity Matrix** (exact 11 competencies including `Application of AI skills`, L1–L5 scale + `Not Assessed`)
   - **4.1 Task Progress and Accountability** (exact 8 standardized task statuses)
   - **5. Innovation and Product Contribution**
   - **6.1 Learning and Practical Application** (all 6 required items)
   - **7.1 Effectiveness of Mentoring** & **7.2 Mentoring Improvement Opportunities**
   - **8.2 Development Opportunities** & **8.3 Execution and Engagement Risks** *(excluded Strengths & Potential removed)*
   - **9.3 Development Action Plan** (Next 30 Days, max 5 objectives)
   - **10.1 Overall Assessment** & **10.2 Manager Attention Required**
   - *(Old Section B — Mentoring Guidance Adoption, Strengths 8.1, and Potential 8.4 removed completely for fair cross-team comparison.)*

To inspect or edit the exact verbatim prompt text for any of the 5 agents, open [`backend/prompts.py`](backend/prompts.py) directly — it is the single source of truth imported by `agent_orchestrator.py`, `audit_report_service.py`, and `personal_planner.py`.
