import React from "react";
import {
  Bug,
  Crown,
  Flag,
  Flame,
  Gauge,
  GraduationCap,
  Layers,
  Lock,
  Medal as MedalIcon,
  Scale,
  Sparkles,
  Target,
  Trophy,
  Users,
  Zap,
} from "lucide-react";

const ICONS = {
  flag: Flag,
  zap: Zap,
  trophy: Trophy,
  target: Target,
  medal: MedalIcon,
  sparkles: Sparkles,
  flame: Flame,
  gauge: Gauge,
  crown: Crown,
  layers: Layers,
  bug: Bug,
  graduation: GraduationCap,
  users: Users,
  scale: Scale,
};

/**
 * Achievement medal. Locked medals show the real criterion and progress toward it,
 * so a locked badge always tells you exactly what to do.
 */
export default function Medal({ item, fresh }) {
  const Icon = ICONS[item.icon] || Trophy;
  const locked = !item.unlocked;
  return (
    <div
      className={`medal ${locked ? "is-locked" : ""} ${fresh ? "is-fresh" : ""}`}
      data-tone={item.tone}
      title={`${item.name} — ${item.desc}`}
    >
      <div className="hex" style={{ "--hs": "60px" }}>
        {locked ? <Lock size={20} /> : <Icon size={24} />}
      </div>
      <div className="m-name">{item.name}</div>
      <div className="m-desc">{item.desc}</div>
      {item.target !== undefined && (
        <div className="t-label tabular" style={{ color: locked ? "var(--ink-3)" : "var(--tone)" }}>
          {locked ? `${item.progress} / ${item.target}` : "Unlocked"}
        </div>
      )}
      {item.readout && !item.target && (
        <div className="t-label tabular" style={{ color: locked ? "var(--ink-3)" : "var(--tone)" }}>
          {item.readout}
        </div>
      )}
    </div>
  );
}
