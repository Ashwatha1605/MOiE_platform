import React, { useEffect, useState } from "react";
import { CheckCircle2, Circle, Lock, Plus, Shield, Trash2 } from "lucide-react";
import { api } from "../api/client";

export default function PersonalWorkspace({ user }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [goalTitle, setGoalTitle] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [error, setError] = useState("");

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
    if (!goalTitle.trim()) return;
    await api.createPersonalGoal({ title: goalTitle.trim(), category: "Personal Growth" });
    setGoalTitle("");
    load();
  };

  const handleAddTask = async (e) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await api.createPersonalTask({ title: taskTitle.trim(), category: "Daily Habit" });
    setTaskTitle("");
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

  const stats = data?.stats || { total_tasks: 0, completed_tasks: 0, completion_pct: 0, active_goals: 0 };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div className="hero-banner" style={{ background: "linear-gradient(135deg, #2e1065 0%, #4c1d95 55%, #1e1b4b 100%)" }}>
        <div className="hero-top">
          <div>
            <span
              className="status-chip private"
              style={{ background: "rgba(255,255,255,0.14)", color: "#ede9fe", borderColor: "rgba(255,255,255,0.28)" }}
            >
              <Lock size={13} /> Private — only you can see this
            </span>
            <h1 className="hero-title" style={{ marginTop: 10 }}>
              {user?.name}'s Private Personal Space
            </h1>
            <p className="hero-subtitle">
              100% isolated at the database and API layer. Project Leads and Admins can never view
              or summarize your personal goals, routines, or checklists.
            </p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)" }}>Daily Habit Progress</div>
            <div style={{ fontSize: 26, fontWeight: 800 }}>
              {stats.completed_tasks}/{stats.total_tasks} ({stats.completion_pct}%)
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div style={{ background: "#fee2e2", color: "#991b1b", padding: 12, borderRadius: 12, fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="grid-2">
        {/* Personal Goals */}
        <div className="card card-mint">
          <div className="card-header">
            <h3 className="card-title">Personal Learning & Life Goals</h3>
            <span className="status-chip private">
              <Shield size={12} /> Strictly Private
            </span>
          </div>
          <form onSubmit={handleAddGoal} style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <input
              className="input-field"
              placeholder="Add a private goal (e.g. Read 20 mins daily, Learn Rust basics)..."
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              <Plus size={15} /> Add
            </button>
          </form>

          {loading && !data ? (
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Loading...</div>
          ) : (data?.goals || []).length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--text-muted)", padding: "12px 0" }}>
              No personal goals yet. Add your first self-growth goal above — works from Day 1!
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {data.goals.map((g) => (
                <div
                  key={g.id}
                  style={{
                    padding: "11px 13px",
                    borderRadius: 12,
                    border: "1px solid var(--border-subtle)",
                    background: "#fafaff",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600, fontSize: 14 }}>
                    <span>{g.title}</span>
                    <span className="badge badge-indigo">{g.progress_pct}%</span>
                  </div>
                  <div className="progress-bar-bg" style={{ marginTop: 8 }}>
                    <div className="progress-bar-fill" style={{ width: `${g.progress_pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Manual Personal Checklist */}
        <div className="card card-blue">
          <div className="card-header">
            <h3 className="card-title">Personal Daily Checklist (Manual Tick)</h3>
            <span className="badge badge-slate">{stats.completed_tasks} done</span>
          </div>
          <form onSubmit={handleAddTask} style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <input
              className="input-field"
              placeholder="Add a personal checklist task..."
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              <Plus size={15} /> Add
            </button>
          </form>

          {(data?.tasks || []).length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--text-muted)", padding: "12px 0" }}>
              No personal checklist items yet. Add one above to track your private habits.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.tasks.map((task) => (
                <div
                  key={task.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 11,
                    border: "1px solid var(--border-subtle)",
                    background: task.is_completed ? "#f0fdf4" : "#ffffff",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleToggle(task)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      textAlign: "left",
                      flex: 1,
                      fontSize: 13,
                      fontWeight: 500,
                      textDecoration: task.is_completed ? "line-through" : "none",
                      color: task.is_completed ? "#6b7280" : "var(--text-primary)",
                    }}
                  >
                    {task.is_completed ? (
                      <CheckCircle2 size={18} color="#10b981" />
                    ) : (
                      <Circle size={18} color="#94a3b8" />
                    )}
                    <span>{task.title}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: 5 }}
                    onClick={() => handleDeleteTask(task.id)}
                    aria-label="Delete task"
                  >
                    <Trash2 size={14} color="#94a3b8" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
