import {
  Activity,
  BarChart3,
  BrainCircuit,
  Briefcase,
  Crosshair,
  GraduationCap,
  Trophy,
  Gauge,
  LayoutDashboard,
  NotebookPen,
  ShieldCheck,
  TrendingUp,
  User,
  UserPlus,
  Users,
} from "lucide-react";

/**
 * NAVIGATION MODEL
 * ---------------------------------------------------------------------------
 * Three spaces (existing tabs: personal | career | teams), each now with
 * contextual sections. Sections do NOT add backend routes — they are views over
 * the same endpoints each space already calls:
 *
 *   PERSONAL → GET /personal/overview            (shared by every personal section)
 *   CAREER   → GET /dashboard?scope=career       (tester)  |  GET /dashboard/lead  (lead)
 *   TEAMS    → GET /teams/overview + /teams/:id/progress
 *
 * The URL hash mirrors the selection (#/personal/missions) so the browser back
 * button and shared links work, without adding a router dependency.
 */

export const SPACES = {
  personal: { id: "personal", label: "Personal", tone: "violet", icon: User, blurb: "Private growth space" },
  career: { id: "career", label: "Career", tone: "cyan", icon: Briefcase, blurb: "Work-aware mentoring" },
  teams: { id: "teams", label: "Teams", tone: "emerald", icon: Users, blurb: "Crew command centre" },
};

export const PERSONAL_SECTIONS = [
  { id: "command", label: "Command Centre", icon: LayoutDashboard },
  { id: "mentor", label: "AI Mentor", icon: BrainCircuit },
  { id: "missions", label: "Missions", icon: Crosshair },
  { id: "skills", label: "Skills", icon: Gauge },
  { id: "achievements", label: "Achievements", icon: Trophy },
  { id: "reflection", label: "Reflection", icon: NotebookPen },
];

export const CAREER_SECTIONS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "mentor", label: "AI Mentor", icon: BrainCircuit },
  { id: "tracks", label: "Growth Tracks", icon: TrendingUp },
  { id: "operations", label: "Operations", icon: Activity },
  { id: "learning", label: "Learning", icon: GraduationCap },
];

export const LEAD_CAREER_SECTIONS = [
  { id: "overview", label: "Leadership Overview", icon: LayoutDashboard },
  { id: "mentor", label: "AI Mentor", icon: BrainCircuit },
  { id: "tracks", label: "Growth Tracks", icon: TrendingUp },
  { id: "operations", label: "Operations", icon: Activity },
  { id: "approvals", label: "Approvals", icon: ShieldCheck },
];

export const TEAMS_SECTIONS = [
  { id: "overview", label: "Team Overview", icon: LayoutDashboard },
  { id: "members", label: "Members", icon: Users },
  { id: "onboarding", label: "Onboarding", icon: UserPlus },
  { id: "performance", label: "Performance", icon: BarChart3 },
];

export function sectionsFor(space, user) {
  if (space === "personal") return PERSONAL_SECTIONS;
  if (space === "career") return user?.can_manage_teams ? LEAD_CAREER_SECTIONS : CAREER_SECTIONS;
  if (space === "teams") return TEAMS_SECTIONS;
  return [];
}

export function allowedSpaces(user) {
  return user?.can_manage_teams ? ["personal", "career", "teams"] : ["personal", "career"];
}

/** Existing behaviour: leads land in Teams, testers land in Career. */
export function defaultRoute(user) {
  return user?.can_manage_teams
    ? { space: "teams", section: "overview" }
    : { space: "career", section: "overview" };
}

export function parseHash(hash) {
  const [space, section] = String(hash || "")
    .replace(/^#\/?/, "")
    .split("?")[0]
    .split("/");
  return { space: space || null, section: section || null };
}

/** Resolve whatever the hash says into a route the current user may actually see. */
export function resolveRoute(hash, user) {
  const { space, section } = parseHash(hash);
  if (!user) return { space: null, section: null };
  if (!space || !allowedSpaces(user).includes(space)) return defaultRoute(user);
  const secs = sectionsFor(space, user);
  const valid = secs.some((s) => s.id === section);
  return { space, section: valid ? section : secs[0].id };
}

export const routeHash = (space, section) => `#/${space}/${section}`;
