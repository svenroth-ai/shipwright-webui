/*
 * taskCardState — the board card's state-visual helpers, extracted from
 * TaskCard.tsx (FR-01.61, A17) so the grandfathered card can mount the
 * <LaunchFailureNotice> without its LOC rising (AC8).
 *
 * Pure presentation: the muted state pill, its tone, and the per-state icon +
 * icon class. No behaviour — moved verbatim.
 */

import { AlertTriangle, CheckCircle2, Circle, Loader, PauseCircle, Zap } from "lucide-react";

import type { ExternalTaskState } from "../../lib/externalApi";
import { StateBadge } from "./TaskDetailHeader/StateBadge";

/** The session badge is separate from the user-owned task state. */
export function StatePill({ state }: { state: ExternalTaskState }) {
  return <StateBadge state={state} testId="session-state" animate={false} />;
}

export function stateIcon(state: ExternalTaskState) {
  switch (state) {
    case "draft":
      return Circle;
    case "awaiting_external_start":
      return Loader;
    case "active":
      return Zap;
    case "idle":
      return PauseCircle;
    case "jsonl_missing":
    case "launch_failed":
      return AlertTriangle;
    case "done":
      return CheckCircle2;
  }
}

export function iconClass(state: ExternalTaskState): string {
  switch (state) {
    case "active":
      return "text-[var(--color-success)]";
    case "idle":
      return "text-[var(--color-muted)]";
    case "awaiting_external_start":
      return "text-[var(--color-warning)]";
    case "jsonl_missing":
    case "launch_failed":
      return "text-[var(--color-error)]";
    case "done":
      return "text-[var(--color-success)]";
    case "draft":
    default:
      return "text-[var(--color-muted)]";
  }
}
