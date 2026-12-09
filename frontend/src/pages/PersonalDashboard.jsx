import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client";
import MentoringChat from "./MentoringChat";
import { Loading, Notice, SkeletonPage } from "../ui/Panel";
import { useToast } from "../ui/Toast";
import { derivePersonalAchievements, derivePersonalProfile, PERSONAL_XP_RULES } from "../lib/gamification";
import CommandCentre from "./personal/CommandCentre";
import Missions from "./personal/Missions";
import Skills from "./personal/Skills";
import Achievements from "./personal/Achievements";
import Reflection from "./personal/Reflection";

/**
 * PERSONAL SPACE container.
 * Owns the single /personal/overview fetch and every mutation; each section is a
 * view over the same data, so switching sections never refetches or loses state.
 * All API calls are unchanged from the pre-redesign dashboard.
 */
export default function PersonalDashboard({ user, section = "command", onNavigate }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creatingGoal, setCreatingGoal] = useState(false);
  const [generatingGoalId, setGeneratingGoalId] = useState(null);
  const [freshAchievements, setFreshAchievements] = useState([]);
  const [seed, setSeed] = useState(null); // prompt handed to the AI Mentor from elsewhere
  const [skillDraft, setSkillDraft] = useState({});
  const prevRef = useRef(null);
  const skillTimers = useRef({});

  /* ── Load + celebrate ─────────────────────────────────────────────── */
  const load = useCallback(async () => {
    try {
      const res = await api.getPersonalOverview();
      const prev = prevRef.current;
      if (prev) celebrate(prev, res);
      prevRef.current = res;
      setData(res);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load Personal space");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => () => Object.values(skillTimers.current).forEach(clearTimeout), []);

  /** Compare two snapshots of REAL data and toast what changed. */
  function celebrate(prev, next) {
    const prevGoals = new Map((prev.goals || []).map((g) => [g.id, g]));
    for (const g of next.goals || []) {
      const was = prevGoals.get(g.id);
      if (was && Number(was.progress_pct) < 100 && Number(g.progress_pct) >= 100) {
        toast.push({ kind: "mission", title: "Mission complete", body: `“${g.title}” cleared · +${PERSONAL_XP_RULES.mission} XP` });
      }
    }
    const before = new Set(derivePersonalAchievements(prev).filter((a) => a.unlocked).map((a) => a.id));
    const fresh = derivePersonalAchievements(next).filter((a) => a.unlocked && !before.has(a.id));
    if (fresh.length) {
      fresh.slice(0, 2).forEach((a) => toast.push({ kind: "unlock", body: `${a.name} — ${a.desc}`, ttl: 7000 }));
      setFreshAchievements((p) => [...p, ...fresh.map((a) => a.id)]);
      setTimeout(() => setFreshAchievements((p) => p.filter((id) => !fresh.some((f) => f.id === id))), 9000);
    }
    const lp = derivePersonalProfile(prev);
    const ln = derivePersonalProfile(next);
    if (ln.level > lp.level) {
      toast.push({ kind: "unlock", title: "Level up", body: `Level ${ln.level} — ${ln.rank}`, ttl: 7000 });
    }
  }

  /* ── Mutations (unchanged API calls, now with error handling) ─────── */
  const guard = async (fn, fallbackMsg) => {
    try {
      setError("");
      return await fn();
    } catch (err) {
      setError(err.message || fallbackMsg);
      load();
      return null;
    }
  };

  const addGoal = async ({ title, category, targetDate, autoPlan }) => {
    if (!title.trim() || creatingGoal) return false;
    setCreatingGoal(true);
    const res = await guard(
      () =>
        api.createPersonalGoal({
          title: title.trim(),
          category,
          target_date: targetDate || undefined,
          auto_generate_tasks: autoPlan,
        }),
      "Could not create personal goal"
    );
    setCreatingGoal(false);
    if (!res) return false;
    toast.push({
      kind: "mission",
      title: "Mission deployed",
      body:
        res.assigned_tasks_count > 0
          ? `“${res.title}” is live with ${res.assigned_tasks_count} starter objectives from MOiE.`
          : `“${res.title}” added to your missions.`,
    });
    await load();
    return true;
  };

  const quickStarter = async (preset) => {
    if (creatingGoal) return;
    setCreatingGoal(true);
    const res = await guard(
      () => api.createPersonalGoal({ title: preset.title, category: preset.category, auto_generate_tasks: true }),
      "Could not create starter goal"
    );
    setCreatingGoal(false);
    if (!res) return;
    toast.push({
      kind: "mission",
      title: "Mission deployed",
      body: `“${res.title}” — MOiE assigned ${res.assigned_tasks_count || 0} starter objectives.`,
    });
    await load();
  };

  const generateGoalTasks = async (goal, e) => {
    if (e) e.stopPropagation();
    if (generatingGoalId) return;
    setGeneratingGoalId(goal.id);
    const res = await guard(() => api.generatePersonalGoalTasks(goal.id), "Could not generate tasks");
    setGeneratingGoalId(null);
    if (!res) return;
    toast.push({
      kind: res.created_count > 0 ? "success" : "info",
      title: res.created_count > 0 ? "Objectives assigned" : "Already fully briefed",
      body:
        res.created_count > 0
          ? `MOiE assigned ${res.created_count} new objective(s) for “${goal.title}”.`
          : `“${goal.title}” already has MOiE's full set of starter objectives.`,
    });
    await load();
  };

  const addTask = async ({ title, category, goalId, dueDate }) => {
    if (!title.trim()) return false;
    const res = await guard(
      () =>
        api.createPersonalTask({
          title: title.trim(),
          category,
          goal_id: goalId || undefined,
          due_date: dueDate || undefined,
        }),
      "Could not add personal task"
    );
    if (!res) return false;
    await load();
    return true;
  };

  const addSkill = async (name) => {
    if (!name.trim()) return false;
    const res = await guard(
      () => api.createPersonalSkill({ track_name: name.trim(), level_label: "Self-Rated", progress_pct: 40 }),
      "Could not add skill"
    );
    if (!res) return false;
    await load();
    return true;
  };

  /** Slider is optimistic + debounced: the UI follows the thumb 1:1, the server hears about it once you pause. */
  const skillValue = (skill) => (skillDraft[skill.id] !== undefined ? skillDraft[skill.id] : skill.progress_pct);
  const setSkill = (skill, pct) => {
    setSkillDraft((d) => ({ ...d, [skill.id]: pct }));
    clearTimeout(skillTimers.current[skill.id]);
    skillTimers.current[skill.id] = setTimeout(async () => {
      await guard(() => api.updatePersonalSkill(skill.id, { progress_pct: pct }), "Could not update skill");
      await load();
      setSkillDraft((d) => {
        const { [skill.id]: _drop, ...rest } = d;
        return rest;
      });
    }, 450);
  };

  const toggleTask = async (task) => {
    // optimistic: respond on press, reconcile after
    setData((d) =>
      d ? { ...d, tasks: d.tasks.map((t) => (t.id === task.id ? { ...t, is_completed: !task.is_completed } : t)) } : d
    );
    await guard(() => api.togglePersonalTask(task.id, !task.is_completed), "Could not update task");
    await load();
  };

  const deleteTask = async (id) => {
    setData((d) => (d ? { ...d, tasks: d.tasks.filter((t) => t.id !== id) } : d));
    await guard(() => api.deletePersonalTask(id), "Could not delete task");
    await load();
  };

  /** Hand a prompt to the AI Mentor and jump there. */
  const askMentor = (text) => {
    setSeed({ text, nonce: Date.now() });
    onNavigate("mentor");
  };

  /* ── Derived (presentation layer) ─────────────────────────────────── */
  const profile = useMemo(() => derivePersonalProfile(data), [data]);
  const achievements = useMemo(() => derivePersonalAchievements(data), [data]);

  const ctx = {
    user,
    data,
    loading,
    error,
    setError,
    goals: data?.goals || [],
    tasks: data?.tasks || [],
    skills: data?.skill_tracks || [],
    stats: data?.stats || { total_tasks: 0, completed_tasks: 0, completion_pct: 0, active_goals: 0, habit_streak_days: 0 },
    chart: data?.personal_chart || [],
    goalCalendar: data?.goal_calendar || [],
    reflection: data?.reflection_notes || {},
    profile,
    achievements,
    freshAchievements,
    creatingGoal,
    generatingGoalId,
    addGoal,
    quickStarter,
    generateGoalTasks,
    addTask,
    addSkill,
    skillValue,
    setSkill,
    toggleTask,
    deleteTask,
    askMentor,
    onNavigate,
    reload: load,
  };

  if (loading && !data) {
    return section === "mentor" ? <Loading label="Opening AI Mentor" /> : <SkeletonPage />;
  }

  const errorBanner = error ? (
    <div style={{ marginBottom: 16 }}>
      <Notice kind="error" onClose={() => setError("")}>
        {error}
      </Notice>
    </div>
  ) : null;

  switch (section) {
    case "mentor":
      return (
        <>
          {errorBanner}
          <MentoringChat
            scope="personal"
            onActionExecuted={load}
            seedPrompt={seed}
            onSeedConsumed={() => setSeed(null)}
            context={{
              missions: ctx.goals.length,
              objectives: ctx.tasks.filter((t) => !t.is_completed).length,
              streak: ctx.stats.habit_streak_days,
            }}
          />
        </>
      );
    case "missions":
      return (
        <>
          {errorBanner}
          <Missions {...ctx} />
        </>
      );
    case "skills":
      return (
        <>
          {errorBanner}
          <Skills {...ctx} />
        </>
      );
    case "achievements":
      return (
        <>
          {errorBanner}
          <Achievements {...ctx} />
        </>
      );
    case "reflection":
      return (
        <>
          {errorBanner}
          <Reflection {...ctx} />
        </>
      );
    default:
      return (
        <>
          {errorBanner}
          <CommandCentre {...ctx} />
        </>
      );
  }
}

