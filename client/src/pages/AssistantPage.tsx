/*
 * AssistantPage — one assistant (assistant-sessions WU 14B, AS-9, mockup
 * 07-assistant): the header names it and whom it reports to; the job card
 * shows the skill (its name opens the SKILL.md) and the control hint; then
 * Settings, Doing now, Waiting for you, What it learned and What it finished.
 * Every Edit opens the wizard's step as a dialog and the control hint's Fix
 * creates a skill-check task with control on (WU 9B); Fold is WU 10's;
 * Waiting for you carries the same Approve, Decline and Discuss as the
 * Inbox (14D).
 *
 * Presence gating (WU B1): the page shows only when Leadwright's state file
 * exists. `absent` shows the shared "not set up" sentence; `broken` shows the
 * error, never the not-set-up sentence (broken is not absent).
 *
 * The title bar's back arrow returns to the Org page. Every box is the Org
 * panel (org-panels.css); a narrow body stacks the two columns. The route body
 * is the one scroller (CLAUDE.md rule 27); on a desktop or a tablet held
 * sideways a waiting item's details open beside it, as in the Inbox.
 */

import { MessagesSquare } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { useForgetDecisionFailuresOnLeave } from "../lib/heldDecision";
import { SegmentedControl } from "../components/common/SegmentedControl";
import { AssistantRecentChats } from "../components/org/assistant/AssistantRecentChats";
import { AssistantCurrentTasks } from "../components/org/assistant/AssistantCurrentTasks";
import { PageHead } from "../components/common/PageHead";
import { DetailProvider } from "../components/common/detailSelection";
import { LeadwrightNotSetUp } from "../components/org/LeadwrightNotSetUp";
import { AssistantWorkReviews } from "../components/org/assistant/AssistantWorkReviews";
import { AssistantJobSummary, LearningAttention } from "../components/org/assistant/AssistantJobSummary";
import { LearningFocus } from "../components/org/assistant/LearningFocus";
import { AssistantJob } from "../components/org/assistant/AssistantJob";
import { AssistantObservationStatus } from "../components/org/assistant/AssistantObservationStatus";
import { AssistantCommunication } from "../components/org/AssistantCommunication";
import { AssistantObservationScope } from "../components/org/AssistantObservationScope";
import { AssistantSettings } from "../components/org/assistant/AssistantSettings";
import { AssistantDoingNow, AssistantWaiting } from "../components/org/assistant/AssistantSections";
import { AssistantLearned } from "../components/org/assistant/AssistantLearned";
import { AssistantFinished } from "../components/org/assistant/AssistantFinished";
import { useOrgChart } from "../hooks/useOrgChart";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { useDetailPanel } from "../hooks/useDetailPanel";
import { fetchLearningList, learningKeys } from "../lib/learningsApi";
import { fetchSharedSkills, sharedSkillKey } from "../lib/sharedSkillApi";
import { ApiError } from "../lib/externalApi";
import { assistantKeys, fetchAssistantPage, type AssistantPageView } from "../lib/assistantApi";

function names(list: { name: string }[]): string {
  const all = list.map((a) => a.name);
  return all.length <= 1 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
}

function subline(view: AssistantPageView): string {
  const reports = `${view.stage[0].toUpperCase() + view.stage.slice(1)} · Reports to ${view.reportsTo?.name ?? "you"}`;
  const team = names(view.manages);
  return view.manages.length > 0 ? `${reports} · steers ${view.manages.length > 2 || team.length > 65 ? `${view.manages.length} assistants` : team}` : reports;
}

function Note({ children, error = false, testId }: { children: ReactNode; error?: boolean; testId: string }) {
  return (
    <p className="org-note" data-testid={testId} role={error ? "alert" : undefined}>
      {children}
    </p>
  );
}

function AssistantBody({ view }: { view: AssistantPageView }) {
  const shared = useQuery({queryKey:sharedSkillKey(view.id),queryFn:()=>fetchSharedSkills(view.id),retry:false});
  const learnings = useQuery({queryKey:learningKeys.list(view.id),queryFn:()=>fetchLearningList(view.id),retry:false,staleTime:30_000});
  const pendingLearnings = learnings.data?.unfolded ?? 0;
  const [params, setParams] = useSearchParams();
  const selected = params.get("tab");
  const tab = selected === "process" || selected === "learning" || selected === "settings" ? selected : params.get("observation") === "edit" ? "learning" : params.get("skill") === "improve" ? "settings" : "overview";
  function setTab(next: "overview" | "process" | "learning" | "settings") {
    const updated = new URLSearchParams(params);
    updated.delete("observation");
    updated.delete("skill");
    if (next === "overview") updated.delete("tab");
    else updated.set("tab", next);
    setParams(updated, { replace: true });
  }
  return <>
    <SegmentedControl label="Assistant sections" className="org-section-tabs" value={tab} onChange={setTab}
      options={[{value:"overview",label:"Overview"},{value:"process",label:"Process"},{value:"learning",label:"Learning"},{value:"settings",label:"Settings"}]} />
    <div hidden={tab !== "overview"} className="assistant-section-body assistant-profile-section">
      <div className="assistant-columns"><div className="assistant-grid">
        <div className="assistant-col">
          <AssistantCurrentTasks id={view.id} />
          <AssistantJobSummary view={view} onDetails={()=>setTab("settings")} />
          <AssistantRecentChats id={view.id} />
        </div>
        <div className="assistant-col">
          <AssistantWaiting id={view.id} extra={pendingLearnings > 0 ? <LearningAttention count={pendingLearnings} onReview={()=>setTab("learning")}/> : undefined} />
          <div id="assistant-doing-now-section" tabIndex={-1}><AssistantDoingNow id={view.id} compact /></div>
          <AssistantFinished view={view} />
        </div>
      </div></div>
    </div>
    <div hidden={tab !== "process"} data-testid="assistant-process-section">
      <AssistantWorkReviews view={view} processOutline={shared.data?.processOutline} onActivity={() => setTab("overview")} />
    </div>
    <div hidden={tab !== "learning"} className="assistant-grid assistant-learning-section assistant-profile-section">
      <section className="org-panel" aria-label="Learning focus"><div className="org-card org-rows"><LearningFocus view={view}/></div></section>
      <AssistantLearned id={view.id} bundledObserver={view.bundledObserver} skill={view.bundledObserver ? undefined : view.skill} />
      <ObservationScopeLink id={view.id} stage={view.stage} />
      <AssistantObservationStatus id={view.id} />
    </div>
    <div hidden={tab !== "settings"} className="assistant-columns assistant-profile-section">
      <div className="assistant-grid">
        <div className="assistant-col"><AssistantSettings view={view} /><AssistantCommunication id={view.id} stage={view.stage} /></div>
        <div className="assistant-col"><AssistantJob view={view} shared={shared.data??undefined} sharedError={shared.isError} onSharedRetry={()=>void shared.refetch()} /></div>
      </div>
    </div>
  </>;
}

function AssistantContent({ page }: { page: UseQueryResult<AssistantPageView> }) {
  if (page.isPending) return <Note testId="assistant-page-loading">Loading…</Note>;
  if (page.isError) {
    // The state file went away after presence read it (WU 14A, from the 14B doubt review):
    // that is "not set up", the same sentence the absent presence shows, never an error.
    if (page.error instanceof ApiError && page.error.code === "leadwright_absent") {
      return (
        <div className="org-note">
          <LeadwrightNotSetUp testId="assistant-page-not-installed" subject="this assistant" />
        </div>
      );
    }
    // Keyed on the code, not the status: a 403 symlink_forbidden is broken, not absent.
    const gone = page.error instanceof ApiError && (page.error.code === "unknown_lead" || page.error.code === "invalid_lead_id");
    return gone ? (
      <Note testId="assistant-page-unknown">This assistant is not on the org chart.</Note>
    ) : (
      <Note error testId="assistant-page-error">
        Couldn't load this assistant: {page.error instanceof Error ? page.error.message : "unknown error"}
      </Note>
    );
  }
  return <AssistantBody view={page.data} />;
}

function ObservationScopeLink({ id, stage }: { id: string; stage: string }) {
  const { search } = useLocation();
  return <AssistantObservationScope id={id} stage={stage} initialOpen={new URLSearchParams(search).get("observation") === "edit"} />;
}

export default function AssistantPage() {
  // A failed decision shown here must not follow the person to the Inbox.
  useForgetDecisionFailuresOnLeave();
  const { assistantId = "" } = useParams();
  const { state, search } = useLocation();
  const inboxOrigin = state?.from === "/inbox";
  const presence = useOrgChartPresence();
  const chart = useOrgChart();
  const known = chart.data && Object.hasOwn(chart.data.leads, assistantId) ? chart.data.leads[assistantId] : undefined;
  const page = useQuery({ queryKey: assistantKeys.page(assistantId), queryFn: () => fetchAssistantPage(assistantId), retry: false, enabled: presence === "present" });
  const [selected, setSelected] = useState<string | null>(null);
  const withPanel = useDetailPanel();
  const [panel, setPanel] = useState<HTMLElement | null>(null);

  return (
    <div className="assistant-page flex h-full flex-col bg-[var(--color-bg)]" data-testid="assistant-page">
      <PageHead
        title={page.data?.name ?? known?.name ?? "Assistant"}
        sub={page.data ? subline(page.data) : undefined}
        testId="assistant-header"
        titleTestId="assistant-title"
        actions={page.data && <Link to={`/chat?assistant=${encodeURIComponent(assistantId)}`} state={{ from: `/org/assistants/${encodeURIComponent(assistantId)}` }} className="btn-primary assistant-profile-chat" aria-label={`Chat with ${page.data.name}`} title={`Chat with ${page.data.name}`}><MessagesSquare size={19} aria-hidden="true" /><span>Chat</span></Link>}
        back={{ to: inboxOrigin ? "/inbox" : "/org", label: inboxOrigin ? "Back to Inbox" : "Back to Org", testId: "assistant-back", replace: search !== "" }}
      />
      <DetailProvider selected={selected} onSelect={setSelected} panel={withPanel ? panel : null}>
        <div className="inbox-body flex min-h-0 flex-1">
          <div className="inbox-scroll org-ground min-w-0 flex-1 overflow-y-auto">
            <div className="page-container org-stack w-full">
              {presence === "loading" && <Note testId="assistant-page-loading">Loading…</Note>}
              {presence === "absent" && (
                <div className="org-note">
                  <LeadwrightNotSetUp testId="assistant-page-not-installed" subject="this assistant" />
                </div>
              )}
              {presence === "broken" && (
                <Note error testId="assistant-page-broken">
                  Couldn't load your organization: {chart.error instanceof Error ? chart.error.message : "unknown error"}
                </Note>
              )}
              {presence === "present" && <AssistantContent key={assistantId} page={page} />}
            </div>
          </div>
          {withPanel && <aside ref={setPanel} className="inbox-panel" data-testid="assistant-detail-panel" />}
        </div>
      </DetailProvider>
    </div>
  );
}
