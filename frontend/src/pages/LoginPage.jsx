import React, { useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, Fingerprint, Lock, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { api, setStoredToken } from "../api/client";
import AICore from "../ui/AICore";
import { Avatar } from "../ui/Rank";
import { Notice } from "../ui/Panel";

export default function LoginPage({ onAuthenticated }) {
  const [email, setEmail] = useState("badari@qa.local");
  const [password, setPassword] = useState("password123");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [demoAccounts, setDemoAccounts] = useState([]);
  const [coeLive, setCoeLive] = useState(null); // null = still probing

  useEffect(() => {
    api
      .getDemoAccounts()
      .then((res) => {
        if (res?.enabled) {
          setDemoAccounts(res.accounts || []);
        }
        setCoeLive(Boolean(res?.coe_hub_live));
      })
      .catch(() => setCoeLive(false));
  }, []);

  const performLogin = async (loginEmail, loginPassword) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.login(loginEmail, loginPassword);
      setStoredToken(res.access_token);
      const me = await api.getMe();
      onAuthenticated(me);
    } catch (err) {
      setError(err.message || "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    performLogin(email, password);
  };

  const linkLabel = coeLive === null ? "Probing…" : coeLive ? "Live bridge" : "Seeded fallback";
  const linkTone = coeLive === null ? "slate" : coeLive ? "emerald" : "amber";

  return (
    <div className="login-stage">
      <div className="login-sky" aria-hidden="true">
        <span className="login-stars" />
        <span className="login-horizon" />
        <span className="login-floor" />
      </div>

      {/* HUD frame */}
      <div className="login-hud" aria-hidden="true">
        <span className="c tl" />
        <span className="c tr" />
        <span className="c bl" />
        <span className="c br" />
        <span className="hud-tag tl-tag t-label">MOiE // Access terminal</span>
        <span className="hud-tag br-tag t-label">Personal space isolated by design</span>
      </div>

      <div className="login-grid">
        {/* ── Briefing ─────────────────────────────────────────────── */}
        <section className="login-brief">
          <div className="login-core">
            <AICore size={196} state={loading ? "thinking" : "idle"} />
          </div>
          <div className="stack" style={{ gap: 14 }}>
            <span className="eyebrow" data-tone="violet">
              Personal AI mentor &amp; team intelligence
            </span>
            <h1 className="t-display">
              Enter your
              <br />
              <span className="grad-text">command centre.</span>
            </h1>
            <p className="t-body" style={{ maxWidth: 460, fontSize: 15 }}>
              Sign in with your <strong style={{ color: "var(--ink-1)" }}>COE Hub</strong> credentials. Your tasks, DSRs, Bugsy &amp;
              TestSmith work flow into Career coaching — while your Personal space stays 100% private.
            </p>
          </div>

          <ul className="sys-readout" aria-label="System status">
            <li>
              <span className="dot is-live" data-tone={linkTone} />
              <span className="k">COE Hub link</span>
              <span className="v" data-tone={linkTone}>{linkLabel}</span>
            </li>
            <li>
              <ShieldCheck size={14} />
              <span className="k">Privacy firewall</span>
              <span className="v" data-tone="emerald">Enforced at DB &amp; API</span>
            </li>
            <li>
              <Sparkles size={14} />
              <span className="k">Career agent</span>
              <span className="v" data-tone="amber">Unlocked by lead onboarding</span>
            </li>
          </ul>
        </section>

        {/* ── Auth panel ───────────────────────────────────────────── */}
        <section className="login-panel panel is-glass" data-tone="violet" aria-labelledby="login-title">
          {loading && <span className="scanbar" aria-hidden="true" />}

          <header className="stack-sm" style={{ gap: 8 }}>
            <div className="row-between">
              <span className="eyebrow" data-tone="cyan">Authentication</span>
              <span className={`status-chip ${coeLive ? "live" : coeLive === false ? "demo" : ""}`}>
                {coeLive === null ? "Probing" : coeLive ? "COE Hub live" : "Seeded fallback"}
              </span>
            </div>
            <h2 id="login-title" style={{ fontSize: "1.55rem", letterSpacing: "-0.02em" }}>Sign in with COE Hub</h2>
            <p className="t-small">Reuses your COE Hub identity (HS256 JWT) — no second account.</p>
          </header>

          {error && <Notice kind="error">{error}</Notice>}

          <form onSubmit={handleSubmit} className="stack" style={{ gap: 14 }} aria-busy={loading}>
            <label className="field-label">
              Email
              <input
                type="email"
                className="input-field"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label className="field-label">
              Password
              <span style={{ position: "relative", display: "block" }}>
                <input
                  type={showPw ? "text" : "password"}
                  className="input-field"
                  style={{ paddingRight: 42 }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-xs"
                  style={{ position: "absolute", right: 5, top: 7 }}
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? "Hide password" : "Show password"}
                >
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </span>
            </label>
            <button type="submit" className="btn btn-primary" style={{ minHeight: 44, fontSize: 14 }} disabled={loading}>
              <Fingerprint size={16} />
              {loading ? "Authenticating…" : "Initiate sign-in"}
              {!loading && <ArrowRight size={15} />}
            </button>
          </form>

          {demoAccounts.length > 0 && (
            <div className="stack-sm" style={{ gap: 10, paddingTop: 14, borderTop: "1px solid var(--line-1)" }}>
              <div className="row-between">
                <span className="t-label">Select operator</span>
                <span className="t-small">Demo personas · COE Hub offline</span>
              </div>
              <div className="persona-grid">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    className="persona"
                    disabled={loading}
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.password);
                      performLogin(acc.email, acc.password);
                    }}
                  >
                    <Avatar name={acc.name} size={30} tone={acc.role === "project_lead" ? "emerald" : "cyan"} />
                    <span className="p-meta">
                      <span className="p-name">{acc.name}</span>
                      <span className="p-role">
                        <UserCheck size={10} /> {acc.role === "project_lead" ? "Lead" : acc.role}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="row t-small" style={{ gap: 8 }}>
            <Lock size={12} /> Your session token is kept on this device only
          </div>
        </section>
      </div>
    </div>
  );
}
