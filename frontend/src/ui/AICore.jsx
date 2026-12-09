import React from "react";

/**
 * The MOiE AI companion: an energy core with orbiting rings.
 *
 * state:
 *   idle       slow breathing
 *   thinking   rings accelerate, core shifts cooler
 *   responding sonar ripples while text streams in
 *   standby    desaturated, motionless (feature locked / offline)
 *
 * Pure CSS (transform / opacity only), so it is cheap to keep on screen.
 */
export default function AICore({ size = 64, state = "idle", className = "", label }) {
  return (
    <div
      className={`ai-core ${size <= 48 ? "is-sm" : ""} ${className}`}
      data-state={state}
      style={{ "--core": `${size}px` }}
      role="img"
      aria-label={label || `MOiE AI core, ${state}`}
    >
      <span className="halo" />
      <span className="ring r2" />
      <span className="ring" />
      <span className="ring r3" />
      <span className="wave" />
      <span className="wave w2" />
      <span className="orb" />
    </div>
  );
}
