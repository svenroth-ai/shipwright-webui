/*
 * chat-terminal-entry.test.ts — the terminal's own routes while a chat runs
 * (FR-01.86, AC-8, E-5): prewarm and paste-image answer 409 chat_session_running
 * and create no shell; the same routes work again once the chat is gone.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";

import type { SdkSessionsStore } from "../core/sdk-sessions-store.js";
import { createTerminalRoutes } from "../terminal/routes.js";
import { composeChatGate } from "../terminal/pty-gate-compose.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const fakePty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
let cwd: string;
beforeEach(() => { cwd = mkdtempSync(path.join(tmpdir(), "chat-term-")); });
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function build(chatLive: () => boolean, ended: string[] = []) {
  const spawned: string[] = [];
  const mgr = new PtyManager({ spawn: () => { spawned.push("x"); return fakePty(); } });
  composeChatGate(mgr as never, { isLive: chatLive, endTask: (id, reason) => { ended.push(`${id}:${reason}`); } });
  const task = { taskId: "t1", sessionUuid: "u", cwd, pluginDirs: [], state: "draft", title: "x", projectId: "p", runtime: "claude" };
  const store = { get: (id: string) => (id === "t1" ? task : undefined), patch: () => {}, persist: async () => {} } as unknown as SdkSessionsStore;
  const app = new Hono();
  createTerminalRoutes({ store, ptyManager: mgr, upgradeWebSocket: (() => async () => new Response()) as never, resolveShell: () => "bash" })(app);
  return { app, spawned, mgr };
}
const form = () => { const f = new FormData(); f.set("image", new File([PNG], "x.png", { type: "image/png" })); return f; };

describe("terminal entry points while a chat runs", () => {
  it("prewarm is refused with 409 chat_session_running and no shell is created", async () => { // @covers FR-01.86
    const { app, spawned } = build(() => true);
    const res = await app.request("/api/terminal/t1/spawn", { method: "POST" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("chat_session_running");
    expect(spawned).toHaveLength(0);
  });

  it("paste-image is refused with 409 chat_session_running and creates no shell", async () => { // @covers FR-01.86
    const { app, spawned } = build(() => true);
    const res = await app.request("/api/terminal/t1/paste-image", { method: "POST", body: form(), headers: { "content-length": "4000" } });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("chat_session_running");
    expect(spawned).toHaveLength(0);
  });

  it("with no chat running the same prewarm creates the shell as before", async () => { // @covers FR-01.86
    const { app, spawned } = build(() => false);
    expect((await app.request("/api/terminal/t1/spawn", { method: "POST" })).status).toBe(200);
    expect(spawned).toHaveLength(1);
  });
});

describe("the terminal stop route also ends a chat (E-24)", () => {
  it("POST /api/terminal/:taskId/close ends the live chat as stopped when no pty exists", async () => { // @covers FR-01.86
    const ended: string[] = [];
    const { app, mgr } = build(() => true, ended);
    expect(mgr.get("t1")).toBeUndefined(); // no terminal for this task
    const res = await app.request("/api/terminal/t1/close", { method: "POST" });
    expect(res.status).toBe(204);
    expect(ended).toEqual(["t1:stopped"]);
  });
});
