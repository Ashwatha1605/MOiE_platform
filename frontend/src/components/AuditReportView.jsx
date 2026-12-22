import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ClipboardList,
  Download,
  FileText,
  Loader2,
  Minus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { api } from "../api/client";
import { Empty, Loading, Notice, Panel, PanelHead, Tag } from "../ui/Panel";

function assessmentTone(label = "") {
  const low = label.toLowerCase();
  if (low.includes("strong")) return "emerald";
  if (low.includes("attention")) return "rose";
  if (low.includes("insufficient")) return "slate";
  return "cyan";
}

function DeltaTag({ direction, label }) {
  if (direction === "up") {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 3,
          padding: "2px 8px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 700,
          background: "rgba(16,185,129,0.18)",
          border: "1px solid rgba(16,185,129,0.36)",
          color: "#6ee7b7",
          whiteSpace: "nowrap",
        }}
      >
        <ArrowUpRight size={12} /> {label}
      </span>
    );
  }
  if (direction === "down") {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 3,
          padding: "2px 8px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 700,
          background: "rgba(244,63,94,0.18)",
          border: "1px solid rgba(244,63,94,0.36)",
          color: "#fda4af",
          whiteSpace: "nowrap",
        }}
      >
        <ArrowDownRight size={12} /> {label}
      </span>
    );
  }
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 3,
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        background: "rgba(148,163,184,0.14)",
        border: "1px solid rgba(148,163,184,0.28)",
        color: "#cbd5e1",
        whiteSpace: "nowrap",
      }}
    >
      <Minus size={11} /> {label}
    </span>
  );
}

function AuditTable({ columns, rows }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: 12.5,
          lineHeight: 1.5,
        }}
      >
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c}
                style={{
                  textAlign: "left",
                  padding: "9px 10px",
                  borderBottom: "1px solid rgba(255,255,255,0.12)",
                  color: "var(--ink-2, #a1a1aa)",
                  fontSize: 11,
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  fontWeight: 700,
                }}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, rIdx) => (
            <tr key={rIdx} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              {cells.map((cell, cIdx) => (
                <td
                  key={cIdx}
                  style={{
                    padding: "9px 10px",
                    verticalAlign: "top",
                    color: cIdx === 0 ? "var(--ink-1, #f8fafc)" : "var(--ink-2, #d4d4d8)",
                    fontWeight: cIdx === 0 ? 600 : 400,
                  }}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AuditReportView({ testerId, testerName, projectId, onOpenPulse }) {
  const [reports, setReports] = useState([]);
  const [active, setActive] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  const loadList = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.listTeammateAuditReports(testerId, projectId);
      setReports(res.reports || []);
      setActive(res.latest || null);
    } catch (err) {
      setError(err.message || "Could not load 15-day audit reports");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, [testerId, projectId]);

  const handleSelectCycle = async (reportId) => {
    if (!reportId || active?.id === reportId) return;
    setLoading(true);
    try {
      const full = await api.getTeammateAuditReport(testerId, reportId);
      setActive(full);
    } catch (err) {
      setError(err.message || "Failed to load selected audit cycle");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async (forceNewCycle = false) => {
    setGenerating(true);
    setError("");
    try {
      const full = await api.generateTeammateAuditReport(testerId, projectId, forceNewCycle);
      setActive(full);
      const list = await api.listTeammateAuditReports(testerId, projectId);
      setReports(list.reports || []);
    } catch (err) {
      setError(err.message || "Could not generate 15-day audit report");
    } finally {
      setGenerating(false);
    }
  };

  const handleOpenPrintable = async () => {
    if (!active) return;
    setExporting(true);
    try {
      const htmlStr = await api.fetchTeammateAuditDocumentHtml(testerId, active.id);
      const win = window.open("", "_blank");
      if (win) {
        win.document.open();
        win.document.write(htmlStr);
        win.document.close();
      }
    } catch (err) {
      setError(err.message || "Could not open printable document");
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadHtml = async () => {
    if (!active) return;
    setExporting(true);
    try {
      const htmlStr = await api.fetchTeammateAuditDocumentHtml(testerId, active.id);
      const blob = new Blob([htmlStr], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = (testerName || "teammate").replace(/[^a-z0-9]+/gi, "_");
      a.download = `MOiE_15Day_Audit_${safeName}_Cycle${active.cycle_number}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || "Could not download audit document");
    } finally {
      setExporting(false);
    }
  };

  if (loading && !active) {
    return <Loading label="Loading 15-day AI Mentoring Audit Report" />;
  }

  const rep = active?.report || null;
  const h = rep?.header || {};
  const comp = rep?.cycle_comparison || {};
  const s2 = rep?.section_2 || rep?.section_a || {};
  const s3 = rep?.section_3 || rep?.section_c || {};
  const s4 = rep?.section_4 || rep?.section_d || {};
  const s5 = rep?.section_5 || rep?.section_e || {};
  const s6 = rep?.section_6 || rep?.section_f || {};
  const s7 = rep?.section_7 || rep?.section_g || {};
  const s8 = rep?.section_8 || rep?.section_h || {};
  const s9 = rep?.section_9 || rep?.section_i || {};
  const s10 = rep?.section_10 || rep?.section_j || {};
  const ma = s10?.manager_attention || rep?.manager_attention || {};

  return (
    <div className="stack-lg">
      {error && <Notice kind="error">{error}</Notice>}

      {/* Top Action & Cycle Selector Bar */}
      <Panel tone="violet">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
            <Tag tone="violet" icon={FileText}>
              15-Day Auto-Audit
            </Tag>
            {reports.length > 0 && (
              <select
                className="input-field"
                style={{ width: "auto", minWidth: 240, padding: "6px 10px", fontSize: 12.5 }}
                value={active?.id || ""}
                onChange={(e) => handleSelectCycle(e.target.value)}
                aria-label="Select 15-day audit cycle"
              >
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>
                    Cycle #{r.cycle_number} · {r.reporting_period} ({r.overall_assessment})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="row-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={generating}
              onClick={() => handleGenerate(false)}
            >
              {generating ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              {active ? "Refresh Current Audit" : "Generate 15-Day Audit"}
            </button>
            {active && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={generating}
                onClick={() => handleGenerate(true)}
                title="Snapshot next 15-day cycle and compare what improved/decreased vs this cycle"
              >
                <Sparkles size={13} /> New Cycle & Compare
              </button>
            )}
            {active && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={exporting}
                  onClick={handleOpenPrintable}
                >
                  <Printer size={13} /> Print / PDF
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={exporting}
                  onClick={handleDownloadHtml}
                >
                  <Download size={13} /> Download Doc
                </button>
              </>
            )}
            {onOpenPulse && (
              <button type="button" className="btn btn-emerald btn-sm" onClick={onOpenPulse}>
                <ClipboardList size={13} /> Give 15-Day Feedback
              </button>
            )}
          </div>
        </div>
      </Panel>

      {!active || !rep ? (
        <Panel tone="slate">
          <Empty icon={FileText} title="No 15-Day Audit Report generated yet" tone="violet">
            MOiE auto-generates a standardized 15-Day AI Mentoring Audit Report (Sections 2–10 + Improved ↑ / Decreased ↓ comparison)
            when each 15-day cycle is due — or click <b>Generate 15-Day Audit</b> above to generate one right now.
          </Empty>
        </Panel>
      ) : (
        <>
          {/* Document Header */}
          <Panel hero tone={assessmentTone(h.overall_assessment)}>
            <div className="stack-sm" style={{ gap: 8 }}>
              <div className="row-wrap" style={{ gap: 8 }}>
                <Tag tone={assessmentTone(h.overall_assessment)}>{h.overall_assessment}</Tag>
                <Tag tone="slate">Cycle #{h.cycle_number}</Tag>
                <Tag tone="slate">{h.reporting_period}</Tag>
                <Tag tone="emerald" icon={ShieldCheck}>Career Data Only · Personal Excluded</Tag>
              </div>
              <h2 style={{ margin: "4px 0 0", fontSize: 21, fontWeight: 800 }}>{h.title}</h2>
              <div className="t-small">
                <b>Assigned Mentoring Agent:</b> {h.assigned_mentoring_agent || "MOiE Career Mentor"} ·{" "}
                <b>Project:</b> {h.project_name} ({h.project_code}) ·{" "}
                <b>Audit Date:</b> {h.audit_generation_date || active.period_end}
              </div>
              {h.evidence_coverage && (
                <div className="t-small" style={{ opacity: 0.85 }}>
                  <b>Evidence Coverage:</b> {h.evidence_coverage}
                </div>
              )}
            </div>
          </Panel>

          {/* 15-Day Cycle-over-Cycle Comparison: What Improved ↑ vs What Decreased ↓ */}
          <Panel tone={comp.has_previous ? "emerald" : "slate"}>
            <PanelHead
              eyebrow="Cycle-over-cycle delta"
              title="What Improved vs. What Decreased"
              sub={comp.summary_line}
              tools={
                comp.has_previous ? (
                  <div className="row" style={{ gap: 6 }}>
                    <DeltaTag direction="up" label={`${(comp.improved || []).length} Improved`} />
                    <DeltaTag direction="down" label={`${(comp.decreased || []).length} Decreased`} />
                  </div>
                ) : (
                  <Tag tone="slate">Baseline Cycle #1</Tag>
                )
              }
            />
            {comp.has_previous && (
              <div className="grid-2">
                <div
                  style={{
                    background: "rgba(16,185,129,0.09)",
                    border: "1px solid rgba(16,185,129,0.28)",
                    borderRadius: 12,
                    padding: 14,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 13, color: "#6ee7b7", marginBottom: 8 }}>
                    Improved Since Cycle #{comp.previous_cycle_number} (↑)
                  </div>
                  {(comp.improved || []).length === 0 ? (
                    <div className="t-small">No metric improvements recorded compared to the previous cycle.</div>
                  ) : (
                    <div className="stack-sm" style={{ gap: 7 }}>
                      {comp.improved.map((item) => (
                        <div key={item.key} className="row-between" style={{ gap: 8, fontSize: 12.5 }}>
                          <span>
                            <b>{item.metric}</b>{" "}
                            <span className="t-small">({item.before} → {item.after})</span>
                          </span>
                          <DeltaTag direction="up" label={item.delta_label} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  style={{
                    background: "rgba(244,63,94,0.09)",
                    border: "1px solid rgba(244,63,94,0.28)",
                    borderRadius: 12,
                    padding: 14,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 13, color: "#fda4af", marginBottom: 8 }}>
                    Decreased / Regressed Since Cycle #{comp.previous_cycle_number} (↓)
                  </div>
                  {(comp.decreased || []).length === 0 ? (
                    <div className="t-small">No regressions recorded compared to the previous cycle.</div>
                  ) : (
                    <div className="stack-sm" style={{ gap: 7 }}>
                      {comp.decreased.map((item) => (
                        <div key={item.key} className="row-between" style={{ gap: 8, fontSize: 12.5 }}>
                          <span>
                            <b>{item.metric}</b>{" "}
                            <span className="t-small">({item.before} → {item.after})</span>
                          </span>
                          <DeltaTag direction="down" label={item.delta_label} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Panel>

          {/* 10. Manager Executive Summary (10.1 + 10.2) right near top for fast Lead/Manager review */}
          <div className="grid-2">
            <Panel tone="violet">
              <PanelHead eyebrow="Section 10.1" title="Overall Assessment" tools={<Tag tone={assessmentTone(s10.overall_assessment)}>{s10.overall_assessment}</Tag>} />
              <p className="t-body" style={{ margin: 0, lineHeight: 1.65 }}>{s10.commentary}</p>
              <div className="t-small" style={{ marginTop: 10 }}>
                <b>Rationale:</b> {s10.rationale}
              </div>
              <div className="t-small" style={{ marginTop: 6 }}>
                <b>Recommended Focus:</b> {s10.recommended_focus}
              </div>
            </Panel>

            <Panel tone="amber">
              <PanelHead eyebrow="Section 10.2" title="Manager Attention Required" tools={<Tag tone="amber" icon={AlertTriangle}>Review</Tag>} />
              <ol className="bullets" style={{ margin: "0 0 10px", paddingLeft: 18 }}>
                {(ma.review_areas || []).map((a, idx) => (
                  <li key={idx}>
                    <b>{a.title}:</b> {a.detail}
                  </li>
                ))}
              </ol>
              <div className="t-small" style={{ marginBottom: 6 }}>
                <b>Pending Commitments:</b> {(ma.pending_commitments || []).join("; ") || "None"}
              </div>
              <div className="t-small">
                <b>Highest-Priority 30-Day Objective:</b> {ma.top_30d_objective}
              </div>
            </Panel>
          </div>

          {/* Section 2: Interaction & Engagement Analysis */}
          <Panel tone="cyan">
            <PanelHead eyebrow="Section 2" title="Interaction and Engagement Analysis" />
            <p className="t-body" style={{ margin: "0 0 12px", lineHeight: 1.6 }}>{s2.observations}</p>
            <AuditTable
              columns={["Metric", "Observation"]}
              rows={(s2.summary_table || []).map((r) => [r.metric, r.observation])}
            />
          </Panel>

          {/* Section 3.3: Competency Maturity Matrix */}
          <Panel tone="violet">
            <PanelHead eyebrow="Section 3.3" title="Competency Maturity Matrix (L1–L5)" sub={s3.maturity_scale_note || s3.interpretation} />
            <AuditTable
              columns={["Competency", "Initial Evidence", "Latest Evidence", "Current Maturity (L1–L5)", "Progress"]}
              rows={(s3.competencies || []).map((c) => [
                c.competency,
                c.initial_evidence,
                c.latest_evidence,
                c.current_maturity,
                c.progress,
              ])}
            />
          </Panel>

          {/* Section 4.1: Task Progress and Accountability */}
          <Panel tone="cyan">
            <PanelHead eyebrow="Section 4.1" title="Task Progress and Accountability" sub={s4.assessment} />
            <AuditTable
              columns={["Task / Activity", "Commitment", "Latest Update", "Validation Status", "Pending Action"]}
              rows={(s4.rows || []).map((r) => [r.task, r.commitment, r.latest_update, r.validation_status, r.pending_action])}
            />
          </Panel>

          {/* Section 5 & Section 6.1 */}
          <div className="grid-2">
            <Panel tone="emerald">
              <PanelHead eyebrow="Section 5" title="Innovation and Product Contribution" />
              <AuditTable
                columns={["Innovation / Proposal", "Problem Addressed", "Expected Value", "Current Status", "Demonstrated Impact"]}
                rows={(s5.rows || []).map((r) => [r.proposal, r.problem, r.expected_value, r.status, r.impact])}
              />
            </Panel>

            <Panel tone="violet">
              <PanelHead eyebrow="Section 6.1" title="Learning and Practical Application" />
              <div className="stack-sm" style={{ gap: 10 }}>
                <div className="t-small">
                  <b>Technical concepts explored:</b> {(s6.technical_concepts_explored || s6.concepts_explored || []).join(", ") || "Not Available"}
                </div>
                <div className="t-small">
                  <b>Tools & frameworks learned:</b> {(s6.tools_and_frameworks_learned || []).join(", ") || "Not Available"}
                </div>
                <div className="t-small">
                  <b>Mentoring knowledge gained:</b> {s6.mentoring_knowledge_gained || "Not Available"}
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Practical Application</div>
                  <ul className="bullets">
                    {(s6.practical_application || []).map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Technical Challenges Discussed & Resolved</div>
                  <ul className="bullets">
                    {(s6.technical_challenges_resolved || []).map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Areas Requiring Repeated Guidance</div>
                  <ul className="bullets">
                    {(s6.areas_requiring_repeated_guidance || s6.further_learning || []).map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              </div>
            </Panel>
          </div>

          {/* Section 7 (7.1 + 7.2) & Section 8 (8.2 + 8.3 ONLY — no Strengths/Potential) */}
          <div className="grid-2">
            <Panel tone="slate">
              <PanelHead eyebrow="Section 7" title="Mentoring Effectiveness" />
              <div className="stack-sm" style={{ gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>7.1 Effectiveness of Mentoring</div>
                  <ul className="bullets">{(s7.effectiveness || s7.doing_well || []).map((x, i) => <li key={i}>{x}</li>)}</ul>
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>7.2 Mentoring Improvement Opportunities</div>
                  <ul className="bullets">{(s7.improvement_opportunities || s7.adjustments || []).map((x, i) => <li key={i}>{x}</li>)}</ul>
                </div>
              </div>
            </Panel>

            <Panel tone="amber">
              <PanelHead eyebrow="Section 8" title="Development Gaps and Execution Risks" />
              <div className="stack-sm" style={{ gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>8.2 Development Opportunities</div>
                  <ul className="bullets">{(s8.development_opportunities || s8.opportunities || []).map((x, i) => <li key={i}>{x}</li>)}</ul>
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>8.3 Execution and Engagement Risks</div>
                  <AuditTable
                    columns={["Risk", "Evidence", "Recommended Response"]}
                    rows={(s8.execution_risks || []).map((r) => [r.risk, r.evidence, r.response])}
                  />
                  {s8.engagement_risk && (
                    <div className="t-small" style={{ marginTop: 6 }}>{s8.engagement_risk}</div>
                  )}
                </div>
              </div>
            </Panel>
          </div>

          {/* Section 9.3: Next 30-Day Development Action Plan */}
          <Panel tone="emerald">
            <PanelHead eyebrow="Section 9.3" title="Development Action Plan (Next 30 Days)" sub={`Plan window: ${s9.period || "Next 30 days"}`} />
            <AuditTable
              columns={["Priority", "Development Objective", "Recommended Action", "Expected Outcome", "Success Measure"]}
              rows={(s9.objectives || []).map((o) => [o.priority, o.objective, o.action, o.expected_outcome, o.success_measure])}
            />
          </Panel>
        </>
      )}
    </div>
  );
}
