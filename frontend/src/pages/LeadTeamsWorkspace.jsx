import React, { useEffect, useMemo, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  FolderOpen,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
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
import OnboardingModal from "../components/OnboardingModal";
import Feedback15DayModal from "../components/Feedback15DayModal";
import ITransformCourseCard from "../components/ITransformCourseCard";
import MentoringChat from "./MentoringChat";

const DARK_TOOLTIP = {
  backgroundColor: "#0f172a",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 12,
  color: "#ffffff",
  fontSize: 12,
};

function statusBadgeClass(badge) {
  if (badge === "Pending Onboarding") return "badge badge-amber";
  if (badge === "Blocked") return "badge badge-red";
  if (badge === "15-Day Feedback Due") return "badge badge-indigo";
  return "badge badge-green";
}

function MiniProgressRing({ pct = 0 }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 44 44" style={{ width: 42, height: 42, flexShrink: 0 }}>
      <circle cx="22" cy="22" r={r} fill="none" stroke="#272733" strokeWidth="4.5" />
      <circle
        cx="22"
        cy="22"
        r={r}
        fill="none"
        stroke="#818cf8"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct / 100)}
        transform="rotate(-90 22 22)"
      />
      <text x="22" y="25" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
        {pct}%
      </text>
    </svg>
  );
}

export default function LeadTeamsWorkspace({
  initialOnboardTesterId,
  initialFeedbackTesterId,
  onClearInitialTargets,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [onboardModal, setOnboardModal] = useState(null);
  const [feedbackModal, setFeedbackModal] = useState(null);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [folderTab, setFolderTab] = useState("progress"); // progress | ask
  const [folderProgress, setFolderProgress] = useState(null);
  const [toast, setToast] = useState("");

  const loadOverview = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getTeamsOverview();
      setData(res);
    } catch (err) {
      setError(err.message || "Failed to load Teams overview");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  useEffect(() => {
    if (!data?.teammates?.length) return;
    if (initialOnboardTesterId) {
      const match = data.teammates.find((t) => t.tester_id === initialOnboardTesterId);
      if (match) setOnboardModal({ testerId: match.tester_id, projectId: match.project_id });
      if (onClearInitialTargets) onClearInitialTargets();
    } else if (initialFeedbackTesterId) {
      const match = data.teammates.find((t) => t.tester_id === initialFeedbackTesterId);
      if (match) {
        setFeedbackModal({ testerId: match.tester_id, testerName: match.name, projectId: match.project_id });
      }
      if (onClearInitialTargets) onClearInitialTargets();
    }
  }, [initialOnboardTesterId, initialFeedbackTesterId, data]);

  const handleSyncRoster = async () => {
    setSyncing(true);
    try {
      const res = await api.syncRoster();
      setToast(`Synced ${res.synced_projects} project(s) from COE Hub (${res.source}).`);
      await loadOverview();
    } catch (err) {
      setError(err.message || "Roster sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleRun15DayCheck = async () => {
    setSyncing(true);
    try {
      const res = await api.run15DayCheck();
      setToast(
        `15-day check complete: ${res.feedback_check?.notifications_sent || 0} reminder(s), ${
          res.weekly_digests?.digests_updated || 0
        } digest(s) refreshed.`
      );
      await loadOverview();
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncing(false);
    }
  };

  const openFolder = async (teammate, tab = "progress") => {
    setSelectedFolder(teammate);
    setFolderTab(tab);
    setFolderProgress(null);
    try {
      const res = await api.getTeammateProgress(teammate.tester_id, teammate.project_id);
      setFolderProgress(res);
    } catch (err) {
      setError(err.message || "Could not load teammate career progress");
    }
  };

  const radarComparison = useMemo(() => {
    const prof = folderProgress?.onboarding_profile;
    if (!prof?.technical_skills_json) return [];
    const submitted = (folderProgress?.feedback_cycles || []).filter((c) => c.status === "submitted");
    const firstDeltas = submitted[0]?.delta_scores_json?.technical_skills_json || {};
    return Object.entries(prof.technical_skills_json).map(([skill, current]) => ({
      skill,
      Baseline: firstDeltas[skill]?.before ?? current,
      Current: current,
    }));
  }, [folderProgress]);

  const completionTrend = useMemo(() => {
    const monthly = folderProgress?.coe_telemetry?.tasks?.monthly_completed_counts || [];
    if (monthly.length > 0) return monthly;
    return [
      { month: "2026-10", tasks: 12, dsrs: 19 },
      { month: "2026-11", tasks: 16, dsrs: 20 },
      { month: "2026-12", tasks: 8, dsrs: 9 },
    ];
  }, [folderProgress]);

  const nextAllocationSuggestion = useMemo(() => {
    const prof = folderProgress?.onboarding_profile;
    if (!prof) return "";
    const skills = Object.entries(prof.technical_skills_json || {}).sort((a, b) => a[1] - b[1]);
    const gap = skills[0]?.[0] || (prof.growth_focus_tags || [])[0] || "API & Automation QA";
    return `Assign a stretch task involving ${gap} paired with a brief code/test-case review to build confidence toward ${prof.productivity_target_pct || 85}% target velocity.`;
  }, [folderProgress]);

  if (loading && !data) {
    return <div className="card">Loading auto-populated COE Hub Teams folders...</div>;
  }

  const banner = data?.onboarding_banner || { onboarded: 0, total: 0, pending: 0, feedback_due: 0 };
  const bannerPct = banner.total > 0 ? Math.round((banner.onboarded / banner.total) * 100) : 0;
  const kpis = data?.team_kpis || {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Onboarding Progress Banner */}
      <div className="hero-banner">
        <div className="hero-top">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
              <span className="badge badge-indigo">Lead Teams Dashboard</span>
              <span className="badge badge-green">
                <ShieldCheck size={12} /> Career Data Only · Personal Space Isolated
              </span>
            </div>
            <h1 className="hero-title">
              Onboarded {banner.onboarded} / {banner.total} Teammates
            </h1>
            <p className="hero-subtitle">
              One folder per teammate — open for Progress &amp; Completion Trend or Ask MOiE scoped Q&amp;A.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={handleRun15DayCheck} disabled={syncing}>
              <BellRing size={14} /> Run 15-Day Check
            </button>
            <button type="button" className="btn btn-emerald" onClick={handleSyncRoster} disabled={syncing}>
              <RefreshCw size={14} /> {syncing ? "Syncing..." : "Sync COE Hub Roster"}
            </button>
          </div>
        </div>
        <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 6 }}>
            <span>Team Onboarding Progress</span>
            <strong>{bannerPct}% ({banner.pending} pending · {banner.feedback_due} 15d due)</strong>
          </div>
          <div className="progress-bar-bg">
            <div className="progress-bar-fill" style={{ width: `${bannerPct}%` }} />
          </div>
        </div>
      </div>

      {toast && (
        <div style={{ background: "rgba(16,185,129,0.14)", border: "1px solid rgba(16,185,129,0.3)", color: "#6ee7b7", padding: "10px 14px", borderRadius: 12, fontSize: 13, fontWeight: 600, display: "flex", justifyContent: "space-between" }}>
          <span>{toast}</span>
          <button type="button" className="btn btn-ghost" style={{ padding: "0 6px" }} onClick={() => setToast("")}>Dismiss</button>
        </div>
      )}

      {error && (
        <div style={{ background: "rgba(244,63,94,0.16)", color: "#fda4af", padding: 12, borderRadius: 12, fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Team Health KPIs */}
      <div className="grid-4">
        <div className="kpi-tile">
          <div>
            <div className="kpi-label">Tasks Done</div>
            <div className="kpi-value" style={{ marginTop: 4 }}>{kpis.tasks_done ?? 0}</div>
          </div>
          <div className="kpi-icon" style={{ background: "rgba(244,63,94,0.16)", color: "#fda4af" }}>
            <CheckCircle2 size={20} />
          </div>
        </div>
        <div className="kpi-tile">
          <div>
            <div className="kpi-label">DSR Compliance</div>
            <div className="kpi-value" style={{ marginTop: 4 }}>{kpis.dsr_compliance_pct ?? 0}%</div>
          </div>
          <div className="kpi-icon" style={{ background: "rgba(16,185,129,0.16)", color: "#6ee7b7" }}>
            <TrendingUp size={20} />
          </div>
        </div>
        <div className="kpi-tile">
          <div>
            <div className="kpi-label">Active Blockers</div>
            <div className="kpi-value" style={{ marginTop: 4 }}>{kpis.active_blockers ?? 0}</div>
          </div>
          <div className="kpi-icon" style={{ background: "rgba(245,158,11,0.16)", color: "#fcd34d" }}>
            <BellRing size={20} />
          </div>
        </div>
        <div className="kpi-tile">
          <div>
            <div className="kpi-label">Pending Approvals</div>
            <div className="kpi-value" style={{ marginTop: 4 }}>{kpis.pending_approvals ?? 0}</div>
          </div>
          <div className="kpi-icon" style={{ background: "rgba(99,102,241,0.18)", color: "#a5b4fc" }}>
            <Users size={20} />
          </div>
        </div>
      </div>

      {/* Teammate Folder Grid (presence, capacity, progress ring, status pill) */}
      <div className="grid-3">
        {(data?.teammates || []).map((t) => {
          const isPending = t.onboarding_status !== "active";
          return (
            <div
              key={`${t.tester_id}-${t.project_id}`}
              className="card card-interactive"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
                borderColor: isPending ? "#fcd34d" : "var(--border-subtle)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      background: isPending ? "rgba(245,158,11,0.18)" : "rgba(99,102,241,0.20)",
                      color: isPending ? "#fcd34d" : "#a5b4fc",
                      fontWeight: 800,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      position: "relative",
                    }}
                  >
                    {t.name?.[0] || "T"}
                    <span
                      title={`Presence: ${t.presence_status}`}
                      style={{
                        position: "absolute",
                        bottom: -2,
                        right: -2,
                        width: 11,
                        height: 11,
                        borderRadius: "50%",
                        border: "2px solid #fff",
                        background: t.presence_status === "available" ? "#10b981" : "#f59e0b",
                      }}
                    />
                  </div>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 15 }}>{t.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{t.project_name} ({t.project_code})</div>
                  </div>
                </div>
                <MiniProgressRing pct={t.career_progress_pct || 0} />
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <span className={statusBadgeClass(t.status_badge)}>{t.status_badge}</span>
                <span style={{ color: "var(--text-muted)" }}>
                  Capacity <strong>{t.allocation_pct}%</strong> · Tasks <strong>{t.weekly_tasks_submitted}/{t.weekly_tasks_total}</strong>
                </span>
              </div>

              <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                {isPending ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => setOnboardModal({ testerId: t.tester_id, projectId: t.project_id })}
                  >
                    <UserPlus size={14} /> Onboard Tester
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => openFolder(t, "progress")}
                    >
                      <FolderOpen size={14} /> Open Folder
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => openFolder(t, "ask")}
                    >
                      <MessageSquare size={14} /> Ask
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Inside Teammate Folder: Progress Tab + Ask MOiE Chat Tab */}
      {selectedFolder && (
        <div className="card card-blue" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card-header" style={{ marginBottom: 0, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Users size={18} color="#2563eb" />
              <h3 className="card-title">{selectedFolder.name}'s Folder ({selectedFolder.project_code})</h3>
              <span className="badge badge-green">Career Data Only</span>
            </div>

            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <div className="space-switcher">
                <button
                  type="button"
                  className={`space-pill ${folderTab === "progress" ? "active" : ""}`}
                  onClick={() => setFolderTab("progress")}
                >
                  <TrendingUp size={13} /> Progress
                </button>
                <button
                  type="button"
                  className={`space-pill ${folderTab === "ask" ? "active" : ""}`}
                  onClick={() => setFolderTab("ask")}
                >
                  <MessageSquare size={13} /> Ask MOiE Chat
                </button>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setOnboardModal({ testerId: selectedFolder.tester_id, projectId: selectedFolder.project_id })}
              >
                Edit Baseline
              </button>
              <button
                type="button"
                className="btn btn-emerald"
                onClick={() =>
                  setFeedbackModal({
                    testerId: selectedFolder.tester_id,
                    testerName: selectedFolder.name,
                    projectId: selectedFolder.project_id,
                  })
                }
              >
                15-Day Pulse
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setSelectedFolder(null)}>
                Close
              </button>
            </div>
          </div>

          {folderTab === "ask" ? (
            <MentoringChat
              scope="lead_team_query"
              subjectUserId={selectedFolder.tester_id}
              subjectName={selectedFolder.name}
              coeProjectId={selectedFolder.project_id}
              compact={true}
            />
          ) : !folderProgress ? (
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Loading career progress digest...</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Weekly Digest + Next-Allocation Suggestion */}
              <div className="grid-2">
                <div style={{ background: "#16161f", padding: 14, borderRadius: 12, border: "1px solid var(--border-subtle)" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#a5b4fc", marginBottom: 4 }}>
                    Weekly Career Digest
                  </div>
                  <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "#e4e4e7" }}>
                    {folderProgress.weekly_digest?.career_summary || "Baseline initialized."}
                  </p>
                </div>
                <div style={{ background: "rgba(16,185,129,0.10)", padding: 14, borderRadius: 12, border: "1px solid rgba(16,185,129,0.28)" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#6ee7b7", marginBottom: 4, display: "flex", alignItems: "center", gap: 5 }}>
                    <Sparkles size={13} /> Next-Allocation Suggestion
                  </div>
                  <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "#e4e4e7" }}>{nextAllocationSuggestion}</p>
                </div>
              </div>

              {/* Completion Trend Chart + Before/After Skill Growth Radar */}
              <div className="grid-2">
                <div style={{ border: "1px solid var(--border-subtle)", borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Completion Trend</div>
                  <div style={{ width: "100%", height: 210 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={completionTrend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#a1a1aa" }} />
                        <YAxis tick={{ fontSize: 11, fill: "#a1a1aa" }} />
                        <Tooltip contentStyle={DARK_TOOLTIP} />
                        <Legend />
                        <Bar dataKey="tasks" name="Tasks" fill="#4f46e5" radius={[5, 5, 0, 0]} />
                        <Bar dataKey="dsrs" name="DSRs" fill="#10b981" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {radarComparison.length > 0 && (
                  <div style={{ border: "1px solid var(--border-subtle)", borderRadius: 12, padding: 12 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                      Skill Growth &amp; Gaps (Before vs. Current)
                    </div>
                    <div style={{ width: "100%", height: 210 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <RadarChart data={radarComparison}>
                          <PolarGrid stroke="rgba(255,255,255,0.12)" />
                          <PolarAngleAxis dataKey="skill" tick={{ fontSize: 10, fill: "#a1a1aa" }} />
                          <PolarRadiusAxis domain={[0, 5]} tickCount={6} tick={{ fontSize: 9 }} />
                          <Radar name="Baseline" dataKey="Baseline" stroke="#94a3b8" fill="#94a3b8" fillOpacity={0.2} />
                          <Radar name="Current" dataKey="Current" stroke="#4f46e5" fill="#4f46e5" fillOpacity={0.35} />
                          <Legend />
                          <Tooltip contentStyle={DARK_TOOLTIP} />
                        </RadarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>

              {/* Blockers + iTransform Progress */}
              <div className="grid-2">
                <div style={{ background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.28)", borderRadius: 12, padding: 13 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#fcd34d", marginBottom: 6 }}>
                    Blockers &amp; Improvement Areas
                  </div>
                  {(folderProgress.weekly_digest?.improvement_areas || ["No active blockers reported."]).map((area, i) => (
                    <div key={i} style={{ fontSize: 12, marginBottom: 4 }}>• {area}</div>
                  ))}
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 10, display: "flex", alignItems: "center", gap: 5 }}>
                    <CheckCircle2 size={13} color="#10b981" />
                    Next 15-Day Pulse Due: <strong>{folderProgress.onboarding_profile?.next_feedback_due_date || "Scheduled"}</strong>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>iTransform Progress</div>
                  {(folderProgress.itransform_enrollments || []).map((enr) => (
                    <ITransformCourseCard
                      key={enr.id}
                      course={enr}
                      isLeadView={true}
                      onUpdated={() => openFolder(selectedFolder, "progress")}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {onboardModal && (
        <OnboardingModal
          testerId={onboardModal.testerId}
          projectId={onboardModal.projectId}
          onClose={() => setOnboardModal(null)}
          onSubmitted={(res) => {
            setToast(
              `Career Agent unlocked! Generated ${res?.initialization?.top_tracks?.length || 3} skill tracks & ${
                res?.initialization?.recommended_courses?.length || 3
              } iTransform courses.`
            );
            loadOverview();
            if (selectedFolder && selectedFolder.tester_id === onboardModal.testerId) {
              openFolder(selectedFolder, folderTab);
            }
          }}
        />
      )}

      {feedbackModal && (
        <Feedback15DayModal
          testerId={feedbackModal.testerId}
          testerName={feedbackModal.testerName}
          projectId={feedbackModal.projectId}
          onClose={() => setFeedbackModal(null)}
          onSubmitted={(res) => {
            setToast(`15-Day Cycle #${res.cycle_number} saved! Next pulse due ${res.next_feedback_due_date}.`);
            loadOverview();
            if (selectedFolder && selectedFolder.tester_id === feedbackModal.testerId) {
              openFolder(selectedFolder, "progress");
            }
          }}
        />
      )}
    </div>
  );
}
