/*
 * The session-state pill of a list row: the word in its tone; on a phone or
 * tablet in plain words (FR-01.38).
 */
import { useInputMode } from "../../hooks/useWidthClass";
import type { ExternalTaskState } from "../../lib/externalApi";
import { sessionStateLabel } from "../../lib/sessionStateLabel";

export function StatePill({ state }: { state: ExternalTaskState }) {
  const tone = statePillTone(state);
  return (
    <span
      data-state={state}
      className="sw-session-state inline-flex items-center gap-1 rounded-[10px] px-2 py-[2px] text-[12px] font-semibold"
      style={{ background: tone.bg, color: tone.fg }}
    >
      <span className="sw-session-word">{sessionStateLabel(state, useInputMode() === "touch")}</span>
    </span>
  );
}

function statePillTone(state: ExternalTaskState): { bg: string; fg: string } {
  switch (state) {
    case "active":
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
