/*
 * settings-taskview.test.ts — the `taskView` setting round trip (FR-01.86, AC-1):
 * absent by default, "chat" / "terminal" persist and read back, anything else is refused.
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import { installChatRuntime } from "../chat/chat-registry.js";
import { readGlobalSettings } from "../core/settings-reader.js";
import { createSettingsRoutes } from "./settings.js";

function setup() {
  const storage: Record<string, string> = {};
  const deps = {
    readFile: vi.fn(async (p: string) => storage[p] ?? ""),
    writeFile: vi.fn(async (p: string, d: string) => { storage[p] = d; }),
    existsSync: vi.fn((p: string) => p in storage),
    mkdirSync: vi.fn(),
  };
  const app = new Hono();
  app.route("/", createSettingsRoutes("/tmp/settings.json", deps));
  return { app, storage, deps };
}
const put = (app: Hono, body: unknown) => app.request("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("taskView setting", () => {
  it("is absent by default", async () => { // @covers FR-01.86
    const { app } = setup();
    const body = await (await app.request("/api/settings")).json();
    expect(body.data.taskView).toBeUndefined();
  });

  it("round-trips chat and terminal through PUT, GET and the server-side reader", async () => { // @covers FR-01.86
    const { app, deps } = setup();
    for (const value of ["chat", "terminal"] as const) {
      expect((await put(app, { taskView: value })).status).toBe(200);
      expect((await (await app.request("/api/settings")).json()).data.taskView).toBe(value);
      expect((await readGlobalSettings("/tmp/settings.json", deps)).taskView).toBe(value);
    }
  });

  it("refuses any other value and persists nothing", async () => { // @covers FR-01.86
    const { app, storage } = setup();
    for (const bad of ["Chat", "bypass", 1, null, true]) {
      const res = await put(app, { taskView: bad });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_task_view");
    }
    expect(storage["/tmp/settings.json"]).toBeUndefined();
  });
});

describe("switching the setting away from chat ends every live chat", () => {
  it("saving terminal ends all chats as stopped; saving chat or other keys does not", async () => { // @covers FR-01.86
    const ended: string[] = [];
    installChatRuntime({ isLive: () => true, endTask: () => undefined, endAll: (r) => void ended.push(r) });
    try {
      const { app } = setup();
      await put(app, { taskView: "chat" });
      await put(app, { maxConcurrent: 2 });
      expect(ended).toEqual([]);
      await put(app, { taskView: "terminal" });
      expect(ended).toEqual(["stopped"]);
    } finally {
      installChatRuntime(null);
    }
  });
});

describe("chatDefaultMode setting (E-12)", () => {
  it("is absent by default and round-trips the four modes", async () => { // @covers FR-01.86
    const { app } = setup();
    expect((await (await app.request("/api/settings")).json()).data.chatDefaultMode).toBeUndefined();
    for (const value of ["default", "acceptEdits", "auto", "plan"]) {
      expect((await put(app, { chatDefaultMode: value })).status).toBe(200);
      expect((await (await app.request("/api/settings")).json()).data.chatDefaultMode).toBe(value);
    }
  });

  it("refuses a mode that skips every permission check, and anything else, and persists nothing", async () => { // @covers FR-01.86
    const { app, storage } = setup();
    for (const bad of ["bypassPermissions", "dontAsk", "Plan", "", 1, null]) {
      const res = await put(app, { chatDefaultMode: bad });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_chat_default_mode");
    }
    expect(storage["/tmp/settings.json"]).toBeUndefined();
  });
});
