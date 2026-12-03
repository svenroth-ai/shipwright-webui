/*
 * routes/org-cli-read-gate.ts — the two brakes in front of every org GET that
 * runs a Leadwright process (assistant-sessions WU 14A, carried over as a MUST
 * from the WU 14B doubt review).
 *
 * `orgWriteGuard` lets every GET through and the host allowlist checks only
 * the bind host, so before this gate any website open in the operator's
 * browser could make this server spawn `node bin/leadwright.mjs` (and, for
 * control-status, Python) by pointing an <img src> at the route, as often as
 * it liked, each child living up to 45 s.
 *
 *   - `cliReadSiteGuard` refuses a request the browser marks
 *     `Sec-Fetch-Site: cross-site` or `same-site`, or that carries `Origin: null` (another website, another
 *     localhost port) with 403 `cross_site_refused` before the handler runs.
 *     Exactly those two values (operator decision 2026-12-01, plain http over
 *     Tailscale): `same-origin`, `none`, any other value, and a request with
 *     no Fetch Metadata at all (a non-browser caller, or a plain-http origin a
 *     browser sends no metadata to) pass. Not an authentication.
 *   - `createCliReadLimiter` coalesces: while one run for a (command, id)
 *     key is in flight, a second request for the same key shares its result
 *     instead of starting another child. Distinct keys run in parallel up to
 *     a small global cap; past it the call is refused at once with 429
 *     `leadwright_busy` (retryable) instead of queueing children.
 *
 * Only reads go through the limiter: a write must never be answered with
 * another caller's result. The cap counts runs, not OS processes: a timed-out
 * run frees its slot when its promise settles, before the killed child has
 * exited, and a Python grandchild of control-status is bounded by
 * Leadwright's own timeout, not by this gate.
 */

import type { MiddlewareHandler } from "hono";

export const cliReadSiteGuard: MiddlewareHandler = async (c, next) => {
  const site = c.req.header("sec-fetch-site");
  // `Origin: null` (a sandboxed frame, a privacy redirect) is no page of ours either (WU 7 3f-bis, WU 12).
  if (site === "cross-site" || site === "same-site" || c.req.header("origin") === "null") return c.json({ error: "cross_site_refused" }, 403);
  return next();
};

/** How many Leadwright read processes may run at once across all keys. */
export const DEFAULT_CLI_READ_MAX_IN_FLIGHT = 4;

export type CliReadSlot<T> = { ok: true; value: T } | { ok: false; busy: true };

export interface CliReadLimiter {
  /** Runs `fn` for `key`, or joins the run already in flight for it; refuses when the cap is reached. */
  run<T>(key: string, fn: () => Promise<T>): Promise<CliReadSlot<T>>;
  /** Number of runs in flight right now (for tests and logs). */
  inFlight(): number;
}

export function createCliReadLimiter(maxInFlight = DEFAULT_CLI_READ_MAX_IN_FLIGHT): CliReadLimiter {
  const running = new Map<string, Promise<unknown>>();
  return {
    async run<T>(key: string, fn: () => Promise<T>): Promise<CliReadSlot<T>> {
      const joined = running.get(key);
      if (joined !== undefined) return { ok: true, value: (await joined) as T };
      if (running.size >= maxInFlight) return { ok: false, busy: true };
      const started = (async () => fn())();
      running.set(key, started);
      try {
        return { ok: true, value: await started };
      } finally {
        // Only the run that registered the key removes it (a later run of the same key is a new entry).
        if (running.get(key) === started) running.delete(key);
      }
    },
    inFlight: () => running.size,
  };
}

/**
 * The key of one CLI read: the command and the assistant it reads, plus its deadline when it has its own. NUL cannot
 * occur in either. A caller with a shorter deadline (the Inbox's 2.5 s list read) must not join a run that keeps the
 * default 45 s one, nor the other way round: a joined caller inherits the first caller's deadline (WU 7 3f-bis).
 */
export function cliReadKey(args: string[], timeoutMs?: number): string {
  return timeoutMs === undefined ? args.join("\u0000") : `${args.join("\u0000")}\u0000\u0000timeout=${timeoutMs}`;
}
