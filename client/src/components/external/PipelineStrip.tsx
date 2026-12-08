/*
 * PipelineStrip — the project's pipeline run as one line (FR-01.38). Opening it
 * shows the full run card, which keeps every action.
 */
import type { ReactNode } from "react";

import { formatRunLabel, type RunConfigV2 } from "../../lib/run-config-v2";
import { derivePhaseProgress } from "../../lib/pipelineProgress";
import { LaneStrip } from "../common/LaneStrip";
import { RunStatusBadge } from "./SingleSessionRunCard";

/** The phase that is running, else the one waiting to be launched. */
export function pipelineNextStep(config: RunConfigV2): string {
  const running = config.phase_tasks.find((t) => t.status === "in_progress");
  if (running) return `Now: ${running.phase}`;
  const waiting = config.phase_tasks.find((t) => t.status === "awaiting_launch");
  return waiting ? `Next: ${waiting.phase}` : "";
}

export function PipelineStrip({ config, children }: { config: RunConfigV2; children: ReactNode }) {
  const progress = derivePhaseProgress(config);
  return (
    <LaneStrip
      testId={`pipeline-strip-${config.runId}`}
      name={formatRunLabel(config.runId)}
      state={<RunStatusBadge status={config.status} />}
      progress={`${progress.donePhases}/${progress.totalPhases}`}
      next={pipelineNextStep(config)}
    >
      {children}
    </LaneStrip>
  );
}
