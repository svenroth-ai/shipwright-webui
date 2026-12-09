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
import { getPhaseStyle, resolveTaskPhase } from "../../lib/phaseStyle";

export function TaskCardPhaseBadge({ task }: { task: ExternalTask }) {
  const resolved = resolveTaskPhase(task);
  if (!resolved) return null;
  const style = getPhaseStyle(resolved.id);
  const phaseSource =
    task.phase && task.phaseLabel
      ? "task"
      : task.actionId === "new-iterate"
        ? "action-default"
        : "title-fallback";
  return (
    <span
      className={`sw-phase-chip inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-medium ${style.cls}`}
      data-testid={`task-card-phase-${task.taskId}`}
      data-phase={resolved.id}
      data-phase-source={phaseSource}
      title={`Phase: ${resolved.label}`}
    >
      <span className={`sw-phase-dot inline-block h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      <Layers size={13} className="sw-phase-ic hidden" aria-hidden="true" />
      {resolved.label}
    </span>
  );
}
