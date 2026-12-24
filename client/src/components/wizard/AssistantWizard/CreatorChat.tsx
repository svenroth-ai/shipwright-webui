import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { StepDots } from "../IntentWizard/StepDots";
import { ApiError } from "../../../lib/externalApi";
import { skillDraft, type SkillDraft, type DraftRequest, type SkillPlan, type CreatorLearningSource } from "../../../lib/skillCreatorApi";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { TOTAL_STEPS } from "./assistantWizardState";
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

type Props = { base?: string; back: () => void; useSkill?: (folder: string, intent: string) => void; onBusy?: (busy: boolean) => void;
  learning?: { source: CreatorLearningSource; assistantName: string; activeSkill?: string; labels?: Record<number,string>; assistantRevision: number; exclude?: (lines: number[]) => void; activated: () => void } };
export function CreatorChat({ base, back, useSkill, learning, onBusy }: Props) {
  const [message, setMessage] = useState("");
  const [topic, setTopic] = useState("");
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
        if (q.action !== "turn" || !q.researchTopic) setMessage("");
        setTopic("");
        if (q.action !== "turn" || !q.researchTopic) setReference("");
      }
      if (q.action === "save" && data.folder && data.plan) useSkill?.(data.folder, data.plan.intent);
      if (q.action === "activate" || q.action === "restore") learning?.activated();
    },
  });
  const d = latest ?? read.data;
  const busy = read.isFetching || change.isPending;
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
  const error = change.error ?? (latest ? null : read.error);
  const last = d?.messages.at(-1);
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
  const send = (research = false) => {
    if (d && !busy && !error && (research ? topic.trim() : message.trim())) change.mutate({ action: "turn",
      message: research ? "Research: " + topic.trim() : message.trim(),
      ...(research ? { researchTopic: topic.trim() } : reference.trim() ? { reference: reference.trim() } : {}),
      revision: d.revision, ...(!hasDraft && base ? { base } : {}), ...(!hasDraft && learning ? { source: learning.source } : {}) });
  };
  return <div className={learning ? "aw-creator aw-creator--learning" : "wz-left wz-block org-card aw-creator"} data-testid="skill-creator">
    {!learning && <StepDots total={TOTAL_STEPS} current={1} />}
    <h1 className="wz-q">{sourceMismatch ? "Skill conversation" : d?.folder ? "Your skill is saved" : hasDraft ? "Your skill draft" : "What should your assistant do?"}</h1>
    {hasDraft && d && !sourceMismatch ? <details className="ac-history"><summary>Conversation so far</summary>
      {d.messages.map((m, i) => <p key={i}><strong>{m.role === "user" ? "You" : "Claude"}</strong>{m.text}</p>)}
    </details> : <p>{base ? "Describe what to change. Claude will use the selected skill as a reference and leave the original intact." :
      "Describe one job and the result you want. Claude will ask about anything unclear."}</p>}
    {hasDraft && !sourceMismatch && d?.base && <p>Based on <strong>{d.base.split(/[\\/]/).pop()}</strong></p>}
    {mismatch && !discard && <div className="ac-save">
      <p>{sourceMismatch ? "Another skill conversation is saved. Open it from where it started, or start over to replace that draft."
        : differentLearningSelection ? "This assistant already has a draft based on a different selection. Continue that draft or start over with the learnings you just chose."
        : "This organisation already has a conversation. Continue it or start over to use the skill you selected."}</p>
      {!sourceMismatch && <button className="btn-primary" disabled={busy || !!error} onClick={() => setResume(true)}>Continue previous conversation</button>}
    </div>}
    {d && !discard && !mismatch && <>
      {!d.folder && last?.role === "assistant" && <p role="status" className="ac-answer"><span className="ac-author">Claude</span>{last.text}</p>}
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
        <p>Included in references/research.md when you save.</p></section>}
      {d.preview && <details><summary>After · exact SKILL.md</summary><pre>{d.preview}</pre></details>}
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
        {!limit && <details><summary>Research and references</summary>
          <div className="grid gap-2 py-2">
            <label htmlFor="public-topic">Public research topic</label>
            <input className="org-control w-full" id="public-topic" value={topic} maxLength={180} disabled={busy}
              placeholder="Accessible reports" onChange={e => setTopic(e.target.value)} />
            <p>Only this topic goes to Claude for web search and reading public sources. Use words, numbers, spaces, commas or parentheses. Estimated cap USD 0.50 {learning ? "from the assistant budget" : "on your Claude account"}.</p>
            <button type="button" className="btn-outline" disabled={busy || !!error || !/^[\p{L}\p{N} ,()-]{3,180}$/u.test(topic.trim())}
              onClick={() => send(true)}>Research public sources</button>
            <label htmlFor="file-reference">Use a local skill reference with your next message</label>
            <input className="org-control w-full" id="file-reference" value={reference} disabled={busy} maxLength={160}
              placeholder="my-skill/references/guide.md" onChange={e => setReference(e.target.value)} />
            <p>Send this Markdown file from a configured skill to Claude for drafting only. The file stays unchanged.</p>
          </div>
        </details>}
        {grouping && <p>Review {count} learnings in {groups} groups of up to 40. Estimated grouping cap USD {(groups * 0.5).toFixed(2)} from the assistant budget, USD 0.50 per group. No automatic follow-up calls.</p>}
        {grouping && d.batches !== undefined ? <button type="button" className="btn-primary" disabled={busy || !!error}
          onClick={() => change.mutate({ action: "turn", revision: d.revision, message: "Continue grouping." })}>Review group {(d.batches?.length ?? 0) + 1}</button>
        : !limit ? <form className={d.plan ? "ac-revise" : undefined} onSubmit={e => { e.preventDefault(); send(); }}>
          <label htmlFor="ac-message">{d.plan ? "What would you change?" : last ? "Your reply" : "Your goal"}</label>
          <textarea id="ac-message" className="wz-input" rows={3} maxLength={1800} value={message} disabled={busy}
            placeholder={last ? "Reply to Claude…" : "My assistant should…"} onChange={e => setMessage(e.target.value)} />
          <p>Estimated limit per reply USD 0.50, plus USD 0.50 when Claude reviews a draft.
            {learning ? " Both use this assistant’s budget. Claude uses the learning focus and selected, confirmed learnings." : ""}</p>
          <button type="submit" className={d.ready ? "btn-outline" : "btn-primary"} disabled={busy || !!error || !message.trim()}>Send to Claude</button>
        </form> : <p>Conversation limit reached. Save a reviewed draft or start over.</p>}
      </>}
      <p className="ac-note">{hasDraft ? (d.costUsd === null ? "Last cost unknown. " : "Last turn USD " + d.costUsd.toFixed(3) + ". ") : ""}
        This conversation is saved for your organisation.</p>
    </>}
    {discard && d && <div>
      <p>Clear this conversation and draft? Saved skills stay available.</p>
      <div className="org-actions"><button className="btn-outline" disabled={busy} onClick={() => setDiscard(false)}>Cancel</button>
        <button className="btn-outline btn-outline--danger" disabled={busy || !!error}
          onClick={() => change.mutate({ action: "discard", revision: d.revision })}>Clear conversation</button></div>
    </div>}
    {busy && <p role="status">{change.variables?.action === "turn" ? "Claude is working on your skill…" : "Checking your draft…"}</p>}
    {error && <div role="alert"><p>{failure(error)}</p>
      <button className="btn-outline" disabled={busy} onClick={() => change.mutate({ action: "read" })}>Check again</button></div>}
    {learning && d && !sourceMismatch && <ConfirmDialog leadwright tone="primary" open={activate}
      title={restoring ? `Restore the previous skill for ${learning.assistantName}?` : `Use this skill for ${learning.assistantName}?`} testId="learning-skill-confirm"
      text={restoring ? "Switch back to the verified original for new sessions. The newer skill stays saved." : "The new skill takes effect in new sessions. The assistant keeps its stage, access and learnings."}
      keepLabel="Cancel" confirmLabel={restoring ? "Restore skill" : "Use skill"} onKeep={() => setActivate(false)}
      onConfirm={() => { setActivate(false); change.mutate({ action: restoring ? "restore" : "activate", revision: d.revision, assistantRevision: learning.assistantRevision }); }} />}
    <div className="ac-foot">
      <button className="btn-outline" disabled={busy} onClick={back}>Back</button>
      {hasDraft && !discard && <button className="btn-outline" disabled={busy} onClick={() => setDiscard(true)}>Start over</button>}
    </div>
  </div>;
}
