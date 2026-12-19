/*
 * useTaskView — decides ONCE per page mount and task whether the centre pane is the terminal or the
 * chat (FR-01.86, E-9, E-10, E-11).
 *
 * While the settings load the answer is "pending" (neither pane mounts, so no flash and no terminal
 * is created for a task that turns out to be a chat). A failed settings request means terminal.
 * A later change of the setting does not swap the pane; `settingChanged` drives a reload notice.
 */
import { useCallback, useState } from "react";

import type { TaskViewValue } from "../contexts/TaskViewContext";
import type { ExternalTask } from "../lib/externalApi";
import { taskUsesChat, type TaskView } from "../lib/taskViewMode";
import { useSettings } from "./useSettings";

export function useTaskView(task: ExternalTask | undefined, showWorkspaceFn?: () => void): TaskViewValue {
  const settings = useSettings();
  const taskId = task?.taskId;
  const [decided, setDecided] = useState<{ taskId: string; view: Exclude<TaskView, "pending">; setting: string | undefined } | null>(null);
  const current = decided && decided.taskId === taskId ? decided : null;
  if (!current && task && taskId && (settings.isError || settings.data !== undefined)) {
    const setting = settings.data?.taskView;
    setDecided({ taskId, view: settings.isError ? "terminal" : taskUsesChat(setting, task) ? "chat" : "terminal", setting });
  }
  const fallBackToTerminal = useCallback(() => {
    setDecided((d) => (d && d.view === "chat" ? { ...d, view: "terminal" } : d));
  }, []);
  // The server started a chat although this page decided the terminal: the setting changed behind its back (E-3).
  const [staleFor, setStaleFor] = useState<string | null>(null);
  const requestReload = useCallback(() => setStaleFor(taskId ?? null), [taskId]);
  const [nothingSentFor, setNothingSentFor] = useState<string | null>(null);
  const markNothingSent = useCallback(() => setNothingSentFor(taskId ?? null), [taskId]);
  const noop = useCallback(() => undefined, []);
  const showWorkspace = showWorkspaceFn ?? noop;
  if (!current) return { view: "pending", settingChanged: false, fallBackToTerminal, showWorkspace, requestReload, markNothingSent };
  const now = settings.isError ? current.setting : settings.data?.taskView;
  const changed = settings.data !== undefined && now !== current.setting && (now === "chat") !== (current.setting === "chat");
  return { view: current.view, settingChanged: changed || staleFor === taskId, fallBackToTerminal, showWorkspace, requestReload, nothingSent: nothingSentFor === taskId, markNothingSent };
}
