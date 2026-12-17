import React, { useEffect, useMemo, useState } from "react";
import { Activity, ArrowRight, CheckCircle2, Clock, Lock, RefreshCw, ShieldCheck, Sparkles, Users } from "lucide-react";
import { api } from "../api/client";
import ActivityCalendarCard from "../components/ActivityCalendarCard";
import MentoringChat from "./MentoringChat";
import { Empty, Loading, Metric, Notice, PageHead, Panel, PanelHead, SkeletonPage, Tag } from "../ui/Panel";
import { Ring, SegMeter } from "../ui/Meters";
import AICore from "../ui/AICore";
import Medal from "../ui/Medal";
import WidgetBoard from "../ui/WidgetBoard";
import { deriveLeadershipMilestones } from "../lib/gamification";
import { AXIS_TICK, ChartGradients, CURSOR_FILL, GRID_STROKE, LEGEND_STYLE, TOOLTIP_STYLE } from "../ui/chartTheme";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmt = (v, suffix = "") => (v === undefined || v === null || v === "" ? "—" : `${v}${suffix}`);
const typeLabel = (t = "") => t.replace(/_/g, " ");

/** Pending-actions table; rows jump into the Teams space exactly as before. */
function ActionsTable({ actions, onJumpToTeams }) {
  if (actions.length === 0) {
    return (
      <div className="row" style={{ gap: 10, color: "var(--emerald-400)" }}>
        <CheckCircle2 size={18} /> All onboarding, 15-day check-ins and approvals are complete.
      </div>
    );
  }
  return (
    <div style={{ overflowX: "auto" }}>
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
              <td>
                <Tag tone="slate">{typeLabel(a.type)}</Tag>
              </td>
              <td>
                {a.tester_id && onJumpToTeams ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => onJumpToTeams(a.tester_id, a.type)}>
                    Open <ArrowRight size={12} />
                  </button>
                ) : (
                  <Tag tone="amber">COE Hub</Tag>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HealthGauge({ health, score }) {
  const stats = [
    { label: "Approval turnaround", value: fmt(health.avg_approval_turnaround_hours, "h"), tone: "cyan" },
    { label: "Standup cadence", value: fmt(health.standup_completion_rate_pct, "%"), tone: "emerald" },
    { label: "DSR compliance", value: fmt(health.dsr_compliance_pct, "%"), tone: "violet" },
    { label: "Pending approvals", value: fmt(health.pending_approvals_count), tone: "amber" },
  ];
  return (
    <div className="row" style={{ gap: 22, alignItems: "center", flexWrap: "wrap" }}>
      <Ring value={Number(score) || 0} size={128} stroke={10} tone="emerald" label={fmt(score)} sub="Health" />
      <div className="health-grid grow">
        {stats.map((s) => (
          <div key={s.label} className="health-cell" data-tone={s.tone}>
            <span className="t-label">{s.label}</span>
            <b className="t-metric">{s.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LeadCareerDashboard({
  user,
  section = "overview",
  onNavigate = () => {},
  onJumpToTeams,
  onSwitchPersonal,
  onSwitchTeams,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = () => {
    setLoading(true);
    setError("");
    return api
      .getLeadDashboard()
      .then(setData)
      .catch((err) => setError(err.message || "Failed to load Lead Career Dashboard"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const milestones = useMemo(() => deriveLeadershipMilestones(data), [data]);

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

  /* ── Locked until Manager completes Lead onboarding (Teams & Personal stay open!) ── */
  if (data?.locked) {
    return (
      <Panel hero tone="amber" className="locked-hero">
        <AICore size={110} state="standby" label="Leadership career agent standing by" />
        <Tag tone="amber" icon={Clock}>Status · Awaiting Manager Onboarding</Tag>
        <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>
          Your Manager is calibrating your Leadership Career baseline
        </h2>
        <p className="t-body" style={{ maxWidth: 560, textAlign: "center", margin: 0 }}>
          {data.message ||
            "Your Manager is setting up your Leadership Career Mentoring baseline — check back shortly! Your My Teams workspace (to onboard and manage your testers) and your Private Personal tab are ready to use right now."}
        </p>
        <div className="row-wrap" style={{ justifyContent: "center", gap: 10 }}>
          {onSwitchTeams && (
            <button type="button" className="btn btn-primary" onClick={onSwitchTeams}>
              <Users size={15} /> Open My Teams (Manage Testers)
            </button>
          )}
          {onSwitchPersonal && (
            <button type="button" className="btn btn-emerald" onClick={onSwitchPersonal}>
              <Lock size={15} /> Open my private Personal space
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={load}>
            <RefreshCw size={14} /> Refresh status
          </button>
        </div>
      </Panel>
    );
  }

  const health = data?.operational_health || {};
  const score = health.score;
  const tracks = data?.focus_tracks || [];
  const actions = data?.pending_actions || [];
  const calendar = data?.calendar_milestones || [];
  const unlocked = milestones.filter((m) => m.unlocked);

  const leadBars = [
    { key: "allocations", name: "Allocations", fill: "url(#ca-cyan)" },
    { key: "approvals", name: "Approvals", fill: "url(#ca-violet)" },
    { key: "standups", name: "Standups", fill: "url(#ca-emerald)" },
  ];
  const leadChart = (
    <Panel tone="cyan">
      <PanelHead eyebrow="Throughput" title="Lead activity" sub="Allocations finalized · approvals completed · standups run" />
      <LeadChartBody series={data?.activity_chart || []} bars={leadBars} />
    </Panel>
  );

  const pendingPanel = (
    <Panel tone="amber">
      <PanelHead
        eyebrow="Pending lead actions"
        title="Needs your attention"
        sub="Auto-ticks approvals, pending onboarding & overdue 15-day evaluations"
        tools={<Tag tone="amber">{actions.length} open</Tag>}
      />
      <ActionsTable actions={actions} onJumpToTeams={onJumpToTeams} />
    </Panel>
  );

  const calendarPanel = (
    <ActivityCalendarCard
      tone="violet"
      eyebrow="Timeline"
      title="Lead calendar"
      subtitle="Standups, WSR dates, 15-day audit reports & post-audit feedback"
      events={calendar}
      legendKeys={["standup", "wsr", "audit_report", "feedback"]}
    />
  );

  switch (section) {
    case "mentor":
      return <MentoringChat scope="career" />;

    case "tracks":
      return (
        <div className="stack-lg">
          <PageHead
            tone="emerald"
            eyebrow="Career · Growth tracks"
            title="Leadership growth"
            sub="Your three leadership focus tracks and the milestones they unlock."
          />
          {tracks.length === 0 ? (
            <Panel tone="emerald">
              <Empty icon={Users} title="No focus tracks yet" tone="emerald">
                Tracks appear once your team telemetry is available.
              </Empty>
            </Panel>
          ) : (
            <div className="grid-3 stagger">
              {tracks.map((t, i) => (
                <div key={t.title} className="track-card" data-tone={["cyan", "violet", "emerald"][i % 3]}>
                  <div className="row-between" style={{ alignItems: "flex-start" }}>
                    <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                      <span className="t-label">Track {String(i + 1).padStart(2, "0")}</span>
                      <b className="track-name">{t.title}</b>
                    </div>
                    <Tag tone="emerald">{t.metric}</Tag>
                  </div>
                  <span className="t-small">{t.subtitle}</span>
                  <div className="row-between">
                    <span className="t-label">Progress</span>
                    <b className="t-metric" style={{ fontSize: 18 }}>
                      {t.progress_pct}%
                    </b>
                  </div>
                  <SegMeter
                    value={t.progress_pct}
                    segments={20}
                    tone={["cyan", "violet", "emerald"][i % 3]}
                    label={`${t.title} progress`}
                  />
                </div>
              ))}
            </div>
          )}
          <Panel tone="amber">
            <PanelHead
              eyebrow="Leadership milestones"
              title={`${unlocked.length} / ${milestones.length} unlocked`}
              sub="Computed live from your operational metrics — nothing is stored or awarded manually."
            />
            <div className="medal-grid stagger">
              {milestones.map((m) => (
                <Medal key={m.id} item={m} />
              ))}
            </div>
          </Panel>
        </div>
      );

    case "operations": {
      // Every block is a widget the user can move, resize, float or hide (see ui/WidgetBoard).
      const widgets = [
        {
          id: "health",
          title: "Health score",
          tone: "emerald",
          span: 12,
          render: () => (
            <Panel hero tone="emerald">
              <PanelHead
                eyebrow="Health score"
                title="Operational health"
                tools={
                  <Tag tone="emerald" icon={Activity}>
                    Live SLA
                  </Tag>
                }
              />
              <HealthGauge health={health} score={score} />
            </Panel>
          ),
        },
        {
          id: "throughput",
          title: "Lead activity",
          tone: "cyan",
          span: 8,
          render: () => leadChart,
        },
        {
          id: "calendar",
          title: "Lead calendar",
          tone: "violet",
          span: 4,
          render: () => calendarPanel,
        },
      ];
      return (
        <div className="stack-lg">
          <PageHead
            tone="cyan"
            eyebrow="Career · Operations"
            title="Operational health"
            sub="Approval turnaround, standup cadence and DSR compliance — the instruments that show how your team is running."
          />
          <WidgetBoard boardId="lead.operations" userId={user?.id} widgets={widgets} />
        </div>
      );
    }

    case "approvals":
      return (
        <div className="stack-lg">
          <PageHead
            tone="amber"
            eyebrow="Career · Approvals"
            title="Pending lead actions"
            sub="Approvals, onboarding and 15-day evaluations waiting on you. Open one to jump straight to the teammate."
          />
          <div className="grid-3 stagger">
            <Metric
              label="Pending approvals"
              value={fmt(health.pending_approvals_count)}
              tone="amber"
              icon={ShieldCheck}
              hint="awaiting your review"
            />
            <Metric
              label="Approval turnaround"
              value={fmt(health.avg_approval_turnaround_hours)}
              unit={health.avg_approval_turnaround_hours !== undefined ? "h" : undefined}
              tone="cyan"
              icon={Clock}
              hint="average"
            />
            <Metric label="Open actions" value={actions.length} tone="rose" icon={Activity} hint="onboarding · 15-day · approvals" />
          </div>
          {pendingPanel}
        </div>
      );

    case "overview":
    default: {
      // Every block is a widget the user can move, resize, float or hide (see ui/WidgetBoard).
      const widgets = [
        {
          id: "health",
          title: "Operational health",
          tone: "emerald",
          span: 8,
          render: () => (
            <Panel hero tone="emerald">
              <PanelHead
                eyebrow="Operational health"
                title="Command readout"
                tools={
                  <Tag tone="emerald" icon={Activity}>
                    Live SLA
                  </Tag>
                }
              />
              <HealthGauge health={health} score={score} />
            </Panel>
          ),
        },
        {
          id: "milestones",
          title: "Leadership milestones",
          tone: "amber",
          span: 4,
          render: () => (
            <Panel tone="amber">
              <PanelHead
                eyebrow="Leadership milestones"
                title={`${unlocked.length} / ${milestones.length} unlocked`}
                tools={
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("tracks")}>
                    View all
                  </button>
                }
              />
              <div className="medal-row" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))" }}>
                {milestones.slice(0, 3).map((m) => (
                  <Medal key={m.id} item={m} />
                ))}
              </div>
            </Panel>
          ),
        },
        {
          id: "tracks",
          title: "Leadership tracks",
          tone: "cyan",
          span: 12,
          render: () => (
            <Panel tone="cyan">
              <PanelHead
                eyebrow="Leadership tracks"
                title="Focus areas"
                tools={
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("tracks")}>
                    Open tracks
                  </button>
                }
              />
              {tracks.length === 0 ? (
                <Empty icon={Users} title="No focus tracks yet" tone="cyan">
                  Tracks appear once team telemetry is available.
                </Empty>
              ) : (
                <div className="grid-3">
                  {tracks.map((t, i) => (
                    <div key={t.title} className="track-card" data-tone={["cyan", "violet", "emerald"][i % 3]}>
                      <div className="row-between">
                        <b className="track-name">{t.title}</b>
                        <Tag tone="emerald">{t.metric}</Tag>
                      </div>
                      <span className="t-small">{t.subtitle}</span>
                      <SegMeter
                        value={t.progress_pct}
                        segments={20}
                        tone={["cyan", "violet", "emerald"][i % 3]}
                        label={`${t.title} progress`}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          ),
        },
        {
          id: "pending",
          title: "Pending lead actions",
          tone: "amber",
          span: 8,
          render: () => pendingPanel,
        },
        {
          id: "calendar",
          title: "Lead calendar",
          tone: "violet",
          span: 4,
          render: () => calendarPanel,
        },
      ];
      return (
        <div className="stack-lg">
          <PageHead
            tone="cyan"
            eyebrow="Career · Leadership overview"
            title={`Leadership growth — ${user?.name?.split(" ")[0] || "lead"}`}
            sub="Review turnaround SLA, delegation balance and team upskilling health."
            actions={
              <button type="button" className="btn btn-primary" onClick={() => onNavigate("mentor")}>
                <Sparkles size={15} /> Open AI Mentor
              </button>
            }
          />

          <WidgetBoard boardId="lead.overview" userId={user?.id} widgets={widgets} />
        </div>
      );
    }
  }
}

function LeadChartBody({ series, bars }) {
  if (series.length === 0)
    return (
      <Empty title="No activity yet" tone="cyan">
        Lead activity appears here as allocations, approvals and standups happen.
      </Empty>
    );
  return (
    <div style={{ width: "100%", height: 250 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={series} barGap={3} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
          {ChartGradients({ idPrefix: "ca" })}
          <CartesianGrid stroke={GRID_STROKE} vertical={false} />
          <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CURSOR_FILL} />
          <Legend iconType="circle" wrapperStyle={LEGEND_STYLE} />
          {bars.map((b) => (
            <Bar key={b.key} dataKey={b.key} name={b.name} fill={b.fill} radius={[4, 4, 0, 0]} animationDuration={700} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
