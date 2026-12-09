import React from "react";

/** Shared Recharts styling so every chart in the product looks like one instrument cluster. */

export const TOOLTIP_STYLE = {
  backgroundColor: "rgba(8, 13, 28, 0.96)",
  border: "1px solid rgba(140, 160, 255, 0.28)",
  borderRadius: 8,
  color: "#eef2ff",
  fontSize: 12,
  fontFamily: "var(--font-body)",
  boxShadow: "0 18px 40px -12px rgba(0,0,0,0.8)",
  padding: "8px 12px",
};

export const AXIS_TICK = { fontSize: 11, fill: "#6f7b9f", fontFamily: "var(--font-hud)", letterSpacing: "0.06em" };
export const GRID_STROKE = "rgba(140,160,255,0.08)";
export const CURSOR_FILL = { fill: "rgba(139,92,246,0.08)" };
export const LEGEND_STYLE = { fontSize: 12, color: "#a9b4d0" };

/** Vertical gradient fills reused across bar charts. */
export function ChartGradients({ idPrefix = "g" }) {
  return (
    <defs>
      <linearGradient id={`${idPrefix}-violet`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#c4b5fd" />
        <stop offset="100%" stopColor="#6d44e6" />
      </linearGradient>
      <linearGradient id={`${idPrefix}-cyan`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#7defff" />
        <stop offset="100%" stopColor="#0aa0c0" />
      </linearGradient>
      <linearGradient id={`${idPrefix}-emerald`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#6ef0bd" />
        <stop offset="100%" stopColor="#0f9d72" />
      </linearGradient>
      <linearGradient id={`${idPrefix}-amber`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fde68a" />
        <stop offset="100%" stopColor="#d98a06" />
      </linearGradient>
      <linearGradient id={`${idPrefix}-rose`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fda4af" />
        <stop offset="100%" stopColor="#d6314f" />
      </linearGradient>
    </defs>
  );
}
