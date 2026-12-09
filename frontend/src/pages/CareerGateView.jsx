import React, { useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { api } from "../api/client";

export default function CareerGateView({ user, onSwitchPersonal }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const handleLaunchCourse = async (enrollmentId) => {
    try {
      const res = await api.launchCourse(enrollmentId);
      if (res?.launch_url) {
        window.open(res.launch_url, "_blank", "noopener,noreferrer");
      }
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return <div className="card">Loading your Career Mentoring workspace...</div>;
  }

  if (error) {
    return <div className="card" style={{ color: "#b91c1c" }}>{error}</div>;
  }

  // Gated Onboarding State (Tester waiting for Lead's 13-dimension onboarding submission)
  if (data?.locked) {
    return (
      <div className="hero-banner" style={{ textAlign: "center", padding: "54px 32px" }}>
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: 20,
            background: "rgba(255,255,255,0.12)",
            margin: "0 auto 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Clock size={30} color="#fbbf24" />
        </div>
        <span className="badge badge-amber" style={{ marginBottom: 12 }}>
          Status: Awaiting Lead Onboarding
        </span>
        <h1 className="hero-title" style={{ marginTop: 8 }}>
          Your Project Lead is setting up your Career Mentoring baseline
        </h1>
        <p className="hero-subtitle" style={{ maxWidth: 560, margin: "10px auto 24px", lineHeight: 1.6 }}>
          {data.message} Once submitted, your Top 3 Growth Tracks, auto-ticking COE Hub dashboard,
          and tailored iTransform courses will unlock automatically.
        </p>
        <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-emerald" onClick={onSwitchPersonal}>
            <Lock size={15} /> Open My Private Personal Tab
          </button>
          <button type="button" className="btn btn-secondary" onClick={load}>
            Check Again
          </button>
        </div>
      </div>
    );
  }

  const tracks = data?.top_tracks || [];
  const courses = data?.itransform_courses || [];
  const tasks = data?.coe_telemetry?.tasks?.items || [];
  const rank = data?.skill_rank || { xp_points: 0, level: 1, badges: [] };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Dark Hero Banner + Top 3 Progress Track Cards */}
      <div className="hero-banner">
        <div className="hero-top">
          <div>
            <span className="badge badge-green">
              <Sparkles size={12} /> Career Agent Active
            </span>
            <h1 className="hero-title" style={{ marginTop: 8 }}>
              Welcome back, {user?.name}
            </h1>
            <p className="hero-subtitle">
              Synced automatically from COE Hub · Zero duplicate work entry required.
            </p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.7)" }}>Skill Rank</div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>
              Level {rank.level} · {rank.xp_points} XP
            </div>
          </div>
        </div>

        <div className="track-grid">
          {tracks.map((tr) => (
            <div key={tr.id} className="hero-track-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{tr.track_name}</span>
                <span className="badge badge-indigo">{tr.level_label}</span>
              </div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)" }}>
                Progress: <strong>{tr.progress_pct}%</strong> · {tr.lessons_done}/{tr.lessons_total} lessons
              </div>
              <div className="progress-bar-bg">
                <div className="progress-bar-fill" style={{ width: `${tr.progress_pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Auto-ticking COE Hub Submissions + iTransform Recommendations */}
      <div className="grid-2">
        <div className="card card-blue">
          <div className="card-header">
            <h3 className="card-title">Upcoming Submissions (Auto-Synced from COE Hub)</h3>
            <span className="badge badge-slate">Read-only Sync</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {tasks.map((item) => {
              const done = item.status === "submitted";
              return (
                <div
                  key={item.assignment_id}
                  style={{
                    padding: "11px 13px",
                    borderRadius: 12,
                    background: done ? "#ecfdf5" : "#f8fafc",
                    border: "1px solid var(--border-subtle)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <CheckCircle2 size={18} color={done ? "#10b981" : "#cbd5e1"} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{item.change_summary}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {item.task_type} · {item.growth_note}
                      </div>
                    </div>
                  </div>
                  <span className={done ? "badge badge-green" : "badge badge-amber"}>
                    {item.status}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card card-yellow">
          <div className="card-header">
            <h3 className="card-title">Recommended iTransform Courses</h3>
            <span className="badge badge-indigo">Matched to Gaps</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {courses.map((c) => (
              <div
                key={c.id}
                style={{
                  padding: "12px 14px",
                  borderRadius: 12,
                  border: "1px solid var(--border-subtle)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{c.title}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                    {c.course_type} · {c.level} · {c.progress_pct}% ({c.lessons_completed}/{c.total_lessons})
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: "7px 12px", fontSize: 12 }}
                  onClick={() => handleLaunchCourse(c.id)}
                >
                  Launch <ExternalLink size={13} />
                </button>
              </div>
            ))}
          </div>
          {rank.badges?.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
              {rank.badges.map((b) => (
                <span key={b} className="badge badge-amber">
                  <Award size={12} /> {b}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Onboarding Baseline Snapshot */}
      {data?.onboarding_profile && (
        <div className="card card-mint">
          <div className="card-header">
            <h3 className="card-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <TrendingUp size={17} color="#10b981" /> Your Active Growth Baseline
            </h3>
            <span className="badge badge-green">
              Next 15-Day Check-In: {data.onboarding_profile.next_feedback_due_date || "Scheduled"}
            </span>
          </div>
          <div className="grid-4">
            <div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Productivity Target</div>
              <strong>
                {data.onboarding_profile.productivity_baseline_pct}% →{" "}
                {data.onboarding_profile.productivity_target_pct}%
              </strong>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Experience Tier</div>
              <strong style={{ textTransform: "capitalize" }}>
                {data.onboarding_profile.experience_tier}
              </strong>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Domain Mastery</div>
              <strong>{data.onboarding_profile.domain_knowledge_pct}%</strong>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>30–60d Focus</div>
              <strong>{(data.onboarding_profile.growth_focus_tags || []).join(", ")}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
