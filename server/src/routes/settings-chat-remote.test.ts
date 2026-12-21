/*
 * settings-chat-remote.test.ts — the `chatRemoteControl` setting (FR-01.86, E-7): absent (off) by default,
 * a boolean round-trips, anything else is refused before it reaches the file.
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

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
