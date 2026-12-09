import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Circle,
  Flame,
  LayoutDashboard,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Wand2,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import ActivityCalendarCard from "../components/ActivityCalendarCard";
import MentoringChat from "./MentoringChat";

const DARK_TOOLTIP = {
  backgroundColor: "#14141d",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 12,
  color: "#ffffff",
  fontSize: 12,
};

const GOAL_CATEGORIES = [
  "Self Growth",
  "Skincare & Wellness",
  "Gaming & Esports",
  "Health & Nutrition",
  "Fitness",
  "Learning",
  "Mindfulness",
  "Focus & Productivity",
  "Finance",
];

const TASK_CATEGORIES = [
  "Daily Habit",
  "Skincare",
  "Gaming",
  "Course",
  "Products",
  "Gear Setup",
  "Practice",
  "Nutrition",
  "Fitness",
  "Learning",
  "Focus",
  "Mindfulness",
  "Health",
];

const QUICK_STARTER_GOALS = [
  { title: "Build a daily skincare routine", category: "Skincare & Wellness" },
  { title: "Develop competitive gaming skill", category: "Gaming & Esports" },
  { title: "Healthy eating & hydration routine", category: "Health & Nutrition" },
  { title: "30-min daily fitness & mobility", category: "Fitness" },
];

const CATEGORY_COLORS = {
  Skincare: { bg: "rgba(236,72,153,0.16)", border: "rgba(236,72,153,0.36)", text: "#f9a8d4" },
  "Skincare & Wellness": { bg: "rgba(236,72,153,0.16)", border: "rgba(236,72,153,0.36)", text: "#f9a8d4" },
  Gaming: { bg: "rgba(139,92,246,0.20)", border: "rgba(167,139,250,0.40)", text: "#ddd6fe" },
  "Gaming & Esports": { bg: "rgba(139,92,246,0.20)", border: "rgba(167,139,250,0.40)", text: "#ddd6fe" },
  Course: { bg: "rgba(59,130,246,0.18)", border: "rgba(96,165,250,0.38)", text: "#93c5fd" },
  Products: { bg: "rgba(20,184,166,0.18)", border: "rgba(45,212,191,0.36)", text: "#5eead4" },
  "Gear Setup": { bg: "rgba(20,184,166,0.18)", border: "rgba(45,212,191,0.36)", text: "#5eead4" },
  Practice: { bg: "rgba(249,115,22,0.18)", border: "rgba(251,146,60,0.38)", text: "#fdba74" },
  Nutrition: { bg: "rgba(16,185,129,0.16)", border: "rgba(16,185,129,0.34)", text: "#6ee7b7" },
  "Health & Nutrition": { bg: "rgba(16,185,129,0.16)", border: "rgba(16,185,129,0.34)", text: "#6ee7b7" },
  Health: { bg: "rgba(244,63,94,0.16)", border: "rgba(244,63,94,0.34)", text: "#fda4af" },
  Fitness: { bg: "rgba(245,158,11,0.16)", border: "rgba(245,158,11,0.34)", text: "#fcd34d" },
  Learning: { bg: "rgba(99,102,241,0.18)", border: "rgba(99,102,241,0.36)", text: "#a5b4fc" },
  Focus: { bg: "rgba(56,189,248,0.16)", border: "rgba(56,189,248,0.34)", text: "#7dd3fc" },
  "Focus & Productivity": { bg: "rgba(56,189,248,0.16)", border: "rgba(56,189,248,0.34)", text: "#7dd3fc" },
  Mindfulness: { bg: "rgba(168,85,247,0.18)", border: "rgba(168,85,247,0.36)", text: "#d8b4fe" },
  "Daily Habit": { bg: "rgba(148,163,184,0.14)", border: "rgba(148,163,184,0.28)", text: "#cbd5e1" },
  "Self Growth": { bg: "rgba(139,92,246,0.18)", border: "rgba(139,92,246,0.36)", text: "#c4b5fd" },
  Finance: { bg: "rgba(20,184,166,0.16)", border: "rgba(20,184,166,0.34)", text: "#5eead4" },
};

function getCategoryStyle(category) {
  return (
    CATEGORY_COLORS[category] || {
      bg: "rgba(148,163,184,0.14)",
      border: "rgba(148,163,184,0.28)",
      text: "#cbd5e1",
    }
  );
}

function formatDueBadge(isoDate, isCompleted) {
  if (!isoDate) return null;
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const tomorrow = new Date(today.getTime() + 86400000).toISOString().slice(0, 10);
  if (isoDate === todayStr) {
    return { label: "Due Today", tone: isCompleted ? "done" : "today" };
  }
  if (isoDate === tomorrow) {
    return { label: "Tomorrow", tone: "soon" };
  }
  if (!isCompleted && isoDate < todayStr) {
    return { label: `Overdue · ${isoDate.slice(5)}`, tone: "overdue" };
  }
  return { label: isoDate.slice(5), tone: "normal" };
}

export default function PersonalDashboard({ user }) {
  const [subTab, setSubTab] = useState("dashboard"); // dashboard | chat
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  // Goal creation form state
  const [goalTitle, setGoalTitle] = useState("");
  const [goalCategory, setGoalCategory] = useState("Self Growth");
  const [goalTargetDate, setGoalTargetDate] = useState("");
  const [autoPlanGoal, setAutoPlanGoal] = useState(true);
  const [creatingGoal, setCreatingGoal] = useState(false);

  // Task creation & filtering state
  const [taskTitle, setTaskTitle] = useState("");
  const [taskGoalId, setTaskGoalId] = useState("");
  const [taskCategory, setTaskCategory] = useState("Daily Habit");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskFilter, setTaskFilter] = useState("all"); // all | moie | todo | done
  const [selectedGoalFilter, setSelectedGoalFilter] = useState("all");
  const [generatingGoalId, setGeneratingGoalId] = useState(null);

  // Skill creation state
  const [skillName, setSkillName] = useState("");

  // Feedback banners
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const flashNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(""), 4500);
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getPersonalOverview();
      setData(res);
    } catch (err) {
      setError(err.message || "Could not load Personal space");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleAddGoal = async (e) => {
    e.preventDefault();
    if (!goalTitle.trim() || creatingGoal) return;
    setCreatingGoal(true);
    setError("");
    try {
      const res = await api.createPersonalGoal({
        title: goalTitle.trim(),
        category: goalCategory,
        target_date: goalTargetDate || undefined,
        auto_generate_tasks: autoPlanGoal,
      });
      setGoalTitle("");
      setGoalTargetDate("");
      if (res.assigned_tasks_count > 0) {
        flashNotice(
          `MOiE added "${res.title}" and assigned ${res.assigned_tasks_count} concrete starter tasks to your checklist.`
        );
      } else {
        flashNotice(`Added personal goal "${res.title}".`);
      }
      await load();
    } catch (err) {
      setError(err.message || "Could not create personal goal");
    } finally {
      setCreatingGoal(false);
    }
  };

  const handleQuickStarterGoal = async (preset) => {
    if (creatingGoal) return;
    setCreatingGoal(true);
    setError("");
    try {
      const res = await api.createPersonalGoal({
        title: preset.title,
        category: preset.category,
        auto_generate_tasks: true,
      });
      flashNotice(
        `MOiE created "${res.title}" and assigned ${res.assigned_tasks_count || 0} starter tasks.`
      );
      await load();
    } catch (err) {
      setError(err.message || "Could not create starter goal");
    } finally {
      setCreatingGoal(false);
    }
  };

  const handleGenerateGoalTasks = async (goal, e) => {
    if (e) e.stopPropagation();
    if (generatingGoalId) return;
    setGeneratingGoalId(goal.id);
    setError("");
    try {
      const res = await api.generatePersonalGoalTasks(goal.id);
      if (res.created_count > 0) {
        flashNotice(`MOiE assigned ${res.created_count} new tasks for "${goal.title}".`);
      } else {
        flashNotice(`"${goal.title}" already has MOiE's full set of starter tasks.`);
      }
      await load();
    } catch (err) {
      setError(err.message || "Could not generate tasks");
    } finally {
      setGeneratingGoalId(null);
    }
  };

  const handleAddTask = async (e) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setError("");
    try {
      await api.createPersonalTask({
        title: taskTitle.trim(),
        category: taskCategory,
        goal_id: taskGoalId || undefined,
        due_date: taskDueDate || undefined,
      });
      setTaskTitle("");
      setTaskDueDate("");
      await load();
    } catch (err) {
      setError(err.message || "Could not add personal task");
    }
  };

  const handleAddSkill = async (e) => {
    e.preventDefault();
    if (!skillName.trim()) return;
    await api.createPersonalSkill({ track_name: skillName.trim(), level_label: "Self-Rated", progress_pct: 40 });
    setSkillName("");
    load();
  };

  const handleSkillSlider = async (skill, pct) => {
    await api.updatePersonalSkill(skill.id, { progress_pct: pct });
    load();
  };

  const handleToggle = async (task) => {
    await api.togglePersonalTask(task.id, !task.is_completed);
    load();
  };

  const handleDeleteTask = async (id) => {
    await api.deletePersonalTask(id);
    load();
  };

  const stats = data?.stats || {
    total_tasks: 0,
    completed_tasks: 0,
    completion_pct: 0,
    active_goals: 0,
    habit_streak_days: 0,
  };
  const goals = data?.goals || [];
  const tasks = data?.tasks || [];
  const skills = data?.skill_tracks || [];
  const personalChart = data?.personal_chart || [];
  const goalCalendar = data?.goal_calendar || [];
  const reflection = data?.reflection_notes || {};

  const moieTaskCount = useMemo(
    () => tasks.filter((t) => t.source === "agent_suggested").length,
    [tasks]
  );
  const todoTaskCount = useMemo(() => tasks.filter((t) => !t.is_completed).length, [tasks]);
  const doneTaskCount = useMemo(() => tasks.filter((t) => t.is_completed).length, [tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (selectedGoalFilter !== "all" && t.goal_id !== selectedGoalFilter) return false;
      if (taskFilter === "moie") return t.source === "agent_suggested";
      if (taskFilter === "todo") return !t.is_completed;
      if (taskFilter === "done") return t.is_completed;
      return true;
    });
  }, [tasks, taskFilter, selectedGoalFilter]);

  const activeGoalForEmpty = useMemo(() => {
    if (selectedGoalFilter !== "all") {
      return goals.find((g) => g.id === selectedGoalFilter) || null;
    }
    return goals[0] || null;
  }, [goals, selectedGoalFilter]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Space-level Sub-Tabs: Personal Dashboard | Personal Chat */}
      <div className="subtab-bar">
        <div className="space-switcher">
          <button
            type="button"
            className={`space-pill ${subTab === "dashboard" ? "active" : ""}`}
            onClick={() => setSubTab("dashboard")}
          >
            <LayoutDashboard size={14} /> Personal Dashboard
          </button>
          <button
            type="button"
            className={`space-pill ${subTab === "chat" ? "active" : ""}`}
            onClick={() => setSubTab("chat")}
          >
            <MessageSquare size={14} /> Personal Chat
          </button>
        </div>
        <span className="status-chip private">
          <Lock size={12} /> Private — only you can see this
        </span>
      </div>

      {subTab === "chat" ? (
        <MentoringChat scope="personal" onActionExecuted={load} />
      ) : (
        <>
          {/* 1. Plum Aurora Hero + Top 3 Personal Tracks */}
          <div className="hero-banner hero-personal">
            <div className="hero-top">
              <div>
                <span
                  className="status-chip private"
                  style={{
                    background: "rgba(255,255,255,0.12)",
                    color: "#ede9fe",
                    borderColor: "rgba(255,255,255,0.24)",
                  }}
                >
                  <Lock size={12} /> 100% Private · Hard-Isolated DB &amp; API
                </span>
                <h1 className="hero-title" style={{ marginTop: 10 }}>
                  {user?.name}&apos;s Personal Growth Space
                </h1>
                <p className="hero-subtitle">
                  Set a goal you want to reach — MOiE automatically breaks it into concrete daily tasks and tracks your progress.
                </p>
              </div>
              <button type="button" className="btn btn-emerald" onClick={() => setSubTab("chat")}>
                <MessageSquare size={15} /> Open Personal Chat
              </button>
            </div>

            <div className="track-grid">
              {goals.length === 0 ? (
                <div className="hero-track-card" style={{ gridColumn: "1 / -1" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14.5 }}>Pick a starter goal or type your own below</div>
                      <div style={{ fontSize: 12, color: "rgba(255,255,255,0.72)", marginTop: 2 }}>
                        MOiE will instantly assign 3–4 concrete, actionable tasks tailored to each goal.
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                    {QUICK_STARTER_GOALS.map((preset) => (
                      <button
                        key={preset.title}
                        type="button"
                        disabled={creatingGoal}
                        onClick={() => handleQuickStarterGoal(preset)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "7px 12px",
                          borderRadius: 999,
                          background: "rgba(139,92,246,0.22)",
                          border: "1px solid rgba(196,181,253,0.34)",
                          color: "#f5f3ff",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: creatingGoal ? "wait" : "pointer",
                        }}
                      >
                        <Sparkles size={12} /> {preset.title}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                goals.slice(0, 3).map((g) => {
                  const isFiltered = selectedGoalFilter === g.id;
                  const catStyle = getCategoryStyle(g.category);
                  const isBusy = generatingGoalId === g.id;
                  return (
                    <div
                      key={g.id}
                      className="hero-track-card"
                      onClick={() => setSelectedGoalFilter(isFiltered ? "all" : g.id)}
                      style={{
                        cursor: "pointer",
                        borderColor: isFiltered ? "rgba(196,181,253,0.75)" : undefined,
                        boxShadow: isFiltered ? "0 0 0 1px rgba(196,181,253,0.45)" : undefined,
                      }}
                      title="Click to filter tasks for this goal"
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 999,
                            background: catStyle.bg,
                            border: `1px solid ${catStyle.border}`,
                            color: catStyle.text,
                          }}
                        >
                          {g.category || "Personal Track"}
                        </span>
                        <span className="badge badge-indigo tabular">{g.progress_pct}%</span>
                      </div>

                      <div style={{ fontWeight: 700, fontSize: 14.5, lineHeight: 1.3 }}>{g.title}</div>

                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "rgba(255,255,255,0.72)" }}>
                        <span>{g.tasks_done || 0}/{g.tasks_total || 0} tasks done</span>
                        <span>{g.target_date ? `Target ${g.target_date}` : "Self-paced"}</span>
                      </div>

                      <div className="progress-bar-bg">
                        <div className="progress-bar-fill" style={{ width: `${g.progress_pct}%` }} />
                      </div>

                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 2 }}>
                        <span style={{ fontSize: 11, color: isFiltered ? "#d8b4fe" : "rgba(255,255,255,0.6)" }}>
                          {isFiltered ? "Filtering checklist ✓" : "Click to filter tasks"}
                        </span>
                        <button
                          type="button"
                          disabled={Boolean(generatingGoalId)}
                          onClick={(e) => handleGenerateGoalTasks(g, e)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "4px 10px",
                            borderRadius: 8,
                            border: "1px solid rgba(196,181,253,0.36)",
                            background: "rgba(124,58,237,0.28)",
                            color: "#f5f3ff",
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: generatingGoalId ? "wait" : "pointer",
                          }}
                        >
                          {isBusy ? <Loader2 size={12} className="spin" /> : <Wand2 size={12} />}
                          {isBusy ? "Assigning..." : "MOiE Assign Tasks"}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={handleAddGoal}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 10,
                marginTop: 16,
                padding: 12,
                borderRadius: 14,
                background: "rgba(10,10,16,0.52)",
                border: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  className="input-field"
                  style={{ flex: 2, minWidth: 210, background: "rgba(14,14,20,0.92)" }}
                  placeholder="Goal you want to reach (e.g. Build a healthy eating routine, Master Python)..."
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                />
                <select
                  className="input-field"
                  style={{ width: 170, background: "rgba(14,14,20,0.92)" }}
                  value={goalCategory}
                  onChange={(e) => setGoalCategory(e.target.value)}
                  aria-label="Goal category"
                >
                  {GOAL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  className="input-field"
                  style={{ width: 155, background: "rgba(14,14,20,0.92)" }}
                  value={goalTargetDate}
                  onChange={(e) => setGoalTargetDate(e.target.value)}
                  title="Target date for Goal Calendar"
                />
                <button type="submit" className="btn btn-primary" disabled={creatingGoal || !goalTitle.trim()}>
                  {creatingGoal ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
                  {creatingGoal ? "Planning..." : autoPlanGoal ? "Add Goal & Plan Tasks" : "Add Goal"}
                </button>
              </div>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12,
                  color: "#e9d5ff",
                  cursor: "pointer",
                  width: "fit-content",
                }}
              >
                <input
                  type="checkbox"
                  checked={autoPlanGoal}
                  onChange={(e) => setAutoPlanGoal(e.target.checked)}
                  style={{ accentColor: "#8b5cf6" }}
                />
                <Sparkles size={13} color="#c4b5fd" />
                Auto-assign 3–4 concrete starter tasks with MOiE when adding this goal
              </label>
            </form>
          </div>

          {notice && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                background: "rgba(16,185,129,0.14)",
                border: "1px solid rgba(16,185,129,0.34)",
                color: "#6ee7b7",
                padding: "10px 14px",
                borderRadius: 12,
                fontSize: 13,
                fontWeight: 500,
              }}
            >
              <Sparkles size={15} /> {notice}
            </div>
          )}

          {error && (
            <div style={{ background: "rgba(244,63,94,0.16)", color: "#fda4af", padding: 12, borderRadius: 12, fontSize: 13 }}>
              {error}
            </div>
          )}

          {/* Personal Bento KPI Strip */}
          <div className="grid-4">
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">Active Goals</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{stats.active_goals}</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(139,92,246,0.18)", color: "#d8b4fe" }}>
                <Target size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">Checklist Done</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>
                  {stats.completed_tasks}/{stats.total_tasks}
                </div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(16,185,129,0.16)", color: "#6ee7b7" }}>
                <CheckCircle2 size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">Habit Streak</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{stats.habit_streak_days || 0}d</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(245,158,11,0.16)", color: "#fcd34d" }}>
                <Flame size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">Completion Rate</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{stats.completion_pct}%</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(99,102,241,0.18)", color: "#a5b4fc" }}>
                <TrendingUp size={20} />
              </div>
            </div>
          </div>

          {/* 2. Personal Tasks Chart (Coral) + 3. Personal Skill Matrix & Streaks (Yellow) */}
          <div className="grid-2">
            <div className="card card-coral card-interactive">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Personal Tasks Chart</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Completed self-study &amp; habit tasks (last 7 days)
                  </div>
                </div>
                <span className="badge badge-slate tabular">
                  {stats.completed_tasks}/{stats.total_tasks} ({stats.completion_pct}%)
                </span>
              </div>
              <div style={{ width: "100%", height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={personalChart}>
                    <defs>
                      <linearGradient id="personalBar" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#a78bfa" />
                        <stop offset="100%" stopColor="#6d28d9" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#a1a1aa" }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#a1a1aa" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={DARK_TOOLTIP} cursor={{ fill: "rgba(124,58,237,0.06)" }} />
                    <Bar dataKey="completed" name="Completed Self-Study" fill="url(#personalBar)" radius={[7, 7, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card card-yellow card-interactive" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h3 className="card-title">Personal Skill Matrix &amp; Streaks</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Self-rated skills + private habit streak</div>
                </div>
                <span className="badge badge-amber">
                  <Flame size={12} /> {stats.habit_streak_days || 0}-Day Streak
                </span>
              </div>

              <form onSubmit={handleAddSkill} style={{ display: "flex", gap: 6 }}>
                <input
                  className="input-field"
                  style={{ padding: "8px 11px", fontSize: 12.5 }}
                  placeholder="Add self-rated skill (e.g. System Design, Public Speaking)..."
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary" style={{ padding: "7px 12px" }}>
                  <Plus size={14} /> Add
                </button>
              </form>

              {skills.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--text-muted)", padding: "8px 0" }}>
                  No personal skills rated yet. Add any private skill above and slide to self-rate it.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {skills.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        background: "rgba(245,158,11,0.10)",
                        padding: "9px 12px",
                        borderRadius: 11,
                        border: "1px solid rgba(245,158,11,0.22)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 700 }}>
                        <span>{s.track_name}</span>
                        <span className="tabular">{s.progress_pct}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={s.progress_pct}
                        onChange={(e) => handleSkillSlider(s, Number(e.target.value))}
                        style={{ width: "100%", marginTop: 4 }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 4. Personal Task Assignments & Daily Checklist (Blue) + 5. Goal Calendar (Mint) */}
          <div className="grid-2">
            <div className="card card-blue card-interactive" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h3 className="card-title">Personal Task Assignments</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    MOiE-assigned action plan &amp; daily checklist · ticking updates linked goal progress
                  </div>
                </div>
                <span className="badge badge-indigo tabular">
                  {stats.completed_tasks}/{stats.total_tasks} done
                </span>
              </div>

              {/* Filter Strip: Status/Source Pills + Goal Filter */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {[
                    { id: "all", label: `All (${tasks.length})` },
                    { id: "moie", label: `MOiE Assigned (${moieTaskCount})`, sparkle: true },
                    { id: "todo", label: `To Do (${todoTaskCount})` },
                    { id: "done", label: `Done (${doneTaskCount})` },
                  ].map((f) => {
                    const active = taskFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTaskFilter(f.id)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "5px 10px",
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          border: active
                            ? "1px solid rgba(139,92,246,0.55)"
                            : "1px solid rgba(255,255,255,0.1)",
                          background: active ? "rgba(139,92,246,0.22)" : "#12121a",
                          color: active ? "#ede9fe" : "#a1a1aa",
                        }}
                      >
                        {f.sparkle && <Sparkles size={11} />}
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                {goals.length > 0 && (
                  <select
                    className="input-field"
                    style={{
                      width: "auto",
                      maxWidth: 190,
                      padding: "5px 10px",
                      fontSize: 11.5,
                      background: "#12121a",
                    }}
                    value={selectedGoalFilter}
                    onChange={(e) => setSelectedGoalFilter(e.target.value)}
                    aria-label="Filter tasks by goal"
                  >
                    <option value="all">All Goals ({goals.length})</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Structured Task Assignment Composer */}
              <form
                onSubmit={handleAddTask}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  padding: 10,
                  borderRadius: 12,
                  background: "#111118",
                  border: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="input-field"
                    style={{ flex: 1, padding: "8px 11px", fontSize: 13, background: "#0b0b10" }}
                    placeholder="Assign a concrete task (e.g. Prep tomorrow's high-protein lunch)..."
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary" disabled={!taskTitle.trim()}>
                    <Plus size={15} /> Assign
                  </button>
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <select
                    className="input-field"
                    style={{ flex: 1, minWidth: 140, padding: "6px 9px", fontSize: 11.5, background: "#0b0b10" }}
                    value={taskGoalId}
                    onChange={(e) => setTaskGoalId(e.target.value)}
                    aria-label="Link task to personal goal"
                  >
                    <option value="">Link to Goal (optional)</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        Goal: {g.title}
                      </option>
                    ))}
                  </select>

                  <select
                    className="input-field"
                    style={{ width: 128, padding: "6px 9px", fontSize: 11.5, background: "#0b0b10" }}
                    value={taskCategory}
                    onChange={(e) => setTaskCategory(e.target.value)}
                    aria-label="Task category"
                  >
                    {TASK_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <input
                    type="date"
                    className="input-field"
                    style={{ width: 138, padding: "6px 9px", fontSize: 11.5, background: "#0b0b10" }}
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    title="Due date"
                  />
                </div>
              </form>

              {/* Task List */}
              {loading && !data ? (
                <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Loading...</div>
              ) : filteredTasks.length === 0 ? (
                <div
                  style={{
                    padding: "16px 14px",
                    borderRadius: 12,
                    background: "#12121a",
                    border: "1px dashed rgba(255,255,255,0.12)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    gap: 10,
                  }}
                >
                  <div style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                    {tasks.length === 0
                      ? "No personal tasks assigned yet. Add a goal above with MOiE auto-planning, or let MOiE generate starter tasks for you."
                      : "No tasks match the current filter."}
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {activeGoalForEmpty && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={Boolean(generatingGoalId)}
                        onClick={(e) => handleGenerateGoalTasks(activeGoalForEmpty, e)}
                        style={{ fontSize: 12, padding: "7px 12px" }}
                      >
                        <Wand2 size={13} /> Let MOiE Assign Tasks for &ldquo;{activeGoalForEmpty.title}&rdquo;
                      </button>
                    )}
                    {(taskFilter !== "all" || selectedGoalFilter !== "all") && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setTaskFilter("all");
                          setSelectedGoalFilter("all");
                        }}
                        style={{ fontSize: 12, padding: "7px 12px" }}
                      >
                        Reset Filters
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setSubTab("chat")}
                      style={{ fontSize: 12, padding: "7px 12px" }}
                    >
                      <MessageSquare size={13} /> Ask Personal Chat to Plan
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    maxHeight: 360,
                    overflowY: "auto",
                    paddingRight: 2,
                  }}
                >
                  {filteredTasks.map((task) => {
                    const catStyle = getCategoryStyle(task.category);
                    const dueInfo = formatDueBadge(task.due_date, task.is_completed);
                    const isMoie = task.source === "agent_suggested";
                    return (
                      <div
                        key={task.id}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: 10,
                          padding: "11px 12px",
                          borderRadius: 12,
                          border: task.is_completed
                            ? "1px solid rgba(16,185,129,0.28)"
                            : isMoie
                            ? "1px solid rgba(139,92,246,0.26)"
                            : "1px solid rgba(255,255,255,0.08)",
                          background: task.is_completed ? "rgba(16,185,129,0.09)" : "#14141d",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggle(task)}
                          style={{
                            border: "none",
                            background: "transparent",
                            cursor: "pointer",
                            padding: "2px 0 0",
                            flexShrink: 0,
                          }}
                          aria-label={task.is_completed ? "Mark incomplete" : "Mark complete"}
                        >
                          {task.is_completed ? (
                            <CheckCircle2 size={18} color="#10b981" />
                          ) : (
                            <Circle size={18} color="#94a3b8" />
                          )}
                        </button>

                        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                          <div
                            onClick={() => handleToggle(task)}
                            style={{
                              cursor: "pointer",
                              fontSize: 13.2,
                              fontWeight: 600,
                              lineHeight: 1.4,
                              textDecoration: task.is_completed ? "line-through" : "none",
                              color: task.is_completed ? "#71717a" : "#f8fafc",
                            }}
                          >
                            {task.title}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            {/* Source pill */}
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                fontSize: 10.5,
                                fontWeight: 700,
                                padding: "2px 7px",
                                borderRadius: 999,
                                background: isMoie ? "rgba(139,92,246,0.2)" : "rgba(148,163,184,0.12)",
                                border: isMoie
                                  ? "1px solid rgba(167,139,250,0.38)"
                                  : "1px solid rgba(148,163,184,0.22)",
                                color: isMoie ? "#ddd6fe" : "#a1a1aa",
                              }}
                            >
                              {isMoie && <Sparkles size={10} />}
                              {isMoie ? "MOiE Assigned" : "Self"}
                            </span>

                            {/* Category pill */}
                            {task.category && (
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: catStyle.bg,
                                  border: `1px solid ${catStyle.border}`,
                                  color: catStyle.text,
                                }}
                              >
                                {task.category}
                              </span>
                            )}

                            {/* Linked Goal chip */}
                            {task.goal_title && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedGoalFilter(
                                    selectedGoalFilter === task.goal_id ? "all" : task.goal_id
                                  )
                                }
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(99,102,241,0.14)",
                                  border: "1px solid rgba(129,140,248,0.32)",
                                  color: "#c7d2fe",
                                  cursor: "pointer",
                                  maxWidth: 190,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={`Linked goal: ${task.goal_title}`}
                              >
                                <Target size={10} style={{ flexShrink: 0 }} />
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {task.goal_title}
                                </span>
                              </button>
                            )}

                            {/* Due Date badge */}
                            {dueInfo && (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background:
                                    dueInfo.tone === "overdue"
                                      ? "rgba(244,63,94,0.18)"
                                      : dueInfo.tone === "today"
                                      ? "rgba(245,158,11,0.18)"
                                      : "rgba(255,255,255,0.06)",
                                  border:
                                    dueInfo.tone === "overdue"
                                      ? "1px solid rgba(244,63,94,0.38)"
                                      : dueInfo.tone === "today"
                                      ? "1px solid rgba(245,158,11,0.38)"
                                      : "1px solid rgba(255,255,255,0.1)",
                                  color:
                                    dueInfo.tone === "overdue"
                                      ? "#fda4af"
                                      : dueInfo.tone === "today"
                                      ? "#fcd34d"
                                      : "#a1a1aa",
                                }}
                              >
                                <Calendar size={10} />
                                {dueInfo.label}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ padding: 4, flexShrink: 0 }}
                          onClick={() => handleDeleteTask(task.id)}
                          aria-label="Delete task"
                        >
                          <Trash2 size={14} color="#71717a" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <ActivityCalendarCard
              title="Goal Calendar"
              subtitle="Personal target dates & weekly private reflection reminders"
              events={goalCalendar}
              legendKeys={["goal_target", "reflection"]}
            />
          </div>

          {/* 6. Private Reflection Notes */}
          <div className="hero-banner hero-personal" style={{ padding: "20px 24px", borderRadius: 20 }}>
            <div className="card-header" style={{ marginBottom: 8 }}>
              <h3 className="card-title" style={{ color: "#ffffff", display: "flex", alignItems: "center", gap: 8 }}>
                <Sparkles size={16} color="#d8b4fe" /> Private Reflection Notes
              </h3>
              <button type="button" className="btn btn-secondary" style={{ fontSize: 12 }} onClick={() => setSubTab("chat")}>
                Reflect in Personal Chat
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.65, color: "rgba(255,255,255,0.86)" }}>
              {reflection.summary ||
                "Your AI weekly personal-progress summary updates automatically as you complete private tasks and chat in Personal Space."}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
