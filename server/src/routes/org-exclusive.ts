/*
 * routes/org-exclusive.ts — one operator write per key at a time, across every tab and device of this server
 * (assistant-sessions WU 7 for the item decisions, WU 12 for the watch control and the carry-over fix).
 *
 * The CLI call is not aborted when a client drops, so a second request while one runs is answered 409
 * `decision_in_progress` instead of starting a second CLI call. The key is released when the CLI process is REALLY
 * gone (`onClosed`), not when its promise settles: a deadline or output-cap kill settles the call before the tree kill
 * has ended the child, and a retry then ran a second write next to the dying first one (WU 7 3f-bis, fixed in WU 12).
 * A hold cap frees a key whose child never reports its end (the same trade as the skill-check slot, `org-assistant-
 * wizard.ts`: on Windows a descendant of an exited CLI is out of reach; Leadwright's own lock is then the only guard).
 */

import type { Context } from "hono";

import type { LeadwrightCliOutcome } from "../core/leadwright-cli-client.js";

/** How long a key stays held at most when the child's end is never reported. */
export const EXCLUSIVE_HOLD_CAP_MS = 2 * 60_000;

/** What `operatorCall` reports back so the key can follow the process, not the promise. */
export interface CliLifecycle {
  /** Pass to the CLI call as `onClosed`: the child is really gone. */
  onClosed(): void;
  /** The call settled: only a killed child (a transport failure whose outcome is unknown) may still be alive. */
  onSettled(outcome: LeadwrightCliOutcome): void;
}

export function createExclusive(holdCapMs = EXCLUSIVE_HOLD_CAP_MS) {
  const held = new Set<string>();
  return async function exclusive(c: Context, key: string, run: (life: CliLifecycle) => Promise<Response>): Promise<Response> {
    if (held.has(key)) return c.json({ error: "decision_in_progress", retryable: true }, 409);
    held.add(key);
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      clearTimeout(cap);
      held.delete(key);
    };
    const cap = setTimeout(release, holdCapMs);
    cap.unref?.();
    let settled = false;
    try {
      const response = await run({
        onClosed: release,
        onSettled: (outcome) => {
          settled = true;
          if (!(outcome.kind === "transport_failed" && outcome.outcomeUnknown)) release();
        },
      });
      if (!settled) release(); // the run never reached a CLI call: nothing can still be running
      return response;
    } catch (err) {
      release();
      throw err;
    }
  };
}
