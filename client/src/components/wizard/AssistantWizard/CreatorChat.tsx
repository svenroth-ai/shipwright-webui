import type { FlightRow } from "../IntentWizard/types";
import type { ReactNode } from "react";
import { AssistantMessage, ConversationDock, ConversationFeed, ConversationSurface, UserMessage } from "../../common/ConversationSurface";
import { useEffect, useState, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ReferenceAmendment } from "./ReferenceAmendment";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Plus } from "lucide-react";
import { ConversationComposer } from "../../common/ConversationComposer";
import { useSharedChatAppearance } from "../../../hooks/useChatAppearance";
import { ApiError } from "../../../lib/externalApi";
import { creatorActivity, skillDraft, type SkillDraft, type DraftRequest, type SkillPlan, type CreatorLearningSource } from "../../../lib/skillCreatorApi";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import "./creator-chat.css";
import "./assistant-wizard.css";

function Items({ values }: { values: string[] }) {
  return <ul>{values.map((v, i) => <li key={i}>{v}</li>)}</ul>;
}

function Preview({ plan, audit }: { plan: SkillPlan; audit?: string }) {
  return <section className="ac-plan" aria-label="Skill preview">
    <h2>{plan.intent}</h2>
    <h3>What it can do</h3>
    <Items values={plan.capabilities} />
    <details>
      <summary>Examples and limits</summary>
      <Items values={plan.scenarios} />
      {plan.boundaries.length > 0 && <><h3>Out of scope</h3><Items values={plan.boundaries} /></>}
    </details>
    <details><summary>Skill instructions</summary><pre>{plan.instructions}</pre></details>
    {plan.step && <details><summary>Automated step · {plan.step.name}</summary>
      {plan.step.transform.tests.map((t, i) => <pre key={i}>{t.input} → {t.expected}</pre>)}
      <details><summary>View code</summary><pre>{JSON.stringify(plan.step.config, null, 2)}{"\n"}{plan.step.transform.code}</pre></details>
    </details>}
    {audit && <details><summary>Prompt review</summary><p>Claude’s findings and suggested edits. Ask for a revision below to incorporate feedback.</p><pre>{audit}</pre></details>}
  </section>;
}

function failure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === "skill_creator_unavailable") return "Update Leadwright to create skills. You can still choose an existing skill.";
    if (error.status === 409) return "The draft changed or this name is taken. Reload and check before continuing.";
    if (error.status === 429) return "Another request is in progress. Check again shortly.";
    if (error.status === 400 || error.status === 422) return "Check the skill, topic and reference. Refresh changed sources before retrying.";
  }
  return "We couldn’t confirm the latest draft. Check again before resending.";
}

type Props = { flight?:{ remaining:FlightRow[]; render:(chat:ReactNode, rows:FlightRow[],current:string) => ReactNode }; base?: string; back: () => void; useSkill?: (folder: string, intent: string) => void; onBusy?: (busy: boolean) => void;
  learning?: { source: CreatorLearningSource; assistantName: string; activeSkill?: string; hasLearningFocus?: boolean; labels?: Record<number,string>; assistantRevision: number; exclude?: (lines: number[]) => void; activated: () => void } };
export function CreatorChat({ flight, base, back, useSkill, learning, onBusy }: Props) {
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState("");
  const [reference, setReference] = useState("");
  const [activate, setActivate] = useState(false);
  const [resume, setResume] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [latest, setLatest] = useState<SkillDraft>();
  const read = useQuery({ queryKey: ["skill-creator", learning?.source.assistantId], queryFn: () => skillDraft({ action: "read" }),
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const change = useMutation({
    mutationFn: (q: DraftRequest) => skillDraft(q), retry: false,
    onSuccess: (data, q) => {
      setLatest(data);
      setResume(q.action === "turn" || q.action === "save");
      setDiscard(false);
      if (q.action !== "read") {
        setMessage("");
        setReference("");
        setAttach(false);
      }
      if (q.action === "save" && data.folder && data.plan) useSkill?.(data.folder, data.plan.intent);
      if (q.action === "activate" || q.action === "restore") learning?.activated();
    },
  });
  const d = latest ?? read.data;
  const busy = read.isFetching || change.isPending || writing;
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
  const error = change.error ?? (latest ? null : read.error);
  const appearance = useSharedChatAppearance();
  const turn = change.isPending && change.variables.action === "turn" ? change.variables : undefined;
  const feed = useRef<HTMLDivElement>(null);
  const [attach,setAttach] = useState(false);
  useEffect(() => {
    const el = feed.current;
    if (!el) return;
    const anchor = el.querySelector<HTMLElement>("[data-latest]");
    el.scrollTop = anchor ? Math.max(0, anchor.offsetTop - 8) : 0;
  }, [d?.revision, discard, resume, turn]);
  const hasDraft = !!d?.messages.length;
  const sourceMismatch = hasDraft && d?.source?.assistantId !== learning?.source.assistantId;
  const differentLearningSelection = !!learning && !!d?.source && !sourceMismatch &&
    (learning.source.learnings.length !== d.source.learnings.length ||
      !learning.source.learnings.every((ref) => d.source!.learnings.some((row) => row.line === ref.line && row.hash === ref.hash)));
  const mismatch = sourceMismatch || (hasDraft && !resume && ((!learning && !!base) || differentLearningSelection || (!!learning && !!d?.base !== !!base && !d?.folder)));
  const count = d?.source?.learnings.length ?? learning?.source.learnings.length ?? 0;
  const groups = count > 1 ? Math.ceil(count / 40) : 0;
  const labels = (lines: number[]) => lines.map(line => learning?.labels?.[line] ?? "Source " + line).join(", ");
  const grouping = !d?.ready && !d?.folder && groups > (d?.batches?.length ?? 0);
  const limit = (d?.messages.length ?? 0) >= 24;
  const restoring = !!d?.before && !!d?.folder && learning?.activeSkill === d.plan?.name;
  const send = () => {
    if (d && !busy && !error && message.trim()) change.mutate({ action: "turn", message: message.trim(),
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      revision: d.revision, ...(!hasDraft && base ? { base } : {}), ...(!hasDraft && learning ? { source: learning.source } : {}) });
  };
  const composing = d && !discard && !mismatch && !d.folder && !limit && !(grouping && d.batches !== undefined);
  const [activity, setActivity] = useState<string | null>(null);
  useEffect(() => {
    setActivity(null);
    if (!turn) return;
    let done = false;
    const poll = async () => {
      const status = await creatorActivity(turn.revision + 1).catch(() => null);
      if (done) return;
      setActivity(status);
      timer = window.setTimeout(poll, 4000);
    };
    let timer = window.setTimeout(poll, 1500);
    return () => { done = true; window.clearTimeout(timer); };
  }, [turn]);
  const phase = error ? "Could not verify the draft" : mismatch ? "Choose a conversation" : turn ? activity ?? "Preparing your request"
    : busy ? "Checking…" : d?.folder ? "Saved" : d?.outcome === "failed" ? "Request failed"
    : d?.outcome === "clarifying" ? "Confirm the public topic" : d?.ready ? "Draft ready for review"
    : hasDraft ? "Waiting for your reply" : "Describe your skill";
  const title = learning?.assistantName ?? (base ? "Improve skill" : "Create skill");
  const selectedCount = learning?.source.learnings.length ?? 0;
  const learningInputs = [
    selectedCount > 0 ? `${selectedCount} selected learning${selectedCount === 1 ? "" : "s"}` : "",
    learning?.hasLearningFocus ? "learning focus" : "",
  ].filter(Boolean).join(" and ");
  const opening = (learningInputs ? `I’ll use your ${learningInputs}. ` : "") + (base
    ? "What would you like to change? I’ll keep the original skill intact."
    : "What should this skill help you do? You can ask me to research public sources, too.");
  const chat = (
    <ConversationSurface testId="skill-creator" appearance={appearance}>
      <header>
        <button className="chat-icon-btn" type="button" aria-label="Back" disabled={busy} onClick={back}><ArrowLeft size={18} /></button>
        {flight ? <h2>{title}</h2> : <Dialog.Title>{title}</Dialog.Title>}
        {hasDraft && !discard && <button type="button" disabled={busy} onClick={() => setDiscard(true)}>Start over</button>}
      </header>
      <ConversationFeed scroller={feed}>
      {!hasDraft && !turn && d && <AssistantMessage plain text={opening} />}
      {!sourceMismatch && !discard && d?.messages.map((m,i) => m.role === "user"
        ? <UserMessage key={i} latest={!turn && i === d.messages.length - 2} text={m.text} />
        : <AssistantMessage key={i} text={m.text} plain />)}
      {turn && <UserMessage latest text={turn.message} />}
      <div className="creator-actions">
    {hasDraft && !sourceMismatch && d?.base && <p>Based on <strong>{d.base.split(/[\\/]/).pop()}</strong></p>}
    {mismatch && !discard && <div className="ac-save">
      <p>{sourceMismatch ? "Another skill conversation is saved. Open it from where it started, or start over to replace that draft."
        : differentLearningSelection ? "This assistant already has a draft based on a different selection. Continue that draft or start over with the learnings you just chose."
        : "This organisation already has a conversation. Continue it or start over to use the skill you selected."}</p>
      {!sourceMismatch && <button className="btn-primary" disabled={busy || !!error} onClick={() => setResume(true)}>Continue previous conversation</button>}
    </div>}
    {d && !turn && !discard && !mismatch && <>
      {d.outcome && d.ready && <p>The previous reviewed version is still available. Saving uses that version.</p>}
      {d.candidate && <div><p>{d.candidate}</p>
        <button type="button" className="btn-outline" disabled={busy || !!message.trim() || !!error}
          onClick={() => change.mutate({ action:"turn", revision:d.revision, message:"Search publicly for " + d.candidate, researchTopic:d.candidate })}>
          Search this topic publicly</button></div>}
      {d.batches?.map((batch, i) => <details key={i} open={i === d.batches!.length - 1 && !d.plan}>
        <summary>Group {i + 1} of {groups} · {batch.themes.length} themes</summary>
        {batch.themes.map(theme => <div key={theme.lines.join(",")} className="py-2">
          <strong>{theme.capability}</strong><p>{theme.guidance}</p><p>Sources · {labels(theme.lines)}</p>
          {!d.folder && !differentLearningSelection && <button type="button" className="btn-outline btn-row-level" disabled={busy}
            onClick={() => learning?.exclude?.(theme.lines)}>Exclude theme and revisit selection</button>}
        </div>)}
        {batch.exceptions && <p>Exceptions and conflicts · {batch.exceptions}</p>}
      </details>)}
      {d.coverage && <details open={!d.ready}><summary>{d.ready ? "Source coverage" : "Check source coverage"}</summary>
        {d.coverage.map((row,i) => <p key={i}><strong>{labels(row.lines)} · {row.unresolved ? "Unresolved" : d.plan?.capabilities[row.capability-1] ?? "Unverified"}</strong> {row.treatment}</p>)}
      </details>}
      {!!d.dependencies?.length && <details><summary>Preserved files</summary>
        <Items values={d.dependencies} /></details>}
      {d.before && <details><summary>Before · current instructions</summary><pre>{d.before}</pre></details>}
      {d.reference && <details><summary>Reference · {d.reference}</summary><pre>{d.referenceText}</pre></details>}
      {d.research && <section><h3>Research findings</h3><ol>{d.research.sources.map((s,i) => <li key={i}>
        <a href={s.url} rel="noreferrer" target="_blank">{i+1}. {s.title}</a><p>{s.finding}</p></li>)}</ol>
        <p>Included in the skill’s references when you save.</p></section>}
      {d.preview && <details><summary>After · exact SKILL.md</summary><pre>{d.preview}</pre></details>}
      {d.ready && d.plan && <p>Review the draft below, then save or reply with changes.</p>}
      {d.plan && <Preview plan={d.plan} audit={d.audit} />}
      {d.folder && d.plan && (learning ? <button type="button" className="btn-primary" disabled={busy || !!error}
        onClick={() => setActivate(true)}>{restoring ? "Restore previous skill" : "Check and use this skill"}</button> : <button type="button" className="btn-primary" disabled={busy || !!error}
        onClick={() => useSkill?.(d.folder!, d.plan!.intent)}>Continue to skill check</button>)}
      {!d.folder && <>
        {d.ready && d.audit && d.plan && <div className="ac-save">
          <p>Save <strong>{d.plan.name}</strong> as a reusable skill. {d.before && learning ? "The original stays intact. Activate separately. You can restore it under Its job even after clearing this chat." : learning ? "Your assistant will keep its current skill until you choose to use this one." : "You’ll check it before creating the assistant."}</p>
          <button type="button" className="btn-primary" disabled={busy || !!error || !!message.trim()}
            onClick={() => change.mutate({ action: "save", revision: d.revision })}>{learning ? "Save skill" : "Save and check skill"}</button>
        </div>}
        {grouping && <p>Review {count} learnings in {groups} groups of up to 40.</p>}
        {grouping && d.batches !== undefined ? <button type="button" className="btn-primary" disabled={busy || !!error}
          onClick={() => change.mutate({ action: "turn", revision: d.revision, message: "Continue grouping." })}>Review group {(d.batches?.length ?? 0) + 1}</button>
        : !limit ? null : <p>Conversation limit reached. Save a reviewed draft or start over.</p>}
      </>}
      {d.research && d.plan && <ReferenceAmendment key={d.revision} revision={d.revision} canAppend={!!d.research && !!d.audit && !!d.plan}
        busy={busy} setWriting={setWriting} />}

    </>}
    {discard && d && <div>
      <p>Clear this conversation and draft? Saved skills stay available.</p>
      <div className="org-actions"><button className="btn-outline" disabled={busy} onClick={() => setDiscard(false)}>Cancel</button>
        <button className="btn-outline btn-outline--danger" disabled={busy || !!error}
          onClick={() => change.mutate({ action: "discard", revision: d.revision })}>Clear conversation</button></div>
    </div>}
    {busy && !writing && <p role="status">{phase}</p>}
    {error && <div role="alert"><p>{failure(error)}</p>
      <button className="btn-outline" disabled={busy} onClick={() => change.mutate({ action: "read" })}>Check again</button></div>}
    {learning && d && !sourceMismatch && <ConfirmDialog leadwright tone="primary" open={activate}
      title={restoring ? `Restore the previous skill for ${learning.assistantName}?` : `Use this skill for ${learning.assistantName}?`} testId="learning-skill-confirm"
      text={restoring ? "Switch back to the verified original for new sessions. The newer skill stays saved." : "The new skill takes effect in new sessions. The assistant keeps its stage, access and learnings."}
      keepLabel="Cancel" confirmLabel={restoring ? "Restore skill" : "Use skill"} onKeep={() => setActivate(false)}
      onConfirm={() => { setActivate(false); change.mutate({ action: restoring ? "restore" : "activate", revision: d.revision, assistantRevision: learning.assistantRevision }); }} />}
      </div></ConversationFeed>
      {composing && <ConversationDock>
        {attach && <div className="creator-actions">
          <label>Include a skill reference
            <input value={reference} disabled={busy} maxLength={160} placeholder="my-skill/references/guide.md"
              onChange={e => setReference(e.target.value)} />
          </label>
          <p>Only the named reference is shared for drafting. It stays out of searches.</p>
          {!d.research && <ReferenceAmendment revision={d.revision} canAppend={false} busy={busy} setWriting={setWriting} />}
        </div>}
        <ConversationComposer fieldId="creator-composer" text={turn ? "" : message} setText={setMessage} maxLength={1800}
          canSend={!error && !busy && !!message.trim()} sending={busy} disabled={busy} onSend={send}
          actions={<button className="chat-icon-btn" aria-label="References" aria-expanded={attach}
            type="button" onClick={() => setAttach(v => !v)} disabled={busy}><Plus size={16} /></button>} />
      </ConversationDock>}
    </ConversationSurface>
  );
  if (flight) {
    const draft = mismatch || error ? undefined : d;
    const goal = draft?.plan?.intent ?? draft?.messages.find(m => m.role === "user")?.text;
    const latest = turn?.message ?? draft?.messages.filter(m => m.role === "user").at(-1)?.text;
    const row = (key:string, value?:string) => ({ key, value:value ?? "", answered:!!value, why:"" });
    const rows = [
      row("Current step",phase), row(draft?.plan ? (turn ? "Previous goal" : "Goal") : "Starting request",goal ?? (!hasDraft ? latest : undefined)),
      ...(latest && latest !== goal && hasDraft ? [row("Latest request",latest)] : []),
      row(turn && draft?.plan ? "Previous capabilities" : "Capabilities",draft?.plan?.capabilities.join(" · ")),
      row(turn && draft?.plan ? "Previous skill" : "Skill",draft?.plan?.name), ...flight.remaining,
    ];
    return flight.render(chat,rows,phase);
  }
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy && !activate) back(); }}>
    <Dialog.Portal><Dialog.Content className="creator-surface" aria-describedby={undefined} onPointerDownOutside={e => e.preventDefault()}>
      {chat}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
