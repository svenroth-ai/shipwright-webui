/*
 * A saved 2.0 draft is begun by `sw start` only. Every other way that would mark
 * it launched or give it a Claude process is refused by the server, through the
 * real wiring: a chat message, the server's start text, Remote Control, and the
 * assistant start route (operator and wake).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { BROWSER } from "../external/assistant-start/start-route.test-fixtures.js";
import { wireAssistantStart } from "../external/assistant-start/wiring.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";
import { installChatRuntime } from "./chat-registry.js";
import { sendAs, TASK_UUID } from "./chat-test-deps.js";
import { wireChat } from "./chat-wiring.js";

vi.mock("../external/assistant-start/folder-trust.js", () => ({ checkFolderTrust: (folder: string) => ({ trusted: true, by: folder }) }));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chat-sw-draft-"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  installChatRuntime(null);
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function setup(over: Partial<ExternalTask> = {}) {
  const row = { taskId: "a", projectId: "p1", cwd: dir, state: "draft", actionId: "new-iterate", title: "x", sessionUuid: TASK_UUID, pluginDirs: [], ...over } as ExternalTask;
  const before = structuredClone(row);
  const patch = vi.fn((_id: string, p: object) => Object.assign(row, p));
  const store = { get: (id: string) => (id === "a" ? row : undefined), refreshRowFromDisk: async () => row, patch, persist: vi.fn(async () => {}) };
  const project = { id: "p1", path: dir, settings: { shipwrightVersion: "2.0" } };
  const projectManager = { getById: () => project, getAll: () => [project] };
  const pty = new PtyManager({ spawn: () => ({}) as PtyHandleApi });
  const spawn = vi.spyOn(pty, "spawn");
  const untouched = () => {
    expect(row).toEqual(before);
    expect(patch).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  };
  return { store, projectManager, pty, untouched };
}

function chat(h: ReturnType<typeof setup>) {
  return wireChat({ app: new Hono(), upgradeWebSocket: (() => () => new Response()) as never, ptyManager: h.pty, store: h.store as never, sessionWatcher: { findByUuid: async () => null } as never, projectManager: h.projectManager as never, config: { registryDir: dir, leadsRoot: dir, claudePastesKeepLast: 5 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1", readSettings: async () => ({ taskView: "chat" }) as never });
}

describe("a saved 2.0 draft is not started outside sw", () => {
  // @covers FR-01.01
  it("a chat message is refused and the task is still a never-started draft", async () => {
    const h = setup();
    const manager = chat(h);
    const refused = await sendAs(manager, "a", { type: "send", text: "hi" });
    expect(refused).toMatchObject({ code: "sw_draft", message: "Launch this draft first." });
    expect(manager.isLive("a")).toBe(false);
    h.untouched();
  });

  // @covers FR-01.01
  it("the server's start text and Remote Control are refused too", async () => {
    const h = setup();
    const manager = chat(h);
    await expect(manager.startFromServer("a", "go")).rejects.toMatchObject({ code: "sw_draft" });
    const refused = vi.fn();
    expect(await manager.startForRemote("a", { refused })).toBe(false);
    expect(refused).toHaveBeenCalledWith("sw_draft");
    h.untouched();
  });

  // @covers FR-01.01
  it.each([undefined, "wake"] as const)("the assistant start route refuses it (lead task kind %s)", async (leadTaskKind) => {
    const h = setup({ claimedBy: "planner", ...(leadTaskKind ? { leadTaskKind } : {}) });
    const start = wireAssistantStart({ store: h.store as never, ptyManager: h.pty, policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: path.join(dir, "leads"), leadwrightCheckoutRoot: undefined, projects: h.projectManager.getAll, readState: () => ({ ok: true, state: { schemaVersion: 1, assistants: { planner: {} as never } } }), audit: () => {} });
    const res = await start.router.request("/api/external/tasks/a/start-in-terminal", { method: "POST", headers: BROWSER });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "shipwright_2_project" });
    h.untouched();
  });
});
