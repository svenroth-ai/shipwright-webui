/*
 * PipelineStrip — the project's pipeline run as one line (FR-01.38). Opening it
 * shows the full run card, which keeps every action. Whether it is open is
 * remembered per run.
 */
import type { ReactNode } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";

import { formatRunLabel, type RunConfigV2 } from "../../lib/run-config-v2";
import { derivePhaseProgress } from "../../lib/pipelineProgress";
import { LaneStrip, type StripSegment } from "../common/LaneStrip";
import { RunStatusBadge } from "./SingleSessionRunCard";

/** The phase that is running, else the one waiting to be launched. */
export function pipelineNextStep(config: RunConfigV2): string {
  const running = config.phase_tasks.find((t) => t.status === "in_progress");
  if (running) return `Now: ${running.phase}`;
  const waiting = config.phase_tasks.find((t) => t.status === "awaiting_launch");
  return waiting ? `Next: ${waiting.phase}` : "";
}

/** One segment per phase; "done" matches the count beside it. */
export function pipelineSegments(config: RunConfigV2): StripSegment[] {
  const { donePhases } = derivePhaseProgress(config);
  return config.pipeline.map((phase, i) => {
    if (i < donePhases) return "done";
    const statuses = config.phase_tasks.filter((t) => t.phase === phase).map((t) => t.status);
    if (statuses.includes("failed")) return "failed";
    if (statuses.includes("in_progress")) return "running";
    return statuses.includes("awaiting_launch") ? "ready" : "todo";
  });
}

export function PipelineStrip({
  config,
  atDesignGate = false,
  children,
}: {
  config: RunConfigV2;
  /** The run waits for the mockup review; the closed line has to say so. */
  atDesignGate?: boolean;
  children: ReactNode;
}) {
  const progress = derivePhaseProgress(config);
  const [collapsed, setCollapsed] = useLocalStorage<boolean>(`webui:pipeline-card-collapsed:${config.runId}`, true);
  return (
    <LaneStrip
      open={collapsed === false}
      onOpenChange={(open) => setCollapsed(!open)}
      testId={`pipeline-strip-${config.runId}`}
      name={formatRunLabel(config.runId)}
      state={<RunStatusBadge status={config.status} />}
      progress={`${progress.donePhases} of ${progress.totalPhases}`}
      segments={pipelineSegments(config)}
      next={atDesignGate ? "Review mockups" : pipelineNextStep(config)}
    >
      {children}
    </LaneStrip>
  );
}
