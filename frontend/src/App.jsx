import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Lock, LogOut, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck } from "lucide-react";
import { api, getStoredToken, setStoredToken } from "./api/client";
import SharedNotificationBell from "./components/SharedNotificationBell";
import LoginPage from "./pages/LoginPage";
import CareerDashboard from "./pages/CareerDashboard";
import PersonalDashboard from "./pages/PersonalDashboard";
import LeadCareerDashboard from "./pages/LeadCareerDashboard";
import LeadTeamsWorkspace from "./pages/LeadTeamsWorkspace";
import AICore from "./ui/AICore";
import { Avatar } from "./ui/Rank";
import { ToastProvider } from "./ui/Toast";
import { SPACES, allowedSpaces, resolveRoute, routeHash, sectionsFor } from "./lib/nav";
import useMedia from "./lib/useMedia";

const RAIL_KEY = "moie.rail.v1";
const readRailPref = () => {
  try {
    const v = window.localStorage.getItem(RAIL_KEY);
    return v === "collapsed" || v === "expanded" ? v : null;
  } catch {
    return null;
  }
};

function Ambient() {
  return (
    <div className="ambient" aria-hidden="true">
      <span className="blob b1" />
      <span className="blob b2" />
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [hash, setHash] = useState(() => window.location.hash);
  const [onboardDeepLinkId, setOnboardDeepLinkId] = useState(null);
  const [feedbackDeepLinkId, setFeedbackDeepLinkId] = useState(null);

  /* ── Side menu: collapse to an icon strip, peek on hover, slide in as a drawer on phones ── */
  const isPhone = useMedia("(max-width: 760px)");
  const isTablet = useMedia("(max-width: 1100px)");
  const [railPref, setRailPref] = useState(readRailPref); // null = follow the viewport
  const [peek, setPeek] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const peekTimer = useRef(null);
  const collapsed = !isPhone && (railPref ?? (isTablet ? "collapsed" : "expanded")) === "collapsed";
  const compact = collapsed && !peek;

  const toggleRail = useCallback(() => {
    if (isPhone) {
      setDrawerOpen((o) => !o);
      return;
    }
    window.clearTimeout(peekTimer.current);
    setPeek(false);
    setRailPref(collapsed ? "expanded" : "collapsed");
  }, [isPhone, collapsed]);

  useEffect(() => {
    if (railPref) {
      try {
        window.localStorage.setItem(RAIL_KEY, railPref);
      } catch {
        /* storage unavailable: the preference just won't persist */
      }
    }
  }, [railPref]);

  // "[" or Ctrl/Cmd+B toggles the menu (never while typing); Escape closes the phone drawer.
  useEffect(() => {
    const onKey = (e) => {
      const el = e.target;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (e.key === "Escape" && drawerOpen) {
        setDrawerOpen(false);
        return;
      }
      if (typing || e.altKey || e.shiftKey) return;
      if ((e.key === "[" && !e.ctrlKey && !e.metaKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b")) {
        e.preventDefault();
        toggleRail();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleRail, drawerOpen]);

  useEffect(() => {
    if (!isPhone) setDrawerOpen(false);
  }, [isPhone]);
  useEffect(() => {
    setDrawerOpen(false);
  }, [hash]);
  useEffect(() => () => window.clearTimeout(peekTimer.current), []);

  // Hover (mouse only) slides the collapsed menu open without moving the page; leaving closes it.
  const railHover = (on) => (e) => {
    if (!collapsed || (e.pointerType && e.pointerType !== "mouse")) return;
    window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => setPeek(on), on ? 160 : 240);
  };
  const railFocus = (on) => (e) => {
    if (!collapsed) return;
    if (!on && e.currentTarget.contains(e.relatedTarget)) return;
    if (on && !e.target.matches?.(":focus-visible")) return;
    window.clearTimeout(peekTimer.current);
    setPeek(on);
  };

  // The URL hash is the single source of truth for "where am I".
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const route = useMemo(() => resolveRoute(hash, user), [hash, user]);

  const navigate = useCallback((space, section) => {
    const next = routeHash(space, section);
    if (window.location.hash !== next) window.location.hash = next;
  }, []);

  // If the hash is missing/invalid (e.g. first sign-in), normalise it without adding history.
  useEffect(() => {
    if (!user || !route.space) return;
    const wanted = routeHash(route.space, route.section);
    if (window.location.hash !== wanted) {
      window.history.replaceState(null, "", wanted);
      setHash(wanted);
    }
  }, [user, route]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    api
      .getMe()
      .then((me) => setUser(me))
      .catch(() => setStoredToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleAuthenticated = (me) => {
    // Land on the role's default space unless a deep link already pointed somewhere valid.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setHash("");
    setUser(me);
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setHash("");
  };

  const handleNotificationDeepLink = (link) => {
    if (!link) return;
    if (link.startsWith("/teams")) {
      const onbMatch = link.match(/onboard=([0-9a-fA-F-]+)/);
      const fbMatch = link.match(/feedback=([0-9a-fA-F-]+)/);
      if (onbMatch) setOnboardDeepLinkId(onbMatch[1]);
      if (fbMatch) setFeedbackDeepLinkId(fbMatch[1]);
      navigate("teams", onbMatch ? "onboarding" : fbMatch ? "members" : "overview");
    } else if (link.startsWith("/career")) {
      navigate("career", "overview");
    } else if (link.startsWith("/personal")) {
      navigate("personal", "command");
    }
  };

  /* ── Boot / auth gates ─────────────────────────────────────────────── */
  if (checkingAuth) {
    return (
      <>
        <Ambient />
        <div className="boot-screen" role="status">
          <AICore size={96} state="thinking" label="Connecting to MOiE" />
          <div className="t-label">Connecting to MOiE</div>
          <Loader2 size={16} className="spin muted" />
        </div>
      </>
    );
  }

  if (!user) {
    return (
      <ToastProvider>
        <Ambient />
        <LoginPage onAuthenticated={handleAuthenticated} />
      </ToastProvider>
    );
  }

  const { space, section } = route;
  const spaceMeta = SPACES[space];
  const sections = sectionsFor(space, user);
  const secIdx = Math.max(
    0,
    sections.findIndex((s) => s.id === section),
  );
  const spaces = allowedSpaces(user);
  const spaceIdx = Math.max(0, spaces.indexOf(space));
  const currentSection = sections[secIdx];

  const renderSpace = () => {
    if (space === "teams" && user.can_manage_teams) {
      return (
        <LeadTeamsWorkspace
          user={user}
          userId={user.id}
          section={section}
          onNavigate={(sec) => navigate("teams", sec)}
          initialOnboardTesterId={onboardDeepLinkId}
          initialFeedbackTesterId={feedbackDeepLinkId}
          onClearInitialTargets={() => {
            setOnboardDeepLinkId(null);
            setFeedbackDeepLinkId(null);
          }}
        />
      );
    }
    if (space === "career") {
      return user.can_manage_teams ? (
        <LeadCareerDashboard
          user={user}
          section={section}
          onNavigate={(sec) => navigate("career", sec)}
          onSwitchPersonal={() => navigate("personal", "command")}
          onSwitchTeams={() => navigate("teams", "overview")}
          onJumpToTeams={(testerId, actionType) => {
            if (actionType === "feedback_15d") {
              setFeedbackDeepLinkId(testerId);
              navigate("teams", "members");
            } else {
              setOnboardDeepLinkId(testerId);
              navigate("teams", "onboarding");
            }
          }}
        />
      ) : (
        <CareerDashboard
          user={user}
          section={section}
          onNavigate={(sec) => navigate("career", sec)}
          onSwitchPersonal={() => navigate("personal", "command")}
        />
      );
    }
    return <PersonalDashboard user={user} section={section} onNavigate={(sec) => navigate("personal", sec)} />;
  };

  return (
    <ToastProvider>
      <Ambient />
      <div className="app-shell" data-space={space} data-rail={collapsed ? "collapsed" : "expanded"}>
        {/* ── Command rail ───────────────────────────────────────────── */}
        {isPhone && drawerOpen && (
          <button type="button" className="rail-scrim" aria-label="Close menu" onClick={() => setDrawerOpen(false)} />
        )}
        <aside
          id="primary-rail"
          className={`rail${compact ? " is-compact" : ""}${peek ? " is-peek" : ""}${drawerOpen ? " is-open" : ""}`}
          data-space={space}
          aria-label="Primary"
          onPointerEnter={railHover(true)}
          onPointerLeave={railHover(false)}
          onFocus={railFocus(true)}
          onBlur={railFocus(false)}
        >
          <div className="brand">
            <AICore size={46} state="idle" />
            <div className="brand-text">
              <span className="wordmark">MOiE</span>
              <span className="tagline">Mentor of Intelligence &amp; Excellence</span>
            </div>
          </div>

          <nav className="space-deck" style={{ "--cols": spaces.length, "--idx": spaceIdx }} aria-label="Spaces">
            <span className="slider" aria-hidden="true" />
            {spaces.map((id) => {
              const s = SPACES[id];
              const Icon = s.icon;
              return (
                <button
                  key={id}
                  type="button"
                  className={`space-btn ${space === id ? "active" : ""}`}
                  onClick={() => navigate(id, sectionsFor(id, user)[0].id)}
                  aria-current={space === id ? "page" : undefined}
                  title={s.blurb}
                >
                  <Icon size={19} />
                  <span className="lbl">{s.label}</span>
                  {id === "career" && !user.career_unlocked && (
                    <Lock size={11} className="lock-pip" aria-label="Locked until lead onboarding" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="stack-sm" style={{ gap: 12 }}>
            <div className="sec-head">
              <span className="eyebrow" data-tone={spaceMeta.tone}>
                {spaceMeta.label} · Sections
              </span>
            </div>
            <nav className="sec-nav" style={{ "--idx": secIdx }} aria-label={`${spaceMeta.label} sections`}>
              <span className="indicator" aria-hidden="true" />
              {sections.map((s) => {
                const Icon = s.icon;
                const active = s.id === section;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`nav-item ${active ? "active" : ""}`}
                    onClick={() => navigate(space, s.id)}
                    aria-current={active ? "page" : undefined}
                    title={s.label}
                  >
                    <span className="nav-item-left">
                      <Icon size={17} />
                      <span className="nav-label">{s.label}</span>
                    </span>
                    {space === "career" && !user.career_unlocked && s.id === "overview" && (
                      <span className="nav-badge is-locked" aria-label="Locked">
                        <Lock size={13} />
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="rail-foot">
            <button
              type="button"
              className="rail-collapse"
              onClick={isPhone ? () => setDrawerOpen(false) : toggleRail}
              aria-expanded={isPhone ? drawerOpen : !collapsed}
              aria-controls="primary-rail"
              title={collapsed ? "Pin the menu open ([)" : "Collapse the menu ([)"}
            >
              {isPhone ? <PanelLeftClose size={16} /> : collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              <span className="rc-label">{isPhone ? "Close menu" : collapsed ? "Pin menu open" : "Collapse menu"}</span>
              {!isPhone && <kbd>[</kbd>}
            </button>
            <div className="guard" title="Personal data is isolated at the database and API layer">
              <ShieldCheck size={15} />
              <span>Privacy guard active</span>
            </div>
            <div className="operator-chip">
              <Avatar name={user.name} size={36} tone={spaceMeta.tone} />
              <div className="op-meta">
                <div className="op-name">{user.name}</div>
                <div className="op-role">{String(user.role || "").replace("_", " ")}</div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm"
                style={{ marginLeft: "auto" }}
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </aside>

        {/* ── Main ───────────────────────────────────────────────────── */}
        <div className="main-area">
          <header className="topbar" data-tone={spaceMeta.tone}>
            <div className="topbar-left">
              <button
                type="button"
                className="rail-toggle"
                onClick={toggleRail}
                aria-expanded={isPhone ? drawerOpen : !collapsed}
                aria-controls="primary-rail"
                aria-label={isPhone ? "Open menu" : collapsed ? "Expand menu" : "Collapse menu"}
                title={isPhone ? "Menu" : collapsed ? "Expand menu ([)" : "Collapse menu ([)"}
              >
                {isPhone ? <Menu size={18} /> : collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
              </button>
              <div className="brand-mini">
                <AICore size={34} state="idle" />
                <span
                  className="wordmark"
                  style={{ fontFamily: "var(--font-tech)", fontWeight: 800, letterSpacing: "0.22em", fontSize: 14 }}
                >
                  MOiE
                </span>
              </div>

              <div className="crumbs" aria-label="You are here">
                <span className="sp">
                  <span className="dot" style={{ background: "var(--tone)" }} />
                  {spaceMeta.label}
                </span>
                <span className="sep">/</span>
                <span className="cur">{currentSection?.label}</span>
              </div>
            </div>

            <div className="topbar-right">
              <div className="mobile-spaces" role="group" aria-label="Spaces">
                {spaces.map((id) => {
                  const Icon = SPACES[id].icon;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={space === id ? "active" : ""}
                      onClick={() => navigate(id, sectionsFor(id, user)[0].id)}
                      aria-label={SPACES[id].label}
                      aria-current={space === id ? "page" : undefined}
                    >
                      <Icon size={17} />
                    </button>
                  );
                })}
              </div>
              <span className={`status-chip ${user.coe_hub_live ? "live" : "demo"}`}>
                {user.coe_hub_live ? "COE Hub live" : "COE Hub fallback"}
              </span>
              <SharedNotificationBell onDeepLink={handleNotificationDeepLink} />
            </div>
          </header>

          <main className="content" id="main">
            <div className="page-enter" key={`${space}/${section}`}>
              {renderSpace()}
            </div>
          </main>
        </div>

        {/* Floating widgets portal here: above the page, below the menu, topbar-aware and under modals */}
        <div id="float-layer" className="float-layer" />

        {/* Mobile section nav */}
        <nav className="mobile-nav" data-space={space} aria-label={`${spaceMeta.label} sections`}>
          <div className="m-scroll">
            {sections.map((s) => {
              const Icon = s.icon;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`m-item ${s.id === section ? "active" : ""}`}
                  onClick={() => navigate(space, s.id)}
                  aria-current={s.id === section ? "page" : undefined}
                >
                  <Icon size={18} />
                  <span>{s.label.replace("Leadership ", "").replace("Team ", "")}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </ToastProvider>
  );
}
