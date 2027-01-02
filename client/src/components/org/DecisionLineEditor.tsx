import { MenuSelect } from "../common/MenuSelect";
/*
 * DecisionLineEditor — the operator rewrites the proposed line before countersigning
 * (campaign shadow-proposals-webui, W4). Only this line goes to the decisions log; the
 * original wording is not kept and quotes are never copied. Plain text only.
 */
import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, listAssistantChats } from "../../lib/assistantChatApi";
import { useEffect, useRef } from "react";

import { normalizeLine } from "../../lib/orgProposedGrammar";
import { parseLearningLabel } from "../../lib/orgLearningLabel";
import { LearningLabelView } from "./LearningLabelView";

export function DecisionLineEditor({
  rowKey,
  leadId,
  value,
  original,
  disabled,
  learning = false,
  compactLearning = false,
  profileReview = false,
  onChange,
  onSave,
  onApprove,
  onCancel,
}: {
  rowKey: string;
  leadId?: string;
  value: string;
  /** The line as the lead proposed it, for "Use the original". */
  original: string;
  disabled: boolean;
  /** A learning proposal: the label is read back live, as leadwright will read the logged line. */
  learning?: boolean;
  compactLearning?: boolean;
  profileReview?: boolean;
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
  const selected = learning ? parseLearningLabel(normalizeLine(value)) : undefined;
  const selectedLabel = selected?.ok ? selected.label : undefined;
  const activePrefix = selected?.ok && selected.labelled ? /^learning\s+\([^()]*\):\s+/i.exec(value)?.[0] ?? prefix : prefix;
  const shownValue = value === original ? shownOriginal : activePrefix && value.startsWith(activePrefix) ? value.slice(activePrefix.length) : value;
  const contexts = useQuery({queryKey:[...assistantChatKey,"learning-contexts",leadId],queryFn:()=>listAssistantChats(),enabled:!!leadId&&learning,retry:false});
  const eligible = contexts.data?.contexts.filter(context=>context.assistantIds.includes(leadId ?? "")) ?? [];
  const destination = selectedLabel?.context ? `context ${selectedLabel.context.contextId}@${selectedLabel.context.revision}` : selectedLabel?.scope ?? "lead";
  function changeDestination(next: string) {
    if (!selectedLabel) return;
    const reach = next === "lead" ? "this lead" : next === "all" ? "all leads" : next;
    const pinned = selectedLabel.pinned ? ", pinned" : "";
    const replaces = selectedLabel.replaces && next === destination ? `, replaces ${selectedLabel.replaces}` : "";
    onChange(`Learning (${reach}, importance ${selectedLabel.importance}${pinned}${replaces}): ${shownValue}`);
  }
  const label = !learning ? "Line for the decisions log" : validLearning ? "What should the assistant learn?" : "Repair the learning format";
  const reserved = validLearning && !prefix && /^learning \(/i.test(normalizeLine(shownValue));
  const canSave = !disabled && !reserved && normalizeLine(shownValue) !== "";
  function changeWords(words: string) {
    onChange(words === shownOriginal && activePrefix === prefix ? original : activePrefix + words);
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
        rows={learning ? 8 : 4}
        maxLength={Math.max(0, 2000 - activePrefix.length)}
        disabled={disabled}
        aria-describedby={hintId}
        onChange={(e) => changeWords(e.target.value)}
        data-testid={`org-decisions-proposed-edit-input-${rowKey}`}
        className={learning ? "org-control learning-words" : "org-control"}
      />
      <p id={hintId} className="text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }}>
        Write in your own words. Save draft keeps your edits until you reload or close this tab. {learning&&compactLearning?"Save and accept":"Save and approve"} logs your wording.
      </p>
      {reserved && <p role="alert" className="org-meta">Enter the learning in your own words. The scope is shown separately.</p>}
      {learning && selectedLabel && leadId && (
        <label className="grid gap-1">
          <span className="font-semibold">Where should this learning apply?</span>
          <MenuSelect aria-label="Where should this learning apply?" className="org-control" value={destination} disabled={disabled} onChange={nextValue => changeDestination(nextValue)}>
            <option value="lead">This assistant's skill</option>
            <option value="all">Shared profile · all assistants</option>
            {eligible.map(context=><option key={context.contextId} value={`context ${context.contextId}@${context.revision}`}>{context.name} · {context.assistantIds.length} assistants</option>)}
            {destination.startsWith("context ") && !eligible.some(context=>destination===`context ${context.contextId}@${context.revision}`) && <option value={destination}>Selected context changed or unavailable</option>}
          </MenuSelect>
          <small>Choose a skill for transferable guidance, a context for product-specific guidance, or the shared profile for all assistants.</small>
        </label>
      )}
      {learning && (!(profileReview||compactLearning) || !selectedLabel) && (
        <div className="flex flex-col gap-0.5">
          {!compactLearning && <span className="org-meta">Learning scope and priority</span>}
          <LearningLabelView compactMeta={compactLearning} line={validLearning ? value : original} testId={`org-decisions-proposed-edit-learning-${rowKey}`} showRule={false} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!canSave} className="btn-primary" onClick={onApprove}>{learning&&compactLearning?"Save and accept":"Save and approve"}</button>
        <button type="button" disabled={!canSave} className="btn-outline btn-row-level" onClick={onSave}>Save draft</button>
        <button type="button" disabled={disabled} className="btn-outline btn-row-level" onClick={onCancel}>Cancel</button>
        <button type="button" disabled={disabled || value === original} onClick={() => onChange(original)} className="btn-outline btn-row-level" data-testid={`org-decisions-proposed-edit-reset-${rowKey}`}>
          Use original wording
        </button>
      </div>
    </div>
  );
}
