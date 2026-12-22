import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bug,
  Check,
  Crown,
  FlaskConical,
  LoaderCircle,
  PlayCircle,
  Plus,
  Sparkles,
  Sprout,
  Swords,
  Target,
  Users,
  X,
  Zap,
} from "lucide-react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import { api } from "../api/client";
import { SegMeter, Ring } from "../ui/Meters";
import { Avatar } from "../ui/Rank";
import { TOOLTIP_STYLE, AXIS_TICK } from "../ui/chartTheme";
import { clamp, masteryTier } from "../lib/gamification";

/* ──────────────────────────────────────────────────────────────────────────
   Crew Calibration — the 13-dimension onboarding wizard, presented as a bank
   of HUD instruments. Presentation only: every instrument reads and writes the
   same `form` fields the wizard always has, and the submit payload is unchanged.
   ────────────────────────────────────────────────────────────────────────── */

const PROACTIVE_LABELS = ["Reactive", "Prompted", "Self-Starter", "Proactive", "Ownership Driver"];
const COMM_LABELS = ["Needs Clarity", "Developing", "Clear", "Articulate", "Executive Clarity"];
const BONDING_LABELS = ["Solo", "Cooperative", "Collaborative", "Team Glue", "Peer Mentor"];
const BUG_QUALITY_LABELS = ["Basic", "Reproducible", "Evidence-Rich", "Edge-Case", "Root-Cause"];
const RELIABILITY_LABELS = ["Needs Structure", "Guided", "Consistent", "Dependable", "Highly Reliable"];
const ADAPTABILITY_LABELS = ["Steady", "Open", "Agile", "Fast Mover", "Rapid Learner"];

const TIER_CARDS = [
  { id: "beginner", title: "Beginner", desc: "Guided foundations & walkthroughs", tone: "emerald", icon: Sprout },
  { id: "intermediate", title: "Intermediate", desc: "Independent ownership & automation", tone: "cyan", icon: Swords },
  { id: "advanced", title: "Advanced", desc: "Architecture depth & peer mentoring", tone: "violet", icon: Crown },
];

const LEARNING_STYLES = [
  { id: "video_courses", label: "Video Courses", icon: PlayCircle },
  { id: "hands_on_labs", label: "Hands-On Labs", icon: FlaskConical },
  { id: "pair_testing", label: "Pair Testing", icon: Users },
  { id: "docs_guides", label: "Docs & Guides", icon: BookOpen },
  { id: "bug_drills", label: "Bug Drills", icon: Bug },
];

const SOFT_FOCUS_TAGS = ["Communication", "Leadership Prep", "Automation", "Bug Quality", "Domain Mastery", "Team Bonding"];

const PROMPT_CHIPS = [
  { label: "+ Strengths", text: "Strengths: " },
  { label: "+ Blind Spots", text: "Blind Spots: " },
  { label: "+ Coaching Style", text: "Best Coaching Style: " },
  { label: "+ Career Ambition", text: "Career Ambition: " },
];

const WIZARD_STEPS = [
  { id: 1, title: "Performance & Habits", sub: "Productivity, habits & tier" },
  { id: 2, title: "Skills & QA Craft", sub: "Radar, domain & reliability" },
  { id: 3, title: "Learning & Focus", sub: "iTransform style, tags & notes" },
];

const LEVELS = [1, 2, 3, 4, 5];
const MAX_FOCUS = 3;

/* ── helpers ─────────────────────────────────────────────────────────────── */

/** Polar → cartesian, 0° = straight up, clockwise positive. */
const polar = (cx, cy, r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
};
const arcPath = (cx, cy, r, a0, a1) => {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};
const levelAngle = (value) => -90 + ((value - 1) / 4) * 180;

/**
 * Live "profile power" preview. It is just the mean of the ratings the lead is entering
 * on this screen, so they can see the shape of the profile fill in. It is never sent to
 * the server and is not an assessment.
 */
function profilePower(f) {
  const skills = Object.values(f.technical_skills_json || {}).map((n) => Number(n) || 0);
  const skillAvg = skills.length ? skills.reduce((a, b) => a + b, 0) / skills.length / 5 : 0;
  const parts = [
    (Number(f.productivity_target_pct) || 0) / 100,
    f.proactiveness_score / 5,
    f.communication_score / 5,
    f.team_bonding_score / 5,
    (Number(f.domain_knowledge_pct) || 0) / 100,
    f.bug_quality_score / 5,
    f.time_reliability_score / 5,
    f.adaptability_score / 5,
    skillAvg,
  ];
  return Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
}

/* ── shared instrument chrome ────────────────────────────────────────────── */

function Instrument({ n, title, tone = "violet", wide, aside, children }) {
  return (
    <section className={`ob-inst${wide ? " is-wide" : ""}`} data-tone={tone}>
      <header className="ob-inst-head">
        <span className="ob-n" aria-hidden="true">{String(n).padStart(2, "0")}</span>
        <h3>{title}</h3>
        {aside && <div className="ob-aside">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

function Readout({ value, max = 5, label, unit }) {
  return (
    <div className="ob-readout" aria-live="polite">
      <b>
        {value}
        <small>{unit ?? `/${max}`}</small>
      </b>
      <span>{label}</span>
    </div>
  );
}

/** 1–5 chip row — the keyboard / screen-reader control behind every gauge. */
function LevelChips({ value, onChange, label, labels }) {
  return (
    <div className="ob-chips" role="group" aria-label={label}>
      {LEVELS.map((n) => (
        <button
          key={n}
          type="button"
          className={`ob-chip${n === value ? " is-on" : n < value ? " is-lit" : ""}`}
          aria-pressed={n === value}
          aria-label={labels ? `${n} of 5, ${labels[n - 1]}` : `${n} of 5`}
          title={labels?.[n - 1]}
          onClick={() => onChange(n)}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/* ── 1. Productivity boost — dual-handle velocity track ──────────────────── */

function ProductivityBoostBar({ baseline, target, onChange }) {
  const trackRef = useRef(null);
  const [dragging, setDragging] = useState(null);
  const latest = useRef({ baseline, target, onChange });
  latest.current = { baseline, target, onChange };

  const pctFromX = (clientX) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return null;
    return Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
  };

  const apply = (pct, handle) => {
    const { baseline: b, target: t, onChange: cb } = latest.current;
    if (handle === "baseline") cb(Math.min(pct, t), t);
    else cb(b, Math.max(pct, b));
  };

  useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (e) => {
      const pct = pctFromX(e.clientX);
      if (pct != null) apply(pct, dragging);
    };
    const onUp = () => setDragging(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragging]);

  const onKey = (handle) => (e) => {
    const step = e.shiftKey ? 5 : 1;
    const dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    apply((handle === "baseline" ? baseline : target) + dir * step, handle);
  };

  const boost = Math.max(0, target - baseline);
  return (
    <div className="ob-velocity">
      <div className="ob-vel-top">
        <div className="ob-vel-read">
          <span>NOW</span>
          <b>{baseline}%</b>
          <ArrowRight size={14} aria-hidden="true" />
          <span>TARGET</span>
          <b className="is-target">{target}%</b>
        </div>
        <span className="tag" data-tone="emerald">+{boost}% boost</span>
      </div>

      <div
        ref={trackRef}
        className={`ob-vel-track${dragging ? " is-dragging" : ""}`}
        onPointerDown={(e) => {
          const pct = pctFromX(e.clientX);
          if (pct == null) return;
          const pick = Math.abs(pct - baseline) < Math.abs(pct - target) ? "baseline" : "target";
          setDragging(pick);
          apply(pct, pick);
        }}
      >
        <i className="ob-vel-base" style={{ width: `${baseline}%` }} />
        <i className="ob-vel-boost" style={{ left: `${baseline}%`, width: `${boost}%` }} />
        <div
          className="ob-handle is-base"
          role="slider"
          tabIndex={0}
          aria-label="Current productivity baseline"
          aria-valuemin={0}
          aria-valuemax={target}
          aria-valuenow={baseline}
          aria-valuetext={`${baseline} percent`}
          style={{ left: `${baseline}%` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setDragging("baseline");
          }}
          onKeyDown={onKey("baseline")}
        />
        <div
          className="ob-handle is-target"
          role="slider"
          tabIndex={0}
          aria-label="30 to 60 day target velocity"
          aria-valuemin={baseline}
          aria-valuemax={100}
          aria-valuenow={target}
          aria-valuetext={`${target} percent`}
          style={{ left: `${target}%` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setDragging("target");
          }}
          onKeyDown={onKey("target")}
        />
      </div>
      <div className="ob-scale" aria-hidden="true">
        <span>0</span><span>25</span><span>50</span><span>75</span><span>100</span>
      </div>
      <p className="ob-hint">Drag the grey node for the current baseline, the green node for the 30–60 day target velocity. Arrow keys work too.</p>
    </div>
  );
}

/* ── 2. Proactiveness — ascending energy cells ───────────────────────────── */

const ENERGY_RGB = ["251,191,36", "190,214,60", "110,220,110", "52,211,153", "34,211,238"];
const ENERGY_H = [34, 48, 64, 82, 100];

function ProactivenessPulseMeter({ value, onChange }) {
  return (
    <div className="ob-body">
      <div className="ob-energy" role="group" aria-label="Proactiveness level">
        {LEVELS.map((step, i) => (
          <button
            key={step}
            type="button"
            className={`ob-cell${step <= value ? " is-on" : ""}${step === value ? " is-top" : ""}`}
            style={{ "--h": `${ENERGY_H[i]}%`, "--c": ENERGY_RGB[i], "--i": i }}
            aria-pressed={step === value}
            aria-label={`${step} of 5, ${PROACTIVE_LABELS[i]}`}
            onClick={() => onChange(step)}
          >
            <span>{step}</span>
          </button>
        ))}
      </div>
      <Readout value={value} label={PROACTIVE_LABELS[value - 1]} />
    </div>
  );
}

/* ── 3. Communication — dial with needle ─────────────────────────────────── */

function CommunicationGauge({ value, onChange }) {
  const frac = (value - 1) / 4;
  return (
    <div className="ob-dialrow">
      <svg className="ob-dial" viewBox="0 0 200 116" aria-hidden="true">
        <path d={arcPath(100, 100, 74, -90, 90)} className="ob-arc-trk" pathLength="100" />
        <path
          d={arcPath(100, 100, 74, -90, 90)}
          className="ob-arc-val"
          pathLength="100"
          strokeDasharray="100"
          strokeDashoffset={100 - Math.max(frac * 100, 2)}
        />
        {LEVELS.map((n) => {
          const a = levelAngle(n);
          const [x0, y0] = polar(100, 100, 83, a);
          const [x1, y1] = polar(100, 100, 92, a);
          return <line key={n} x1={x0} y1={y0} x2={x1} y2={y1} className={`ob-tick${n <= value ? " is-on" : ""}`} />;
        })}
        <g className="ob-needle" style={{ transform: `rotate(${levelAngle(value)}deg)`, transformOrigin: "100px 100px" }}>
          <line x1="100" y1="100" x2="100" y2="40" />
          <circle cx="100" cy="100" r="6" />
        </g>
      </svg>
      <div className="ob-dial-side">
        <Readout value={value} label={COMM_LABELS[value - 1]} />
        <LevelChips value={value} onChange={onChange} label="Communication level" labels={COMM_LABELS} />
      </div>
    </div>
  );
}

/* ── 5. Team bonding — crew constellation ────────────────────────────────── */

function TeamBondingRing({ value, onChange }) {
  const nodes = LEVELS.map((step, i) => {
    const [x, y] = polar(64, 60, 42, i * 72);
    return { step, x, y };
  });
  const lit = nodes.slice(0, value);
  const edges = [];
  for (let i = 0; i < lit.length; i++) for (let j = i + 1; j < lit.length; j++) edges.push([lit[i], lit[j]]);
  return (
    <div className="ob-dialrow">
      <svg className="ob-constellation" viewBox="0 0 128 120" aria-hidden="true">
        <circle cx="64" cy="60" r="42" className="ob-orbit" />
        {edges.map(([a, b]) => (
          <line key={`${a.step}-${b.step}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="ob-link" />
        ))}
        {nodes.map((n) => (
          <g key={n.step} className={`ob-node${n.step <= value ? " is-on" : ""}`} onClick={() => onChange(n.step)}>
            <circle cx={n.x} cy={n.y} r="17" className="ob-node-hit" />
            <circle cx={n.x} cy={n.y} r={n.step <= value ? 11.5 : 9.5} className="ob-node-core" />
            <text x={n.x} y={n.y + 3.6} textAnchor="middle">{n.step}</text>
          </g>
        ))}
      </svg>
      <div className="ob-dial-side">
        <Readout value={value} label={BONDING_LABELS[value - 1]} />
        <LevelChips value={value} onChange={onChange} label="Team bonding level" labels={BONDING_LABELS} />
      </div>
    </div>
  );
}

/* ── 7. Domain mastery — ring + tier ─────────────────────────────────────── */

function DomainRing({ value, onChange }) {
  const tier = masteryTier(value);
  return (
    <div className="ob-ringrow">
      <Ring value={value} size={92} stroke={9} tone="cyan" label={`${value}%`} />
      <div className="ob-ring-side">
        <span className="tag" data-tone={tier.tone}>{tier.label}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={value}
          style={{ "--pct": `${value}%` }}
          aria-label="Product and domain spec mastery percent"
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <p className="ob-hint">Product &amp; domain spec mastery</p>
      </div>
    </div>
  );
}

/* ── 8. Bug quality — precision stack ────────────────────────────────────── */

const PRECISION_RGB = ["251,113,133", "251,146,90", "251,191,36", "110,220,110", "52,211,153"];

function BugSpectrum({ value, onChange }) {
  return (
    <div className="ob-body">
      <div className="ob-stack" role="group" aria-label="Bug report quality level">
        {LEVELS.map((lvl, i) => (
          <button
            key={lvl}
            type="button"
            className={`ob-slab${lvl <= value ? " is-on" : ""}${lvl === value ? " is-top" : ""}`}
            style={{ "--c": PRECISION_RGB[i], "--i": i }}
            aria-pressed={lvl === value}
            aria-label={`${lvl} of 5, ${BUG_QUALITY_LABELS[i]}`}
            onClick={() => onChange(lvl)}
          >
            <b>{lvl}</b>
            <span>{BUG_QUALITY_LABELS[i]}</span>
          </button>
        ))}
      </div>
      <Readout value={value} label={BUG_QUALITY_LABELS[value - 1]} />
    </div>
  );
}

/* ── 9. Reliability — three-zone speedometer ─────────────────────────────── */

const ZONES = [
  { a0: -90, a1: -34, rgb: "251,113,133", test: (v) => v <= 2 },
  { a0: -28, a1: 28, rgb: "251,191,36", test: (v) => v === 3 },
  { a0: 34, a1: 90, rgb: "52,211,153", test: (v) => v >= 4 },
];

function ReliabilityGauge({ value, onChange }) {
  return (
    <div className="ob-dialrow">
      <svg className="ob-dial" viewBox="0 0 200 116" aria-hidden="true">
        {ZONES.map((z) => (
          <path
            key={z.a0}
            d={arcPath(100, 100, 74, z.a0, z.a1)}
            className={`ob-zone${z.test(value) ? " is-on" : ""}`}
            style={{ "--c": z.rgb }}
          />
        ))}
        {LEVELS.map((n) => {
          const a = levelAngle(n);
          const [x0, y0] = polar(100, 100, 56, a);
          const [x1, y1] = polar(100, 100, 63, a);
          return <line key={n} x1={x0} y1={y0} x2={x1} y2={y1} className={`ob-tick${n <= value ? " is-on" : ""}`} />;
        })}
        <g className="ob-needle" style={{ transform: `rotate(${levelAngle(value)}deg)`, transformOrigin: "100px 100px" }}>
          <line x1="100" y1="100" x2="100" y2="38" />
          <circle cx="100" cy="100" r="6" />
        </g>
      </svg>
      <div className="ob-dial-side">
        <Readout value={value} label={RELIABILITY_LABELS[value - 1]} />
        <LevelChips value={value} onChange={onChange} label="Time reliability level" labels={RELIABILITY_LABELS} />
      </div>
    </div>
  );
}

/* ── 10. Adaptability — charge cells ─────────────────────────────────────── */

function AdaptabilityStepper({ value, onChange }) {
  return (
    <div className="ob-body">
      <div className="ob-bolts" role="group" aria-label="Adaptability level">
        {LEVELS.map((n) => (
          <button
            key={n}
            type="button"
            className={`ob-bolt${n <= value ? " is-on" : ""}${n === value ? " is-top" : ""}`}
            style={{ "--i": n }}
            aria-pressed={n === value}
            aria-label={`${n} of 5, ${ADAPTABILITY_LABELS[n - 1]}`}
            onClick={() => onChange(n)}
          >
            <Zap size={16} fill={n <= value ? "currentColor" : "none"} aria-hidden="true" />
            <span>{n}</span>
          </button>
        ))}
      </div>
      <Readout value={value} label={ADAPTABILITY_LABELS[value - 1]} />
    </div>
  );
}

/* ── wizard ──────────────────────────────────────────────────────────────── */

export default function OnboardingModal({ testerId, projectId, onClose, onSubmitted }) {
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [meta, setMeta] = useState(null);
  const [newSkillName, setNewSkillName] = useState("");

  const [form, setForm] = useState({
    productivity_baseline_pct: 60,
    productivity_target_pct: 85,
    proactiveness_score: 3,
    communication_score: 3,
    experience_tier: "intermediate",
    team_bonding_score: 4,
    technical_skills_json: {},
    domain_knowledge_pct: 65,
    bug_quality_score: 3,
    time_reliability_score: 4,
    adaptability_score: 4,
    learning_styles: ["hands_on_labs", "video_courses"],
    growth_focus_tags: ["API Testing", "Playwright Automation"],
    lead_notes: "",
  });

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const data = await api.getOnboardingProfile(testerId, projectId);
        if (!active) return;
        setMeta(data);
        const p = data.profile || {};
        const seeded =
          Object.keys(p.technical_skills_json || {}).length > 0
            ? p.technical_skills_json
            : data.seeded_technical_skills && Object.keys(data.seeded_technical_skills).length > 0
            ? data.seeded_technical_skills
            : { "API Testing": 3, "Playwright Automation": 2, "Test Case Design": 3, "Bug Root-Cause": 3 };
        const names = Object.keys(seeded);
        setForm({
          productivity_baseline_pct: p.productivity_baseline_pct ?? 60,
          productivity_target_pct: p.productivity_target_pct ?? 85,
          proactiveness_score: p.proactiveness_score ?? 3,
          communication_score: p.communication_score ?? 3,
          experience_tier: p.experience_tier || "intermediate",
          team_bonding_score: p.team_bonding_score ?? 4,
          technical_skills_json: seeded,
          domain_knowledge_pct: p.domain_knowledge_pct ?? 65,
          bug_quality_score: p.bug_quality_score ?? 3,
          time_reliability_score: p.time_reliability_score ?? 4,
          adaptability_score: p.adaptability_score ?? 4,
          learning_styles: p.learning_styles?.length ? p.learning_styles : ["hands_on_labs", "video_courses"],
          growth_focus_tags: p.growth_focus_tags?.length ? p.growth_focus_tags : names.slice(0, 2),
          lead_notes: p.lead_notes || "",
        });
      } catch (err) {
        if (active) setError(err.message || "Failed to load onboarding profile");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [testerId, projectId]);

  // Escape closes, like every other sheet in the product.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const radarData = useMemo(
    () => Object.entries(form.technical_skills_json).map(([skill, score]) => ({ skill, score })),
    [form.technical_skills_json]
  );

  const focusOptions = useMemo(
    () => Array.from(new Set([...Object.keys(form.technical_skills_json), ...SOFT_FOCUS_TAGS])),
    [form.technical_skills_json]
  );

  const power = useMemo(() => profilePower(form), [form]);

  const set = (key) => (v) => setForm((p) => ({ ...p, [key]: v }));

  const toggleStyle = (id) => {
    setForm((prev) => {
      const exists = prev.learning_styles.includes(id);
      const next = exists ? prev.learning_styles.filter((x) => x !== id) : [...prev.learning_styles, id];
      return { ...prev, learning_styles: next.length ? next : prev.learning_styles };
    });
  };

  const toggleFocus = (tag) => {
    setForm((prev) => {
      const exists = prev.growth_focus_tags.includes(tag);
      if (exists) {
        if (prev.growth_focus_tags.length <= 1) return prev;
        return { ...prev, growth_focus_tags: prev.growth_focus_tags.filter((t) => t !== tag) };
      }
      if (prev.growth_focus_tags.length >= MAX_FOCUS) {
        return { ...prev, growth_focus_tags: [...prev.growth_focus_tags.slice(1), tag] };
      }
      return { ...prev, growth_focus_tags: [...prev.growth_focus_tags, tag] };
    });
  };

  const addSkill = () => {
    const clean = newSkillName.trim();
    if (!clean || form.technical_skills_json[clean]) return;
    setForm((prev) => ({
      ...prev,
      technical_skills_json: { ...prev.technical_skills_json, [clean]: 2 },
    }));
    setNewSkillName("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step < 3 || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await api.submitOnboardingProfile(testerId, {
        ...form,
        coe_project_id: meta?.project?.coe_project_id || projectId,
      });
      if (onSubmitted) onSubmitted(result);
      onClose();
    } catch (err) {
      setError(err.message || "Could not submit onboarding profile");
    } finally {
      setSubmitting(false);
    }
  };

  const tierCard = TIER_CARDS.find((t) => t.id === form.experience_tier) || TIER_CARDS[1];
  const testerName = meta?.tester?.name || "Teammate";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-sheet ob"
        role="dialog"
        aria-modal="true"
        aria-label={`Onboard ${testerName}`}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        {/* Header: who is being calibrated + live profile-power preview */}
        <div className="modal-header ob-header">
          <div className="ob-who">
            <Avatar name={testerName} size={46} tone={tierCard.tone} />
            <div className="ob-who-text">
              <div className="ob-kicker">CREW CALIBRATION</div>
              <div className="ob-title">
                Onboard {testerName}{" "}
                {meta?.project?.code && <span className="tag" data-tone="violet">{meta.project.code}</span>}
              </div>
              <div className="ob-sub">Stage {step} of 3 · about 2 minutes to unlock Career Agent &amp; the iTransform roadmap</div>
            </div>
          </div>

          <div className="ob-power" title="Average of the ratings entered in this wizard. Live preview only: it is not stored or sent.">
            <div className="ob-power-top">
              <span>PROFILE POWER</span>
              <b>{power}%</b>
            </div>
            <SegMeter value={power} segments={16} tone="violet" size="sm" label="Profile power preview" />
            <em>Live preview · not stored</em>
          </div>

          <button type="button" className="ob-close" onClick={onClose} aria-label="Close onboarding">
            <X size={17} />
          </button>
        </div>

        {/* Stage track */}
        <ol className="ob-stages" aria-label="Onboarding stages">
          {WIZARD_STEPS.map((s) => {
            const isActive = step === s.id;
            const isDone = step > s.id;
            return (
              <li key={s.id} className={`ob-stage-item${isActive ? " is-active" : ""}${isDone ? " is-done" : ""}`}>
                <button type="button" onClick={() => setStep(s.id)} aria-current={isActive ? "step" : undefined}>
                  <span className="ob-stage-node">{isDone ? <Check size={14} /> : s.id}</span>
                  <span className="ob-stage-text">
                    <b>{s.title}</b>
                    <small>{s.sub}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="modal-body ob-bodywrap">
          {loading ? (
            <div className="ob-loading" role="status">
              <LoaderCircle size={22} className="spin" />
              Loading COE Hub skills &amp; baseline...
            </div>
          ) : (
            <>
              {error && (
                <div className="ob-error" role="alert">
                  {error}
                </div>
              )}

              {/* STAGE 1: dimensions 1–5 */}
              {step === 1 && (
                <div className="ob-stage" key="s1">
                  <div className="ob-grid">
                    <Instrument n={1} title="Productivity Boost" tone="emerald">
                      <ProductivityBoostBar
                        baseline={form.productivity_baseline_pct}
                        target={form.productivity_target_pct}
                        onChange={(b, t) => setForm((p) => ({ ...p, productivity_baseline_pct: b, productivity_target_pct: t }))}
                      />
                    </Instrument>
                    <Instrument n={2} title="Proactiveness Pulse" tone="amber">
                      <ProactivenessPulseMeter value={form.proactiveness_score} onChange={set("proactiveness_score")} />
                    </Instrument>
                  </div>

                  <Instrument n={4} title="Experience Level Tier" tone={tierCard.tone} wide aside={<span className="ob-aside-note">Choose a class</span>}>
                    <div className="ob-classes" role="group" aria-label="Experience tier">
                      {TIER_CARDS.map((t, i) => {
                        const sel = form.experience_tier === t.id;
                        const Icon = t.icon;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className={`ob-class${sel ? " is-on" : ""}`}
                            data-tone={t.tone}
                            aria-pressed={sel}
                            onClick={() => setForm((p) => ({ ...p, experience_tier: t.id }))}
                          >
                            <span className="ob-hex"><Icon size={22} aria-hidden="true" /></span>
                            <span className="ob-class-text">
                              <small>CLASS 0{i + 1}</small>
                              <b>{t.title}</b>
                              <em>{t.desc}</em>
                            </span>
                            {sel && <span className="ob-equipped"><Check size={11} /> Equipped</span>}
                          </button>
                        );
                      })}
                    </div>
                  </Instrument>

                  <div className="ob-grid">
                    <Instrument n={3} title="Communication Dial" tone="cyan">
                      <CommunicationGauge value={form.communication_score} onChange={set("communication_score")} />
                    </Instrument>
                    <Instrument n={5} title="Team Bonding Ring" tone="violet">
                      <TeamBondingRing value={form.team_bonding_score} onChange={set("team_bonding_score")} />
                    </Instrument>
                  </div>
                </div>
              )}

              {/* STAGE 2: dimensions 6–10 */}
              {step === 2 && (
                <div className="ob-stage" key="s2">
                  <Instrument
                    n={6}
                    title="Technical Skills Radar"
                    tone="violet"
                    wide
                    aside={
                      <div className="ob-addskill">
                        <input
                          className="input-field"
                          placeholder="Add skill..."
                          aria-label="New skill name"
                          value={newSkillName}
                          onChange={(e) => setNewSkillName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addSkill();
                            }
                          }}
                        />
                        <button type="button" className="btn btn-secondary" onClick={addSkill}>
                          <Plus size={13} /> Add
                        </button>
                      </div>
                    }
                  >
                    <p className="ob-hint">Seeded from COE Hub. Set each skill from 1 to 5.</p>
                    <div className="ob-skills">
                      <div className="ob-radar">
                        <ResponsiveContainer width="100%" height="100%">
                          <RadarChart data={radarData} outerRadius="72%">
                            <PolarGrid stroke="rgba(140,160,255,0.16)" />
                            <PolarAngleAxis dataKey="skill" tick={{ ...AXIS_TICK, fontSize: 10 }} />
                            <PolarRadiusAxis domain={[0, 5]} tickCount={6} tick={false} axisLine={false} />
                            <Radar dataKey="score" stroke="#a78bfa" strokeWidth={2} fill="#8b5cf6" fillOpacity={0.34} />
                            <Tooltip contentStyle={TOOLTIP_STYLE} />
                          </RadarChart>
                        </ResponsiveContainer>
                      </div>
                      <ul className="ob-skill-list">
                        {Object.entries(form.technical_skills_json).map(([skill, score]) => {
                          const tier = masteryTier(clamp(score * 20));
                          return (
                            <li key={skill} className={score <= 2 ? "is-gap" : ""}>
                              <div className="ob-skill-head">
                                <span>{skill}</span>
                                <span className="tag" data-tone={score <= 2 ? "amber" : tier.tone}>
                                  {score <= 2 ? "Focus" : tier.label}
                                </span>
                              </div>
                              <div className="ob-skill-pips" role="group" aria-label={`${skill} level`}>
                                {LEVELS.map((n) => (
                                  <button
                                    key={n}
                                    type="button"
                                    className={`ob-pip${n <= score ? " is-on" : ""}`}
                                    aria-pressed={n === score}
                                    aria-label={`${skill}: ${n} of 5`}
                                    onClick={() =>
                                      setForm((p) => ({
                                        ...p,
                                        technical_skills_json: { ...p.technical_skills_json, [skill]: n },
                                      }))
                                    }
                                  >
                                    {n}
                                  </button>
                                ))}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </Instrument>

                  <div className="ob-grid">
                    <Instrument n={7} title="Domain Mastery Ring" tone="cyan">
                      <DomainRing value={form.domain_knowledge_pct} onChange={set("domain_knowledge_pct")} />
                    </Instrument>
                    <Instrument n={8} title="Bug Quality Spectrum" tone="emerald">
                      <BugSpectrum value={form.bug_quality_score} onChange={set("bug_quality_score")} />
                    </Instrument>
                    <Instrument n={9} title="Time Reliability Speedometer" tone="amber">
                      <ReliabilityGauge value={form.time_reliability_score} onChange={set("time_reliability_score")} />
                    </Instrument>
                    <Instrument n={10} title="Adaptability Spark Stepper" tone="amber">
                      <AdaptabilityStepper value={form.adaptability_score} onChange={set("adaptability_score")} />
                    </Instrument>
                  </div>
                </div>
              )}

              {/* STAGE 3: dimensions 11–13 */}
              {step === 3 && (
                <div className="ob-stage" key="s3">
                  <Instrument n={11} title="Preferred Learning Style" tone="violet" wide aside={<span className="ob-aside-note">Pick any · build the loadout</span>}>
                    <div className="ob-loadout">
                      {LEARNING_STYLES.map((c) => {
                        const Icon = c.icon;
                        const active = form.learning_styles.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            className={`ob-slot${active ? " is-on" : ""}`}
                            aria-pressed={active}
                            onClick={() => toggleStyle(c.id)}
                          >
                            <span className="ob-hex is-sm"><Icon size={16} aria-hidden="true" /></span>
                            <span>{c.label}</span>
                            {active && <Check size={14} className="ob-slot-check" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </Instrument>

                  <Instrument
                    n={12}
                    title="30–60 Day Growth Focus"
                    tone="cyan"
                    wide
                    aside={<span className="tag" data-tone="cyan">{form.growth_focus_tags.length}/{MAX_FOCUS} slots</span>}
                  >
                    <ol className="ob-slots" aria-label="Selected focus areas">
                      {Array.from({ length: MAX_FOCUS }, (_, i) => {
                        const tag = form.growth_focus_tags[i];
                        return (
                          <li key={i} className={tag ? "is-filled" : ""}>
                            <small>SLOT {i + 1}</small>
                            <span>{tag || "Empty — pick below"}</span>
                          </li>
                        );
                      })}
                    </ol>
                    <p className="ob-hint">Choose 2–3. Picking a fourth replaces the oldest.</p>
                    <div className="ob-tags">
                      {focusOptions.map((tag) => {
                        const active = form.growth_focus_tags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            className={`ob-tag${active ? " is-on" : ""}`}
                            aria-pressed={active}
                            onClick={() => toggleFocus(tag)}
                          >
                            <Target size={12} aria-hidden="true" /> {tag}
                          </button>
                        );
                      })}
                    </div>
                  </Instrument>

                  <Instrument
                    n={13}
                    title="Lead Insights & Coaching Notes"
                    tone="violet"
                    wide
                    aside={<span className="ob-count">{form.lead_notes.length}/3000</span>}
                  >
                    <div className="ob-prompts">
                      {PROMPT_CHIPS.map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          className="ob-prompt"
                          onClick={() =>
                            setForm((p) => ({
                              ...p,
                              lead_notes: p.lead_notes ? `${p.lead_notes}\n${chip.text}` : chip.text,
                            }))
                          }
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={4}
                      maxLength={3000}
                      className="input-field"
                      aria-label="Lead insights and coaching notes"
                      placeholder="Key strengths, blind spots, or coaching preferences for the AI mentor..."
                      value={form.lead_notes}
                      onChange={(e) => setForm((p) => ({ ...p, lead_notes: e.target.value }))}
                    />
                  </Instrument>
                </div>
              )}
            </>
          )}
        </div>

        <div className="modal-footer ob-footer">
          <button type="button" className="btn btn-secondary" onClick={() => (step > 1 ? setStep(step - 1) : onClose())}>
            <ArrowLeft size={14} /> {step > 1 ? "Back" : "Cancel"}
          </button>

          <div className="ob-pager" aria-hidden="true">
            {WIZARD_STEPS.map((s) => (
              <i key={s.id} className={step === s.id ? "is-on" : step > s.id ? "is-done" : ""} />
            ))}
          </div>

          <div className="ob-actions">
            {step < 3 ? (
              <button
                key="next-stage"
                type="button"
                className="btn btn-primary"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setStep((s) => Math.min(3, s + 1));
                }}
                disabled={loading}
              >
                Next Stage <ArrowRight size={14} />
              </button>
            ) : (
              <button
                key="submit-onboarding"
                type="submit"
                className="btn btn-emerald"
                disabled={loading || submitting}
              >
                <Sparkles size={15} />
                {submitting ? "Initializing..." : "Submit & Unlock Career Agent"}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
