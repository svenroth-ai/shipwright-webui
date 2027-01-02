/*
 * AssistantWizard — the new-assistant wizard (assistant-sessions WU 9A,
 * AS-13, mockup 9) in the existing wizard shell (`.wz`, StepDots,
 * FlightPlanRail). Replaces the legacy seven-question lead wizard, whose
 * frozen Finish wrote the old org files; this one creates the assistant
 * through Leadwright's CLI (`state create`) and writes no charter.
 */
import { useReducer, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { listCreatorDrafts,readCreatorSetup,saveCreatorSetup,type AssistantCreatorSetup } from "../../../lib/skillCreatorApi";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { ApiError } from "../../../lib/externalApi";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { daemonStatusLabel, useDaemonStatus } from "../../org/OrgDaemonControls";
import { NO_OBSERVATION } from "../../org/ObservationSourceFields";
import { FlightPlanRail } from "../IntentWizard/FlightPlanRail";
import { PlaceStep } from "./PlaceStep";
import { CreatorChat } from "./CreatorChat";
import { PurposeStep } from "./PurposeStep";
import { SkillCheckStep } from "./SkillCheckStep";
import { SkillStep, type ExistingAssistant } from "./SkillStep";
import { WatcherWizard } from "./WatcherWizard";
import { WakeStep } from "./WakeStep";
import { creatorWizardSnapshot,restoreCreatorWizard } from "./creatorWizardDraft";
import { INITIAL_STATE, assistantWizardReducer, deriveRows } from "./assistantWizardState";
import { useCreateAssistant } from "./useAssistantWizardQueries";
import "./assistant-wizard.css";

export function AssistantWizard({ firstAssistant = false, onWatcherMode, draftId, resumeLegacy = false, startScopedCreator = false }: { firstAssistant?: boolean; onWatcherMode?: (watcher: boolean) => void; draftId?:string;resumeLegacy?:boolean;startScopedCreator?:boolean }) {
  const [state, dispatch] = useReducer(assistantWizardReducer, draftId || resumeLegacy ? {...INITIAL_STATE,step:1} : INITIAL_STATE);
  const navigate=useNavigate();
  const {state: origin}=useLocation();
  const teamReturn=typeof origin?.from==="string"&&/^\/org\/creator\/[a-f0-9-]{36}$/.test(origin.from)?origin.from:undefined;
  const setup=useQuery({queryKey:["assistant-creator-setup",draftId],queryFn:()=>readCreatorSetup(draftId!),enabled:!!draftId,retry:false});
  const [sources, setSources] = useState(NO_OBSERVATION);
  const queryClient = useQueryClient();
  const [setupRevision,setSetupRevision]=useState<number>();
  const [setupSnapshot,setSetupSnapshot]=useState<AssistantCreatorSetup>();
  const [progressStatus,setProgressStatus]=useState<string>();
  const saveProgress=useMutation({
    mutationFn: (value:AssistantCreatorSetup) => saveCreatorSetup(draftId!,setupRevision!,value),
    onSuccess: result => {
      queryClient.setQueryData(["assistant-creator-setup",draftId],result);
      setSetupSnapshot(result.setup);setSetupRevision(result.setupRevision);setProgressStatus("Setup progress saved.");
    },
  });
  const chart = useOrgChart();
  // With leadwright.json absent (first assistant) the chart read is a 404: no assistants yet.
  const assistants: ExistingAssistant[] = Object.entries(chart.data?.leads ?? {}).map(([id, l]) => ({ id, name: l.name, skill: l.skill }));
  const create = useCreateAssistant();
  const daemon = useDaemonStatus(create.isSuccess);
  const a = state.answers;
  const [watcher, setWatcher] = useState(false);
  const [creator, setCreator] = useState<{ base?: string } | null>(draftId||resumeLegacy?{}:null);

  function startLegacyCreator() {
    setCreator({});
    dispatch({ t:"set", patch:{ purpose:"Create a new skill" } });
    dispatch({ t:"next" });
  }
  const startCreator = useMutation({
    mutationFn: async () => {
      const result = await listCreatorDrafts();
      if (!Array.isArray(result.drafts)) throw new Error("Invalid creator catalogue");
      return result;
    },
  });

  function applySetup(value:AssistantCreatorSetup, restoreSkill=true) {
    // The ordinary wizard still validates the selected skill, stage, roots and budget.
    setSetupSnapshot(value);setSetupRevision(setup.data?.setupRevision ?? 0);
    const restored=restoreCreatorWizard(value);
    dispatch({t:"set",patch:restored.answers});
    if(value.name!==undefined) dispatch({t:"setName",name:value.name});
    if(value.id) dispatch({t:"setId",id:value.id});
    dispatch({t:"set",patch:{...(value.purpose?{purpose:value.purpose}:{}),...(value.outputName?{outputName:value.outputName}:{}),
      ...(value.stage?{stage:value.stage}:{}),...(value.approver==="you"||value.approver==="superior"?{approver:value.approver}:{}),
      ...(assistants.some(item=>item.id===value.reportsTo)?{reportsTo:value.reportsTo!}:{})}});
    if(value.mode==="watcher") {setWatcher(true);onWatcherMode?.(true);return;}
    if(restored.sources)setSources(restored.sources);
    setCreator(null);
    if(restoreSkill && restored.answers.skillChoice)dispatch({t:"next"});
  }

  if (create.isSuccess) {
    const running = !daemon.isError && (daemon.data ?? create.data.daemon)?.status === "running";
    return (
      <div className={watcher ? "wz !grid-cols-1 mx-auto max-w-3xl" : "wz"} data-testid="lead-setup-wizard">
        <div className="wz-left wz-block org-card" data-testid="assistant-wizard-created">
          <h1 className="wz-q">{create.data.name} {watcher ? "is ready to watch" : "is set up"}</h1>
          <div className="wz-hint" role="status">
            It starts in {watcher ? "Watches" : create.data.stage}. {running
              ? "Leadwright will pick it up automatically." : daemonStatusLabel(daemon.isError ? undefined : daemon.data ?? create.data.daemon)}
          </div>
          <div className="org-actions">
            <Link className="btn-primary" to={`/org/assistants/${encodeURIComponent(create.data.id)}`}>
              Open its page
            </Link>
            {!watcher && <Link className="btn-outline btn-row-level" to={`/org/assistants/${encodeURIComponent(create.data.id)}?skill=improve`}>Explore skill improvements</Link>}
            {a.protectedReadRoots.length > 0 && <Link className="btn-outline btn-row-level"
              to={`/org/assistants/${encodeURIComponent(create.data.id)}?observation=edit`}>Choose individual sessions</Link>}
            {teamReturn&&<Link className="btn-outline btn-row-level" to={teamReturn}>Return to team plan</Link>}
            <Link className="btn-outline btn-row-level" to="/org">{running ? "Back to the org chart" : "Manage Leadwright"}</Link>
            {!running && <button type="button" className="btn-outline btn-row-level" disabled={daemon.isFetching}
              onClick={() => void daemon.refetch()}>Check Leadwright status</button>}
          </div>
        </div>
      </div>
    );
  }

  if (watcher) {
    return <div className="watcher-host" data-testid="lead-setup-wizard" data-first-assistant={firstAssistant ? "true" : undefined}><WatcherWizard assistants={assistants} create={create} initialSetup={setupSnapshot} saveDraft={draftId&&setupRevision!==undefined ? (value)=>{setProgressStatus(undefined);saveProgress.mutate(value);} : undefined} savingDraft={saveProgress.isPending} draftStatus={saveProgress.isError?"Could not save setup progress. Your current form stays open.":progressStatus} back={() => {
      create.reset();
      setWatcher(false);
      onWatcherMode?.(false);
    }} /></div>;
  }

  let body: React.ReactNode;
  switch (state.step) {
    case 0:
      body = <PurposeStep starting={startCreator.isPending} startError={startCreator.isError} start={mode => {
        if (mode === "watcher") {
          setWatcher(true);
          onWatcherMode?.(true);
          return;
        }
        if (mode === "new") {
          if (startScopedCreator) {
            // A lazy destination can leave the wizard mounted after browser history has
            // already moved. Only the exact history entry that requested this read may open a draft.
            const address = window.location.href;
            const historyKey = window.history.state?.key;
            const stillHere = () => window.location.href === address && window.history.state?.key === historyKey;
            startCreator.mutate(undefined, {
              onSuccess: () => {
                if (stillHere()) navigate("/org/new-lead?draft="+assistantChatId(), {replace:true,state:{from:"/org/new-lead"}});
              },
              onError: error => {
                if (stillHere() && error instanceof ApiError && error.code === "creator_drafts_unsupported") startLegacyCreator();
              },
            });
          } else startLegacyCreator();
          return;
        }
        setCreator(null);
        dispatch({ t: "set", patch: { purpose: "Use an existing skill" } });
        dispatch({ t: "next" });
      }} />;
      break;
    case 1:
      body = creator ? <CreatorChat base={creator.base} draftId={draftId} initialRequest={teamReturn&&typeof origin?.teamRoleBrief==="string"?origin.teamRoleBrief:undefined} assistantSetup={!!draftId} onContinueSetup={applySetup}
        back={() => { if(draftId) navigate(teamReturn??(origin?.from === "/org/new-lead" ? "/org/new-lead" : "/chat"), {replace:true}); else if (creator.base) setCreator(null); else dispatch({ t: "back" }); }}
        useSkill={(folder, intent) => {
          if(setup.data?.setup) applySetup(setup.data.setup,false);
          dispatch({ t: "pickSkill", choice: { kind: "folder", folder } });
          dispatch({ t: "set", patch: { purpose: intent } });
          dispatch({ t: "next" });
        }} /> : <SkillStep answers={a} dispatch={dispatch} assistants={assistants} onTailor={base => setCreator({ base })} />;
      break;
    case 2:
      body = (
        <SkillCheckStep
          answers={a}
          dispatch={dispatch}
          assistants={assistants}
          onTailor={(base) => {
            setCreator({ base });
            dispatch({ t: "back" });
          }}
        />
      );
      break;
    case 3:
      body = <WakeStep answers={a} dispatch={dispatch} />;
      break;
    default:
      body = <PlaceStep answers={a} dispatch={dispatch} assistants={assistants} taskStatus={undefined} create={create} sources={sources} setSources={setSources} setupSuggestions={setupSnapshot?.suggestions} />;
  }

  return (
    <div className={state.step === 0 ? "wz !grid-cols-1 mx-auto max-w-3xl" : "wz"} data-testid="lead-setup-wizard" data-first-assistant={firstAssistant ? "true" : undefined}>
      {body}
      {state.step > 0 && !(state.step === 1 && creator) && <FlightPlanRail leadwright rows={deriveRows(a)} />}
      {draftId && setupRevision!==undefined && !creator && <div className="org-card">
        <button type="button" className="btn-outline" disabled={saveProgress.isPending||create.isPending} onClick={()=>{
          setProgressStatus(undefined);saveProgress.mutate(creatorWizardSnapshot(setupSnapshot,a,sources));
        }}>Save setup progress</button>
        {saveProgress.isError?<p role="alert">Could not save this setup. The current form stays open. Reopen the saved draft if another tab changed it.</p>:progressStatus?<p role="status">{progressStatus}</p>:null}
      </div>}
    </div>
  );
}
