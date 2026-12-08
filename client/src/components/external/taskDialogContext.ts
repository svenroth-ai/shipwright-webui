/*
 * The page-level task dialogs (see TaskDialogHost). Kept apart from the host so
 * that asking for the context pulls in no dialog.
 */
import { createContext, useContext } from "react";

import type { ExternalTask } from "../../lib/externalApi";

export interface TaskDialogs {
  edit: (task: ExternalTask) => void;
  confirmDelete: (task: ExternalTask, run: () => void) => void;
  confirmEndSession: (title: string, run: () => void) => void;
}

export const TaskDialogContext = createContext<TaskDialogs | null>(null);

export const useTaskDialogs = () => useContext(TaskDialogContext);
