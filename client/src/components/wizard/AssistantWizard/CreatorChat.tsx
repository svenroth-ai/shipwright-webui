import { CreatorAdminCard } from "./CreatorAdminCard";
import { organizationAssistantText } from "../../../lib/organizationCreatorText";
import { CreatorTeamPlan } from "./CreatorTeamPlan";
import { CreatorSetupReminders } from "../../org/assistant/SetupReminders";
import { CenteredChatLoading } from "../../common/ChatLoading";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ChevronUp, LoaderCircle, PanelRight, Paperclip, RotateCcw } from "lucide-react";
import { ChatPane } from "../../chat/ChatPane";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { Sheet } from "../../common/Sheet";
import { useIsCompactViewport } from "../../../hooks/useIsCompactViewport";
import { ApiError } from "../../../lib/externalApi";
import { assistantKeys } from "../../../lib/assistantApi";
import { creatorWorkspaceSummary, openCreatorChat, skillDraft, type DraftRequest, type CreatorLearningSource, type CreatorLibrarySkill } from "../../../lib/skillCreatorApi";
import { comparisonResultText } from "../../../lib/skillEvaluationApi";
import { useSkillEvaluation } from "./useSkillEvaluation";
import { SkillEvaluationPanel, evaluationStatusText } from "./SkillEvaluationPanel";
import { fetchLearningList, learningKeys } from "../../../lib/learningsApi";
import { OverviewRow, OverviewPhase, CreatorPrepareStatus, SkillCapabilities, SkillReview, SkillSources } from "./CreatorOverview";
import { MaintenanceReviewPanel } from "./MaintenanceReview";
import { CreatorSetupSummary, useCreatorSetupDraft } from "./CreatorSetupSummary";
import { CreatorLibraryPicker } from "./CreatorLibraryPicker";
import { readCreatorUnsent, storeCreatorUnsent, pendingCreatorAttachment, markCreatorAttachment, creatorDraftScope } from "./creatorDraftStorage";
import { ReferenceAmendment } from "./ReferenceAmendment";
import "./creator-chat.css";
import "./assistant-wizard.css";

const preparationText = {
  validating: "Checking draft",
  testing: "Testing checks",
  auditing: "Reviewing instructions",
  verifying: "Final verification",
  reused: "Using the completed review",
} as const;
const preparationDetail = {
  validating: "Checking the draft and how it uses the selected learnings.",
  testing: "Running the examples for the skill’s automatic checks.",
  auditing: "Reviewing the proposed instructions and checking their quality.",
  verifying: "Checking that the reviewed material is still current.",
  reused: "The earlier review still matches the current material.",
} as const;

const stepRepairRequest = "Please correct the skill’s automatic checks. Give each step a unique name, use at most eight including retained steps, and use one pure JavaScript arrow function (input, config) => string per step. Every example must produce its exact expected output. Preserve the intended behaviour and requirements, then prepare the updated draft for review.";

function invalidStep(error: unknown) {
  return error instanceof ApiError && error.payload.reason === "creator-step-invalid";
}

function failure(error: unknown, reviewing = false, learningScoped = false) {
  const reason = error instanceof ApiError ? error.payload.reason : undefined;
  if (reason === "creator-evidence-unavailable") return "Some original learning sources could not be checked right now. Your selection and saved conversation are kept. Check again when Leadwright and the source are available, or come back later.";
  if (reason === "creator-maintenance-selection") return "Select resolved recommendations in Skill overview and ask Claude to account for the selected changes and all incorporated learnings.";
  if (reason === "creator-saved-inactive") return "Your revised skill was saved but could not be activated. Your assistant still uses its previous skill. Check the saved skill and try activating it again.";
  if (reason === "creator-name-conflict") return "This skill name is already in use. Ask Claude to choose another name and prepare an updated draft.";
  if (reviewing) {
    if (invalidStep(error)) return "The skill’s automatic checks could not be validated. Ask Claude to fix the checks, then choose Prepare skill again.";
    if (reason === "creator-draft-missing") return "Claude hasn’t prepared a draft yet. Ask Claude to prepare it in the conversation, then choose Prepare skill again.";
    if (reason === "creator-draft-invalid" || reason === "creator-draft-coverage") return "The draft is incomplete or invalid. Ask Claude to revise the draft and account for all selected learnings, then choose Prepare skill again.";
    if (reason === "creator-audit-failed") return "The skill audit could not finish. Your draft is kept. Choose Prepare skill again when Claude is available, or ask Claude to refine the draft and try again.";
    if (reason === "creator-audit-budget") return "The skill preparation allowance has been reached. You can keep discussing the skill and prepare it when the allowance is available.";
    return "The skill could not be prepared. Ask Claude to check its draft and account for the selected learnings, then choose Prepare skill again.";
  }
  if (error instanceof ApiError) {
    if (error.code === "folder_not_trusted") return "Claude Code does not trust the Leadwright authoring folder yet. Open Claude Code on the host in the workspace parent folder and confirm trust once, then check again.";
    if (error.code === "creator_maintenance_unsupported") return "Update Leadwright to review a whole skill. Other skill conversations remain available.";
    if (error.code === "skill_creator_unavailable") return "Update Leadwright to use the native skill chat. You can still choose an existing skill.";
    if (error.status === 409) return "The draft changed. Check the saved draft before continuing.";
    if (error.status === 412 && learningScoped) return "The saved selection or its approval could not be verified. Your draft is kept. Check the selected learning sources and their access before trying again.";
    if (error.status === 412) return "The saved draft changed. Check it before continuing.";
    if (error.status === 429) return "Another request is in progress. Check again shortly.";
    if (error.status === 400 || error.status === 422) return "Check the selected skill or learning references before continuing.";
  }
  return "We couldn’t confirm the latest draft. Check again before resending.";
}

type Props = { draftId?:string; organization?:boolean; initialRequest?:string; assistantSetup?:boolean; maintenance?:boolean; onSetupSuggestion?: (setup:import("../../../lib/skillCreatorApi").AssistantCreatorSetup)=>void; onContinueSetup?: (setup:import("../../../lib/skillCreatorApi").AssistantCreatorSetup)=>void; base?: string; back: () => void; useSkill?: (folder: string, intent: string) => void; onBusy?: (busy: boolean) => void;
  learning?: { source: CreatorLearningSource; assistantName: string; activeSkill?: string; hasLearningFocus?: boolean; labels?: Record<number,string>; evidence?: Record<number,string>; assistantRevision: number; exclude?: (lines: number[]) => void; activated: () => void } };

export function CreatorChat({ draftId, organization=false, initialRequest, assistantSetup, maintenance = false, onSetupSuggestion, onContinueSetup, base, back, useSkill, learning, onBusy }: Props) {
  const setupDraft = useCreatorSetupDraft(assistantSetup ? draftId : undefined);
  const setupNeedsSave = !!setupDraft.edit || setupDraft.pending;
  const [writing, setWriting] = useState(false);
  const [running, setRunning] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ scope: string; text: string }>();
  const [reconciled, setReconciled] = useState<{ scope: string; text: string }>();
  const [insert, setInsert] = useState<{ text: string; key: number }>();
  const [activation, setActivation] = useState<{ action: "saveAndActivate" | "activate" | "restore"; revision: number; assistantRevision: number; comparisonId?:string; comparisonRevision?:number }>();
  const [activationChanged, setActivationChanged] = useState(false);
  const [resume, setResume] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [chatId, setChatId] = useState<string>();
  const [boundWorkspace, setBoundWorkspace] = useState<string>();
  const [replacementPending, setReplacementPending] = useState(false);
  const [overview, setOverview] = useState(false);
  const compact = useIsCompactViewport();
  const [reference, setReference] = useState("");
  const [attachmentDismissed, setAttachmentDismissed] = useState<string>();
  const queryClient = useQueryClient();
  const queryKey = ["skill-creator", learning?.source.assistantId, draftId];
  const scopedDraft = (request:DraftRequest) => skillDraft({...request,...(draftId?{draftId}:{})});
  const scopeFor = (base?:string,source?:CreatorLearningSource) => (draftId ? draftId + ":" : "") + creatorDraftScope(base,source);
  const read = useQuery({ queryKey, queryFn: () => scopedDraft({ action: "read" }), retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const change = useMutation({ mutationFn: scopedDraft, retry: false,
    onSettled: (_data,_error,request) => {
      if(request.action==="import" && chatId) void queryClient.invalidateQueries({queryKey:["creator-workspace-summary",chatId]});
    },
    onError: (error, request) => {
      if (request.action === "import" && invalidStep(error)) setOverview(false);
      if (request.action === "saveAndActivate" && learning) {
        void queryClient.invalidateQueries({ queryKey: assistantKeys.page(learning.source.assistantId) });
      }
    },
    onMutate: request => request.action === "discard" && d ? scopeFor(d.base, d.source) : undefined,
    onSuccess: (data, request, discardedScope) => {
      setDiscard(false);
      if (request.action === "discard") {
        if (discardedScope !== undefined) {
          storeCreatorUnsent(discardedScope, ""); markCreatorAttachment(discardedScope, false);
          setComposer(current => current?.scope === discardedScope ? undefined : current);
        }
        setChatId(undefined); setBoundWorkspace(undefined); setResume(false); setReplacementPending(false); setInsert(undefined);
        setReference("");
      }
      if (request.action === "save" && data.folder && data.plan) { setChatId(undefined); useSkill?.(data.folder, data.plan.intent); }
      if (request.action === "activate" || request.action === "restore" || request.action === "saveAndActivate") learning?.activated();
      if (request.action === "maintenance-select") {
        setOverview(false);
        setInsert(previous => ({ key:(previous?.key ?? 0)+1, text:"Please read the saved selection and prepare only the recommendations I selected." }));
      }
      if (request.action === "attach") {
        const text = "librarySkill" in request
          ? "Use the attached skill " + request.librarySkill.name + " as a reference (library.json)."
          : "Use the attached reference " + request.reference.split("/").at(-1) + " (reference.json).";
        setInsert(previous => ({ key: (previous?.key ?? 0) + 1, text }));
        setReference("");
        setOverview(false);
      }
      queryClient.setQueryData(queryKey, data);
      if (draftId) void queryClient.invalidateQueries({queryKey:["assistant-creator-drafts"]});
    },
  });
  const open = useMutation({ mutationFn: (request:Parameters<typeof openCreatorChat>[0]) => openCreatorChat({...request,...(draftId?{draftId}:{}),...((assistantSetup||organization)&&draftId?{assistantSetup:true}:{}),...(organization?{organization:true}:{})}), retry: (attempt,error)=>organization&&attempt<2&&error instanceof ApiError&&error.status===429, retryDelay:attempt=>1000*(attempt+1), onSuccess: ({ id, draft }) => {
    if (draft) {
      if (draft.workspace && !d?.workspace && !resume) {
        if(initialRequest&&!readCreatorUnsent(scopeFor(base,learning?.source)).text)
          setInsert(previous=>({key:(previous?.key??0)+1,text:initialRequest}));
        else if (maintenance && !readCreatorUnsent(scopeFor(base, learning?.source)).text)
          setInsert(previous => ({key:(previous?.key ?? 0)+1,text:"Please review the whole skill and explain the recommended changes."}));
        const selectedScope = scopeFor(base, learning?.source);
        const resolvedScope = scopeFor(draft.base, draft.source);
        const stored = readCreatorUnsent(selectedScope);
        if (selectedScope !== resolvedScope && stored.text && !readCreatorUnsent(resolvedScope).text) {
          storeCreatorUnsent(resolvedScope, stored.text, stored.revision, stored.submitted, stored.clientId, stored.workspaceId);
          storeCreatorUnsent(selectedScope, "");
        }
      }
      queryClient.setQueryData(queryKey, draft);
      setBoundWorkspace(draft.workspace?.id);
    }
    setChatId(id);
  } });
  const live = useQuery({ queryKey: ["creator-workspace-summary", chatId], queryFn: () => creatorWorkspaceSummary(chatId!),
    enabled: !!chatId && !!read.data?.workspace, retry: false, refetchInterval: running || change.isPending || read.data?.reviewing ? 2000 : 5000 });
  const suggestion = live.data?.summary?.setup;
  useEffect(()=>{if(suggestion) onSetupSuggestion?.(suggestion);},[suggestion,onSetupSuggestion]);
  const d = read.data;
  const hasDraft = !!(d?.workspace || d?.messages.length || d?.running || d?.folder || d?.base || d?.source);
  const boundCurrent = !!d?.workspace && d.workspace.id === boundWorkspace;
  const effectiveBase = (resume || chatId || boundCurrent) && hasDraft ? d?.base : base;
  const effectiveSource = (resume || chatId || boundCurrent) && hasDraft ? d?.source : learning?.source;
  const unsentScope = scopeFor(effectiveBase, effectiveSource);
  const storedUnsent = readCreatorUnsent(unsentScope);
  const unsent = composer?.scope === unsentScope ? composer.text : storedUnsent.text;
  const recovery = storedUnsent.submitted && storedUnsent.clientId && !!d?.workspace && d.workspace.id === storedUnsent.workspaceId
    ? { text: storedUnsent.text, clientId: storedUnsent.clientId } : undefined;
  const setUnsent = useCallback((text: string) => setComposer({ scope: unsentScope, text }), [unsentScope]);
  const sourceMismatch = hasDraft && (d?.source?.assistantId !== learning?.source.assistantId || !!d?.maintenance !== maintenance);
  const differentLearningSelection = !!learning && !!d?.source && !sourceMismatch &&
    (learning.source.learnings.length !== d.source.learnings.length || !learning.source.learnings.every(ref => d.source!.learnings.some(row => row.line === ref.line && row.hash === ref.hash)));
  const workspaceMismatch = replacementPending || (!!boundWorkspace && !!d?.workspace && !boundCurrent);
  const mismatch = sourceMismatch || workspaceMismatch || (hasDraft && !resume && !chatId && !boundCurrent && (d?.base !== base || differentLearningSelection));
  const latestRevision = Math.max(d?.revision ?? 0, live.data?.revision ?? 0);
  const staleRevision = !!d && latestRevision !== d.revision;
  const checkedRevision = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (staleRevision && checkedRevision.current !== latestRevision && !read.isFetching && !change.isPending) {
      checkedRevision.current = latestRevision;
      void read.refetch();
    }
  }, [staleRevision, latestRevision, read.isFetching, change.isPending, read.refetch]);
  const reviewing = (live.data?.revision ?? -1) >= (d?.revision ?? 0)
    ? live.data?.reviewing ?? d?.reviewing ?? false : d?.reviewing ?? false;
  const preparing = reviewing || (change.isPending && change.variables?.action === "import");
  const reportedPreparePhase = (live.data?.revision ?? -1) >= (d?.revision ?? 0) ? live.data?.preparePhase : d?.preparePhase;
  const prepareLabel = reportedPreparePhase ? preparationText[reportedPreparePhase] : "Preparing skill…";
  const wasPreparing = useRef(false);
  useEffect(() => {
    if (wasPreparing.current && !preparing && !change.isPending && !read.isFetching) void read.refetch();
    wasPreparing.current = preparing;
  }, [preparing, change.isPending, read.isFetching, read.refetch]);
  const evaluationEnabled=!!draftId&&!!learning&&!!effectiveBase&&!!d&&!mismatch;
  const evaluation=useSkillEvaluation(learning?.source.assistantId,draftId,d?.ready||d?.folder?d.revision:0,evaluationEnabled);
  const caseLearnings=useQuery({queryKey:learningKeys.list(learning?.source.assistantId??""),queryFn:()=>fetchLearningList(learning!.source.assistantId),enabled:evaluationEnabled&&!evaluation.unsupported,retry:false});
  const evaluating=evaluationEnabled&&(evaluation.change.isPending||evaluation.waiting||evaluation.data?.report?.status==="running");
  const comparisonBlocksUse=evaluationEnabled&&(!evaluation.permitted||evaluation.adding);
  const evaluationTarget=useRef<HTMLDivElement>(null);
  const [showEvaluation,setShowEvaluation]=useState(false);
  useEffect(()=>{
    if(showEvaluation&&evaluationTarget.current){
      const details=evaluationTarget.current.querySelector("details");
      if(details)evaluation.setExpanded(true);
      evaluationTarget.current.scrollIntoView({block:"nearest"});
      evaluationTarget.current.querySelector<HTMLElement>("summary")?.focus({preventScroll:true});
      setShowEvaluation(false);
    }
  },[showEvaluation,overview]);
  const busy = evaluating || read.isFetching || change.isPending || open.isPending || (running && !workspaceMismatch) || writing || reviewing;
  useEffect(() => { onBusy?.(busy); return () => onBusy?.(false); }, [busy, onBusy]);
  const storedChecked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!d || mismatch || storedChecked.current === JSON.stringify([unsentScope, d.revision])) return;
    storedChecked.current = JSON.stringify([unsentScope, d.revision]);
    const saved = readCreatorUnsent(unsentScope);
    if (saved.submitted === true && !saved.clientId && saved.revision !== undefined && d.revision > saved.revision && d.messages.filter(message => message.role === "user").at(-1)?.text === saved.text.trim()) {
      setReconciled({ scope: unsentScope, text: saved.text });
      setUnsent(""); storeCreatorUnsent(unsentScope, ""); markCreatorAttachment(unsentScope, false);
    }
  }, [d, unsentScope, mismatch, setUnsent]);
  const onDraft = useCallback((text: string) => {
    setComposer({ scope: unsentScope, text }); storeCreatorUnsent(unsentScope, text, d?.revision);
  }, [unsentScope, d?.revision]);

  const starting = useRef(false);
  const retrying = useRef(false);
  useEffect(() => {
    if (!d || d.folder || read.isFetching || read.isError || retrying.current || mismatch || discard || chatId || open.isPending || open.isError || starting.current) return;
    starting.current = true;
    open.mutate({ revision: d.revision, ...(effectiveBase ? { base: effectiveBase } : {}),
      ...(effectiveSource ? { source: effectiveSource } : {}), ...(maintenance ? {maintenance:true as const} : {}), ...(resume || boundCurrent ? { resume: true } : {}) }, { onSettled: () => { starting.current = false; } });
  }, [d, read.isFetching, mismatch, discard, chatId, open, effectiveBase, effectiveSource, resume, boundCurrent, maintenance]);

  const refetch = read.refetch;
  const wasRunning = useRef(false);
  const loadedRevision = useRef(d?.revision);
  loadedRevision.current = d?.revision;
  const onActivity = useCallback((active: boolean, revision?: number, _refresh?: boolean, phase?: string | null) => {
    setRunning(active);

    if (active && !wasRunning.current) setOverview(false);
    setActivity(active ? phase ?? null : null);
    if (!active && revision !== undefined && revision !== loadedRevision.current) void refetch();
    wasRunning.current = active;
  }, [refetch]);

  const onSent = useCallback(() => {
    markCreatorAttachment(unsentScope, false);
    if (change.isError) change.reset();
    if (!d?.workspace || d.ready) void refetch();
  }, [unsentScope, refetch, d?.workspace, d?.ready, change.isError, change.reset]);
  const chooseLibrary = (selection?: CreatorLibrarySkill) => {
    if (!selection || !d?.workspace) return;
    change.mutate({ action: "attach", revision: latestRevision, workspaceId: d.workspace.id, librarySkill: selection });
  };
  const chooseReference = () => {
    if (!d?.workspace) return;
    change.mutate({ action: "attach", revision: latestRevision, workspaceId: d.workspace.id, reference: reference.trim() });
  };
  const error = change.error ?? open.error ?? read.error;
  const repairStep = change.variables?.action === "import" && invalidStep(change.error);
  const auditRetry = change.variables?.action === "import" && change.error instanceof ApiError && change.error.payload.reason==="creator-audit-failed";
  const count = d?.source?.learnings.length ?? learning?.source.learnings.length ?? 0;
  const selectedRefs = d?.source?.learnings ?? learning?.source.learnings ?? [];
  const sourceMatches = (line: number) => selectedRefs.some(ref => ref.line === line && learning?.source.learnings.some(current => current.line === ref.line && current.hash === ref.hash));
  const sourceLabel = (line: number) => sourceMatches(line) ? learning?.labels?.[line] ?? `Source ${line}` : `Source ${line}`;
  const labels = (lines: number[]) => lines.map(sourceLabel).join(", ");
  const sources = (lines: number[]) => <ul className="creator-learning-list">{lines.map(line => {
    const words = sourceMatches(line) ? learning?.evidence?.[line] : undefined;
    return <li key={line}><span className="creator-learning-id">{sourceLabel(line)}</span>{words && <> · {words}</>}</li>;
  })}</ul>;
  const combinedPublication = !!learning && d?.creatorPrepareVersion === 1 && !d.folder && !d.outcome;
  const restoring = !!d?.before && !!d.folder && learning?.activeSkill === d.plan?.name;
  const requestActivation = (action: "saveAndActivate" | "activate" | "restore") => {
    if (!d || !learning || action!=="restore"&&comparisonBlocksUse) return;
    setActivationChanged(false);
    setActivation({action, revision:d.revision, assistantRevision:learning.assistantRevision,
      ...(action!=="restore"&&evaluation.comparisonId?{comparisonId:evaluation.comparisonId,comparisonRevision:evaluation.comparisonRevision}:{})});
  };
  const confirmActivation = () => {
    if (!activation || !d || !learning) return;
    setActivation(undefined);
    if (activation.revision !== d.revision || activation.assistantRevision !== learning.assistantRevision || staleRevision || mismatch || busy ||
        activation.action!=="restore"&&(comparisonBlocksUse||activation.comparisonId!==evaluation.comparisonId||activation.comparisonRevision!==evaluation.comparisonRevision)) {
      setActivationChanged(true);
      return;
    }
    const {comparisonRevision:_comparisonRevision,...request}=activation;
    change.mutate(request);
  };
  const phase = evaluating?"Comparing both skill versions":running ? activity ?? "Connecting to Claude Code" : preparing ? prepareLabel : error ? "Action needed" : busy ? "Checking…" : mismatch ? "Choose a conversation" : d?.folder ? "Saved" : d?.outcome === "failed" ? "Request stopped or failed" : d?.outcome === "clarifying" ? "Claude needs your reply" : d?.outcome === "declined" ? "Request declined" : d?.ready ? "Ready for review" : "Waiting for your message";
  useEffect(() => {
    if (mismatch || discard) setOverview(false);
    else if (d?.folder) setOverview(true);
  }, [mismatch, discard, d?.candidate, d?.restartRequired, d?.folder, d?.revision]);
  const changingPublishedState = change.isPending && change.variables?.action !== "import";
  const title = (assistantSetup||organization) ? "Assistant Creator" : learning?.assistantName ?? (effectiveBase ? "Improve skill" : "Create skill");
  const learningInputs = [count ? `${count} selected learning${count === 1 ? "" : "s"}` : "", learning?.hasLearningFocus ? "learning focus" : ""].filter(Boolean).join(" and ");
  const opening = maintenance ? "Review the complete current skill with Claude. Select the recommendations you want before asking for a draft." : assistantSetup ? "What would you like your assistant to help you with? Discuss its role, the work context and what it should be allowed to do." : (learningInputs ? `I’ll use your ${learningInputs}. ` : "") + (effectiveBase ? "What would you like to change? The original stays intact." : "What should this skill help you do? You can ask about public research, too.") + " When Claude has drafted the skill, open Skill overview and choose Prepare skill.";
  const retry = async (reconnect = false) => {
    if (retrying.current) return;
    retrying.current = true;
    // Keep the attempted scope and a connected conversation. A fresh read must
    // finish before permitting a single new open attempt.
    const refreshed = await read.refetch();
    retrying.current = false;
    if (refreshed.isSuccess) {
      if (learning && change.variables?.action === "saveAndActivate") await queryClient.invalidateQueries({queryKey: assistantKeys.page(learning.source.assistantId)});
      change.reset();
      open.reset();
      const scopeChanged = d && refreshed.data && scopeFor(d.base, d.source) !== scopeFor(refreshed.data.base, refreshed.data.source);
      const workspaceChanged = !!d?.workspace && !!refreshed.data?.workspace && d.workspace.id !== refreshed.data.workspace.id;
      if (workspaceChanged) setReplacementPending(true);
      if (scopeChanged || workspaceChanged) {
        setResume(false);
        setBoundWorkspace(undefined);
        setChatId(undefined);
        setRunning(false); setActivity(null); setInsert(undefined); wasRunning.current = false;
      } else if (reconnect) setChatId(undefined);
    }
  };

  const summary = live.data?.summary ?? d?.summary;
  const baseName = d?.base?.split(/[\\/]/).pop();
  const currentMaintenanceChoice = !maintenance || (!!d?.maintenance?.choice && !d.maintenance.stale &&
    (!summary?.maintenance || JSON.stringify(summary.maintenance) === JSON.stringify(d.maintenance.choice.review)));
  const canReview = !!chatId && !!d?.workspace && !busy && currentMaintenanceChoice && (!error || change.variables?.action === "import") && !unsent.trim();
  const review = () => {
    if (canReview && d?.workspace) change.mutate({ action: "import", workspaceId: d.workspace.id, revision: latestRevision });
  };
  const previousSubmission = storedUnsent.submitted && storedUnsent.workspaceId && d?.workspace?.id !== storedUnsent.workspaceId;
  const attachmentPrompt = attachmentDismissed !== unsentScope && pendingCreatorAttachment(unsentScope) && !running ? <div className="creator-inline-status" role="status">
    <p>An attachment was selected before you left. You can select it again in Skill overview.</p>
    <button type="button" className="btn-outline" onClick={() => { markCreatorAttachment(unsentScope, false); setAttachmentDismissed(unsentScope); }}>Dismiss</button>
  </div> : null;
  const conversationPrompt = <>{evaluationEnabled&&evaluation.waiting&&<p role="status" className="creator-inline-status">A comparison is already running. Its saved result will appear here.</p>}{evaluationEnabled&&!evaluation.waiting&&evaluation.data?.report&&<div className="creator-inline-status" role="status"><p>{evaluationStatusText(evaluation.data.report.status)}. {comparisonResultText(evaluation.data.report)&&`${comparisonResultText(evaluation.data.report)}. `}{evaluation.data.report.status==="eligible"?"Review the comparison before you choose whether to use this skill.":evaluation.data.report.status==="blind"?"Review the answers against the agreed criteria.":"Your active skill remains unchanged until an explicit decision."}</p><button className="btn-outline" type="button" onClick={()=>{evaluation.setReportId(undefined);setOverview(true);setShowEvaluation(true);}}>View latest comparison</button></div>}{activationChanged && <p role="alert" className="creator-inline-status">The assistant or draft changed. Check the current skill before confirming again.</p>}{previousSubmission && <p className="creator-inline-status" role="status">An unconfirmed message from the previous conversation is kept in the message field. Review it before sending.</p>}{attachmentPrompt}</>;
  const status = <OverviewPhase phase={preparing?"Preparing skill":phase} ready={phase === "Ready for review"} />;
  const overviewName=organization?"Team overview":"Skill overview";
  const overviewBody = organization&&draftId?<CreatorTeamPlan draftId={draftId} suggestion={live.data?.summary?.team} busy={busy}/>:<>
        <div className="creator-overview-content">
        {!busy && (d?.outcome === "failed") && <button className="btn-outline" type="button" onClick={() => void retry()}>Check saved draft</button>}
        {!mismatch && d && <>
          {preparing&&<CreatorPrepareStatus phase={reportedPreparePhase} title={prepareLabel} description={reportedPreparePhase?preparationDetail[reportedPreparePhase]:"Preparing the draft for your review."}/>}
          {learning && !assistantSetup && !!summary?.setup?.suggestions?.length && <CreatorSetupReminders assistantId={learning.source.assistantId} suggestions={summary.setup.suggestions} busy={busy}/>}
          {assistantSetup && draftId && <CreatorSetupSummary controller={setupDraft} suggestion={summary?.setup} onContinue={onContinueSetup}/>}
          {baseName && <p>Based on <strong title={baseName}>{maintenance ? baseName.replace(/-v-[a-f0-9]{16}$/, "") : baseName}</strong></p>}
          {d.maintenance && <MaintenanceReviewPanel state={d.maintenance} review={summary?.maintenance} busy={busy || staleRevision || !!unsent.trim() || !chatId || d.ready || !!d.folder} saved={!!d.folder || d.ready}
            onSelect={(review, selected) => { if (d.workspace) change.mutate({action:"maintenance-select",revision:latestRevision,workspaceId:d.workspace.id,review,selected}); }} />}
          {summary && !maintenance && !d.ready && !d.folder && <section className="creator-section-stack" aria-label="Conversation summary"><section className="creator-purpose"><h3>Purpose so far</h3><p>{summary.intent || "Still to be discussed"}</p></section>
            {!!summary.capabilities.length && <details open={summary.capabilities.length <= 2}><summary>Capabilities being discussed ({summary.capabilities.length})</summary><ul>{summary.capabilities.map((item, i) => <li key={i}>{item}</li>)}</ul></details>}
            {!!summary.openQuestions.length && <details open={summary.openQuestions.length <= 2}><summary>Open questions ({summary.openQuestions.length})</summary><ul>{summary.openQuestions.map((item, i) => <li key={i}>{item}</li>)}</ul></details>}
          </section>}
          {d.messages.length > 0 && d.workspace && <details><summary>Earlier saved conversation</summary>{d.messages.map((message, i) => <p key={i}><strong>{message.role === "user" ? "You" : "Claude"}</strong> {message.text}</p>)}</details>}
          {d.plan && !d.folder && !d.ready && <p>An earlier draft is shown below. Prepare the latest skill before reviewing and saving.</p>}
          {d.plan && <SkillCapabilities draft={d} sources={sources} />}
          <SkillSources draft={d} count={count}>
            {selectedRefs.length > 0 && sources(selectedRefs.map(ref => ref.line))}
            {d.batches?.map((batch, i) => <div key={i}><h4>Review group {i+1}</h4>{batch.themes.map(theme => <div key={theme.lines.join(",")}><p><strong>{theme.capability}</strong> {theme.guidance} · {labels(theme.lines)}</p>{!d.folder && !differentLearningSelection && learning?.exclude && <button type="button" className="btn-outline" disabled={busy} onClick={() => learning.exclude?.(theme.lines)}>Exclude theme and revisit selection</button>}</div>)}{batch.exceptions && <p>{batch.exceptions}</p>}</div>)}
            {d.coverage?.map((row,i) => <p key={i}><strong>{labels(row.lines)} · {row.unresolved ? "Unresolved" : d.plan?.capabilities[row.capability - 1] ?? "Unverified"}</strong> {row.treatment}</p>)}
          </SkillSources>
          <SkillReview draft={d} />
          {evaluationEnabled&&draftId&&learning&&<div ref={evaluationTarget}>
            <details className="creator-overview-row creator-evaluation-overview" open={evaluation.expanded} onToggle={event=>evaluation.setExpanded(event.currentTarget.open)}>
              <summary>Compare skill versions {!evaluation.expanded&&evaluation.data?.report&&<small> · {evaluationStatusText(evaluation.data.report.status)}</small>}</summary>
              <div className="creator-row-body">{evaluation.unsupported?<p>Update Leadwright to compare skill versions. Ordinary skill improvements remain available.</p>:<>{caseLearnings.isError&&<p role="status">Confirmed learning references are unavailable. <button type="button" className="btn-outline" onClick={()=>void caseLearnings.refetch()}>Check again</button></p>}<SkillEvaluationPanel key={draftId} controller={evaluation} draftId={draftId} revision={d.revision} assistantRevision={learning.assistantRevision} prepared={!!d.ready&&!!d.audit&&!d.folder&&!d.outcome&&!staleRevision&&!unsent.trim()} busy={busy&&!evaluating} lines={caseLearnings.data?.lines??[]}/></>}</div>
            </details>
          </div>}
          {d.workspace && (d.ready || (maintenance && d.outcome==="failed")) && d.audit && !d.folder && <button type="button" className="btn-outline" disabled={busy} onClick={() => {
            setInsert(previous => ({ key: (previous?.key ?? 0) + 1, text: "Please review the latest feedback and help me refine the draft." }));
            setOverview(false);
          }}>Discuss review with Claude</button>}
          {!maintenance && !d.folder && <CreatorLibraryPicker busy={busy} selected={d.librarySkill} onSelect={chooseLibrary} />}
          {!maintenance && !d.folder && <div className="creator-reference-row"><OverviewRow icon={Paperclip} title="Attach a single reference file"><label>Reference file from a skill<input value={reference} disabled={busy} placeholder="my-skill/references/guide.md" maxLength={160} onChange={event => setReference(event.target.value)} /></label><p>Attach one Markdown reference file without the full skill. Claude uses the normal tool and permission controls.</p>
            {d.reference && <p>Reference available in this workspace: {d.reference.split("/").at(-1)}.</p>}<button type="button" className="btn-outline" disabled={busy || !chatId || !/^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(reference.trim())} onClick={chooseReference}>Add to message</button>
            {!d.research && <ReferenceAmendment draftId={draftId} revision={d.revision} canAppend={false} busy={busy} setWriting={setWriting} />}</OverviewRow></div>}
          {!maintenance && d.research && d.plan && <ReferenceAmendment key={d.revision} draftId={draftId} revision={d.revision} canAppend={!!d.audit && (d.ready || !!d.folder && !d.outcome)} busy={busy} setWriting={setWriting} />}
        </>}
        </div>
        {!preparing && !mismatch && d && (d.workspace || d.messages.length > 0 || d.ready || d.folder) && <footer className="creator-overview-actions">

          {!preparing && !d.ready && !d.folder && (!maintenance || d.maintenance?.choice) && <div className="ac-save"><button type="button" className="btn-primary" disabled={!canReview} onClick={review}>Prepare skill</button><p>{maintenance ? (canReview ? "Check Claude’s drafted changes before reviewing and saving." : "Send the prepared request to Claude, then check the draft here.") : "When Claude has drafted the skill, select Prepare skill to check the instructions, learnings and automatic checks before you review it."}</p></div>}
          {!preparing && d.ready && d.audit && d.plan && !d.folder && <div className="ac-save">
            <button type="button" className="btn-primary" disabled={busy || staleRevision || !!error || discard || !!unsent.trim() || comparisonBlocksUse} onClick={() => combinedPublication ? requestActivation("saveAndActivate") : change.mutate({ action: "save", revision: d.revision })}>{d.outcome ? "Save previous reviewed version" : combinedPublication ? "Save and use skill" : learning ? "Save skill" : "Save and check skill"}</button>{comparisonBlocksUse&&<p role="status">{evaluation.adding?"Finish or cancel editing the comparison cases first.":"Check the comparison before using this version."}</p>}<p>{combinedPublication ? "Review the prepared skill, then confirm to save it and switch your assistant to this version." : learning ? "Your current skill stays active until you switch." : "Review the prepared skill, then save it to continue to the skill check."}</p></div>}
          {d.folder && d.plan && (learning ? <button type="button" className="btn-primary" disabled={busy || !!error || !!d.maintenance?.stale || !restoring&&comparisonBlocksUse} onClick={() => requestActivation(restoring ? "restore" : "activate")}>{restoring ? "Restore previous skill" : "Use skill"}</button> : <div className="ac-save">
            <button type="button" className="btn-primary" disabled={busy || !!error || setupNeedsSave}
              onClick={() => { if (!setupNeedsSave) useSkill?.(d.folder!, d.plan!.intent); }}>Continue to skill check</button>
            {setupNeedsSave && <p role="status">{setupDraft.pending ? "Wait for the setup draft to finish saving." : "Save setup above before continuing to the skill check."}</p>}
          </div>)}
        </footer>}
  </>;

  const body = <div className="creator-native" data-testid="skill-creator" data-overview-expanded={overview}>
    <header className="creator-head lw-form-surface lw-task-form">
      <button className="btn-icon" type="button" aria-label="Back" disabled={writing || changingPublishedState} onClick={back}><ArrowLeft size={18} /></button>
      <Dialog.Title>{title}</Dialog.Title>
      {!organization&&<button type="button" className="btn-outline creator-reset" disabled={busy || !hasDraft || discard} onClick={() => setDiscard(true)}><RotateCcw size={16} aria-hidden="true" />Start over</button>}
    </header>
    <main className="creator-native-body">
      <section className="creator-conversation" data-chat-appearance="dark" aria-label="Claude Code conversation">
        {mismatch && !discard ? <div className="creator-state"><p>{sourceMismatch ? "Another skill conversation is saved for an assistant. Open it from where it started, or start over to replace the draft." : workspaceMismatch ? "The saved conversation has been replaced in another tab. Continue the newer conversation or return later." : "A previous conversation has been saved. Continue it or start over with this selection."}</p>
          {!sourceMismatch && <button className="btn-primary" disabled={busy} onClick={() => { setResume(true); setReference(""); setReplacementPending(false); if (workspaceMismatch) { setChatId(undefined); setBoundWorkspace(undefined); setRunning(false); setActivity(null); setInsert(undefined); wasRunning.current = false; } }}>Continue previous conversation</button>}</div> : null}
        {discard && d && <div className="creator-state"><p>Clear this conversation and draft? Saved skills stay available.</p><div className="org-actions"><button className="btn-outline" disabled={busy} onClick={() => setDiscard(false)}>Cancel</button><button className="btn-outline btn-outline--danger" disabled={busy} onClick={() => change.mutate({ action: "discard", revision: d.revision })}>Clear conversation</button></div></div>}
        {error && <div className="creator-state" role="alert"><p>{failure(error, change.error === error && change.variables?.action === "import", !!effectiveSource?.learnings.length)}</p>{error instanceof ApiError && error.code === "folder_not_trusted" && typeof error.payload.directory === "string" && <p className="creator-learning-list">{error.payload.directory.replace(/[\\/][^\\/]+$/, "")}</p>}<div className="org-actions">{repairStep && chatId && !mismatch && !discard && <button type="button" className="btn-outline" disabled={busy || unsent.includes(stepRepairRequest)} onClick={() => {
          setOverview(false);
          setInsert(previous => ({ key: (previous?.key ?? 0) + 1, text: stepRepairRequest }));
        }}>Ask Claude to fix it</button>}<button className="btn-outline" disabled={repairStep || auditRetry ? !canReview : busy} onClick={repairStep || auditRetry ? review : () => void retry()}>{repairStep ? "Review again" : auditRetry ? "Prepare again" : "Check again"}</button>{!repairStep && !chatId && <button className="btn-outline" type="button" disabled={busy} onClick={back}>Return later</button>}</div></div>}
        {!mismatch && !discard && chatId && <ChatPane key={chatId} taskId={chatId} creator active taskState="active" creatorPrompt={organization?undefined:conversationPrompt} organizationCreator={organization} presentAssistantText={organization?organizationAssistantText:undefined} creatorApproval={organization&&draftId&&chatId&&live.data?.organizationAction&&<CreatorAdminCard key={live.data.organizationAction.status==="pending"?live.data.organizationAction.card.id:live.data.organizationAction.status} action={live.data.organizationAction} draftId={draftId} chatId={chatId} busy={busy}/>} creatorInputDisabled={change.isPending || reviewing || evaluating || !!d?.folder} onCreatorActivity={onActivity} onCreatorDraft={onDraft} creatorInitialDraft={unsent} creatorRecovery={recovery} creatorInsert={insert} onCreatorInserted={() => setInsert(undefined)} creatorReconciledText={reconciled?.scope === unsentScope ? reconciled.text : undefined} onCreatorRetry={() => void retry(true)} onCreatorSent={onSent} onCreatorSubmitted={(text, clientId) => storeCreatorUnsent(unsentScope, text, d?.revision, true, clientId, d?.workspace?.id)} onUnsupported={() => void retry(true)} emptyHint={organization?"Describe your idea, ask a question or discuss a change to your organization.":opening} />}
        {!chatId && !mismatch && !discard && !error && (d?.folder ? <p role="status" className="creator-state">Skill saved.</p> : <CenteredChatLoading text="Connecting to your conversation…" />)}
      </section>
      {!compact && <aside className="creator-actions creator-overview lw-form-surface lw-task-form" aria-label={overviewName}>
        <header className="creator-overview-head"><h2>{overviewName}</h2>{status}</header>{overviewBody}
      </aside>}
    </main>
    {compact && !mismatch && !discard && <>
      <button type="button" className="creator-overview-toggle" aria-haspopup="dialog" aria-expanded={overview} onClick={() => setOverview(true)}><PanelRight size={17} aria-hidden="true" /><strong>{overviewName}</strong><span className={"creator-toggle-phase"+(preparing?" creator-toggle-preparing":"")} aria-live="polite">{preparing&&<LoaderCircle className="creator-prepare-spinner" size={19} aria-hidden="true"/>}{phase}</span><ChevronUp size={17} aria-hidden="true" /></button>
      <Sheet open={overview} onOpenChange={open => { if (open || !writing) setOverview(open); }} title={overviewName} headerAccessory={status} bottom pinned initialDetent="full" contentClassName="creator-overview-sheet creator-actions lw-form-surface lw-task-form" testId="creator-overview-sheet">{overviewBody}</Sheet>
    </>}
    {learning && d && !sourceMismatch && <ConfirmDialog leadwright tone="primary" open={!!activation} title={activation?.action === "saveAndActivate" ? `Save and use this skill for ${learning.assistantName}?` : activation?.action === "restore" ? `Restore the previous skill for ${learning.assistantName}?` : `Use this skill for ${learning.assistantName}?`} testId="learning-skill-confirm" text={activation?.action === "restore" ? "Switch back to the verified original for new sessions. The newer skill stays saved." : "The new skill takes effect in new sessions. The assistant keeps its stage and access. Confirmed learnings incorporated into this version move to its learning history; other learnings stay available."} keepLabel="Cancel" confirmLabel={activation?.action === "saveAndActivate" ? "Save and use skill" : activation?.action === "restore" ? "Restore skill" : "Use skill"} onKeep={() => setActivation(undefined)} onConfirm={confirmActivation} />}
  </div>;
  return <Dialog.Root open onOpenChange={open => { if (!open && !writing && !changingPublishedState && !activation) back(); }}><Dialog.Portal><Dialog.Content className="creator-surface" aria-describedby={undefined} onPointerDownOutside={e => e.preventDefault()}>{body}</Dialog.Content></Dialog.Portal></Dialog.Root>;
}
