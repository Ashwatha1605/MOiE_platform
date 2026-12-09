import React, { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { clamp, initials } from "../lib/gamification";

const HEX = "M60 3 L115 34 L115 98 L60 129 L5 98 L5 34 Z";

/** Hexagonal rank emblem with an XP arc tracing the outline. */
export function RankEmblem({ level = 1, pct = 0, size = 124, tone = "violet", caption = "LEVEL" }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setV(clamp(pct)));
    return () => cancelAnimationFrame(id);
  }, [pct]);

  return (
    <div
      className="rank-emblem"
      data-tone={tone}
      style={{ width: size, height: size * 1.1, "--em-size": `${size}px` }}
      role="img"
      aria-label={`Level ${level}, ${Math.round(clamp(pct))} percent to next level`}
    >
      <svg viewBox="0 0 120 132" width={size} height={size * 1.1}>
        <defs>
          <linearGradient id={`emFill-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={`rgba(var(--tone-rgb), 0.28)`} />
            <stop offset="100%" stopColor="rgba(6,10,24,0.95)" />
          </linearGradient>
        </defs>
        <path d={HEX} fill={`url(#emFill-${tone})`} />
        <path d={HEX} fill="none" stroke="rgba(140,160,255,0.16)" strokeWidth="3" />
        <path
          className="xp-arc"
          d={HEX}
          fill="none"
          stroke="var(--tone)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength="100"
          strokeDasharray="100"
          strokeDashoffset={100 - v}
        />
        <path
          d="M60 17 L103 41 L103 91 L60 115 L17 91 L17 41 Z"
          fill="none"
          stroke="rgba(140,160,255,0.14)"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
      </svg>
      <div className="rank-num">
        <div>
          <span>{caption}</span>
          <b>{String(level).padStart(2, "0")}</b>
        </div>
      </div>
    </div>
  );
}

/** Marks a value as computed in the UI rather than stored on the server. */
export function DerivedNote({ children = "Derived on this device" }) {
  return (
    <span
      className="derived-note"
      title="Calculated in your browser from your real tasks, missions and skills. Not stored on the server yet."
    >
      <Info size={11} /> {children}
    </span>
  );
}

/** Hex avatar with optional presence dot. */
export function Avatar({ name, size = 38, tone = "violet", presence }) {
  return (
    <span className="avatar-wrap">
      <span className="avatar" data-tone={tone} style={{ "--av": `${size}px` }} aria-hidden="true">
        <span>{initials(name)}</span>
      </span>
      {presence && <span className={`presence ${presence === "available" ? "" : "away"}`} title={`Presence: ${presence}`} />}
    </span>
  );
}
