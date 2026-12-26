import { CenteredChatLoading } from "../../common/ChatLoading";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ChevronUp, PanelRight, Paperclip, RotateCcw } from "lucide-react";
import { ChatPane } from "../../chat/ChatPane";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { Sheet } from "../../common/Sheet";
import { useIsCompactViewport } from "../../../hooks/useIsCompactViewport";
import { ApiError } from "../../../lib/externalApi";
import { confirmCreatorChat, openCreatorChat, skillDraft, type DraftRequest, type CreatorLearningSource, type CreatorLibrarySkill } from "../../../lib/skillCreatorApi";
import { OverviewRow, OverviewPhase, SkillCapabilities, SkillReview, SkillSources } from "./CreatorOverview";
import { CreatorLibraryPicker } from "./CreatorLibraryPicker";
import { readCreatorUnsent, storeCreatorUnsent, pendingCreatorAttachment, markCreatorAttachment, creatorDraftScope } from "./creatorDraftStorage";
import { ReferenceAmendment } from "./ReferenceAmendment";
import "./creator-chat.css";
import "./assistant-wizard.css";

function failure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === "skill_creator_unavailable") return "Update Leadwright to use the native skill chat. You can still choose an existing skill.";
    if (error.status === 409) return "The draft changed. Reload and check before continuing.";
    if (error.status === 429) return "Another request is in progress. Check again shortly.";
    if (error.status === 400 || error.status === 422) return "Check the selected skill or learning references before continuing.";
  }
  return "We couldn’t confirm the latest draft. Check again before resending.";
}

type Props = { base?: string; back: () => void; useSkill?: (folder: string, intent: string) => void; onBusy?: (busy: boolean) => void;
  learning?: { source: CreatorLearningSource; assistantName: string; activeSkill?: string; hasLearningFocus?: boolean; labels?: Record<number,string>; evidence?: Record<number,string>; assistantRevision: number; exclude?: (lines: number[]) => void; activated: () => void } };

export function CreatorChat({ base, back, useSkill, learning, onBusy }: Props) {
  const [writing, setWriting] = useState(false);
  const [running, setRunning] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [composer, setComposer] = useState<{ scope: string; text: string }>();
  const [reconciled, setReconciled] = useState<{ scope: string; text: string }>();
  const [serverRevision, setServerRevision] = useState<number>();
  const [attachmentDismissed, setAttachmentDismissed] = useState<string>();
  const [libraryAttachment, setLibraryAttachment] = useState<CreatorLibrarySkill>();
  const [activate, setActivate] = useState(false);
  const [resume, setResume] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [chatId, setChatId] = useState<string>();
  const [overview, setOverview] = useState(false);
  const compact = useIsCompactViewport();
  const [reference, setReference] = useState("");
  const [attached, setAttached] = useState<string>();
  const [restartAllowed, setRestartAllowed] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = ["skill-creator", learning?.source.assistantId];
  const read = useQuery({ queryKey, queryFn: () => skillDraft({ action: "read" }), retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const change = useMutation({ mutationFn: (request: DraftRequest) => skillDraft(request), retry: false,
    onMutate: request => request.action === "discard" && d ? creatorDraftScope(d.base, d.source) : undefined,
    onSuccess: (data, request, discardedScope) => {
      setDiscard(false);
      if (request.action === "discard") {
        if (discardedScope !== undefined) {
          storeCreatorUnsent(discardedScope, ""); markCreatorAttachment(discardedScope, false);
          setComposer(current => current?.scope === discardedScope ? undefined : current);
        }
        setChatId(undefined); setResume(false); setRestartAllowed(false); setAttachmentDismissed(undefined);
        setLibraryAttachment(undefined); setAttached(undefined); setReference("");
      }
      if (request.action === "save" && data.folder && data.plan) { setChatId(undefined); useSkill?.(data.folder, data.plan.intent); }
      if (request.action === "activate" || request.action === "restore") learning?.activated();
      queryClient.setQueryData(queryKey, data);
    },
  });
  const open = useMutation({ mutationFn: openCreatorChat, retry: false, onSuccess: ({ id }) => setChatId(id) });
  const consent = useMutation({ mutationFn: ({ id, request }: { id: string; request: Parameters<typeof confirmCreatorChat>[1] }) => confirmCreatorChat(id, request), retry: false });
  const d = read.data;
  const hasDraft = !!(d?.messages.length || d?.running || d?.folder);
  const effectiveBase = resume && hasDraft ? d?.base : base;
  const effectiveSource = resume && hasDraft ? d?.source : learning?.source;
  const unsentScope = creatorDraftScope(effectiveBase, effectiveSource);
  const unsent = composer?.scope === unsentScope ? composer.text : readCreatorUnsent(unsentScope).text;
  const setUnsent = useCallback((text: string) => setComposer({ scope: unsentScope, text }), [unsentScope]);
  const sourceMismatch = hasDraft && d?.source?.assistantId !== learning?.source.assistantId;
  const differentLearningSelection = !!learning && !!d?.source && !sourceMismatch &&
    (learning.source.learnings.length !== d.source.learnings.length || !learning.source.learnings.every(ref => d.source!.learnings.some(row => row.line === ref.line && row.hash === ref.hash)));
  const mismatch = sourceMismatch || (hasDraft && !resume && !chatId && (d?.base !== base || differentLearningSelection));
  const staleRevision = serverRevision !== undefined && d?.revision !== serverRevision;
  const busy = read.isFetching || change.isPending || open.isPending || consent.isPending || running || writing;
  useEffect(() => { onBusy?.(busy); return () => onBusy?.(false); }, [busy, onBusy]);
  const storedChecked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!d || mismatch || storedChecked.current === JSON.stringify([unsentScope, d.revision])) return;
    storedChecked.current = JSON.stringify([unsentScope, d.revision]);
    const saved = readCreatorUnsent(unsentScope);
    if (saved.submitted === true && saved.revision !== undefined && d.revision > saved.revision && d.messages.filter(message => message.role === "user").at(-1)?.text === saved.text.trim()) {
      setReconciled({ scope: unsentScope, text: saved.text });
      setUnsent(""); storeCreatorUnsent(unsentScope, ""); markCreatorAttachment(unsentScope, false);
    }
  }, [d, unsentScope, mismatch, setUnsent]);
  const onDraft = useCallback((text: string) => {
    setComposer({ scope: unsentScope, text }); storeCreatorUnsent(unsentScope, text, d?.revision);
  }, [unsentScope, d?.revision]);

  const starting = useRef(false);
  useEffect(() => {
    if (!d || read.isFetching || mismatch || discard || chatId || open.isPending || open.isError || starting.current) return;
    starting.current = true;
    open.mutate({ revision: d.revision, ...(base ? { base } : {}), ...(learning ? { source: learning.source } : {}), ...(resume ? { resume: true } : {}) }, { onSettled: () => { starting.current = false; } });
  }, [d, read.isFetching, mismatch, discard, chatId, open, base, learning, resume]);

  const refetch = read.refetch;
  const wasRunning = useRef(false);
  const loadedRevision = useRef(d?.revision);
  loadedRevision.current = d?.revision;
  const onActivity = useCallback((active: boolean, revision?: number, refresh?: boolean, phase?: string | null) => {
    setRunning(active);
    if (revision !== undefined) setServerRevision(revision);
    if (active && !wasRunning.current) setOverview(false);
    setActivity(active ? phase ?? null : null);
    setNeedsRefresh(!!refresh);
    if (!active && (wasRunning.current || (revision !== undefined && revision !== loadedRevision.current))) {
      void refetch();
    }
    wasRunning.current = active;
  }, [refetch]);

  const onSent = useCallback(() => { markCreatorAttachment(unsentScope, false); setLibraryAttachment(undefined); setAttached(undefined); setReference(""); setRestartAllowed(false); }, [unsentScope]);
  const needsReattach = attachmentDismissed !== unsentScope && !attached && !libraryAttachment && pendingCreatorAttachment(unsentScope);
  const chooseLibrary = (selection?: CreatorLibrarySkill) => { markCreatorAttachment(unsentScope, !!selection || !!attached); setAttachmentDismissed(undefined); setLibraryAttachment(selection); };
  const chooseReference = (selection?: string) => { markCreatorAttachment(unsentScope, !!selection || !!libraryAttachment); setAttachmentDismissed(undefined); setAttached(selection); };
  const error = change.error ?? open.error ?? consent.error ?? read.error;
  const count = d?.source?.learnings.length ?? learning?.source.learnings.length ?? 0;
  const selectedRefs = d?.source?.learnings ?? learning?.source.learnings ?? [];
  const sourceMatches = (line: number) => selectedRefs.some(ref => ref.line === line && learning?.source.learnings.some(current => current.line === ref.line && current.hash === ref.hash));
  const sourceLabel = (line: number) => sourceMatches(line) ? learning?.labels?.[line] ?? `Source ${line}` : `Source ${line}`;
  const labels = (lines: number[]) => lines.map(sourceLabel).join(", ");
  const sources = (lines: number[]) => <ul className="creator-learning-list">{lines.map(line => {
    const words = sourceMatches(line) ? learning?.evidence?.[line] : undefined;
    return <li key={line}><span className="creator-learning-id">{sourceLabel(line)}</span>{words && <> · {words}</>}</li>;
  })}</ul>;
  const restoring = !!d?.before && !!d.folder && learning?.activeSkill === d.plan?.name;
  const phase = running ? activity ?? "Connecting to Claude Code" : busy ? "Checking…" : mismatch ? "Choose a conversation" : d?.folder ? "Saved" : d?.outcome === "failed" ? "Request stopped or failed" : d?.pendingAction ? "Claude needs your confirmation" : d?.outcome === "clarifying" ? "Claude needs your reply" : d?.outcome === "declined" ? "Request declined" : d?.ready ? "Ready for review" : "Waiting for your message";
  useEffect(() => {
    if (mismatch || discard) setOverview(false);
    else if (d?.restartRequired || d?.folder) setOverview(true);
  }, [mismatch, discard, d?.candidate, d?.restartRequired, d?.folder, d?.revision]);
  const title = learning?.assistantName ?? (effectiveBase ? "Improve skill" : "Create skill");
  const learningInputs = [count ? `${count} selected learning${count === 1 ? "" : "s"}` : "", learning?.hasLearningFocus ? "learning focus" : ""].filter(Boolean).join(" and ");
  const opening = (learningInputs ? `I’ll use your ${learningInputs}. ` : "") + (effectiveBase ? "What would you like to change? The original stays intact." : "What should this skill help you do? You can ask about public research, too.");
  const retry = () => { change.reset(); consent.reset(); open.reset(); setChatId(undefined); setResume(false); setRestartAllowed(false); setNeedsRefresh(false); setServerRevision(undefined); setLibraryAttachment(undefined); setAttached(undefined); setReference(""); void read.refetch(); };

  const pending = d?.pendingAction?.revision === d?.revision ? d?.pendingAction : undefined;
  const canAsk = !!chatId && !!d && !busy && !staleRevision && !needsRefresh && !needsReattach && !d.restartRequired && d.messages.length < 512;
  const canBuild = canAsk && !error && !unsent.trim() && !attached && !libraryAttachment;
  const confirm = (kind: "build" | "research") => {
    if (!chatId || !d || !canAsk) return;
    if (kind === "build" && canBuild) consent.mutate({ id: chatId, request: { kind, revision: d.revision } });
    else if (pending?.kind === "research") consent.mutate({ id: chatId, request: { kind, revision: d.revision, candidate: pending.topic } });
  };
  const actionPrompt = !running && pending ? <div className="creator-inline-status" role="status">
    {pending.kind === "research" ? <><strong>Public research needs your permission</strong><p>Topic: {pending.topic}</p><p>Reply yes or no to this topic, or confirm using the button.</p><button className="btn-outline" disabled={!canAsk} onClick={() => confirm("research")}>Confirm public research</button></> : <><strong>Build and check the skill draft?</strong><p>Reply yes or no, or use the build button.</p>{compact && !overview && <button className="btn-outline" disabled={!canBuild} onClick={() => confirm("build")}>Build and check draft</button>}</>}
  </div> : null;
  const conversationPrompt = <>{actionPrompt}{needsReattach && !running && <div className="creator-inline-status" role="status"><p>An attachment was selected before you left. Open Skill overview to attach it again before sending.</p><button type="button" className="btn-outline" onClick={() => { markCreatorAttachment(unsentScope, false); setAttachmentDismissed(unsentScope); }}>Continue without attachment</button></div>}</>;
  const status = <OverviewPhase phase={phase} ready={phase === "Ready for review"} />;
  const overviewBody = <>
        <div className="creator-overview-content">
        {!busy && (needsRefresh || d?.outcome === "failed") && <button className="btn-outline" type="button" onClick={retry}>Check saved draft</button>}
        {!mismatch && d && <>
          {d.base && <p>Based on <strong>{d.base.split(/[\\/]/).pop()}</strong></p>}
          {d.restartRequired && !restartAllowed && <div><p>Claude’s earlier session is unavailable. Your draft and messages are still saved.</p><button type="button" disabled={busy || !chatId} className="btn-primary" onClick={() => setRestartAllowed(true)}>Continue in a new session</button></div>}
          {d.summary && !d.ready && !d.folder && <section className="creator-section-stack" aria-label="Conversation summary"><section className="creator-purpose"><h3>Purpose so far</h3><p>{d.summary.intent || "Still to be discussed"}</p></section>
            {!!d.summary.capabilities.length && <section><h3>Capabilities being discussed</h3><ul>{d.summary.capabilities.map((item, i) => <li key={i}>{item}</li>)}</ul></section>}
            {!!d.summary.openQuestions.length && <section><h3>Open questions</h3><ul>{d.summary.openQuestions.map((item, i) => <li key={i}>{item}</li>)}</ul></section>}
          </section>}
          {!running && d.candidate && !pending && <p>Ask Claude to confirm the public topic again before searching.</p>}
          {d.messages.length >= 512 && !d.folder && <p>Conversation limit reached (512 messages). Review and save this draft or start over.</p>}
          {d.plan && !d.folder && !d.ready && <p>An earlier draft is shown below. Build and check again before saving.</p>}
          {d.plan && <SkillCapabilities draft={d} sources={sources} />}
          <SkillSources draft={d} count={count}>
            {selectedRefs.length > 0 && sources(selectedRefs.map(ref => ref.line))}
            {d.batches?.map((batch, i) => <div key={i}><h4>Review group {i+1}</h4>{batch.themes.map(theme => <div key={theme.lines.join(",")}><p><strong>{theme.capability}</strong> {theme.guidance} · {labels(theme.lines)}</p>{!d.folder && !differentLearningSelection && learning?.exclude && <button type="button" className="btn-outline" disabled={busy} onClick={() => learning.exclude?.(theme.lines)}>Exclude theme and revisit selection</button>}</div>)}{batch.exceptions && <p>{batch.exceptions}</p>}</div>)}
            {d.coverage?.map((row,i) => <p key={i}><strong>{labels(row.lines)} · {row.unresolved ? "Unresolved" : d.plan?.capabilities[row.capability - 1] ?? "Unverified"}</strong> {row.treatment}</p>)}
          </SkillSources>
          <SkillReview draft={d} />
          {!d.folder && <CreatorLibraryPicker busy={busy} selected={d.librarySkill} attached={libraryAttachment} onSelect={chooseLibrary} />}
          {!d.folder && <div className="creator-reference-row"><OverviewRow icon={Paperclip} title="Attach a skill reference"><label>Include a skill reference<input value={reference} disabled={busy} placeholder="my-skill/references/guide.md" maxLength={160} onChange={event => setReference(event.target.value)} /></label><p>The selected reference is included with your next message and stays in the skill conversation. Public research never receives it. Attach it again if you leave before sending.</p>
            <button type="button" className="btn-outline" disabled={busy || !chatId || !/^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(reference.trim())} onClick={() => chooseReference(reference.trim())}>Attach reference</button>
            {attached && <p>Attached: {attached} <button type="button" className="btn-outline" disabled={busy} onClick={() => chooseReference(undefined)}>Remove</button></p>}
            {!d.research && <ReferenceAmendment revision={d.revision} canAppend={false} busy={busy} setWriting={setWriting} />}</OverviewRow></div>}
          {d.research && d.plan && <ReferenceAmendment key={d.revision} revision={d.revision} canAppend={!!d.audit && (d.ready || !!d.folder && !d.outcome)} busy={busy} setWriting={setWriting} />}
        </>}
        </div>
        {!mismatch && d && (d.messages.length > 0 || d.ready || d.folder) && <footer className="creator-overview-actions">
          {!d.ready && !d.folder && pending?.kind !== "research" && <div className="ac-save"><button type="button" className="btn-primary" disabled={!canBuild} onClick={() => confirm("build")}>Build and check draft</button><p>Keep talking until you’re ready. The skill is drafted and audited only after you request it.</p></div>}
          {d.ready && d.audit && d.plan && !d.folder && <div className="ac-save">
            <button type="button" className="btn-primary" disabled={busy || staleRevision || needsRefresh || !!error || discard || !!unsent.trim() || !!attached || !!libraryAttachment} onClick={() => change.mutate({ action: "save", revision: d.revision })}>{d.outcome ? "Save previous reviewed version" : learning ? "Save skill" : "Save and check skill"}</button><p>{learning ? "Your current skill stays active until you switch." : "Review your draft before continuing to the skill check."}</p></div>}
          {d.folder && d.plan && (learning ? <button type="button" className="btn-primary" disabled={busy || !!error} onClick={() => setActivate(true)}>{restoring ? "Restore previous skill" : "Check and use this skill"}</button> : <button type="button" className="btn-primary" disabled={busy || !!error} onClick={() => useSkill?.(d.folder!, d.plan!.intent)}>Continue to skill check</button>)}
        </footer>}
  </>;

  const body = <div className="creator-native" data-testid="skill-creator" data-overview-expanded={overview}>
    <header className="creator-head lw-form-surface lw-task-form">
      <button className="btn-icon" type="button" aria-label="Back" disabled={writing || change.isPending} onClick={back}><ArrowLeft size={18} /></button>
      <Dialog.Title>{title}</Dialog.Title>
      <button type="button" className="btn-outline creator-reset" disabled={busy || !hasDraft || discard} onClick={() => setDiscard(true)}><RotateCcw size={16} aria-hidden="true" />Start over</button>
    </header>
    <main className="creator-native-body">
      <section className="creator-conversation" data-chat-appearance="dark" aria-label="Claude Code conversation">
        {mismatch && !discard ? <div className="creator-state"><p>{sourceMismatch ? "Another skill conversation is saved for an assistant. Open it from where it started, or start over to replace the draft." : "A previous conversation has been saved. Continue it or start over with this selection."}</p>
          {!sourceMismatch && <button className="btn-primary" disabled={busy} onClick={() => { setResume(true); setLibraryAttachment(undefined); setAttached(undefined); setReference(""); }}>Continue previous conversation</button>}</div> : null}
        {discard && d && <div className="creator-state"><p>Clear this conversation and draft? Saved skills stay available.</p><div className="org-actions"><button className="btn-outline" disabled={busy} onClick={() => setDiscard(false)}>Cancel</button><button className="btn-outline btn-outline--danger" disabled={busy} onClick={() => change.mutate({ action: "discard", revision: d.revision })}>Clear conversation</button></div></div>}
        {error && <div className="creator-state" role="alert"><p>{failure(error)}</p><button className="btn-outline" disabled={busy} onClick={retry}>Check again</button></div>}
        {!mismatch && !discard && chatId && <ChatPane key={chatId} taskId={chatId} creator active taskState="active" creatorPrompt={conversationPrompt} creatorInputDisabled={needsRefresh || needsReattach || staleRevision || read.isFetching || !!d?.folder || (d?.messages.length ?? 0) >= 512 || !!(d?.restartRequired && !restartAllowed)} onCreatorActivity={onActivity} onCreatorDraft={onDraft} creatorInitialDraft={unsent} creatorReconciledText={reconciled?.scope === unsentScope ? reconciled.text : undefined} creatorOptions={d ? { revision: d.revision, ...(attached ? { reference: attached } : {}), ...(libraryAttachment ? { librarySkill: libraryAttachment } : {}), ...(d.restartRequired && restartAllowed ? { restart: true } : {}) } : undefined} onCreatorRetry={retry} onCreatorSent={onSent} onCreatorSubmitted={text => storeCreatorUnsent(unsentScope, text, d?.revision, true)} onCreatorRemoveReference={() => chooseReference(undefined)} onUnsupported={retry} emptyHint={opening} />}
        {!chatId && !mismatch && !discard && !error && (d?.folder ? <p role="status" className="creator-state">Skill saved.</p> : <CenteredChatLoading text="Connecting to your skill conversation…" />)}
      </section>
      {!compact && <aside className="creator-actions creator-overview lw-form-surface lw-task-form" aria-label="Skill overview">
        <header className="creator-overview-head"><h2>Skill overview</h2>{status}</header>{overviewBody}
      </aside>}
    </main>
    {compact && !mismatch && !discard && <>
      <button type="button" className="creator-overview-toggle" aria-haspopup="dialog" aria-expanded={overview} onClick={() => setOverview(true)}><PanelRight size={17} aria-hidden="true" /><strong>Skill overview</strong><span className="creator-toggle-phase" aria-live="polite">{phase}</span><ChevronUp size={17} aria-hidden="true" /></button>
      <Sheet open={overview} onOpenChange={open => { if (open || !writing) setOverview(open); }} title="Skill overview" headerAccessory={status} bottom pinned initialDetent="full" contentClassName="creator-overview-sheet creator-actions lw-form-surface lw-task-form" testId="creator-overview-sheet">{overviewBody}</Sheet>
    </>}
    {learning && d && !sourceMismatch && <ConfirmDialog leadwright tone="primary" open={activate} title={restoring ? `Restore the previous skill for ${learning.assistantName}?` : `Use this skill for ${learning.assistantName}?`} testId="learning-skill-confirm" text={restoring ? "Switch back to the verified original for new sessions. The newer skill stays saved." : "The new skill takes effect in new sessions. The assistant keeps its stage, access and learnings."} keepLabel="Cancel" confirmLabel={restoring ? "Restore skill" : "Use skill"} onKeep={() => setActivate(false)} onConfirm={() => { setActivate(false); change.mutate({ action: restoring ? "restore" : "activate", revision: d.revision, assistantRevision: learning.assistantRevision }); }} />}
  </div>;
  return <Dialog.Root open onOpenChange={open => { if (!open && !writing && !change.isPending && !activate) back(); }}><Dialog.Portal><Dialog.Content className="creator-surface" aria-describedby={undefined} onPointerDownOutside={e => e.preventDefault()}>{body}</Dialog.Content></Dialog.Portal></Dialog.Root>;
}
