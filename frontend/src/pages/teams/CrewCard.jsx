import React from "react";
import { Flame, FolderOpen, MessageSquare, ShieldAlert, UserPlus } from "lucide-react";
import { Avatar } from "../../ui/Rank";
import { Ring, SegMeter } from "../../ui/Meters";
import { Panel, Tag } from "../../ui/Panel";

export const badgeTone = (badge) =>
  badge === "Pending Onboarding" ? "amber" : badge === "Blocked" ? "rose" : badge === "15-Day Feedback Due" ? "violet" : "emerald";

export const roleLine = (t) => {
  const base = t.subject_role === "project_lead" ? "Project lead" : "QA tester";
  return t.experience_tier ? `${t.experience_tier} tier · ${base}` : base;
};

/** One teammate = one profile panel. Pending teammates get an Onboard call-to-action. */
export default function CrewCard({ t, onOnboard, onOpen, onAsk }) {
  const pending = t.onboarding_status !== "active";
  const tone = badgeTone(t.status_badge);
  const tasksPct = t.weekly_tasks_total > 0 ? Math.round((t.weekly_tasks_submitted / t.weekly_tasks_total) * 100) : 0;

  return (
    <Panel tone={tone} interactive className="crew-card">
      <div className="crew-head">
        <Avatar name={t.name} size={52} tone={tone} presence={t.presence_status} />
        <div className="stack-sm grow" style={{ gap: 2 }}>
          <b className="crew-name">{t.name}</b>
          <span className="t-small">{roleLine(t)}</span>
          <span className="t-label" style={{ color: "var(--ink-3)" }}>{t.project_code} · {t.project_name}</span>
        </div>
        <Ring value={t.career_progress_pct || 0} size={58} stroke={6} tone={tone} label={`${t.career_progress_pct || 0}%`} />
      </div>

      <div className="row-wrap">
        <Tag tone={tone}>{t.status_badge}</Tag>
        {t.dsr_streak_days > 0 && <Tag tone="amber" icon={Flame}>{t.dsr_streak_days}d DSR</Tag>}
        {t.blockers_count > 0 && <Tag tone="rose" icon={ShieldAlert}>{t.blockers_count} blocker{t.blockers_count > 1 ? "s" : ""}</Tag>}
      </div>

      <div className="stack-sm" style={{ gap: 8 }}>
        <div className="row-between">
          <span className="t-label">Weekly tasks</span>
          <span className="t-small tabular"><b style={{ color: "var(--ink-1)" }}>{t.weekly_tasks_submitted}/{t.weekly_tasks_total}</b></span>
        </div>
        <SegMeter value={tasksPct} segments={16} tone={tone} size="sm" label={`${t.name} weekly task completion`} />
        <div className="row-between">
          <span className="t-label">Capacity</span>
          <span className="t-small tabular"><b style={{ color: "var(--ink-1)" }}>{t.allocation_pct}%</b></span>
        </div>
      </div>

      {t.growth_focus_tags?.length > 0 && (
        <div className="row-wrap" style={{ gap: 5 }}>
          {t.growth_focus_tags.slice(0, 3).map((g) => (
            <Tag key={g} tone="slate" soft>{g}</Tag>
          ))}
        </div>
      )}

      <div className="row" style={{ gap: 8, marginTop: "auto" }}>
        {pending ? (
          <button type="button" className="btn btn-primary grow" onClick={onOnboard}>
            <UserPlus size={14} /> {t.subject_role === "project_lead" ? "Onboard lead" : "Onboard tester"}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-primary grow" onClick={onOpen}>
              <FolderOpen size={14} /> Open profile
            </button>
            <button type="button" className="btn btn-secondary" onClick={onAsk} aria-label={`Ask MOiE about ${t.name}`}>
              <MessageSquare size={14} /> Ask
            </button>
          </>
        )}
      </div>
    </Panel>
  );
}
