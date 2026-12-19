/*
 * TaskViewContext — what the task page decided to show in the centre pane (FR-01.86, E-10, E-12).
 * The default (no provider) is the terminal, so every consumer outside the task page behaves as before.
 */
import { createContext, useContext } from "react";

import type { TaskView } from "../lib/taskViewMode";

export interface TaskViewValue {
  view: TaskView;
  /** The setting changed while the page was open: the pane does not swap, a notice asks for a reload (E-10). */
  settingChanged: boolean;
  /** The engine refused the task by design (codex, assistant): fall back to the terminal (E-11). */
  fallBackToTerminal: () => void;
}

const DEFAULT: TaskViewValue = { view: "terminal", settingChanged: false, fallBackToTerminal: () => undefined };

export const TaskViewContext = createContext<TaskViewValue>(DEFAULT);
export const useTaskViewContext = (): TaskViewValue => useContext(TaskViewContext);
