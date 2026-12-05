/*
 * start-auth.ts — who may start an assistant task (assistant-sessions WU 4A1,
 * brief 2b.3 and 5c).
 *
 * Two callers, decided by the presence of Leadwright's daemon token header:
 *   - Leadwright's daemon sends `x-leadwright-daemon-token`; the token is
 *     verified against `daemon.token` (re-read every call, timing-safe,
 *     core/leadwright-daemon-token.ts). A wrong token, or a token file that
 *     cannot be used, is refused (403); it never falls back to the browser
 *     path. The daemon path needs no content type: the route reads no body.
 *   - Otherwise it is the operator's own browser page: first the org write
 *     guard (refuses a cross-site / same-site request, requires a JSON
 *     content type on POST; the cheaper refusal first, WU B2 doubt review),
 *     then the operator-route guard (WU B2: a present `Sec-Fetch-Site` must be same-origin,
 *     and an Origin the server's CORS policy trusts is required; every
 *     call audited with its User-Agent). The policy is the SAME object the
 *     CORS middleware uses (server/src/index.ts).
 *
 * Plain-http Tailscale (operator decision 2026-12-01, WU 4A3): browsers send
 * Sec-Fetch-Site only to secure origins (HTTPS or localhost), so a phone on
 * plain http sends none. The operator-route guard then accepts the Origin alone
 * when it is exactly one of the WebUI's own origins (operator decision
 * 2026-12-02); a PRESENT Sec-Fetch-Site must still be same-origin.
 *
 * Neither path is an authentication against a process of the same OS user:
 * such a process can read the token file or forge both browser headers
 * (recorded in WU B2's ADR and LW T's ADR).
 */
import type { MiddlewareHandler } from "hono";
import { every } from "hono/combine";

import { DAEMON_TOKEN_HEADER, type DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";

export type StartCaller = "daemon" | "operator";

declare module "hono" {
  interface ContextVariableMap {
    /** Set by `createStartAuth` once the caller has PASSED its checks (wake-session WU 4); absent otherwise. */
    startCaller?: StartCaller;
  }
}

/**
 * The caller `createStartAuth` verified for this request, or null when the route
 * was reached without it (a route mounted without the middleware): never a guess
 * from the presence of a header, so a handler can refuse instead of trusting one.
 */
export const startCallerOf = (c: { get(key: "startCaller"): StartCaller | undefined }): StartCaller | null => c.get("startCaller") ?? null;

export interface StartAuthDeps {
  verifyToken: (presented: string) => DaemonTokenCheck;
  /** The browser chain: orgWriteGuard, then the operator-route guard. */
  browserGuards: MiddlewareHandler[];
}

/**
 * The caller is the daemon when the token header is present and VERIFIED, else the
 * operator's browser once both guards passed; the verified caller is set in the
 * request context (`startCallerOf`). Nothing is set on a refusal.
 */
export function createStartAuth(deps: StartAuthDeps): MiddlewareHandler {
  return async (c, next) => {
    const presented = c.req.header(DAEMON_TOKEN_HEADER);
    if (presented !== undefined) {
      const check = deps.verifyToken(presented);
      if (!check.ok) {
        // The message may name the token file and the account: server log only.
        console.warn(`[assistant-start] daemon token refused (${check.reason}): ${check.message}`);
        return c.json({ error: "daemon_token_refused", reason: check.reason }, 403);
      }
      c.set("startCaller", "daemon");
      return next();
    }
    return every(...deps.browserGuards)(c, async () => {
      c.set("startCaller", "operator");
      await next();
    });
  };
}
