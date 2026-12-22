/*
 * chat-wiring.test.ts — the one-writer rule at every entry point (FR-01.86, AC-8,
 * E-5, E-6, E-12): the gate composition (the chat gate is installed FIRST, the
 * assistant wiring second, and its gate is composed with the chat verdict; the
 * reverse order is not supported and the index.ts source order is pinned), the
 * launch/fork refusal, the Claude-spawn routes that skip the gate, and the
 * lifecycle hooks.
 */
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import type { LeadwrightStateResult } from "../core/leadwright-state-reader.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { wireAssistantStart } from "../external/assistant-start/wiring.js";
import { makeLeadsFixture, type LeadsFixture } from "../external/assistant-start/assistant-start.test-fixtures.js";
import { BROWSER, harness as startHarness, TOKEN } from "../external/assistant-start/start-route.test-fixtures.js";
import { registerTasksLifecycle } from "../external/tasks/lifecycle.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { composeChatGate } from "../terminal/pty-gate-compose.js";
import { PtyCreateRefusedError } from "../terminal/pty-create-gate.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";
import { installChatRuntime, chatSessionRefusal, endChatForTask } from "./chat-registry.js";
import { liveChatOf } from "../external/_shared/live-chat.js";

const fakePty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
const live = new Set<string>();
const ended: [string, string][] = [];
const probe = { isLive: (id: string) => live.has(id), endTask: (id: string, r: string) => void ended.push([id, r]) };
let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "chat-wiring-")); live.clear(); ended.length = 0; installChatRuntime(probe as never); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { installChatRuntime(null); rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

const state: LeadwrightStateResult = { ok: true, state: { schemaVersion: 1, assistants: {} } };
const task = { taskId: "t1", sessionUuid: "u", title: "x", state: "draft" } as ExternalTask;
const store = () => ({ get: (id: string) => (id === "t1" ? task : undefined), refreshRowFromDisk: vi.fn(), patch: vi.fn(), persist: vi.fn() });
const writeTasks = (sessions: Record<string, unknown>) => writeFileSync(path.join(dir, "sdk-sessions.json"), JSON.stringify({ schemaVersion: 4, sessions }));
const wire = (mgr: PtyManager) => wireAssistantStart({ store: store() as never, ptyManager: mgr, policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: path.join(dir, "leads"), leadwrightCheckoutRoot: undefined, readState: () => state, audit: () => {} });

describe("the pty create gate is composed, never replaced (E-5)", () => {
  it("compose first, the assistant wiring second (the order index.ts uses): a live chat refuses a shell and a spawn, a quiet task does not", () => { // @covers FR-01.86
    const mgr = new PtyManager({ spawn: () => fakePty() });
    writeTasks({ t1: { taskId: "t1" } });
    composeChatGate(mgr as never, probe);
    wire(mgr);
    live.add("t1");
    expect(mgr.refusesShellCreate("t1")).toBe(true);
    expect(() => mgr.spawn("t1", { cwd: dir, shell: "bash" })).toThrow(PtyCreateRefusedError);
    live.clear();
    expect(mgr.refusesShellCreate("t1")).toBe(false);
  });

  it("the assistant verdict still refuses when no chat runs, and a live chat refuses on top of it", () => { // @covers FR-01.86
    const mgr = new PtyManager({ spawn: () => fakePty() });
    writeTasks({ t1: { taskId: "t1", claimedBy: "planner" } });
    composeChatGate(mgr as never, probe);
    wireAssistantStart({ store: store() as never, ptyManager: mgr, policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: path.join(dir, "leads"), leadwrightCheckoutRoot: undefined, readState: () => ({ ok: true, state: { schemaVersion: 1, assistants: { planner: {} as never } } }), audit: () => {} });
    expect(mgr.refusesShellCreate("t1")).toBe(true);
    live.add("t1");
    expect(mgr.refusesShellCreate("t1")).toBe(true);
  });

  it("a Claude spawn that skips the gate is refused while a chat is live, but an existing pty is handed back", () => { // @covers FR-01.86
    const mgr = new PtyManager({ spawn: () => fakePty() });
    composeChatGate(mgr as never, probe);
    mgr.spawn("t1", { cwd: dir, shell: "bash" });
    live.add("t1");
    expect(() => mgr.spawn("t1", { cwd: dir, shell: "bash" })).not.toThrow(); // idempotent ensure of the terminal that already exists
    expect(() => mgr.spawn("t2", { cwd: dir, shell: "bash" })).not.toThrow(); // another task
    live.add("t3");
    expect(() => mgr.spawn("t3", { cwd: dir, shell: "bash", claude: { program: "claude.exe", argv: [] } } as never)).toThrow(PtyCreateRefusedError);
  });

  it("killing a task's processes (delete, project cascade, terminal close) ends its chat too (E-12)", async () => {  // @covers FR-01.86
    const mgr = new PtyManager({ spawn: () => fakePty() });
    composeChatGate(mgr as never, probe);
    await mgr.kill("t9");
    expect(ended).toEqual([["t9", "stopped"]]);
  });
});

describe("launch, resume, relaunch and fork (E-5)", () => {
  it("the launch refusal answers chat_session_running for a task with a live chat and null otherwise", () => { // @covers FR-01.86
    const w = wire(new PtyManager({ spawn: () => fakePty() }));
    expect(w.launchRefusal(task)).toBeNull();
    live.add("t1");
    expect(w.launchRefusal(task)).toBe("chat_session_running");
  });
});

describe("start-in-terminal and the lifecycle", () => {
  let fx: LeadsFixture;
  beforeEach(() => { fx = makeLeadsFixture(); });
  afterEach(() => fx.cleanup());

  it("start-in-terminal is refused with 409 chat_session_running and nothing spawns", async () => { // @covers FR-01.86
    const h = startHarness(fx, {});
    // the harness task id is fixed: every id is live
    installChatRuntime({ isLive: () => true, endTask: () => undefined });
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN, ...BROWSER });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("chat_session_running");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  it("close and backlog end the chat of the task (E-12)", async () => { // @covers FR-01.86
    const rows = new Map<string, ExternalTask>([["a", { taskId: "a", state: "active", title: "x" } as ExternalTask], ["b", { taskId: "b", state: "active", title: "x" } as ExternalTask]]);
    const st = { get: (id: string) => rows.get(id), patch: (id: string, p: object) => Object.assign(rows.get(id) as object, p), persist: async () => {} };
    const app = new Hono();
    registerTasksLifecycle(app, { store: st as never, ptyManager: { get: () => undefined } as never, scrollbackClearBestEffort: async () => {}, snapshotClearBestEffort: async () => {} } as never);
    expect((await app.request("/api/external/tasks/a/close", { method: "POST" })).status).toBe(200);
    expect((await app.request("/api/external/tasks/b/backlog", { method: "POST" })).status).toBe(200);
    expect(ended).toEqual([["a", "task_closed"], ["b", "task_closed"]]);
  });
});

describe("registry and overlay", () => {
  it("nothing is busy and ending is a no-op until a runtime is installed; liveChat follows the runtime", () => { // @covers FR-01.86
    installChatRuntime(null);
    expect(chatSessionRefusal("t1")).toBeNull();
    expect(() => endChatForTask("t1", "task_closed")).not.toThrow();
    installChatRuntime(probe as never);
    live.add("t1");
    expect(liveChatOf("t1")).toBe(true);
    expect(liveChatOf("t2")).toBe(false);
  });

  it("a runtime that throws on end never breaks the task operation", () => { // @covers FR-01.86
    installChatRuntime({ isLive: () => false, endTask: () => { throw new Error("x"); } });
    expect(() => endChatForTask("t1", "task_closed")).not.toThrow();
  });
});

describe("wiring order in index.ts (E-5)", () => {
  it("wireChat is called before the external routes are built, so its gate composition is in place first", () => { // @covers FR-01.86
    const src = readFileSync(path.join(import.meta.dirname, "..", "index.ts"), "utf8");
    const chat = src.indexOf("wireChat({");
    const external = src.indexOf("buildExternalRoutesArgs({");
    expect(chat).toBeGreaterThan(0);
    expect(external).toBeGreaterThan(chat);
    expect(src.match(/wireChat\(/g)).toHaveLength(1);
  });
});

describe("the Remote Control setting is fed by every successful read (round 1)", () => {
  it("a first read that fails is repaired by a later one: a chat without a process then follows the file, and a save is never undone by a read", async () => { // @covers FR-01.86
    const { wireChat } = await import("./chat-wiring.js");
    const { Hono: H } = await import("hono");
    let calls = 0;
    let value = true;
    const readSettings = vi.fn(async () => {
      if (++calls === 1) throw new Error("EBUSY");
      return { taskView: "chat", chatRemoteControl: value } as never;
    });
    const manager = wireChat({ app: new H(), upgradeWebSocket: (() => () => new Response()) as never, ptyManager: new PtyManager({ spawn: () => fakePty() }), store: store() as never, sessionWatcher: {} as never, projectManager: { getAll: () => [] } as never, config: { registryDir: dir, leadsRoot: dir, claudePastesKeepLast: 5 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1", readSettings });
    await new Promise((r) => setTimeout(r, 20));
    await (Reflect.get(manager, "deps") as { chatDefaultMode(): Promise<unknown> }).chatDefaultMode(); // any later successful read
    expect(manager.remote.view("t9")).toMatchObject({ state: "waiting", on: true });
    manager.remote.settingSaved(false);
    value = true; // a read that still sees the old file lands after the save
    await (Reflect.get(manager, "deps") as { chatDefaultMode(): Promise<unknown> }).chatDefaultMode();
    expect(manager.remote.view("t9")).toMatchObject({ state: "off", on: false });
  });
});

describe("the settings route's hook reaches the real manager (closing fix)", () => {
  it("wireChat, a start without a message, then the setting saved off through the registry function: the child is killed", async () => { // @covers FR-01.86
    const { fakeSpawn } = await import("./chat-fake-child.js");
    const { makeTask } = await import("./chat-test-deps.js");
    const fake = fakeSpawn();
    vi.resetModules();
    vi.doMock("./chat-process.js", async (orig) => ({ ...(await orig<typeof import("./chat-process.js")>()), realSpawn: fake.spawn }));
    vi.doMock("./chat-cli.js", async (orig) => ({ ...(await orig<typeof import("./chat-cli.js")>()), chooseCli: () => ({ ok: true, file: "claude", prefix: [], version: null }) }));
    vi.doMock("../external/assistant-start/folder-trust.js", async (orig) => ({ ...(await orig<typeof import("../external/assistant-start/folder-trust.js")>()), checkFolderTrust: () => ({ trusted: true, by: "test" }) }));
    try {
      const { wireChat } = await import("./chat-wiring.js");
      const registry = await import("./chat-registry.js");
      const { Hono: H } = await import("hono");
      const t = makeTask({}, dir);
      const sessions = { get: (id: string) => (id === t.taskId ? t : undefined), refreshRowFromDisk: async (id: string) => (id === t.taskId ? t : undefined), patch: vi.fn(), persist: vi.fn() };
      const manager = wireChat({
        app: new H(), upgradeWebSocket: (() => () => new Response()) as never, ptyManager: new PtyManager({ spawn: () => fakePty() }), store: sessions as never,
        sessionWatcher: { findByUuid: async () => ({ mtimeMs: Date.now() - 3_600_000, sizeBytes: 100 }) } as never, projectManager: { getAll: () => [] } as never,
        config: { registryDir: dir, leadsRoot: dir, claudePastesKeepLast: 5 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1",
        readSettings: async () => ({ taskView: "chat", chatRemoteControl: true }) as never,
      });
      manager.remote.settingSaved(true);
      expect(await manager.startForRemote(t.taskId)).toBe(true);
      expect(fake.children).toHaveLength(1);
      const child = fake.children[0]!;
      const req = child.sentAll.find((m) => (m.request as { subtype?: string } | undefined)?.subtype === "initialize")!;
      child.line({ type: "control_response", response: { subtype: "success", request_id: req.request_id, response: { commands: [] } } });
      await new Promise((r) => setTimeout(r, 30));
      expect(child.killed).toBe(false);
      registry.chatRemoteSettingSaved(false);
      expect(child.killed).toBe(true);
    } finally {
      vi.doUnmock("./chat-process.js"); vi.doUnmock("./chat-cli.js"); vi.doUnmock("../external/assistant-start/folder-trust.js");
      vi.resetModules();
    }
  });
});
