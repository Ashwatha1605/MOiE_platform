import React, { useMemo } from "react";
import { ArrowRight, Crosshair, Flame, Lock, Plus, Sparkles, Target, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import AICore from "../../ui/AICore";
import Medal from "../../ui/Medal";
import { MissionCard } from "../../ui/Mission";
import { SegMeter } from "../../ui/Meters";
import { Metric, PageHead, Panel, PanelHead, Tag } from "../../ui/Panel";
import { DerivedNote, RankEmblem } from "../../ui/Rank";
import { AXIS_TICK, ChartGradients, CURSOR_FILL, GRID_STROKE, TOOLTIP_STYLE } from "../../ui/chartTheme";
import { daysUntil, greeting, masteryTier, missionStatus, PERSONAL_XP_RULES } from "../../lib/gamification";
import WidgetBoard from "../../ui/WidgetBoard";
import { QUICK_STARTER_GOALS } from "./constants";

/** Context-aware suggestions. Every rule reads real data; nothing is invented. */
function buildSuggestions({ goals, tasks, stats, askMentor, onNavigate, generateGoalTasks }) {
  const out = [];
  const open = tasks.filter((t) => !t.is_completed);
  const urgent = open.filter((t) => t.due_date && daysUntil(t.due_date) <= 0);
  if (urgent.length) {
    out.push({
      icon: Target,
      tone: "amber",
      title: `${urgent.length} objective${urgent.length > 1 ? "s" : ""} due today or overdue`,
      detail: urgent[0].title,
      cta: "Plan my day",
      run: () => askMentor("Help me prioritise my objectives that are due today or overdue, and tell me what to do first."),
    });
  }
  const nearly = goals
    .filter((g) => missionStatus(g) === "active" && Number(g.progress_pct) >= 60)
    .sort((a, b) => b.progress_pct - a.progress_pct)[0];
  if (nearly) {
    const left = Math.max(0, (nearly.tasks_total || 0) - (nearly.tasks_done || 0));
    out.push({
      icon: Crosshair,
      tone: "violet",
      title: `“${nearly.title}” is ${Math.round(nearly.progress_pct)}% complete`,
      detail: left > 0 ? `${left} objective${left > 1 ? "s" : ""} left to clear it.` : "Push it over the line.",
      cta: "Finish it",
      run: () => askMentor(`Help me finish my mission "${nearly.title}". What is the quickest path to complete it?`),
    });
  }
  const empty = goals.find((g) => missionStatus(g) !== "completed" && (g.tasks_total || 0) === 0);
  if (empty) {
    out.push({
      icon: Sparkles,
      tone: "cyan",
      title: `“${empty.title}” has no objectives yet`,
      detail: "Let MOiE break it into concrete steps.",
      cta: "Assign objectives",
      run: () => generateGoalTasks(empty),
    });
  }
  if (stats.habit_streak_days >= 3) {
    out.push({
      icon: Flame,
      tone: "amber",
      title: `${stats.habit_streak_days}-day streak`,
      detail: "Complete one objective today to keep it alive.",
      cta: "Open missions",
      run: () => onNavigate("missions"),
    });
  } else if (tasks.length > 0 && stats.habit_streak_days === 0) {
    out.push({
      icon: Flame,
      tone: "amber",
      title: "No active streak",
      detail: "One completed objective today starts a new one.",
      cta: "Open missions",
      run: () => onNavigate("missions"),
    });
  }
  out.push({
    icon: Sparkles,
    tone: "violet",
    title: "Brainstorm with MOiE",
    detail: "Not sure what to aim at next? Think it through together.",
    cta: "Start brainstorm",
    run: () => askMentor("I want to brainstorm a new goal. Ask me a few sharp questions to help me decide what to work on next."),
  });
  return out.slice(0, 3);
}

export default function CommandCentre(ctx) {
  const {
    user,
    goals,
    tasks,
    skills,
    stats,
    chart,
    profile,
    achievements,
    freshAchievements,
    creatingGoal,
    quickStarter,
    generateGoalTasks,
    askMentor,
    onNavigate,
  } = ctx;

  const firstName = (user?.name || "Operator").split(" ")[0];
  const active = useMemo(() => goals.filter((g) => missionStatus(g) !== "completed"), [goals]);
  const completed = goals.length - active.length;
  const suggestions = useMemo(
    () => buildSuggestions({ goals, tasks, stats, askMentor, onNavigate, generateGoalTasks }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goals, tasks, stats],
  );
  const topSkills = [...skills].sort((a, b) => b.progress_pct - a.progress_pct).slice(0, 4);
  const unlocked = achievements.filter((a) => a.unlocked);
  const nextUp = achievements
    .filter((a) => !a.unlocked)
    .sort((a, b) => b.progress / b.target - a.progress / a.target)
    .slice(0, 3);
  const weekDone = chart.reduce((n, d) => n + (d.completed || 0), 0);

  /* Each block of the page is a widget the user can move, resize, float or hide (see ui/WidgetBoard). */
  const widgets = [
    {
      id: "profile",
      title: "Operator profile",
      tone: "violet",
      span: 8,
      render: () => (
        <Panel hero tone="violet" aria-label="Operator profile">
          <div className="operator">
            <RankEmblem level={profile.level} pct={profile.pct} size={132} tone="violet" />
            <div className="stack" style={{ gap: 14 }}>
              <div className="stack-sm" style={{ gap: 6 }}>
                <span className="eyebrow">Operator profile</span>
                <div className="rank-title">{profile.rank}</div>
                <div className="t-small">
                  <b className="tabular" style={{ color: "var(--ink-1)" }}>
                    {profile.xp.toLocaleString()} XP
                  </b>{" "}
                  · {profile.toNext} to <b style={{ color: "var(--violet-300)" }}>{profile.nextRank}</b>
                </div>
              </div>
              <div className="stack-sm" style={{ gap: 7 }}>
                <div className="row-between">
                  <span className="t-label">Level progress</span>
                  <span className="t-metric" style={{ fontSize: 15 }}>
                    {profile.pct}%
                  </span>
                </div>
                <SegMeter value={profile.pct} segments={24} tone="violet" size="lg" label="Level progress" />
              </div>
              <div className="op-stats">
                <div>
                  <b className="t-metric">{active.length}</b>
                  <span className="t-label">Active missions</span>
                </div>
                <div>
                  <b className="t-metric">{stats.completed_tasks}</b>
                  <span className="t-label">Objectives cleared</span>
                </div>
                <div>
                  <b className="t-metric" style={{ color: stats.habit_streak_days ? "var(--amber-300)" : undefined }}>
                    {stats.habit_streak_days || 0}d
                  </b>
                  <span className="t-label">Streak</span>
                </div>
              </div>
              <div className="row-wrap" style={{ gap: 12 }}>
                <DerivedNote />
                <span className="t-small">
                  +{PERSONAL_XP_RULES.task} XP per objective · +{PERSONAL_XP_RULES.mission} per mission · skill XP
                </span>
              </div>
            </div>
          </div>
        </Panel>
      ),
    },
    {
      id: "companion",
      title: "MOiE companion",
      tone: "cyan",
      span: 4,
      render: () => (
        <Panel hero tone="cyan" className="companion" aria-label="MOiE companion">
          <div className="row" style={{ alignItems: "center", gap: 16 }}>
            <AICore size={92} state="idle" />
            <div className="stack-sm" style={{ gap: 4 }}>
              <span className="eyebrow">MOiE · Mentor online</span>
              <div className="t-title">What should we work on?</div>
              <div className="t-small">Suggestions below come from your live missions, streak and deadlines.</div>
            </div>
          </div>
          <ul className="suggest">
            {suggestions.map((s, i) => {
              const Icon = s.icon;
              return (
                <li key={i}>
                  <button type="button" className="suggest-item" data-tone={s.tone} onClick={s.run}>
                    <span className="s-ico">
                      <Icon size={15} />
                    </span>
                    <span className="grow" style={{ textAlign: "left" }}>
                      <span className="s-title">{s.title}</span>
                      <span className="s-detail">{s.detail}</span>
                    </span>
                    <span className="s-cta">
                      {s.cta} <ArrowRight size={12} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>
      ),
    },
    {
      id: "vitals",
      title: "Vital stats",
      tone: "amber",
      span: 12,
      render: () => (
        <div className="grid-4 stagger">
          <Metric label="Active missions" value={active.length} tone="violet" icon={Crosshair} hint={`${completed} completed`} />
          <Metric
            label="Objectives"
            value={`${stats.completed_tasks}/${stats.total_tasks}`}
            tone="cyan"
            icon={Target}
            hint="cleared / assigned"
          />
          <Metric
            label="Habit streak"
            value={stats.habit_streak_days || 0}
            unit="d"
            tone="amber"
            icon={Flame}
            hint="consecutive days with a clear"
          />
          <Metric
            label="Completion rate"
            value={stats.completion_pct}
            unit="%"
            tone="emerald"
            icon={TrendingUp}
            hint="across all objectives"
          />
        </div>
      ),
    },
    {
      id: "missions",
      title: "Active missions",
      tone: "violet",
      span: goals.length === 0 ? 12 : 8,
      render: () =>
        goals.length === 0 ? (
          <Panel tone="violet" hero>
            <PanelHead
              eyebrow="Initialise"
              title="Deploy your first mission"
              sub="Pick a starter — MOiE instantly breaks it into 3–4 concrete objectives. Or write your own in Missions."
            />
            <div className="row-wrap" style={{ gap: 10 }}>
              {QUICK_STARTER_GOALS.map((p) => (
                <button key={p.title} type="button" className="pill" disabled={creatingGoal} onClick={() => quickStarter(p)}>
                  <Sparkles size={12} /> {p.title}
                </button>
              ))}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("missions")}>
                <Plus size={13} /> Write my own
              </button>
            </div>
          </Panel>
        ) : (
          <Panel tone="violet">
            <PanelHead
              eyebrow="Active missions"
              title="In the field"
              sub="Your top missions by progress."
              tools={
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("missions")}>
                  All missions <ArrowRight size={13} />
                </button>
              }
            />
            {active.length === 0 ? (
              <div className="t-body">Every mission is cleared. Deploy a new one to keep the momentum.</div>
            ) : (
              <div className="grid-2" style={{ gap: 14 }}>
                {active.slice(0, 4).map((g) => (
                  <MissionCard key={g.id} goal={g} index={goals.indexOf(g)} mini />
                ))}
              </div>
            )}
          </Panel>
        ),
    },
    {
      id: "activity",
      title: "Weekly activity",
      tone: "cyan",
      span: 4,
      available: goals.length > 0,
      render: () => (
        <Panel tone="cyan">
          <PanelHead
            eyebrow="Weekly activity"
            title="Objectives cleared"
            sub="Last 7 days"
            tools={<Tag tone="cyan">{weekDone} this week</Tag>}
          />
          <div style={{ width: "100%", height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
                {ChartGradients({ idPrefix: "pc" })}
                <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CURSOR_FILL} />
                <Bar dataKey="completed" name="Cleared" fill="url(#pc-cyan)" radius={[4, 4, 0, 0]} animationDuration={700} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="row-between" style={{ marginTop: 6 }}>
            <span className="t-label">Streak</span>
            <SegMeter
              value={Math.min(stats.habit_streak_days || 0, 7)}
              max={7}
              segments={7}
              tone="amber"
              size="sm"
              label="Streak this week"
            />
          </div>
        </Panel>
      ),
    },
    {
      id: "skills",
      title: "Top skills",
      tone: "emerald",
      span: 6,
      render: () => (
        <Panel tone="emerald">
          <PanelHead
            eyebrow="Skill matrix"
            title="Top skills"
            tools={
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("skills")}>
                Open matrix <ArrowRight size={13} />
              </button>
            }
          />
          {topSkills.length === 0 ? (
            <div className="t-body">
              No skills tracked yet. Add one in{" "}
              <button type="button" className="link-btn" onClick={() => onNavigate("skills")}>
                Skills
              </button>{" "}
              and rate yourself honestly.
            </div>
          ) : (
            <div className="stack" style={{ gap: 14 }}>
              {topSkills.map((s) => {
                const tier = masteryTier(s.progress_pct);
                return (
                  <div key={s.id} className="stack-sm" style={{ gap: 6 }}>
                    <div className="row-between">
                      <span style={{ fontWeight: 600, fontSize: 13.5 }}>{s.track_name}</span>
                      <span className="row" style={{ gap: 8 }}>
                        <Tag tone={tier.tone}>{tier.label}</Tag>
                        <b className="t-metric" style={{ fontSize: 15 }}>
                          {s.progress_pct}%
                        </b>
                      </span>
                    </div>
                    <SegMeter value={s.progress_pct} segments={24} tone="emerald" label={`${s.track_name} mastery`} />
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      ),
    },
    {
      id: "achievements",
      title: "Achievement centre",
      tone: "amber",
      span: 6,
      render: () => (
        <Panel tone="amber">
          <PanelHead
            eyebrow="Achievement centre"
            title={`${unlocked.length} / ${achievements.length} unlocked`}
            tools={
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("achievements")}>
                View all <ArrowRight size={13} />
              </button>
            }
          />
          <div className="medal-row">
            {(unlocked.length ? unlocked.slice(-3) : nextUp).map((a) => (
              <Medal key={a.id} item={a} fresh={freshAchievements.includes(a.id)} />
            ))}
          </div>
          {unlocked.length > 0 && nextUp.length > 0 && (
            <div className="stack-sm" style={{ gap: 8, marginTop: 14 }}>
              <span className="t-label">Closest to unlocking</span>
              {nextUp.slice(0, 2).map((a) => (
                <div key={a.id} className="row-between" style={{ gap: 10 }}>
                  <span style={{ fontSize: 13 }}>{a.name}</span>
                  <span className="row" style={{ gap: 8, width: "52%" }}>
                    <div className="grow">
                      <SegMeter value={a.progress} max={a.target} segments={12} tone="amber" size="sm" label={a.name} />
                    </div>
                    <span className="t-metric" style={{ fontSize: 13 }}>
                      {a.progress}/{a.target}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      ),
    },
  ];

  return (
    <div className="stack-lg">
      <PageHead
        tone="violet"
        eyebrow="Personal · Command centre"
        title={`${greeting()}, ${firstName}.`}
        sub="Your private development hub — missions, skills and your AI mentor in one place."
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => onNavigate("missions")}>
              <Plus size={15} /> Deploy mission
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate("mentor")}>
              <Sparkles size={15} /> Open AI Mentor
            </button>
          </>
        }
      />

      <WidgetBoard boardId="personal.command" userId={user?.id} widgets={widgets} />

      <div className="row t-small" style={{ gap: 8, justifyContent: "center" }}>
        <Lock size={12} /> Personal space — only you can see this. Leads and admins are blocked at the database and API layer.
      </div>
    </div>
  );
}
