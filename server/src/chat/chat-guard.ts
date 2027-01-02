/*
 * chat-guard.ts — who may open a chat (FR-01.86, E-8, E-9, AC-1, AC-9).
 *
 * A WebSocket upgrade is a GET that starts a process. The same decision logic as
 * every operator route applies (`lib/operator-route-guard.ts`: Sec-Fetch-Site
 * same-origin when present, the WebUI's own origin otherwise, a missing Origin
 * refused, every refusal audited), reused as-is by running that middleware first.
 * On top: while the trusted-origin policy trusts ANY origin (open profile,
 * HONO_HOST wildcard) the Origin proves nothing, so chat is refused outright, and
 * both chat routes are off unless the `taskView` setting says "chat". One exception:
 * the chat of a Shipwright 2.0 change, which its page opens with "Open as chat".
 */
import type { Context, MiddlewareHandler } from "hono";

import { createOperatorRouteGuard, type OperatorRouteAuditSink } from "../lib/operator-route-guard.js";
import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { isImageRead, imageReadVerdict } from "./chat-image-route.js";
import { isPictureRead } from "./chat-picture-route.js";
import { settingAllowsChat } from "./task-view.js";

export interface ChatGuardDeps {
  policy: TrustedOriginPolicy;
  audit: OperatorRouteAuditSink;
  /** The `taskView` setting, read fresh per request. */
  creatorContent?: boolean;
  taskView: () => Promise<"terminal" | "chat" | undefined>;
  /** True for a change of a 2.0 project: its chat opens whatever the setting says. Every other check stays. */
  swChange?: (taskId: string) => boolean;
  /** True for a change id of a 2.0 project: one that cannot be read just now is "not found", not "switched off". */
  swProjectChange?: (taskId: string) => boolean;
}

/** The `:taskId` of `/api/chat/:taskId/...`, decoded as the route itself reads it; "" where there is none. */
function routeTaskId(c: Context): string {
  const segment = /^\/api\/chat\/([^/]+)\//.exec(c.req.path)?.[1] ?? "";
  try {
    return decodeURIComponent(segment);
  } catch {
    return "";
  }
}

/** Runs before every `/api/chat/*` route. Refusals are HTTP 403 (or 503 when the audit line cannot be written). */
export function createChatGuard(deps: ChatGuardDeps): MiddlewareHandler {
  const operator = createOperatorRouteGuard({ policy: deps.policy, audit: deps.audit });
  const settingRefusal = async (c: Context): Promise<Response | undefined> => {
    const taskId = routeTaskId(c);
    if (deps.swChange?.(taskId) || settingAllowsChat(await deps.taskView().catch(() => undefined))) return undefined;
    return deps.swProjectChange?.(taskId) ? c.json({ error: "task_not_found" }, 404) : c.json({ error: "chat_disabled" }, 403);
  };
  return async (c, next) => {
    if (deps.policy.mode === "any") return c.json({ error: "operator_route_refused", reason: "origin_untrusted", detail: "chat is off while any origin is trusted" }, 403);
    if (isImageRead(c) || isPictureRead(c) || (deps.creatorContent && c.req.method === "GET" && /^\/api\/org\/skill-creator\/chat\/[^/]+\/(?:image|picture)\/[^/]+$/.test(c.req.path))) { // an <img> request: no Origin, and over plain http no Sec-Fetch-Site (R-9); every other half stays
      const refused = imageReadVerdict(c);
      if (refused) return refused;
      return (await settingRefusal(c)) ?? next();
    }
    let verdict: Response | undefined;
    const reply = await operator(c, async () => {
      // The operator guard passed; the setting decides next, still inside its context.
      verdict = await settingRefusal(c);
      if (verdict) return;
      await next();
    });
    return verdict ?? reply;
  };
}

/**
 * The same decision as `createChatGuard`'s origin half, for a route that is not a chat route but may START a chat (the task launch,
 * FR-01.86 unit 3): true only when the policy does not trust any origin and the operator route guard passes the request. A refusal
 * (or an audit line that cannot be written) answers false, never an error: the caller then takes its non-chat path.
 */
export function createChatOriginVerdict(deps: Pick<ChatGuardDeps, "policy" | "audit">): (c: Context) => Promise<boolean> {
  const operator = createOperatorRouteGuard({ policy: deps.policy, audit: deps.audit });
  return async (c) => {
    if (deps.policy.mode === "any") return false;
    let passed = false;
    try {
      await operator(c, async () => {
        passed = true;
      });
    } catch {
      return false;
    }
    return passed;
  };
}
