import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { api } from "../api/client";
import OnboardingModal from "../components/OnboardingModal";

function statusBadgeClass(badge) {
  if (badge === "Pending Onboarding") return "badge badge-amber";
  if (badge === "Blocked") return "badge badge-red";
  if (badge === "15-Day Feedback Due") return "badge badge-indigo";
  return "badge badge-green";
}

export default function LeadTeamsOverview({ initialOnboardTesterId, onClearInitialOnboard }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [modalTarget, setModalTarget] = useState(null);
  const [selectedFolder, setSelectedFolder] = useState(null);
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
    if (initialOnboardTesterId && data?.teammates?.length) {
      const match = data.teammates.find((t) => t.tester_id === initialOnboardTesterId);
      if (match) {
        setModalTarget({ testerId: match.tester_id, projectId: match.project_id });
        if (onClearInitialOnboard) onClearInitialOnboard();
      }
    }
  }, [initialOnboardTesterId, data]);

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

  const openFolder = async (teammate) => {
    setSelectedFolder(teammate);
    setFolderProgress(null);
    try {
      const res = await api.getTeammateProgress(teammate.tester_id, teammate.project_id);
      setFolderProgress(res);
    } catch (err) {
      setError(err.message || "Could not load teammate career progress");
    }
  };

  if (loading && !data) {
    return <div className="card">Loading auto-populated COE Hub Teams folders...</div>;
  }

  const banner = data?.onboarding_banner || { onboarded: 0, total: 0, pending: 0, feedback_due: 0 };
  const bannerPct = banner.total > 0 ? Math.round((banner.onboarded / banner.total) * 100) : 0;
  const kpis = data?.team_kpis || {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Onboarding Progress Banner */}
      <div className="hero-banner">
        <div className="hero-top">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span className="badge badge-indigo">Lead Teams Workspace</span>
              <span className="badge badge-green">
                <ShieldCheck size={12} /> Career Telemetry Only · Personal Isolated
              </span>
            </div>
            <h1 className="hero-title">
              Team Onboarding Progress: {banner.onboarded} / {banner.total} Teammates Active
            </h1>
            <p className="hero-subtitle">
              Teammates auto-sync from COE Hub into <code>pending_onboarding</code>. Complete their
              13-dimension visual baseline to unlock each tester's Career Mentoring Agent.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-emerald"
            onClick={handleSyncRoster}
            disabled={syncing}
          >
            <RefreshCw size={15} />
            {syncing ? "Syncing..." : "Sync COE Hub Roster"}
          </button>
        </div>

        <div style={{ marginTop: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 6 }}>
            <span>Onboarding Completion</span>
            <strong>{bannerPct}% ({banner.pending} pending)</strong>
          </div>
          <div className="progress-bar-bg">
            <div className="progress-bar-fill" style={{ width: `${bannerPct}%` }} />
          </div>
        </div>
      </div>

      {toast && (
        <div
          style={{
            background: "#ecfdf5",
            border: "1px solid #a7f3d0",
            color: "#065f46",
            padding: "11px 16px",
            borderRadius: 12,
            fontSize: 13,
            fontWeight: 600,
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <span>{toast}</span>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: "0 6px" }}
            onClick={() => setToast("")}
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div style={{ background: "#fee2e2", color: "#991b1b", padding: 12, borderRadius: 12, fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Team KPI Strip */}
      <div className="grid-4">
        <div className="card card-coral">
          <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>Weekly Tasks Submitted</div>
          <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{kpis.tasks_done ?? 0}</div>
        </div>
        <div className="card card-mint">
          <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>DSR Compliance</div>
          <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{kpis.dsr_compliance_pct ?? 0}%</div>
        </div>
        <div className="card card-yellow">
          <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>Active Blockers</div>
          <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{kpis.active_blockers ?? 0}</div>
        </div>
        <div className="card card-blue">
          <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>Pending Approvals</div>
          <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>{kpis.pending_approvals ?? 0}</div>
        </div>
      </div>

      {/* Teammate Folder Grid */}
      <div className="grid-3">
        {(data?.teammates || []).map((t) => {
          const isPending = t.onboarding_status !== "active";
          return (
            <div
              key={`${t.tester_id}-${t.project_id}`}
              className="card"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 14,
                borderColor: isPending ? "#fcd34d" : "var(--border-subtle)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                  <div
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 13,
                      background: isPending ? "#fef3c7" : "#eef2ff",
                      color: isPending ? "#b45309" : "#4f46e5",
                      fontWeight: 800,
                      fontSize: 16,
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
                    <div style={{ fontWeight: 800, fontSize: 16 }}>{t.name}</div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      {t.project_name} ({t.project_code})
                    </div>
                  </div>
                </div>
                <span className={statusBadgeClass(t.status_badge)}>{t.status_badge}</span>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: 8,
                  padding: "10px 12px",
                  borderRadius: 12,
                  background: "#f8fafc",
                  fontSize: 12,
                }}
              >
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Tasks</div>
                  <strong>
                    {t.weekly_tasks_submitted}/{t.weekly_tasks_total}
                  </strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>DSR Streak</div>
                  <strong>{t.dsr_streak_days}d</strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Load</div>
                  <strong>{t.allocation_pct}%</strong>
                </div>
              </div>

              {t.growth_focus_tags?.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {t.growth_focus_tags.map((tag) => (
                    <span key={tag} className="badge badge-indigo">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                {isPending ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    onClick={() =>
                      setModalTarget({ testerId: t.tester_id, projectId: t.project_id })
                    }
                  >
                    <UserPlus size={15} /> Onboard Tester (13 Dimensions)
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => openFolder(t)}
                    >
                      <FolderOpen size={15} /> Open Folder
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        setModalTarget({ testerId: t.tester_id, projectId: t.project_id })
                      }
                    >
                      Edit Baseline
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Teammate Folder Preview Drawer (Career Progress — Zero Personal Data) */}
      {selectedFolder && (
        <div className="card card-blue">
          <div className="card-header">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Users size={18} color="#2563eb" />
              <h3 className="card-title">
                {selectedFolder.name}'s Career Progress Folder ({selectedFolder.project_code})
              </h3>
              <span className="badge badge-green">Career Scope Only</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSelectedFolder(null)}
            >
              Close Folder
            </button>
          </div>
          {!folderProgress ? (
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Loading career progress digest...</div>
          ) : (
            <div className="grid-2">
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ background: "#f8fafc", padding: 14, borderRadius: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#4f46e5", marginBottom: 4 }}>
                    Weekly AI Career Summary
                  </div>
                  <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>
                    {folderProgress.weekly_digest?.career_summary ||
                      "Baseline initialized. Weekly career accomplishments will summarize here."}
                  </p>
                </div>

                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Top Career Skill Tracks</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {(folderProgress.career_tracks || []).map((tr) => (
                      <div
                        key={tr.id}
                        style={{
                          padding: "10px 12px",
                          borderRadius: 10,
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 600 }}>
                          <span>{tr.track_name}</span>
                          <span>{tr.progress_pct}% · {tr.xp_points} XP</span>
                        </div>
                        <div className="progress-bar-bg" style={{ marginTop: 6 }}>
                          <div className="progress-bar-fill" style={{ width: `${tr.progress_pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                    Assigned iTransform Courses
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {(folderProgress.itransform_enrollments || []).map((enr) => (
                      <div
                        key={enr.id}
                        style={{
                          padding: "10px 12px",
                          borderRadius: 10,
                          border: "1px solid var(--border-subtle)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{enr.title}</div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            {enr.course_type} · {enr.level} · {enr.lessons_completed}/{enr.total_lessons} lessons
                          </div>
                        </div>
                        <span className="badge badge-indigo">{enr.progress_pct}%</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 6 }}>
                  <CheckCircle2 size={14} color="#10b981" />
                  <span>
                    Next 15-Day Check-In Due:{" "}
                    <strong>{folderProgress.onboarding_profile?.next_feedback_due_date || "Scheduled"}</strong>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 13-Dimension Multi-Visual Onboarding Modal */}
      {modalTarget && (
        <OnboardingModal
          testerId={modalTarget.testerId}
          projectId={modalTarget.projectId}
          onClose={() => setModalTarget(null)}
          onSubmitted={(res) => {
            setToast(
              `Career Agent unlocked! Generated ${res?.initialization?.top_tracks?.length || 3} skill tracks & ${
                res?.initialization?.recommended_courses?.length || 3
              } iTransform recommendations.`
            );
            loadOverview();
          }}
        />
      )}
    </div>
  );
}
