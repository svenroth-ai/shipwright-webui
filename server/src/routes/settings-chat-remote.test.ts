/*
 * settings-chat-remote.test.ts — the `chatRemoteControl` setting (FR-01.86, E-7): absent (off) by default,
 * a boolean round-trips, anything else is refused before it reaches the file.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import { readGlobalSettings } from "../core/settings-reader.js";
import { installChatRuntime } from "../chat/chat-registry.js";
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

describe("chatRemoteControl setting", () => {
  it("is absent by default, so Remote Control is off", async () => { // @covers FR-01.86
    const { app } = setup();
    expect((await (await app.request("/api/settings")).json()).data.chatRemoteControl).toBeUndefined();
  });

  it("round-trips true and false through PUT, GET and the server-side reader", async () => { // @covers FR-01.86
    const { app, deps } = setup();
    for (const value of [true, false]) {
      expect((await put(app, { chatRemoteControl: value })).status).toBe(200);
      expect((await (await app.request("/api/settings")).json()).data.chatRemoteControl).toBe(value);
      expect((await readGlobalSettings("/tmp/settings.json", deps)).chatRemoteControl).toBe(value);
    }
  });

  it("refuses anything but a boolean and writes nothing", async () => { // @covers FR-01.86
    const { app, deps } = setup();
    for (const value of ["true", 1, 0, null, {}, []]) {
      const res = await put(app, { chatRemoteControl: value });
      expect([JSON.stringify(value), res.status]).toEqual([JSON.stringify(value), 400]);
      expect(await res.json()).toMatchObject({ error: "invalid_chat_remote_control" });
    }
    expect(deps.writeFile).not.toHaveBeenCalled();
  });
});

describe("saving chatRemoteControl reaches the chats (R-2)", () => {
  afterEach(() => installChatRuntime(null));
  const install = (calls: string[]) => installChatRuntime({ isLive: () => false, endTask: () => undefined, remoteSettingSaved: (on) => void calls.push(`saved:${on}`) });

  it("calls the chat runtime after the file was written, with the saved value, and only when the body had the field", async () => { // @covers FR-01.86
    const calls: string[] = [];
    install(calls);
    const { app, deps, storage } = setup();
    deps.writeFile.mockImplementation(async (p: string, d: string) => { calls.push("write"); storage[p] = d; });
    await put(app, { chatRemoteControl: true });
    await put(app, { chatDefaultMode: "plan" });
    await put(app, { chatRemoteControl: false });
    expect(calls).toEqual(["write", "saved:true", "write", "write", "saved:false"]);
  });

  it("a repeated save of the value that is already persisted calls nothing; a changed value calls once", async () => { // @covers FR-01.86
    const calls: string[] = [];
    install(calls);
    const { app } = setup();
    await put(app, { chatRemoteControl: true });
    await put(app, { chatRemoteControl: true });
    await put(app, { chatRemoteControl: false });
    await put(app, { chatRemoteControl: false });
    expect(calls).toEqual(["saved:true", "saved:false"]);
  });

  it("is not called for a refused body, and a missing chat engine is no error", async () => { // @covers FR-01.86
    const calls: string[] = [];
    install(calls);
    const { app } = setup();
    expect((await put(app, { chatRemoteControl: "yes" })).status).toBe(400);
    expect(calls).toEqual([]);
    installChatRuntime(null);
    expect((await put(app, { chatRemoteControl: true })).status).toBe(200);
  });

  it("a failing chat runtime never fails the save", async () => { // @covers FR-01.86
    installChatRuntime({ isLive: () => false, endTask: () => undefined, remoteSettingSaved: () => { throw new Error("boom"); } });
    const { app } = setup();
    expect((await put(app, { chatRemoteControl: true })).status).toBe(200);
  });
});

describe("defaultModel reaching the open chats", () => {
  afterEach(() => installChatRuntime(null));

  // @covers FR-01.86
  it("tells them only when the saved value changes, and saves even if that fails", async () => {
    let calls = 0;
    installChatRuntime({ isLive: () => false, endTask: () => undefined, defaultModelSaved: async () => { calls++; throw new Error("boom"); } });
    const { app } = setup();
    expect((await put(app, { defaultModel: "sonnet" })).status).toBe(200);
    expect((await put(app, { defaultModel: "sonnet" })).status).toBe(200);
    expect((await put(app, { chatRemoteControl: true })).status).toBe(200);
    expect(calls).toBe(1);
  });
});
