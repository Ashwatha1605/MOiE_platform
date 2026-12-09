import React, { useState } from "react";
import { Gauge, Plus } from "lucide-react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import { SegMeter } from "../../ui/Meters";
import { Empty, PageHead, Panel, PanelHead, Tag } from "../../ui/Panel";
import { TOOLTIP_STYLE } from "../../ui/chartTheme";
import { MASTERY_TIERS, masteryTier } from "../../lib/gamification";

export default function Skills({ skills, addSkill, skillValue, setSkill }) {
  const [name, setName] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (await addSkill(name)) setName("");
  };

  const radar = skills.map((s) => ({ skill: s.track_name, value: skillValue(s) }));

  return (
    <div className="stack-lg">
      <PageHead
        tone="emerald"
        eyebrow="Personal · Skills"
        title="Skill matrix"
        sub="Rate yourself honestly. Drag a slider to self-assess — mastery tiers update as your rating climbs."
      />

      <Panel tone="emerald">
        <form onSubmit={submit} className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <input
            className="input-field grow"
            style={{ minWidth: 220 }}
            placeholder="Add a self-rated skill (e.g. System Design, Public Speaking)…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="New skill name"
          />
          <button type="submit" className="btn btn-emerald" disabled={!name.trim()}>
            <Plus size={15} /> Track skill
          </button>
        </form>
      </Panel>

      {skills.length === 0 ? (
        <Empty icon={Gauge} tone="emerald" title="No skills tracked yet">
          Add any private skill above, then slide to rate it. Skills you track earn XP toward your level.
        </Empty>
      ) : (
        <div className="split-2-1">
          <div className="grid-2" style={{ gap: 16, alignContent: "start" }}>
            {skills.map((s) => {
              const pct = skillValue(s);
              const tier = masteryTier(pct);
              return (
                <Panel key={s.id} tone={tier.tone} className="stack" compact>
                  <div className="row-between">
                    <h3 style={{ fontSize: "1rem" }}>{s.track_name}</h3>
                    <Tag tone={tier.tone}>{tier.label}</Tag>
                  </div>
                  <div className="row" style={{ gap: 12 }}>
                    <b className="t-metric" style={{ fontSize: 32 }}>{pct}</b>
                    <span className="t-label">/ 100 · {s.xp_points ?? 0} XP</span>
                  </div>
                  <SegMeter value={pct} segments={24} tone={tier.tone} size="lg" label={`${s.track_name} mastery`} />
                  <label className="stack-sm" style={{ gap: 4 }}>
                    <span className="t-label">Self-assessment</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={pct}
                      style={{ "--pct": `${pct}%` }}
                      onChange={(e) => setSkill(s, Number(e.target.value))}
                      aria-label={`${s.track_name} self-assessment`}
                      aria-valuetext={`${pct} percent, ${tier.label}`}
                    />
                  </label>
                </Panel>
              );
            })}
          </div>

          <div className="stack">
            {skills.length >= 3 && (
              <Panel tone="violet">
                <PanelHead eyebrow="Profile shape" title="Skill radar" />
                <div style={{ width: "100%", height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radar} outerRadius="70%">
                      <PolarGrid stroke="rgba(140,160,255,0.16)" />
                      <PolarAngleAxis dataKey="skill" tick={{ fontSize: 10.5, fill: "#a9b4d0" }} />
                      <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                      <Radar dataKey="value" name="Self-rated" stroke="#a78bfa" strokeWidth={2} fill="#8b5cf6" fillOpacity={0.3} animationDuration={700} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            )}
            <Panel tone="amber" compact>
              <PanelHead eyebrow="Mastery ladder" title="Tiers" />
              <ul className="ladder">
                {MASTERY_TIERS.map((t) => (
                  <li key={t.label} data-tone={t.tone}>
                    <span className="dot" />
                    <b>{t.label}</b>
                    <span className="t-small">{t.min}%+</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
