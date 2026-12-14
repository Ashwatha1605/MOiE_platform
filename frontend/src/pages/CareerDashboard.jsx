import React, { useEffect, useMemo, useState } from "react";
import { Bug, Clock, Flame, GraduationCap, Lock, RefreshCw, Sparkles, Target } from "lucide-react";
import { Legend, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import { api } from "../api/client";
import ActivityCalendarCard from "../components/ActivityCalendarCard";
import ITransformCourseCard from "../components/ITransformCourseCard";
import MentoringChat from "./MentoringChat";
import { Empty, Loading, Metric, Notice, PageHead, Panel, PanelHead, SkeletonPage, Tag } from "../ui/Panel";
import { RankEmblem } from "../ui/Rank";
import { SegMeter } from "../ui/Meters";
import AICore from "../ui/AICore";
import Medal from "../ui/Medal";
import { TOOLTIP_STYLE, AXIS_TICK, LEGEND_STYLE } from "../ui/chartTheme";
import { deriveCareerAchievements, evaluationWindow } from "../lib/gamification";
import WidgetBoard from "../ui/WidgetBoard";
import { ActivityPanel, BadgeList, GoalSlider, InsightsStrip, PracticeList, SubmissionsTable, TrackCard } from "./career/parts";

const XP_PER_LEVEL = 250; // matches the server's skill_rank progression (xp_points % 250)

export default function CareerDashboard({ user, section = "overview", onNavigate = () => {}, onSwitchPersonal }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [chartWindow, setChartWindow] = useState("monthly");
  const [seed, setSeed] = useState(null);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api.getDashboard("career"));
    } catch (err) {
      setError(err.message || "Failed to load Career dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleTogglePractice = async (task) => {
    await api.togglePracticeTask(task.id, !task.is_completed);
    load();
  };
  const handleGoalProgress = async (goal, pct) => {
    await api.updateCareerGoalProgress(goal.id, pct);
    load();
  };
  const askMentor = (text) => {
    setSeed({ text, nonce: Date.now() });
    onNavigate("mentor");
  };

  const achievements = useMemo(() => deriveCareerAchievements(data), [data]);

  if (loading && !data) return section === "mentor" ? <Loading label="Opening AI Mentor" /> : <SkeletonPage />;

  if (error && !data) {
    return (
      <div className="stack">
        <Notice kind="error">{error}</Notice>
        <div>
          <button type="button" className="btn btn-secondary" onClick={load}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    );
  }

  /* ── Locked until lead onboarding ─────────────────────────────────── */
  if (data?.locked) {
    return (
      <Panel hero tone="amber" className="locked-hero">
        <AICore size={110} state="standby" label="Career agent standing by" />
        <Tag tone="amber" icon={Clock}>
          Status · awaiting lead onboarding
        </Tag>
        <h1 className="t-title" style={{ fontSize: "1.7rem", maxWidth: 640 }}>
          Your Project Lead is calibrating your Career baseline
        </h1>
        <p className="t-body" style={{ maxWidth: 560 }}>
          {data.message} Once submitted, your Career dashboard, Career chat, top 3 growth tracks and tailored iTransform courses unlock
          automatically.
        </p>
        <div className="row-wrap" style={{ justifyContent: "center" }}>
          <button type="button" className="btn btn-emerald" onClick={onSwitchPersonal}>
            <Lock size={15} /> Open my private Personal space
          </button>
          <button type="button" className="btn btn-secondary" onClick={load}>
            <RefreshCw size={14} /> Refresh status
          </button>
        </div>
      </Panel>
    );
  }

  /* ── Real data ────────────────────────────────────────────────────── */
  const tracks = data?.top_tracks || [];
  const courses = data?.itransform_courses || [];
  const coeTasks = data?.coe_telemetry?.tasks?.items || [];
  const taskSummary = data?.coe_telemetry?.tasks?.summary || { submitted: 0, total: 0 };
  const openRunCases = data?.coe_telemetry?.testsmith?.open_run_cases || [];
  const practiceTasks = data?.career_practice_tasks || [];
  const careerGoals = data?.career_goals || [];
  const rank = data?.skill_rank || { xp_points: 0, level: 1, badges: [] };
  const xpPct = Math.round(((rank.xp_points % XP_PER_LEVEL) / XP_PER_LEVEL) * 100);
  const barSeries = data?.activity_chart?.[chartWindow] || [];
  const radarData = data?.radar_evolution || [];
  const calEvents = data?.calendar_events || [];
  const insights = data?.ai_insights || {};
  const dsrStreak = data?.coe_telemetry?.dsrs?.streak_days || 0;
  const bugsReported = data?.coe_telemetry?.bugs?.total_reported || 0;
  const completedCourses = courses.filter((c) => c.status === "completed").length;
  const todayStr = new Date().toISOString().slice(0, 10);
  const submittedDsrToday = (data?.coe_telemetry?.dsrs?.recent || []).some((d) => d.report_date === todayStr);
  const nextDue = data?.onboarding_profile?.next_feedback_due_date;
  const evalWin = evaluationWindow(nextDue);
  const unlocked = achievements.filter((a) => a.unlocked);

  const submissionRows = [
    {
      id: "today-dsr",
      task: "Daily Status Report (today's DSR)",
      type: "DSR",
      due: todayStr,
      status: submittedDsrToday ? "Submitted" : "Pending",
      done: submittedDsrToday,
    },
    ...coeTasks.slice(0, 5).map((t) => ({
      id: t.assignment_id,
      task: t.change_summary,
      type: t.task_type || "COE Task",
      due: t.created_at ? t.created_at.slice(0, 10) : "Active sprint",
      status: t.status === "submitted" ? "Completed" : t.status === "in_progress" ? "In progress" : "Pending",
      done: t.status === "submitted",
    })),
    ...openRunCases.slice(0, 3).map((rc) => ({
      id: rc.run_case_id,
      task: `${rc.case_title} (${rc.run_name})`,
      type: "TestSmith run",
      due: "Open run",
      status: rc.current_status,
      done: rc.current_status === "Passed",
    })),
    ...courses.slice(0, 2).map((c) => ({
      id: `itr-${c.id}`,
      task: c.title,
      type: `iTransform ${c.course_type}`,
      due: c.due_date || "Self-paced",
      status: c.status === "completed" ? "Completed" : `${c.progress_pct}%`,
      done: c.status === "completed",
    })),
  ];

  const activity = (
    <ActivityPanel
      series={barSeries}
      windowMode={chartWindow}
      setWindowMode={setChartWindow}
      sub="COE Hub task assignments · TestSmith runs · DSRs"
    />
  );

  const syncTag = (
    <Tag tone="emerald" icon={Sparkles}>
      Live auto-sync · zero manual entry
    </Tag>
  );

  /* ── Sections ─────────────────────────────────────────────────────── */
  switch (section) {
    case "mentor":
      return <MentoringChat scope="career" onActionExecuted={load} seedPrompt={seed} onSeedConsumed={() => setSeed(null)} />;

    case "tracks":
      return (
        <div className="stack-lg">
          <PageHead
            tone="cyan"
            eyebrow="Career · Growth tracks"
            title="Your growth tracks"
            sub="Top three skill gaps from your COE Hub work — progress updates automatically."
            actions={syncTag}
          />

          {tracks.length === 0 ? (
            <Panel tone="cyan">
              <Empty icon={Target} title="No tracks yet">
                Tracks are generated from your onboarding baseline and recent work.
              </Empty>
            </Panel>
          ) : (
            <div className="grid-3 stagger">
              {tracks.map((t, i) => (
                <TrackCard key={t.id} track={t} index={i} tone={["cyan", "violet", "emerald"][i % 3]} />
              ))}
            </div>
          )}

          <div className="split-1-2">
            <Panel tone="amber">
              <PanelHead
                eyebrow="Skill rank"
                title={`Level ${rank.level}`}
                sub="Driven by TesterSkillMarks, on-time DSRs, approvals & iTransform completions."
              />
              <div className="row" style={{ gap: 20, alignItems: "center", flexWrap: "wrap" }}>
                <RankEmblem level={rank.level} pct={xpPct} size={112} tone="amber" />
                <div className="stack-sm grow" style={{ gap: 8, minWidth: 180 }}>
                  <b className="t-metric">{rank.xp_points.toLocaleString()} XP</b>
                  <SegMeter value={xpPct} segments={20} tone="amber" label="Progress to next level" />
                  <span className="t-small">
                    {XP_PER_LEVEL - (rank.xp_points % XP_PER_LEVEL)} XP to level {rank.level + 1}
                  </span>
                </div>
              </div>
              <BadgeList badges={rank.badges?.length ? rank.badges : ["Career Agent Active"]} />
            </Panel>

            <Panel tone="violet">
              <PanelHead eyebrow="Skill evolution" title="15-day radar" sub="Baseline vs current self-assessed skill level" />
              {radarData.length === 0 ? (
                <Empty title="Radar builds after your first pulse" tone="violet">
                  Complete a 15-day evaluation to see baseline vs current.
                </Empty>
              ) : (
                <div style={{ width: "100%", height: 280 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData}>
                      <PolarGrid stroke="rgba(140,160,255,0.16)" />
                      <PolarAngleAxis dataKey="skill" tick={AXIS_TICK} />
                      <PolarRadiusAxis domain={[0, 5]} tickCount={6} tick={{ fontSize: 9, fill: "#4a5578" }} />
                      <Radar name="Baseline" dataKey="baseline" stroke="#6f7b9f" fill="#6f7b9f" fillOpacity={0.16} />
                      <Radar name="Current" dataKey="current" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.3} />
                      <Legend wrapperStyle={LEGEND_STYLE} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <div className="grid-2">
            <Panel tone="cyan">
              <PanelHead
                eyebrow="Career goals"
                title="Active objectives"
                sub="Created in onboarding or Career chat. Drag to update progress."
              />
              {careerGoals.length === 0 ? (
                <Empty title="No career goals yet" tone="cyan">
                  Ask MOiE in{" "}
                  <button type="button" className="link-btn" onClick={() => onNavigate("mentor")}>
                    AI Mentor
                  </button>{" "}
                  to set one.
                </Empty>
              ) : (
                <div className="stack-sm" style={{ gap: 10 }}>
                  {careerGoals.map((g) => (
                    <GoalSlider key={g.id} goal={g} onCommit={handleGoalProgress} />
                  ))}
                </div>
              )}
            </Panel>
            <Panel tone="emerald">
              <PanelHead eyebrow="Daily practice" title="Development tasks" sub="AI-suggested · tester-confirmed" />
              {practiceTasks.length === 0 ? (
                <Empty title="No practice tasks" tone="emerald">
                  MOiE will suggest drills as your tracks progress.
                </Empty>
              ) : (
                <PracticeList tasks={practiceTasks} onToggle={handleTogglePractice} />
              )}
            </Panel>
          </div>
        </div>
      );

    case "operations": {
      // Every block is a widget the user can move, resize, float or hide (see ui/WidgetBoard).
      const widgets = [
        {
          id: "vitals",
          title: "Vital stats",
          tone: "cyan",
          span: 12,
          render: () => (
            <div className="grid-4 stagger">
              <Metric
                label="COE tasks done"
                value={`${taskSummary.submitted}/${taskSummary.total}`}
                tone="cyan"
                icon={Target}
                hint="submitted / assigned"
              />
              <Metric
                label="DSR streak"
                value={dsrStreak}
                unit="d"
                tone="amber"
                icon={Flame}
                hint={submittedDsrToday ? "today's DSR filed" : "today's DSR pending"}
              />
              <Metric label="Bugs reported" value={bugsReported} tone="rose" icon={Bug} hint="via Bugsy" />
              <Metric label="Open test cases" value={openRunCases.length} tone="violet" icon={Target} hint="TestSmith runs" />
            </div>
          ),
        },
        {
          id: "activity",
          title: "Throughput",
          tone: "cyan",
          span: 12,
          render: () => activity,
        },
        {
          id: "submissions",
          title: "Upcoming submissions",
          tone: "cyan",
          span: 8,
          render: () => (
            <Panel tone="cyan">
              <PanelHead eyebrow="Upcoming submissions" title="Auto-tick checklist" tools={<Tag tone="cyan">Auto-tick</Tag>} />
              <SubmissionsTable rows={submissionRows} />
            </Panel>
          ),
        },
        {
          id: "timeline",
          title: "Activity timeline",
          tone: "violet",
          span: 4,
          render: () => (
            <ActivityCalendarCard
              tone="violet"
              eyebrow="Timeline"
              title="Activity timeline"
              subtitle="DSRs, tasks, blockers, courses, 15-day audits & feedback"
              events={calEvents}
              legendKeys={["dsr_submitted", "task_completed", "blocker_reported", "course_due", "audit_report", "feedback"]}
            />
          ),
        },
      ];
      return (
        <div className="stack-lg">
          <PageHead
            tone="cyan"
            eyebrow="Career · Operations"
            title="Operations feed"
            sub="Everything auto-ticking from COE Hub: submissions, throughput and your activity timeline."
            actions={syncTag}
          />
          <WidgetBoard boardId="career.operations" userId={user?.id} widgets={widgets} />
        </div>
      );
    }

    case "learning":
      return (
        <div className="stack-lg">
          <PageHead
            tone="violet"
            eyebrow="Career · Learning"
            title="iTransform courses"
            sub="Courses and labs matched to your skill gaps. Launch with one click; progress syncs back."
            actions={
              <Tag tone="violet" icon={GraduationCap}>
                {completedCourses}/{courses.length} complete
              </Tag>
            }
          />
          {courses.length === 0 ? (
            <Panel tone="violet">
              <Empty icon={GraduationCap} title="No courses assigned yet" tone="violet">
                Courses are recommended after your lead completes onboarding.
              </Empty>
            </Panel>
          ) : (
            <div className="grid-3 stagger">
              {courses.map((c) => (
                <ITransformCourseCard key={c.id} course={c} onUpdated={load} />
              ))}
            </div>
          )}
        </div>
      );

    case "overview":
    default: {
      // Every block is a widget the user can move, resize, float or hide (see ui/WidgetBoard).
      const widgets = [
        {
          id: "profile",
          title: "Career profile",
          tone: "cyan",
          span: 8,
          render: () => (
            <Panel hero tone="cyan" aria-label="Career profile">
              <div className="operator">
                <RankEmblem level={rank.level} pct={xpPct} size={124} tone="cyan" />
                <div className="stack" style={{ gap: 14 }}>
                  <div className="stack-sm" style={{ gap: 6 }}>
                    <span className="eyebrow">Career profile</span>
                    <div className="row-wrap">
                      <Tag tone="emerald">Career agent active</Tag>
                      {data?.onboarding_profile?.experience_tier && (
                        <Tag tone="violet" style={{ textTransform: "capitalize" }}>
                          {data.onboarding_profile.experience_tier} tier
                        </Tag>
                      )}
                    </div>
                    <div className="t-small">
                      <b className="tabular" style={{ color: "var(--ink-1)" }}>
                        {rank.xp_points.toLocaleString()} XP
                      </b>{" "}
                      · {XP_PER_LEVEL - (rank.xp_points % XP_PER_LEVEL)} to level {rank.level + 1}
                    </div>
                  </div>
                  <SegMeter value={xpPct} segments={24} tone="cyan" size="lg" label="Progress to next level" />
                  <BadgeList badges={rank.badges?.length ? rank.badges : ["Career Agent Active"]} />
                </div>
              </div>
            </Panel>
          ),
        },
        {
          id: "pulse",
          title: "15-day pulse",
          tone: "amber",
          span: 4,
          render: () => (
            <Panel tone="amber" aria-label="15-day evaluation">
              <PanelHead
                eyebrow="15-day pulse"
                title={evalWin.known ? (evalWin.overdue ? "Evaluation overdue" : `${evalWin.daysLeft} days to go`) : "Not scheduled"}
                sub={nextDue ? `Next evaluation · ${nextDue}` : "Scheduled by your lead."}
              />
              <SegMeter value={evalWin.pct} segments={15} tone="amber" label="15-day evaluation window" />
              <div className="row-between">
                <span className="t-label">Day {evalWin.elapsed} / 15</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("tracks")}>
                  View radar
                </button>
              </div>
            </Panel>
          ),
        },
        {
          id: "vitals",
          title: "Vital stats",
          tone: "cyan",
          span: 12,
          render: () => (
            <div className="grid-4 stagger">
              <Metric
                label="COE tasks done"
                value={`${taskSummary.submitted}/${taskSummary.total}`}
                tone="cyan"
                icon={Target}
                hint="submitted / assigned"
              />
              <Metric label="DSR streak" value={dsrStreak} unit="d" tone="amber" icon={Flame} hint="consecutive on-time reports" />
              <Metric label="Bugs reported" value={bugsReported} tone="rose" icon={Bug} hint="via Bugsy" />
              <Metric
                label="iTransform"
                value={`${completedCourses}/${courses.length}`}
                tone="violet"
                icon={GraduationCap}
                hint="courses complete"
              />
            </div>
          ),
        },
        {
          id: "tracks",
          title: "Growth tracks",
          tone: "cyan",
          span: 12,
          render: () => (
            <Panel tone="cyan">
              <PanelHead
                eyebrow="Growth tracks"
                title="Top 3 focus areas"
                tools={
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("tracks")}>
                    All tracks
                  </button>
                }
              />
              {tracks.length === 0 ? (
                <Empty icon={Target} title="No tracks yet" tone="cyan">
                  Tracks are generated from your onboarding baseline.
                </Empty>
              ) : (
                <div className="grid-3">
                  {tracks.map((t, i) => (
                    <TrackCard key={t.id} track={t} index={i} tone={["cyan", "violet", "emerald"][i % 3]} />
                  ))}
                </div>
              )}
            </Panel>
          ),
        },
        {
          id: "activity",
          title: "Throughput",
          tone: "cyan",
          span: 8,
          render: () => activity,
        },
        {
          id: "achievements",
          title: "Achievements",
          tone: "amber",
          span: 4,
          render: () => (
            <Panel tone="amber">
              <PanelHead eyebrow="Achievements" title={`${unlocked.length} / ${achievements.length} unlocked`} />
              <div className="medal-row">
                {achievements.map((a) => (
                  <Medal key={a.id} item={a} />
                ))}
              </div>
              <span className="t-small">Unlocks come from your COE Hub data and server-awarded badges.</span>
            </Panel>
          ),
        },
        {
          id: "insights",
          title: "AI insights",
          tone: "violet",
          span: 12,
          render: () => <InsightsStrip insights={insights} nextDue={nextDue} askMentor={askMentor} />,
        },
        {
          id: "submissions",
          title: "Upcoming submissions",
          tone: "cyan",
          span: 12,
          render: () => (
            <Panel tone="cyan">
              <PanelHead
                eyebrow="Upcoming submissions"
                title="Auto-tick checklist"
                sub="COE Hub checklist + AI-suggested stretch tasks"
                tools={<Tag tone="cyan">Auto-tick</Tag>}
              />
              <SubmissionsTable rows={submissionRows} />
            </Panel>
          ),
        },
      ];

      return (
        <div className="stack-lg">
          <PageHead
            tone="cyan"
            eyebrow="Career · Overview"
            title={`Welcome back, ${user?.name?.split(" ")[0] || "operator"}.`}
            sub="Tasks, DSRs, TestSmith runs & approvals auto-sync from COE Hub to fuel your growth tracks."
            actions={
              <button type="button" className="btn btn-primary" onClick={() => onNavigate("mentor")}>
                <Sparkles size={15} /> Open AI Mentor
              </button>
            }
          />

          <WidgetBoard boardId="career.overview" userId={user?.id} widgets={widgets} />
        </div>
      );
    }
  }
}
