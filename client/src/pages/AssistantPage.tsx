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

import { BookOpen, History, MessagesSquare } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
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
import { AssistantLearned, AssistantLearningArchive } from "../components/org/assistant/AssistantLearned";
import { AssistantFinished } from "../components/org/assistant/AssistantFinished";
import { AssistantAvatar, ProfileRowContent } from "../components/org/assistant/assistantBits";
import { OrgDecisionsProposedModal } from "../components/org/OrgDecisionsProposedModal";
import { pluginReviewOf } from "../lib/orgPluginReview";
import { usePendingLearnings } from "./inbox/InboxPendingLearnings";
import { useOrgChart } from "../hooks/useOrgChart";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { useDetailPanel } from "../hooks/useDetailPanel";
import { fetchLearningList, learningKeys } from "../lib/learningsApi";
import { fetchSharedSkills, sharedSkillKey } from "../lib/sharedSkillApi";
import { ApiError } from "../lib/externalApi";
import { assistantKeys, fetchAssistantPage, type AssistantPageView } from "../lib/assistantApi";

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
  const confirmedLearnings = learnings.data?.unfolded ?? 0;
  const proposals = usePendingLearnings(true);
  const pendingEntries = proposals.data?.entries.filter(entry => entry.leadId === view.id) ?? [];
  const pendingLearnings = pendingEntries.filter(entry => pluginReviewOf(entry) === null).length;
  const pendingPlugins = pendingEntries.length - pendingLearnings;
  const [params, setParams] = useSearchParams();
  const [skillOpen, setSkillOpen] = useState(params.get("skill") === "improve");
  const selected = params.get("tab");
  const tab = selected === "process" || selected === "learning" || selected === "settings" ? selected : params.get("observation") === "edit" ? "learning" : params.get("skill") === "improve" ? "settings" : "overview";
  useEffect(() => {
    if (tab === "settings" && skillOpen) {
      document.getElementById("assistant-skill-details")?.scrollIntoView({block: "nearest"});
    }
  }, [tab, skillOpen]);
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
      options={[{value:"overview",label:"Overview"},{value:"process",label:"Process"},{value:"learning",label:<>{"Learning"}{pendingLearnings > 0 && <span className="assistant-tab-count" aria-hidden="true">{pendingLearnings}</span>}</>},{value:"settings",label:"Settings"}]} />
    <div hidden={tab !== "overview"} className="assistant-section-body assistant-profile-section">
      <div className="assistant-columns"><div className="assistant-grid">
        <div className="assistant-col">
          <AssistantJobSummary view={view} onDetails={()=>{setSkillOpen(true); setTab("settings");}} />
          <AssistantCurrentTasks id={view.id} />
          <AssistantRecentChats id={view.id} />
        </div>
        <div className="assistant-col">
          <AssistantWaiting id={view.id} extra={pendingEntries.length ? <>{pendingLearnings > 0 && <LearningAttention count={pendingLearnings} onReview={()=>setTab("learning")}/>} {pendingPlugins > 0 && <button type="button" className="assistant-summary-row" onClick={()=>setTab("learning")}><ProfileRowContent icon={BookOpen} title={`Review ${pendingPlugins} plugin ${pendingPlugins === 1 ? "request" : "requests"}`} /></button>}</> : undefined} secondary={confirmedLearnings > 0 && <button type="button" className="assistant-summary-row" onClick={()=>setTab("learning")}><ProfileRowContent icon={History} title={`Review ${confirmedLearnings} confirmed ${confirmedLearnings === 1 ? "learning" : "learnings"}`} description="Review recorded learning" /></button>} />
          <div id="assistant-doing-now-section" tabIndex={-1}><AssistantDoingNow id={view.id} compact history={<AssistantFinished view={view} />} /></div>
        </div>
      </div></div>
    </div>
    <div hidden={tab !== "process"} data-testid="assistant-process-section">
      <AssistantWorkReviews view={view} processOutline={shared.data?.processOutline} onActivity={() => setTab("overview")} />
    </div>
    <div hidden={tab !== "learning"} className="assistant-profile-section assistant-columns">
      <div className="assistant-grid assistant-learning-section">
        <div className="assistant-col"><OrgDecisionsProposedModal open={tab === "learning"} onOpenChange={()=>{}} learningOnly assistantId={view.id} inline />
          <AssistantLearned id={view.id} showArchive={false} bundledObserver={view.bundledObserver} skill={view.bundledObserver ? undefined : view.skill} />
        </div>
        <div className="assistant-col"><section className="org-panel" aria-label="Observation"><div className="org-panel-h"><h2>Observation</h2></div>
          <LearningFocus view={view}/>
          <ObservationScopeLink id={view.id} stage={view.stage} />
          {!learnings.isError && <AssistantLearningArchive lines={learnings.data?.lines.filter(line=>!!line.archivedBy) ?? []}/>}
          <AssistantObservationStatus id={view.id} embedded />
        </section></div>
      </div>
    </div>
    <div hidden={tab !== "settings"} className="assistant-columns assistant-profile-section">
      <AssistantSettings view={view} communication={<AssistantCommunication id={view.id} stage={view.stage} embedded />} />
      {view.manages.length > 0 && <section className="org-panel"><div className="org-panel-h"><h2>Reports to this assistant</h2></div>{view.manages.map(person => <p key={person.id}>{person.name}</p>)}</section>}
      <details id="assistant-skill-details" className="assistant-skill-disclosure org-panel" open={skillOpen} onToggle={event=>setSkillOpen(event.currentTarget.open)}>
        <summary className="assistant-summary-row"><ProfileRowContent icon={BookOpen} title="Skill details" description="Inspect, edit and improve the skill" /></summary>
        <div className="assistant-grid"><AssistantJob view={view} shared={shared.data??undefined} sharedError={shared.isError} onSharedRetry={()=>void shared.refetch()} /></div>
      </details>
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
  return <AssistantObservationScope id={id} stage={stage} embedded initialOpen={new URLSearchParams(search).get("observation") === "edit"} />;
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
        title={<>{page.data && <AssistantAvatar name={page.data.name} stage={page.data.stage} />}{page.data?.name ?? known?.name ?? "Assistant"}</>}
        sub={page.data ? `${page.data.stage[0].toUpperCase()}${page.data.stage.slice(1)} · Reports to ${page.data.reportsTo?.name ?? "you"}` : undefined}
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
