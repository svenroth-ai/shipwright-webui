/*
 * TaskCardPhaseBadge — the phase pill on a board card.
 * Extracted verbatim from TaskCard.tsx (iterate-2026-12-02-board-task-state-
 * search-triage-perf) so the grandfathered card has room for the task-state
 * badge + tag chips without its LOC rising.
 *
 * Phase: prefer server task.phase (ADR-056); legacy tasks fall back to
 * title-keyword derivation. Policy shared with TaskDetailHeader via
 * resolveTaskPhase.
 */
import { Layers } from "lucide-react";

import type { ExternalTask } from "../../lib/externalApi";
import { isReadOnlyTask } from "../../lib/swBoard";
import { resolveTaskPhase } from "../../lib/phaseStyle";

export function TaskCardPhaseBadge({ task, testId, empty = null }: { task: ExternalTask; testId?: string; empty?: React.ReactNode }) {
  // A 2.0 change card has no phase; its name must not be read as one.
  const resolved = isReadOnlyTask(task) ? null : resolveTaskPhase(task);
  if (!resolved) return empty;
  return (
    <span
      className="sw-phase-chip inline-flex h-6 min-w-0 max-w-full shrink-0 items-center gap-1 rounded-full border border-[var(--info-line)] bg-info-tint px-2 font-sans text-[13px] font-medium text-info"
      data-testid={testId ?? `task-card-phase-${task.taskId}`}
      data-phase={resolved.id}
      data-phase-source={resolved.source}
      title={`Phase: ${resolved.label}`}
    >
      <Layers size={13} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{resolved.label}</span>
    </span>
  );
}
