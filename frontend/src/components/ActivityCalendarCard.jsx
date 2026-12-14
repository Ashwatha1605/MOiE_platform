import React, { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Panel, PanelHead } from "../ui/Panel";
import { daysUntil, localIso } from "../lib/gamification";

/**
 * MISSION TIMELINE
 * A month grid for scanning + an "upcoming" spine for what is next.
 * Same props as the previous calendar card, so every caller keeps working.
 */
const DOT = {
  dsr_submitted: { color: "var(--emerald-400)", label: "DSR" },
  task_completed: { color: "var(--cyan-400)", label: "Task" },
  blocker_reported: { color: "var(--rose-400)", label: "Blocker" },
  course_due: { color: "var(--amber-400)", label: "Course due" },
  milestone: { color: "var(--violet-400)", label: "Milestone" },
  goal_target: { color: "var(--violet-400)", label: "Mission deadline" },
  objective_due: { color: "var(--amber-400)", label: "Objective due" },
  objective_done: { color: "var(--cyan-400)", label: "Objective cleared" },
  reflection: { color: "var(--emerald-400)", label: "Weekly review" },
  standup: { color: "var(--cyan-400)", label: "Standup" },
  wsr: { color: "var(--amber-400)", label: "WSR cut-off" },
  audit_report: { color: "var(--violet-400)", label: "15-day audit report" },
  feedback: { color: "var(--emerald-400)", label: "15-day feedback (after audit)" },
};

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function relLabel(iso) {
  const n = daysUntil(iso);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n > 1) return `In ${n} days`;
  return `${-n}d ago`;
}

export default function ActivityCalendarCard({
  title = "Timeline",
  subtitle = "",
  events = [],
  legendKeys = ["dsr_submitted", "task_completed", "blocker_reported", "milestone"],
  tone = "emerald",
  eyebrow = "Timeline",
}) {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDay, setSelectedDay] = useState(null);

  const eventsByDate = useMemo(() => {
    const map = {};
    for (const ev of events || []) {
      const key = ev.date;
      if (!key) continue;
      if (!map[key]) map[key] = { types: new Set(), labels: [] };
      const types = ev.types || (ev.type ? [ev.type] : []);
      for (const t of types) map[key].types.add(t);
      if (ev.label) map[key].labels.push(ev.label);
    }
    return map;
  }, [events]);

  const upcoming = useMemo(() => {
    const today = localIso();
    return (events || [])
      .filter((e) => e.date && e.date >= today)
      .map((e) => ({ ...e, types: e.types || (e.type ? [e.type] : []) }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
  }, [events]);

  const monthCells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startWeekday = first.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ day: d, iso });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
  const todayIso = localIso(now);

  const shiftMonth = (delta) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
    setSelectedDay(null);
  };

  const selectedInfo = selectedDay ? eventsByDate[selectedDay] : null;

  return (
    <Panel tone={tone} className="stack">
      <PanelHead
        eyebrow={eyebrow}
        title={title}
        sub={subtitle}
        tools={
          <div className="row" style={{ gap: 2 }}>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => shiftMonth(-1)} aria-label="Previous month">
              <ChevronLeft size={16} />
            </button>
            <span className="t-label" style={{ minWidth: 118, textAlign: "center", color: "var(--ink-1)" }}>
              {monthLabel}
            </span>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => shiftMonth(1)} aria-label="Next month">
              <ChevronRight size={16} />
            </button>
          </div>
        }
      />

      <div className="cal-grid" role="grid" aria-label={monthLabel}>
        {WEEKDAYS.map((w) => (
          <div key={w} className="cal-dow t-label">
            {w}
          </div>
        ))}
        {monthCells.map((cell, idx) => {
          if (!cell) return <div key={`e-${idx}`} />;
          const info = eventsByDate[cell.iso];
          const isToday = cell.iso === todayIso;
          const isSelected = cell.iso === selectedDay;
          const dotTypes = info ? Array.from(info.types) : [];
          return (
            <button
              key={cell.iso}
              type="button"
              className={`cal-cell ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""} ${dotTypes.length ? "has-events" : ""}`}
              onClick={() => setSelectedDay(isSelected ? null : cell.iso)}
              aria-label={`${cell.iso}${dotTypes.length ? `, ${dotTypes.length} event type(s)` : ""}`}
              aria-pressed={isSelected}
            >
              <span className="cal-num">{cell.day}</span>
              <span className="cal-dots">
                {dotTypes.slice(0, 3).map((t) => (
                  <i key={t} style={{ background: DOT[t]?.color || "var(--ink-3)" }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {selectedDay && (
        <div className="cal-detail" role="status">
          <b className="t-metric" style={{ fontSize: 14 }}>{selectedDay}</b>
          <span>
            {selectedInfo ? (
              selectedInfo.labels.length > 0 ? (
                selectedInfo.labels.join(" · ")
              ) : (
                Array.from(selectedInfo.types)
                  .map((t) => DOT[t]?.label || t)
                  .join(", ")
              )
            ) : (
              <span className="muted">No recorded events on this date.</span>
            )}
          </span>
        </div>
      )}

      {upcoming.length > 0 && (
        <div>
          <div className="t-label" style={{ marginBottom: 10 }}>
            <CalendarDays size={12} style={{ verticalAlign: -1, marginRight: 6 }} />
            Next on the timeline
          </div>
          <ol className="tl-spine">
            {upcoming.map((e, i) => {
              const t = e.types[0];
              return (
                <li key={`${e.date}-${i}`} className="tl-item" style={{ "--node": DOT[t]?.color || "var(--ink-3)" }}>
                  <span className="tl-node" />
                  <div className="grow">
                    <div className="tl-title">{e.label || DOT[t]?.label || "Event"}</div>
                    <div className="tl-sub">
                      {e.date} · {relLabel(e.date)} · {DOT[t]?.label || t}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div className="row-wrap" style={{ gap: 14 }}>
        {legendKeys.map((k) => {
          const item = DOT[k];
          if (!item) return null;
          return (
            <span key={k} className="legend-key">
              <i style={{ background: item.color }} /> {item.label}
            </span>
          );
        })}
      </div>
    </Panel>
  );
}
