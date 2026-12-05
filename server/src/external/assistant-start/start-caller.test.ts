/*
 * start-caller.test.ts — the verified caller (wake-session WU 4, FR-01.78): set in the request context only after the
 * credential or the browser guards passed, and a route mounted without the start auth refuses instead of guessing it
 * from a header.
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { DAEMON_TOKEN_HEADER, type DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import { createLivenessRouter } from "./liveness-route.js";
import { createStartAuth, startCallerOf } from "./start-auth.js";

const TOKEN = "C".repeat(43);
const verifyToken = (p: string): DaemonTokenCheck => (p === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" });
const pass = async (_c: unknown, next: () => Promise<void>) => next();
const refuse = async (c: { json: (b: unknown, s: number) => Response }) => c.json({ error: "no" }, 403);

function probe(browserGuards: unknown[]) {
  const app = new Hono();
  app.get("/p", createStartAuth({ verifyToken, browserGuards: browserGuards as never }), (c) => c.json({ caller: startCallerOf(c) }));
  return (headers: Record<string, string>) => app.request("/p", { headers });
}

describe("the verified caller", () => {
  // @covers FR-01.78
  it("is daemon after a verified token, operator after every browser guard passed, and never set when a guard refused", async () => {
    expect(await (await probe([refuse])({ [DAEMON_TOKEN_HEADER]: TOKEN })).json()).toEqual({ caller: "daemon" });
    expect(await (await probe([pass, pass])({})).json()).toEqual({ caller: "operator" });
    const refused = await probe([pass, refuse])({});
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { caller?: string }).caller).toBeUndefined();
    expect((await probe([pass])({ [DAEMON_TOKEN_HEADER]: "x".repeat(43) })).status).toBe(403);
  });

  // @covers FR-01.78
  it("a liveness route mounted without the start auth answers 401 caller_unverified, even with a token header", async () => {
    const router = createLivenessRouter({
      store: { get: () => undefined } as never,
      ptyManager: {} as never,
      auth: pass as never,
      leadsRoot: "unused",
      readState: (() => ({ ok: false, reason: "absent" })) as never,
      jsonlExistsOnDisk: async () => false,
    });
    const res = await router.request("/api/external/tasks/t-1/start-in-terminal", { headers: { [DAEMON_TOKEN_HEADER]: TOKEN } });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toBe("caller_unverified");
  });
});
