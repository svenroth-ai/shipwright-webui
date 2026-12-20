/*
 * handover.integration.test.ts - criterion 6, end to end on the server side (FR-01.86 unit 4, R-14): once a task
 * is switched to the terminal, the field is stored, the launch route's target decision picks the terminal, the
 * chat refuses to start, and a chat connection (route) is refused; switched back, all of it turns around.
 */
import { afterEach, describe, expect, it } from "vitest";

import { launchFactsOf, viewFactsOf } from "../../chat/chat-facts.js";
import { checkStart } from "../../chat/chat-checks.js";
import { chatIsCandidate, chatRefusesPrewarm, registryChatPort } from "../launch/chat-target.js";
import { ChatManager } from "../../chat/chat-manager.js";
import { harness, sendAs } from "../../chat/chat-test-deps.js";
import { initLine, resultLine } from "../../chat/chat-fake-child.js";
import { installChatRuntime } from "../../chat/chat-registry.js";
import { endHandover } from "../../chat/handover-set.js";
import { registryHandoverChat } from "./handover.js";
import { switchTaskView } from "./handover.js";

afterEach(() => { installChatRuntime(null); endHandover("t1"); });

describe("criterion 6: a task switched to the terminal starts in the terminal", () => {
  // @covers FR-01.86
  it("stores the field, steers the launch target, refuses a chat start, and reverses on the way back", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const setting = async () => h.state.taskView;
    installChatRuntime(Object.assign(mgr, { launchFacts: launchFactsOf(h.deps, setting), viewFacts: viewFactsOf(mgr, h.deps, setting) }));
    const store = { get: (id: string) => h.tasks.get(id), patch: (id: string, p: object) => Object.assign(h.tasks.get(id)!, p), persist: async () => undefined };
    const deps = { store: store as never, pty: { get: () => undefined }, chat: registryHandoverChat, waitMs: 50, pollMs: 5 };

    const task = () => h.tasks.get("t1")!;
    expect(await chatIsCandidate(registryChatPort, task(), false)).toBe(true);
    expect(await chatRefusesPrewarm(registryChatPort, task())).toBe(true); // a chat task: no shell is prewarmed

    expect((await switchTaskView(deps, "t1", "terminal", false)).status).toBe(200);
    expect(await chatRefusesPrewarm(registryChatPort, task(), undefined)).toBe(false); // switched: the prewarm of its terminal is allowed
    expect(task().view).toBe("terminal");
    expect(await chatIsCandidate(registryChatPort, task(), false)).toBe(false); // the launch route chooses the terminal
    await expect(checkStart(h.deps, "t1", null)).rejects.toMatchObject({ code: "task_view_terminal" });
    expect((await sendAs(mgr, "t1", { type: "send", text: "hi" }))?.code).toBe("task_view_terminal");
    expect(h.children).toHaveLength(0);

    expect((await switchTaskView(deps, "t1", "chat", false)).status).toBe(200);
    expect(task().view).toBeUndefined();
    expect(await chatIsCandidate(registryChatPort, task(), false)).toBe(true);
    expect(await sendAs(mgr, "t1", { type: "send", text: "hi" })).toBeNull();
    expect(h.children).toHaveLength(1);
    mgr.killAll();
  });

  // @covers FR-01.86
  it("a running chat is a confirmation question, and the confirmed switch ends it with view_switched", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const setting = async () => h.state.taskView;
    installChatRuntime(Object.assign(mgr, { launchFacts: launchFactsOf(h.deps, setting), viewFacts: viewFactsOf(mgr, h.deps, setting) }));
    const store = { get: (id: string) => h.tasks.get(id), patch: (id: string, p: object) => Object.assign(h.tasks.get(id)!, p), persist: async () => undefined };
    const deps = { store: store as never, pty: { get: () => undefined }, chat: registryHandoverChat, waitMs: 500, pollMs: 5 };
    const frames: Array<{ type: string; meta?: { endedReason?: string } }> = [];
    mgr.attach("t1", (f) => frames.push(f as never));
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0].line(initLine());
    expect(mgr.isLive("t1")).toBe(true);
    const asked = await switchTaskView(deps, "t1", "terminal", false);
    expect(asked.status).toBe(409);
    expect(asked.body).toMatchObject({ error: "view_switch_needs_confirm", running: "answer" });
    expect(mgr.isLive("t1")).toBe(true);
    const done = await switchTaskView(deps, "t1", "terminal", true);
    expect(done.status).toBe(200);
    expect(mgr.isLive("t1")).toBe(false);
    expect(frames.some((f) => f.type === "status" && f.meta?.endedReason === "view_switched")).toBe(true);
  });

  // @covers FR-01.86
  it("R-19b: a message sent to an idle live chat counts as an open answer until the CLI confirms it", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const setting = async () => h.state.taskView;
    installChatRuntime(Object.assign(mgr, { launchFacts: launchFactsOf(h.deps, setting), viewFacts: viewFactsOf(mgr, h.deps, setting) }));
    const store = { get: (id: string) => h.tasks.get(id), patch: (id: string, p: object) => Object.assign(h.tasks.get(id)!, p), persist: async () => undefined };
    const deps = { store: store as never, pty: { get: () => undefined }, chat: registryHandoverChat, waitMs: 500, pollMs: 5 };
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0].line(initLine());
    h.children[0].line(resultLine());
    expect(mgr.sessionOf("t1")?.meta().status).toBe("idle");
    await sendAs(mgr, "t1", { type: "send", text: "again" }); // written; the CLI has not printed system/init yet
    expect(mgr.sessionOf("t1")?.meta().status).toBe("idle");
    const asked = await switchTaskView(deps, "t1", "terminal", false);
    expect(asked.status).toBe(409);
    expect(asked.body).toMatchObject({ error: "view_switch_needs_confirm" });
    expect(mgr.isLive("t1")).toBe(true);
    h.children[0].line(resultLine()); // the turn ends
    expect((await switchTaskView(deps, "t1", "terminal", false)).status).toBe(200);
  });
});
