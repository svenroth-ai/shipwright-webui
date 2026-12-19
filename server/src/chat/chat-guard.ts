/*
 * chat-guard.ts — who may open a chat (FR-01.86, E-8, E-9, AC-1, AC-9).
 *
 * A WebSocket upgrade is a GET that starts a process. The same decision logic as
 * every operator route applies (`lib/operator-route-guard.ts`: Sec-Fetch-Site
 * same-origin when present, the WebUI's own origin otherwise, a missing Origin
 * refused, every refusal audited), reused as-is by running that middleware first.
 * On top: while the trusted-origin policy trusts ANY origin (open profile,
 * HONO_HOST wildcard) the Origin proves nothing, so chat is refused outright, and
 * both chat routes are off unless the `taskView` setting says "chat".
 */
import type { MiddlewareHandler } from "hono";

import { createOperatorRouteGuard, type OperatorRouteAuditSink } from "../lib/operator-route-guard.js";
import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";

export interface ChatGuardDeps {
  policy: TrustedOriginPolicy;
  audit: OperatorRouteAuditSink;
  /** The `taskView` setting, read fresh per request. */
  taskView: () => Promise<"terminal" | "chat" | undefined>;
}

/** Runs before every `/api/chat/*` route. Refusals are HTTP 403 (or 503 when the audit line cannot be written). */
export function createChatGuard(deps: ChatGuardDeps): MiddlewareHandler {
  const operator = createOperatorRouteGuard({ policy: deps.policy, audit: deps.audit });
  return async (c, next) => {
    if (deps.policy.mode === "any") return c.json({ error: "operator_route_refused", reason: "origin_untrusted", detail: "chat is off while any origin is trusted" }, 403);
    let verdict: Response | undefined;
    const reply = await operator(c, async () => {
      // The operator guard passed; the setting decides next, still inside its context.
      if ((await deps.taskView().catch(() => undefined)) !== "chat") {
        verdict = c.json({ error: "chat_disabled" }, 403);
        return;
      }
      await next();
    });
    return verdict ?? reply;
  };
}
