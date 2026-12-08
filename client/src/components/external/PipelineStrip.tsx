/*
 * PipelineStrip — the project's pipeline run as one line with the button for its
 * next step (FR-01.38). Opening it shows the full run card, which keeps every
 * action. Whether it is open is remembered per run.
 */
import type { ReactNode } from "react";
import { Layers } from "lucide-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";

import { formatRunLabel, type PhaseTask, type RunConfigV2 } from "../../lib/run-config-v2";
import type { Project } from "../../types";
import { derivePhaseProgress } from "../../lib/pipelineProgress";
import { LaneStrip, type StripSegment } from "../common/LaneStrip";
import { PipelineStripAction } from "./PipelineStripAction";
import { RunStatusBadge } from "./SingleSessionRunCard";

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
  project,
  ready,
  atDesignGate = false,
  children,
}: {
  config: RunConfigV2;
  project: Project;
  /** The first phase the server reports as ready to launch. */
  ready?: PhaseTask;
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
      icon={<Layers size={16} />}
      state={<RunStatusBadge status={config.status} />}
      progress={`${progress.donePhases} of ${progress.totalPhases}`}
      segments={pipelineSegments(config)}
      action={
        <PipelineStripAction
          project={project}
          config={config}
          ready={ready}
          atDesignGate={atDesignGate}
          onReview={() => setCollapsed(false)}
        />
      }
    >
      {children}
    </LaneStrip>
  );
}
