import React from "react";
import { CheckCircle2 } from "lucide-react";
import Medal from "../../ui/Medal";
import { Ring } from "../../ui/Meters";
import { Empty, PageHead, Panel } from "../../ui/Panel";
import { DerivedNote, RankEmblem } from "../../ui/Rank";
import { missionCode, missionStatus, shortDate } from "../../lib/gamification";

const GROUPS = [
  { id: "Milestones", eyebrow: "Milestone unlocks", tone: "cyan" },
  { id: "Streaks", eyebrow: "Streak rewards", tone: "amber" },
  { id: "Mastery", eyebrow: "Skill mastery", tone: "violet" },
];

export default function Achievements({ achievements, freshAchievements, profile, goals }) {
  const unlocked = achievements.filter((a) => a.unlocked).length;
  const pct = Math.round((unlocked / achievements.length) * 100);
  const cleared = goals.filter((g) => missionStatus(g) === "completed");

  return (
    <div className="stack-lg">
      <PageHead
        tone="amber"
        eyebrow="Personal · Achievements"
        title="Achievement centre"
        sub="Every medal is tied to something you actually did. Locked medals show exactly what unlocks them."
      />

      <Panel hero tone="amber">
        <div className="row" style={{ gap: 28, flexWrap: "wrap" }}>
          <RankEmblem level={profile.level} pct={profile.pct} size={112} tone="amber" />
          <div className="stack" style={{ gap: 8, flex: "1 1 240px" }}>
            <span className="eyebrow">Operator record</span>
            <div className="rank-title">{profile.rank}</div>
            <div className="t-body">
              {unlocked} of {achievements.length} medals unlocked · {profile.xp.toLocaleString()} XP · {profile.streak}-day streak
            </div>
            <DerivedNote>Unlock state is calculated live; history isn’t stored yet</DerivedNote>
          </div>
          <Ring value={pct} size={104} tone="amber" label={`${unlocked}/${achievements.length}`} sub="Unlocked" />
        </div>
      </Panel>

      {GROUPS.map((g) => {
        const list = achievements.filter((a) => a.group === g.id);
        return (
          <section key={g.id} className="stack">
            <div className="row-between">
              <span className="eyebrow" data-tone={g.tone}>{g.eyebrow}</span>
              <span className="t-label">{list.filter((a) => a.unlocked).length} / {list.length}</span>
            </div>
            <div className="medal-grid stagger">
              {list.map((a) => (
                <Medal key={a.id} item={a} fresh={freshAchievements.includes(a.id)} />
              ))}
            </div>
          </section>
        );
      })}

      <section className="stack">
        <span className="eyebrow" data-tone="emerald">Completed challenge markers</span>
        {cleared.length === 0 ? (
          <Empty icon={CheckCircle2} tone="emerald" title="No completed missions yet">
            Bring any mission to 100% and it is logged here as a cleared challenge.
          </Empty>
        ) : (
          <div className="grid-3">
            {cleared.map((g) => (
              <Panel key={g.id} tone="emerald" compact className="row" style={{ gap: 12 }}>
                <CheckCircle2 size={22} color="var(--emerald-400)" style={{ flex: "none" }} />
                <div className="stack-sm" style={{ gap: 2 }}>
                  <span className="t-code" style={{ fontSize: 10, color: "var(--emerald-400)" }}>{missionCode(goals.indexOf(g))}</span>
                  <b style={{ fontSize: 13.5 }}>{g.title}</b>
                  <span className="t-small">{g.tasks_total || 0} objectives{g.target_date ? ` · target ${shortDate(g.target_date)}` : ""}</span>
                </div>
              </Panel>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
