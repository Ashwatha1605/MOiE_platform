import React, { useMemo, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";

const DOT_PALETTE = {
  dsr_submitted: { color: "#10b981", label: "DSR" },
  task_completed: { color: "#4f46e5", label: "Task" },
  blocker_reported: { color: "#ef4444", label: "Blocker" },
  course_due: { color: "#f59e0b", label: "Course" },
  milestone: { color: "#7c3aed", label: "Milestone" },
  goal_target: { color: "#7c3aed", label: "Target Date" },
  reflection: { color: "#10b981", label: "Reflection" },
  standup: { color: "#4f46e5", label: "Standup" },
  wsr: { color: "#f59e0b", label: "WSR" },
  feedback: { color: "#10b981", label: "15d Pulse" },
};

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export default function ActivityCalendarCard({
  title = "Activity Calendar",
  subtitle = "",
  events = [],
  legendKeys = ["dsr_submitted", "task_completed", "blocker_reported", "milestone"],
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

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;

  const shiftMonth = (delta) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
    setSelectedDay(null);
  };

  const selectedInfo = selectedDay ? eventsByDate[selectedDay] : null;

  return (
    <div className="card card-mint" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card-header" style={{ marginBottom: 0 }}>
        <div>
          <h3 className="card-title" style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <CalendarIcon size={16} color="#10b981" /> {title}
          </h3>
          {subtitle && <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{subtitle}</div>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button type="button" className="btn btn-ghost" style={{ padding: 5 }} onClick={() => shiftMonth(-1)}>
            <ChevronLeft size={15} />
          </button>
          <span style={{ fontSize: 12, fontWeight: 700, minWidth: 108, textAlign: "center" }}>{monthLabel}</span>
          <button type="button" className="btn btn-ghost" style={{ padding: 5 }} onClick={() => shiftMonth(1)}>
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, textAlign: "center" }}>
        {WEEKDAYS.map((w) => (
          <div key={w} style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", paddingBottom: 4 }}>
            {w}
          </div>
        ))}
        {monthCells.map((cell, idx) => {
          if (!cell) return <div key={`empty-${idx}`} />;
          const info = eventsByDate[cell.iso];
          const isToday = cell.iso === todayIso;
          const isSelected = cell.iso === selectedDay;
          const dotTypes = info ? Array.from(info.types) : [];
          return (
            <button
              key={cell.iso}
              type="button"
              onClick={() => setSelectedDay(cell.iso)}
              style={{
                border: isSelected
                  ? "1.5px solid #10b981"
                  : isToday
                  ? "1.5px solid #818cf8"
                  : "1px solid rgba(255,255,255,0.05)",
                background: isSelected
                  ? "rgba(16,185,129,0.20)"
                  : isToday
                  ? "rgba(99,102,241,0.22)"
                  : "#16161e",
                borderRadius: 9,
                padding: "6px 2px 5px",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 3,
                minHeight: 38,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: isToday ? 800 : 600, color: "var(--text-primary)" }}>
                {cell.day}
              </span>
              <div style={{ display: "flex", gap: 3, minHeight: 6 }}>
                {dotTypes.slice(0, 3).map((t) => (
                  <span
                    key={t}
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      background: DOT_PALETTE[t]?.color || "#64748b",
                    }}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Day Strip */}
      {selectedDay && (
        <div
          style={{
            background: "#16161e",
            borderRadius: 10,
            padding: "8px 11px",
            fontSize: 12,
            border: "1px solid var(--border-subtle)",
          }}
        >
          <strong>{selectedDay}:</strong>{" "}
          {selectedInfo ? (
            <span>
              {selectedInfo.labels.length > 0
                ? selectedInfo.labels.join(" · ")
                : Array.from(selectedInfo.types)
                    .map((t) => DOT_PALETTE[t]?.label || t)
                    .join(", ")}
            </span>
          ) : (
            <span style={{ color: "var(--text-muted)" }}>No recorded events on this date.</span>
          )}
        </div>
      )}

      {/* Legend */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11, color: "var(--text-secondary)", paddingTop: 2 }}>
        {legendKeys.map((k) => {
          const item = DOT_PALETTE[k];
          if (!item) return null;
          return (
            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: item.color }} />
              {item.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
