/*
 * chat-picture-move.test.ts — the picture folder belongs to the task, not to its project (FR-01.86): through the real wiring,
 * the real PATCH "move to project", the real picture route and the real task DELETE.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { registerTasksLifecycle } from "../external/tasks/lifecycle.js";
import { registerTasksPatch } from "../external/tasks/patch.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";
import { B64 } from "./chat-picture-test-fixtures.js";
import { callLine, imageBlock, resultOf } from "./chat-picture-test-fixtures.js";
import { installChatRuntime } from "./chat-registry.js";
import { TASK_UUID } from "./chat-test-deps.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";
import { wireChat } from "./chat-wiring.js";

let dir: string;
let before: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "chat-pic-move-"));
  before = process.env.SHIPWRIGHT_DATA_DIR;
  process.env.SHIPWRIGHT_DATA_DIR = path.join(dir, "data");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  installChatRuntime(null);
  if (before === undefined) delete process.env.SHIPWRIGHT_DATA_DIR; else process.env.SHIPWRIGHT_DATA_DIR = before;
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const filesNamed = (root: string, name: string): string[] =>
  !existsSync(root) ? [] : readdirSync(root, { recursive: true }).map(String).filter((p) => path.basename(p) === name);

/** The server pieces around one task whose session file holds a step that returned a picture. */
async function server(projectId: string | undefined) {
  const repo = path.join(dir, "repo");
  mkdirSync(repo);
  const log = path.join(dir, "s.jsonl");
  writeFileSync(log, [callLine("r1", "Read", {}), resultOf("r1", [imageBlock(B64)]), { type: "assistant", message: { id: "end", role: "assistant", content: [{ type: "text", text: "done" }], stop_reason: "end_turn" } }].map((o) => `${JSON.stringify(o)}\n`).join(""));
  const rows = new Map<string, ExternalTask>([["a", { taskId: "a", ...(projectId ? { projectId } : {}), cwd: projectId ? repo : dir, state: "active", title: "x", sessionUuid: TASK_UUID, pluginDirs: [] } as unknown as ExternalTask]]);
  const store = { get: (id: string) => rows.get(id), patch: (id: string, p: object) => Object.assign(rows.get(id) as object, p), delete: (id: string) => rows.delete(id), persist: async () => {} };
  const app = new Hono();
  const manager = wireChat({ app, upgradeWebSocket: (() => () => new Response()) as never, ptyManager: new PtyManager({ spawn: () => ({}) as PtyHandleApi }), store: store as never, sessionWatcher: { findByUuid: async () => ({ path: log, mtimeMs: 1, sizeBytes: statSync(log).size }) } as never, projectManager: { getAll: () => [{ id: "p1", path: repo }, { id: "p2", path: path.join(dir, "other") }] } as never, config: { registryDir: process.env.SHIPWRIGHT_DATA_DIR, leadsRoot: dir, claudePastesKeepLast: 5 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1", readSettings: async () => ({ taskView: "chat" }) as never });
  registerTasksPatch(app, { store: store as never, ptyManager: { get: () => undefined }, getKnownProjectIds: () => new Set(["p1", "p2"]) });
  registerTasksLifecycle(app, { store: store as never, ptyManager: { get: () => undefined } as never });
  const frames: ChatServerFrame[] = [];
  await manager.attachWhenReady("a", (f) => frames.push(f));
  const items = (frames.filter((f) => f.type === "snapshot").at(-1) as { items: ChatItem[] }).items;
  const name = (items.find((i) => i.kind === "tool") as Extract<ChatItem, { kind: "tool" }>).resultPictures?.[0] ?? null;
  const get = () => app.request(`/api/chat/a/picture/${name}`);
  const remove = () => app.request("/api/external/tasks/a", { method: "DELETE" });
  return { app, rows, name, get, remove };
}

describe("the picture folder and the task's project", () => {
  // @covers FR-01.86
  it("a task moved to another project keeps its pictures, and deleting it then leaves nothing", async () => {
    const s = await server("p1");
    expect((await s.get()).status).toBe(200);
    const moved = await s.app.request("/api/external/tasks/a", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: "p2" }) });
    expect(moved.status).toBe(200);
    expect(s.rows.get("a")!.projectId).toBe("p2");
    expect((await s.get()).status).toBe(200);
    expect((await s.remove()).status).toBe(200);
    expect(filesNamed(dir, s.name!)).toEqual([]);
  });

  // @covers FR-01.86
  it("a task without a project stores and serves, and deleting it leaves nothing", async () => {
    const s = await server(undefined);
    expect(s.name).not.toBeNull();
    expect((await s.get()).status).toBe(200);
    expect(filesNamed(dir, s.name!)).toHaveLength(1);
    expect((await s.remove()).status).toBe(200);
    expect(filesNamed(dir, s.name!)).toEqual([]);
  });
});
