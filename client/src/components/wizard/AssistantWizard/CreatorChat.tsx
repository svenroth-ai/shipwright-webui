import type { ReactNode } from "react";
import type { FlightRow } from "../IntentWizard/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { ChatPane } from "../../chat/ChatPane";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { ApiError } from "../../../lib/externalApi";
import { confirmCreatorChat, openCreatorChat, skillDraft, type DraftRequest, type SkillPlan, type CreatorLearningSource } from "../../../lib/skillCreatorApi";
import { compareCapabilities } from "./capabilityComparison";
import { ReferenceAmendment } from "./ReferenceAmendment";
import "./creator-chat.css";
import "./assistant-wizard.css";

function Items({ values }: { values: string[] }) {
  return <ul>{values.map((value, i) => <li key={i}>{value}</li>)}</ul>;
}
function CapabilityChanges({ before, capabilities }: { before: string; capabilities: string[] }) {
  const changes = compareCapabilities(before, capabilities);
  return <section aria-label="Capability changes"><h3>Capability changes</h3>
    {!changes ? <p>The original has no unambiguous capability list. Compare the earlier and proposed instructions below.</p> : <>
      {changes.newOrRephrased.length ? <><strong>New or rephrased ({changes.newOrRephrased.length})</strong><Items values={changes.newOrRephrased} /></> : <p>No new capability wording.</p>}
      {!!changes.previousWording.length && <details><summary>Previous wording no longer present ({changes.previousWording.length})</summary><Items values={changes.previousWording} /></details>}
      {!!changes.unchanged.length && <details><summary>Exact wording unchanged ({changes.unchanged.length})</summary><Items values={changes.unchanged} /></details>}
    </>}
  </section>;
}
function Preview({ plan, audit, before, coverage, sources }: { plan: SkillPlan; audit?: string; before?: string; coverage?: import("../../../lib/skillCreatorApi").SkillDraft["coverage"]; sources: (lines: number[]) => ReactNode }) {
  return <section aria-label="Skill preview">
    <h3>Purpose</h3><p>{plan.intent}</p>
    {before && <CapabilityChanges before={before} capabilities={plan.capabilities} />}
    <h3>What it can do</h3>{plan.capabilities.map((capability, i) => {
      const rows = coverage?.filter(row => row.capability === i + 1) ?? [];
      return rows.length ? <details className="creator-capability" key={i}><summary>{capability} · {new Set(rows.flatMap(row => row.lines)).size} sources</summary>
        {rows.map((row, j) => <div key={j}><p>{row.treatment}</p>{sources(row.lines)}</div>)}</details> : <p key={i}>{capability}</p>;
    })}
    <details><summary>Examples and limits</summary><Items values={plan.scenarios} />
      {plan.boundaries.length > 0 && <><h3>Out of scope</h3><Items values={plan.boundaries} /></>}
    </details>
    <details><summary>Instructions</summary><pre>{plan.instructions}</pre></details>
    {plan.step && <details><summary>Automated step · {plan.step.name}</summary>
      {plan.step.transform.tests.map((test, i) => <pre key={i}>{test.input} → {test.expected}</pre>)}
      <details><summary>View code</summary><pre>{JSON.stringify(plan.step.config, null, 2)}{"\n"}{plan.step.transform.code}</pre></details>
    </details>}
    {audit && <details><summary>Prompt review</summary><p>Claude’s review findings. You can ask for revisions in the chat.</p><pre>{audit}</pre></details>}
  </section>;
}
function failure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === "skill_creator_unavailable") return "Update Leadwright to use the native skill chat. You can still choose an existing skill.";
    if (error.status === 409) return "The draft changed. Reload and check before continuing.";
    if (error.status === 429) return "Another request is in progress. Check again shortly.";
    if (error.status === 400 || error.status === 422) return "Check the selected skill or learning references before continuing.";
  }
  return "We couldn’t confirm the latest draft. Check again before resending.";
}

type Props = { flight?: { remaining: FlightRow[]; render: (chat: ReactNode, rows: FlightRow[], current: string) => ReactNode }; base?: string; back: () => void; useSkill?: (folder: string, intent: string) => void; onBusy?: (busy: boolean) => void;
  learning?: { source: CreatorLearningSource; assistantName: string; activeSkill?: string; hasLearningFocus?: boolean; labels?: Record<number,string>; evidence?: Record<number,string>; assistantRevision: number; exclude?: (lines: number[]) => void; activated: () => void } };

export function CreatorChat({ flight, base, back, useSkill, learning, onBusy }: Props) {
  const [writing, setWriting] = useState(false);
  const [running, setRunning] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [unsent, setUnsent] = useState("");
  const [activate, setActivate] = useState(false);
  const [resume, setResume] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [chatId, setChatId] = useState<string>();
  const [overview, setOverview] = useState(false);
  const [reference, setReference] = useState("");
  const [attached, setAttached] = useState<string>();
  const [restartAllowed, setRestartAllowed] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = ["skill-creator", learning?.source.assistantId];
  const read = useQuery({ queryKey, queryFn: () => skillDraft({ action: "read" }), retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const change = useMutation({ mutationFn: (request: DraftRequest) => skillDraft(request), retry: false,
    onSuccess: (data, request) => {
      setDiscard(false);
      if (request.action === "discard") { setChatId(undefined); setResume(false); setRestartAllowed(false); setUnsent(""); setAttached(undefined); setReference(""); }
      if (request.action === "save" && data.folder && data.plan) { setChatId(undefined); useSkill?.(data.folder, data.plan.intent); }
      if (request.action === "activate" || request.action === "restore") learning?.activated();
      queryClient.setQueryData(queryKey, data);
    },
  });
  const open = useMutation({ mutationFn: openCreatorChat, retry: false, onSuccess: ({ id }) => setChatId(id) });
  const consent = useMutation({ mutationFn: ({ id, request }: { id: string; request: Parameters<typeof confirmCreatorChat>[1] }) => confirmCreatorChat(id, request), retry: false });
  const d = read.data;
  const hasDraft = !!d?.messages.length;
  const sourceMismatch = hasDraft && d?.source?.assistantId !== learning?.source.assistantId;
  const differentLearningSelection = !!learning && !!d?.source && !sourceMismatch &&
    (learning.source.learnings.length !== d.source.learnings.length || !learning.source.learnings.every(ref => d.source!.learnings.some(row => row.line === ref.line && row.hash === ref.hash)));
  const mismatch = sourceMismatch || (hasDraft && !resume && !chatId && ((!learning && !!base) || differentLearningSelection || (!!learning && !!d?.base !== !!base && !d?.folder)));
  const busy = read.isFetching || change.isPending || open.isPending || consent.isPending || running || writing;
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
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
    if (active && !wasRunning.current) setOverview(false);
    setActivity(active ? phase ?? null : null);
    setNeedsRefresh(!!refresh);
    if (!active && (wasRunning.current || (revision !== undefined && revision !== loadedRevision.current))) {
      void refetch();
    }
    wasRunning.current = active;
  }, [refetch]);
  const onSent = useCallback(() => { setAttached(undefined); setReference(""); setRestartAllowed(false); }, []);
  const error = change.error ?? open.error ?? consent.error ?? read.error;
  const count = d?.source?.learnings.length ?? learning?.source.learnings.length ?? 0;
  const sourceMatches = (line: number) => d?.source?.learnings.some(ref => ref.line === line && learning?.source.learnings.some(current => current.line === ref.line && current.hash === ref.hash));
  const sourceLabel = (line: number) => sourceMatches(line) ? learning?.labels?.[line] ?? `Source ${line}` : `Source ${line}`;
  const labels = (lines: number[]) => lines.map(sourceLabel).join(", ");
  const sources = (lines: number[]) => <div>{lines.map(line => {
    const words = sourceMatches(line) ? learning?.evidence?.[line] : undefined;
    return words ? <details key={line}><summary>{sourceLabel(line)}</summary><p>{words}</p></details> : <span key={line}>{sourceLabel(line)} </span>;
  })}</div>;
  const restoring = !!d?.before && !!d.folder && learning?.activeSkill === d.plan?.name;
  const phase = running ? activity ?? "Connecting to Claude Code" : busy ? "Checking…" : mismatch ? "Choose a conversation" : d?.folder ? "Saved" : d?.outcome === "failed" ? "Request stopped or failed" : d?.outcome === "clarifying" ? "Claude needs your reply" : d?.outcome === "declined" ? "Research declined" : d?.ready ? "Ready for review" : "Waiting for your message";
  useEffect(() => { if (d?.candidate || d?.restartRequired || d?.ready || d?.folder) setOverview(true); }, [d?.candidate, d?.restartRequired, d?.ready, d?.folder, d?.revision]);
  const title = learning?.assistantName ?? (base ? "Improve skill" : "Create skill");
  const learningInputs = [count ? `${count} selected learning${count === 1 ? "" : "s"}` : "", learning?.hasLearningFocus ? "learning focus" : ""].filter(Boolean).join(" and ");
  const opening = (learningInputs ? `I’ll use your ${learningInputs}. ` : "") + (base ? "What would you like to change? The original stays intact." : "What should this skill help you do? You can ask about public research, too.");
  const retry = () => { change.reset(); consent.reset(); open.reset(); setChatId(undefined); setResume(false); setRestartAllowed(false); setNeedsRefresh(false); setAttached(undefined); setReference(""); void read.refetch(); };
  const body = <div className="creator-native" data-testid="skill-creator" data-overview-expanded={overview}>
    <header className="creator-head lw-form-surface lw-task-form">
      <button className="btn-icon" type="button" aria-label="Back" disabled={busy} onClick={back}><ArrowLeft size={18} /></button>
      {flight ? <h2>{title}</h2> : <Dialog.Title>{title}</Dialog.Title>}
      <button type="button" className="btn-outline creator-overview-toggle" aria-expanded={overview} aria-controls="creator-overview" onClick={() => setOverview(value => !value)}>Skill overview <ChevronDown size={16} /></button>
      {hasDraft && !discard && <button type="button" className="btn-outline" disabled={busy} onClick={() => setDiscard(true)}>Start over</button>}
    </header>
    <p className="creator-mobile-status lw-form-surface lw-task-form" role="status">{phase}</p>
    <main className="creator-native-body">
      <section className="creator-conversation" aria-label="Claude Code conversation">
        {mismatch && !discard ? <div className="creator-state"><p>{sourceMismatch ? "Another skill conversation is saved for an assistant. Open it from where it started, or start over to replace the draft." : "A previous conversation has been saved. Continue it or start over with this selection."}</p>
          {!sourceMismatch && <button className="btn-primary" disabled={busy} onClick={() => setResume(true)}>Continue previous conversation</button>}</div> : null}
        {discard && d && <div className="creator-state"><p>Clear this conversation and draft? Saved skills stay available.</p><div className="org-actions"><button className="btn-outline" disabled={busy} onClick={() => setDiscard(false)}>Cancel</button><button className="btn-outline btn-outline--danger" disabled={busy} onClick={() => change.mutate({ action: "discard", revision: d.revision })}>Clear conversation</button></div></div>}
        {error && <div className="creator-state" role="alert"><p>{failure(error)}</p><button className="btn-outline" disabled={busy} onClick={retry}>Check again</button></div>}
        {!mismatch && !discard && chatId && <ChatPane key={chatId} taskId={chatId} creator active taskState="active" creatorInputDisabled={needsRefresh || !!d?.folder || (d?.messages.length ?? 0) >= 512 || !!(d?.restartRequired && !restartAllowed)} onCreatorActivity={onActivity} onCreatorDraft={setUnsent} creatorInitialDraft={unsent} creatorOptions={d && (attached || (d.restartRequired && restartAllowed)) ? { revision: d.revision, ...(attached ? { reference: attached } : {}), ...(d.restartRequired && restartAllowed ? { restart: true } : {}) } : undefined} onCreatorRetry={retry} onCreatorSent={onSent} onCreatorRemoveReference={() => setAttached(undefined)} onUnsupported={retry} emptyHint={opening} />}
        {!chatId && !mismatch && !discard && !error && <p role="status" className="creator-state">{d?.folder ? "Skill saved." : "Connecting to your skill conversation…"}</p>}
      </section>
      <aside className="creator-actions creator-overview lw-form-surface lw-task-form" id="creator-overview" data-expanded={overview} aria-label="Skill overview">
        <header className="creator-overview-head"><h2>Skill overview</h2><p role="status">{phase}</p></header>
        <div className="creator-overview-content">
        {!busy && (needsRefresh || d?.outcome === "failed") && <button className="btn-outline" type="button" onClick={retry}>Check saved draft</button>}
        {!mismatch && d && <>
          {d.base && <p>Based on <strong>{d.base.split(/[\\/]/).pop()}</strong></p>}
          {d.restartRequired && !restartAllowed && <div><p>Claude’s earlier session is unavailable. Your draft and messages are still saved.</p><button type="button" disabled={busy || !chatId} className="btn-primary" onClick={() => setRestartAllowed(true)}>Continue in a new session</button></div>}
          {!running && !consent.isPending && d.outcome === "clarifying" && d.candidate && <div><p>Research publicly: <strong>{d.candidate}</strong></p><button type="button" disabled={busy || !chatId} className="btn-primary" onClick={() => chatId && consent.mutate({ id: chatId, request: { kind: "research", revision: d.revision, candidate: d.candidate! } })}>Confirm public research</button></div>}
          {d.messages.length >= 512 && !d.folder && <p>Conversation limit reached (512 messages). Review and save this draft or start over.</p>}
          {d.outcome && d.plan && <p>An earlier proposal is shown. {d.ready ? "You can choose to save that previously reviewed version." : "It needs a new review before saving."}</p>}
          {d.plan && <Preview plan={d.plan} audit={d.audit} before={d.before} coverage={d.coverage} sources={sources} />}
          {!d.folder && <details><summary>Attach a skill reference</summary><label>Include a skill reference<input value={reference} disabled={busy} placeholder="my-skill/references/guide.md" maxLength={160} onChange={event => setReference(event.target.value)} /></label><p>The selected reference is included with your next message and stays in the skill conversation. Public research never receives it.</p>
            <button type="button" className="btn-outline" disabled={busy || !chatId || !/^[a-z][a-z0-9-]{0,63}\/references\/[a-z0-9][a-z0-9_-]{0,63}\.md$/.test(reference.trim())} onClick={() => setAttached(reference.trim())}>Attach reference</button>
            {attached && <p>Attached: {attached} <button type="button" className="btn-outline" disabled={busy} onClick={() => setAttached(undefined)}>Remove</button></p>}
            {!d.research && <ReferenceAmendment revision={d.revision} canAppend={false} busy={busy} setWriting={setWriting} />}</details>}
          {count > 0 && <details><summary>{count} selected learning{count === 1 ? "" : "s"} · Source coverage</summary>
            {d.batches?.map((batch, i) => <div key={i}><h3>Review group {i+1}</h3>{batch.themes.map(theme => <p key={theme.lines.join(",")}><strong>{theme.capability}</strong> {theme.guidance} · {labels(theme.lines)}{!d.folder && !differentLearningSelection && learning?.exclude && <button type="button" className="btn-outline" disabled={busy} onClick={() => learning.exclude?.(theme.lines)}>Exclude theme and revisit selection</button>}</p>)}{batch.exceptions && <p>{batch.exceptions}</p>}</div>)}
            {d.coverage?.map((row,i) => <p key={i}><strong>{labels(row.lines)} · {row.unresolved ? "Unresolved" : d.plan?.capabilities[row.capability - 1] ?? "Unverified"}</strong> {row.treatment}</p>)}
          </details>}
          {d.research && <section><h3>Public research</h3><ol>{d.research.sources.map((source,i) => <li key={i}><a href={source.url} rel="noreferrer" target="_blank">{source.title}</a><p>{source.finding}</p></li>)}</ol></section>}
          {d.before && <details><summary>Before · current instructions</summary><pre>{d.before}</pre></details>}
          {d.preview && <details><summary>After · proposed instructions</summary><pre>{d.preview}</pre></details>}
          {!!d.dependencies?.length && <details><summary>Preserved files</summary><Items values={d.dependencies} /></details>}
          {d.reference && <details><summary>Reference · {d.reference}</summary><pre>{d.referenceText}</pre></details>}
          {d.research && d.plan && <ReferenceAmendment key={d.revision} revision={d.revision} canAppend={!!d.audit && (d.ready || !!d.folder && !d.outcome)} busy={busy} setWriting={setWriting} />}
        </>}
        </div>
        {!mismatch && d && (d.ready || d.folder) && <footer className="creator-overview-actions">
          {d.ready && d.audit && d.plan && !d.folder && <div className="ac-save"><h3>{d.outcome ? "Previous reviewed version" : "Ready for your review"}</h3><p>Review {d.plan.name} before saving. You can ask Claude for revisions in the chat.{learning && " Your assistant keeps its current skill until you activate the new one."}</p>
            <button type="button" className="btn-primary" disabled={busy || !!error || discard || !!unsent.trim() || !!attached} onClick={() => change.mutate({ action: "save", revision: d.revision })}>{d.outcome ? "Save previous reviewed version" : learning ? "Save skill" : "Save and check skill"}</button></div>}
          {d.folder && d.plan && (learning ? <button type="button" className="btn-primary" disabled={busy || !!error} onClick={() => setActivate(true)}>{restoring ? "Restore previous skill" : "Check and use this skill"}</button> : <button type="button" className="btn-primary" disabled={busy || !!error} onClick={() => useSkill?.(d.folder!, d.plan!.intent)}>Continue to skill check</button>)}
        </footer>}

      </aside>
    </main>
    {learning && d && !sourceMismatch && <ConfirmDialog leadwright tone="primary" open={activate} title={restoring ? `Restore the previous skill for ${learning.assistantName}?` : `Use this skill for ${learning.assistantName}?`} testId="learning-skill-confirm" text={restoring ? "Switch back to the verified original for new sessions. The newer skill stays saved." : "The new skill takes effect in new sessions. The assistant keeps its stage, access and learnings."} keepLabel="Cancel" confirmLabel={restoring ? "Restore skill" : "Use skill"} onKeep={() => setActivate(false)} onConfirm={() => { setActivate(false); change.mutate({ action: restoring ? "restore" : "activate", revision: d.revision, assistantRevision: learning.assistantRevision }); }} />}
  </div>;
  if (flight) return flight.render(body, flight.remaining, phase);
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy && !activate) back(); }}><Dialog.Portal><Dialog.Content className="creator-surface" aria-describedby={undefined} onPointerDownOutside={e => e.preventDefault()}>{body}</Dialog.Content></Dialog.Portal></Dialog.Root>;
}
