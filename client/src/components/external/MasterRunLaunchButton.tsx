/*
 * MasterRunLaunchButton — the single-session pipeline card's ONE state-aware CTA
 * (campaign webui-pipeline-convergence, sub-iterate W3).
 *
 * Mirrors the campaign lane's launch buttons but for the `/shipwright-run`
 * master: create-or-reuse the run's master shadow → launch → sessionStorage
 * handoff → navigate to its TaskDetail terminal (all via W2's
 * `useLaunchMasterRun`; the server is the sole command author, regression guard
 * #19). There is NO per-phase Continue — the master drives every phase.
 *
 * State-aware label (user decision, 2026-07-09):
 *   - run terminal (complete / failed) → renders NOTHING (the full/red bar is
 *     the whole story). This hide is the UI's own choice; separately the launch
 *     route's O20 idempotency guard refuses a task whose `state === "done"`
 *     (a different concept from run `status === "complete"`).
 *   - established master (its `<uuid>.jsonl` observed) → "Resume".
 *   - otherwise → "Launch".
 * Labels stay singular (never "Relaunch") — disclosure lives in the tooltip
 * (feedback_resume_label_singular). Disabled (never a dead button) when no
 * project resolves.
 */

import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Play } from "lucide-react";

import type { Project } from "../../types";
import { isTerminalRunStatus, type RunConfigV2 } from "../../lib/run-config-v2";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import {
  useLaunchMasterRun,
  masterShadowIsEstablished,
  type LaunchMasterRunResult,
} from "../../hooks/useLaunchMasterRun";

function errorMessage(result: Extract<LaunchMasterRunResult, { ok: false }>): string {
  const base =
    result.reason === "create_failed"
      ? "Could not create the master task."
      : "Launch failed.";
  return result.detail ? `${base} (${result.detail})` : base;
}

export function MasterRunLaunchButton({
  project,
  config,
  strip = false,
  label: override,
}: {
  project: Project | null | undefined;
  config: RunConfigV2;
  /** The button on the closed pipeline line instead of the one in the card. */
  strip?: boolean;
  /** At a waiting design gate the press resumes the run with the feedback (FR-01.45). */
  label?: string;
}) {
  const navigate = useNavigate();
  const launchMasterRun = useLaunchMasterRun();
  const { data: tasks = [] } = useExternalTasks();

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  // Terminal run → no CTA (the full/red bar is the whole story).
  if (isTerminalRunStatus(config.status)) return null;

  const masterShadow = tasks.find(
    (t) => t.parentRunMaster === true && t.runId === config.runId,
  );
  // An established master (JSONL observed) resumes; anything else is a fresh
  // launch. `useLaunchMasterRun` self-selects the same way — the label just
  // mirrors it so the button reads true. D18/F14 — also honour the LIVE
  // `lastJsonlSeenMtimeMs` overlay so the label flips to "Resume" the instant
  // the transcript hits disk, matching the server's disk-truth launch decision.
  const established = masterShadow ? masterShadowIsEstablished(masterShadow) : false;
  const label = override ?? (established ? "Resume" : "Launch");
  const look = strip ? "lane-strip-btn" : "lane-body-btn";
  const primary = !established && label === "Launch";
  const canLaunch = Boolean(project);

  const onClick = async () => {
    if (inFlight.current || !project) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const result = await launchMasterRun({
      project: { id: project.id, path: project.path },
      config: { runId: config.runId },
      tasks,
    });
    if (result.ok) {
      navigate(`/tasks/${result.taskId}`);
      return;
    }
    setError(errorMessage(result));
    setSubmitting(false);
    inFlight.current = false;
  };

  const prefix = strip ? "strip-" : "";
  const button = (
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={!canLaunch || submitting}
        data-testid={`${prefix}master-run-launch-${config.runId}`}
        data-mode={established ? "resume" : "launch"}
        className={primary ? `${look} ${look}--primary` : look}
        title={
          !canLaunch
            ? "No project resolved — cannot launch the pipeline master."
            : established
              ? "Re-open the running pipeline master in the embedded terminal."
              : "Open a terminal and run the /shipwright-run master, which drives every phase."
        }
      >
        <Play size={12} />
        {submitting ? "Launching…" : label}
      </button>
  );
  const failed = error && (
    <span
      data-testid={`${prefix}master-run-launch-error-${config.runId}`}
      className={strip ? "lane-strip-error" : "text-[12px] text-[var(--color-error,#dc2626)]"}
    >
      {error}
    </span>
  );
  if (strip) {
    return (
      <>
        {button}
        {failed}
      </>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      {button}
      {failed}
    </div>
  );
}
