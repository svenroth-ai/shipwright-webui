/*
 * useTakeOver — "Take over here" for a read-only terminal tab (FR-01.28,
 * iterate-2026-12-20-terminal-take-over).
 *
 * The tab asks the server for the writer slot with `{type:"take-writer"}`. The
 * answer arrives as the existing `writer-promoted` envelope, which the socket hook
 * turns into `role === "writer"`. Two things happen only on a role gained THIS way:
 *
 *   - the new writer sends its size and exactly ONE `redraw` (CLAUDE.md rule 29: the
 *     repaint is a `redraw`, never folded into `resize`), because the terminal still
 *     has the former writer's size and no replay settles on a take over;
 *   - nothing else. This hook never types into the pty and never touches the launch
 *     coordinator: a launch command goes out only after an explicit click on a
 *     launch control (CLAUDE.md rule 19), and `useAutoLaunch` reads the role for
 *     that, not this hook.
 *
 * A role gained without the button (the previous writer closed: `writer-promoted`
 * with no request from here) is left exactly as before.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { UseTerminalSocketResult } from "../../hooks/useTerminalSocket";

/** Double-tap guard and "the request went unanswered" horizon, in one number. */
export const TAKE_OVER_BUSY_MS = 2000;

export interface TakeOverControl {
  /** Ask for the writer slot; a no-op unless this tab is a connected reader. */
  run: () => void;
  /** True for a moment after a press, so a double tap sends one request. */
  busy: boolean;
}

type SocketLike = Pick<UseTerminalSocketResult, "ready" | "role" | "send">;

export function useTakeOver(socket: SocketLike, syncSizeNow: () => boolean): TakeOverControl {
  const { ready, role, send } = socket;
  const [busy, setBusy] = useState(false);
  const requestedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRef = useRef(syncSizeNow);
  syncRef.current = syncSizeNow;

  const settle = useCallback(() => {
    requestedRef.current = false;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    setBusy(false);
  }, []);

  const run = useCallback(() => {
    if (!ready || role !== "reader" || requestedRef.current) return;
    requestedRef.current = true;
    setBusy(true);
    send({ type: "take-writer" });
    timerRef.current = setTimeout(settle, TAKE_OVER_BUSY_MS);
  }, [ready, role, send, settle]);

  useEffect(() => {
    if (role !== "writer" || !requestedRef.current) return;
    syncRef.current();
    send({ type: "redraw" });
    settle();
  }, [role, send, settle]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  return { run, busy };
}
