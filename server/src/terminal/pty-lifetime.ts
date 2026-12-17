/*
 * pty-lifetime.ts - what a re-adopted pty's mirror may replay from the task's output log.
 *
 * The log is per task and outlives every pty of it, so it holds earlier lifetimes too. A pty writes LIFETIME_MARK
 * (an unknown private OSC, invisible to every terminal) ahead of its first output; replaying only what follows the
 * last mark keeps a full-screen mode an earlier, killed pty left behind out of the mirror. A log without a mark
 * (written before this existed) replays whole.
 */

export const LIFETIME_MARK = "\x1b]777;shipwright-lifetime\x07";

/** CAN ends an escape sequence the log was cut inside (the host drops output while detached), then SGR reset. */
const SEAL = "\x18\x1b[m";

/** The part of the log the adopted pty's mirror replays, ready to be written; "" / undefined when there is none. */
export function currentLifetime(log: string | undefined): string | undefined {
  if (!log) return log;
  const at = log.lastIndexOf(LIFETIME_MARK);
  const text = at < 0 ? log : log.slice(at + LIFETIME_MARK.length);
  return text ? text + SEAL : "";
}
