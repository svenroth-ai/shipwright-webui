/*
 * taskCardState — the board card's state-visual helpers, extracted from
 * TaskCard.tsx (FR-01.61, A17) so the grandfathered card can mount the
 * <LaunchFailureNotice> without its LOC rising (AC8).
 *
 * Pure presentation: the muted state pill, its tone, and the per-state icon +
 * icon class. No behaviour — moved verbatim.
 */

import { AlertTriangle, CheckCircle2, Circle, Loader, PauseCircle, Zap } from "lucide-react";

import { useInputMode } from "../../hooks/useWidthClass";
import type { ExternalTaskState } from "../../lib/externalApi";
import { sessionStateLabel } from "../../lib/sessionStateLabel";

/**
 * The SESSION state, verbatim — a quiet technical indicator (dot + word, no
 * filled pill) so it reads as machine liveness next to the user-owned, coloured
 * TASK-state badge (iterate-2026-12-02-board-task-state-search-triage-perf).
 */
export function StatePill({ state }: { state: ExternalTaskState }) {
  const tone = statePillTone(state);
  return (
    <span
      className="sw-session-state inline-flex items-center gap-1 text-[12px] font-medium"
      data-state={state}
      style={{ color: tone.fg }}
      title={`Session state: ${state}`}
      data-testid="session-state"
    >
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: tone.fg }} aria-hidden="true" />
      <span className="sw-session-word">{sessionStateLabel(state, useInputMode() === "touch")}</span>
    </span>
  );
}

export function statePillTone(state: ExternalTaskState): { bg: string; fg: string } {
  switch (state) {
    case "active":
      return { bg: "var(--color-warning-bg)", fg: "var(--color-warning-text)" };
    case "awaiting_external_start":
      return { bg: "var(--color-warning-bg)", fg: "var(--color-warning-text)" };
    case "idle":
      return { bg: "var(--color-muted-bg)", fg: "var(--color-muted)" };
    case "jsonl_missing":
    case "launch_failed":
      return { bg: "var(--color-error-bg)", fg: "var(--color-error)" };
    case "done":
      return { bg: "var(--color-info-bg)", fg: "#2563eb" };
    case "draft":
    default:
      return { bg: "var(--color-muted-bg)", fg: "var(--color-muted)" };
  }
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
