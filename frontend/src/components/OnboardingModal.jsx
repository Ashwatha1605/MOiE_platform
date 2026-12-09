import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bug,
  Check,
  CheckCircle2,
  FlaskConical,
  PlayCircle,
  Plus,
  Rocket,
  Sparkles,
  Target,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { api } from "../api/client";

const PROACTIVE_LABELS = ["Reactive", "Prompted", "Self-Starter", "Proactive", "Ownership Driver"];
const COMM_LABELS = ["Needs Clarity", "Developing", "Clear", "Articulate", "Executive Clarity"];
const BONDING_LABELS = ["Solo", "Cooperative", "Collaborative", "Team Glue", "Peer Mentor"];
const BUG_QUALITY_LABELS = ["Basic", "Reproducible", "Evidence-Rich", "Edge-Case", "Root-Cause"];
const RELIABILITY_LABELS = ["Needs Structure", "Guided", "Consistent", "Dependable", "Highly Reliable"];
const ADAPTABILITY_LABELS = ["Steady", "Open", "Agile", "Fast Mover", "Rapid Learner"];

const TIER_CARDS = [
  { id: "beginner", title: "Beginner", desc: "Guided foundations & walkthroughs", color: "#10b981" },
  { id: "intermediate", title: "Intermediate", desc: "Independent ownership & automation", color: "#4f46e5" },
  { id: "advanced", title: "Advanced", desc: "Architecture depth & peer mentoring", color: "#7c3aed" },
];

const LEARNING_STYLES = [
  { id: "video_courses", label: "Video Courses", icon: PlayCircle },
  { id: "hands_on_labs", label: "Hands-On Labs", icon: FlaskConical },
  { id: "pair_testing", label: "Pair Testing", icon: Users },
  { id: "docs_guides", label: "Docs & Guides", icon: BookOpen },
  { id: "bug_drills", label: "Bug Drills", icon: Bug },
];

const SOFT_FOCUS_TAGS = [
  "Communication",
  "Leadership Prep",
  "Automation",
  "Bug Quality",
  "Domain Mastery",
  "Team Bonding",
];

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

/* 1. Draggable Dual-Handle Gradient Productivity Bar */
function ProductivityBoostBar({ baseline, target, onChange }) {
  const trackRef = useRef(null);
  const [dragging, setDragging] = useState(null);

  const updateFromX = (clientX, handle) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    if (handle === "baseline") onChange(Math.min(pct, target), target);
    else onChange(baseline, Math.max(pct, baseline));
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e) => updateFromX(e.clientX, dragging);
    const onUp = () => setDragging(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  });

  const boost = target - baseline;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
        <span>
          Now <strong>{baseline}%</strong> → Target <strong style={{ color: "#4f46e5" }}>{target}%</strong>
        </span>
        <span className="badge badge-green">+{boost}% Boost</span>
      </div>
      <div
        ref={trackRef}
        style={{
          position: "relative",
          height: 22,
          borderRadius: 999,
          background: "#272733",
          cursor: "pointer",
          userSelect: "none",
          touchAction: "none",
        }}
        onPointerDown={(e) => {
          const rect = trackRef.current.getBoundingClientRect();
          const pct = Math.round(((e.clientX - rect.left) / rect.width) * 100);
          const pick = Math.abs(pct - baseline) < Math.abs(pct - target) ? "baseline" : "target";
          setDragging(pick);
          updateFromX(e.clientX, pick);
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: `${baseline}%`,
            borderRadius: "999px 0 0 999px",
            background: "#64748b",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: `${baseline}%`,
            width: `${Math.max(0, target - baseline)}%`,
            top: 0,
            bottom: 0,
            borderRadius: "0 999px 999px 0",
            background: "linear-gradient(90deg, #4f46e5, #10b981)",
            boxShadow: "0 0 12px rgba(79,70,229,0.35)",
          }}
        />
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            setDragging("baseline");
          }}
          style={{
            position: "absolute",
            left: `calc(${baseline}% - 10px)`,
            top: 1,
            width: 20,
            height: 20,
            borderRadius: "50%",
            background: "#fff",
            border: "3px solid #334155",
            cursor: "grab",
          }}
        />
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            setDragging("target");
          }}
          style={{
            position: "absolute",
            left: `calc(${target}% - 10px)`,
            top: 1,
            width: 20,
            height: 20,
            borderRadius: "50%",
            background: "#fff",
            border: "3px solid #10b981",
            cursor: "grab",
          }}
        />
      </div>
      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
        Drag left handle for current baseline, right handle for 30–60d target velocity.
      </div>
    </div>
  );
}

/* 2. 5-Step Energy Pulse Meter */
function ProactivenessPulseMeter({ value, onChange }) {
  const colors = ["#f59e0b", "#fbbf24", "#84cc16", "#22c55e", "#10b981"];
  const heights = [38, 52, 68, 84, 100];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 76 }}>
        {[1, 2, 3, 4, 5].map((step, i) => (
          <button
            key={step}
            type="button"
            onClick={() => onChange(step)}
            style={{
              flex: 1,
              height: `${heights[i]}%`,
              border: "none",
              borderRadius: 8,
              cursor: "pointer",
              background: step <= value ? colors[i] : "#272733",
              color: step <= value ? "#fff" : "#a1a1aa",
              fontWeight: 800,
              fontSize: 12,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              paddingBottom: 4,
            }}
          >
            {step}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)" }}>
        <span>Reactive → Ownership</span>
        <strong style={{ color: "#059669" }}>{value}/5 · {PROACTIVE_LABELS[value - 1]}</strong>
      </div>
    </div>
  );
}

/* 3. Semi-Circular Radial Gauge */
function CommunicationGauge({ value, onChange }) {
  const arcLen = 200;
  const offset = arcLen * (1 - (value - 1) / 4);
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <svg viewBox="0 0 180 100" style={{ width: 150, height: 86, flexShrink: 0 }}>
        <path d="M 20 88 A 70 70 0 0 1 160 88" fill="none" stroke="#272733" strokeWidth="14" strokeLinecap="round" />
        <path
          d="M 20 88 A 70 70 0 0 1 160 88"
          fill="none"
          stroke="#818cf8"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={arcLen}
          strokeDashoffset={offset}
        />
        <text x="90" y="74" textAnchor="middle" fontSize="18" fontWeight="800" fill="#ffffff">{value}/5</text>
        <text x="90" y="90" textAnchor="middle" fontSize="10" fontWeight="600" fill="#a5b4fc">{COMM_LABELS[value - 1]}</text>
      </svg>
      <div style={{ display: "flex", gap: 5 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={n === value ? "btn btn-primary" : "btn btn-secondary"}
            style={{ width: 32, height: 32, padding: 0, fontSize: 12 }}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

/* 5. 5-Node Peer Connection Ring */
function TeamBondingRing({ value, onChange }) {
  const nodes = [0, 1, 2, 3, 4].map((i) => {
    const a = (-90 + i * 72) * (Math.PI / 180);
    return { step: i + 1, x: 64 + 42 * Math.cos(a), y: 60 + 42 * Math.sin(a) };
  });
  const lit = nodes.slice(0, value);
  const edges = [];
  for (let i = 0; i < lit.length; i++) {
    for (let j = i + 1; j < lit.length; j++) edges.push([lit[i], lit[j]]);
  }
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <svg viewBox="0 0 128 118" style={{ width: 112, height: 102, flexShrink: 0 }}>
        <circle cx="64" cy="60" r="42" fill="none" stroke="#2e2e3d" strokeDasharray="3 3" />
        {edges.map(([a, b], i) => (
          <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#818cf8" strokeOpacity="0.55" strokeWidth="2" />
        ))}
        {nodes.map((n) => (
          <g key={n.step} onClick={() => onChange(n.step)} style={{ cursor: "pointer" }}>
            <circle cx={n.x} cy={n.y} r={n.step <= value ? 12 : 10} fill={n.step <= value ? "#6366f1" : "#1f1f2b"} stroke="#3f3f52" strokeWidth="2" />
            <text x={n.x} y={n.y + 4} textAnchor="middle" fontSize="10" fontWeight="800" fill={n.step <= value ? "#fff" : "#a1a1aa"}>
              {n.step}
            </text>
          </g>
        ))}
      </svg>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
        <span className="badge badge-indigo">{value}/5 · {BONDING_LABELS[value - 1]}</span>
        <div style={{ display: "flex", gap: 5 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              className={n === value ? "btn btn-primary" : "btn btn-secondary"}
              style={{ width: 30, height: 30, padding: 0, fontSize: 12 }}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* 7. Circular Domain Mastery Ring */
function DomainRing({ value, onChange }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <svg viewBox="0 0 88 88" style={{ width: 82, height: 82, flexShrink: 0 }}>
        <circle cx="44" cy="44" r={r} fill="none" stroke="#272733" strokeWidth="9" />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="#38bdf8"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          transform="rotate(-90 44 44)"
        />
        <text x="44" y="48" textAnchor="middle" fontSize="15" fontWeight="800" fill="#ffffff">{value}%</text>
      </svg>
      <div style={{ flex: 1 }}>
        <input type="range" min={0} max={100} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: "100%" }} />
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>Product &amp; domain spec mastery</div>
      </div>
    </div>
  );
}

/* 8. Horizontal Precision Spectrum */
function BugSpectrum({ value, onChange }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 5, background: "linear-gradient(90deg, #fecaca, #fde68a, #a7f3d0)", padding: 4, borderRadius: 10 }}>
        {[1, 2, 3, 4, 5].map((lvl) => (
          <button
            key={lvl}
            type="button"
            onClick={() => onChange(lvl)}
            style={{
              border: "none",
              borderRadius: 7,
              padding: "7px 0",
              cursor: "pointer",
              fontWeight: 700,
              fontSize: 12,
              background: lvl === value ? "#09090b" : "rgba(15,15,20,0.45)",
              color: "#ffffff",
            }}
          >
            {lvl}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)" }}>
        <span>Basic → Root-Cause</span>
        <strong style={{ color: "#ffffff" }}>{value}/5 · {BUG_QUALITY_LABELS[value - 1]}</strong>
      </div>
    </div>
  );
}

/* 9. Reliability Speedometer */
function ReliabilityGauge({ value, onChange }) {
  const angle = -90 + ((value - 1) / 4) * 180;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <svg viewBox="0 0 160 88" style={{ width: 130, height: 74, flexShrink: 0 }}>
        <path d="M 18 76 A 62 62 0 0 1 56 20" fill="none" stroke="#f87171" strokeWidth="11" strokeLinecap="round" />
        <path d="M 60 19 A 62 62 0 0 1 100 19" fill="none" stroke="#fbbf24" strokeWidth="11" />
        <path d="M 104 20 A 62 62 0 0 1 142 76" fill="none" stroke="#10b981" strokeWidth="11" strokeLinecap="round" />
        <g transform={`translate(80, 76) rotate(${angle})`}>
          <line x1="0" y1="0" x2="0" y2="-48" stroke="#f8fafc" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="0" cy="0" r="5" fill="#f8fafc" />
        </g>
      </svg>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
        <span className="badge badge-amber">{value}/5 · {RELIABILITY_LABELS[value - 1]}</span>
        <div style={{ display: "flex", gap: 4 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              className={n === value ? "btn btn-primary" : "btn btn-secondary"}
              style={{ width: 28, height: 28, padding: 0, fontSize: 11 }}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* 10. 5-Bolt Adaptability Spark Stepper */
function AdaptabilityStepper({ value, onChange }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            style={{
              flex: 1,
              padding: "8px 0",
              borderRadius: 10,
              border: n <= value ? "1.5px solid #f59e0b" : "1px solid var(--border-subtle)",
              background: n <= value ? "rgba(245,158,11,0.16)" : "#191923",
              color: n <= value ? "#fcd34d" : "#71717a",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 3,
              fontWeight: 700,
              fontSize: 12,
            }}
          >
            <Zap size={14} fill={n <= value ? "#f59e0b" : "none"} /> {n}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)" }}>
        <span>Steady → Rapid Learner</span>
        <strong style={{ color: "#b45309" }}>{value}/5 · {ADAPTABILITY_LABELS[value - 1]}</strong>
      </div>
    </div>
  );
}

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

  const radarData = useMemo(
    () => Object.entries(form.technical_skills_json).map(([skill, score]) => ({ skill, score })),
    [form.technical_skills_json]
  );

  const focusOptions = useMemo(
    () => Array.from(new Set([...Object.keys(form.technical_skills_json), ...SOFT_FOCUS_TAGS])),
    [form.technical_skills_json]
  );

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
      if (prev.growth_focus_tags.length >= 3) {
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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-sheet"
        style={{ width: "min(880px, 100%)" }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        {/* Compact Header */}
        <div className="modal-header" style={{ padding: "16px 24px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Rocket size={18} color="#34d399" />
            <div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>
                Onboard {meta?.tester?.name || "Teammate"}{" "}
                {meta?.project?.code && <span className="badge badge-indigo">{meta.project.code}</span>}
              </div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,0.72)" }}>
                Step {step} of 3 · Takes ~2 minutes to unlock Career Agent &amp; iTransform roadmap
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "rgba(255,255,255,0.12)",
              border: "none",
              color: "#fff",
              width: 34,
              height: 34,
              borderRadius: 9,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <X size={17} />
          </button>
        </div>

        {/* Neat 3-Step Indicator */}
        <div className="wizard-steps">
          {WIZARD_STEPS.map((s) => {
            const isActive = step === s.id;
            const isDone = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`wizard-step-pill ${isActive ? "active" : isDone ? "done" : ""}`}
                onClick={() => setStep(s.id)}
              >
                <span className="wizard-step-num">
                  {isDone ? <Check size={13} /> : s.id}
                </span>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-primary)" }}>{s.title}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{s.sub}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Step Content */}
        <div className="modal-body" style={{ padding: "18px 24px", gap: 14 }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              Loading COE Hub skills &amp; baseline...
            </div>
          ) : (
            <>
              {error && (
                <div style={{ background: "rgba(244,63,94,0.16)", color: "#fda4af", padding: "10px 14px", borderRadius: 10, fontSize: 13 }}>
                  {error}
                </div>
              )}

              {/* STEP 1: Dimensions 1–5 */}
              {step === 1 && (
                <>
                  <div className="grid-2" style={{ gap: 14 }}>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">1</span> Productivity Boost</div>
                      <ProductivityBoostBar
                        baseline={form.productivity_baseline_pct}
                        target={form.productivity_target_pct}
                        onChange={(b, t) => setForm((p) => ({ ...p, productivity_baseline_pct: b, productivity_target_pct: t }))}
                      />
                    </div>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">2</span> Proactiveness Pulse</div>
                      <ProactivenessPulseMeter
                        value={form.proactiveness_score}
                        onChange={(v) => setForm((p) => ({ ...p, proactiveness_score: v }))}
                      />
                    </div>
                  </div>

                  <div className="dim-card">
                    <div className="dim-title"><span className="dim-num">4</span> Experience Level Tier</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                      {TIER_CARDS.map((t) => {
                        const sel = form.experience_tier === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setForm((p) => ({ ...p, experience_tier: t.id }))}
                            style={{
                              textAlign: "left",
                              padding: 12,
                              borderRadius: 12,
                              border: sel ? `2px solid ${t.color}` : "1px solid var(--border-subtle)",
                              background: sel ? `${t.color}24` : "#191923",
                              color: "#ffffff",
                              cursor: "pointer",
                            }}
                          >
                            <div style={{ fontWeight: 800, fontSize: 14 }}>{t.title}</div>
                            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 3 }}>{t.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid-2" style={{ gap: 14 }}>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">3</span> Communication Dial</div>
                      <CommunicationGauge
                        value={form.communication_score}
                        onChange={(v) => setForm((p) => ({ ...p, communication_score: v }))}
                      />
                    </div>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">5</span> Team Bonding Ring</div>
                      <TeamBondingRing
                        value={form.team_bonding_score}
                        onChange={(v) => setForm((p) => ({ ...p, team_bonding_score: v }))}
                      />
                    </div>
                  </div>
                </>
              )}

              {/* STEP 2: Dimensions 6–10 */}
              {step === 2 && (
                <>
                  <div className="dim-card">
                    <div className="dim-header">
                      <div className="dim-title"><span className="dim-num">6</span> Technical Skills Radar (Seeded from COE Hub)</div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <input
                          className="input-field"
                          style={{ width: 165, padding: "5px 9px", fontSize: 12 }}
                          placeholder="Add skill..."
                          value={newSkillName}
                          onChange={(e) => setNewSkillName(e.target.value)}
                        />
                        <button type="button" className="btn btn-secondary" style={{ padding: "5px 10px" }} onClick={addSkill}>
                          <Plus size={13} /> Add
                        </button>
                      </div>
                    </div>
                    <div className="grid-2" style={{ alignItems: "center", gap: 12 }}>
                      <div style={{ width: "100%", height: 210 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <RadarChart data={radarData}>
                            <PolarGrid stroke="rgba(255,255,255,0.12)" />
                            <PolarAngleAxis dataKey="skill" tick={{ fontSize: 10, fill: "#a1a1aa" }} />
                            <PolarRadiusAxis domain={[0, 5]} tickCount={6} tick={{ fontSize: 9 }} />
                            <Radar dataKey="score" stroke="#4f46e5" fill="#6366f1" fillOpacity={0.35} />
                            <Tooltip />
                          </RadarChart>
                        </ResponsiveContainer>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 7, maxHeight: 210, overflowY: "auto" }}>
                        {Object.entries(form.technical_skills_json).map(([skill, score]) => (
                          <div
                            key={skill}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "6px 10px",
                              borderRadius: 9,
                              background: score <= 2 ? "rgba(245,158,11,0.14)" : "#191923",
                            }}
                          >
                            <span style={{ fontSize: 12, fontWeight: 600 }}>{skill}</span>
                            <div style={{ display: "flex", gap: 4 }}>
                              {[1, 2, 3, 4, 5].map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() =>
                                    setForm((p) => ({
                                      ...p,
                                      technical_skills_json: { ...p.technical_skills_json, [skill]: n },
                                    }))
                                  }
                                  style={{
                                    width: 24,
                                    height: 24,
                                    borderRadius: 6,
                                    border: "none",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    fontSize: 11,
                                    background: n <= score ? "#6366f1" : "#272733",
                                    color: n <= score ? "#fff" : "#a1a1aa",
                                  }}
                                >
                                  {n}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid-2" style={{ gap: 14 }}>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">7</span> Domain Mastery Ring</div>
                      <DomainRing
                        value={form.domain_knowledge_pct}
                        onChange={(v) => setForm((p) => ({ ...p, domain_knowledge_pct: v }))}
                      />
                    </div>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">8</span> Bug Quality Spectrum</div>
                      <BugSpectrum
                        value={form.bug_quality_score}
                        onChange={(v) => setForm((p) => ({ ...p, bug_quality_score: v }))}
                      />
                    </div>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">9</span> Time Reliability Speedometer</div>
                      <ReliabilityGauge
                        value={form.time_reliability_score}
                        onChange={(v) => setForm((p) => ({ ...p, time_reliability_score: v }))}
                      />
                    </div>
                    <div className="dim-card">
                      <div className="dim-title"><span className="dim-num">10</span> Adaptability Spark Stepper</div>
                      <AdaptabilityStepper
                        value={form.adaptability_score}
                        onChange={(v) => setForm((p) => ({ ...p, adaptability_score: v }))}
                      />
                    </div>
                  </div>
                </>
              )}

              {/* STEP 3: Dimensions 11–13 */}
              {step === 3 && (
                <>
                  <div className="dim-card">
                    <div className="dim-title"><span className="dim-num">11</span> Preferred Learning Style</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8 }}>
                      {LEARNING_STYLES.map((c) => {
                        const Icon = c.icon;
                        const active = form.learning_styles.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleStyle(c.id)}
                            style={{
                              padding: "11px 10px",
                              borderRadius: 11,
                              border: active ? "2px solid #818cf8" : "1px solid var(--border-subtle)",
                              background: active ? "rgba(99,102,241,0.18)" : "#191923",
                              color: "#ffffff",
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              fontWeight: 600,
                              fontSize: 12,
                            }}
                          >
                            <Icon size={16} color={active ? "#4f46e5" : "#64748b"} />
                            <span>{c.label}</span>
                            {active && <CheckCircle2 size={14} color="#4f46e5" style={{ marginLeft: "auto" }} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="dim-card">
                    <div className="dim-header">
                      <div className="dim-title"><span className="dim-num">12</span> 30–60 Day Growth Focus (Top 2–3)</div>
                      <span className="badge badge-indigo">{form.growth_focus_tags.length}/3 picked</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                      {focusOptions.map((tag) => {
                        const active = form.growth_focus_tags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleFocus(tag)}
                            style={{
                              padding: "6px 11px",
                              borderRadius: 999,
                              border: active ? "1.5px solid #818cf8" : "1px solid rgba(255,255,255,0.14)",
                              background: active ? "#4f46e5" : "#191923",
                              color: active ? "#fff" : "#d4d4d8",
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                            }}
                          >
                            <Target size={12} /> {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="dim-card">
                    <div className="dim-header">
                      <div className="dim-title"><span className="dim-num">13</span> Lead Insights &amp; Coaching Notes</div>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{form.lead_notes.length}/3000</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {PROMPT_CHIPS.map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: "4px 9px", fontSize: 11 }}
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
                      rows={3}
                      maxLength={3000}
                      className="input-field"
                      placeholder="Key strengths, blind spots, or coaching preferences for the AI mentor..."
                      value={form.lead_notes}
                      onChange={(e) => setForm((p) => ({ ...p, lead_notes: e.target.value }))}
                    />
                  </div>
                </>
              )}
            </>
          )}
        </div>

        {/* Clean Step Footer */}
        <div className="modal-footer" style={{ padding: "14px 24px" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => (step > 1 ? setStep(step - 1) : onClose())}
          >
            <ArrowLeft size={14} /> {step > 1 ? "Back" : "Cancel"}
          </button>

          <div style={{ display: "flex", gap: 8 }}>
            {step < 3 ? (
              <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)} disabled={loading}>
                Next Step <ArrowRight size={14} />
              </button>
            ) : (
              <button type="submit" className="btn btn-emerald" disabled={loading || submitting}>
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
