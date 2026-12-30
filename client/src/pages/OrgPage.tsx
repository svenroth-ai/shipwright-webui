/*
 * OrgPage — the operator's Organization overview (FR-01.71). Chart → shared
 * documents (view-only) → one card per lead, in that fixed order (AC-1).
 *
 * The shared chart query supplies navigation presence. The page also
 * considers the independent roster read before rendering onboarding.
 * Keep confirmed data visible during refreshes and recheck a conflicting
 * missing result once. Onboarding requires confirmed absence on both reads.
 *
 * WU 14A (AS-8, AS-18): the chart is the tree of who steers whom; archived assistants are off it and sit behind the
 * "n archived assistants" link right below it, each with Restore. Both
 * render only when `present`; absent keeps the named not-set-up state,
 * never an empty chart.
 *
 * Mobile app (FR-01.38): the Org landing page uses neutral dark surfaces. A
 * phone has a back arrow to More, keeps "New assistant" as a plus button in the
 * title bar and shows Activity and Last night above the chart.
 */

import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { History, List, Moon, Network, Plus } from "lucide-react";

import { SegmentedControl } from "../components/common/SegmentedControl";
import { PageHead } from "../components/common/PageHead";
import { OrgChart, type TeamActivity } from "../components/org/OrgChart";
import { OrgDaemonControls } from "../components/org/OrgDaemonControls";
import { OrgArchivedList } from "../components/org/OrgArchivedList";
import { OrgSharedDocs } from "../components/org/OrgSharedDocs";
import { LeadCard } from "../components/org/LeadCard";
import { OrgThreadList } from "../components/org/OrgThread";
import { AuditTimelineModal } from "../components/org/AuditTimelineModal";
import { OrgOnboarding } from "../components/org/OrgOnboarding";
import { OrgClaudeTrust } from "../components/org/OrgClaudeTrust";
import { useQuery } from "@tanstack/react-query";
import { listTasks } from "../lib/externalApi";
import { hideWakeTasks } from "../lib/wakeTasks";
import { resolveBoardColumn } from "../lib/boardColumnApi";
import { assistantOwner } from "../lib/assistantOwner";
import { canApprove, canDecline, hasActions } from "../components/assistant-items/assistantItemModel";
import { useAssistantItems } from "../components/assistant-items/useAssistantItems";
import { usePendingLearnings } from "./inbox/InboxPendingLearnings";
import { pluginReviewOf } from "../lib/orgPluginReview";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { useOrgChart } from "../hooks/useOrgChart";
import { useOrgRoster } from "../hooks/useOrgRoster";
import { useOrgThreads } from "../hooks/useOrgThreads";
import { useWidthClass } from "../hooks/useWidthClass";
import { ApiError } from "../lib/externalApi";
import type { LeadsRosterResponse } from "../lib/orgApi";

export default function OrgPage() {
  const presence = useOrgChartPresence();
  const [activityOpen, setActivityOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const section = params.get("tab");
  const tab = section === "activity" || section === "shared" ? section : "team";
  const teamView = params.get("view") === "list" ? "list" : "chart";
  function setChoice(key: "tab" | "view", value: string) {
    const updated = new URLSearchParams(params);
    if (value === "team" || value === "chart") updated.delete(key);
    else updated.set(key, value);
    setParams(updated, { replace: true });
  }
  const chart = useOrgChart(true, true);
  const { data: roster, error: rosterError, isFetching: rosterFetching, refetch: refetchRoster } = useOrgRoster(true);
  const { refetch: refetchChart } = chart;
  const triedMismatch = useRef(new Set<"chart" | "roster">());
  const rosterAbsent = rosterError instanceof ApiError && rosterError.status === 404 && rosterError.code === "leadwright_absent";
  const chartDisagrees = presence === "absent" && roster !== undefined;
  const rosterDisagrees = chart.data !== undefined && rosterAbsent;
  useEffect(() => {
    if (presence === "present" && roster && !rosterError) triedMismatch.current.clear();
    if (chartDisagrees && !triedMismatch.current.has("chart")) {
      triedMismatch.current.add("chart");
      void refetchChart();
    }
    if (rosterDisagrees && !triedMismatch.current.has("roster")) {
      triedMismatch.current.add("roster");
      void refetchRoster();
    }
  }, [chartDisagrees, rosterDisagrees, presence, roster, rosterError, refetchChart, refetchRoster]);
  const absent = presence === "absent" && rosterAbsent && !chart.data && !roster;
  const checkingAbsence = absent && (chart.isFetching || rosterFetching);
  const confirmedAbsent = absent && !checkingAbsence;
  const loading = checkingAbsence || presence === "loading" || (presence === "absent" && !roster && !rosterError);
  const chartProblem = presence === "broken" || (presence === "absent" && (chart.data || chartDisagrees));
  const retry = () => { void refetchChart(); void refetchRoster(); };
  const retrying = chart.isFetching || rosterFetching;
  const phone = useWidthClass() === "compact";

  // Leadwright features activate only when Leadwright is present (assistant-sessions
  // WU B1): no links while absent, loading, or broken.
  const present = presence === "present" || chart.data !== undefined;
  const activity = (className: string) =>
    present && roster && roster.leads.length > 0 ? (
      <button type="button" onClick={() => setActivityOpen(true)} data-testid="org-activity-button" className={className}>
        <History size={16} aria-hidden="true" />
        Activity
      </button>
    ) : null;
  const lastNight = (className: string) =>
    present ? (
      <Link to="/org/inventory" state={{ from: "/org" }} data-testid="org-inventory-link" className={className} title="What your assistants did overnight">
        <Moon size={16} aria-hidden="true" />
        Last night
      </Link>
    ) : null;
  const newAssistant = present ? (
    <Link
      to="/org/new-lead"
      state={{ from: "/org" }}
      data-testid="org-new-lead-button"
      className="btn-primary"
      aria-label="Create assistant"
    >
      <Plus size={phone ? 20 : 16} aria-hidden="true" />
      Create assistant
    </Link>
  ) : null;

  const teamControl = <SegmentedControl className="org-team-tabs" label="Team view" value={teamView} onChange={value => setChoice("view",value)} options={[{value:"chart",label:<><Network size={15} aria-hidden="true"/> Chart</>},{value:"list",label:<><List size={15} aria-hidden="true"/> List</>}]} />;

  return (
    <div className="org-page flex h-full flex-col bg-[var(--color-bg)]" data-testid="org-page">
      <PageHead
        title="Organization"
        back={phone ? {to:"/more", label:"Back to More"} : undefined}
        testId="org-header"
        actionsClassName="chrome-dark-controls"
        actions={
          <div className="flex items-center gap-2">
            {newAssistant}
          </div>
        }
      />
      {roster && (
        <AuditTimelineModal
          open={activityOpen}
          onOpenChange={setActivityOpen}
          leads={roster.leads.map((l) => ({ leadId: l.leadId, name: l.name }))}
        />
      )}
      <div className="org-ground flex-1 overflow-y-auto">
        <div className="page-container org-stack w-full">
          {loading && !roster && <p className="org-note" role="status">Loading…</p>}
          {confirmedAbsent && <OrgOnboarding onOrganizationChanged={retry} />}
          {(present || confirmedAbsent) && <OrgClaudeTrust />}
          {chartProblem && (
            <OrgLoadError testId="org-page-broken" label="Couldn't load your organization"
              error={chartDisagrees ? "Organization data changed while loading." : chart.error?.message}
              retry={retry} retrying={retrying} />
          )}
          {!absent && rosterError && !chartProblem && (
            <OrgLoadError testId="org-roster-error" label="Couldn't load your assistants" error={rosterError.message}
              retry={retry} retrying={retrying} />
          )}
          {present && <SegmentedControl className="org-section-tabs" label="Organization sections" value={tab} onChange={value => setChoice("tab",value)} options={[{value:"team",label:"Team"},{value:"activity",label:"Activity"},{value:"shared",label:"Shared settings"}]} />}
          {present && !roster && !rosterError && !loading && <p className="org-note" role="status">Loading assistants…</p>}
          {(present || roster) && tab === "team" && <>
            {chart.data && (teamView === "chart" || !roster) && <OrgTeamChart chart={chart.data} roster={roster?.leads ?? []} viewControl={roster && teamControl} />}
            {roster && (teamView === "list" || !chart.data) && <OrgPageContent roster={roster} viewControl={chart.data && teamControl} />}
            {chart.data && <OrgArchivedList />}
          </>}
          {present && tab === "activity" && <section className="org-panel" aria-label="Organization activity"><div className="org-card org-actions p-3">{activity("btn-secondary")}{lastNight("btn-secondary")}</div></section>}
          {chart.data && tab === "shared" && <OrgSharedDocs />}
        </div>
      </div>
    </div>
  );
}

function OrgTeamChart({ chart, roster, viewControl }: Pick<React.ComponentProps<typeof OrgChart>, "chart" | "roster" | "viewControl">) {
  const tasks = useQuery({ queryKey: ["external-tasks", null], queryFn: () => listTasks({projectId:null}), select: hideWakeTasks, refetchInterval: 30_000, retry: false });
  const items = useAssistantItems();
  const proposals = usePendingLearnings(true);
  const activity = new Map<string, TeamActivity>();
  function counts(id: string) {
    const existing = activity.get(id);
    if (existing) return existing;
    const next = {active:0, decisions:0, learnings:0};
    activity.set(id,next);
    return next;
  }
  if (!tasks.isError) for (const task of tasks.data ?? []) {
    const owner = assistantOwner(task);
    if (owner && task.state !== "done" && resolveBoardColumn(task) !== "done" && (task.state === "active" || resolveBoardColumn(task) === "in_progress")) counts(owner.id).active++;
  }
  if (!items.error && !items.unread) for (const item of items.items) {
    if (hasActions(item) && (canApprove(item) || canDecline(item))) counts(item.assistantId).decisions++;
  }
  if (!proposals.isError) for (const entry of proposals.data?.entries ?? []) {
    if (pluginReviewOf(entry)) counts(entry.leadId).decisions++;
    else counts(entry.leadId).learnings++;
  }
  return <OrgChart chart={chart} roster={roster} viewControl={viewControl} activity={activity} footer={<OrgDaemonControls compact />} />;
}

function OrgLoadError({ testId, label, error, retry, retrying }: {
  testId: string; label: string; error: string | undefined; retry: () => void; retrying: boolean;
}) {
  return (
    <div className="org-card org-actions p-3" data-testid={testId}>
      <p role="alert">{label}{error ? `: ${error}` : "."}</p>
      <button type="button" className="btn-outline btn-row-level" onClick={retry} disabled={retrying}>
        {retrying ? "Checking…" : "Try again"}
      </button>
    </div>
  );
}

function OrgPageContent({ roster, viewControl }: { roster: LeadsRosterResponse; viewControl?: React.ReactNode }) {
  const { data: threads } = useOrgThreads();

  const nameOf = new Map(roster.leads.map((l) => [l.leadId, l.name]));
  return (
    <>
      <section className="org-panel" aria-labelledby="org-assistants-h">
        <div className="org-panel-h">
          <h2 id="org-assistants-h">{roster.leads.length} {roster.leads.length === 1 ? "assistant" : "assistants"}</h2>{viewControl}
        </div>
        <div className="leadlist" data-testid="org-lead-list">
          {roster.leads.map((lead) => (
            <div key={lead.leadId} className="leadwrap">
              <LeadCard
                lead={lead}
                compact
                reportsToName={lead.reportsTo === null ? undefined : nameOf.get(lead.reportsTo)}
                pageHref={`/org/assistants/${encodeURIComponent(lead.leadId)}`}
                threads={<OrgThreadList cards={threads?.[lead.leadId]} />}
              />
            </div>
          ))}
        </div>
        <OrgDaemonControls compact />
      </section>
    </>
  );
}
