/*
 * terminalViewSwitch - the close reason the server gives a terminal socket when the task is switched from the
 * terminal to the chat (FR-01.86, unit 4). `useTerminalSocket` must NOT reconnect on it (a reconnect would create
 * a new shell while the stored view is the chat); it announces the switch on `window` instead, and `useTaskView`
 * re-reads the task so the tab follows the stored view. Mirror of server/src/terminal/ws-sockets.ts (code 4001).
 */
export const VIEW_SWITCHED_CLOSE_CODE = 4001;
export const VIEW_SWITCHED_CLOSE_REASON = "view_switched";
export const VIEW_SWITCHED_EVENT = "shipwright:task-view-switched";
/** Raised by `useTaskView` when the re-read after a `view_switched` close says the task is still shown as a terminal (another tab flipped it back). */
export const VIEW_STILL_TERMINAL_EVENT = "shipwright:task-view-still-terminal";

/** True (and the switch announced) when this close event is the server's `view_switched` close: the caller must not reconnect. */
export function handleViewSwitchedClose(evt: unknown, taskId: string | null): boolean {
  const e = evt as { code?: number; reason?: string } | undefined;
  if (e?.code !== VIEW_SWITCHED_CLOSE_CODE || e.reason !== VIEW_SWITCHED_CLOSE_REASON) return false;
  if (taskId) window.dispatchEvent(new CustomEvent(VIEW_SWITCHED_EVENT, { detail: { taskId } }));
  return true;
}

/** The reasons of the same close code for a task whose terminal is refused for a chat reason (R-16c); mirror of server/src/terminal/pty-gate-compose.ts. */
export const CHAT_REFUSAL_REASONS = ["chat_view", "chat_session_running", "view_switching"] as const;

/** Per-mount state of the view closes: `latched` after the switch to the chat (no revive path may open a socket), `refused` counts refusals so the retry backs off. */
export interface ViewCloseState {
  latched: boolean;
  stopResume?: () => void;
  refused: number;
}
export const freshViewCloseState = (): ViewCloseState => ({ latched: false, refused: 0 });

/**
 * One call for every close of the terminal socket. True: the caller must not schedule a reconnect now (the switch to the chat: latched
 * until the pane is mounted afresh). A chat refusal returns false after raising the attempt counter (`setAttempt`), so the ordinary
 * backoff escalates instead of restarting at 200 ms each time (the socket opened before the server closed it); the task is re-read
 * and the tab drops a frozen terminal setting (event `refused`).
 */
export function onViewClose(evt: unknown, taskId: string | null, state: ViewCloseState, setAttempt: (n: number) => void, resume?: () => void): boolean {
  if (handleViewSwitchedClose(evt, taskId)) {
    state.latched = true;
    state.stopResume?.();
    // The re-read said the task is still a terminal: unlatch and let the ordinary backoff reconnect (the pane is not dead).
    const on = (e: Event) => {
      if ((e as CustomEvent<{ taskId?: string }>).detail?.taskId !== taskId) return;
      state.stopResume?.();
      state.latched = false;
      resume?.();
    };
    window.addEventListener(VIEW_STILL_TERMINAL_EVENT, on);
    state.stopResume = () => { window.removeEventListener(VIEW_STILL_TERMINAL_EVENT, on); state.stopResume = undefined; };
    return true;
  }
  const e = evt as { code?: number; reason?: string } | undefined;
  if (e?.code !== VIEW_SWITCHED_CLOSE_CODE || !(CHAT_REFUSAL_REASONS as readonly string[]).includes(e.reason ?? "")) return false;
  setAttempt(state.refused++);
  if (taskId) window.dispatchEvent(new CustomEvent(VIEW_SWITCHED_EVENT, { detail: { taskId, refused: true } }));
  return false;
}
