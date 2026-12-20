/*
 * useTaskView — decides whether the centre pane is the terminal or the chat (FR-01.86, E-9, E-10, E-11;
 * unit 4, R-10).
 *
 * The SETTING is read once per page mount and task (frozen); while it loads the answer is "pending"
 * (neither pane mounts, so no flash and no terminal is created for a task that turns out to be a chat). A
 * failed settings request means terminal. A later change of the setting does not swap the pane;
 * `settingChanged` drives a reload notice. What follows live is the stored per-task `view`: a switch to the
 * terminal (or back) swaps the pane without a reload. There is no client-only fallback: a refusal
 * (an engine that cannot run the task, a launch that answered terminal) goes through the route or a re-read of the task, so the page and
 * the server never disagree about the view. A terminal socket refused for a chat reason drops a frozen terminal setting (R-16c).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import type { TaskViewValue } from "../contexts/TaskViewContext";
import { errorText } from "../lib/chatRefusalText";
import type { ExternalTask } from "../lib/externalApi";
import { taskCanRunAsChat, taskUsesChat } from "../lib/taskViewMode";
import { postTaskView } from "../lib/taskViewApi";
import { VIEW_STILL_TERMINAL_EVENT, VIEW_SWITCHED_EVENT } from "../lib/terminalViewSwitch";
import { detailKey } from "./useExternalTasks";
import { useSettings } from "./useSettings";

const NO_CONNECTION = "The view could not be switched. Check the connection and try again.";

export function useTaskView(task: ExternalTask | undefined, showWorkspaceFn?: () => void): TaskViewValue {
  const settings = useSettings();
  const qc = useQueryClient();
  const taskId = task?.taskId;
  const [frozen, setFrozen] = useState<{ taskId: string; setting: string | undefined; failed: boolean; closedAtLoad: boolean } | null>(null);
  const current = frozen && frozen.taskId === taskId ? frozen : null;
  const settingRef = useRef(current?.setting);
  settingRef.current = current?.failed ? undefined : current?.setting;
  if (!current && task && taskId && (settings.isError || settings.data !== undefined)) {
    setFrozen({ taskId, setting: settings.data?.taskView, failed: settings.isError, closedAtLoad: task.state === "done" });
  }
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
  // Both are tied to the task and, for the question, to the direction it was asked for: a stale one is never shown (code review item 9).
  const [problem, setProblem] = useState<{ taskId: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<{ taskId: string; to: "chat" | "terminal"; running: "answer" | "terminal" | null } | null>(null);
  const [leftTerminalAt, setLeftTerminalAt] = useState<{ taskId: string; at: number } | null>(null);
  const switchView = useCallback(async (to: "chat" | "terminal", confirmed = false): Promise<boolean> => {
    if (!taskId || inFlight.current) return false;
    inFlight.current = true;
    setSwitching(true);
    setProblem(null);
    setConfirm(null);
    try {
      const r = await postTaskView(taskId, to, confirmed);
      if (r.ok) {
        // A launch handed over for the view being left must not run in the view being entered: dropped once the server said yes, never earlier.
        try { window.sessionStorage.removeItem(`webui:pending-auto-launch:${taskId}`); } catch { /* ignore */ }
        qc.setQueryData(detailKey(taskId), r.task);
        if (to === "chat") setLeftTerminalAt({ taskId, at: Date.now() });
        return true;
      }
      if (r.task) qc.setQueryData(detailKey(taskId), r.task); // a 409 that carries the stored state: follow it
      if (r.code === "view_switch_needs_confirm") setConfirm({ taskId, to, running: r.running ?? null });
      else setProblem({ taskId, text: errorText(r.code) });
      return false;
    } catch {
      setProblem({ taskId, text: NO_CONNECTION });
      return false;
    } finally {
      inFlight.current = false;
      setSwitching(false);
    }
  }, [taskId, qc]);
  const dismissConfirm = useCallback(() => setConfirm(null), []);
  const adoptTask = useCallback((t: ExternalTask) => { if (taskId) qc.setQueryData(detailKey(taskId), t); }, [taskId, qc]);
  const refreshTask = useCallback(async (): Promise<"chat" | "terminal" | void> => {
    if (!taskId) return;
    await qc.invalidateQueries({ queryKey: detailKey(taskId) });
    const fresh = qc.getQueryData<ExternalTask>(detailKey(taskId));
    return fresh ? (taskUsesChat(settingRef.current, fresh) ? "chat" : "terminal") : undefined; // the same function the page decides with
  }, [taskId, qc]);

  // A terminal socket of this task was closed by a switch to the chat (it does not reconnect): re-read the task so this tab follows.
  useEffect(() => {
    const onSwitched = (e: Event) => {
      const d = (e as CustomEvent<{ taskId?: string; refused?: boolean }>).detail;
      if (!taskId || d?.taskId !== taskId) return;
      if (d.refused) refreshTask();
      else {
        // The terminal was closed by a switch to the chat: re-read, and when the task is still shown as a terminal (another tab flipped it back) tell the socket to come back.
        void qc.invalidateQueries({ queryKey: detailKey(taskId) }).then(() => {
          const t = qc.getQueryData<ExternalTask>(detailKey(taskId));
          if (t && !taskUsesChat(settingRef.current, t)) window.dispatchEvent(new CustomEvent(VIEW_STILL_TERMINAL_EVENT, { detail: { taskId } }));
        });
        return;
      }
      // Refused for a chat reason although this tab froze the terminal setting: read the setting afresh and drop the freeze if it differs.
      if (d.refused) void settings.refetch().then((r) => setFrozen((prev) => (prev && r.data && r.data.taskView !== prev.setting ? null : prev)));
    };
    window.addEventListener(VIEW_SWITCHED_EVENT, onSwitched);
    return () => window.removeEventListener(VIEW_SWITCHED_EVENT, onSwitched);
  }, [taskId, refreshTask, settings, qc]);

  const handlers = { showWorkspace, requestReload, markNothingSent, switching, viewProblem: problem && problem.taskId === taskId ? problem.text : null, switchView, dismissConfirm, refreshTask, adoptTask };
  if (!current || !task) return { view: "pending", settingChanged: false, confirmFor: null, ...handlers };
  const decisionChat = !current.failed && taskUsesChat(current.setting, task);
  const now = settings.isError ? current.setting : settings.data?.taskView;
  // Compares what would be shown now with what was decided at mount: a switched or ineligible task shows the same either way.
  const changed = settings.data !== undefined && taskUsesChat(now, task) !== decisionChat;
  const view = decisionChat ? "chat" : "terminal";
  const askedNow = confirm && confirm.taskId === taskId && confirm.to === (view === "chat" ? "terminal" : "chat") ? { to: confirm.to, running: confirm.running } : null;
  return {
    view,
    confirmFor: askedNow,
    settingChanged: changed || staleFor === taskId,
    nothingSent: nothingSentFor === taskId,
    canSwitch: !current.failed && current.setting === "chat" && taskCanRunAsChat(task) && !(current.closedAtLoad && task.state === "done"),
    justLeftTerminal: leftTerminalAt !== null && leftTerminalAt.taskId === taskId && Date.now() - leftTerminalAt.at < 60_000,
    ...handlers,
  };
}
