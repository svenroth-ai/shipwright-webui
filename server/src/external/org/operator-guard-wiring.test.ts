/*
 * operator-guard-wiring.test.ts — the production chain hands the assistant-start
 * operator-route guard to the Org page's archived restore (WU 14A carried to
 * WU 4A3): createExternalRoutes -> org/mount.ts -> createOrgApiRouter ->
 * registerArchivedRoutes. A dropped hand-off would answer 503
 * `operator_route_unavailable` with every unit test green.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono, type MiddlewareHandler } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { createExternalRoutes } from "../routes.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "wu4a3-guard-wiring-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function appWith(operatorRouteGuard: MiddlewareHandler | undefined): Promise<Hono> {
  const files = new Map<string, string>();
  const store = new SdkSessionsStore("/store/sdk-sessions.json", {
    readFile: async (p) => {
      const hit = files.get(p);
      if (hit === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return hit;
    },
    writeFile: async (p, data) => void files.set(p, data),
    existsSync: (p) => files.has(p),
    mkdirSync: () => {},
    ensureFile: () => {},
  });
  await store.load();
  const assistantStart = operatorRouteGuard
    ? ({ router: new Hono(), livenessRouter: new Hono(), inboxNotices: () => [], launchRefusal: () => null, operatorRouteGuard } as never)
    : undefined;
  const app = new Hono();
  app.route("/", createExternalRoutes({ store, watcher: new SessionWatcher({ projectsDir: dir }), ptyManager: { get: () => undefined }, honoHost: "127.0.0.1", leadsRoot: dir, assistantStart }));
  return app;
}

const restore = (app: Hono) =>
  app.request("/api/org/archived/planner/restore", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev: 1 }) });

describe("the operator-route guard reaches the archived restore through the production chain", () => {
  // @covers FR-01.71
  it("a request on POST /api/org/archived/:id/restore passes through assistantStart.operatorRouteGuard", async () => {
    let reached = 0;
    const app = await appWith(async (c) => {
      reached++;
      return c.json({ guard: "reached" }, 418);
    });
    const res = await restore(app);
    expect(res.status).toBe(418);
    expect(await res.json()).toEqual({ guard: "reached" });
    expect(reached).toBe(1);
  });

  // @covers FR-01.71
  it("with no assistant-start wiring the route fails closed (503), never open", async () => {
    const res = await restore(await appWith(undefined));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "operator_route_unavailable" });
  });
});
