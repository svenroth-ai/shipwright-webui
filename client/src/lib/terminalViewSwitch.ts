/*
 * terminalViewSwitch - the close reason the server gives a terminal socket when the task is switched from the
 * terminal to the chat (FR-01.86, unit 4). `useTerminalSocket` must NOT reconnect on it (a reconnect would create
 * a new shell while the stored view is the chat); it announces the switch on `window` instead, and `useTaskView`
 * re-reads the task so the tab follows the stored view. Mirror of server/src/terminal/ws-sockets.ts (code 4001).
 */
export const VIEW_SWITCHED_CLOSE_CODE = 4001;
export const VIEW_SWITCHED_CLOSE_REASON = "view_switched";
export const VIEW_SWITCHED_EVENT = "shipwright:task-view-switched";

/** True (and the switch announced) when this close event is the server's `view_switched` close: the caller must not reconnect. */
export function handleViewSwitchedClose(evt: unknown, taskId: string | null): boolean {
  const e = evt as { code?: number; reason?: string } | undefined;
  if (e?.code !== VIEW_SWITCHED_CLOSE_CODE || e.reason !== VIEW_SWITCHED_CLOSE_REASON) return false;
  if (taskId) window.dispatchEvent(new CustomEvent(VIEW_SWITCHED_EVENT, { detail: { taskId } }));
  return true;
}
