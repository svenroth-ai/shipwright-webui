import { useIsMutating } from "@tanstack/react-query";

export type TriageWrite = "snooze" | "dismiss" | "promote" | "amend";

/** Mutation key of one kind of triage write in one project. */
export const triageWriteKey = (projectId: string, kind: TriageWrite) => ["triage", "write", projectId, kind] as const;

/** Mutation key shared by `useSnoozeTriageItem` and this guard. */
export const snoozeMutationKey = (projectId: string) => triageWriteKey(projectId, "snooze");

/** True while any snooze for this project is in flight (guards the Dismiss button). */
export function useSnoozePending(projectId: string): boolean {
  return useIsMutating({ mutationKey: snoozeMutationKey(projectId) }) > 0;
}

/**
 * True while any write for this one item is in flight. Read from the mutation
 * cache, so a form that was rebuilt (the device was turned, a row remounted)
 * cannot send the same change a second time.
 */
export function useTriageWritePending(projectId: string, itemId: string): boolean {
  return (
    useIsMutating({
      mutationKey: ["triage", "write", projectId],
      predicate: (m) => (m.state.variables as { triageId?: string } | undefined)?.triageId === itemId,
    }) > 0
  );
}
