import React from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";

const cx = (...a) => a.filter(Boolean).join(" ");

/** Futuristic panel with corner brackets. `tone` = violet | cyan | emerald | amber | rose. */
export function Panel({
  as: Tag = "section",
  tone,
  hero,
  glass,
  interactive,
  compact,
  flush,
  className,
  children,
  ...rest
}) {
  return (
    <Tag
      className={cx("panel", hero && "is-hero", glass && "is-glass", interactive && "is-interactive", compact && "is-compact", flush && "is-flush", className)}
      data-tone={tone}
      {...rest}
    >
      {hero && <span className="hero-grid" aria-hidden="true" />}
      {children}
    </Tag>
  );
}

export function PanelHead({ eyebrow, title, sub, tools, level = 3 }) {
  const H = `h${level}`;
  return (
    <header className="panel-head">
      <div className="titles">
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        {title && <H>{title}</H>}
        {sub && <div className="sub">{sub}</div>}
      </div>
      {tools && <div className="tools">{tools}</div>}
    </header>
  );
}

/** Page title block shown at the top of every section. */
export function PageHead({ eyebrow, title, sub, actions, tone }) {
  return (
    <header className="page-head" data-tone={tone}>
      <div className="ph-text">
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="ph-actions">{actions}</div>}
    </header>
  );
}

/** HUD metric: LABEL / big numeral / hint */
export function Metric({ label, value, unit, icon: Icon, tone = "cyan", hint, children }) {
  return (
    <div className="metric" data-tone={tone}>
      <div className="m-top">
        <span className="t-label">{label}</span>
        {Icon && <Icon size={16} className="m-icon" aria-hidden="true" />}
      </div>
      <div className="m-val">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {hint && <div className="m-hint">{hint}</div>}
      {children}
    </div>
  );
}

export function Tag({ tone = "slate", soft, icon: Icon, children, className, ...rest }) {
  return (
    <span className={cx("tag", soft && "is-soft", className)} data-tone={tone} {...rest}>
      {Icon && <Icon size={11} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function Empty({ icon: Icon = Info, title, children, action, tone = "cyan" }) {
  return (
    <div className="empty" data-tone={tone} style={{ "--tone-rgb": undefined }}>
      <span className="e-icon">
        <Icon size={20} />
      </span>
      {title && <h4>{title}</h4>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Inline feedback: success (default) | info | warn | error */
export function Notice({ kind = "success", onClose, children }) {
  const Icon = kind === "error" || kind === "warn" ? AlertTriangle : kind === "info" ? Info : CheckCircle2;
  return (
    <div className={cx("notice", kind === "error" && "is-error", kind === "warn" && "is-warn", kind === "info" && "is-info")} role={kind === "error" ? "alert" : "status"}>
      <Icon size={16} style={{ flex: "none", marginTop: 2 }} />
      <div className="grow">{children}</div>
      {onClose && (
        <button type="button" className="btn btn-ghost btn-xs" onClick={onClose} aria-label="Dismiss">
          <X size={13} />
        </button>
      )}
    </div>
  );
}

export function Loading({ label = "Syncing" }) {
  return (
    <div className="loading-block" role="status">
      <Loader2 size={18} className="spin" />
      <span>{label}…</span>
    </div>
  );
}

/** Skeleton stack shown while a section loads — keeps layout stable. */
export function SkeletonPage() {
  return (
    <div className="stack-lg" aria-busy="true" aria-label="Loading">
      <div className="skeleton" style={{ height: 56, width: "46%" }} />
      <div className="grid-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton" style={{ height: 104 }} />
        ))}
      </div>
      <div className="grid-2">
        <div className="skeleton" style={{ height: 260 }} />
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    </div>
  );
}
