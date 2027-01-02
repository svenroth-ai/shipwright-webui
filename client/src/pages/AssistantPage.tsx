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

import { Activity, ArrowRight, BookOpen, CircleDot, History, MessagesSquare } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useLearningReview } from "../hooks/useLearningReview";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { useForgetDecisionFailuresOnLeave } from "../lib/heldDecision";
import { SegmentedControl } from "../components/common/SegmentedControl";
import { AssistantRecentChats } from "../components/org/assistant/AssistantRecentChats";
import { AssistantCurrentTasks, assignedOpenTasks, isActiveBoardTask } from "../components/org/assistant/AssistantCurrentTasks";
import { PageHead } from "../components/common/PageHead";
import { useAssistantItems } from "../components/assistant-items/useAssistantItems";
import { DetailProvider } from "../components/common/detailSelection";
import { LeadwrightNotSetUp } from "../components/org/LeadwrightNotSetUp";
import { AssistantWorkReviews } from "../components/org/assistant/AssistantWorkReviews";
import { AssistantJobSummary, LearningAttention } from "../components/org/assistant/AssistantJobSummary";
import { AssistantReadiness } from "../components/org/assistant/AssistantReadiness";
import { ReviewWithAssistant, savedLearningTopics, hasSavedLearningReview } from "../components/org/assistant/ReviewWithAssistant";
import { LearningFocus } from "../components/org/assistant/LearningFocus";
import { AssistantJob } from "../components/org/assistant/AssistantJob";
import { AssistantObservationStatus } from "../components/org/assistant/AssistantObservationStatus";
import { AssistantCommunication } from "../components/org/AssistantCommunication";
import { AssistantObservationScope } from "../components/org/AssistantObservationScope";
import { AssistantSettings } from "../components/org/assistant/AssistantSettings";
import { AssistantDoingNow, AssistantWaiting } from "../components/org/assistant/AssistantSections";
import { AssistantLearned, AssistantLearningArchive } from "../components/org/assistant/AssistantLearned";
import { AssistantActivityHistory } from "../components/org/assistant/AssistantActivityHistory";
import { AssistantAvatar, ProfileRowContent, Sheet } from "../components/org/assistant/assistantBits";
import { OrgDecisionsProposedModal } from "../components/org/OrgDecisionsProposedModal";
import { pluginReviewOf } from "../lib/orgPluginReview";
import { usePendingLearnings } from "./inbox/InboxPendingLearnings";
import { useExternalTasks } from "../hooks/useExternalTasks";
import { useWidthClass } from "../hooks/useWidthClass";
import { useOrgChart } from "../hooks/useOrgChart";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { useDetailPanel } from "../hooks/useDetailPanel";
import { assistantChatKey, listAssistantWork } from "../lib/assistantChatApi";
import { isConfirmedPersonalLearning } from "../components/org/assistant/AssistantLearnedLine";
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

function assistantTab(params: URLSearchParams) {
  const selected = params.get("tab");
  if (selected === "process" || selected === "learning" || selected === "settings") return selected;
  if (params.get("observation") === "edit") return "learning";
  if (params.get("skill") === "improve") return "settings";
  return "overview";
}

function AssistantBody({ view }: { view: AssistantPageView }) {
  const shared = useQuery({queryKey:sharedSkillKey(view.id),queryFn:()=>fetchSharedSkills(view.id),retry:false});
  const learnings = useQuery({queryKey:learningKeys.list(view.id),queryFn:()=>fetchLearningList(view.id),retry:false,staleTime:30_000});
  const confirmedLearnings = learnings.isError ? 0 : learnings.data?.lines.filter(isConfirmedPersonalLearning).length ?? 0;
  const proposals = usePendingLearnings(true);
  const pendingEntries = proposals.isError ? [] : proposals.data?.entries.filter(entry => entry.leadId === view.id) ?? [];
  const pendingDecisions=proposals.isError?0:(proposals.data?.decisionEntries??[]).filter(entry=>entry.leadId===view.id).length;
  const pendingLearnings = pendingEntries.filter(entry => pluginReviewOf(entry) === null).length;
  const pendingPlugins = pendingEntries.length - pendingLearnings;
  const tasks = useExternalTasks();
  const assignments = useQuery({queryKey:[...assistantChatKey,"board"],queryFn:listAssistantWork,retry:false,refetchInterval:30_000});
  const waiting = useAssistantItems();
  const activeTask = assignedOpenTasks(tasks.isError ? [] : tasks.data ?? [], view.id, assignments.isError ? [] : assignments.data?.work ?? []).find(isActiveBoardTask);
  const featuredTask = !waiting.isPending && waiting.error === null && !waiting.unread && !waiting.items.some(item=>item.assistantId===view.id) ? activeTask : undefined;
  const [params, setParams] = useSearchParams();
  const {state}=useLocation();
  const confirmedDetail=useRef<HTMLDetailsElement>(null);

  const tab = assistantTab(params);
  const reviewAvailable=tab==="learning"&&(pendingLearnings>0||params.get("review")==="assistant"||hasSavedLearningReview(view.id));
  const learningReview=useLearningReview(view.id,reviewAvailable);
  function setTab(next: "overview" | "process" | "learning" | "settings") {
    const updated = new URLSearchParams(params);
    updated.delete("observation");
    updated.delete("skill");
    updated.delete("review");
    updated.delete("activity");
    if (next !== "settings") updated.delete("setting");
    if (next === "overview") updated.delete("tab");
    else updated.set("tab", next);
    setParams(updated, { replace: true, state });
  }
  function setActivity(open: boolean) {
    const updated = new URLSearchParams(params);
    if (open) updated.set("activity", "history");
    else updated.delete("activity");
    setParams(updated, { replace: true, state });
  }
  function openLearning(kind: "confirmed" | "learning" | "plugin") {
    const updated=new URLSearchParams(params);
    updated.set("tab","learning");
    updated.set("review",kind);
    updated.delete("setting");updated.delete("skill");updated.delete("observation");
    setParams(updated,{replace:true,state});
  }
  useEffect(()=>{
    if(tab==="learning" && params.get("review")==="confirmed" && confirmedDetail.current) {
      confirmedDetail.current.open=true;
      confirmedDetail.current.scrollIntoView?.({block:"nearest"});
      confirmedDetail.current.querySelector("summary")?.focus();
    }
  },[tab,params]);
  useEffect(()=>{
    if (learnings.isError && confirmedDetail.current) confirmedDetail.current.open = true;
  }, [learnings.isError]);
  const fallback = featuredTask ? <>
      <div className="studio-priority-copy"><p className="studio-eyebrow"><CircleDot size={18} aria-hidden="true"/>In progress</p><h2>{featuredTask.title}</h2><p>Current Board task</p></div>
      <Link to={"/tasks/" + encodeURIComponent(featuredTask.taskId)} className="btn-primary studio-primary">View task <ArrowRight size={17}/></Link>
    </> : pendingEntries.length + pendingDecisions > 0 ? <>
      <div className="studio-priority-copy"><p className="studio-eyebrow"><BookOpen size={18} aria-hidden="true"/>{pendingDecisions?"Proposal review":"Learning review"}</p><h2>{pendingEntries.length+pendingDecisions} {pendingEntries.length+pendingDecisions===1 ? "proposal" : "proposals"} to review</h2><p>{pendingDecisions?"Review the assistant’s pending proposals.":"Review what this assistant has learned and where it belongs."}</p></div>
      <button type="button" className="btn-primary studio-primary" onClick={()=>setTab("learning")}>{pendingDecisions?"Review proposals":"Review learning"} <ArrowRight size={17}/></button>
    </> : tasks.isError || assignments.isError || proposals.isError || learnings.isError ? <>
      <div className="studio-priority-copy"><p className="studio-eyebrow"><Activity size={18} aria-hidden="true"/>Assistant overview</p><h2>Some information could not be loaded</h2><p>Check again to see its current work and learning.</p></div>
      <button type="button" className="btn-outline studio-primary" onClick={()=>{void tasks.refetch();void assignments.refetch();void proposals.refetch();void learnings.refetch();}}>Try again</button>
    </> : tasks.isPending || assignments.isPending || proposals.isPending || learnings.isPending || waiting.isPending ? <>
      <div className="studio-priority-copy"><p className="studio-eyebrow"><Activity size={18} aria-hidden="true"/>Assistant overview</p><h2>Loading current activity…</h2></div>
    </> : <>
      <div className="studio-priority-copy"><p className="studio-eyebrow"><Activity size={18} aria-hidden="true"/>Assistant</p><h2>{view.status === "active" ? "Ready for your next conversation" : "Assistant is inactive"}</h2><p>{view.status === "active" ? "Review its work or open a conversation." : "Review its status before starting a conversation."}</p></div>
      {view.status === "active" ? <Link to={"/chat?assistant="+encodeURIComponent(view.id)} className="btn-primary studio-primary">Open chat <ArrowRight size={17}/></Link> : <button type="button" className="btn-primary studio-primary" onClick={()=>setParams({tab:"settings",setting:"status"},{replace:true,state})}>Review status <ArrowRight size={17}/></button>}
    </>;
  return <>
    <SegmentedControl label="Assistant sections" className="org-section-tabs" value={tab} onChange={setTab}
      options={[{value:"overview",label:"Overview"},{value:"process",label:"Process"},{value:"learning",accessibleName:pendingLearnings ? "Learning ("+pendingLearnings+" new)" : "Learning",label:<span className="assistant-learning-tab">Learning{pendingLearnings > 0 && <span className="assistant-tab-count" aria-label={pendingLearnings + " new learnings"}>{pendingLearnings}</span>}</span>},{value:"settings",label:"Settings"}]} />
    <div hidden={tab !== "overview"} className="assistant-section-body assistant-profile-section studio-panel">
      <AssistantWaiting id={view.id} studioFallback={fallback} />
      <div className="studio-overview-grid assistant-columns">
        <AssistantCurrentTasks id={view.id} featuredTaskId={featuredTask?.taskId} />
        <Sheet title="Learning" testId="assistant-learning-summary" bare studio caption={<button type="button" className="assistant-summary-link" onClick={()=>setTab("learning")}>View all</button>}>
          <LearningAttention count={pendingLearnings} onReview={()=>openLearning("learning")}/>
          {pendingDecisions>0&&<button type="button" className="assistant-summary-row" onClick={()=>setTab("learning")}><ProfileRowContent icon={BookOpen} title={pendingDecisions + (pendingDecisions===1?" pending decision":" pending decisions")}/></button>}
          {pendingPlugins > 0 && <button type="button" className="assistant-summary-row" onClick={()=>openLearning("plugin")}><ProfileRowContent icon={BookOpen} title={pendingPlugins + " plugin requests"} /></button>}
          {confirmedLearnings > 0 && <button type="button" className="assistant-summary-row" onClick={()=>openLearning("confirmed")}><ProfileRowContent icon={History} title={confirmedLearnings + (confirmedLearnings === 1 ? " confirmed learning" : " confirmed learnings")} description="Review for a skill update" /></button>}
          {(proposals.isError || learnings.isError) ? <div role="alert" className="org-row">Could not load all learnings. <button type="button" className="btn-outline" onClick={()=>{void proposals.refetch();void learnings.refetch();}}>Try again</button></div>
            : (proposals.isPending || learnings.isPending) ? <p role="status" className="org-row org-muted">Loading learnings…</p>
            : !pendingEntries.length && !pendingDecisions && !confirmedLearnings && <p className="org-row org-muted">No learnings waiting for review.</p>}
        </Sheet>
        <AssistantRecentChats id={view.id} active={view.status === "active"} />
        <AssistantJobSummary view={view} onDetails={()=>setParams({tab:"settings",setting:"skill"}, {replace:true,state})} />
      </div>
      <AssistantReadiness view={view} visible={tab==="overview"}/>
      <footer className="studio-footer">
        <div id="assistant-doing-now-section" tabIndex={-1}><AssistantDoingNow id={view.id} compact studio onActivity={() => setActivity(true)} /></div>
      </footer>
    </div>
    {params.get("activity")==="history" && <AssistantActivityHistory key={view.id} view={view} onClose={() => setActivity(false)} />}
    <div hidden={tab !== "process"} data-testid="assistant-process-section">
      <AssistantWorkReviews view={view} processOutline={shared.data?.processOutline} onActivity={() => setActivity(true)} />
    </div>
    <div hidden={tab !== "learning"} className="assistant-profile-section studio-panel studio-learning">
      {tab==="learning" && params.get("review")==="assistant" && !proposals.isPending && !proposals.isError && !learningReview.loading && (!learningReview.error||!!learningReview.data) && <ReviewWithAssistant key={view.id} view={view} entries={pendingEntries} persistence={learningReview} selectAllInitially close={()=>{const next=new URLSearchParams(params);next.delete("review");setParams(next,{replace:true,state});}}/>}
      <OrgDecisionsProposedModal open={tab === "learning"} onOpenChange={()=>{}} learningOnly includeDecisions assistantId={view.id} inline savedTopics={savedLearningTopics(view.id,pendingEntries,learningReview.session)} inlineAction={reviewAvailable?<>
        {learningReview.loading&&<span className="org-meta" role="status">Checking saved review…</span>}
        {learningReview.error&&<span role="alert">Saved review is unavailable. <button type="button" className="btn-outline" onClick={learningReview.retry}>Try again</button></span>}
        {learningReview.unsupported&&<span className="org-meta">Reviews stay on this device until Leadwright is updated.</span>}
        {learningReview.canImport&&<span className="grid gap-1"><span className="org-meta">This review is saved in this browser tab. Save it before closing the tab to continue on other devices.</span><button type="button" className="btn-outline" disabled={learningReview.saving} onClick={()=>void learningReview.migrate()}>Save review for all devices</button></span>}
        {learningReview.saveError&&<span role="alert" className="org-meta">Could not save the review. Your local copy is retained. <button type="button" className="btn-outline" onClick={learningReview.retry}>Check saved review</button></span>}
        {!learningReview.loading&&!learningReview.error&&(learningReview.session||view.status==="active" && pendingLearnings>0)&&<button type="button" className="btn-primary" onClick={()=>{const next=new URLSearchParams(params);next.set("review","assistant");setParams(next,{replace:true,state});}}>{learningReview.session?"Resume learning review":"Review with assistant"}</button>}
      </>:undefined} hideEmpty={!learnings.isError && !!learnings.data?.lines.length} preferredKind={params.get("review")==="plugin"?"plugin":params.get("review")==="learning"?"learning":undefined} />
      <div className="studio-overview-grid">
        <Sheet title="Confirmed learnings" testId="assistant-confirmed-learning-summary" bare studio>
          <details ref={confirmedDetail} className="assistant-confirmed-detail">
            <summary className="assistant-summary-row"><ProfileRowContent icon={History} title="Rules and sources" description={learnings.isError ? "Confirmed learnings could not be loaded" : learnings.isPending ? "Loading confirmed learnings…" : confirmedLearnings ? (
              <span className="assistant-skill-hint">{confirmedLearnings} confirmed · {view.bundledObserver ? "Create a skill" : "Improve your skill"}</span>
            ) : "View learning history"} /></summary>
            <AssistantLearned id={view.id} showArchive={false} bundledObserver={view.bundledObserver} skill={view.bundledObserver ? undefined : view.skill} />
          </details>
          {!learnings.isError && <AssistantLearningArchive lines={learnings.data?.lines.filter(line=>!!line.archivedBy) ?? []}/>}
        </Sheet>
        <section className="org-panel" aria-label="Observation"><div className="org-panel-h"><h2>Observation</h2></div>
          <div className="studio-well"><LearningFocus view={view}/>
          <ObservationScopeLink id={view.id} stage={view.stage} />
          <AssistantObservationStatus id={view.id} embedded /></div>
        </section>
      </div>
    </div>
    <div hidden={tab !== "settings"} className="assistant-profile-section studio-settings">
      <AssistantSettings view={view} communication={<AssistantCommunication id={view.id} stage={view.stage} embedded />} skillDetails={<AssistantJob view={view} shared={shared.data??undefined} sharedError={shared.isError} onSharedRetry={()=>void shared.refetch()} />} />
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
  const phone=useWidthClass()==="compact";
  const query=new URLSearchParams(search);
  const settingsDetail=phone && ((query.get("tab")==="settings" && query.has("setting")) || query.get("skill")==="improve");
  const back = settingsDetail ? {to:"/org/assistants/"+encodeURIComponent(assistantId)+"?tab=settings",label:"Back to Assistant settings",testId:"assistant-back",replace:true,state} :
    {to:inboxOrigin?"/inbox":"/org",label:inboxOrigin?"Back to Inbox":"Back to Org",testId:"assistant-back"};
  const presence = useOrgChartPresence();
  const chart = useOrgChart();
  const known = chart.data && Object.hasOwn(chart.data.leads, assistantId) ? chart.data.leads[assistantId] : undefined;
  const page = useQuery({ queryKey: assistantKeys.page(assistantId), queryFn: () => fetchAssistantPage(assistantId), retry: false, enabled: presence === "present" });
  const [selected, setSelected] = useState<string | null>(null);
  const activeTab = assistantTab(query);
  useEffect(() => setSelected(null), [assistantId, activeTab]);
  const withPanel = useDetailPanel();
  const [panel, setPanel] = useState<HTMLElement | null>(null);

  return (
    <div className="assistant-page flex h-full flex-col bg-[var(--color-bg)]" data-testid="assistant-page">
      <PageHead
        title={<>{page.data && <AssistantAvatar name={page.data.name} stage={page.data.stage} />}{page.data?.name ?? known?.name ?? "Assistant"}</>}
        sub={settingsDetail ? "Settings" : page.data ? `${page.data.stage[0].toUpperCase()}${page.data.stage.slice(1)} · Reports to ${page.data.reportsTo?.name ?? "you"}` : undefined}
        testId="assistant-header"
        titleTestId="assistant-title"
        actions={page.data?.status === "active" && !settingsDetail && <Link to={`/chat?assistant=${encodeURIComponent(assistantId)}`} state={{ from: `/org/assistants/${encodeURIComponent(assistantId)}` }} className="btn-outline assistant-profile-chat" aria-label={`Chat with ${page.data.name}`} title={`Chat with ${page.data.name}`}><MessagesSquare size={19} aria-hidden="true" /><span>Chat</span></Link>}
        back={back}
      />
      <DetailProvider selected={activeTab === "overview" ? selected : null} onSelect={setSelected} panel={withPanel ? panel : null}>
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
