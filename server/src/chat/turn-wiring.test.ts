import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

import { swTurnGrants } from "../core/sw-turn-grants.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";
import { fakeSpawn } from "./chat-fake-child.js";
import { makeTask } from "./chat-test-deps.js";
import { wireChat } from "./chat-wiring.js";

type Wire = typeof wireChat;

function wired(wire: Wire, env: NodeJS.ProcessEnv, over: Record<string, unknown> = {}) {
  const app = new Hono();
  const dir = mkdtempSync(path.join(os.tmpdir(), "turn-wiring-"));
  const manager = wire({ app, upgradeWebSocket: (() => () => new Response()) as never, ptyManager: new PtyManager({ spawn: () => ({}) as PtyHandleApi }), store: { get: () => undefined, list: () => [] } as never, sessionWatcher: {} as never, projectManager: { getAll: () => [] } as never, config: { registryDir: dir, leadsRoot: dir, claudePastesKeepLast: 5, port: 1 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1", readSettings: async () => ({ taskView: "terminal" }) as never, env, ...over });
  return { app, manager, dir };
}

async function post(env: NodeJS.ProcessEnv): Promise<number> {
  const { app, manager } = wired(wireChat, env);
  const res = await app.request("/api/internal/sw-turns/c1", { method: "POST", body: "{}" });
  manager.killAll();
  return res.status;
}

describe("turn port wiring", () => {
  it("serves it by default, closed to callers without a secret", async () => {
    expect(await post({})).toBe(403);
  });

  it("refuses a socket that is not from this machine, and a local one without the secret", async () => {
    const { app, manager, dir } = wired(wireChat, {});
    const secret = swTurnGrants.forRun("c1", dir, path.join(dir, "p1", "c1", "stamp"), {})!.SHIPWRIGHT_TURN_SECRET!;
    const call = async (remoteAddress: string, headers: Record<string, string>) => {
      const env = { incoming: { socket: { remoteAddress, localAddress: "127.0.0.1" } } };
      return (await app.request("/api/internal/sw-turns/c1", { method: "POST", body: "{}", headers }, env)).status;
    };
    const held = { "x-sw-turn-secret": secret };
    expect(await call("192.0.2.7", held)).toBe(403);
    expect(await call("127.0.0.1", {})).toBe(401);
    expect(await call("127.0.0.1", held)).toBe(400); // admitted: the empty request is what is refused
    manager.killAll();
  });

  it("serves it for 1", async () => {
    expect(await post({ SHIPWRIGHT_SW_TURN_RUNNER: "1" })).toBe(403);
  });

  it("has no route for 0", async () => {
    expect(await post({ SHIPWRIGHT_SW_TURN_RUNNER: "0" })).toBe(404);
  });

  it("gives the port what is known of a step's core without waiting", async () => { // @covers FR-01.86
    let deps: { knownModelCapabilities?(grant: { worktree: string }): unknown } | undefined;
    vi.resetModules();
    vi.doMock("./turn-routes.js", async (orig) => {
      const real = await orig<typeof import("./turn-routes.js")>();
      return { ...real, createSwTurnRoutes: (given: Parameters<typeof real.createSwTurnRoutes>[0]) => { deps = given; return real.createSwTurnRoutes(given); } };
    });
    try {
      const { wireChat: fresh } = await import("./chat-wiring.js");
      wired(fresh, {}).manager.killAll();
      expect(deps?.knownModelCapabilities?.({ worktree: "/never-read" })).toBeNull();
      const { swStepModelCapabilities } = await import("../core/sw-capabilities.js");
      const status = JSON.stringify({ schema_version: 1, changes: [], capabilities: ["runner-model-lines", "runner-outcome-models"] });
      await swStepModelCapabilities("/read-both", async (command) => ({ code: 0, stdout: command === "git" ? "a\n" : status, stderr: "" }));
      expect(deps?.knownModelCapabilities?.({ worktree: "/read-both" })).toEqual({ outcomeModels: true, modelLines: true });
    } finally {
      vi.doUnmock("./turn-routes.js");
      vi.resetModules();
    }
  });

  it("starts the chat of a 1.0 task the same with the port on as with it off", async () => { // @covers FR-01.86
    const fake = fakeSpawn();
    vi.resetModules();
    vi.doMock("./chat-process.js", async (orig) => ({ ...(await orig<typeof import("./chat-process.js")>()), realSpawn: fake.spawn }));
    vi.doMock("./chat-cli.js", async (orig) => ({ ...(await orig<typeof import("./chat-cli.js")>()), chooseCli: () => ({ ok: true, file: "claude", prefix: [], version: null }) }));
    vi.doMock("../external/assistant-start/folder-trust.js", async (orig) => ({ ...(await orig<typeof import("../external/assistant-start/folder-trust.js")>()), checkFolderTrust: () => ({ trusted: true, by: "test" }) }));
    try {
      const { wireChat: fresh } = await import("./chat-wiring.js");
      const cwd = mkdtempSync(path.join(os.tmpdir(), "one-zero-"));
      const task = makeTask({}, cwd);
      const start = async (env: NodeJS.ProcessEnv) => {
        const store = { get: (id: string) => (id === task.taskId ? task : undefined), refreshRowFromDisk: async () => task, list: () => [], patch: vi.fn(), persist: vi.fn() };
        const { manager } = wired(fresh, env, {
          store, sessionWatcher: { findByUuid: async () => ({ mtimeMs: Date.now() - 3_600_000, sizeBytes: 100 }) },
          projectManager: { getAll: () => [{ id: "p1", path: cwd, settings: {} }] },
          readSettings: async () => ({ taskView: "chat", chatRemoteControl: true }),
        });
        manager.remote.settingSaved(true);
        expect(await manager.startForRemote(task.taskId)).toBe(true);
        manager.killAll();
        const call = fake.calls.at(-1)!;
        const { SHIPWRIGHT_SW_TURN_RUNNER: _setting, ...childEnv } = call.opts.env as Record<string, string>;
        return { file: call.file, argv: call.argv, cwd: call.opts.cwd, env: childEnv };
      };
      const off = await start({ SHIPWRIGHT_SW_TURN_RUNNER: "0" });
      const on = await start({});
      expect(fake.calls).toHaveLength(2);
      expect(on).toEqual(off);
    } finally {
      vi.doUnmock("./chat-process.js"); vi.doUnmock("./chat-cli.js"); vi.doUnmock("../external/assistant-start/folder-trust.js");
      vi.resetModules();
    }
  });
});
