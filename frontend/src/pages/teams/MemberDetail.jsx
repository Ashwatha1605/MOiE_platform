import React, { useMemo } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  ClipboardList,
  FileText,
  MessageSquare,
  Pencil,
  ShieldCheck,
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
import MentoringChat from "../MentoringChat";
import AuditReportView from "../../components/AuditReportView";
import ITransformCourseCard from "../../components/ITransformCourseCard";
import { Avatar } from "../../ui/Rank";
import { Bar as MeterBar, Ring, SegMeter } from "../../ui/Meters";
import { Empty, Loading, Panel, PanelHead, Tag } from "../../ui/Panel";
import { AXIS_TICK, ChartGradients, CURSOR_FILL, GRID_STROKE, LEGEND_STYLE, TOOLTIP_STYLE } from "../../ui/chartTheme";
import { evaluationWindow, masteryTier, onboardingChecklist, shortDate } from "../../lib/gamification";
import { badgeTone, roleLine } from "./CrewCard";

/** A teammate's dedicated development space. Career data only — personal space is never queried here. */
export default function MemberDetail({ teammate: t, tab, setTab, progress, onBack, onEditBaseline, onPulse, onReload }) {
  const profile = progress?.onboarding_profile;
  const tone = badgeTone(t.status_badge);
  const evalWin = evaluationWindow(profile?.next_feedback_due_date || t.next_feedback_due_date);

  const radar = useMemo(() => {
    if (!profile?.technical_skills_json) return [];
    const submitted = (progress?.feedback_cycles || []).filter((c) => c.status === "submitted");
    const firstDeltas = submitted[0]?.delta_scores_json?.technical_skills_json || {};
    return Object.entries(profile.technical_skills_json).map(([skill, current]) => ({
      skill,
      Baseline: firstDeltas[skill]?.before ?? current,
      Current: current,
    }));
  }, [progress, profile]);

  const trend = progress?.coe_telemetry?.tasks?.monthly_completed_counts || [];

  const suggestion = useMemo(() => {
    if (!profile) return "";
    const skills = Object.entries(profile.technical_skills_json || {}).sort((a, b) => a[1] - b[1]);
    const gap = skills[0]?.[0] || (profile.growth_focus_tags || [])[0] || "API & Automation QA";
    return `Assign a stretch task involving ${gap} paired with a brief code/test-case review to build confidence toward ${profile.productivity_target_pct || 85}% target velocity.`;
  }, [profile]);

  const checklist = useMemo(
    () =>
      onboardingChecklist({
        profile,
        tracks: progress?.career_tracks || [],
        enrollments: progress?.itransform_enrollments || [],
        cycles: progress?.feedback_cycles || [],
      }),
    [profile, progress]
  );
  const checkDone = checklist.filter((c) => c.done).length;
  const checkPct = Math.round((checkDone / checklist.length) * 100);

  return (
    <div className="stack-lg">
      {/* ── Identity header ───────────────────────────────────────── */}
      <Panel hero tone={tone}>
        <div className="member-head">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack} aria-label="Back to roster">
            <ArrowLeft size={15} /> Roster
          </button>
          <Avatar name={t.name} size={76} tone={tone} presence={t.presence_status} />
          <div className="stack-sm grow" style={{ gap: 6 }}>
            <span className="eyebrow">Crew profile</span>
            <h2 className="member-name">{t.name}</h2>
            <div className="row-wrap">
              <span className="t-small">{roleLine(t)}</span>
              <Tag tone="slate">{t.project_code}</Tag>
              <Tag tone={tone}>{t.status_badge}</Tag>
              <Tag tone="emerald" icon={ShieldCheck}>Career data only</Tag>
            </div>
          </div>
          <div className="row-wrap member-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onEditBaseline}>
              <Pencil size={13} /> Edit baseline
            </button>
            <button type="button" className="btn btn-emerald btn-sm" onClick={onPulse}>
              <ClipboardList size={13} /> 15-day pulse
            </button>
          </div>
        </div>
      </Panel>

      <div className="tabs" role="tablist" aria-label="Member workspace">
        <button type="button" role="tab" aria-selected={tab === "progress"} className={`tab ${tab === "progress" ? "active" : ""}`} onClick={() => setTab("progress")}>
          <TrendingUp size={13} /> Progress
        </button>
        <button type="button" role="tab" aria-selected={tab === "audit"} className={`tab ${tab === "audit" ? "active" : ""}`} onClick={() => setTab("audit")}>
          <FileText size={13} /> 15-Day Audit
        </button>
        <button type="button" role="tab" aria-selected={tab === "ask"} className={`tab ${tab === "ask" ? "active" : ""}`} onClick={() => setTab("ask")}>
          <MessageSquare size={13} /> Ask MOiE
        </button>
      </div>

      {tab === "ask" ? (
        <MentoringChat scope="lead_team_query" subjectUserId={t.tester_id} subjectName={t.name} coeProjectId={t.project_id} compact />
      ) : tab === "audit" ? (
        <AuditReportView testerId={t.tester_id} testerName={t.name} projectId={t.project_id} onOpenPulse={onPulse} />
      ) : !progress ? (
        <Loading label="Loading career progress digest" />
      ) : (
        <>
          {/* ── Evaluation + onboarding checklist ───────────────────── */}
          <div className="grid-2">
            <Panel tone="amber">
              <PanelHead eyebrow="15-day evaluation" title={evalWin.known ? (evalWin.overdue ? "Evaluation overdue" : `${evalWin.daysLeft} days to go`) : "Not scheduled"} sub={profile?.next_feedback_due_date ? `Next pulse due ${shortDate(profile.next_feedback_due_date)}` : "Scheduled after onboarding."} />
              <div className="row" style={{ gap: 20, alignItems: "center", flexWrap: "wrap" }}>
                <Ring value={evalWin.pct} size={104} stroke={9} tone="amber" label={`${evalWin.elapsed}/15`} sub="Days" />
                <div className="stack-sm grow" style={{ gap: 8, minWidth: 160 }}>
                  <SegMeter value={evalWin.pct} segments={15} tone="amber" label="15-day evaluation window" />
                  <span className="t-small">
                    {(progress.feedback_cycles || []).filter((c) => c.status === "submitted").length} cycle(s) submitted
                  </span>
                </div>
              </div>
            </Panel>

            <Panel tone="emerald">
              <PanelHead eyebrow="Onboarding" title={`${checkDone} / ${checklist.length} complete`} tools={<b className="t-metric" style={{ fontSize: 16 }}>{checkPct}%</b>} />
              <ul className="checklist">
                {checklist.map((c) => (
                  <li key={c.id} className={c.done ? "is-done" : ""}>
                    {c.done ? <CheckCircle2 size={17} color="var(--emerald-400)" /> : <Circle size={17} color="var(--ink-4)" />}
                    <span className="grow">
                      <b>{c.label}</b>
                      <span className="t-small">{c.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>

          {/* ── AI digest + recommendation ──────────────────────────── */}
          <div className="grid-2">
            <Panel tone="violet">
              <PanelHead eyebrow="Weekly career digest" title="This week" />
              <p className="t-body" style={{ margin: 0, lineHeight: 1.65, color: "var(--ink-1)" }}>
                {progress.weekly_digest?.career_summary || "Baseline initialized."}
              </p>
              {progress.weekly_digest?.next_suggestions?.length > 0 && (
                <ul className="bullets">
                  {progress.weekly_digest.next_suggestions.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              )}
            </Panel>
            <Panel tone="emerald" hero>
              <PanelHead eyebrow="MOiE recommendation" title="Next-allocation suggestion" tools={<Tag tone="emerald" icon={Sparkles}>AI</Tag>} />
              <p className="t-body" style={{ margin: 0, lineHeight: 1.65, color: "var(--ink-1)" }}>{suggestion}</p>
            </Panel>
          </div>

          {/* ── Skill progression ───────────────────────────────────── */}
          <div className="grid-2">
            <Panel tone="cyan">
              <PanelHead eyebrow="Skill progression" title="Growth tracks" />
              {(progress.career_tracks || []).length === 0 ? (
                <Empty icon={Target} title="No tracks yet" tone="cyan">Tracks are generated when onboarding is submitted.</Empty>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  {progress.career_tracks.map((tr) => {
                    const tier = masteryTier(tr.progress_pct);
                    return (
                      <div key={tr.id} className="stack-sm" style={{ gap: 6 }}>
                        <div className="row-between">
                          <b style={{ fontSize: 13.5 }}>{tr.track_name}</b>
                          <span className="row" style={{ gap: 8 }}>
                            <Tag tone={tier.tone}>{tr.level_label || tier.label}</Tag>
                            <b className="t-metric" style={{ fontSize: 15 }}>{tr.progress_pct}%</b>
                          </span>
                        </div>
                        <SegMeter value={tr.progress_pct} segments={22} tone="cyan" label={`${tr.track_name} progress`} />
                        <span className="t-small">{tr.lessons_done}/{tr.lessons_total} lessons · {tr.xp_points} XP</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>

            <Panel tone="violet">
              <PanelHead eyebrow="Skill assessment" title="Before vs current" />
              {radar.length === 0 ? (
                <Empty title="No assessment yet" tone="violet">Submit the onboarding baseline to chart skills.</Empty>
              ) : (
                <div style={{ width: "100%", height: 250 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radar}>
                      <PolarGrid stroke="rgba(140,160,255,0.16)" />
                      <PolarAngleAxis dataKey="skill" tick={AXIS_TICK} />
                      <PolarRadiusAxis domain={[0, 5]} tickCount={6} tick={{ fontSize: 9, fill: "#4a5578" }} />
                      <Radar name="Baseline" dataKey="Baseline" stroke="#6f7b9f" fill="#6f7b9f" fillOpacity={0.16} />
                      <Radar name="Current" dataKey="Current" stroke="#a78bfa" fill="#8b5cf6" fillOpacity={0.34} />
                      <Legend wrapperStyle={LEGEND_STYLE} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          {/* ── Trend + blockers ────────────────────────────────────── */}
          <div className="grid-2">
            <Panel tone="cyan">
              <PanelHead eyebrow="Completion trend" title="Tasks & DSRs by month" />
              {trend.length === 0 ? (
                <Empty title="No monthly history yet" tone="cyan">Completion history appears once COE Hub reports monthly counts.</Empty>
              ) : (
                <div style={{ width: "100%", height: 230 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trend} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                      {ChartGradients({ idPrefix: "md" })}
                      <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                      <XAxis dataKey="month" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CURSOR_FILL} />
                      <Legend iconType="circle" wrapperStyle={LEGEND_STYLE} />
                      <Bar dataKey="tasks" name="Tasks" fill="url(#md-cyan)" radius={[4, 4, 0, 0]} animationDuration={700} />
                      <Bar dataKey="dsrs" name="DSRs" fill="url(#md-emerald)" radius={[4, 4, 0, 0]} animationDuration={700} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel tone="amber">
              <PanelHead eyebrow="Coaching focus" title="Blockers & improvement areas" />
              <ul className="bullets">
                {(progress.weekly_digest?.improvement_areas?.length ? progress.weekly_digest.improvement_areas : ["No active blockers reported."]).map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
              <div className="row t-small" style={{ gap: 6 }}>
                <CheckCircle2 size={14} color="var(--emerald-400)" />
                Next 15-day pulse due: <b style={{ color: "var(--ink-1)" }}>{profile?.next_feedback_due_date || "Scheduled"}</b>
              </div>
            </Panel>
          </div>

          {/* ── Learning objectives ─────────────────────────────────── */}
          <div className="grid-2">
            <Panel tone="emerald">
              <PanelHead eyebrow="Assigned objectives" title="Career goals" />
              {(progress.career_goals || []).length === 0 ? (
                <Empty icon={Target} title="No goals assigned" tone="emerald">Goals set in onboarding or Career chat show here.</Empty>
              ) : (
                <div className="stack-sm" style={{ gap: 12 }}>
                  {progress.career_goals.map((g) => (
                    <div key={g.id} className="stack-sm" style={{ gap: 5 }}>
                      <div className="row-between">
                        <b style={{ fontSize: 13 }}>{g.title}</b>
                        <b className="t-metric" style={{ fontSize: 14 }}>{g.progress_pct}%</b>
                      </div>
                      <MeterBar value={g.progress_pct} tone="emerald" thin label={`${g.title} progress`} />
                      {g.target_date && <span className="t-small">Target {shortDate(g.target_date)}</span>}
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel tone="violet">
              <PanelHead eyebrow="Learning" title="iTransform progress" />
              {(progress.itransform_enrollments || []).length === 0 ? (
                <Empty title="No courses assigned" tone="violet">Courses are recommended when onboarding completes.</Empty>
              ) : (
                <div className="stack-sm" style={{ gap: 10 }}>
                  {progress.itransform_enrollments.map((enr) => (
                    <ITransformCourseCard key={enr.id} course={enr} isLeadView onUpdated={onReload} />
                  ))}
                </div>
              )}
            </Panel>
          </div>

          {/* ── Progress history ────────────────────────────────────── */}
          <Panel tone="slate">
            <PanelHead eyebrow="Progress history" title="15-day evaluation cycles" />
            {(progress.feedback_cycles || []).length === 0 ? (
              <Empty icon={ClipboardList} title="No cycles yet" tone="cyan">The first 15-day evaluation will appear here.</Empty>
            ) : (
              <ol className="tl-spine">
                {progress.feedback_cycles.map((c) => (
                  <li key={c.cycle_number} className="tl-item" style={{ "--node": c.status === "submitted" ? "var(--emerald-400)" : "var(--amber-400)" }}>
                    <span className="tl-node" />
                    <div className="grow">
                      <div className="tl-title">
                        Cycle #{c.cycle_number} · <span style={{ color: c.status === "submitted" ? "var(--emerald-400)" : "var(--amber-300)" }}>{c.status}</span>
                      </div>
                      <div className="tl-sub">
                        Due {shortDate(c.due_date)}
                        {c.submitted_at ? ` · submitted ${shortDate(c.submitted_at.slice(0, 10))}` : ""}
                      </div>
                      {c.improvement_notes && <div className="t-small" style={{ marginTop: 4 }}>{c.improvement_notes}</div>}
                      {c.next_15d_focus && <div className="t-small" style={{ marginTop: 2 }}>Next focus: <b style={{ color: "var(--ink-1)" }}>{c.next_15d_focus}</b></div>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
