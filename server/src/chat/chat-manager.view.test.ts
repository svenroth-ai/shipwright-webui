/*
 * chat-manager.view.test.ts - a task switched to the terminal never starts a chat (FR-01.86 unit 4, R-3, R-7, R-14).
 */
import { afterEach, describe, expect, it } from "vitest";

import { checkStart } from "./chat-checks.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";
import { beginHandover, endHandover } from "./handover-set.js";

function setup(over = {}) {
  const h = harness(over);
  return { h, mgr: new ChatManager(h.deps) };
}
const send = (mgr: ChatManager) => sendAs(mgr, "t1", { type: "send", text: "hi" });

afterEach(() => endHandover("t1"));

describe("a task switched to the terminal", () => {
  // @covers FR-01.86
  it("refuses a message with task_view_terminal and spawns nothing", async () => {
    const { h, mgr } = setup({ view: "terminal" });
    expect((await send(mgr))?.code).toBe("task_view_terminal");
    expect(h.children).toHaveLength(0);
  });

  // @covers FR-01.86
  it("checkStart refuses it, and the Settings refusal still wins when the setting is terminal", async () => {
    const { h } = setup({ view: "terminal" });
    await expect(checkStart(h.deps, "t1", null)).rejects.toMatchObject({ code: "task_view_terminal" });
    h.state.taskView = "terminal";
    await expect(checkStart(h.deps, "t1", null)).rejects.toMatchObject({ code: "chat_disabled" });
  });

  // @covers FR-01.86
  it("the re-check right before the spawn reads the task too: a switch while the checks awaited cancels the start", async () => {
    const { h, mgr } = setup();
    const orig = h.deps.taskView;
    h.deps.taskView = async () => {
      const v = await orig();
      // the operator switches the task to the terminal while the start awaits the setting
      if (!h.tasks.get("t1")?.view) h.tasks.set("t1", { ...h.tasks.get("t1")!, view: "terminal" });
      return v;
    };
    const refusal = await send(mgr);
    expect(refusal?.code).toBe("task_view_terminal");
    expect(h.children).toHaveLength(0);
  });

  // @covers FR-01.86
  it("a chat start is refused with view_switching while a handover of the task runs", async () => {
    const { h, mgr } = setup();
    expect(beginHandover("t1")).toBe(true);
    expect((await send(mgr))?.code).toBe("view_switching");
    expect(h.children).toHaveLength(0);
    endHandover("t1");
    expect(await send(mgr)).toBeNull();
    expect(h.children).toHaveLength(1);
  });

  // @covers FR-01.86
  it("a start that passed checkStart before the handover began does not spawn during it", async () => {
    const { h, mgr } = setup();
    const orig = h.deps.taskView;
    h.deps.taskView = async () => {
      const v = await orig(); // the last await before the spawn
      beginHandover("t1");
      return v;
    };
    expect((await send(mgr))?.code).toBe("view_switching");
    expect(h.children).toHaveLength(0);
  });
});
