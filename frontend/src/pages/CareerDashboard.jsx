import React, { useEffect, useState } from "react";
import {
  Award,
  Bug,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  GraduationCap,
  LayoutDashboard,
  Lock,
  MessageSquare,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import ActivityCalendarCard from "../components/ActivityCalendarCard";
import ITransformCourseCard from "../components/ITransformCourseCard";
import MentoringChat from "./MentoringChat";

const DARK_TOOLTIP = {
  backgroundColor: "#0f172a",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 12,
  color: "#ffffff",
  fontSize: 12,
  boxShadow: "0 12px 28px rgba(15,23,42,0.28)",
};

export default function CareerDashboard({ user, onSwitchPersonal }) {
  const [subTab, setSubTab] = useState("dashboard"); // dashboard | chat
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [chartWindow, setChartWindow] = useState("monthly");
  const [showRadar, setShowRadar] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getDashboard("career");
      setData(res);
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

  if (loading && !data) {
    return <div className="card">Loading your Career Mentoring workspace...</div>;
  }

  if (error) {
    return <div className="card" style={{ color: "#b91c1c" }}>{error}</div>;
  }

  if (data?.locked) {
    return (
      <div className="hero-banner" style={{ textAlign: "center", padding: "58px 32px" }}>
        <div
          style={{
            width: 68,
            height: 68,
            borderRadius: 20,
            background: "rgba(255,255,255,0.1)",
            border: "1px solid rgba(255,255,255,0.18)",
            margin: "0 auto 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Clock size={30} color="#fbbf24" />
        </div>
        <span className="badge badge-amber">Status: Awaiting Lead Onboarding</span>
        <h1 className="hero-title" style={{ marginTop: 12 }}>
          Your Project Lead is calibrating your Career Mentoring baseline
        </h1>
        <p className="hero-subtitle" style={{ maxWidth: 560, margin: "10px auto 26px", lineHeight: 1.65 }}>
          {data.message} Once submitted, your Career Dashboard, Career Chat, Top 3 Growth Tracks,
          and tailored iTransform courses will unlock automatically.
        </p>
        <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-emerald" onClick={onSwitchPersonal}>
            <Lock size={15} /> Open My Private Personal Space
          </button>
          <button type="button" className="btn btn-secondary" onClick={load}>
            Refresh Status
          </button>
        </div>
      </div>
    );
  }

  const tracks = data?.top_tracks || [];
  const courses = data?.itransform_courses || [];
  const coeTasks = data?.coe_telemetry?.tasks?.items || [];
  const taskSummary = data?.coe_telemetry?.tasks?.summary || { submitted: 0, total: 0 };
  const openRunCases = data?.coe_telemetry?.testsmith?.open_run_cases || [];
  const practiceTasks = data?.career_practice_tasks || [];
  const careerGoals = data?.career_goals || [];
  const rank = data?.skill_rank || { xp_points: 0, level: 1, badges: [] };
  const xpProgress = Math.min(100, Math.round(((rank.xp_points % 250) / 250) * 100));
  const barSeries = data?.activity_chart?.[chartWindow] || [];
  const radarData = data?.radar_evolution || [];
  const calEvents = data?.calendar_events || [];
  const insights = data?.ai_insights || {};
  const dsrStreak = data?.coe_telemetry?.dsrs?.streak_days || 0;
  const bugsReported = data?.coe_telemetry?.bugs?.total_reported || 0;
  const completedCourses = courses.filter((c) => c.status === "completed").length;
  const todayStr = new Date().toISOString().slice(0, 10);
  const submittedDsrToday = (data?.coe_telemetry?.dsrs?.recent || []).some((d) => d.report_date === todayStr);

  const submissionRows = [
    {
      id: "today-dsr",
      task: "Daily Status Report (Today's DSR)",
      type: "DSR",
      due: todayStr,
      status: submittedDsrToday ? "Submitted" : "Pending",
      done: submittedDsrToday,
    },
    ...coeTasks.slice(0, 5).map((t) => ({
      id: t.assignment_id,
      task: t.change_summary,
      type: t.task_type || "COE Task",
      due: t.created_at ? t.created_at.slice(0, 10) : "Active Sprint",
      status: t.status === "submitted" ? "Completed" : t.status === "in_progress" ? "In Progress" : "Pending",
      done: t.status === "submitted",
    })),
    ...openRunCases.slice(0, 3).map((rc) => ({
      id: rc.run_case_id,
      task: `${rc.case_title} (${rc.run_name})`,
      type: "TestSmith Run",
      due: "Open Run",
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

  const r = 42;
  const circ = 2 * Math.PI * r;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Space-level Sub-Tabs: Career Dashboard | Career Chat */}
      <div className="subtab-bar">
        <div className="space-switcher">
          <button
            type="button"
            className={`space-pill ${subTab === "dashboard" ? "active" : ""}`}
            onClick={() => setSubTab("dashboard")}
          >
            <LayoutDashboard size={14} /> Career Dashboard
          </button>
          <button
            type="button"
            className={`space-pill ${subTab === "chat" ? "active" : ""}`}
            onClick={() => setSubTab("chat")}
          >
            <MessageSquare size={14} /> Career Chat
          </button>
        </div>
        <span className="badge badge-green">
          <Sparkles size={12} /> Live Auto-Sync · Zero Manual Entry
        </span>
      </div>

      {subTab === "chat" ? (
        <MentoringChat scope="career" onActionExecuted={load} />
      ) : (
        <>
          {/* 1. Aurora Hero Banner + Frosted Top 3 Growth Tracks */}
          <div className="hero-banner">
            <div className="hero-top">
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="badge badge-green">Career Agent Active</span>
                  {data?.onboarding_profile?.experience_tier && (
                    <span className="badge badge-indigo" style={{ textTransform: "capitalize" }}>
                      {data.onboarding_profile.experience_tier} Tier
                    </span>
                  )}
                </div>
                <h1 className="hero-title" style={{ marginTop: 10 }}>
                  Welcome back, {user?.name} — let's level up this week
                </h1>
                <p className="hero-subtitle">
                  Tasks, DSRs, TestSmith runs &amp; approvals auto-sync from COE Hub to fuel your growth tracks.
                </p>
              </div>
              <button type="button" className="btn btn-emerald" onClick={() => setSubTab("chat")}>
                <MessageSquare size={15} /> Open Career Chat
              </button>
            </div>

            <div className="track-grid">
              {tracks.map((tr) => (
                <div key={tr.id} className="hero-track-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: 14.5 }}>{tr.track_name}</span>
                    <span className="badge badge-indigo">{tr.level_label}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "rgba(255,255,255,0.78)" }}>
                    <span>{tr.lessons_done}/{tr.lessons_total} lessons</span>
                    <strong className="tabular">{tr.progress_pct}%</strong>
                  </div>
                  <div className="progress-bar-bg">
                    <div className="progress-bar-fill" style={{ width: `${tr.progress_pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Executive KPI Bento Strip */}
          <div className="grid-4">
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">COE Tasks Done</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>
                  {taskSummary.submitted}/{taskSummary.total}
                </div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(99,102,241,0.16)", color: "#a5b4fc" }}>
                <Target size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">DSR Streak</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{dsrStreak}d</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(16,185,129,0.16)", color: "#6ee7b7" }}>
                <Flame size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">Bugs Reported</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{bugsReported}</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(244,63,94,0.16)", color: "#fda4af" }}>
                <Bug size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">iTransform Tracks</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>
                  {completedCourses}/{courses.length}
                </div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(245,158,11,0.16)", color: "#fcd34d" }}>
                <GraduationCap size={20} />
              </div>
            </div>
          </div>

          {/* 2. Tasks Completed Gradient Bar Chart (Coral) + 3. Skill Rank Ring, XP & Badges (Yellow) */}
          <div className="grid-2">
            <div className="card card-coral card-interactive">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Tasks Completed</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    COE Hub TaskAssignments · TestSmith Runs · DSRs
                  </div>
                </div>
                <div className="space-switcher">
                  {["daily", "weekly", "monthly"].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`space-pill ${chartWindow === mode ? "active" : ""}`}
                      style={{ padding: "4px 10px", fontSize: 11, textTransform: "capitalize" }}
                      onClick={() => setChartWindow(mode)}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ width: "100%", height: 240 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barSeries} barGap={4}>
                    <defs>
                      <linearGradient id="coralBar" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#fb7185" />
                        <stop offset="100%" stopColor="#e11d48" />
                      </linearGradient>
                      <linearGradient id="indigoBar" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#818cf8" />
                        <stop offset="100%" stopColor="#4f46e5" />
                      </linearGradient>
                      <linearGradient id="mintBar" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#34d399" />
                        <stop offset="100%" stopColor="#059669" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#a1a1aa" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#a1a1aa" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={DARK_TOOLTIP} cursor={{ fill: "rgba(99,102,241,0.06)" }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="tasks" name="COE Tasks" fill="url(#coralBar)" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="test_runs" name="Test Runs" fill="url(#indigoBar)" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="dsrs" name="DSRs" fill="url(#mintBar)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card card-yellow card-interactive" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h3 className="card-title">Skill Rank, Points &amp; Badges</h3>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: "5px 11px", fontSize: 11.5 }}
                  onClick={() => setShowRadar((v) => !v)}
                >
                  {showRadar ? "Show Rank Ring" : "15-Day Skill Radar"}
                </button>
              </div>

              {showRadar && radarData.length > 0 ? (
                <div style={{ width: "100%", height: 228 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData}>
                      <PolarGrid stroke="rgba(255,255,255,0.12)" />
                      <PolarAngleAxis dataKey="skill" tick={{ fontSize: 10.5, fill: "#a1a1aa" }} />
                      <PolarRadiusAxis domain={[0, 5]} tickCount={6} tick={{ fontSize: 9 }} />
                      <Radar name="Baseline" dataKey="baseline" stroke="#94a3b8" fill="#94a3b8" fillOpacity={0.18} />
                      <Radar name="Current" dataKey="current" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.35} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Tooltip contentStyle={DARK_TOOLTIP} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                    <svg viewBox="0 0 108 108" style={{ width: 112, height: 112, flexShrink: 0 }}>
                      <defs>
                        <linearGradient id="rankRingGrad" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#f59e0b" />
                          <stop offset="100%" stopColor="#ea580c" />
                        </linearGradient>
                      </defs>
                      <circle cx="54" cy="54" r={r} fill="none" stroke="#272733" strokeWidth="10" />
                      <circle
                        cx="54"
                        cy="54"
                        r={r}
                        fill="none"
                        stroke="url(#rankRingGrad)"
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={circ}
                        strokeDashoffset={circ * (1 - xpProgress / 100)}
                        transform="rotate(-90 54 54)"
                      />
                      <text x="54" y="51" textAnchor="middle" fontSize="22" fontWeight="800" fill="#ffffff">
                        L{rank.level}
                      </text>
                      <text x="54" y="67" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#fcd34d">
                        {rank.xp_points} XP
                      </text>
                    </svg>

                    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 9 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700 }}>
                        <span>Progress to Level {rank.level + 1}</span>
                        <span className="tabular" style={{ color: "#d97706" }}>{xpProgress}%</span>
                      </div>
                      <div className="progress-bar-bg">
                        <div
                          className="progress-bar-fill"
                          style={{ width: `${xpProgress}%`, background: "linear-gradient(90deg, #f59e0b, #f97316)" }}
                        />
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                        {(rank.badges?.length ? rank.badges : ["Career Agent Active"]).map((b) => (
                          <span key={b} className="badge badge-amber" style={{ padding: "5px 10px", fontSize: 11.5 }}>
                            <Award size={12} /> {b}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: "auto" }}>
                    Driven by COE Hub TesterSkillMarks, on-time DSRs, Bugsy/TestSmith approvals &amp; iTransform completions.
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 4. Upcoming Submissions Auto-Ticking Table (Blue) + 5. Activity Calendar (Mint) */}
          <div className="grid-2">
            <div className="card card-blue card-interactive">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Upcoming Submissions</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Auto-ticking COE Hub checklist + AI-suggested career stretch tasks
                  </div>
                </div>
                <span className="badge badge-indigo">Auto-Tick</span>
              </div>

              <div style={{ overflowX: "auto" }}>
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Type</th>
                      <th>Due</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {submissionRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <CheckCircle2 size={15} color={row.done ? "#10b981" : "#cbd5e1"} />
                            <span style={{ fontWeight: 600 }}>{row.task}</span>
                          </div>
                        </td>
                        <td><span className="badge badge-slate">{row.type}</span></td>
                        <td style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{row.due}</td>
                        <td>
                          <span className={row.done ? "badge badge-green" : "badge badge-amber"}>
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {careerGoals.length > 0 && (
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", marginBottom: 8 }}>
                    Active Career Goals (Created via Onboarding or Career Chat)
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {careerGoals.map((g) => (
                      <div
                        key={g.id}
                        style={{
                          padding: "9px 12px",
                          borderRadius: 10,
                          background: "#16161f",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 600 }}>
                          <span>{g.title}</span>
                          <span className="badge badge-indigo tabular">{g.progress_pct}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={g.progress_pct}
                          onChange={(e) => handleGoalProgress(g, Number(e.target.value))}
                          style={{ width: "100%", marginTop: 5 }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {practiceTasks.length > 0 && (
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", marginBottom: 8 }}>
                    Daily Career Development Tasks (AI-Suggested · Tester-Confirmed)
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {practiceTasks.map((pt) => (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => handleTogglePractice(pt)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 9,
                          padding: "8px 11px",
                          borderRadius: 10,
                          border: "1px solid var(--border-subtle)",
                          background: pt.is_completed ? "rgba(16,185,129,0.12)" : "#15151e",
                          cursor: "pointer",
                          textAlign: "left",
                          fontSize: 12.5,
                          textDecoration: pt.is_completed ? "line-through" : "none",
                          color: pt.is_completed ? "#6b7280" : "var(--text-primary)",
                        }}
                      >
                        {pt.is_completed ? <CheckCircle2 size={15} color="#10b981" /> : <Circle size={15} color="#94a3b8" />}
                        <span>{pt.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <ActivityCalendarCard
              title="Activity Calendar"
              subtitle="Color-coded DSR, task, blocker, course & milestone dots"
              events={calEvents}
              legendKeys={["dsr_submitted", "task_completed", "blocker_reported", "course_due", "milestone"]}
            />
          </div>

          {/* 6. Flagship Dark-Glass MOiE AI Insights Strip */}
          <div
            className="hero-banner"
            style={{ padding: "22px 24px", borderRadius: 20 }}
          >
            <div className="card-header" style={{ marginBottom: 14 }}>
              <h3 className="card-title" style={{ color: "#ffffff", display: "flex", alignItems: "center", gap: 8 }}>
                <TrendingUp size={17} color="#34d399" /> MOiE AI Insights
              </h3>
              {data?.onboarding_profile?.next_feedback_due_date && (
                <span className="badge badge-indigo">
                  Next 15-Day Pulse: {data.onboarding_profile.next_feedback_due_date}
                </span>
              )}
            </div>
            <div className="grid-3">
              <div className="hero-track-card">
                <div style={{ fontSize: 12, fontWeight: 700, color: "#6ee7b7" }}>What You Learned</div>
                {(insights.learned_highlights?.length
                  ? insights.learned_highlights
                  : ["Consistent DSR streak & reliable bug reproduction"]
                ).map((x, i) => (
                  <div key={i} style={{ fontSize: 12.5, color: "rgba(255,255,255,0.88)", lineHeight: 1.45 }}>• {x}</div>
                ))}
              </div>
              <div className="hero-track-card">
                <div style={{ fontSize: 12, fontWeight: 700, color: "#fcd34d" }}>Needs Improvement</div>
                {(insights.improvement_areas?.length
                  ? insights.improvement_areas
                  : ["Close remaining automation skill gaps"]
                ).map((x, i) => (
                  <div key={i} style={{ fontSize: 12.5, color: "rgba(255,255,255,0.88)", lineHeight: 1.45 }}>• {x}</div>
                ))}
              </div>
              <div className="hero-track-card">
                <div style={{ fontSize: 12, fontWeight: 700, color: "#a5b4fc" }}>Next Action</div>
                {(insights.next_suggestions?.length
                  ? insights.next_suggestions
                  : ["Launch your top recommended iTransform lab"]
                ).map((x, i) => (
                  <div key={i} style={{ fontSize: 12.5, color: "rgba(255,255,255,0.88)", lineHeight: 1.45 }}>• {x}</div>
                ))}
              </div>
            </div>
          </div>

          {/* iTransform Course Recommendations */}
          {courses.length > 0 && (
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Recommended iTransform Courses &amp; Assignments</h3>
                <span className="badge badge-indigo">1-Click Deep-Link</span>
              </div>
              <div className="grid-3">
                {courses.map((c) => (
                  <ITransformCourseCard key={c.id} course={c} onUpdated={load} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
