import React, { useMemo } from "react";
import { Flame, MessageSquare, NotebookPen, Sparkles } from "lucide-react";
import ActivityCalendarCard from "../../components/ActivityCalendarCard";
import { SegMeter } from "../../ui/Meters";
import { Metric, PageHead, Panel, PanelHead } from "../../ui/Panel";
import { localIso } from "../../lib/gamification";

const AFTER_ACTION_PROMPT =
  "Run an after-action review of my week. Ask me what went well, what slowed me down, and what I should change next week. Use my missions, objectives and streak as context.";

export default function Reflection({ tasks, chart, goalCalendar, reflection, stats, askMentor }) {
  // Timeline events — all derived from real records: mission deadlines, weekly review,
  // objective due dates, and objective completions.
  const events = useMemo(() => {
    const list = [...goalCalendar];
    for (const t of tasks) {
      if (t.due_date && !t.is_completed) list.push({ date: t.due_date, types: ["objective_due"], label: t.title });
      if (t.is_completed && t.completed_at) {
        list.push({ date: localIso(new Date(t.completed_at)), types: ["objective_done"], label: `Cleared: ${t.title}` });
      }
    }
    return list;
  }, [goalCalendar, tasks]);

  const weekTotal = chart.reduce((n, d) => n + (d.completed || 0), 0);
  const best = chart.reduce((m, d) => (d.completed > (m?.completed ?? -1) ? d : m), null);
  const prompts = reflection.recent_prompts || [];

  return (
    <div className="stack-lg">
      <PageHead
        tone="violet"
        eyebrow="Personal · Reflection"
        title="After-action review"
        sub="Close the loop. Look back at what you cleared, then decide what the next week should look like."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => askMentor(AFTER_ACTION_PROMPT)}>
            <Sparkles size={15} /> Run review with MOiE
          </button>
        }
      />

      <div className="split-2-1">
        <div className="stack">
          <Panel hero tone="violet">
            <PanelHead eyebrow="Weekly debrief" title="Your private journal summary" sub="Generated from your checklist and recent private chats" />
            <div className="journal">
              <NotebookPen size={18} className="journal-ico" aria-hidden="true" />
              <p>{reflection.summary || "Your weekly summary updates automatically as you complete objectives and chat in Personal space."}</p>
            </div>
            {prompts.length > 0 && (
              <div className="stack-sm" style={{ gap: 8, marginTop: 16 }}>
                <span className="t-label">What you’ve been reflecting on</span>
                {prompts.map((p, i) => (
                  <blockquote key={i} className="quote">“{p.length > 180 ? `${p.slice(0, 180)}…` : p}”</blockquote>
                ))}
              </div>
            )}
            <div className="row-wrap" style={{ marginTop: 18 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => askMentor("Help me set a clear intention for next week based on my current missions.")}>
                <MessageSquare size={13} /> Set next week’s intention
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => askMentor("What patterns do you notice in how I complete objectives, and how can I improve?")}>
                <MessageSquare size={13} /> Spot my patterns
              </button>
            </div>
          </Panel>

          <div className="grid-3">
            <Metric label="Cleared this week" value={weekTotal} tone="cyan" hint="objectives, last 7 days" />
            <Metric label="Best day" value={best && best.completed > 0 ? best.label : "—"} tone="emerald" hint={best && best.completed > 0 ? `${best.completed} cleared` : "no clears yet"} />
            <Metric label="Current streak" value={stats.habit_streak_days || 0} unit="d" tone="amber" icon={Flame}>
              <SegMeter value={Math.min(stats.habit_streak_days || 0, 7)} max={7} segments={7} tone="amber" size="sm" label="Streak" />
            </Metric>
          </div>
        </div>

        <ActivityCalendarCard
          eyebrow="Mission timeline"
          title="Deadlines & reviews"
          subtitle="Mission deadlines, objective due dates, completions and your weekly review"
          events={events}
          tone="violet"
          legendKeys={["goal_target", "objective_due", "objective_done", "reflection"]}
        />
      </div>
    </div>
  );
}
