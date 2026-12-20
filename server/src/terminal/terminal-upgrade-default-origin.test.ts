/* FR-01.31 E-12: a terminal route set built WITHOUT an origin check refuses every upgrade (fails closed). */
import { describe, it, expect } from "vitest";
import { Hono } from "hono";

import { createTerminalRoutes } from "./routes.js";
import { PtyManager } from "./pty-manager.js";

type Factory = (c: unknown) => Promise<unknown>;

function upgradeOf(allowedOrigins?: (origin: string | null) => boolean): Factory {
  let captured: Factory | undefined;
  const upgradeWebSocket = ((factory: Factory) => {
    captured = factory;
    return async () => undefined;
  }) as never;
  const store = { get: () => undefined } as never;
  createTerminalRoutes({ store, ptyManager: new PtyManager({ spawn: () => { throw new Error("no spawn"); }, watchdogEnabled: false }), upgradeWebSocket, ...(allowedOrigins ? { allowedOrigins } : {}) })(new Hono());
  return captured!;
}
const ctx = (origin: string | undefined) => ({ req: { param: () => "t1", header: (n: string) => (n.toLowerCase() === "origin" ? origin : undefined) } });

// @covers FR-01.31
describe("terminal upgrade origin check without a supplied policy (E-12)", () => {
  it("refuses a loopback Origin, a foreign Origin and a missing Origin", async () => {
    const upgrade = upgradeOf();
    for (const origin of ["http://localhost:5173", "http://127.0.0.1:3847", "http://evil.example", undefined]) {
      await expect(upgrade(ctx(origin)), String(origin)).rejects.toThrow("origin_not_allowed");
    }
  });
  it("with a supplied check the upgrade goes past the origin check (the next refusal is the unknown task)", async () => {
    await expect(upgradeOf(() => true)(ctx("http://localhost:5173"))).rejects.toThrow("task_not_found");
  });
});
