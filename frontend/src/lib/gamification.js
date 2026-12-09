/**
 * GAMIFICATION — PRESENTATION LAYER
 * ---------------------------------------------------------------------------
 * Everything in this file is *derived on the client* from fields the API already
 * returns. Nothing here is persisted and nothing is fabricated: each helper says
 * which real field it reads.
 *
 * What is REAL (server-provided):
 *   - Career:   `skill_rank { xp_points, level, badges[] }`   (GET /dashboard?scope=career)
 *   - Personal: `skill_tracks[].xp_points`, `stats.habit_streak_days`,
 *               `goals[]`, `tasks[]`                            (GET /personal/overview)
 *   - Teams:    onboarding status, 15-day cycles, telemetry     (GET /teams/*)
 *
 * What is DERIVED here (UI-only until a backend exists for it):
 *   - Personal level / rank / total XP     → see `derivePersonalProfile`
 *   - Achievement unlock state             → see `derivePersonalAchievements`
 *   - Mission codes, status, urgency       → see `missionStatus`, `urgencyLevel`
 *   - Leadership milestones                → see `deriveLeadershipMilestones`
 *
 * BACKEND INTEGRATION POINTS (proposed — not implemented):
 *   1. GET  /personal/profile      → { xp_total, level, rank, xp_events[] }  (persist XP ledger so
 *                                    XP never decreases when a task is un-ticked)
 *   2. GET  /personal/achievements → persisted unlock history + unlocked_at timestamps
 *                                    (today streak medals re-lock when a streak breaks)
 *   3. goals.priority (enum)       → replaces deadline-derived `urgencyLevel`
 *   4. goals.kind (main|side)      → replaces "unlinked task = side quest"
 *   5. POST /personal/reflections  → persisted journal entries for the Reflection section
 */

/* ── Levels & ranks ─────────────────────────────────────────────────────── */

/** Mirrors the backend career formula: level = floor(xp / 250) + 1 */
export const XP_PER_LEVEL = 250;

export const RANK_TITLES = [
  "Initiate", // 1
  "Scout", // 2
  "Pathfinder", // 3
  "Explorer", // 4
  "Operator", // 5
  "Specialist", // 6
  "Vanguard", // 7
  "Architect", // 8
  "Sentinel", // 9
  "Paragon", // 10+
];

export function rankTitle(level) {
  return RANK_TITLES[Math.min(Math.max(level, 1), RANK_TITLES.length) - 1];
}

export function levelFromXp(xp) {
  const safe = Math.max(0, Math.round(Number(xp) || 0));
  const level = Math.floor(safe / XP_PER_LEVEL) + 1;
  const into = safe % XP_PER_LEVEL;
  return {
    xp: safe,
    level,
    rank: rankTitle(level),
    into,
    toNext: XP_PER_LEVEL - into,
    pct: Math.round((into / XP_PER_LEVEL) * 100),
    nextRank: rankTitle(level + 1),
  };
}

/**
 * Personal XP (derived):
 *   Σ skill-track xp_points (real, from API)
 * + 10 XP per completed task
 * + 50 XP per completed mission (goal at 100%)
 */
export const PERSONAL_XP_RULES = { task: 10, mission: 50 };

export function derivePersonalProfile(data) {
  const tasks = data?.tasks || [];
  const goals = data?.goals || [];
  const skills = data?.skill_tracks || [];
  const stats = data?.stats || {};
  const skillXp = skills.reduce((n, s) => n + (Number(s.xp_points) || 0), 0);
  const doneTasks = tasks.filter((t) => t.is_completed).length;
  const doneMissions = goals.filter((g) => Number(g.progress_pct) >= 100).length;
  const xp = skillXp + doneTasks * PERSONAL_XP_RULES.task + doneMissions * PERSONAL_XP_RULES.mission;
  return {
    ...levelFromXp(xp),
    breakdown: { skillXp, doneTasks, doneMissions },
    streak: Number(stats.habit_streak_days) || 0,
  };
}

/* ── Missions (goals) ───────────────────────────────────────────────────── */

export function missionCode(index) {
  return `MISSION ${String(index + 1).padStart(3, "0")}`;
}

/** completed | active | standby — derived from progress and linked objectives */
export function missionStatus(goal) {
  const pct = Number(goal?.progress_pct) || 0;
  if (goal?.status === "completed" || pct >= 100) return "completed";
  if (pct > 0 || (goal?.tasks_done || 0) > 0) return "active";
  return "standby";
}

export const STATUS_LABEL = {
  completed: "Completed",
  active: "In Progress",
  standby: "Standby",
};

/* ── Dates ──────────────────────────────────────────────────────────────── */

/** Local calendar date as YYYY-MM-DD (avoids the UTC off-by-one of toISOString). */
export function localIso(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function daysUntil(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

export function shortDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Human deadline label + tone for a due date. */
export function dueInfo(iso, completed = false) {
  if (!iso) return null;
  const n = daysUntil(iso);
  if (completed) return { label: shortDate(iso), tone: "done", days: n };
  if (n < 0) return { label: `Overdue · ${shortDate(iso)}`, tone: "overdue", days: n };
  if (n === 0) return { label: "Due today", tone: "today", days: n };
  if (n === 1) return { label: "Tomorrow", tone: "soon", days: n };
  if (n <= 7) return { label: `${n}d · ${shortDate(iso)}`, tone: "normal", days: n };
  return { label: shortDate(iso), tone: "normal", days: n };
}

/**
 * Urgency 0–3, derived purely from the deadline (no backend priority field exists yet).
 * 3 = overdue/today, 2 = within 2 days, 1 = within a week, 0 = later / undated.
 */
export function urgencyLevel(iso, completed = false) {
  if (!iso || completed) return 0;
  const n = daysUntil(iso);
  if (n <= 0) return 3;
  if (n <= 2) return 2;
  if (n <= 7) return 1;
  return 0;
}

/* ── Skills ─────────────────────────────────────────────────────────────── */

export const MASTERY_TIERS = [
  { min: 90, label: "Master", tone: "amber" },
  { min: 75, label: "Expert", tone: "violet" },
  { min: 50, label: "Adept", tone: "cyan" },
  { min: 25, label: "Apprentice", tone: "emerald" },
  { min: 0, label: "Novice", tone: "slate" },
];

export function masteryTier(pct) {
  const p = Number(pct) || 0;
  return MASTERY_TIERS.find((t) => p >= t.min) || MASTERY_TIERS[MASTERY_TIERS.length - 1];
}

/* ── Achievements (personal) ────────────────────────────────────────────── */

/**
 * Each achievement: { id, group, name, desc, icon, tone, progress, target, unlocked }.
 * `icon` is a key resolved by <Medal/>.
 */
export function derivePersonalAchievements(data) {
  const goals = data?.goals || [];
  const tasks = data?.tasks || [];
  const skills = data?.skill_tracks || [];
  const streak = Number(data?.stats?.habit_streak_days) || 0;
  const doneTasks = tasks.filter((t) => t.is_completed);
  const doneMissions = goals.filter((g) => Number(g.progress_pct) >= 100).length;
  const moieDone = doneTasks.filter((t) => t.source === "agent_suggested").length;
  const topSkill = skills.reduce((m, s) => Math.max(m, Number(s.progress_pct) || 0), 0);

  const mk = (id, group, name, desc, icon, tone, progress, target) => ({
    id,
    group,
    name,
    desc,
    icon,
    tone,
    progress: Math.min(progress, target),
    target,
    unlocked: progress >= target,
  });

  return [
    mk("first-mission", "Milestones", "Mission Briefed", "Deploy your first mission.", "flag", "violet", goals.length, 1),
    mk("first-objective", "Milestones", "First Blood", "Complete your first objective.", "zap", "cyan", doneTasks.length, 1),
    mk("mission-clear", "Milestones", "Mission Clear", "Bring any mission to 100%.", "trophy", "amber", doneMissions, 1),
    mk("obj-10", "Milestones", "Field Operator", "Complete 10 objectives.", "target", "cyan", doneTasks.length, 10),
    mk("obj-25", "Milestones", "Seasoned Operator", "Complete 25 objectives.", "medal", "violet", doneTasks.length, 25),
    mk("moie-ally", "Milestones", "AI Wingmate", "Complete 3 objectives MOiE assigned.", "sparkles", "violet", moieDone, 3),
    mk("streak-3", "Streaks", "Warm-Up", "Hold a 3-day streak.", "flame", "amber", streak, 3),
    mk("streak-7", "Streaks", "Locked In", "Hold a 7-day streak.", "flame", "amber", streak, 7),
    mk("streak-14", "Streaks", "Unbroken", "Hold a 14-day streak.", "flame", "rose", streak, 14),
    mk("streak-30", "Streaks", "Relentless", "Hold a 30-day streak.", "flame", "rose", streak, 30),
    mk("skill-adept", "Mastery", "Adept", "Raise any skill to 50%.", "gauge", "cyan", topSkill, 50),
    mk("skill-expert", "Mastery", "Expert", "Raise any skill to 75%.", "gauge", "violet", topSkill, 75),
    mk("skill-master", "Mastery", "Master", "Raise any skill to 90%.", "crown", "amber", topSkill, 90),
    mk("polymath", "Mastery", "Polymath", "Track 3 different skills.", "layers", "emerald", skills.length, 3),
  ];
}

/* ── Achievements (career — mapped to real server badges) ───────────────── */

export function deriveCareerAchievements(data) {
  const rank = data?.skill_rank || {};
  const owned = new Set(rank.badges || []);
  const dsrStreak = data?.coe_telemetry?.dsrs?.streak_days || 0;
  const bugs = data?.coe_telemetry?.bugs?.total_reported || 0;
  const done = (data?.itransform_courses || []).filter((c) => c.status === "completed").length;
  const active = data?.onboarding_profile?.status === "active" ? 1 : 0;

  const mk = (id, name, desc, icon, tone, progress, target) => ({
    id,
    group: "Career",
    name,
    desc,
    icon,
    tone,
    progress: Math.min(progress, target),
    target,
    unlocked: owned.has(name) || progress >= target,
  });

  return [
    mk("agent", "Career Agent Active", "Complete lead onboarding to unlock your agent.", "sparkles", "cyan", active, 1),
    mk("dsr", "5-Day DSR Streak", "Submit DSRs five days running.", "flame", "amber", dsrStreak, 5),
    mk("bug", "Bug Hunter", "Report 5 bugs in COE Hub.", "bug", "rose", bugs, 5),
    mk("itr", "iTransform Finisher", "Complete one iTransform course.", "graduation", "violet", done, 1),
  ];
}

/* ── Leadership (lead career) ───────────────────────────────────────────── */

export function deriveLeadershipMilestones(data) {
  const h = data?.operational_health || {};
  const tracks = data?.focus_tracks || [];
  const onboardPct = tracks[1]?.progress_pct ?? 0;
  const loadPct = tracks[2]?.progress_pct ?? 0;
  const sla = Number(h.avg_approval_turnaround_hours);
  const mk = (id, name, desc, icon, tone, unlocked, readout) => ({ id, name, desc, icon, tone, unlocked, readout });
  return [
    mk("rapid", "Rapid Reviewer", "Average approval turnaround ≤ 3h.", "zap", "cyan", Number.isFinite(sla) && sla <= 3, Number.isFinite(sla) ? `${sla}h avg` : "—"),
    mk("standup", "Standup Steward", "Standup completion ≥ 90%.", "users", "emerald", (h.standup_completion_rate_pct ?? 0) >= 90, `${h.standup_completion_rate_pct ?? 0}%`),
    mk("dsr", "Report Captain", "DSR compliance ≥ 90%.", "gauge", "violet", (h.dsr_compliance_pct ?? 0) >= 90, `${h.dsr_compliance_pct ?? 0}%`),
    mk("crew", "Crew Complete", "Every teammate has completed onboarding.", "flag", "amber", onboardPct >= 100, `${onboardPct}%`),
    mk("balance", "Balanced Load", "Team load average between 60–90%.", "scale", "cyan", loadPct >= 60 && loadPct <= 90, `${loadPct}% load`),
  ];
}

/* ── Teams ──────────────────────────────────────────────────────────────── */

/** 15-day evaluation window progress, from the real `next_feedback_due_date`. */
export function evaluationWindow(nextDueIso) {
  if (!nextDueIso) return { known: false, pct: 0, daysLeft: null, elapsed: 0 };
  const left = daysUntil(nextDueIso);
  const elapsed = Math.min(15, Math.max(0, 15 - left));
  return {
    known: true,
    pct: Math.round((elapsed / 15) * 100),
    daysLeft: left,
    elapsed,
    overdue: left < 0,
  };
}

/** Onboarding checklist derived from real profile / enrollment / cycle data. */
export function onboardingChecklist({ profile, tracks = [], enrollments = [], cycles = [] }) {
  const active = profile?.status === "active";
  const submittedCycles = cycles.filter((c) => c.status === "submitted").length;
  return [
    { id: "baseline", label: "Baseline profile submitted", detail: "13-dimension lead assessment", done: active },
    { id: "agent", label: "Career agent unlocked", detail: "Personalised mentoring enabled", done: active },
    { id: "tracks", label: "Growth tracks generated", detail: `${tracks.length} track(s)`, done: tracks.length > 0 },
    { id: "courses", label: "iTransform courses assigned", detail: `${enrollments.length} course(s)`, done: enrollments.length > 0 },
    { id: "pulse", label: "First 15-day evaluation", detail: `${submittedCycles} cycle(s) submitted`, done: submittedCycles > 0 },
  ];
}

/* ── Misc helpers ───────────────────────────────────────────────────────── */

export function initials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function clamp(n, lo = 0, hi = 100) {
  return Math.min(hi, Math.max(lo, Number(n) || 0));
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 5) return "Late-night session";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
