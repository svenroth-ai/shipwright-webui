import { createContext, useCallback, useContext, useRef } from "react";

/** Only fields inside the current new-task form can register pending dictation. */
export const TaskDictationPending = createContext<((field: symbol, pending: boolean) => void) | null>(null);

export function useTaskDictationPending() {
  const update = useContext(TaskDictationPending);
  const field = useRef(Symbol("task field"));
  return useCallback((pending: boolean) => update?.(field.current, pending), [update]);
}
