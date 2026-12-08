/*
 * SingleSessionRunCard — the campaign-like board card for a single-session
 * pipeline run (campaign webui-pipeline-convergence, sub-iterate W3).
 *
 * Rendered by <PipelineLaneCard> when `resolveRunMode(config) ===
 * "single_session"`. Mirrors <CampaignLaneCard>'s shape — one bordered row per
 * phase + ONE Launch/Resume CTA — INSTEAD of the
 * multi-session <MasterTaskCard>'s per-row green Continue buttons. The
 * `/shipwright-run` master drives every phase via a phase-runner subagent in one
 * conversation, so there is deliberately NO per-phase Continue here (design spec
 * §5 "single-session gets the campaign look").
 *
 *   - Count: `derivePhaseProgress` (steady high-water over `config.pipeline`).
 *   - Checklist: the REAL, growing `config.phase_tasks` list (fan-out visible).
 *   - CTA: <MasterRunLaunchButton> (Launch → Resume → hidden when terminal).
 *
 * Phase names come from `config.phase_tasks` (data-driven — no hardcoded phase
 * strings, DO-NOT guard #11).
 */

import { AlertTriangle } from "lucide-react";

import type { Project } from "../../types";
import {
  formatRunLabel,
  isTerminalRunStatus,
  type RunConfigDiagnostics,
  type RunConfigV2,
  type RunStatus,
} from "../../lib/run-config-v2";
import { derivePhaseProgress } from "../../lib/pipelineProgress";
import { useDesignGate } from "../../hooks/useDesignGate";
import { MasterRunLaunchButton } from "./MasterRunLaunchButton";
import { DesignGatePanel } from "./DesignGatePanel";
import { PhaseName, PhaseStateIcon, PhaseWord } from "./PhaseRowState";

const RUN_STATUS_PALETTE: Record<RunStatus, { bg: string; fg: string }> = {
  in_progress: { bg: "#fef3c7", fg: "#78350f" },
  complete: { bg: "#d1fae5", fg: "#065f46" },
  failed: { bg: "#fee2e2", fg: "#991b1b" },
  needs_validation: { bg: "#fef3c7", fg: "#78350f" },
};

export function RunStatusBadge({ status, testId }: { status: RunStatus; testId?: string }) {
  const palette = RUN_STATUS_PALETTE[status];
  return (
    <span
      data-testid={testId}
      className="shrink-0 whitespace-nowrap rounded-full px-2 py-[1px] text-[12px] font-semibold"
      style={{ background: palette.bg, color: palette.fg }}
    >
      {status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ")}
    </span>
  );
}

export function SingleSessionRunCard({
  project,
  config,
  diagnostics,
}: {
  project: Project;
  config: RunConfigV2;
  diagnostics: RunConfigDiagnostics;
}) {
  const progress = derivePhaseProgress(config);

  // Design gate — only poll while the run is live (never for a terminal run).
  const designGate = useDesignGate(project?.id, !isTerminalRunStatus(config.status));

  return (
    <div
      data-testid={`single-session-run-card-${config.runId}`}
      data-run-status={config.status}
      className="flex flex-col gap-2 rounded-[var(--radius-card,12px)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
    >
      {/* Header — run label + status badge + N/total phases. */}
      <div className="flex items-center gap-2">
        <span className="truncate font-semibold text-[13px] text-[var(--color-text,#111827)]">
          {formatRunLabel(config.runId)}
        </span>
        <RunStatusBadge status={config.status} testId={`single-session-run-status-${config.status}`} />
        <span
          className="ml-auto shrink-0 text-[12px] font-semibold text-[var(--color-muted)]"
          data-testid={`single-session-progress-${config.runId}`}
        >
          {progress.donePhases} of {progress.totalPhases} phases done
        </span>
      </div>

      {/* Diagnostics banner — parity with MasterTaskCard. */}
      {diagnostics.droppedPhaseTaskIds.length > 0 && (
        <div
          data-testid={`single-session-diagnostics-${config.runId}`}
          className="flex items-start gap-2 rounded-[var(--radius-button,8px)] bg-warn-tint px-2.5 py-1.5 text-[12px] text-warn"
        >
          <AlertTriangle size={12} className="mt-[2px] shrink-0" />
          <span>
            {diagnostics.droppedPhaseTaskIds.length} phase_task entries unreadable in run-config.
          </span>
        </div>
      )}

      {/* Phase-task checklist — the real, fanning-out list. NO per-row Continue. */}
      <ol className="flex flex-col gap-1">
        {config.phase_tasks.map((pt) => (
          <li
            key={pt.phaseTaskId}
            data-testid={`single-session-phase-${pt.phaseTaskId}`}
            data-status={pt.status}
            data-dag-kind={pt.status === "awaiting_launch" ? "ready" : undefined}
            className="lane-step"
          >
            <PhaseStateIcon status={pt.status} />
            <PhaseName task={pt} />
            <PhaseWord status={pt.status} />
          </li>
        ))}
        {config.phase_tasks.length === 0 && (
          <li className="text-[12px] text-[var(--color-muted)]">
            No phase tasks yet — Launch to start the pipeline.
          </li>
        )}
      </ol>

      {/* Paused-at-design-gate affordance — Review mockups + feedback write
          (FR-01.45). Rendered only when the gate is active AND the run is live
          (never off stale cached gate data for a terminal run); Resume below
          applies the feedback. */}
      {!isTerminalRunStatus(config.status) && designGate.data?.active && project?.id && (
        <DesignGatePanel projectId={project.id} />
      )}

      {/* Single Launch / Resume CTA (hidden when the run is terminal). */}
      <MasterRunLaunchButton project={project} config={config} />
    </div>
  );
}
