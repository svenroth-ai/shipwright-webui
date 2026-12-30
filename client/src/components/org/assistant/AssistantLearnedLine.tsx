/*
 * AssistantLearnedLine — one line of "What it learned" with Edit and Remove
 * (assistant-sessions WU 14C, AS-11). The line is Leadwright's: Edit sends the
 * new WORDS only (Leadwright keeps date, tags and pointer and checks the
 * finished line), Remove names the line by its number and hash. Both go
 * through the operator routes of `learningsApi.ts`; this component only asks,
 * `AssistantLearned` runs the mutations and shows their outcome.
 *
 * A line Leadwright does not read as a learnings line (`valid === false`) is
 * shown muted as "not read": it cannot be edited (Leadwright says "remove it
 * instead"), only removed. A removal asks once more, in the line, before it
 * is sent. While any change runs, or the list is being read again (its hashes
 * may be stale), every button is off. The editor stays open until the change
 * succeeds (then `savedNonce` closes it, and a new hash remounts the line, see the
 * list's key), so an edit refused for a reason other than a conflict keeps what the
 * operator typed; a conflict replaces the line with the current one.
 */

import { ChevronRight, Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { readWidthClass } from "../../../lib/widthClass";
import { EditDialogFrame } from "./AssistantEditDialog";
import type { LearningLineView } from "../../../lib/learningsApi";

/**
 * The words of a learnings line: `- YYYY-MM-DD[ [tags]]: <words> → <pointer>`. A mirror of Leadwright's
 * `lib/learnings-format.ts` LINE_RE; Leadwright re-validates every edit, so a drift costs a refusal, never a bad line.
 */
const LINE_WORDS_RE = /^- (?<date>\d{4}-\d{2}-\d{2})(?: (?<tags>\[[^\]\n]*\]))?: (?<words>.+) → (?<pointer>\S.*)$/;

export function learningLineWords(text: string): string | null {
  return LINE_WORDS_RE.exec(text)?.groups?.words ?? null;
}

export function isConfirmedPersonalLearning(line: LearningLineView): boolean {
  const fields = line.valid && !line.archivedBy ? LINE_WORDS_RE.exec(line.text)?.groups : undefined;
  const tags = fields?.tags?.slice(1, -1).split(/ +/) ?? [];
  return tags.includes("source=operator") && tags.includes("scope=lead") &&
    /^decision_log\.md (?:ADR-\d+|D[0-9A-F]{32}) \(learning\.[a-z0-9-]+\)$/.test(fields?.pointer ?? "");
}

export function LearningSource({ line }: { line: LearningLineView }) {
  const parsed = LINE_WORDS_RE.exec(line.text)?.groups;
  const tags = parsed?.tags?.slice(1, -1).split(/ +/) ?? [];
  const descriptions = [
    tags.includes("source=operator") ? "Confirmed by you" : undefined,
    tags.includes("pinned") ? "Pinned" : undefined,
    tags.find(tag => /^importance=[1-5]$/.test(tag))?.replace("importance=", "Priority ")?.concat("/5"),
    tags.includes("scope=all") ? "All assistants" : undefined,
  ].filter(Boolean);
  return <details className="assistant-source">
    <summary><ChevronRight size={14} aria-hidden="true" /> Source details</summary>
    {parsed && <p className="org-meta"><time dateTime={parsed.date}>{parsed.date}</time>{descriptions.length > 0 && <> · {descriptions.join(" · ")}</>}</p>}
    <p className="mt-2 whitespace-pre-wrap font-mono text-[12px] [overflow-wrap:anywhere]">{line.text}</p>
  </details>;
}

export interface LearnedLineProps {
  improvement?: import("react").ReactNode;
  line: LearningLineView;
  /** Another change runs or the list is being read again. */
  disabled: boolean;
  /** This line's own change is running (its buttons say so). */
  pending: boolean;
  error?: { text?: string; message: string };
  onEdit: (line: LearningLineView, text: string) => void;
  onRemove: (line: LearningLineView) => void;
  /** Counts successful saves of THIS line: the editor closes when it changes, also when Leadwright kept the same hash. */
  savedNonce: number;
}

export function AssistantLearnedLine({ line, disabled, pending, error, onEdit, onRemove, savedNonce, improvement }: LearnedLineProps) {
  const parsed = line.valid ? LINE_WORDS_RE.exec(line.text)?.groups : undefined;
  const words = parsed?.words ?? null;
  // Choose once per edit so rotating the phone keeps both the draft and the caret.
  const [mode, setMode] = useState<"view" | "edit" | "sheet" | "remove">("view");
  const [draft, setDraft] = useState(words ?? "");
  const inline = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode === "edit") inline.current?.scrollIntoView?.({ block: "center" });
  }, [mode]);
  useEffect(() => {
    if (savedNonce > 0) setMode("view");
  }, [savedNonce]);
  const n = line.line;
  const shown = line.text.replace(/^- /, "");
  const muted = line.folded || !line.valid;
  const btn = "ax-btn2";

  // Keep pasted line breaks in the draft. Leadwright stores one record per line.
  const text = draft.split(/[\r\n\u2028\u2029]+/u).map(part => part.trim()).filter(Boolean).join(" ");
  const editing = mode === "edit" || mode === "sheet";
  const cancel = () => setMode("view");
  const field = editing && <>
    <label className="font-semibold" htmlFor={`assistant-learned-edit-${n}`}>Learning</label>
    <p className="org-meta" id={`learning-hint-${n}`}>The date and source stay unchanged.</p>
    <textarea
      id={`assistant-learned-edit-${n}`}
      aria-describedby={`learning-hint-${n}`}
      className="org-control learning-words"
      rows={8}
      value={draft}
      readOnly={pending}
      onChange={(e) => setDraft(e.target.value)}
      data-testid={`assistant-learned-edit-input-${n}`}
    />
    {mode === "sheet" && error?.text === text && <p role="alert">{error.message}</p>}
  </>;
  const actions = editing && <>
    <button type="button" className="btn-outline btn-row-level" disabled={pending} onClick={cancel}
      data-testid={`assistant-learned-cancel-${n}`}>Cancel</button>
    <button type="button" className="btn-primary"
      disabled={disabled || text === "" || text === words}
      onClick={() => onEdit(line, text)}
      data-testid={`assistant-learned-save-${n}`}>
      {pending ? "Saving…" : "Save"}
    </button>
  </>;

  return (
    <li className={muted ? "assistant-line org-muted" : "assistant-line"} data-testid={`assistant-learned-line-${n}`} data-folded={line.folded ? "true" : "false"} data-valid={line.valid ? "true" : "false"}>
      {mode === "sheet" && (
        <EditDialogFrame title="Edit learning" testId="learning-editor" fit fullSheet
          onClose={() => { if (!pending) cancel(); }} footer={actions}>
          {field}
        </EditDialogFrame>
      )}
      {mode === "edit" ? (
        <div ref={inline} className="flex min-w-0 flex-col gap-2">
          {field}
          <div className="org-actions">{actions}</div>
        </div>
      ) : (
        <div className="assistant-learning-row">
          <div className="assistant-learning-copy min-w-0 [overflow-wrap:anywhere]">
            <p className="org-meta">
              {parsed && <><time dateTime={parsed.date}>{parsed.date}</time> · </>}
              {!line.valid ? <span data-testid={`assistant-learned-unread-${n}`}>Not read</span> : line.folded
                ? <span data-testid={`assistant-learned-folded-${n}`}>Reviewed</span> : <span>Awaiting review</span>}
            </p>
            <p>{parsed ? parsed.words : shown}</p>
          </div>
          <div className="assistant-learning-controls">
            {parsed && <LearningSource line={line} />}
            {mode === "remove" ? (
              <span className="org-actions text-sm" role="group" aria-label={`Remove line ${n}`}>
                <span>Remove this line?</span>
                <button type="button" className={btn} disabled={disabled} onClick={() => { onRemove(line); setMode("view"); }} data-testid={`assistant-learned-remove-confirm-${n}`}>
                  Remove
                </button>
                <button type="button" className={btn} onClick={() => setMode("view")} data-testid={`assistant-learned-remove-cancel-${n}`}>
                  Keep
                </button>
              </span>
            ) : (
              <span className="org-actions">
                {words !== null && (
                  <button type="button" className={btn} disabled={disabled} onClick={() => { setDraft(words); setMode(readWidthClass() === "compact" ? "sheet" : "edit"); }} data-testid={`assistant-learned-edit-${n}`}>
                    <Pencil size={14} aria-hidden="true" /> Edit
                  </button>
                )}
                <button type="button" className={btn} disabled={disabled} aria-busy={pending || undefined} onClick={() => setMode("remove")} data-testid={`assistant-learned-remove-${n}`}>
                  {pending ? "Working…" : "Remove"}
                </button>
              </span>
            )}
          </div>
          {mode === "view" && improvement}
        </div>
      )}
    </li>
  );
}
