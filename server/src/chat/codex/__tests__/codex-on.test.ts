/*
 * codex-on.test.ts — a Codex task runs in the chat (FR-01.86), with the production driver choice: it opens as chat,
 * nothing of Claude's defaults reaches Codex, and a conversation the chat does not know is not replaced.
 */
import { describe, expect, it, vi } from "vitest";

import { ChatManager } from "../../chat-manager.js";
import { harness, sendAs } from "../../chat-test-deps.js";
import { chatIneligibility } from "../../chat-checks.js";
import { taskShownAsChat } from "../../task-view.js";
import { fakeAppServer, settle } from "./fake-app-server.js";

vi.mock("../codex-cli.js", async (actual) => ({
  ...(await actual<typeof import("../codex-cli.js")>()),
  resolveCodex: () => ({ file: "codex", prefix: [] }),
  probeCodexVersion: () => "codex-cli 0.171.0",
}));

/** The harness with the installed Codex played by the fake app-server. */
function setup(task: object = {}) {
  const server = fakeAppServer();
  const h = harness({ runtime: "codex", ...task });
  h.deps.spawn = server.spawn;
  h.deps.chatDefaults = async () => ({ model: "opus", mode: "acceptEdits" });
  const mgr = new ChatManager(h.deps);
  return { server, h, mgr, send: async (text: string) => { const r = await sendAs(mgr, "t1", { type: "send", text }); await settle(); return r; } };
}

describe("a Codex task", () => {
  it("opens as chat; a Codextender task stays in the terminal", () => { // @covers FR-01.86
    const classify = () => ({ kind: "not_assistant" }) as never;
    expect(taskShownAsChat("chat", { runtime: "codex" })).toBe(true);
    expect(taskShownAsChat("chat", { runtime: "codex", codexIntegrationMode: "codextender" })).toBe(false);
    expect(chatIneligibility({ runtime: "codex" } as never, classify)).toBeNull();
    expect(chatIneligibility({ runtime: "codex", codexIntegrationMode: "codextender" } as never, classify)?.code).toBe("codex_task");
  });

  it("runs on the app-server, and Claude's default model and mode never reach it", async () => { // @covers FR-01.86
    const t = setup();
    expect(await t.send("hello")).toBeNull();
    const lines = t.server.sent();
    expect(lines.map((l) => l.method)).toEqual(["initialize", "initialized", "thread/start", "turn/start"]);
    expect(JSON.stringify(lines)).not.toMatch(/opus|acceptEdits/);
    expect(t.mgr.sessionOf("t1")!.meta()).toMatchObject({ client: "codex", model: null });
    expect(t.server.problems).toEqual([]);
  });

  it.each([{ launchedAt: "2026-12-01T00:00:00Z" }, { parentSessionUuid: "p" }])("is not given a new conversation in place of one the chat does not know: %o", async (task) => { // @covers FR-01.86
    const t = setup(task);
    expect((await t.send("hello"))?.code).toBe("no_conversation");
    expect(t.h.children).toHaveLength(0);
  });
});
