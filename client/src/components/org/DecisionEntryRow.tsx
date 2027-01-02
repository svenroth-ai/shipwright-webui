/*
 * DecisionEntryRow — one `decisions-proposed.md` entry row, split out of
 * `OrgDecisionsProposedModal.tsx` to stay under the 300-line convention.
 */
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, listAssistantChats } from "../../lib/assistantChatApi";
import { parseLearningLabel } from "../../lib/orgLearningLabel";
import { normalizeLine } from "../../lib/orgProposedGrammar";
import { Folder, AlertCircle, CheckCircle2 } from "lucide-react";

import type { ProposedDecisionEntry } from "../../lib/orgDecisionsApi";
import { buildEntryView } from "../../lib/orgProposedView";
import { pluginReviewOf } from "../../lib/orgPluginReview";
import { blockDigest } from "../../lib/orgBlockDigest";
import { duplicateMessage } from "./decisionMessages";
import { DecisionEntryDetail, isLearningEntry } from "./DecisionEntryDetail";
import { LearningLabelView } from "./LearningLabelView";
import { DecisionLineEditor } from "./DecisionLineEditor";
import { useDecisionDraft } from "./decisionDrafts";
import { DecisionRejectControl } from "./DecisionRejectControl";

export type EntryStatus =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "done"; alreadyCountersigned: boolean; adr: string; edited?: boolean; loggedLineDiffers?: boolean; approvedLine?: string }
  | { kind: "rejected"; alreadyRejected: boolean }
  | { kind: "blocked"; message: string }
  | { kind: "duplicate"; count: number; loggedAdr?: string }
  | { kind: "resolved-elsewhere" }
  | { kind: "error"; message: string };

export function DecisionEntryRow({
  rowKey,
  entry,
  status,
  onCountersign,
  onReject,
  isRepeat,
  appeared = false,
  compactLearning = false,
  profileReview = false,
  hidden = false,
}: {
  /** Caller's per-row identity key — (timestamp, lead, ordinal among rows sharing that pair; see decisionEntryKeys.ts), so two
   *  entries sharing (timestamp, leadId) (409 duplicate_proposal_identity)
   *  still get independently addressable data-testids. Never derive a
   *  testid from `entry.timestamp`/`entry.leadId` alone in this component. */
  rowKey: string;
  entry: ProposedDecisionEntry;
  status: EntryStatus;
  /** `line` is the line the operator SAW (edited or not), so only seen text is logged; absent for an entry without a line.
   *  `note`: the operator's optional note, logged as its own item below the line. */
  onCountersign: (line?: string, note?: string) => void;
  onReject: (reason: string) => void;
  /** The lead proposed a decision key the operator already rejected. */
  isRepeat: boolean;
  /** The row showed up after the window was opened (a new or rewritten proposal): acknowledge it before deciding. */
  appeared?: boolean;
  compactLearning?: boolean;
  profileReview?: boolean;
  hidden?: boolean;
}) {
  const { draft, setDraft, pending: requestPending } = useDecisionDraft(entry);
  const pending = requestPending || status.kind === "pending";
  const settled = status.kind === "done";
  const view = buildEntryView(entry.block, entry.evidence);
  const original = view.proposedLine;
  const review = pluginReviewOf(entry, view);
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const digest = useMemo(() => blockDigest(entry.block), [entry.block]);
  const [seenDigest, setSeenDigest] = useState<string | null>(appeared ? null : digest);
  const staleDraft = !settled && !!draft && draft.digest !== digest;
  const changed = !settled && digest !== seenDigest;
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const hasLine = original !== null && !settled && review === null;
  const locked = changed || staleDraft;
  const showEditor = hasLine && editing && !locked;
  const typed = draft?.text ?? original ?? "";
  const dirty = !!draft && draft.text !== (draft.saved ?? original);
  const saved = hasLine && !locked ? draft?.saved : undefined;
  const learningReview=(profileReview||compactLearning)&&isLearningEntry(entry.block);
  const recordText = review ? (pending ? "Recording review request…" : "Record review request")
    : (pending ? (learningReview?"Accepting…":"Approving…") : saved !== undefined ? learningReview ? "Accept edited" : "Approve edited text" : learningReview ? "Accept" : "Approve");
  const readyNote = !review && noteOpen && note.trim() !== "" ? note : undefined;
  const labelId = `org-proposed-label-${rowKey.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const learning = isLearningEntry(entry.block);
  const [confirmingReject, setConfirmingReject] = useState(false);
  const rejectingLearning = learning && confirmingReject;
  const Note = learning ? "textarea" : "input";
  const selectedLabel = (profileReview || compactLearning) && learning && original ? parseLearningLabel(normalizeLine(saved ?? original)) : null;
  const destination = selectedLabel?.ok ? selectedLabel.label : undefined;
  const contexts = useQuery({
    queryKey: [...assistantChatKey, "learning-contexts", entry.leadId],
    queryFn: () => listAssistantChats(),
    enabled: !!destination?.context,
    retry: false,
  });
  const matchingContext = destination?.context && contexts.data?.contexts.find(context =>
    context.contextId === destination.context?.contextId && context.revision === destination.context.revision &&
    context.assistantIds.includes(entry.leadId));
  const destinationName = destination?.scope === "all" ? "Shared profile" : destination?.scope === "lead"
    ? "This assistant's skill" : matchingContext?.name ?? "Selected context (check in Edit)";
  function closeEditor() {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  }
  function save(approve: boolean) {
    if (!showEditor || pending || typed.trim() === "") return;
    setDraft(typed === original ? undefined : { digest, text: typed, saved: typed });
    closeEditor();
    if (approve) onCountersign(typed, readyNote);
  }
  function cancel() {
    if (pending) return;
    setDraft(draft?.saved === undefined ? undefined : { digest, text: draft.saved, saved: draft.saved });
    closeEditor();
  }
  const destinationChoice = (profileReview || compactLearning) && destination && !rejectingLearning && !showEditor && !settled ? <button type="button" className="profile-learning-destination studio-destination" aria-label={`Change learning destination: ${destinationName}`} disabled={pending || locked} onClick={()=>setEditing(true)}>
    <Folder size={16} aria-hidden="true"/><span><small>Destination</small><strong>{destinationName}</strong></span><span className="text-sm font-semibold">Change</span>
  </button> : undefined;
  const noteButton = !rejectingLearning && !settled && !review ? <button
    type="button"
    data-testid={`org-decisions-proposed-note-${rowKey}`}
    disabled={pending || locked}
    aria-expanded={noteOpen}
    onClick={() => setNoteOpen(on => !on)}
    className={profileReview || compactLearning ? "studio-note-action" : "btn-outline btn-row-level"}
  >{noteOpen ? "Hide note" : "Add note"}</button> : undefined;
  const detail = <DecisionEntryDetail
    rowKey={rowKey}
    entry={entry}
    labelId={labelId}
    compactLearning={compactLearning}
    profileReview={profileReview}
    destinationSlot={destinationChoice}
    secondaryAction={profileReview || compactLearning ? noteButton : undefined}
    showOriginal={!settled && !pending && !locked}
    lineSlot={showEditor ? <DecisionLineEditor rowKey={rowKey} leadId={entry.leadId} value={typed} original={original ?? ""} disabled={pending} learning={learning} compactLearning={compactLearning} profileReview={profileReview}
      onChange={(text) => setDraft(text === original && draft?.saved === undefined
        ? undefined : { digest, text, saved: draft?.saved })}
      onSave={() => save(false)} onApprove={() => save(true)} onCancel={cancel} />
      : saved !== undefined ? <div className="grid gap-1" data-testid={`org-decisions-proposed-saved-${rowKey}`}>
        <p role="status" className="org-meta">Saved draft · awaiting approval</p>
        {learning ? <LearningLabelView ruleFirst compactMeta={compactLearning} hideMeta={profileReview || compactLearning} line={saved} testId={`org-decisions-proposed-learning-${rowKey}`} />
          : <p className="decision-proposal-text whitespace-pre-wrap [overflow-wrap:anywhere]">{saved}</p>}
        <details><summary className="btn-outline btn-row-level cursor-pointer">Original proposal</summary>
          <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{original}</p></details>
      </div> : status.kind === "done" && status.approvedLine !== undefined
        ? <p className="decision-proposal-text whitespace-pre-wrap [overflow-wrap:anywhere]">{status.approvedLine}</p>
        : undefined}
  />;

  return (
    <li
      hidden={hidden}
      tabIndex={profileReview?-1:undefined}
      className="rounded-[8px] border border-[var(--color-border,#e0dbd4)] p-4 sm:p-5 text-[12px]"
      data-testid={`org-decisions-proposed-entry-${rowKey}`}
      aria-label={`Proposal from ${entry.leadId} at ${entry.timestamp}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span id={labelId} className={profileReview || compactLearning ? "sr-only" : "org-meta mr-auto [overflow-wrap:anywhere]"}>
          <span className="sr-only">Proposal from </span>
          {entry.leadId}<span className="sr-only"> at {entry.timestamp}</span>
        </span>
        {isRepeat && !settled && (
          <span
            className="rounded-[6px] bg-[var(--color-muted-bg,#ede8e1)] px-1.5 py-0.5 text-[12px]"
            data-testid={`org-decisions-proposed-repeat-${rowKey}`}
          >
            Repeat of a rejected proposal
          </span>
        )}
      </div>
      {detail}
      {!settled && <div className={`mt-3 flex flex-wrap items-start gap-2 ${profileReview ? "studio-learning-actions" : ""} ${hasLine && !showEditor ? `max-[479px]:grid ${compactLearning?"max-[479px]:grid-cols-3":"max-[479px]:grid-cols-2"} max-[479px]:[&>button]:min-w-0! max-[479px]:[&>button]:whitespace-normal!` : ""}`}>
        {!rejectingLearning && !showEditor && (
          <button
            type="button"
            data-testid={`org-decisions-proposed-countersign-${rowKey}`}
            disabled={pending || locked || (hasLine && dirty) || review?.title === null}
            aria-label={`${review ? recordText + " from" : `${recordText} proposal from`} ${entry.leadId} at ${entry.timestamp}`}
            onClick={() => onCountersign(review || original === null ? undefined : draft?.saved ?? original, readyNote)}
            className="btn-primary"
          >
            {recordText}
          </button>
        )}
        {!rejectingLearning && hasLine && !showEditor && (
          <button
            type="button"
            ref={editButton}
            data-testid={`org-decisions-proposed-edit-${rowKey}`}
            disabled={pending || locked}
            aria-label={`${dirty ? "Resume editing" : "Edit line"} of the proposal from ${entry.leadId} at ${entry.timestamp}`}
            onClick={() => setEditing(true)}
            className="btn-outline btn-row-level"
          >
            {dirty ? "Resume editing" : "Edit"}
          </button>
        )}
        {!showEditor && <DecisionRejectControl confirming={confirmingReject} setConfirming={setConfirmingReject} learning={learning} dismiss={learningReview} rowKey={rowKey} pending={pending} locked={locked || (hasLine && dirty)} onReject={onReject} sharedButtons />}
        {!profileReview && !compactLearning && noteButton}
      </div>}
      {dirty && !showEditor && !locked && !settled && <p role="status" className="org-meta mt-2">You have unsaved edits. Resume editing to save or cancel them.</p>}
      {!rejectingLearning && noteOpen && !settled && !review && (
        <label className="mt-2 block text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }}>
          Note for the decisions log (optional)
          <Note
            maxLength={600}
            value={note}
            disabled={pending || locked}
            onChange={(e) => setNote(e.target.value.replace(/[\r\n]+/g, " "))}
            data-testid={`org-decisions-proposed-note-input-${rowKey}`}
            className={learning ? "org-control learning-note mt-1" : "org-control mt-1"}
          />
        </label>
      )}
      {locked && (
        <div role="alert" className="mt-2 grid gap-2" data-testid={`org-decisions-proposed-changed-${rowKey}`}>
          <p className="m-0">The proposal is new or has changed. Review the current wording before deciding.</p>
          {staleDraft ? <>
            <details><summary className="btn-outline btn-row-level cursor-pointer">View draft for the earlier version</summary>
              <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{draft.text}</p>
            </details>
            <div><button type="button" disabled={pending} className="btn-outline btn-row-level" onClick={() => { setSeenDigest(null); setDraft(); closeEditor(); }}>
              Discard earlier draft
            </button></div>
          </> : <div><button
            type="button"
            data-testid={`org-decisions-proposed-changed-ack-${rowKey}`}
            disabled={pending}
            onClick={() => setSeenDigest(digest)}
            className="btn-outline btn-row-level"
          >
            I have read the new version
          </button></div>}
        </div>
      )}

      {status.kind === "done" && (
        <div
          className="mt-2 flex items-center gap-1 text-[12px]"
          style={{ color: "var(--color-success, #15803d)" }}
          data-testid={`org-decisions-proposed-result-${rowKey}`}
          role="status"
        >
          <CheckCircle2 size={12} aria-hidden="true" />
          {profileReview && learning && !review ? `${status.alreadyCountersigned ? "Learning already confirmed" : "Learning confirmed"}${status.loggedLineDiffers ? " with earlier wording" : status.edited ? " with your edits" : ""}. ${status.adr}.` : review ? `Review request recorded in the decisions log as ${status.adr}.` : status.alreadyCountersigned
            ? `Already countersigned as ${status.adr}${status.loggedLineDiffers ? " with an earlier wording" : ""}.`
            : `Countersigned as ${status.adr}${status.edited ? " with your edited line" : ""}.`}
        </div>
      )}
      {status.kind === "blocked" && (
        <div
          className="mt-2 flex items-center gap-1 text-[12px]"
          style={{ color: "var(--color-error, #DC2626)" }}
          data-testid={`org-decisions-proposed-result-${rowKey}`}
          role="alert"
        >
          <AlertCircle size={12} aria-hidden="true" />
          {status.message}
        </div>
      )}
      {status.kind === "duplicate" && (
        <div
          className="mt-2 flex items-center gap-1 text-[12px]"
          style={{ color: "var(--color-error, #DC2626)" }}
          data-testid={`org-decisions-proposed-result-${rowKey}`}
          role="alert"
        >
          <AlertCircle size={12} aria-hidden="true" />
          {duplicateMessage(status.count, status.loggedAdr)}
        </div>
      )}
      {status.kind === "resolved-elsewhere" && (
        <div
          className="mt-2 flex items-center gap-1 text-[12px]"
          style={{ color: "var(--color-muted, #6b7280)" }}
          data-testid={`org-decisions-proposed-result-${rowKey}`}
          role="status"
        >
          <CheckCircle2 size={12} aria-hidden="true" />
          Already resolved elsewhere.
        </div>
      )}
      {status.kind === "error" && (
        <div
          className="mt-2 flex items-center gap-1 text-[12px]"
          style={{ color: "var(--color-error, #DC2626)" }}
          data-testid={`org-decisions-proposed-result-${rowKey}`}
          role="alert"
        >
          <AlertCircle size={12} aria-hidden="true" />
          Couldn't complete: {status.message}
        </div>
      )}
    </li>
  );
}
