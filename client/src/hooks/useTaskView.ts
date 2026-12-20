/*
 * useTaskView — decides whether the centre pane is the terminal or the chat (FR-01.86, E-9, E-10, E-11;
 * unit 4, R-10).
 *
 * The SETTING is read once per page mount and task (frozen); while it loads the answer is "pending"
 * (neither pane mounts, so no flash and no terminal is created for a task that turns out to be a chat). A
 * failed settings request means terminal. A later change of the setting does not swap the pane;
 * `settingChanged` drives a reload notice. What follows live is the stored per-task `view`: a switch to the
 * terminal (or back) swaps the pane without a reload. `fallBackToTerminal` is a separate client-only flag
 * for the launch-result tie-break and for a chat the engine refused; a successful switch to the chat clears it.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import type { TaskViewValue } from "../contexts/TaskViewContext";
import { errorText } from "../lib/chatRefusalText";
import type { ExternalTask } from "../lib/externalApi";
import { taskCanRunAsChat, taskUsesChat } from "../lib/taskViewMode";
import { postTaskView } from "../lib/taskViewApi";
import { detailKey } from "./useExternalTasks";
import { useSettings } from "./useSettings";

const NO_CONNECTION = "The view could not be switched. Check the connection and try again.";

export function useTaskView(task: ExternalTask | undefined, showWorkspaceFn?: () => void): TaskViewValue {
  const settings = useSettings();
  const qc = useQueryClient();
  const taskId = task?.taskId;
  const [frozen, setFrozen] = useState<{ taskId: string; setting: string | undefined; failed: boolean } | null>(null);
  const current = frozen && frozen.taskId === taskId ? frozen : null;
  if (!current && task && taskId && (settings.isError || settings.data !== undefined)) {
    setFrozen({ taskId, setting: settings.data?.taskView, failed: settings.isError });
  }
  const [fellBackFor, setFellBackFor] = useState<string | null>(null);
  const fallBackToTerminal = useCallback(() => setFellBackFor(taskId ?? null), [taskId]);
  // The server started a chat although this page decided the terminal: the setting changed behind its back (E-3).
  const [staleFor, setStaleFor] = useState<string | null>(null);
  const requestReload = useCallback(() => setStaleFor(taskId ?? null), [taskId]);
  const [nothingSentFor, setNothingSentFor] = useState<string | null>(null);
  const markNothingSent = useCallback(() => setNothingSentFor(taskId ?? null), [taskId]);
  const noop = useCallback(() => undefined, []);
  const showWorkspace = showWorkspaceFn ?? noop;

  // The switch (unit 4): one in flight per page; the shared context makes every mounted row show the same state.
  const [switching, setSwitching] = useState(false);
  const inFlight = useRef(false);
  const [viewProblem, setViewProblem] = useState<string | null>(null);
  const [confirmFor, setConfirmFor] = useState<"answer" | "terminal" | null>(null);
  const [leftTerminalAt, setLeftTerminalAt] = useState<{ taskId: string; at: number } | null>(null);
  const switchView = useCallback(async (to: "chat" | "terminal", confirm = false): Promise<boolean> => {
    if (!taskId || inFlight.current) return false;
    inFlight.current = true;
    setSwitching(true);
    setViewProblem(null);
    setConfirmFor(null);
    try {
      // A launch handed over for the view being left must not run in the view being entered (it is dropped, not dispatched).
      try { window.sessionStorage.removeItem(`webui:pending-auto-launch:${taskId}`); } catch { /* ignore */ }
      const r = await postTaskView(taskId, to, confirm);
      if (r.ok) {
        qc.setQueryData(detailKey(taskId), r.task);
        if (to === "chat") { setFellBackFor(null); setLeftTerminalAt({ taskId, at: Date.now() }); }
        return true;
      }
      if (r.task) qc.setQueryData(detailKey(taskId), r.task); // a 409 that carries the stored state: follow it
      if (r.code === "view_switch_needs_confirm") setConfirmFor(r.running ?? "answer");
      else setViewProblem(errorText(r.code));
      return false;
    } catch {
      setViewProblem(NO_CONNECTION);
      return false;
    } finally {
      inFlight.current = false;
      setSwitching(false);
    }
  }, [taskId, qc]);
  const dismissConfirm = useCallback(() => setConfirmFor(null), []);
  const refreshTask = useCallback(() => { if (taskId) void qc.invalidateQueries({ queryKey: detailKey(taskId) }); }, [taskId, qc]);

  const handlers = { fallBackToTerminal, showWorkspace, requestReload, markNothingSent, switching, viewProblem, confirmFor, switchView, dismissConfirm, refreshTask };
  if (!current || !task) return { view: "pending", settingChanged: false, ...handlers };
  const decisionChat = !current.failed && taskUsesChat(current.setting, task);
  const now = settings.isError ? current.setting : settings.data?.taskView;
  // Compares what would be shown with what is shown (the decision, not the client-only fallback): a switched or ineligible task shows the same either way.
  const changed = settings.data !== undefined && taskUsesChat(now, task) !== decisionChat;
  return {
    view: fellBackFor === taskId || !decisionChat ? "terminal" : "chat",
    settingChanged: changed || staleFor === taskId,
    nothingSent: nothingSentFor === taskId,
    canSwitch: !current.failed && current.setting === "chat" && taskCanRunAsChat(task),
    justLeftTerminal: leftTerminalAt !== null && leftTerminalAt.taskId === taskId && Date.now() - leftTerminalAt.at < 60_000,
    ...handlers,
  };
}
