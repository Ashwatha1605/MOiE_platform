import React, { useEffect, useState } from "react";
import { Lock, ShieldCheck, Sparkles, UserCheck, ArrowRight } from "lucide-react";
import { api, setStoredToken } from "../api/client";

export default function LoginPage({ onAuthenticated }) {
  const [email, setEmail] = useState("badari@qa.local");
  const [password, setPassword] = useState("password123");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [demoAccounts, setDemoAccounts] = useState([]);
  const [coeLive, setCoeLive] = useState(false);

  useEffect(() => {
    api
      .getDemoAccounts()
      .then((res) => {
        if (res?.enabled) {
          setDemoAccounts(res.accounts || []);
        }
        setCoeLive(Boolean(res?.coe_hub_live));
      })
      .catch(() => {});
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

  return (
    <div className="login-page">
      <div className="login-shell">
        <div className="login-hero">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
              <div className="brand-mark">M</div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 18 }}>MOiE Platform</div>
                <div style={{ fontSize: 12, color: "rgba(255,255,255,0.68)" }}>
                  Personal AI Mentor & Team Intelligence
                </div>
              </div>
            </div>
            <h1 style={{ margin: "0 0 12px", fontSize: 28, lineHeight: 1.2, letterSpacing: "-0.02em" }}>
              Zero duplicate logins. Strict personal privacy.
            </h1>
            <p style={{ margin: 0, fontSize: 14, color: "rgba(255,255,255,0.75)", lineHeight: 1.6 }}>
              Sign in with your existing <strong>COE Hub</strong> credentials. Your tasks, DSRs,
              Bugsy &amp; TestSmith work auto-sync into Career Coaching — while your Personal space
              remains 100% private.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 28 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#a5f3fc" }}>
              <ShieldCheck size={16} /> Hard DB &amp; API Personal Privacy Firewall
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#c4b5fd" }}>
              <Sparkles size={16} /> 13-Dimension Multi-Visual Lead Onboarding Gate
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#6ee7b7" }}>
              <Lock size={16} /> Closed-Loop iTransform Learning &amp; 15-Day Pulse
            </div>
          </div>
        </div>

        <div className="login-form-panel">
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Sign in with COE Hub</h2>
              <span className={`status-chip ${coeLive ? "live" : "demo"}`}>
                {coeLive ? "COE Hub Live" : "Seeded Fallback"}
              </span>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
              Reuses your COE Hub HS256 JWT identity automatically.
            </p>
          </div>

          {error && (
            <div
              style={{
                background: "rgba(244,63,94,0.16)",
                color: "#fda4af",
                border: "1px solid rgba(244,63,94,0.3)",
                padding: "10px 12px",
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>
              Email
              <input
                type="email"
                className="input-field"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>
              Password
              <input
                type="password"
                className="input-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="btn btn-primary" style={{ padding: "11px 16px" }} disabled={loading}>
              {loading ? "Authenticating..." : "Sign In"}
              <ArrowRight size={15} />
            </button>
          </form>

          {demoAccounts.length > 0 && (
            <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", marginBottom: 8 }}>
                Quick Demo Personas (when COE Hub :8000 is offline):
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: "6px 10px", fontSize: 12 }}
                    disabled={loading}
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.password);
                      performLogin(acc.email, acc.password);
                    }}
                  >
                    <UserCheck size={13} />
                    <span>{acc.name}</span>
                    <span className="badge badge-slate" style={{ fontSize: 10 }}>
                      {acc.role === "project_lead" ? "Lead" : acc.role}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
