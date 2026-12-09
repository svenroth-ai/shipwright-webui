/*
 * PipelineCardHeader — the head of an opened pipeline, built like the campaign
 * panel's (FR-01.38): icon, run name over the phase count (and the card's
 * chips), state pill at the right. Used by both pipeline cards.
 */
import type { ReactNode } from "react";
import { Layers } from "lucide-react";

import { derivePhaseProgress } from "../../lib/pipelineProgress";
import { formatRunLabel, type RunConfigV2 } from "../../lib/run-config-v2";

export function PipelineCardHeader({
  config,
  progressTestId,
  pill,
  children,
  className = "",
}: {
  config: RunConfigV2;
  progressTestId: string;
  pill: ReactNode;
  /** Chips on the second line, after the count. */
  children?: ReactNode;
  className?: string;
}) {
  const { donePhases, totalPhases } = derivePhaseProgress(config);
  return (
    <div className={"flex items-center gap-2 " + className}>
      <Layers size={16} aria-hidden="true" className="shrink-0 text-[var(--muted)]" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] font-semibold text-[var(--ink)]">{formatRunLabel(config.runId)}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--muted)]">
          <span>
            {config.mode === "single_session" ? "Single session" : "Multi session"} ·{" "}
            <span data-testid={progressTestId}>
              {donePhases} of {totalPhases} phases done
            </span>
          </span>
          {children}
        </span>
      </div>
      {pill}
    </div>
  );
}
