/*
 * chat-refused-upgrade.test.ts - a terminal upgrade refused for a chat reason is answered with the dedicated close (4001 + the reason),
 * and an upgrade right after the switch to the chat creates no pty (FR-01.86 unit 4, R-16c).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { installChatRuntime } from "../chat/chat-registry.js";
import { noteTaskViewSetting, lastKnownTaskViewSetting, taskShownAsChat } from "../chat/task-view.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { switchTaskView } from "../external/task-view/handover.js";
import { chatRefusedUpgrade } from "./chat-refused-upgrade.js";
import { composeChatGate } from "./pty-gate-compose.js";
import { PtyManager, type PtyHandleApi } from "./pty-manager.js";

const fakePty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
const task = (over: Partial<ExternalTask> = {}) => ({ taskId: "t1", state: "draft", ...over }) as ExternalTask;

afterEach(() => installChatRuntime(null));

function install(reason: string | null) {
  installChatRuntime({ isLive: () => false, endTask: () => undefined, createRefusal: async () => reason });
}

describe("chatRefusedUpgrade", () => {
  // @covers FR-01.86
  it("answers a chat reason with close 4001 and the reason, never the replay-only clean close", async () => {
    install("chat_view");
    const handlers = await chatRefusedUpgrade(task(), false);
    const close = vi.fn();
    handlers?.onOpen?.({} as Event, { close } as never);
    expect(close).toHaveBeenCalledWith(4001, "chat_view");
    expect(close).not.toHaveBeenCalledWith(1000);
  });

  // @covers FR-01.86
  it("does not touch an attach to an existing pty, a done or launch-failed task, or a task without a chat reason", async () => {
    install("chat_view");
    expect(await chatRefusedUpgrade(task(), true)).toBeNull();
    expect(await chatRefusedUpgrade(task({ state: "done" }), false)).toBeNull();
    expect(await chatRefusedUpgrade(task({ state: "launch_failed" }), false)).toBeNull();
    install(null);
    expect(await chatRefusedUpgrade(task(), false)).toBeNull();
  });

  // @covers FR-01.86
  it("without a chat engine nothing is refused", async () => {
    expect(await chatRefusedUpgrade(task(), false)).toBeNull();
  });
});

describe("an upgrade right after the way to the chat", () => {
  // @covers FR-01.86
  it("is refused by the dedicated close and creates no pty", async () => {
    const tasks: Record<string, ExternalTask> = { t1: task({ view: "terminal" }) };
    const mgr = new PtyManager({ spawn: () => fakePty() });
    noteTaskViewSetting("chat");
    const verdict = composeChatGate(mgr as never, { isLive: () => false, endTask: () => undefined }, (id) => taskShownAsChat(lastKnownTaskViewSetting(), tasks[id]));
    installChatRuntime({ isLive: () => false, endTask: () => undefined, createRefusal: async (t) => verdict(t.taskId) });
    const store = { get: (id: string) => tasks[id], patch: (id: string, p: Partial<ExternalTask>) => Object.assign(tasks[id]!, p), persist: async () => undefined };
    const res = await switchTaskView(
      { store: store as never, pty: { get: (id) => (mgr.get(id) ? {} : undefined) }, chat: { isLive: () => false, endTask: () => undefined, facts: async () => ({ settingChat: true, ineligible: null, answerOpen: false }) } },
      "t1",
      "chat",
      true,
    );
    expect(res.status).toBe(200);
    // the upgrade attempted right after the route resolved:
    const handlers = await chatRefusedUpgrade(tasks.t1!, mgr.get("t1") !== undefined);
    expect(handlers).not.toBeNull();
    const close = vi.fn();
    handlers?.onOpen?.({} as Event, { close } as never);
    expect(close).toHaveBeenCalledWith(4001, "chat_view");
    expect(mgr.get("t1")).toBeUndefined();
    expect(() => mgr.spawn("t1", { cwd: process.cwd(), shell: "bash" })).toThrow(/chat_view/);
    expect(mgr.get("t1")).toBeUndefined();
  });
});
