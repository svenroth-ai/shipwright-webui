/*
 * ResumeCTA — extracted from TaskDetailHeader (Campaign C / C6).
 *
 * Renders the BROWN Resume button. Owned concerns:
 *   - `handleResume` posts /launch (resume=true), dispatches into the
 *     LaunchCoordinator, fire-and-forget /spawn prewarm.
 *   - Transient "Sent — terminal opening" label.
 *
 * Label invariant: ALWAYS "Resume", NEVER "Recover" (project memory
 * `feedback_resume_label_singular` + ADR-095/096 falsification). The
 * activity gate (`isClaudeRecentlyActive`) is gone — Resume shows
 * unconditionally for every (idle | active | draft+launchedBefore) task.
 * Clicking on a still-live session is harmless: `claude --resume` errors
 * "Session ID already in use".
 *
 * The `data-testid="cta-copy-resume-command"` is load-bearing for
 * Playwright specs 30/36/36b/43/48/70-d/70-f and unit tests. The testid
 * is a historical name kept verbatim (the action evolved from "copy
 * resume command" to "auto-execute resume" without renaming the testid,
 * to avoid breaking the regression net).
 *
 * Hook lifecycle note (OAI-2): `useLaunchTask` is instantiated once per
 * mount. LaunchCTA + ResumeCTA are mutex-rendered by the shell — only
 * one mutation hook is alive at a time, behaviorally identical to the
 * pre-split shared instance.
 */
import { useLaunchTimeoutNotice } from "../../../hooks/useLaunchTimeoutNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { Terminal as TerminalIcon } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { useLaunchTask } from "../../../hooks/useLaunchTask";
import { describePrewarmFailure } from "../../../lib/prewarmIssue";
import { DROPPED_LAUNCH, useLaunchCoordinator } from "../../../contexts/LaunchCoordinatorContext";
import { useTaskViewContext } from "../../../contexts/TaskViewContext";
import { launchErrorText, routeLaunchResult } from "../../../lib/launchResult";
import { isReadOnlyTask } from "../../../lib/swBoard";
import { SwResumeCTA } from "./SwResumeCTA";

export interface ResumeCTAProps {
  task: ExternalTask;
  /**
   * Callback to surface resume / prewarm errors into the shell's
   * `task-detail-cta-error` alert region. `null` clears.
   */
  onError: (error: string | null) => void;
  /**
   * Phone header variant (iterate-2026-08-13-mission-mobile-visual): renders
   * the icon alone, no visible "Resume" label, to fit the tight actions
   * cluster next to the back-arrow and menu. The accessible name and the
   * 44px touch target are unchanged — only the visible label is dropped.
   */
  iconOnly?: boolean;
}

/** The look of the header's Resume button, icon-only on a phone. */
const resumeClass = (iconOnly: boolean): string =>
  iconOnly
    ? "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-button,8px)] bg-[var(--btn-primary-bg)] text-white shadow-sm transition enabled:hover:bg-[var(--btn-primary-bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed disabled:saturate-50"
    : "sw-btn inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-button,8px)] bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[12px] font-semibold text-white shadow-sm transition enabled:hover:bg-[var(--btn-primary-bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed disabled:saturate-50 md:min-h-0 md:gap-2 md:px-4 md:py-1.5 md:text-[13px]";

async function prewarmPty(taskId: string): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/terminal/${encodeURIComponent(taskId)}/spawn`,
      { method: "POST" },
    );
    if (res.ok) return null;
    const detail = await res.text().catch(() => "");
    return describePrewarmFailure(res.status, detail);
  } catch (err) {
    return err instanceof Error
      ? `prewarm network error: ${err.message}`
      : "prewarm network error";
  }
}

export function ResumeCTA(props: ResumeCTAProps) {
  // A Shipwright 2.0 change has no session: its Resume continues the run through `sw`.
  return isReadOnlyTask(props.task) ? <SwResumeCTA {...props} className={resumeClass(props.iconOnly ?? false)} /> : <SessionResumeCTA {...props} />;
}

function SessionResumeCTA({ task, onError, iconOnly = false }: ResumeCTAProps) {
  const launchMut = useLaunchTask();
  const coord = useLaunchCoordinator();
  useLaunchTimeoutNotice(onError); // a launch that was never typed says so (R-18)
  const taskView = useTaskViewContext();
  // A chat has no Resume (writing a message resumes the session): the header does not render this button for one.
  // The guard stays so a stale mount never builds a terminal beside a chat.
  const notTerminal = taskView.view !== "terminal";
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const copyResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashCopied = useCallback((label: string) => {
    setCopiedLabel(label);
    if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
    copyResetTimer.current = setTimeout(() => setCopiedLabel(null), 1800);
  }, []);

  // Clear the pending label-reset timer on unmount so it can't fire a
  // setState after the component (and, in tests, the jsdom window) is gone.
  useEffect(() => {
    return () => {
      if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
    };
  }, []);

  const handleResume = useCallback(async () => {
    if (notTerminal) return; // E-12: neither the prewarm spawn nor the launch request
    onError(null);
    if (launchMut.isPending || coord.pendingLaunch) return;
    try {
      const result = await launchMut.mutateAsync({
        taskId: task.taskId,
        resume: true,
      });
      if (routeLaunchResult(result, taskView) !== "terminal" || !("commands" in result)) return; // the server's answer decides (E-3)
      if (coord.dispatchAutoLaunch(result.commands, true) === DROPPED_LAUNCH) return; // dropped: the person left this task
      flashCopied("Resuming…");
      void prewarmPty(task.taskId).then((issue) => {
        if (issue) onError(issue);
      });
    } catch (err) {
      onError(launchErrorText(err));
    }
  }, [launchMut, task.taskId, flashCopied, coord, onError, notTerminal, taskView]);

  const label = launchMut.isPending
    ? "Preparing…"
    : copiedLabel === "Resuming…"
    ? "Sent — terminal opening"
    : "Resume";

  return (
    <button
      type="button"
      onClick={() => void handleResume()}
      disabled={notTerminal || launchMut.isPending || coord.pendingLaunch !== null}
      className={resumeClass(iconOnly)}
      data-testid="cta-copy-resume-command"
      data-tone="primary"
      aria-label={iconOnly ? `${label} — auto-execute in embedded terminal` : "Resume — auto-execute in embedded terminal"}
    >
      <TerminalIcon size={14} />
      {!iconOnly && label}
    </button>
  );
}
