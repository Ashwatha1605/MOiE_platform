import React, { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis, ResponsiveContainer } from "recharts";
import { Award, CheckCircle2, Circle, Sparkles } from "lucide-react";
import { Bar as MeterBar, SegMeter } from "../../ui/Meters";
import { Empty, Panel, PanelHead, Tag } from "../../ui/Panel";
import { AXIS_TICK, ChartGradients, CURSOR_FILL, GRID_STROKE, LEGEND_STYLE, TOOLTIP_STYLE } from "../../ui/chartTheme";
import { masteryTier } from "../../lib/gamification";

/** Segmented window switcher (daily · weekly · monthly). */
export function WindowTabs({ value, onChange, options = ["daily", "weekly", "monthly"] }) {
  return (
    <div className="tabs" role="tablist" aria-label="Time window">
      {options.map((m) => (
        <button key={m} type="button" role="tab" aria-selected={value === m} className={`tab ${value === m ? "active" : ""}`} onClick={() => onChange(m)}>
          {m}
        </button>
      ))}
    </div>
  );
}

/** Activity bar chart. `series` = [{label, tasks, test_runs, dsrs}] from the real activity_chart. */
export function ActivityPanel({ series, windowMode, setWindowMode, eyebrow = "Throughput", title = "Tasks completed", sub, tone = "cyan", bars }) {
  const defs = bars || [
    { key: "tasks", name: "COE tasks", fill: "url(#ca-cyan)" },
    { key: "test_runs", name: "Test runs", fill: "url(#ca-violet)" },
    { key: "dsrs", name: "DSRs", fill: "url(#ca-emerald)" },
  ];
  return (
    <Panel tone={tone}>
      <PanelHead eyebrow={eyebrow} title={title} sub={sub} tools={<WindowTabs value={windowMode} onChange={setWindowMode} />} />
      {series.length === 0 ? (
        <Empty title="No activity yet" tone={tone}>Activity appears here as work syncs from COE Hub.</Empty>
      ) : (
        <div style={{ width: "100%", height: 250 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} barGap={3} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
              {ChartGradients({ idPrefix: "ca" })}
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CURSOR_FILL} />
              <Legend iconType="circle" wrapperStyle={LEGEND_STYLE} />
              {defs.map((b) => (
                <Bar key={b.key} dataKey={b.key} name={b.name} fill={b.fill} radius={[4, 4, 0, 0]} animationDuration={700} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

/** Growth track: name / level / lessons / segmented progress. */
export function TrackCard({ track, tone = "cyan", index = 0 }) {
  const tier = masteryTier(track.progress_pct);
  return (
    <div className="track-card" data-tone={tone}>
      <div className="row-between" style={{ alignItems: "flex-start" }}>
        <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
          <span className="t-label">Track {String(index + 1).padStart(2, "0")}</span>
          <b className="track-name">{track.track_name}</b>
        </div>
        <Tag tone={tier.tone}>{track.level_label || tier.label}</Tag>
      </div>
      <div className="row-between">
        <span className="t-small">
          {track.lessons_done}/{track.lessons_total} lessons
        </span>
        <b className="t-metric" style={{ fontSize: 18 }}>{track.progress_pct}%</b>
      </div>
      <SegMeter value={track.progress_pct} segments={20} tone={tone} label={`${track.track_name} progress`} />
    </div>
  );
}

/** Submissions table (auto-ticking COE Hub checklist). */
export function SubmissionsTable({ rows }) {
  return (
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
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <span className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                  <CheckCircle2 size={15} color={row.done ? "var(--emerald-400)" : "var(--ink-4)"} style={{ flex: "none" }} />
                  <span style={{ fontWeight: 600 }}>{row.task}</span>
                </span>
              </td>
              <td><Tag tone="slate">{row.type}</Tag></td>
              <td className="t-small" style={{ whiteSpace: "nowrap" }}>{row.due}</td>
              <td><Tag tone={row.done ? "emerald" : "amber"}>{row.status}</Tag></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Slider that stays responsive (1:1) and commits to the API after a short pause. */
export function GoalSlider({ goal, onCommit }) {
  const [val, setVal] = useState(goal.progress_pct);
  const timer = useRef(null);
  useEffect(() => setVal(goal.progress_pct), [goal.progress_pct]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const change = (v) => {
    setVal(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onCommit(goal, v), 450);
  };
  return (
    <div className="goal-row">
      <div className="row-between">
        <span style={{ fontWeight: 600, fontSize: 13 }}>{goal.title}</span>
        <b className="t-metric" style={{ fontSize: 15 }}>{val}%</b>
      </div>
      <MeterBar value={val} tone="cyan" thin label={`${goal.title} progress`} />
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={val}
        onChange={(e) => change(Number(e.target.value))}
        aria-label={`Progress for ${goal.title}`}
      />
    </div>
  );
}

/** Daily development tasks (AI-suggested · tester-confirmed). */
export function PracticeList({ tasks, onToggle }) {
  return (
    <div className="stack-sm" style={{ gap: 6 }}>
      {tasks.map((pt) => (
        <button key={pt.id} type="button" className={`practice ${pt.is_completed ? "is-done" : ""}`} onClick={() => onToggle(pt)} aria-pressed={pt.is_completed}>
          {pt.is_completed ? <CheckCircle2 size={16} color="var(--emerald-400)" /> : <Circle size={16} color="var(--ink-3)" />}
          <span>{pt.title}</span>
        </button>
      ))}
    </div>
  );
}

/** Three-column MOiE insight strip with "Ask MOiE" hand-off. */
export function InsightsStrip({ insights, nextDue, askMentor }) {
  const cols = [
    {
      key: "learned",
      tone: "emerald",
      title: "What you learned",
      items: insights.learned_highlights?.length ? insights.learned_highlights : ["Consistent DSR streak & reliable bug reproduction"],
      ask: "Based on what I've learned recently, what should I deepen next?",
    },
    {
      key: "improve",
      tone: "amber",
      title: "Needs improvement",
      items: insights.improvement_areas?.length ? insights.improvement_areas : ["Close remaining automation skill gaps"],
      ask: "Give me a focused 30-minute drill for my biggest improvement area.",
    },
    {
      key: "next",
      tone: "cyan",
      title: "Next action",
      items: insights.next_suggestions?.length ? insights.next_suggestions : ["Launch your top recommended iTransform lab"],
      ask: "Turn my next actions into a plan for this week.",
    },
  ];
  return (
    <Panel hero tone="violet">
      <PanelHead
        eyebrow="MOiE insights"
        title="Where you stand"
        tools={nextDue ? <Tag tone="violet">Next 15-day pulse · {nextDue}</Tag> : null}
      />
      <div className="grid-3">
        {cols.map((c) => (
          <div key={c.key} className="insight" data-tone={c.tone}>
            <span className="t-label" style={{ color: "var(--tone)" }}>{c.title}</span>
            <ul>
              {c.items.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
            {askMentor && (
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => askMentor(c.ask)}>
                <Sparkles size={12} /> Ask MOiE
              </button>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function BadgeList({ badges }) {
  return (
    <div className="row-wrap">
      {badges.map((b) => (
        <Tag key={b} tone="amber" icon={Award}>{b}</Tag>
      ))}
    </div>
  );
}
