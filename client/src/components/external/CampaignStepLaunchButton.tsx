/*
 * CampaignStepLaunchButton — the per-campaign "Launch (Cx)" action (FR-01.36),
 * now gated by the shared confirmation dialog (FR-01.61, A17).
 *
 * EVERY launch confirms first (AC2): the click opens <CampaignLaunchDialog>
 * (what · where · the verbatim command), and only Confirm creates + launches
 * the campaign's NEXT-PENDING sub-iterate (create task → server builds the
 * command from { slug, stepId } → sessionStorage handoff → navigate → embedded
 * terminal auto-executes). The command SHOWN is a display mirror of the string
 * the SERVER builds (`launchCampaignStepRun`); the client never dictates it
 * (rule 1). A rejected launch surfaces a persistent <LaunchFailureNotice>
 * (AC3) — code-specific, Retry re-runs the SAME funnel, never a toast.
 * Disabled (never a dead button) when there is no launchable next step /
 * project, or when a run is already attached.
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Play, SquareArrowOutUpRight } from "lucide-react";

import type { Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { useLaunchCampaignStep } from "../../hooks/useLaunchCampaignStep";
import { useCampaignStepSessions } from "../../hooks/useCampaignStepSession";
import { campaignStepKey, clearStepFailure, shareStepLaunch, useStepFailure, useStepLaunching } from "../../hooks/campaignStepLaunches";
import { launchResultFailure } from "../../lib/launchFailure";
import { useCampaignRuntime } from "../../hooks/useCampaignRuntime";
import { CampaignLaunchDialog } from "./CampaignLaunchDialog";
import { LaunchFailureNotice } from "./LaunchFailureNotice";

export function CampaignStepLaunchButton({
  campaign,
  project,
  stepId,
  compact = false,
  notice = null,
  strip = false,
  onDialogOpenChange,
  blocked,
}: {
  campaign: Campaign;
  project: Project | null | undefined;
  /** Launch THIS step instead of the campaign's next-pending one (the DAG view's
   *  per-unit control — only rendered for a unit the scheduler reports ready). */
  stepId?: string;
  /** Small in-list variant (label "Launch"; the step id is already on the row). */
  compact?: boolean;
  /** Shown in the confirm dialog when the launch is not verified against the
   *  scheduler's dependency graph (fail-open must never be silent). */
  notice?: string | null;
  /** The button on the closed campaign line ("Launch <step>"). */
  strip?: boolean;
  /** Told which step the dialog is about (it stays the same while open). */
  onDialogOpenChange?: (open: boolean, stepId?: string) => void;
  /** The scheduler no longer calls the dialog's step ready: said, not launched. */
  blocked?: string | null;
}) {
  const navigate = useNavigate();
  const campaignRuntime = useCampaignRuntime();
  const launchStep = useLaunchCampaignStep();

  const [open, setOpen] = useState(false);
  // the step the dialog was opened for; a later poll must not swap it
  const [pinned, setPinned] = useState<{ id: string; specPath: string | null } | null>(null);

  const slug = campaign.slug;
  // Default = the campaign's next-pending step, taken from `nextPending` itself
  // (id + specPath) even if it is absent from `steps`; `stepId` = the DAG view's
  // per-unit control, resolved from the step list.
  const explicit = stepId ? campaign.steps.find((s) => s.id === stepId) : undefined;
  const next = stepId
    ? explicit
      ? { id: explicit.id, specPath: explicit.specPath }
      : null
    : campaign.nextPending;
  const attached = Boolean(campaign.attachedRun);
  const launchable = Boolean(next && next.specPath) && Boolean(project) && !attached;

  const sessionOf = useCampaignStepSessions(project?.id, slug);
  // one session per step: a live one is opened, and a step reported running
  // without one is not offered again until its session was closed
  const session = next ? sessionOf(next.id) : { openTaskId: null, closed: false, known: true };
  const stepStatus = campaign.steps.find((s) => s.id === next?.id)?.status;
  const running = stepStatus === "in_progress" && !session.closed;
  const keyOf = (id?: string) => campaignStepKey(project?.id ?? "", slug, id ?? "");
  const target = (open ? pinned : null) ?? next;
  const submitting = useStepLaunching(keyOf(target?.id));
  const failed = useStepFailure(keyOf(target?.id));
  const failure = failed ? launchResultFailure(failed.reason, failed.detail) : null;
  const specPath = target?.specPath ?? "";
  // Display mirror of the command the SERVER builds (`launchCampaignStepRun`).
  const command = `/shipwright-iterate "${specPath}"`;
  const projectName = project?.name ?? project?.id ?? "—";

  const doLaunch = async () => {
    if (submitting || !project || !target || attached || blocked || running || !sessionOf(target.id).known || sessionOf(target.id).openTaskId) return;
    const result = await shareStepLaunch(keyOf(target.id), () =>
      launchStep({ project: { id: project.id, path: project.path }, slug, stepId: target.id, runtime: campaignRuntime.effective }),
    );
    if (result.ok) {
      setOpen(false);
      navigate(`/tasks/${result.taskId}`);
    }
  };

  const onOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    onDialogOpenChange?.(nextOpen, nextOpen ? next?.id : undefined);
    // Opening fresh clears the last failure; closing KEEPS it so the card's
    // inline failure row persists (AC3 — never a failure that evaporates).
    if (nextOpen) {
      setPinned(next ?? null);
      clearStepFailure(keyOf(next?.id));
    }
  };

  const copyCommand = () => void navigator.clipboard?.writeText(command);

  const look = strip ? "lane-strip-btn" : compact ? "lane-body-btn lane-body-btn--row" : "lane-body-btn";
  const testId = (verb: string) => (strip ? "strip-" : "") + `campaign-step-${verb}-${slug}` + (stepId ? `-${stepId}` : "");

  return (
    <>
      {session.openTaskId && next ? (
        <button
          type="button"
          onClick={() => navigate(`/tasks/${session.openTaskId}`)}
          data-testid={testId("open")}
          className={look}
          title="This step already has a session. Close or finish its task to launch the step again."
        >
          <SquareArrowOutUpRight size={12} />
          {compact ? "Open" : `Open ${next.id}`}
        </button>
      ) : running && !attached ? null : (
      <button
        type="button"
        onClick={() => launchable && session.known && onOpenChange(true)}
        disabled={!launchable || !session.known || submitting}
        data-testid={testId("launch")}
        className={attached ? look : `${look}${strip ? " lane-strip-btn--primary" : " lane-body-btn--primary"}`}
        title={
          attached
            ? "A run is already attached to this campaign — launching again would spawn a second orchestrator."
            : !session.known
              ? "Waiting for the task list, so a running step is not launched twice."
              : launchable
              ? "Review and launch the next sub-iterate in a terminal"
              : "No launchable next step (all complete, spec file missing, or no project)"
        }
      >
        <Play size={12} />
        {attached ? "Run attached" : submitting ? "Launching…" : compact || !next ? "Launch" : strip ? `Launch ${next.id}` : `Launch (${next.id})`}
      </button>
      )}

      <CampaignLaunchDialog
        open={open}
        onOpenChange={onOpenChange}
        slug={slug}
        testIdPrefix="campaign-step"
        variant="step"
        title={`Launch sub-iterate ${target?.id ?? ""}`}
        command={command}
        what={{ stepId: target?.id, stepTitle: campaign.steps.find((s) => s.id === target?.id)?.title, specPath }}
        where={{ projectName, cwd: project?.path ?? "" }}
        runtimePicker={campaignRuntime.selectable ? { runtime: campaignRuntime.runtime, onChange: campaignRuntime.setRuntime } : undefined}
        submitting={submitting}
        confirmLabel="Launch"
        notice={blocked ?? notice}
        confirmDisabled={Boolean(blocked)}
        failure={failure}
        onConfirm={() => void doLaunch()}
        onRetry={() => void doLaunch()}
        onCopyCommand={copyCommand}
      />

      {/* Persistent card failure row after the dialog is dismissed (AC3). */}
      {failure && !open && (
        <LaunchFailureNotice
          testId={`${strip ? "strip-" : ""}campaign-step-failure-${slug}`}
          failure={failure}
          busy={submitting}
          actions={{
            retry: { onClick: () => void doLaunch() },
            "copy-command": { onClick: copyCommand },
          }}
        />
      )}
    </>
  );
}
