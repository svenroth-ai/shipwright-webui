/*
 * pty-gate-shown-as-chat.test.ts - the composed create gate refuses to CREATE a shell for a task that is shown as a chat
 * (FR-01.86 unit 4, R-16a), and nothing else: attaching to an existing pty, a Codex or assistant task, a task switched to
 * the terminal and the terminal setting are never refused by this rule.
 */
import { describe, expect, it } from "vitest";

import { lastKnownTaskViewSetting, noteTaskViewSetting, taskShownAsChat } from "../chat/task-view.js";
import { PtyCreateRefusedError } from "./pty-create-gate.js";
import { composeChatGate } from "./pty-gate-compose.js";
import { PtyManager, type PtyHandleApi } from "./pty-manager.js";

const fakePty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
const probe = { isLive: () => false, endTask: () => undefined };

type Task = { view?: "terminal"; runtime?: string; claimedBy?: string; leadTaskKind?: string; assistantSession?: unknown };
function rig(setting: "chat" | "terminal", tasks: Record<string, Task>) {
  const mgr = new PtyManager({ spawn: () => fakePty() });
  noteTaskViewSetting(setting);
  const verdict = composeChatGate(mgr as never, probe, (id) => taskShownAsChat(lastKnownTaskViewSetting(), tasks[id]));
  return { mgr, verdict, shell: (id: string) => mgr.spawn(id, { cwd: process.cwd(), shell: "bash" }) };
}

describe("a task shown as a chat gets no shell", () => {
  // @covers FR-01.86
  it("refuses creating one with chat_view, for the gate, refusesShellCreate and spawn", () => {
    const { mgr, verdict, shell } = rig("chat", { t1: {} });
    expect(verdict("t1")).toBe("chat_view");
    expect(mgr.refusesShellCreate("t1")).toBe(true);
    let err: unknown;
    try { shell("t1"); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(PtyCreateRefusedError);
    expect((err as PtyCreateRefusedError).reason).toBe("chat_view");
  });

  // @covers FR-01.86
  it("a task switched to the terminal gets its shell", () => {
    const { shell } = rig("chat", { t1: { view: "terminal" } });
    expect(() => shell("t1")).not.toThrow();
  });

  // @covers FR-01.86
  it.each([
    ["a Codextender task", { runtime: "codex", codexIntegrationMode: "codextender" }],
    ["a task claimed by an assistant", { claimedBy: "planner" }],
    ["a lead task", { leadTaskKind: "x" }],
    ["an assistant's session", { assistantSession: {} }],
  ])("%s is not refused by this rule under the chat setting", (_n, task) => {
    const { verdict } = rig("chat", { t1: task });
    expect(verdict("t1")).toBeNull();
  });

  // @covers FR-01.86
  it("with the terminal setting nothing is refused", () => {
    const { mgr, shell } = rig("terminal", { t1: {} });
    expect(mgr.refusesShellCreate("t1")).toBe(false);
    expect(() => shell("t1")).not.toThrow();
  });

  // @covers FR-01.86
  it("an existing pty of a chat-shown task can still be attached: spawn returns it and the gate is not asked", () => {
    const tasks: Record<string, Task> = { t1: { view: "terminal" } };
    const { mgr, shell } = rig("chat", tasks);
    shell("t1"); // created while the task is switched to the terminal
    delete tasks.t1!.view; // and now it is shown as a chat again
    expect(mgr.refusesShellCreate("t1")).toBe(false); // an entry exists: not a create
    expect(() => shell("t1")).not.toThrow();
    expect(mgr.get("t1")).toBeDefined();
  });

  // @covers FR-01.86
  it("an unknown task is not refused", () => {
    const { verdict } = rig("chat", {});
    expect(verdict("nope")).toBeNull();
  });
});
