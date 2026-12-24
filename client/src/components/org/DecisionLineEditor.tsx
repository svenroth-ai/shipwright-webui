/*
 * DecisionLineEditor — the operator rewrites the proposed line before countersigning
 * (campaign shadow-proposals-webui, W4). Only this line goes to the decisions log; the
 * original wording is not kept and quotes are never copied. Plain text only.
 */
import { useEffect, useRef } from "react";

import { normalizeLine } from "../../lib/orgProposedGrammar";
import { parseLearningLabel } from "../../lib/orgLearningLabel";
import { LearningLabelView } from "./LearningLabelView";

export function DecisionLineEditor({
  rowKey,
  value,
  original,
  disabled,
  learning = false,
  compactLearning = false,
  onChange,
  onSave,
  onApprove,
  onCancel,
}: {
  rowKey: string;
  value: string;
  /** The line as the lead proposed it, for "Use the original". */
  original: string;
  disabled: boolean;
  /** A learning proposal: the label is read back live, as leadwright will read the logged line. */
  learning?: boolean;
  compactLearning?: boolean;
  onChange: (next: string) => void;
  onSave: () => void;
  onApprove: () => void;
  onCancel: () => void;
}) {
  const originalLabel = learning ? parseLearningLabel(normalizeLine(original)) : undefined;
  const validLearning = originalLabel?.ok;
  const rawPrefix = validLearning && originalLabel.labelled ? /^learning\s+\([^()]*\):\s+/i.exec(original)?.[0] : undefined;
  const canonicalPrefix = validLearning && originalLabel.labelled
    ? /^learning \([^()]*\): /i.exec(normalizeLine(original))?.[0] : undefined;
  const prefix = rawPrefix ?? canonicalPrefix ?? "";
  const shownOriginal = rawPrefix ? original.slice(rawPrefix.length) : canonicalPrefix && originalLabel?.ok ? originalLabel.label.rule : original;
  const shownValue = value === original ? shownOriginal : prefix && value.startsWith(prefix) ? value.slice(prefix.length) : value;
  const label = !learning ? "Line for the decisions log" : validLearning ? "What should the assistant learn?" : "Repair the learning format";
  const reserved = validLearning && !prefix && /^learning \(/i.test(normalizeLine(shownValue));
  const canSave = !disabled && !reserved && normalizeLine(shownValue) !== "";
  function changeWords(words: string) {
    onChange(words === shownOriginal ? original : prefix + words);
  }

  const id = `org-proposed-edit-${rowKey.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const hintId = `${id}-hint`;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []); // opening the editor moves focus into it
  return (
    <div className="decision-wording-editor grid min-w-0 gap-3" data-testid={`org-decisions-proposed-editor-${rowKey}`}>
      <label htmlFor={id} className="text-base font-semibold">
        {label}
      </label>
      <textarea
        ref={field}
        id={id}
        value={shownValue}
        rows={4}
        maxLength={Math.max(0, 2000 - prefix.length)}
        disabled={disabled}
        aria-describedby={hintId}
        onChange={(e) => changeWords(e.target.value)}
        data-testid={`org-decisions-proposed-edit-input-${rowKey}`}
        className="org-control"
      />
      <p id={hintId} className="text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }}>
        Write in your own words. Save draft keeps your edits until you reload or close this tab. Save and approve logs your wording.
      </p>
      {reserved && <p role="alert" className="org-meta">Enter the learning in your own words. The scope is shown separately.</p>}
      {learning && (
        <div className="flex flex-col gap-0.5">
          {!compactLearning && <span className="org-meta">Learning scope and priority</span>}
          <LearningLabelView compactMeta={compactLearning} line={validLearning ? original : value} testId={`org-decisions-proposed-edit-learning-${rowKey}`} showRule={false} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!canSave} className="btn-primary" onClick={onApprove}>Save and approve</button>
        <button type="button" disabled={!canSave} className="btn-outline btn-row-level" onClick={onSave}>Save draft</button>
        <button type="button" disabled={disabled} className="btn-outline btn-row-level" onClick={onCancel}>Cancel</button>
        <button type="button" disabled={disabled || value === original} onClick={() => onChange(original)} className="btn-outline btn-row-level" data-testid={`org-decisions-proposed-edit-reset-${rowKey}`}>
          Use original wording
        </button>
      </div>
    </div>
  );
}
