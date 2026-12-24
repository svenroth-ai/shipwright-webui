/*
 * chat-picture-lifecycle.test.ts — the picture folder goes with a DELETED task, through the real wiring; a close keeps it (FR-01.86).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cascadeDeleteProjectTasks } from "../core/cascade-delete-project-tasks.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { registerTasksLifecycle } from "../external/tasks/lifecycle.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { createProjectRoutes } from "../routes/projects.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";
import { installChatRuntime } from "./chat-registry.js";
import { wireChat } from "./chat-wiring.js";
import { removeProjectTaskPictures } from "./chat-pictures.js";

let dir: string;
let before: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chat-pic-life-"));
  before = process.env.SHIPWRIGHT_DATA_DIR;
  process.env.SHIPWRIGHT_DATA_DIR = dir;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  installChatRuntime(null);
  if (before === undefined) delete process.env.SHIPWRIGHT_DATA_DIR; else process.env.SHIPWRIGHT_DATA_DIR = before;
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("the picture folder and the task's life", () => {
  // @covers FR-01.86
  it("close keeps the folder, DELETE removes it, also for a shared project (central folder)", async () => {
    const repo = path.join(dir, "repo");
    mkdirSync(repo);
    const rows = new Map<string, ExternalTask>([["a", { taskId: "a", projectId: "p1", cwd: repo, state: "active", title: "x", sessionUuid: "u" } as ExternalTask]]);
    const store = { get: (id: string) => rows.get(id), patch: (id: string, p: object) => Object.assign(rows.get(id) as object, p), delete: (id: string) => rows.delete(id), persist: async () => {} };
    const app = new Hono();
    wireChat({ app, upgradeWebSocket: (() => () => new Response()) as never, ptyManager: new PtyManager({ spawn: () => ({}) as PtyHandleApi }), store: store as never, sessionWatcher: {} as never, projectManager: { getAll: () => [{ id: "p1", path: repo, shared: true }] } as never, config: { registryDir: dir, leadsRoot: dir, claudePastesKeepLast: 5 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1", readSettings: async () => ({ taskView: "chat" }) as never });
    registerTasksLifecycle(app, { store: store as never, ptyManager: { get: () => undefined } as never });
    const folder = path.join(dir, "projects", "p1", "chat-pictures", "a");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "x.png"), "x");

    expect((await app.request("/api/external/tasks/a/close", { method: "POST" })).status).toBe(200);
    expect(existsSync(folder)).toBe(true);
    expect((await app.request("/api/external/tasks/a", { method: "DELETE" })).status).toBe(200);
    expect(existsSync(folder)).toBe(false);
    expect(existsSync(path.join(repo, ".shipwright-webui"))).toBe(false);
  });
});

describe("the picture folders and the project's life", () => {
  // @covers FR-01.86
  it("deleting a project leaves no picture folder of its tasks, though the project is gone before the cascade runs", async () => {
    const folder = (task: string) => path.join(dir, "projects", "p1", "chat-pictures", task);
    for (const t of ["a", "b"]) { mkdirSync(folder(t), { recursive: true }); writeFileSync(path.join(folder(t), "x.png"), "x"); }
    const rows = [{ taskId: "a", projectId: "p1" }, { taskId: "b", projectId: "p1" }] as ExternalTask[];
    const store = { list: () => rows, delete: () => true, persist: async () => {} };
    let projects = ["p1"];
    const app = createProjectRoutes({ delete: (id: string) => { projects = projects.filter((p) => p !== id); }, getAll: () => [] } as never, undefined, (id) =>
      cascadeDeleteProjectTasks(id, { store: store as never, picturesClearBestEffort: (t) => removeProjectTaskPictures(id, t) }));
    expect((await app.request("/api/projects/p1", { method: "DELETE" })).status).toBe(200);
    expect(projects).toEqual([]);
    expect([existsSync(folder("a")), existsSync(folder("b"))]).toEqual([false, false]);
  });

  // @covers FR-01.86
  it("the server wires that removal into its project-delete cascade", () => {
    const src = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    expect(src).toMatch(/picturesClearBestEffort: \(t\) => removeProjectTaskPictures\(id, t\)/);
  });
});
