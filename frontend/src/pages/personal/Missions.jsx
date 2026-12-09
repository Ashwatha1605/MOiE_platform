import React, { useMemo, useState } from "react";
import { ChevronDown, Crosshair, Loader2, MessageSquare, Plus, Sparkles, Wand2 } from "lucide-react";
import { MissionCard, Objective } from "../../ui/Mission";
import { Empty, PageHead, Panel, PanelHead, Tag } from "../../ui/Panel";
import { daysUntil, missionStatus } from "../../lib/gamification";
import { GOAL_CATEGORIES, QUICK_STARTER_GOALS, TASK_CATEGORIES } from "./constants";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "moie", label: "MOiE assigned", sparkle: true },
  { id: "todo", label: "To do" },
  { id: "done", label: "Cleared" },
];

export default function Missions(ctx) {
  const {
    goals,
    tasks,
    loading,
    creatingGoal,
    generatingGoalId,
    addGoal,
    quickStarter,
    generateGoalTasks,
    addTask,
    toggleTask,
    deleteTask,
    askMentor,
  } = ctx;

  // Mission deploy form
  const [goalTitle, setGoalTitle] = useState("");
  const [goalCategory, setGoalCategory] = useState("Self Growth");
  const [goalTargetDate, setGoalTargetDate] = useState("");
  const [autoPlan, setAutoPlan] = useState(true);

  // Objective composer + filters
  const [taskTitle, setTaskTitle] = useState("");
  const [taskGoalId, setTaskGoalId] = useState("");
  const [taskCategory, setTaskCategory] = useState("Daily Habit");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [filter, setFilter] = useState("all");
  const [goalFilter, setGoalFilter] = useState("all");
  const [showClearedMissions, setShowClearedMissions] = useState(false);
  const [showClearedTasks, setShowClearedTasks] = useState(false);

  const submitGoal = async (e) => {
    e.preventDefault();
    const ok = await addGoal({ title: goalTitle, category: goalCategory, targetDate: goalTargetDate, autoPlan });
    if (ok) {
      setGoalTitle("");
      setGoalTargetDate("");
    }
  };

  const submitTask = async (e) => {
    e.preventDefault();
    const ok = await addTask({ title: taskTitle, category: taskCategory, goalId: taskGoalId, dueDate: taskDueDate });
    if (ok) {
      setTaskTitle("");
      setTaskDueDate("");
    }
  };

  const counts = useMemo(
    () => ({
      all: tasks.length,
      moie: tasks.filter((t) => t.source === "agent_suggested").length,
      todo: tasks.filter((t) => !t.is_completed).length,
      done: tasks.filter((t) => t.is_completed).length,
    }),
    [tasks]
  );

  const filtered = useMemo(
    () =>
      tasks.filter((t) => {
        if (goalFilter !== "all" && t.goal_id !== goalFilter) return false;
        if (filter === "moie") return t.source === "agent_suggested";
        if (filter === "todo") return !t.is_completed;
        if (filter === "done") return t.is_completed;
        return true;
      }),
    [tasks, filter, goalFilter]
  );

  // Daily objectives (due today / overdue) · Mission objectives (linked) · Side quests (unlinked) · Cleared
  const groups = useMemo(() => {
    const open = filtered.filter((t) => !t.is_completed);
    return {
      daily: open.filter((t) => t.due_date && daysUntil(t.due_date) <= 0),
      mission: open.filter((t) => !(t.due_date && daysUntil(t.due_date) <= 0) && t.goal_id),
      side: open.filter((t) => !(t.due_date && daysUntil(t.due_date) <= 0) && !t.goal_id),
      cleared: filtered.filter((t) => t.is_completed),
    };
  }, [filtered]);

  const activeMissions = goals.filter((g) => missionStatus(g) !== "completed");
  const clearedMissions = goals.filter((g) => missionStatus(g) === "completed");
  const focusGoal = goalFilter !== "all" ? goals.find((g) => g.id === goalFilter) : goals[0];

  const renderGroup = (key, label, tone, list) =>
    list.length > 0 && (
      <div key={key} className="stack-sm" style={{ gap: 8 }}>
        <div className="row-between">
          <span className="eyebrow" data-tone={tone}>{label}</span>
          <span className="t-label">{list.length}</span>
        </div>
        {list.map((t) => (
          <Objective key={t.id} task={t} onToggle={toggleTask} onDelete={deleteTask} onPickGoal={setGoalFilter} activeGoalId={goalFilter} />
        ))}
      </div>
    );

  return (
    <div className="stack-lg">
      <PageHead
        tone="violet"
        eyebrow="Personal · Missions"
        title="Missions & objectives"
        sub="Goals become missions. Deploy one and MOiE breaks it into objectives you can clear day by day."
        actions={
          <button type="button" className="btn btn-secondary" onClick={() => askMentor("I want to plan a new mission. Ask me what I want to achieve and suggest a clear objective breakdown.")}>
            <MessageSquare size={15} /> Plan with AI Mentor
          </button>
        }
      />

      {/* ── Deploy a mission ─────────────────────────────────────────── */}
      <Panel hero tone="violet">
        <PanelHead eyebrow="Mission briefing" title="Deploy a new mission" sub="Name it, classify it, set a deadline. MOiE can auto-assign the first objectives." />
        <form onSubmit={submitGoal} className="stack" style={{ gap: 12 }}>
          <div className="form-grid">
            <label className="field-label span-2">
              Mission
              <input className="input-field" placeholder="e.g. Build a healthy eating routine, Master Python…" value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} />
            </label>
            <label className="field-label">
              Class
              <select className="input-field" value={goalCategory} onChange={(e) => setGoalCategory(e.target.value)} aria-label="Mission class">
                {GOAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Deadline
              <input type="date" className="input-field" value={goalTargetDate} onChange={(e) => setGoalTargetDate(e.target.value)} />
            </label>
          </div>
          <div className="row-between">
            <label className="check-row">
              <input type="checkbox" checked={autoPlan} onChange={(e) => setAutoPlan(e.target.checked)} />
              <Sparkles size={13} color="var(--violet-300)" />
              Auto-assign 3–4 starter objectives with MOiE
            </label>
            <button type="submit" className="btn btn-primary" disabled={creatingGoal || !goalTitle.trim()}>
              {creatingGoal ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
              {creatingGoal ? "Planning…" : autoPlan ? "Deploy & plan objectives" : "Deploy mission"}
            </button>
          </div>
        </form>
        {goals.length === 0 && (
          <div className="stack-sm" style={{ gap: 8, marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line-1)" }}>
            <span className="t-label">Or start from a template</span>
            <div className="row-wrap">
              {QUICK_STARTER_GOALS.map((p) => (
                <button key={p.title} type="button" className="pill" disabled={creatingGoal} onClick={() => quickStarter(p)}>
                  <Sparkles size={12} /> {p.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </Panel>

      <div className="split-1-2">
        {/* ── Missions column ─────────────────────────────────────────── */}
        <div className="stack">
          <div className="row-between">
            <span className="eyebrow" data-tone="violet">Active missions · {activeMissions.length}</span>
            {goalFilter !== "all" && (
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setGoalFilter("all")}>Clear filter</button>
            )}
          </div>

          {activeMissions.length === 0 ? (
            <Empty icon={Crosshair} tone="violet" title={goals.length ? "All missions cleared" : "No missions yet"}>
              {goals.length ? "Deploy a new mission above to keep the momentum." : "Deploy your first mission above — it works from day one."}
            </Empty>
          ) : (
            activeMissions.map((g) => (
              <MissionCard
                key={g.id}
                goal={g}
                index={goals.indexOf(g)}
                selected={goalFilter === g.id}
                onSelect={() => setGoalFilter(goalFilter === g.id ? "all" : g.id)}
                onAssign={generateGoalTasks}
                assigning={generatingGoalId === g.id}
                disableAssign={Boolean(generatingGoalId)}
              />
            ))
          )}

          {clearedMissions.length > 0 && (
            <div className="stack-sm" style={{ gap: 10 }}>
              <button type="button" className="fold-btn" onClick={() => setShowClearedMissions((v) => !v)} aria-expanded={showClearedMissions}>
                <ChevronDown size={14} style={{ transform: showClearedMissions ? "rotate(180deg)" : "none" }} />
                <span className="eyebrow" data-tone="emerald">Completed missions · {clearedMissions.length}</span>
              </button>
              {showClearedMissions &&
                clearedMissions.map((g) => <MissionCard key={g.id} goal={g} index={goals.indexOf(g)} mini />)}
            </div>
          )}
        </div>

        {/* ── Objectives column ───────────────────────────────────────── */}
        <Panel tone="cyan" className="stack">
          <PanelHead
            eyebrow="Objectives board"
            title="Clear them one by one"
            sub="Ticking an objective updates its mission's progress."
            tools={<Tag tone="cyan">{counts.done}/{counts.all} cleared</Tag>}
          />

          <div className="row-between">
            <div className="row-wrap">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" className={`pill ${filter === f.id ? "active" : ""}`} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}>
                  {f.sparkle && <Sparkles size={11} />} {f.label} <span className="tabular" style={{ opacity: 0.7 }}>{counts[f.id]}</span>
                </button>
              ))}
            </div>
            {goals.length > 0 && (
              <select className="input-field" style={{ width: "auto", maxWidth: 220, minHeight: 32, padding: "5px 30px 5px 10px", fontSize: 12 }} value={goalFilter} onChange={(e) => setGoalFilter(e.target.value)} aria-label="Filter objectives by mission">
                <option value="all">All missions ({goals.length})</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </select>
            )}
          </div>

          <form onSubmit={submitTask} className="composer-box">
            <div className="row" style={{ gap: 8 }}>
              <input className="input-field" placeholder="Assign a concrete objective (e.g. Prep tomorrow's high-protein lunch)…" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} aria-label="New objective" />
              <button type="submit" className="btn btn-cyan" disabled={!taskTitle.trim()}>
                <Plus size={15} /> Assign
              </button>
            </div>
            <div className="row-wrap" style={{ gap: 8 }}>
              <select className="input-field compact" value={taskGoalId} onChange={(e) => setTaskGoalId(e.target.value)} aria-label="Link objective to mission">
                <option value="">Side quest (no mission)</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>Mission: {g.title}</option>
                ))}
              </select>
              <select className="input-field compact" value={taskCategory} onChange={(e) => setTaskCategory(e.target.value)} aria-label="Objective category">
                {TASK_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input type="date" className="input-field compact" value={taskDueDate} onChange={(e) => setTaskDueDate(e.target.value)} aria-label="Due date" />
            </div>
          </form>

          {loading && tasks.length === 0 ? (
            <div className="skeleton" style={{ height: 120 }} />
          ) : filtered.length === 0 ? (
            <Empty icon={Crosshair} tone="cyan" title={tasks.length === 0 ? "No objectives assigned" : "Nothing matches these filters"}
              action={
                <div className="row-wrap" style={{ justifyContent: "center" }}>
                  {focusGoal && tasks.length === 0 && (
                    <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(generatingGoalId)} onClick={(e) => generateGoalTasks(focusGoal, e)}>
                      <Wand2 size={13} /> Let MOiE assign objectives for “{focusGoal.title}”
                    </button>
                  )}
                  {(filter !== "all" || goalFilter !== "all") && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFilter("all"); setGoalFilter("all"); }}>
                      Reset filters
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => askMentor("Help me plan objectives for my goals.")}>
                    <MessageSquare size={13} /> Ask AI Mentor to plan
                  </button>
                </div>
              }
            >
              {tasks.length === 0 ? "Deploy a mission with auto-planning, or assign one yourself above." : "Try a different filter or mission."}
            </Empty>
          ) : (
            <div className="stack" style={{ gap: 18 }}>
              {renderGroup("daily", "Daily objectives · due now", "amber", groups.daily)}
              {renderGroup("mission", "Mission objectives", "violet", groups.mission)}
              {renderGroup("side", "Side quests", "cyan", groups.side)}
              {groups.cleared.length > 0 && (
                <div className="stack-sm" style={{ gap: 8 }}>
                  <button type="button" className="fold-btn" onClick={() => setShowClearedTasks((v) => !v)} aria-expanded={showClearedTasks || filter === "done"}>
                    <ChevronDown size={14} style={{ transform: showClearedTasks || filter === "done" ? "rotate(180deg)" : "none" }} />
                    <span className="eyebrow" data-tone="emerald">Cleared objectives · {groups.cleared.length}</span>
                  </button>
                  {(showClearedTasks || filter === "done") &&
                    groups.cleared.map((t) => (
                      <Objective key={t.id} task={t} onToggle={toggleTask} onDelete={deleteTask} onPickGoal={setGoalFilter} activeGoalId={goalFilter} />
                    ))}
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
