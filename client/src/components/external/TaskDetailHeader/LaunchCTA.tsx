/*
 * LaunchCTA — extracted from TaskDetailHeader (Campaign C / C6).
 *
 * Renders the Launch button (primary teal, like Resume and Retry); in chat view the same
 * button is "Start" (FR-01.86 unit 3): the server starts the chat and sends the start
 * text, nothing is dispatched to a terminal. Owned concerns:
 *   - `handleLaunch` posts /launch (resume=false), dispatches into the
 *     LaunchCoordinator, fire-and-forget /spawn prewarm.
 *   - Transient "Sent — terminal opening" label.
 *
 * Stable props: `{ task, onError }` — `onError(string | null)` reports
 * launch failures + prewarm 4xx/5xx back to the shell, which owns the
 * `task-detail-cta-error` alert region. Per C6 plan-review finding
 * OAI-3 + GEM-2: errors propagate via callback so the shell can clear
 * stale errors on a CTA mode change.
 *
 * The button's `data-testid="cta-launch-in-terminal"` is load-bearing for
 * Playwright specs 30/36/36b/43/48/70-d/70-f and unit tests.
 *
 * Hook lifecycle note (OAI-2): `useLaunchTask` is instantiated once per
 * mount of this component. Since LaunchCTA and ResumeCTA are mutex-rendered
 * by the shell's `ctaFor()` function, only one mutation hook is alive at
 * a time — behaviorally identical to the pre-split shared instance.
 */
import { useLaunchTimeoutNotice } from "../../../hooks/useLaunchTimeoutNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { Play, Terminal as TerminalIcon } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { useLaunchTask } from "../../../hooks/useLaunchTask";
import { useStartSwDraft } from "../../../hooks/useSwDraft";
import { describePrewarmFailure } from "../../../lib/prewarmIssue";
import { DROPPED_LAUNCH, useLaunchCoordinator } from "../../../contexts/LaunchCoordinatorContext";
import { useTaskViewContext } from "../../../contexts/TaskViewContext";
import { launchErrorText, routeLaunchResult } from "../../../lib/launchResult";

export interface LaunchCTAProps {
  task: ExternalTask;
  /**
   * Callback to surface launch / prewarm errors into the shell's
   * `task-detail-cta-error` alert region. `null` clears the error.
   */
  onError: (error: string | null) => void;
}

/**
 * Best-effort prewarm of the embedded terminal pty. The WS upgrade path
 * is the authoritative pty creation path (ADR-067 + ADR-068-A1); /spawn
 * is a latency optimization. Network errors are tolerated; HTTP 4xx/5xx
 * surface a non-blocking warning via `onError`.
 */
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

export function LaunchCTA({ task, onError }: LaunchCTAProps) {
  const launchMut = useLaunchTask();
  const coord = useLaunchCoordinator();
  useLaunchTimeoutNotice(onError); // a launch that was never typed says so (R-18)
  const taskView = useTaskViewContext();
  const view = taskView.view;
  const asChat = view === "chat";
  const deciding = view === "pending"; // settings loading: a click now could start the wrong surface
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const copyResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashCopied = useCallback((label: string) => {
    setCopiedLabel(label);
    if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
    copyResetTimer.current = setTimeout(() => setCopiedLabel(null), 1800);
  }, []);

  const swDraft = useStartSwDraft(task, onError);

  // Clear the pending label-reset timer on unmount so it can't fire a
  // setState after the component (and, in tests, the jsdom window) is gone.
  useEffect(() => {
    return () => {
      if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
    };
  }, []);

  // ADR-068-A1: dispatch into LaunchCoordinator (replaces clipboard flow).
  // Live-smoke fix (2026-05-05): prewarm fires fire-and-forget AFTER
  // dispatch, NOT before. /spawn is only a latency optimization; WS
  // upgrade is authoritative pty creation. Decoupling means dispatch
  // fires immediately even if prewarm hangs.
  const handleLaunch = useCallback(async () => {
    if (swDraft.isDraft) return void swDraft.start(); // sw starts it; there is no session to launch
    if (deciding) return; // neither the prewarm spawn nor the launch request
    onError(null);
    if (launchMut.isPending || coord.pendingLaunch) return;
    try {
      const result = await launchMut.mutateAsync({
        taskId: task.taskId,
        resume: false,
      });
      // The server's answer decides (E-3): chat shown / reload asked for, or the terminal path as before.
      if (routeLaunchResult(result, taskView) !== "terminal" || !("commands" in result)) return;
      // DROPPED_LAUNCH = (the person left this task while the request ran): nothing launches, so nothing to flash or prewarm.
      if (coord.dispatchAutoLaunch(result.commands, false) === DROPPED_LAUNCH) return;
      flashCopied("Launching…");
      void prewarmPty(task.taskId).then((issue) => {
        if (issue) onError(issue);
      });
    } catch (err) {
      onError(launchErrorText(err));
    }
  }, [launchMut, task.taskId, flashCopied, coord, onError, deciding, asChat, taskView, swDraft]);

  return (
    <button
      type="button"
      onClick={() => void handleLaunch()}
      disabled={deciding || swDraft.starting || launchMut.isPending || coord.pendingLaunch !== null}
      className="sw-btn inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-button,8px)] px-2.5 py-1 text-[12px] font-semibold text-white shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed disabled:saturate-50 md:min-h-0 md:gap-2 md:px-4 md:py-1.5 md:text-[13px]"
      style={{ background: "var(--btn-primary-bg)" }}
      onMouseEnter={(ev) => {
        if (!ev.currentTarget.disabled) ev.currentTarget.style.background = "var(--btn-primary-bg-hover)";
      }}
      onMouseLeave={(ev) => {
        ev.currentTarget.style.background = "var(--btn-primary-bg)";
      }}
      data-testid={asChat ? "cta-start-task" : "cta-launch-in-terminal"}
      data-tone="primary"
      aria-label={asChat ? "Start - begin this task in the chat" : "Launch — auto-execute in embedded terminal"}
    >
      {asChat ? <Play size={14} /> : <TerminalIcon size={14} />}
      {swDraft.starting
        ? "Starting…"
        : launchMut.isPending
        ? asChat ? "Starting…" : "Preparing…"
        : asChat
        ? "Start"
        : copiedLabel === "Launching…"
        ? "Sent — terminal opening"
        : "Launch"}
    </button>
  );
}
