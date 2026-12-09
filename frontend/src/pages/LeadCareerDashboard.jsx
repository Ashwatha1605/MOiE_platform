import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import ActivityCalendarCard from "../components/ActivityCalendarCard";
import MentoringChat from "./MentoringChat";

const DARK_TOOLTIP = {
  backgroundColor: "#0f172a",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 12,
  color: "#ffffff",
  fontSize: 12,
};

export default function LeadCareerDashboard({ user, onJumpToTeams }) {
  const [subTab, setSubTab] = useState("dashboard"); // dashboard | chat
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .getLeadDashboard()
      .then(setData)
      .catch((err) => setError(err.message || "Failed to load Lead Career Dashboard"))
      .finally(() => setLoading(false));
  }, []);

  if (loading && !data) return <div className="card">Loading Lead Career Dashboard...</div>;
  if (error) return <div className="card" style={{ color: "#b91c1c" }}>{error}</div>;

  const health = data?.operational_health || {};
  const score = health.score ?? 90;
  const tracks = data?.focus_tracks || [];
  const actions = data?.pending_actions || [];
  const milestones = data?.calendar_milestones || [];
  const r = 44;
  const circ = 2 * Math.PI * r;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Space-level Sub-Tabs: Lead Career Dashboard | Career Chat */}
      <div className="subtab-bar">
        <div className="space-switcher">
          <button
            type="button"
            className={`space-pill ${subTab === "dashboard" ? "active" : ""}`}
            onClick={() => setSubTab("dashboard")}
          >
            <LayoutDashboard size={14} /> Lead Career Dashboard
          </button>
          <button
            type="button"
            className={`space-pill ${subTab === "chat" ? "active" : ""}`}
            onClick={() => setSubTab("chat")}
          >
            <MessageSquare size={14} /> Career Chat
          </button>
        </div>
        <span className="badge badge-indigo">
          <Sparkles size={12} /> Own Leadership Growth
        </span>
      </div>

      {subTab === "chat" ? (
        <MentoringChat scope="career" />
      ) : (
        <>
          {/* 1. Executive Aurora Hero + 3 Leadership Focus Tracks */}
          <div className="hero-banner hero-lead">
            <div className="hero-top">
              <div>
                <span className="badge badge-indigo">Lead Career Focus Tracks</span>
                <h1 className="hero-title" style={{ marginTop: 10 }}>
                  Leadership Growth — {user?.name}
                </h1>
                <p className="hero-subtitle">
                  Review turnaround SLA, delegation balance, and team upskilling health.
                </p>
              </div>
              <button type="button" className="btn btn-emerald" onClick={() => setSubTab("chat")}>
                <MessageSquare size={15} /> Open Leadership Chat
              </button>
            </div>

            <div className="track-grid">
              {tracks.map((tr) => (
                <div key={tr.title} className="hero-track-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontWeight: 700, fontSize: 14.5 }}>{tr.title}</span>
                    <span className="badge badge-green">{tr.metric}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,0.74)" }}>{tr.subtitle}</div>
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
                <div className="kpi-label">Operational Health</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{score}/100</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(16,185,129,0.16)", color: "#6ee7b7" }}>
                <ShieldCheck size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">Approval Turnaround</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{health.avg_approval_turnaround_hours}h</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(99,102,241,0.18)", color: "#a5b4fc" }}>
                <Clock size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">Standup Cadence</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{health.standup_completion_rate_pct}%</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(59,130,246,0.16)", color: "#93c5fd" }}>
                <Users size={20} />
              </div>
            </div>
            <div className="kpi-tile">
              <div>
                <div className="kpi-label">DSR Compliance</div>
                <div className="kpi-value" style={{ marginTop: 4 }}>{health.dsr_compliance_pct}%</div>
              </div>
              <div className="kpi-icon" style={{ background: "rgba(245,158,11,0.16)", color: "#fcd34d" }}>
                <Activity size={20} />
              </div>
            </div>
          </div>

          {/* 2. Activity Chart (Coral) + 3. Operational Health Score (Yellow) */}
          <div className="grid-2">
            <div className="card card-coral card-interactive">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Lead Activity Chart</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Allocations finalized · Approvals completed · Standups run
                  </div>
                </div>
              </div>
              <div style={{ width: "100%", height: 235 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.activity_chart || []} barGap={4}>
                    <defs>
                      <linearGradient id="leadCoral" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#fb7185" />
                        <stop offset="100%" stopColor="#e11d48" />
                      </linearGradient>
                      <linearGradient id="leadIndigo" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#818cf8" />
                        <stop offset="100%" stopColor="#4f46e5" />
                      </linearGradient>
                      <linearGradient id="leadMint" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#34d399" />
                        <stop offset="100%" stopColor="#059669" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#a1a1aa" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#a1a1aa" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={DARK_TOOLTIP} cursor={{ fill: "rgba(99,102,241,0.06)" }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="allocations" name="Allocations" fill="url(#leadCoral)" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="approvals" name="Approvals" fill="url(#leadIndigo)" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="standups" name="Standups" fill="url(#leadMint)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card card-yellow card-interactive" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h3 className="card-title" style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <Activity size={16} color="#d97706" /> Operational Health Score
                </h3>
                <span className="badge badge-green">Live SLA</span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                <svg viewBox="0 0 112 112" style={{ width: 118, height: 118, flexShrink: 0 }}>
                  <defs>
                    <linearGradient id="leadHealthGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#10b981" />
                      <stop offset="100%" stopColor="#0ea5e9" />
                    </linearGradient>
                  </defs>
                  <circle cx="56" cy="56" r={r} fill="none" stroke="#272733" strokeWidth="10" />
                  <circle
                    cx="56"
                    cy="56"
                    r={r}
                    fill="none"
                    stroke="url(#leadHealthGrad)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={circ * (1 - score / 100)}
                    transform="rotate(-90 56 56)"
                  />
                  <text x="56" y="53" textAnchor="middle" fontSize="24" fontWeight="800" fill="#ffffff">{score}</text>
                  <text x="56" y="69" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#34d399">Health</text>
                </svg>

                <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div style={{ padding: 11, borderRadius: 11, background: "#16161f", border: "1px solid var(--border-subtle)" }}>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Approval Turnaround</div>
                    <strong className="tabular" style={{ fontSize: 19 }}>{health.avg_approval_turnaround_hours}h</strong>
                  </div>
                  <div style={{ padding: 11, borderRadius: 11, background: "#16161f", border: "1px solid var(--border-subtle)" }}>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Standup Rate</div>
                    <strong className="tabular" style={{ fontSize: 19 }}>{health.standup_completion_rate_pct}%</strong>
                  </div>
                  <div style={{ padding: 11, borderRadius: 11, background: "#16161f", border: "1px solid var(--border-subtle)" }}>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>DSR Compliance</div>
                    <strong className="tabular" style={{ fontSize: 19 }}>{health.dsr_compliance_pct}%</strong>
                  </div>
                  <div style={{ padding: 11, borderRadius: 11, background: "#16161f", border: "1px solid var(--border-subtle)" }}>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Pending Approvals</div>
                    <strong className="tabular" style={{ fontSize: 19 }}>{health.pending_approvals_count}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4. Pending Lead Actions Table (Blue) + 5. Lead Calendar (Mint) */}
          <div className="grid-2">
            <div className="card card-blue card-interactive">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Pending Lead Actions</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Auto-ticks approvals, pending onboarding &amp; overdue 15-day evaluations
                  </div>
                </div>
                <span className="badge badge-amber">{actions.length} open</span>
              </div>

              {actions.length === 0 ? (
                <div style={{ fontSize: 13, color: "#059669", display: "flex", alignItems: "center", gap: 8 }}>
                  <CheckCircle2 size={17} /> All onboarding, 15-day check-ins, and approvals are complete!
                </div>
              ) : (
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Category</th>
                      <th>Go</th>
                    </tr>
                  </thead>
                  <tbody>
                    {actions.map((a) => (
                      <tr key={a.id}>
                        <td style={{ fontWeight: 600 }}>{a.title}</td>
                        <td><span className="badge badge-slate">{a.type.replace("_", " ")}</span></td>
                        <td>
                          {a.tester_id && onJumpToTeams ? (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: "5px 10px", fontSize: 11 }}
                              onClick={() => onJumpToTeams(a.tester_id, a.type)}
                            >
                              Open <ArrowRight size={12} />
                            </button>
                          ) : (
                            <span className="badge badge-amber">COE Hub</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <ActivityCalendarCard
              title="Lead Calendar"
              subtitle="Standups, WSR dates & 15-day evaluation milestones"
              events={milestones}
              legendKeys={["standup", "wsr", "feedback"]}
            />
          </div>
        </>
      )}
    </div>
  );
}
