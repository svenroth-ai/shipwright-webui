/*
 * TaskViewContext — what the task page decided to show in the centre pane (FR-01.86, E-10, E-12).
 * The default (no provider) is the terminal, so every consumer outside the task page behaves as before.
 */
import { createContext, useContext } from "react";

import type { TaskViewValue } from "../lib/taskViewMode";

export type { TaskViewValue };

const DEFAULT: TaskViewValue = { view: "terminal", settingChanged: false, fallBackToTerminal: () => undefined, showWorkspace: () => undefined, requestReload: () => undefined };

export const TaskViewContext = createContext<TaskViewValue>(DEFAULT);
export const useTaskViewContext = (): TaskViewValue => useContext(TaskViewContext);
