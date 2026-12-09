import React, { useEffect, useState } from "react";
import { Briefcase, Lock, LogOut, ShieldCheck, Users } from "lucide-react";
import { api, getStoredToken, setStoredToken } from "./api/client";
import SharedNotificationBell from "./components/SharedNotificationBell";
import LoginPage from "./pages/LoginPage";
import CareerDashboard from "./pages/CareerDashboard";
import PersonalDashboard from "./pages/PersonalDashboard";
import LeadCareerDashboard from "./pages/LeadCareerDashboard";
import LeadTeamsWorkspace from "./pages/LeadTeamsWorkspace";

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState("career"); // career | personal | teams
  const [onboardDeepLinkId, setOnboardDeepLinkId] = useState(null);
  const [feedbackDeepLinkId, setFeedbackDeepLinkId] = useState(null);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    api
      .getMe()
      .then((me) => {
        setUser(me);
        setActiveTab(me.can_manage_teams ? "teams" : "career");
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleAuthenticated = (me) => {
    setUser(me);
    setActiveTab(me.can_manage_teams ? "teams" : "career");
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
  };

  const handleNotificationDeepLink = (link) => {
    if (!link) return;
    if (link.startsWith("/teams")) {
      setActiveTab("teams");
      const onbMatch = link.match(/onboard=([0-9a-fA-F-]+)/);
      const fbMatch = link.match(/feedback=([0-9a-fA-F-]+)/);
      if (onbMatch) setOnboardDeepLinkId(onbMatch[1]);
      if (fbMatch) setFeedbackDeepLinkId(fbMatch[1]);
    } else if (link.startsWith("/career")) {
      setActiveTab("career");
    } else if (link.startsWith("/personal")) {
      setActiveTab("personal");
    }
  };

  if (checkingAuth) {
    return (
      <div className="login-page">
        <div className="card">Connecting to MOiE Mentoring Platform...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="app-shell">
      {/* Clean Left Sidebar: Personal, Career, Teams (matching Section 2 Platform Structure) */}
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-mark">M</div>
          <div>
            <div className="brand-title">MOiE Mentor</div>
            <div className="brand-sub">COE Hub Connected</div>
          </div>
        </div>

        <button
          type="button"
          className={`nav-item ${activeTab === "personal" ? "active" : ""}`}
          onClick={() => setActiveTab("personal")}
        >
          <span className="nav-item-left">
            <Lock size={17} />
            <span>Personal</span>
          </span>
          <span className="badge badge-indigo">Private</span>
        </button>

        <button
          type="button"
          className={`nav-item ${activeTab === "career" ? "active" : ""}`}
          onClick={() => setActiveTab("career")}
        >
          <span className="nav-item-left">
            <Briefcase size={17} />
            <span>Career</span>
          </span>
          {!user.career_unlocked && <span className="badge badge-amber">Locked</span>}
        </button>

        {user.can_manage_teams && (
          <button
            type="button"
            className={`nav-item ${activeTab === "teams" ? "active" : ""}`}
            onClick={() => setActiveTab("teams")}
          >
            <span className="nav-item-left">
              <Users size={17} />
              <span>Teams</span>
            </span>
          </button>
        )}

        <div style={{ marginTop: "auto", paddingTop: 16, borderTop: "1px solid var(--border-subtle)" }}>
          <div
            style={{
              fontSize: 12,
              color: "var(--text-muted)",
              marginBottom: 10,
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <ShieldCheck size={14} color="#10b981" />
            <span>Privacy Guard Active</span>
          </div>
          <button type="button" className="nav-item" onClick={handleLogout}>
            <span className="nav-item-left">
              <LogOut size={16} />
              <span>Sign Out</span>
            </span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="main-area">
        <header className="topbar">
          <div className="space-switcher">
            <button
              type="button"
              className={`space-pill ${activeTab === "personal" ? "active" : ""}`}
              onClick={() => setActiveTab("personal")}
            >
              <Lock size={14} /> Personal
            </button>
            <button
              type="button"
              className={`space-pill ${activeTab === "career" ? "active" : ""}`}
              onClick={() => setActiveTab("career")}
            >
              <Briefcase size={14} /> Career
            </button>
            {user.can_manage_teams && (
              <button
                type="button"
                className={`space-pill ${activeTab === "teams" ? "active" : ""}`}
                onClick={() => setActiveTab("teams")}
              >
                <Users size={14} /> Teams
              </button>
            )}
          </div>

          <div className="topbar-right">
            <span className={`status-chip ${user.coe_hub_live ? "live" : "demo"}`}>
              {user.coe_hub_live ? "COE Hub Live (:8000)" : "COE Hub Fallback"}
            </span>
            <SharedNotificationBell onDeepLink={handleNotificationDeepLink} />
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: "rgba(99, 102, 241, 0.22)",
                  color: "#a5b4fc",
                  fontWeight: 800,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {user.name?.[0] || "U"}
              </div>
              <div style={{ lineHeight: 1.2 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{user.name}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "capitalize" }}>
                  {user.role.replace("_", " ")}
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="content-wrap">
          {activeTab === "teams" && user.can_manage_teams && (
            <LeadTeamsWorkspace
              initialOnboardTesterId={onboardDeepLinkId}
              initialFeedbackTesterId={feedbackDeepLinkId}
              onClearInitialTargets={() => {
                setOnboardDeepLinkId(null);
                setFeedbackDeepLinkId(null);
              }}
            />
          )}

          {activeTab === "career" &&
            (user.can_manage_teams ? (
              <LeadCareerDashboard
                user={user}
                onJumpToTeams={(testerId, actionType) => {
                  if (actionType === "feedback_15d") setFeedbackDeepLinkId(testerId);
                  else setOnboardDeepLinkId(testerId);
                  setActiveTab("teams");
                }}
              />
            ) : (
              <CareerDashboard user={user} onSwitchPersonal={() => setActiveTab("personal")} />
            ))}

          {activeTab === "personal" && <PersonalDashboard user={user} />}
        </main>
      </div>
    </div>
  );
}
