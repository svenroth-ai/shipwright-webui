import { useSyncExternalStore } from "react";

function subscribe(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Whether the browser believes it has a network. A page that is offline says so instead of looking empty. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

/** The stored shell sets this marker when the worker served it because the server could not be reached. */
const STORED_SHELL = 'meta[name="shipwright-offline"]';

/**
 * "offline" = the browser has no network; "unreachable" = the browser is online but the worker opened the stored
 * shell because the server is down; else "online". A page that is not online says so instead of looking empty.
 */
export function useConnection(): "online" | "offline" | "unreachable" {
  const online = useOnline();
  if (!online) return "offline";
  return typeof document !== "undefined" && document.querySelector(STORED_SHELL) ? "unreachable" : "online";
}
