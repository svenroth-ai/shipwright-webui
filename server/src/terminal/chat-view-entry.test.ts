/*
 * chat-view-entry.test.ts - a task shown as a chat: the terminal's own routes answer 409 chat_view and create no shell, a shell that
 * outlived the server is still adopted, and the helper that maps the chat gate reasons knows all three (FR-01.86 unit 4, R-16/R-17).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";

import { beginHandover, endHandover } from "../chat/handover-set.js";
import { lastKnownTaskViewSetting, noteTaskViewSetting, taskShownAsChat } from "../chat/task-view.js";
import type { SdkSessionsStore } from "../core/sdk-sessions-store.js";
import { createTerminalRoutes } from "./routes.js";
import { composeChatGate, isChatGateReason } from "./pty-gate-compose.js";
import { PtyManager, type PtyHandleApi } from "./pty-manager.js";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const fakePty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
let cwd: string;
beforeEach(() => { cwd = mkdtempSync(path.join(tmpdir(), "chat-view-")); });
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function build(setting: "chat" | "terminal" | undefined, chatLive = false) {
  const killed: string[] = [];
  const mgr = new PtyManager({ spawn: () => fakePty() });
  noteTaskViewSetting(setting);
  const task = { taskId: "t1", sessionUuid: "u", cwd, pluginDirs: [], state: "draft", title: "x", projectId: "p", runtime: "claude" };
  composeChatGate(mgr as never, { isLive: () => chatLive, endTask: () => undefined }, (id) => taskShownAsChat(lastKnownTaskViewSetting(), id === "t1" ? task : undefined));
  const store = { get: (id: string) => (id === "t1" ? task : undefined), patch: () => {}, persist: async () => {} } as unknown as SdkSessionsStore;
  const app = new Hono();
  createTerminalRoutes({ store, ptyManager: mgr, upgradeWebSocket: (() => async () => new Response()) as never, resolveShell: () => "bash" })(app);
  return { app, mgr, killed };
}
const form = () => { const f = new FormData(); f.set("image", new File([PNG], "x.png", { type: "image/png" })); return f; };
const ADOPT = { program: "bash", cwd: "/x", cols: 80, rows: 24, kind: "shell" as const };

describe("a task shown as a chat on the terminal's own routes", () => {
  // @covers FR-01.86
  it("prewarm and paste-image answer 409 chat_view and create no shell", async () => {
    const { app, mgr } = build("chat");
    const a = await app.request("/api/terminal/t1/spawn", { method: "POST" });
    expect(a.status).toBe(409);
    expect((await a.json()).error).toBe("chat_view");
    const b = await app.request("/api/terminal/t1/paste-image", { method: "POST", body: form(), headers: { "content-length": "4000" } });
    expect(b.status).toBe(409);
    expect((await b.json()).error).toBe("chat_view");
    expect(mgr.get("t1")).toBeUndefined();
  });
});

describe("adoption after a server restart is an attach, not a create (R-16, HIGH 2)", () => {
  // @covers FR-01.86
  it.each([["chat"], [undefined]] as const)("with the last known setting %s an eligible task without a view is adopted and not killed", (setting) => {
    const { mgr } = build(setting);
    const meta = mgr.adopt("t1", fakePty(), ADOPT);
    expect(meta).not.toBeNull();
    expect(mgr.get("t1")).toBeDefined();
  });

  // @covers FR-01.86
  it("a live chat or a handover still refuses the adoption", () => {
    const { mgr } = build("chat", true);
    expect(mgr.adopt("t1", fakePty(), ADOPT)).toBeNull();
    const second = build("terminal");
    beginHandover("t1");
    try {
      expect(second.mgr.adopt("t1", fakePty(), ADOPT)).toBeNull(); // the handover arm
    } finally {
      endHandover("t1");
    }
    expect(second.mgr.adopt("t1", fakePty(), ADOPT)).not.toBeNull(); // and once it is over the adoption works again
  });

  // @covers FR-01.86
  it("a new shell for the same task is still refused", () => {
    const { mgr } = build("chat");
    expect(mgr.refusesShellCreate("t1")).toBe(true);
  });
});

describe("isChatGateReason", () => {
  // @covers FR-01.86
  it("knows the three chat reasons and nothing else", () => {
    for (const r of ["chat_session_running", "view_switching", "chat_view"]) expect(isChatGateReason(r)).toBe(true);
    for (const r of ["terminal_still_running", "this is an assistant's task", ""]) expect(isChatGateReason(r)).toBe(false);
  });
});
