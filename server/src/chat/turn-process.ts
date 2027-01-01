/*
 * turn-process.ts — how a step's client is started and ended (FR-01.86): under the guard (turn-guard.py) so that
 * nothing it starts outlives the step or the server, and ended with retries that give up honestly.
 */
import { fileURLToPath } from "node:url";

import type { ChatProcess } from "./chat-process.js";

const GUARD = fileURLToPath(new URL("./turn-guard.py", import.meta.url));
/** Five tries: given up only after the guard's own grace (chat-process.ts). */
export const KILL_RETRY_MS = 4_000;
export const KILL_TRIES = 5;

/** Between two tries for a step ending `marginMs` before the core's deadline: given up with time to spare. */
export const killRetryMsWithin = (marginMs: number): number => Math.min(KILL_RETRY_MS, Math.floor(marginMs / (KILL_TRIES + 3)));

/**
 * The client's program and arguments, wrapped in the guard. `python` and `file` are absolute paths: the guard runs in
 * the step's working copy, which Windows would search for a bare name.
 */
export function guarded(python: string, file: string, args: string[]): { file: string; args: string[] } {
  return { file: python, args: ["-I", GUARD, String(process.pid), file, ...args] };
}

/**
 * Ends the process and tries again while it has not exited. `gaveUp` resolves after the last try without an exit; the
 * tries go on behind it.
 */
export function processEnder(proc: () => ChatProcess, retryMs = KILL_RETRY_MS): { end(): void; gaveUp: Promise<"gave_up">; clear(): void } {
  let timer: NodeJS.Timeout | undefined;
  let tries = 0;
  let giveUp: (v: "gave_up") => void = () => undefined;
  const gaveUp = new Promise<"gave_up">((resolve) => { giveUp = resolve; });
  const attempt = (): void => {
    const p = proc();
    if (p.hasExited) return clearInterval(timer);
    p.kill(); // a guarded process is asked first, on every try (chat-process.ts)
    if (++tries === KILL_TRIES) giveUp("gave_up");
  };
  return {
    gaveUp,
    end() {
      if (timer) return;
      timer = setInterval(attempt, retryMs);
      timer.unref?.();
      attempt();
    },
    clear: () => clearInterval(timer),
  };
}
