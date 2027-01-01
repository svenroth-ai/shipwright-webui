import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";
import { wireChat } from "./chat-wiring.js";

async function post(env: NodeJS.ProcessEnv): Promise<number> {
  const app = new Hono();
  const dir = mkdtempSync(path.join(os.tmpdir(), "turn-wiring-"));
  const manager = wireChat({ app, upgradeWebSocket: (() => () => new Response()) as never, ptyManager: new PtyManager({ spawn: () => ({}) as PtyHandleApi }), store: { get: () => undefined, list: () => [] } as never, sessionWatcher: {} as never, projectManager: { getAll: () => [] } as never, config: { registryDir: dir, leadsRoot: dir, claudePastesKeepLast: 5, port: 1 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1", readSettings: async () => ({ taskView: "terminal" }) as never, env });
  const res = await app.request("/api/internal/sw-turns/c1", { method: "POST", body: "{}" });
  manager.killAll();
  return res.status;
}

describe("turn port wiring", () => {
  it("has no route while the setting is off", async () => {
    expect(await post({})).toBe(404);
  });

  it("serves it, closed to callers without a secret, while the setting is on", async () => {
    expect(await post({ SHIPWRIGHT_SW_TURN_RUNNER: "1" })).toBe(403);
  });
});
