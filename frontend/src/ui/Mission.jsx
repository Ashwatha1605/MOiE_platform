import React, { useRef, useState } from "react";
import { Calendar, Check, Loader2, Sparkles, Target, Trash2, Wand2 } from "lucide-react";
import { SegMeter } from "./Meters";
import { Tag } from "./Panel";
import {
  PERSONAL_XP_RULES,
  STATUS_LABEL,
  dueInfo,
  missionCode,
  missionStatus,
  urgencyLevel,
} from "../lib/gamification";

/** Category → tone, so categories read at a glance without a rainbow of custom colours. */
const CATEGORY_TONE = {
  "Self Growth": "violet",
  Learning: "violet",
  Mindfulness: "violet",
  Gaming: "violet",
  "Gaming & Esports": "violet",
  Course: "cyan",
  Focus: "cyan",
  "Focus & Productivity": "cyan",
  Nutrition: "emerald",
  "Health & Nutrition": "emerald",
  Products: "emerald",
  "Gear Setup": "emerald",
  Finance: "emerald",
  Practice: "amber",
  Fitness: "amber",
  Skincare: "rose",
  "Skincare & Wellness": "rose",
  Health: "rose",
  Reflection: "violet",
};
export const categoryTone = (c) => CATEGORY_TONE[c] || "slate";

const DUE_TONE = { overdue: "rose", today: "amber", soon: "amber", normal: "slate", done: "slate" };

/** Deadline tag + urgency pips. */
export function DueTag({ iso, completed }) {
  const info = dueInfo(iso, completed);
  if (!info) return null;
  return (
    <Tag tone={DUE_TONE[info.tone]} soft icon={Calendar}>
      {info.label}
    </Tag>
  );
}

export function Urgency({ iso, completed }) {
  const level = urgencyLevel(iso, completed);
  if (!level) return null;
  const word = level === 3 ? "Critical" : level === 2 ? "High" : "Standard";
  return (
    <span className="urgency" data-level={level} title={`Urgency: ${word} (from deadline)`} role="img" aria-label={`Urgency ${word}`}>
      <i />
      <i />
      <i />
    </span>
  );
}

/**
 * MISSION card — reimagines a goal.
 * Real fields only: title, category, progress_pct, tasks_done/tasks_total, target_date.
 */
export function MissionCard({
  goal,
  index = 0,
  selected,
  onSelect,
  onAssign,
  assigning,
  disableAssign,
  mini,
}) {
  const status = missionStatus(goal);
  const total = goal.tasks_total || 0;
  const done = goal.tasks_done || 0;
  const pct = Math.round(Number(goal.progress_pct) || 0);
  const interactive = Boolean(onSelect);

  return (
    <article
      className={`panel mission ${mini ? "is-mini" : ""} ${selected ? "is-selected" : ""} ${interactive ? "is-interactive" : ""}`}
      data-status={status}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (interactive && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect();
        }
      }}
      tabIndex={interactive ? 0 : undefined}
      role={interactive ? "button" : undefined}
      aria-pressed={interactive ? Boolean(selected) : undefined}
    >
      <span className="m-rail" aria-hidden="true" />

      <div className="row-between" style={{ gap: 8 }}>
        <span className="m-code">{missionCode(index)}</span>
        <Tag tone={status === "completed" ? "emerald" : status === "active" ? "violet" : "amber"}>{STATUS_LABEL[status]}</Tag>
      </div>

      <h3>{goal.title}</h3>

      <dl className="kv" style={{ margin: 0 }}>
        <dt>Class</dt>
        <dd>
          <Tag tone={categoryTone(goal.category)} soft>
            {goal.category || "Personal"}
          </Tag>
        </dd>

        <dt>Objectives</dt>
        <dd className="tabular">{total > 0 ? `${done} / ${total} completed` : "None assigned yet"}</dd>

        <dt>Progress</dt>
        <dd>
          <div className="row" style={{ gap: 10 }}>
            <div className="grow">
              <SegMeter value={pct} segments={mini ? 16 : 20} tone={status === "completed" ? "emerald" : "violet"} label={`${goal.title} progress`} />
            </div>
            <b className="t-metric" style={{ fontSize: 15, minWidth: 38, textAlign: "right" }}>{pct}%</b>
          </div>
        </dd>

        <dt>Deadline</dt>
        <dd className="row-wrap">
          {goal.target_date ? (
            <>
              <DueTag iso={goal.target_date} completed={status === "completed"} />
              <Urgency iso={goal.target_date} completed={status === "completed"} />
            </>
          ) : (
            <span className="muted">Self-paced</span>
          )}
        </dd>
      </dl>

      {onAssign && status !== "completed" && (
        <div className="row-between" style={{ marginTop: 2 }}>
          <span className="t-small">{selected ? "Filtering objectives ✓" : "Select to filter objectives"}</span>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            disabled={disableAssign}
            onClick={(e) => {
              e.stopPropagation();
              onAssign(goal, e);
            }}
          >
            {assigning ? <Loader2 size={12} className="spin" /> : <Wand2 size={12} />}
            {assigning ? "Assigning…" : "MOiE assign objectives"}
          </button>
        </div>
      )}
    </article>
  );
}

/**
 * OBJECTIVE row — reimagines a personal task.
 * Completing one floats a "+10 XP" reward (derived; see lib/gamification.js).
 */
export function Objective({ task, onToggle, onDelete, onPickGoal, activeGoalId }) {
  const [pop, setPop] = useState(false);
  const timer = useRef(null);
  const isMoie = task.source === "agent_suggested";

  const toggle = () => {
    if (!task.is_completed) {
      setPop(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setPop(false), 1100);
    }
    onToggle(task);
  };

  return (
    <div className={`objective ${task.is_completed ? "is-done" : ""} ${isMoie ? "is-moie" : ""}`} style={{ position: "relative" }}>
      <button
        type="button"
        className="check"
        onClick={toggle}
        aria-label={task.is_completed ? `Mark “${task.title}” incomplete` : `Complete “${task.title}”`}
        aria-pressed={task.is_completed}
      >
        <Check size={14} strokeWidth={3.2} />
      </button>
      {pop && (
        <span className="xp-float" style={{ left: 8, top: -6 }} aria-hidden="true">
          +{PERSONAL_XP_RULES.task} XP
        </span>
      )}

      <div className="grow">
        <div className="o-title" onClick={toggle}>
          {task.title}
        </div>
        <div className="o-meta">
          {isMoie ? (
            <Tag tone="violet" icon={Sparkles}>
              MOiE assigned
            </Tag>
          ) : (
            <Tag tone="slate">Self</Tag>
          )}
          {task.category && (
            <Tag tone={categoryTone(task.category)} soft>
              {task.category}
            </Tag>
          )}
          {task.goal_title && (
            <button
              type="button"
              className="tag is-soft"
              data-tone="violet"
              style={{ cursor: "pointer", maxWidth: 200, overflow: "hidden" }}
              onClick={() => onPickGoal && onPickGoal(activeGoalId === task.goal_id ? "all" : task.goal_id)}
              title={`Mission: ${task.goal_title}`}
            >
              <Target size={11} style={{ flex: "none" }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{task.goal_title}</span>
            </button>
          )}
          <DueTag iso={task.due_date} completed={task.is_completed} />
          <Urgency iso={task.due_date} completed={task.is_completed} />
        </div>
      </div>

      {onDelete && (
        <button type="button" className="btn btn-ghost btn-danger btn-icon btn-xs o-del" onClick={() => onDelete(task.id)} aria-label={`Delete “${task.title}”`}>
          <Trash2 size={14} />
        </button>
      )}
    </div>
  );
}
