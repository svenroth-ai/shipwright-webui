/*
 * PipelineStripAction — the button on the closed pipeline line (FR-01.38).
 * A waiting design gate opens the line; a single-session run offers its one
 * Launch / Resume; an older multi-session run offers "Launch <phase>" through
 * the same continuation as the card (CLAUDE.md rule 14).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Play } from "lucide-react";

import { useContinuePipeline } from "../../hooks/useContinuePipeline";
import { resolveRunMode, type PhaseTask, type RunConfigV2 } from "../../lib/run-config-v2";
import type { Project } from "../../types";
import { MasterRunLaunchButton } from "./MasterRunLaunchButton";
import { launchPhaseLabel } from "./PhaseRowState";

export function PipelineStripAction({
  project,
  config,
  ready,
  atDesignGate,
  onReview,
}: {
  project: Project;
  config: RunConfigV2;
  /** The first phase the server reports as ready to launch. */
  ready?: PhaseTask;
  atDesignGate: boolean;
  onReview: () => void;
}) {
  const navigate = useNavigate();
  const continuePipeline = useContinuePipeline();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (atDesignGate) {
    return (
      <button type="button" className="lane-strip-btn" onClick={onReview} data-testid={`strip-review-${config.runId}`}>
        Review mockups
      </button>
    );
  }
  if (resolveRunMode(config) === "single_session") {
    return <MasterRunLaunchButton project={project} config={config} strip />;
  }
  if (!ready || ready.status !== "awaiting_launch") return null;

  const launch = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await continuePipeline({ project, phaseTaskId: ready.phaseTaskId });
      if (result.ok) return navigate(`/tasks/${result.taskId}`);
      setError(`Could not launch ${ready.phase} (${result.detail ?? result.reason}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="lane-strip-btn lane-strip-btn--primary"
        onClick={() => void launch()}
        disabled={pending}
        data-testid={`strip-continue-${config.runId}`}
      >
        <Play size={14} aria-hidden="true" />
        {launchPhaseLabel(ready)}
      </button>
      {error && (
        <span role="alert" className="lane-strip-error">
          {error}
        </span>
      )}
    </>
  );
}
