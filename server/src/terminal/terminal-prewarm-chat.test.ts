/*
 * terminal-prewarm-chat.test.ts - POST /api/terminal/:id/spawn is refused with 409 chat_target while the
 * launch rule says the task goes to the chat; the terminal behaves as ever otherwise (FR-01.86, unit 3, E-11).
 */
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { installChatRuntime } from "../chat/chat-registry.js";
import type { ExternalTask, SdkSessionsStore } from "../core/sdk-sessions-store.js";
import { PtyManager, type PtySpawnFn } from "./pty-manager.js";
import { createTerminalRoutes } from "./routes.js";
import { clearActionsCache } from "../core/project-actions-loader.js";

const ID = "task-a";
let cwd = "";
afterEach(() => {
  installChatRuntime(null);
  if (cwd) fs.rmSync(cwd, { recursive: true, force: true });
  cwd = "";
});

function build(spawned: string[], template?: string, taskInSubfolder = false): Hono {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "prewarm-chat-"));
  if (template) {
    fs.mkdirSync(path.join(cwd, ".shipwright-webui"), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".shipwright-webui", "actions.json"), JSON.stringify({
      schemaVersion: 1, defaults: { autonomy: "guided" }, phases: [{ id: "p", label: "P" }], preview: { enabled: false },
      actions: [{ id: "custom", label: "Custom", kind: "external_launch", slash_command: "/x-tool", command_template: template, modal_fields: ["title", "description"] }],
    }));
    clearActionsCache();
  }
  const taskCwd = taskInSubfolder ? path.join(cwd, "sub") : cwd;
  if (taskInSubfolder) fs.mkdirSync(taskCwd);
  const task = { taskId: ID, sessionUuid: "00000000-0000-4000-8000-000000000001", cwd: taskCwd, pluginDirs: [], state: "draft", title: "t", projectId: "p", ...(template ? { actionId: "custom" } : {}) } as unknown as ExternalTask;
  const store = { get: (id: string) => (id === ID ? task : undefined), patch: () => {}, persist: async () => {} } as unknown as SdkSessionsStore;
  const spawn: PtySpawnFn = () => {
    spawned.push("pty");
    throw new Error("spawn stub: stop here");
  };
  const app = new Hono();
  createTerminalRoutes({ store, ptyManager: new PtyManager({ spawn, watchdogEnabled: false }), upgradeWebSocket: (() => async () => undefined) as never, allowedOrigins: () => true, resolveShell: () => "bash", getProjectById: (id) => (id === "p" ? { id: "p", name: "P", path: cwd } : undefined) })(app);
  return app;
}
const facts = (over: Partial<{ chatSelected: boolean; ineligible: boolean; terminalBusy: boolean }>) => ({ chatSelected: true, ineligible: false, terminalBusy: false, ...over });
const install = (f: ReturnType<typeof facts> | null): void => installChatRuntime({ isLive: () => false, endTask: () => undefined, launchFacts: async () => f as never });

// @covers FR-01.86
describe("the prewarm route and the chat target (E-11)", () => {
  it("answers 409 chat_target and spawns nothing while the task goes to the chat", async () => {
    const spawned: string[] = [];
    const app = build(spawned);
    install(facts({}));
    const res = await app.request(`/api/terminal/${ID}/spawn`, { method: "POST" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("chat_target");
    expect(spawned).toEqual([]);
  });

  it("spawns as before when chat is not selected, no engine is installed, the task is not for the chat, or a terminal exists", async () => {
    for (const f of [facts({ chatSelected: false }), null, facts({ ineligible: true }), facts({ terminalBusy: true })]) {
      const spawned: string[] = [];
      const app = build(spawned);
      install(f);
      const res = await app.request(`/api/terminal/${ID}/spawn`, { method: "POST" });
      expect(((await res.json()) as { error?: string }).error).not.toBe("chat_target");
      expect(spawned).toEqual(["pty"]);
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("a stored action whose template the chat cannot reproduce launches in the terminal, so the prewarm is allowed; a reproducible one is refused", async () => {
    const custom = "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} --model haiku {task.initial_prompt}";
    const reproducible = "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}";
    const a: string[] = [];
    const appA = build(a, custom);
    install(facts({}));
    const resA = await appA.request(`/api/terminal/${ID}/spawn`, { method: "POST" });
    expect(((await resA.json()) as { error?: string }).error).not.toBe("chat_target");
    expect(a).toEqual(["pty"]);
    fs.rmSync(cwd, { recursive: true, force: true });
    const b: string[] = [];
    const appB = build(b, reproducible);
    install(facts({}));
    const resB = await appB.request(`/api/terminal/${ID}/spawn`, { method: "POST" });
    expect(resB.status).toBe(409);
    expect(b).toEqual([]);
  });

  // @covers FR-01.86
  it("a task whose folder is a subfolder of the project launches in the terminal, so the prewarm is allowed (review round 3)", async () => {
    const reproducible = "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}";
    const spawned: string[] = [];
    const app = build(spawned, reproducible, true);
    install(facts({}));
    const res = await app.request(`/api/terminal/${ID}/spawn`, { method: "POST" });
    expect(((await res.json()) as { error?: string }).error).not.toBe("chat_target");
    expect(spawned).toEqual(["pty"]);
  });
});
