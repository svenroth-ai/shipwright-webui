/*
 * turn-process.ts — how a step's client is started and ended (FR-01.86): under the guard (turn-guard.py) so that
 * nothing it starts outlives the step or the server, and ended with retries that give up honestly.
 */
import { fileURLToPath } from "node:url";

import type { ChatProcess } from "./chat-process.js";

const GUARD = fileURLToPath(new URL("./turn-guard.py", import.meta.url));
export const KILL_RETRY_MS = 2_000;
export const KILL_TRIES = 5;

/** The client's program and arguments, wrapped in the guard. */
export function guarded(file: string, args: string[]): { file: string; args: string[] } {
  return { file: process.platform === "win32" ? "python" : "python3", args: ["-I", GUARD, file, ...args] };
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
    // POSIX: the guard is asked first; it also reaches what left its process group.
    if (tries === 0 && process.platform !== "win32" && p.pid) {
      p.endStdin();
      try { process.kill(p.pid, "SIGTERM"); } catch { p.kill(); }
    } else p.kill();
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
