/*
 * PhaseRowState — a pipeline phase as one bordered row (FR-01.38): the state
 * icon and word the campaign steps use, shared by both pipeline cards.
 */
import { CheckCircle2, Circle, Loader2, Play, XCircle } from "lucide-react";

import type { PhaseTask, PhaseTaskStatus } from "../../lib/run-config-v2";

const WORD: Record<PhaseTaskStatus, string> = {
  backlog: "Pending",
  awaiting_launch: "Ready",
  in_progress: "Running",
  done: "Done",
  failed: "Failed",
  skipped: "Skipped",
};

/** The one launch wording for a phase, on the closed line and in the card. */
export const launchPhaseLabel = (pt: PhaseTask) => `Launch ${pt.phase}${pt.splitId ? ` / ${pt.splitId}` : ""}`;

export function PhaseStateIcon({ status }: { status: PhaseTaskStatus }) {
  const label = status.replace(/_/g, " ");
  if (status === "done" || status === "skipped")
    return <CheckCircle2 size={14} aria-label={label} className={"shrink-0 " + (status === "done" ? "text-[var(--color-success-text,#16a34a)]" : "")} />;
  if (status === "in_progress")
    return <Loader2 size={14} aria-label={label} className="shrink-0 animate-spin text-[var(--color-warning-text,#b45309)]" />;
  if (status === "awaiting_launch") return <Play size={14} aria-label={label} className="shrink-0 text-[var(--ink)]" />;
  if (status === "failed") return <XCircle size={14} aria-label={label} className="shrink-0 text-[var(--color-error,#dc2626)]" />;
  return <Circle size={14} aria-label={label} className="shrink-0" />;
}

export function PhaseName({ task }: { task: PhaseTask }) {
  return (
    <span className="min-w-0 truncate font-medium text-[var(--ink)]">
      {task.phase}
      {task.splitId ? <span className="text-[var(--color-muted)]"> / {task.splitId}</span> : null}
    </span>
  );
}

export function PhaseWord({ status }: { status: PhaseTaskStatus }) {
  return (
    <span className={"shrink-0 whitespace-nowrap " + (status === "failed" ? "text-[var(--color-error,#dc2626)]" : "")}>
      {WORD[status]}
    </span>
  );
}
