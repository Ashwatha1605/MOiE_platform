import React, { useEffect, useState } from "react";
import { clamp } from "../lib/gamification";

/** Animates 0 → value on mount, and between values afterwards (CSS transitions do the tweening). */
function useSettled(value) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setV(clamp(value)));
    return () => cancelAnimationFrame(id);
  }, [value]);
  return v;
}

/**
 * Segmented HUD meter  ████████░░
 * `value` is 0–100 (or 0–max). Segments light up in a short stagger.
 */
export function SegMeter({ value = 0, max = 100, segments = 20, tone = "emerald", size, label, className = "" }) {
  const pct = clamp((Number(value) / (Number(max) || 1)) * 100);
  const filled = Math.round((pct / 100) * segments);
  return (
    <div
      className={`seg-meter ${size === "lg" ? "is-lg" : size === "sm" ? "is-sm" : ""} ${className}`}
      data-tone={tone}
      style={{ "--n": segments }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
    >
      {Array.from({ length: segments }, (_, i) => (
        <i
          key={i}
          className={`seg${i < filled ? " on" : ""}${i === filled - 1 ? " edge" : ""}`}
          style={{ "--i": i }}
        />
      ))}
    </div>
  );
}

/** Continuous bar with a spring-settled fill. */
export function Bar({ value = 0, tone = "violet", thick, thin, label, className = "" }) {
  const v = useSettled(value);
  return (
    <div
      className={`bar ${thick ? "is-thick" : ""} ${thin ? "is-thin" : ""} ${className}`}
      data-tone={tone}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamp(value))}
      aria-label={label}
    >
      <i style={{ width: `${v}%` }} />
    </div>
  );
}

/** Circular gauge. `children` replaces the default centre text. */
export function Ring({ value = 0, size = 96, stroke = 8, tone = "emerald", label, sub, children, className = "" }) {
  const v = useSettled(value);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg
      className={`ring-svg ${className}`}
      data-tone={tone}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={`${label || "Progress"} ${Math.round(clamp(value))} percent`}
      style={{ flex: "none" }}
    >
      <circle className="trk" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
      <circle
        className="val"
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - v / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      {children ?? (
        <>
          <text x="50%" y={sub ? "47%" : "52%"} textAnchor="middle" dominantBaseline="middle" fontSize={size * 0.26}>
            {label ?? `${Math.round(clamp(value))}`}
          </text>
          {sub && (
            <text
              x="50%"
              y="68%"
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={size * 0.1}
              style={{ fill: "var(--ink-3)", letterSpacing: "0.16em", textTransform: "uppercase" }}
            >
              {sub}
            </text>
          )}
        </>
      )}
    </svg>
  );
}
