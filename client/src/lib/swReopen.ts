/*
 * swReopen.ts — "Re-open" of a delivered Shipwright 2.0 change: the menus ask here, and the one "New change"
 * dialog in the shell (components/external/SwReopenHost) opens with a reference to the earlier change. The
 * menus cannot own the dialog: a card or a header may be gone or redrawn while it is open.
 */
import { useSyncExternalStore } from "react";

export interface SwReopenRequest {
  projectId: string;
  /** The earlier change. */
  changeId: string;
  title: string;
}

let current: SwReopenRequest | null = null;
const listeners = new Set<() => void>();

function publish(next: SwReopenRequest | null): void {
  current = next;
  for (const l of listeners) l();
}

export const requestSwReopen = (request: SwReopenRequest): void => publish(request);
export const closeSwReopen = (): void => publish(null);

export function useSwReopenRequest(): SwReopenRequest | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => current,
  );
}
