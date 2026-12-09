/*
 * PipelineLaneCard — the Task Board's "Pipelines" lane host (campaign
 * webui-pipeline-convergence, sub-iterate W3). Symmetric with <CampaignsLane>:
 * a self-contained lane that TaskBoardPage renders unconditionally (it returns
 * null when there is nothing to show), keeping the grandfathered TaskBoardPage
 * from growing.
 *
 * Picks the representation by run mode (`resolveRunMode`):
 *   - single_session → <SingleSessionRunCard> — the campaign-like card (progress
 *     bar + phase checklist + one Launch/Resume CTA).
 *   - multi_session (retired, read-compat only) / standalone (mode-less
 *     legacy, resolveRunMode's absent-read default) → <MasterTaskCard> — the
 *     UNCHANGED per-phase-Continue card (deprecated; removal is triage
 *     trg-0e8e7f90; the fact this affordance renders for a non-drivable
 *     run at all is triage trg-0f040744 finding 2, not fixed here).
 *
 * FR-01.38: the lane collapses, hides through the board filter, and the run is
 * a one-line strip that opens into the same card.
 *
 * WebUI is a READ-ONLY observer of run_config (CLAUDE.md rule 12).
 */

import type { Project } from "../../types";
import { useDesignGate } from "../../hooks/useDesignGate";
import { useBoardLanePrefs } from "../../lib/boardLanePrefs";
import { isTerminalRunStatus, resolveRunMode, type RunConfigResponse } from "../../lib/run-config-v2";
import { BoardLane } from "./BoardLane";
import { MasterTaskCard } from "./MasterTaskCard";
import { PipelineStrip } from "./PipelineStrip";
import { SingleSessionRunCard } from "./SingleSessionRunCard";

export function PipelineLaneCard({
  runConfig,
  project,
}: {
  runConfig: RunConfigResponse | undefined;
  project: Project | null;
}) {
  // The closed strip does not mount the run card, so the lane reads the design
  // gate itself (same query as the card). A hidden lane does not poll.
  const { hidden } = useBoardLanePrefs().pipelines;
  const live =
    runConfig?.status === "ok" &&
    resolveRunMode(runConfig.config) === "single_session" &&
    !isTerminalRunStatus(runConfig.config.status);
  const gate = useDesignGate(project?.id, live && !hidden);
  const atDesignGate = live && Boolean(gate.data?.active);

  // Missing / v1_legacy / invalid → no lane (legacy flat-task path unchanged);
  // no resolved project → nothing to launch against.
  if (!runConfig || runConfig.status !== "ok" || !project) return null;
  const { config, readyToLaunchTasks, diagnostics } = runConfig;

  const card =
    resolveRunMode(config) === "single_session" ? (
      <SingleSessionRunCard project={project} config={config} diagnostics={diagnostics} />
    ) : (
      <MasterTaskCard
        project={project}
        config={config}
        readyToLaunchTasks={readyToLaunchTasks}
        diagnostics={diagnostics}
      />
    );

  return (
    <BoardLane
      lane="pipelines"
      title="Pipelines"
      count={1}
      testId="task-board-pipelines-lane"
      collapsedNote={atDesignGate ? "Review mockups" : undefined}
    >
      {/* keyed: a new run starts as one line, not in the old run's open state */}
      <PipelineStrip
        key={config.runId}
        config={config}
        project={project}
        ready={readyToLaunchTasks[0]}
        atDesignGate={atDesignGate}
      >
        {card}
      </PipelineStrip>
    </BoardLane>
  );
}
