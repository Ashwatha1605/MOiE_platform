import React, { useEffect, useState } from "react";
import { BellRing, CheckCircle2, RefreshCw, ShieldCheck, ShieldAlert, TrendingUp, UserPlus, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import OnboardingModal from "../components/OnboardingModal";
import WidgetBoard from "../ui/WidgetBoard";
import Feedback15DayModal from "../components/Feedback15DayModal";
import CrewCard, { badgeTone, roleLine } from "./teams/CrewCard";
import MemberDetail from "./teams/MemberDetail";
import { Empty, Metric, Notice, PageHead, Panel, PanelHead, SkeletonPage, Tag } from "../ui/Panel";
import { Avatar } from "../ui/Rank";
import { SegMeter } from "../ui/Meters";
import { useToast } from "../ui/Toast";
import { AXIS_TICK, ChartGradients, CURSOR_FILL, GRID_STROKE, LEGEND_STYLE, TOOLTIP_STYLE } from "../ui/chartTheme";
import { daysUntil, shortDate } from "../lib/gamification";

export default function LeadTeamsWorkspace({
  userId,
  user = null,
  section = "overview",
  onNavigate = () => { },
  initialOnboardTesterId,
  initialFeedbackTesterId,
  onClearInitialTargets,
}) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [onboardModal, setOnboardModal] = useState(null);
  const [feedbackModal, setFeedbackModal] = useState(null);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [folderTab, setFolderTab] = useState("progress"); // progress | ask
  const [folderProgress, setFolderProgress] = useState(null);

  const loadOverview = async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api.getTeamsOverview());
    } catch (err) {
      setError(err.message || "Failed to load Teams overview");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  // Notification deep links: open the matching modal once the roster is loaded.
  useEffect(() => {
    if (!data?.teammates?.length) return;
    if (initialOnboardTesterId) {
      const match = data.teammates.find((t) => t.tester_id === initialOnboardTesterId);
      if (match) setOnboardModal({ testerId: match.tester_id, projectId: match.project_id });
      if (onClearInitialTargets) onClearInitialTargets();
    } else if (initialFeedbackTesterId) {
      const match = data.teammates.find((t) => t.tester_id === initialFeedbackTesterId);
      if (match) setFeedbackModal({ testerId: match.tester_id, testerName: match.name, projectId: match.project_id });
      if (onClearInitialTargets) onClearInitialTargets();
    }
  }, [initialOnboardTesterId, initialFeedbackTesterId, data]);

  // Leaving the Members section closes any open profile.
  useEffect(() => {
    if (section !== "members") setSelectedFolder(null);
  }, [section]);

  const handleSyncRoster = async () => {
    setSyncing(true);
    try {
      const res = await api.syncRoster();
      toast.push({
        kind: "success",
        title: "Roster synced",
        body: `Synced ${res.synced_projects} project(s) from COE Hub (${res.source}).`,
      });
      await loadOverview();
    } catch (err) {
      setError(err.message || "Roster sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleRun15DayCheck = async () => {
    setSyncing(true);
    try {
      const res = await api.run15DayCheck();
      toast.push({
        kind: "success",
        title: "15-day check complete",
        body: `${res.feedback_check?.notifications_sent || 0} reminder(s), ${res.weekly_digests?.digests_updated || 0} digest(s) refreshed.`,
      });
      await loadOverview();
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncing(false);
    }
  };

  const openFolder = async (teammate, tab = "progress") => {
    setSelectedFolder(teammate);
    setFolderTab(tab);
    setFolderProgress(null);
    if (section !== "members") onNavigate("members");
    try {
      setFolderProgress(await api.getTeammateProgress(teammate.tester_id, teammate.project_id));
    } catch (err) {
      setError(err.message || "Could not load teammate career progress");
    }
  };

  if (loading && !data) return <SkeletonPage />;

  const teammates = data?.teammates || [];
  const isManagerView = Boolean(user?.is_manager || data?.managing_role === "project_lead");
  const subjectPlural = isManagerView ? "project leads" : "teammates";
  const subjectSingular = isManagerView ? "project lead" : "teammate";
  const banner = data?.onboarding_banner || { onboarded: 0, total: 0, pending: 0, feedback_due: 0 };
  const bannerPct = banner.total > 0 ? Math.round((banner.onboarded / banner.total) * 100) : 0;
  const kpis = data?.team_kpis || {};
  const attention = teammates.filter((t) => t.status_badge !== "On Track");

  const startOnboard = (t) => setOnboardModal({ testerId: t.tester_id, projectId: t.project_id });
  const crewKey = (t) => `${t.tester_id}-${t.project_id}`;

  const actions = (
    <>
      <button type="button" className="btn btn-secondary" onClick={handleRun15DayCheck} disabled={syncing}>
        <BellRing size={14} /> Run 15-day check
      </button>
      <button type="button" className="btn btn-emerald" onClick={handleSyncRoster} disabled={syncing}>
        <RefreshCw size={14} className={syncing ? "spin" : ""} /> {syncing ? "Syncing…" : "Sync COE Hub roster"}
      </button>
    </>
  );

  const privacyTag = (
    <Tag tone="emerald" icon={ShieldCheck}>
      Career data only · personal space isolated
    </Tag>
  );

  const feedback = (
    <>
      {error && (
        <Notice kind="error" onClose={() => setError("")}>
          {error}
        </Notice>
      )}
    </>
  );

  const modals = (
    <>
      {onboardModal && (
        <OnboardingModal
          testerId={onboardModal.testerId}
          projectId={onboardModal.projectId}
          onClose={() => setOnboardModal(null)}
          onSubmitted={(res) => {
            toast.push({
              kind: "unlock",
              title: "Career agent unlocked",
              body: `Generated ${res?.initialization?.top_tracks?.length || 3} skill tracks & ${res?.initialization?.recommended_courses?.length || 3} iTransform courses.`,
            });
            loadOverview();
            if (selectedFolder && selectedFolder.tester_id === onboardModal.testerId) openFolder(selectedFolder, folderTab);
          }}
        />
      )}
      {feedbackModal && (
        <Feedback15DayModal
          testerId={feedbackModal.testerId}
          testerName={feedbackModal.testerName}
          projectId={feedbackModal.projectId}
          onClose={() => setFeedbackModal(null)}
          onSubmitted={(res) => {
            toast.push({
              kind: "success",
              title: `15-day cycle #${res.cycle_number} saved`,
              body: `Next pulse due ${res.next_feedback_due_date}.`,
            });
            loadOverview();
            if (selectedFolder && selectedFolder.tester_id === feedbackModal.testerId) openFolder(selectedFolder, "progress");
          }}
        />
      )}
    </>
  );

  let body;
  switch (section) {
    /* ── Members: roster, or one teammate's development space ───────── */
    case "members":
      body = selectedFolder ? (
        <MemberDetail
          teammate={selectedFolder}
          tab={folderTab}
          setTab={setFolderTab}
          progress={folderProgress}
          onBack={() => setSelectedFolder(null)}
          onEditBaseline={() => startOnboard(selectedFolder)}
          onPulse={() =>
            setFeedbackModal({ testerId: selectedFolder.tester_id, testerName: selectedFolder.name, projectId: selectedFolder.project_id })
          }
          onReload={() => openFolder(selectedFolder, "progress")}
        />
      ) : (
        <div className="stack-lg">
          <PageHead
            tone="emerald"
            eyebrow={isManagerView ? "Manager · Project Leads" : "Teams · Members"}
            title={isManagerView ? "Your project leads" : "Your crew"}
            sub={
              isManagerView
                ? "One profile per project lead — onboard them to unlock their Career space, track progress, or ask MOiE a scoped question."
                : "One profile per teammate — open it for progress and trends, or ask MOiE a scoped question."
            }
            actions={actions}
          />
          {feedback}
          {teammates.length === 0 ? (
            <Panel tone="emerald">
              <Empty icon={Users} title={isManagerView ? "No project leads assigned yet" : "No teammates yet"} tone="emerald">
                {isManagerView
                  ? "Sync the COE Hub roster once your Manager role is assigned on COE Hub projects (or assign a project manager) to bring your leads in."
                  : "Sync the COE Hub roster to bring your team in."}
              </Empty>
            </Panel>
          ) : (
            <div className="crew-grid stagger">
              {teammates.map((t) => (
                <CrewCard
                  key={crewKey(t)}
                  t={t}
                  onOnboard={() => startOnboard(t)}
                  onOpen={() => openFolder(t, "progress")}
                  onAsk={() => openFolder(t, "ask")}
                />
              ))}
            </div>
          )}
        </div>
      );
      break;

    /* ── Onboarding pipeline ────────────────────────────────────────── */
    case "onboarding": {
      const pending = teammates.filter((t) => t.onboarding_status !== "active");
      const active = teammates.filter((t) => t.onboarding_status === "active");
      // Every block is a widget the user can move, resize, float or hide (see ui/WidgetBoard).
      const widgets = [
        {
          id: "readiness",
          title: "Crew readiness",
          tone: "amber",
          span: 12,
          render: () => (
            <Panel hero tone="amber">
              <PanelHead
                eyebrow="Crew readiness"
                title={`${banner.onboarded} / ${banner.total} onboarded`}
                tools={<b className="t-metric">{bannerPct}%</b>}
              />
              <SegMeter value={bannerPct} segments={28} tone="amber" size="lg" label="Team onboarding progress" />
              <div className="row-wrap">
                <Tag tone="amber">{banner.pending} pending</Tag>
                <Tag tone="violet">{banner.feedback_due} 15-day due</Tag>
              </div>
            </Panel>
          ),
        },
        {
          id: "pending",
          title: "Awaiting baseline",
          tone: "amber",
          span: 6,
          render: () => (
            <Panel tone="amber">
              <PanelHead eyebrow="Awaiting baseline" title={`${pending.length} pending`} />
              {pending.length === 0 ? (
                <Empty icon={CheckCircle2} title="Everyone is onboarded" tone="emerald">
                  New teammates will appear here after a roster sync.
                </Empty>
              ) : (
                <ul className="roster-list">
                  {pending.map((t) => (
                    <li key={crewKey(t)}>
                      <Avatar name={t.name} size={36} tone="amber" presence={t.presence_status} />
                      <span className="grow">
                        <b>{t.name}</b>
                        <span className="t-small">
                          {t.project_code} · {t.project_name}
                        </span>
                      </span>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => startOnboard(t)}>
                        <UserPlus size={13} /> Onboard
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ),
        },
        {
          id: "active",
          title: "Active crew",
          tone: "emerald",
          span: 6,
          render: () => (
            <Panel tone="emerald">
              <PanelHead eyebrow="Active crew" title={`${active.length} onboarded`} sub="15-day evaluation countdown per teammate" />
              {active.length === 0 ? (
                <Empty icon={Users} title="No active teammates yet" tone="emerald">
                  Onboard a teammate to start their 15-day cycle.
                </Empty>
              ) : (
                <ul className="roster-list">
                  {active.map((t) => {
                    const left = t.next_feedback_due_date ? daysUntil(t.next_feedback_due_date) : null;
                    const pct = left === null ? 0 : Math.round((Math.min(15, Math.max(0, 15 - left)) / 15) * 100);
                    return (
                      <li key={crewKey(t)}>
                        <Avatar name={t.name} size={36} tone={badgeTone(t.status_badge)} presence={t.presence_status} />
                        <span className="grow">
                          <b>{t.name}</b>
                          <SegMeter
                            value={pct}
                            segments={15}
                            size="sm"
                            tone={t.feedback_due ? "violet" : "emerald"}
                            label={`${t.name} 15-day window`}
                          />
                          <span className="t-small">
                            {left === null
                              ? "No evaluation scheduled"
                              : left < 0
                                ? `Overdue by ${Math.abs(left)}d`
                                : `${left}d to pulse · ${shortDate(t.next_feedback_due_date)}`}
                          </span>
                        </span>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openFolder(t, "progress")}>
                          Open
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          ),
        },
      ];
      body = (
        <div className="stack-lg">
          <PageHead
            tone="amber"
            eyebrow={isManagerView ? "Manager · Lead Onboarding" : "Teams · Onboarding"}
            title={isManagerView ? "Lead onboarding pipeline" : "Onboarding pipeline"}
            sub={
              isManagerView
                ? "Calibrate each project lead's baseline to unlock their Career space, growth tracks and 15-day audits. Leads retain full access to manage their testers while pending."
                : "Calibrate each teammate's baseline to unlock their career agent, growth tracks and courses."
            }
            actions={actions}
          />
          {feedback}
          <WidgetBoard boardId="teams.onboarding" userId={userId} widgets={widgets} />
        </div>
      );
      break;
    }

    /* ── Performance analytics (real overview data only) ────────────── */
    case "performance": {
      const rows = teammates
        .filter((t) => t.onboarding_status === "active")
        .map((t) => ({
          name: (t.name || "").split(" ")[0],
          done: t.weekly_tasks_submitted,
          open: Math.max(0, t.weekly_tasks_total - t.weekly_tasks_submitted),
          streak: t.dsr_streak_days,
          baseline: t.productivity_baseline_pct,
          target: t.productivity_target_pct,
        }));
      // Every block is a widget the user can move, resize, float or hide (see ui/WidgetBoard).
      const widgets = [
        {
          id: "kpis",
          title: "Team KPIs",
          tone: "cyan",
          span: 12,
          render: () => (
            <div className="grid-4 stagger">
              <Metric label="Tasks done" value={kpis.tasks_done ?? 0} tone="cyan" icon={CheckCircle2} hint="across the team, this week" />
              <Metric label="DSR compliance" value={kpis.dsr_compliance_pct ?? 0} unit="%" tone="emerald" icon={TrendingUp} />
              <Metric label="Active blockers" value={kpis.active_blockers ?? 0} tone="amber" icon={ShieldAlert} />
              <Metric label="Pending approvals" value={kpis.pending_approvals ?? 0} tone="violet" icon={Users} />
            </div>
          ),
        },
        {
          id: "empty",
          title: "Performance",
          tone: "cyan",
          span: 12,
          available: rows.length === 0,
          render: () => (
            <Panel tone="cyan">
              <Empty icon={Users} title="No onboarded teammates yet" tone="cyan">
                Performance appears once teammates complete onboarding.
              </Empty>
            </Panel>
          ),
        },
        {
          id: "output",
          title: "Weekly output",
          tone: "cyan",
          span: 6,
          available: rows.length > 0,
          render: () => (
            <Panel tone="cyan">
              <PanelHead eyebrow="Weekly output" title="Tasks submitted vs open" />
              <div style={{ width: "100%", height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                    {ChartGradients({ idPrefix: "tp" })}
                    <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                    <XAxis dataKey="name" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} cursor={CURSOR_FILL} />
                    <Legend iconType="circle" wrapperStyle={LEGEND_STYLE} />
                    <Bar dataKey="done" name="Submitted" stackId="a" fill="url(#tp-emerald)" />
                    <Bar dataKey="open" name="Open" stackId="a" fill="url(#tp-amber)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          ),
        },
        {
          id: "velocity",
          title: "Velocity",
          tone: "violet",
          span: 6,
          available: rows.length > 0,
          render: () => (
            <Panel tone="violet">
              <PanelHead eyebrow="Velocity" title="Baseline → target productivity" />
              <ul className="roster-list">
                {rows.map((r) => (
                  <li key={r.name}>
                    <span className="grow">
                      <span className="row-between">
                        <b>{r.name}</b>
                        <span className="t-small tabular">
                          {r.baseline ?? "—"}% → {r.target ?? "—"}%
                        </span>
                      </span>
                      <SegMeter value={r.baseline ?? 0} segments={24} tone="violet" size="sm" label={`${r.name} productivity baseline`} />
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ),
        },
      ];
      body = (
        <div className="stack-lg">
          <PageHead
            tone="cyan"
            eyebrow="Teams · Performance"
            title="Team performance"
            sub="This week's output, reporting discipline and velocity targets for onboarded teammates."
            actions={privacyTag}
          />
          {feedback}
          <WidgetBoard boardId="teams.performance" userId={userId} widgets={widgets} />
        </div>
      );
      break;
    }

    /* ── Overview: command readout ─────────────────────────────────── */
    case "overview":
    default: {
      // Every block is a widget the user can move, resize, float or hide (see ui/WidgetBoard).
      const widgets = [
        {
          id: "readiness",
          title: "Crew onboarding",
          tone: "emerald",
          span: 12,
          render: () => (
            <Panel hero tone="emerald">
              <PanelHead
                eyebrow={isManagerView ? "Lead onboarding" : "Crew onboarding"}
                title={`Onboarded ${banner.onboarded} / ${banner.total} ${subjectPlural}`}
                tools={privacyTag}
              />
              <SegMeter value={bannerPct} segments={30} tone="emerald" size="lg" label="Team onboarding progress" />
              <div className="row-between">
                <span className="t-small">
                  {banner.pending} pending · {banner.feedback_due} 15-day due
                </span>
                <b className="t-metric">{bannerPct}%</b>
              </div>
            </Panel>
          ),
        },
        {
          id: "kpis",
          title: "Team KPIs",
          tone: "cyan",
          span: 12,
          render: () => (
            <div className="grid-4 stagger">
              <Metric label="Tasks done" value={kpis.tasks_done ?? 0} tone="cyan" icon={CheckCircle2} hint="this week" />
              <Metric label="DSR compliance" value={kpis.dsr_compliance_pct ?? 0} unit="%" tone="emerald" icon={TrendingUp} />
              <Metric label="Active blockers" value={kpis.active_blockers ?? 0} tone="amber" icon={ShieldAlert} />
              <Metric label="Pending approvals" value={kpis.pending_approvals ?? 0} tone="violet" icon={Users} />
            </div>
          ),
        },
        {
          id: "roster",
          title: "Roster",
          tone: "emerald",
          span: 8,
          render: () => (
            <Panel tone="emerald">
              <PanelHead
                eyebrow="Crew"
                title={banner.onboarded > 0 ? `Onboarded roster (${banner.onboarded})` : "Roster"}
                tools={<button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("members")}>All members ({teammates.length})</button>}
              />
              {teammates.length === 0 ? (
                <Empty icon={Users} title="No teammates yet" tone="emerald">
                  Sync the COE Hub roster to bring your team in.
                </Empty>
              ) : (
                <div className="crew-grid is-compact">
                  {(teammates.some((t) => t.onboarding_status === "active")
                    ? teammates.filter((t) => t.onboarding_status === "active")
                    : teammates
                  )
                    .slice(0, 6)
                    .map((t) => (
                      <CrewCard key={crewKey(t)} t={t} onOnboard={() => startOnboard(t)} onOpen={() => openFolder(t, "progress")} onAsk={() => openFolder(t, "ask")} />
                    ))}
                </div>
              )}
            </Panel>
          ),
        },
        {
          id: "attention",
          title: "Needs attention",
          tone: "amber",
          span: 4,
          render: () => (
            <Panel tone="amber">
              <PanelHead
                eyebrow="Needs attention"
                title={`${attention.length} ${subjectSingular}${attention.length === 1 ? "" : "s"}`}
              />
              {attention.length === 0 ? (
                <Empty icon={CheckCircle2} title="Everyone is on track" tone="emerald">
                  Blockers, pending onboarding and due evaluations show up here.
                </Empty>
              ) : (
                <ul className="roster-list">
                  {attention.map((t) => (
                    <li
                      key={crewKey(t)}
                      style={{ cursor: "pointer" }}
                      onClick={() => (t.onboarding_status === "active" ? openFolder(t, "progress") : startOnboard(t))}
                    >
                      <Avatar name={t.name} size={34} tone={badgeTone(t.status_badge)} presence={t.presence_status} />
                      <span className="grow">
                        <b>{t.name}</b>
                        <span className="t-small">{roleLine(t)}</span>
                      </span>
                      <Tag tone={badgeTone(t.status_badge)}>{t.status_badge}</Tag>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ),
        },
      ];
      body = (
        <div className="stack-lg">
          <PageHead
            tone="emerald"
            eyebrow={isManagerView ? "Manager · Overview" : "Teams · Overview"}
            title={isManagerView ? "Managed leads command centre" : "Team command centre"}
            sub={
              isManagerView
                ? "Onboard project leads to unlock their Career space, review 15-day audits, or ask MOiE a scoped career question."
                : "One folder per teammate — open it for progress and completion trend, or ask MOiE a scoped question."
            }
            actions={actions}
          />
          {feedback}

          <WidgetBoard boardId="teams.overview" userId={userId} widgets={widgets} />
        </div>
      );
    }
  }

  return (
    <>
      {body}
      {modals}
    </>
  );
}
