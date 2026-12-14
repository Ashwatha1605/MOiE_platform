import React, { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, FileText, Loader2, Lock, Printer, Sparkles, TrendingUp, X } from "lucide-react";
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { api } from "../api/client";

function DeltaBadge({ before, after, suffix = "" }) {
  const diff = (after ?? 0) - (before ?? 0);
  if (diff > 0) {
    return (
      <span className="badge badge-green">
        <ArrowUp size={11} /> +{diff}{suffix}
      </span>
    );
  }
  if (diff < 0) {
    return (
      <span className="badge badge-red">
        <ArrowDown size={11} /> {diff}{suffix}
      </span>
    );
  }
  return (
    <span className="badge badge-slate">
      <ArrowRight size={11} /> Same
    </span>
  );
}

export default function Feedback15DayModal({ testerId, testerName, projectId, onClose, onSubmitted }) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [before, setBefore] = useState(null);
  const [form, setForm] = useState(null);
  const [latestAudit, setLatestAudit] = useState(null);
  const [currentCycleNum, setCurrentCycleNum] = useState(1);
  const [auditReportReady, setAuditReportReady] = useState(false);
  const [generatingAudit, setGeneratingAudit] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [res, auditRes] = await Promise.all([
          api.get15DayFeedback(testerId, projectId),
          api.listTeammateAuditReports(testerId, projectId).catch(() => null),
        ]);
        if (!active) return;
        setBefore(res.previous_scores);
        setCurrentCycleNum(res.current_cycle_number || 1);
        setAuditReportReady(Boolean(res.audit_report_ready));
        setLatestAudit(auditRes?.latest || null);
        setForm({
          ...res.previous_scores,
          technical_skills_json: { ...(res.previous_scores?.technical_skills_json || {}) },
          growth_focus_tags: res.growth_focus_tags || [],
          improvement_notes: "",
          next_15d_focus: "",
        });
      } catch (err) {
        if (active) setError(err.message || "Failed to load 15-day feedback prefill");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [testerId, projectId]);

  const handleGenerateRequiredAudit = async () => {
    setGeneratingAudit(true);
    setError("");
    try {
      const forceNew = Boolean(latestAudit && latestAudit.cycle_number < currentCycleNum);
      const generated = await api.generateTeammateAuditReport(testerId, projectId, forceNew);
      setLatestAudit(generated);
      setAuditReportReady(true);
    } catch (err) {
      setError(err.message || "Could not generate 15-day audit report");
    } finally {
      setGeneratingAudit(false);
    }
  };

  const handleOpenAuditDoc = async () => {
    if (!latestAudit) return;
    try {
      const htmlStr = await api.fetchTeammateAuditDocumentHtml(testerId, latestAudit.id);
      const win = window.open("", "_blank");
      if (win) {
        win.document.open();
        win.document.write(htmlStr);
        win.document.close();
      }
    } catch {
      // ignore
    }
  };

  const radarData = useMemo(() => {
    if (!before || !form) return [];
    const skills = Object.keys({
      ...(before.technical_skills_json || {}),
      ...(form.technical_skills_json || {}),
    });
    return skills.map((skill) => ({
      skill,
      Before: before.technical_skills_json?.[skill] ?? 2,
      After: form.technical_skills_json?.[skill] ?? 2,
    }));
  }, [before, form]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await api.submit15DayFeedback(testerId, form, projectId);
      if (onSubmitted) onSubmitted(res);
      onClose();
    } catch (err) {
      setError(err.message || "Could not submit 15-day feedback");
    } finally {
      setSubmitting(false);
    }
  };

  const scalarMetrics = [
    { key: "productivity_baseline_pct", label: "Current Productivity", min: 0, max: 100, suffix: "%" },
    { key: "productivity_target_pct", label: "Target Productivity", min: 0, max: 100, suffix: "%" },
    { key: "domain_knowledge_pct", label: "Domain Mastery", min: 0, max: 100, suffix: "%" },
    { key: "proactiveness_score", label: "Proactiveness", min: 1, max: 5, suffix: "" },
    { key: "communication_score", label: "Communication", min: 1, max: 5, suffix: "" },
    { key: "team_bonding_score", label: "Team Bonding", min: 1, max: 5, suffix: "" },
    { key: "bug_quality_score", label: "Bug Quality & Depth", min: 1, max: 5, suffix: "" },
    { key: "time_reliability_score", label: "Time Reliability", min: 1, max: 5, suffix: "" },
    { key: "adaptability_score", label: "Adaptability", min: 1, max: 5, suffix: "" },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-sheet" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <TrendingUp size={19} color="#34d399" />
              <span style={{ fontSize: 18, fontWeight: 800 }}>
                15-Day Pulse Check-In — {testerName}
              </span>
            </div>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "rgba(255,255,255,0.74)" }}>
              Pre-filled with prior cycle scores. Adjust only what changed — live ↑ / → / ↓ deltas &amp; Before/After radar update automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "rgba(255,255,255,0.12)",
              border: "none",
              color: "#fff",
              width: 36,
              height: 36,
              borderRadius: 10,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {loading || !form ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              Loading previous cycle baseline...
            </div>
          ) : (
            <>
              {error && (
                <div style={{ background: "rgba(244,63,94,0.16)", color: "#fda4af", padding: 12, borderRadius: 12, fontSize: 13 }}>
                  {error}
                </div>
              )}

              {/* Step 1 Gate: 15-Day Audit Report Required Before Submitting Feedback */}
              {!auditReportReady ? (
                <div
                  className="dim-card"
                  style={{
                    background: "rgba(245,158,11,0.12)",
                    borderColor: "rgba(251,191,36,0.42)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Lock size={15} color="#fcd34d" />
                      <span style={{ fontWeight: 700, fontSize: 13.5, color: "#fef3c7" }}>
                        Step 1 Required: Generate Cycle #{currentCycleNum} 15-Day Audit Report First
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ fontSize: 12, padding: "6px 12px" }}
                      disabled={generatingAudit}
                      onClick={handleGenerateRequiredAudit}
                    >
                      {generatingAudit ? <Loader2 size={13} className="spin" /> : <FileText size={13} />}
                      {generatingAudit ? "Generating Audit..." : `Generate Cycle #${currentCycleNum} Audit Report`}
                    </button>
                  </div>
                  <div style={{ fontSize: 12.5, color: "rgba(254,243,199,0.85)", lineHeight: 1.55 }}>
                    Leads must review the 15-Day AI Mentoring Audit Report (showing what improved ↑ and decreased ↓) before submitting 15-day feedback. Generate it above to unlock submission.
                  </div>
                </div>
              ) : latestAudit && (
                <div
                  className="dim-card"
                  style={{
                    background: "rgba(99,102,241,0.10)",
                    borderColor: "rgba(129,140,248,0.34)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <FileText size={15} color="#a5b4fc" />
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                        15-Day Audit Ready (Cycle #{latestAudit.cycle_number} · {latestAudit.reporting_period})
                      </span>
                      <span className="badge badge-indigo">{latestAudit.overall_assessment}</span>
                      {latestAudit.comparison?.has_previous && (
                        <>
                          <span className="badge badge-green">↑ {latestAudit.improved_count} Improved</span>
                          <span className="badge badge-red">↓ {latestAudit.decreased_count} Decreased</span>
                        </>
                      )}
                    </div>
                    <button type="button" className="btn btn-secondary" style={{ fontSize: 12, padding: "5px 10px" }} onClick={handleOpenAuditDoc}>
                      <Printer size={13} /> Open Full Audit Document
                    </button>
                  </div>
                  <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.82)", lineHeight: 1.55 }}>
                    {latestAudit.comparison?.summary_line || latestAudit.report?.section_j?.commentary}
                  </div>
                </div>
              )}

              {/* Before vs After Radar Overlay */}
              <div className="dim-card">
                <div className="dim-header">
                  <div className="dim-title">Before vs. After Skill Radar Overlay</div>
                  <span className="badge badge-indigo">Live Delta Preview</span>
                </div>
                <div className="grid-2" style={{ alignItems: "center" }}>
                  <div style={{ width: "100%", height: 250 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart data={radarData}>
                        <PolarGrid stroke="rgba(255,255,255,0.12)" />
                        <PolarAngleAxis dataKey="skill" tick={{ fontSize: 11, fill: "#a1a1aa" }} />
                        <PolarRadiusAxis domain={[0, 5]} tickCount={6} tick={{ fontSize: 10 }} />
                        <Radar name="Before" dataKey="Before" stroke="#94a3b8" fill="#94a3b8" fillOpacity={0.2} />
                        <Radar name="After" dataKey="After" stroke="#10b981" fill="#10b981" fillOpacity={0.35} />
                        <Legend />
                        <Tooltip />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {Object.entries(form.technical_skills_json).map(([skill, val]) => (
                      <div
                        key={skill}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          padding: "7px 10px",
                          background: "#191923",
                          borderRadius: 10,
                        }}
                      >
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{skill}</span>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <DeltaBadge
                            before={before.technical_skills_json?.[skill]}
                            after={val}
                          />
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  technical_skills_json: {
                                    ...prev.technical_skills_json,
                                    [skill]: n,
                                  },
                                }))
                              }
                              style={{
                                width: 25,
                                height: 25,
                                borderRadius: 7,
                                border: "none",
                                cursor: "pointer",
                                fontWeight: 700,
                                fontSize: 11,
                                background: n <= val ? "#10b981" : "#272733",
                                color: n <= val ? "#fff" : "#a1a1aa",
                              }}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Scalar Delta Controls */}
              <div className="grid-3">
                {scalarMetrics.map((m) => (
                  <div key={m.key} className="dim-card" style={{ padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{m.label}</span>
                      <DeltaBadge before={before[m.key]} after={form[m.key]} suffix={m.suffix} />
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <input
                        type="range"
                        min={m.min}
                        max={m.max}
                        value={form[m.key]}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, [m.key]: Number(e.target.value) }))
                        }
                        style={{ flex: 1 }}
                      />
                      <strong style={{ fontSize: 14, minWidth: 40, textAlign: "right" }}>
                        {form[m.key]}{m.suffix}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>

              {/* Qualitative 2-Minute Delta Notes */}
              <div className="grid-2">
                <div className="dim-card">
                  <label style={{ fontSize: 13, fontWeight: 700 }}>
                    What improved in the last 15 days?
                  </label>
                  <textarea
                    rows={3}
                    className="input-field"
                    placeholder="e.g., Authored clean Playwright fixtures and cut regression turnaround..."
                    value={form.improvement_notes}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, improvement_notes: e.target.value }))
                    }
                  />
                </div>
                <div className="dim-card">
                  <label style={{ fontSize: 13, fontWeight: 700 }}>
                    Focus for the next 15 days?
                  </label>
                  <textarea
                    rows={3}
                    className="input-field"
                    placeholder="e.g., Lead negative API security test matrix and pair with Kiran..."
                    value={form.next_15d_focus}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, next_15d_focus: e.target.value }))
                    }
                  />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Recalibrates MOiE Career Mentor, refreshes iTransform picks, and queues the next 15-day reminder.
          </span>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-emerald"
              disabled={loading || submitting || !auditReportReady}
              title={!auditReportReady ? `Generate Cycle #${currentCycleNum} 15-Day Audit Report first` : undefined}
            >
              {!auditReportReady ? <Lock size={14} /> : <Sparkles size={15} />}
              {submitting ? "Recalibrating..." : !auditReportReady ? "Generate Audit Report First" : "Submit Delta & Recalibrate"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
