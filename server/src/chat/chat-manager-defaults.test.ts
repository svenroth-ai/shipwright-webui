/* A newly saved default model reaches an open chat that has not chosen or started (FR-01.86). */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";

import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { PtyManager, type PtyHandleApi } from "../terminal/pty-manager.js";
import { initLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { chatDefaultModelSaved, installChatRuntime } from "./chat-registry.js";
import { harness, makeTask, sendAs } from "./chat-test-deps.js";
import { wireChat } from "./chat-wiring.js";

const tick = () => new Promise((r) => setTimeout(r, 15));

async function open(first: string | undefined) {
  const h = harness();
  const settings = { model: first };
  h.deps.chatDefaults = async () => ({ mode: "default", ...(settings.model ? { model: settings.model } : {}) });
  const manager = new ChatManager(h.deps);
  const page = await manager.attachWhenReady("t1", () => undefined);
  const save = async (model: string | undefined) => { settings.model = model; await manager.defaultModelSaved(); };
  const startedOn = async () => {
    await sendAs(manager, "t1", { type: "send", text: "hello" });
    const { argv } = h.calls[0]!;
    return argv.includes("--model") ? argv[argv.indexOf("--model") + 1] : null;
  };
  return { h, manager, page, save, startedOn };
}

describe("a saved default model in an open chat", () => {
  // @covers FR-01.86
  it("replaces the model the earlier default had filled in, and the chat starts on it", async () => {
    const c = await open("sonnet");
    expect(c.page.session.meta().model).toBe("sonnet");
    await c.save("opus");
    expect(c.page.session.meta().model).toBe("opus");
    expect(await c.startedOn()).toBe("opus");
    expect(c.page.session.meta().startedOnDefault).toBe(true);
  });

  // @covers FR-01.86
  it("clears the filled model where the default is cleared, and fills one where there was none", async () => {
    const c = await open("sonnet");
    await c.save(undefined);
    expect(c.page.session.meta().model).toBeNull();
    await c.save("haiku");
    expect(c.page.session.meta().model).toBe("haiku");
  });

  // @covers FR-01.86
  it("leaves a model chosen by hand, Default included", async () => {
    const c = await open("sonnet");
    await c.manager.handle("t1", { type: "set_model", model: "opus" }, c.page.session);
    await c.save("haiku");
    expect(c.page.session.meta().model).toBe("opus");
    await c.manager.handle("t1", { type: "set_model", model: null }, c.page.session);
    await c.save("sonnet");
    expect(c.page.session.meta().model).toBeNull();
  });

  // @covers FR-01.86
  it("leaves a chat that has started on its model, and says a chosen model was not the default", async () => {
    const c = await open("sonnet");
    await c.manager.handle("t1", { type: "set_model", model: "opus" }, c.page.session);
    expect(await c.startedOn()).toBe("opus");
    expect(c.page.session.meta().startedOnDefault).toBe(false);
    c.h.children[0]!.line(initLine({ model: "claude-opus-5-5" }));
    await tick();
    await c.save("haiku");
    expect(c.page.session.meta().model).toBe("claude-opus-5-5");
  });
});

describe("the settings route's hook", () => {
  // @covers FR-01.86
  it("reaches the open chat of the wired server", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "chat-defaults-"));
    const task = makeTask({}, dir);
    let defaultModel = "sonnet";
    const manager = wireChat({
      app: new Hono(), upgradeWebSocket: (() => () => new Response()) as never,
      ptyManager: new PtyManager({ spawn: () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi }),
      store: { get: () => task, refreshRowFromDisk: async () => task, patch: () => undefined, persist: () => undefined } as never,
      sessionWatcher: { findByUuid: async () => null } as never, projectManager: { getAll: () => [] } as never,
      config: { registryDir: dir, leadsRoot: dir, claudePastesKeepLast: 5 } as never, policy: resolveTrustedOrigins({}), honoHost: "127.0.0.1",
      env: { CLAUDE_CONFIG_DIR: dir }, readSettings: async () => ({ taskView: "chat", defaultModel }) as never,
    });
    try {
      const page = await manager.attachWhenReady(task.taskId, () => undefined);
      expect(page.session.meta().model).toBe("sonnet");
      defaultModel = "opus";
      chatDefaultModelSaved();
      await tick();
      expect(page.session.meta().model).toBe("opus");
    } finally {
      installChatRuntime(null);
      manager.killAll();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
