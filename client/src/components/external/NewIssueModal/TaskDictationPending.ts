import { createContext, useCallback, useContext, useRef } from "react";

/** Only fields inside the current new-task form can register pending dictation. */
interface TaskDictationState {
  update: (field: symbol, pending: boolean) => void;
  submitting: boolean;
  canStart: () => boolean;
}
export const TaskDictationPending = createContext<TaskDictationState | null>(null);

export function useTaskDictationPending() {
  const context = useContext(TaskDictationPending);
  const update = context?.update;
  const field = useRef(Symbol("task field"));
  const onPendingChange = useCallback((pending: boolean) => update?.(field.current, pending), [update]);
  return { onPendingChange, active: !context?.submitting, canStart: context?.canStart };
}
