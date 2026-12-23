/*
 * chat-manager.limit.test.ts - the limit on chats running at once (FR-01.86, unit 4c: AC-1, AC-2, AC-3, AC-4, AC-5,
 * E-1, E-2, E-3, E-4, E-5, E-6, E-7, E-8, E-9).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { chatMaxProcesses, DEFAULT_CHAT_MAX_PROCESSES } from "./chat-limits.js";
import { ChatManager } from "./chat-manager.js";
import { harness, makeTask, sendAs, type Harness } from "./chat-test-deps.js";
import type { ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));

function setup(limit: number, ids: string[] = ["t1", "t2", "t3"]) {
  const h = harness();
  (h.deps as { maxProcesses: number }).maxProcesses = limit;
  for (const id of ids) if (!h.tasks.has(id)) h.tasks.set(id, makeTask({ taskId: id }, h.cwd));
  return { h, mgr: new ChatManager(h.deps) };
}

/** Starts the chat of `id` with a page attached; `rest` lets its turn finish so the chat rests. Returns its child and its page's frames. */
async function startChat(h: Harness, mgr: ChatManager, id: string, rest = true) {
  const frames: ChatServerFrame[] = [];
  const att = mgr.attach(id, (f) => frames.push(f));
  expect(await mgr.handle(id, { type: "send", text: "hi" }, att.session)).toBeNull();
  const child = h.children[h.children.length - 1]!;
  child.line(initLine());
  if (rest) child.line(resultLine());
  await tick();
  return { child, frames, detach: att, session: att.session };
}

// @covers FR-01.86
describe("a start at the limit makes room (AC-1, AC-2, E-9)", () => {
  it("ends the resting chat longest without activity through the end path, then starts the new chat", async () => {
    const { h, mgr } = setup(2);
    const a = await startChat(h, mgr, "t1");
    h.state.clock += 1000;
    const b = await startChat(h, mgr, "t2");
    h.state.clock += 1000;
    a.detach(); b.detach(); // no page on either: the older one goes
    const c = await startChat(h, mgr, "t3", false);
    expect(a.child.killed).toBe(true);
    expect(b.child.killed).toBe(false);
    expect(c.child.killed).toBe(false);
    expect(a.session.meta().endedReason).toBe("made_room");
    expect(mgr.isLive("t1")).toBe(false);
    expect(mgr.isLive("t2")).toBe(true);
    expect(mgr.isLive("t3")).toBe(true);
    expect(h.children).toHaveLength(3);
  });

  it("a chat without a page goes before an older one that has a page", async () => {
    const { h, mgr } = setup(2);
    const a = await startChat(h, mgr, "t1"); // keeps its page
    h.state.clock += 1000;
    const b = await startChat(h, mgr, "t2");
    b.detach();
    h.state.clock += 1000;
    await startChat(h, mgr, "t3", false);
    expect(a.child.killed).toBe(false);
    expect(b.child.killed).toBe(true);
  });

  it("the page of the ended chat is told why, and its next message continues the conversation (AC-2)", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1");
    const b2 = await startChat(h, mgr, "t2");
    expect(a.frames.some((f) => f.type === "status" && f.meta.endedReason === "made_room")).toBe(true);
    // the page reconnects and sends again: the chat of t1 starts anew (and makes room, ending t2)
    const again: ChatServerFrame[] = [];
    const att = await mgr.attachWhenReady("t1", (f) => again.push(f));
    expect(await mgr.handle("t1", { type: "send", text: "more" }, att.session)).toBeNull();
    expect(h.children).toHaveLength(3);
    expect(b2.session.meta().endedReason).toBe("made_room");
  });
});

// @covers FR-01.86
describe("every chat working: the start is refused (AC-3, E-8)", () => {
  it("refuses with too_many_chats naming the count, ends nothing, and the start works later without a reload", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1", false); // a turn is running
    const refused = await sendAs(mgr, "t2", { type: "send", text: "hi" });
    expect(refused?.code).toBe("too_many_chats");
    expect(refused?.message).toMatch(/1 chat is working/);
    expect(a.child.killed).toBe(false);
    expect(h.children).toHaveLength(1);
    expect(mgr.isLive("t2")).toBe(false);
    a.child.line(resultLine());
    await tick();
    expect(await sendAs(mgr, "t2", { type: "send", text: "again" })).toBeNull();
    expect(a.child.killed).toBe(true);
    expect(h.children).toHaveLength(2);
  });

  it("an unconfirmed sent message keeps a chat from being ended (E-8)", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1");
    await mgr.handle("t1", { type: "send", text: "second" }, mgr.sessionOf("t1")!); // written, not confirmed by the CLI yet
    expect(mgr.sessionOf("t1")!.hasUnconfirmedSend() || mgr.sessionOf("t1")!.meta().status !== "idle").toBe(true);
    expect((await sendAs(mgr, "t2", { type: "send", text: "hi" }))?.code).toBe("too_many_chats");
    expect(a.child.killed).toBe(false);
  });

  it("the start from the launch route meets the same limit (E-7)", async () => {
    const { h, mgr } = setup(1);
    await startChat(h, mgr, "t1", false);
    await expect(mgr.startFromServer("t2", "/shipwright-iterate go")).rejects.toMatchObject({ code: "too_many_chats" });
    expect(h.children).toHaveLength(1);
  });
});

// @covers FR-01.86
describe("the count is one synchronous step (AC-5, E-1, E-2, E-3, E-4)", () => {
  it("two starts at the same moment never exceed the limit: one makes room, the other is refused", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1");
    const [b, c] = await Promise.all([sendAs(mgr, "t2", { type: "send", text: "b" }), sendAs(mgr, "t3", { type: "send", text: "c" })]);
    expect([b?.code ?? null, c?.code ?? null].sort()).toEqual([null, "too_many_chats"]);
    expect(a.child.killed).toBe(true);
    expect(["t1", "t2", "t3"].filter((id) => mgr.isLive(id))).toHaveLength(1);
  });

  it("a chat being ended (kill sent, process not yet gone) does not count and is never picked again: one kill, no second end", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1");
    let kills = 0;
    a.child.kill = () => { kills++; a.child.killed = true; return true; }; // the process lingers
    mgr.endTask("t1", "stopped");
    expect(kills).toBe(1);
    expect(mgr.isLive("t1")).toBe(true);
    const b = await startChat(h, mgr, "t2", false);
    expect(h.children).toHaveLength(2);
    expect(kills).toBe(1); // a second pick would have killed it again
    expect(b.child.killed).toBe(false);
    expect(a.session.meta().endedReason).toBe("stopped"); // not ended again as made_room
  });

  it("a start registered by an ended chat that restarts counts at once: of two starts in the same tick exactly one passes", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1", true);
    a.child.emitExit(1); // the process dies, the page stays: the session is ended, the entry stays registered
    await tick();
    expect(mgr.sessionOf("t1")!.isEnded).toBe(true);
    const bAtt = mgr.attach("t2", () => undefined);
    const [x, y] = await Promise.all([
      mgr.handle("t1", { type: "send", text: "again" }, a.session),
      mgr.handle("t2", { type: "send", text: "other" }, bAtt.session),
    ]);
    expect([x?.code ?? null, y?.code ?? null].sort()).toEqual([null, "too_many_chats"]);
    expect(["t1", "t2"].filter((id) => mgr.isLive(id))).toHaveLength(1);
  });

  it("the starting task's own live chat needs no place and is never picked", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1");
    expect(await mgr.handle("t1", { type: "send", text: "more" }, mgr.sessionOf("t1")!)).toBeNull();
    expect(a.child.killed).toBe(false);
    expect(h.children).toHaveLength(1);
  });

  it("a start that is refused after it made room releases its own place; the chat that made room stays ended", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1");
    h.state.trusted = false;
    expect((await sendAs(mgr, "t2", { type: "send", text: "hi" }))?.code).toBe("folder_not_trusted");
    expect(a.child.killed).toBe(true);
    expect(mgr.isLive("t2")).toBe(false);
    h.state.trusted = true;
    expect(await sendAs(mgr, "t3", { type: "send", text: "hi" })).toBeNull(); // nothing counted for t2: no refusal
    expect(h.children).toHaveLength(2);
  });
});

// @covers FR-01.86
describe("the limit from the environment (E-5)", () => {
  it("missing, zero, negative and not a number mean the default; a valid number is used", () => {
    expect(DEFAULT_CHAT_MAX_PROCESSES).toBe(15);
    for (const v of [undefined, "", "0", "-3", "abc", "NaN"]) expect(chatMaxProcesses({ SHIPWRIGHT_CHAT_MAX_PROCESSES: v })).toBe(15);
    expect(chatMaxProcesses({ SHIPWRIGHT_CHAT_MAX_PROCESSES: "3" })).toBe(3);
    expect(chatMaxProcesses({ SHIPWRIGHT_CHAT_MAX_PROCESSES: "1" })).toBe(1);
  });

  it("the wiring passes the value into the manager's deps", () => {
    const src = readFileSync(path.join(import.meta.dirname, "chat-wiring.ts"), "utf8");
    expect(src).toContain("maxProcesses: chatMaxProcesses(env)");
  });
});

// @covers FR-01.86
describe("the idle sweep ends a resting chat whose task the chat may no longer run (AC-4, E-6)", () => {
  it("a resting chat of a task an assistant took ends as task_taken and its page is told", async () => {
    const { h, mgr } = setup(8);
    const a = await startChat(h, mgr, "t1");
    h.tasks.get("t1")!.claimToken = "tok";
    await mgr.sweepIdle();
    expect(a.child.killed).toBe(true);
    expect(a.session.meta().endedReason).toBe("task_taken");
    expect(a.frames.some((f) => f.type === "status" && f.meta.endedReason === "task_taken")).toBe(true);
  });

  it("a working chat is left alone until it rests", async () => {
    const { h, mgr } = setup(8);
    const a = await startChat(h, mgr, "t1", false);
    h.tasks.get("t1")!.claimToken = "tok";
    await mgr.sweepIdle();
    expect(a.child.killed).toBe(false);
    a.child.line(resultLine());
    await tick();
    await mgr.sweepIdle();
    expect(a.session.meta().endedReason).toBe("task_taken");
  });

  it("a task that no longer exists ends as task_closed", async () => {
    const { h, mgr } = setup(8);
    const a = await startChat(h, mgr, "t1");
    h.tasks.delete("t1");
    await mgr.sweepIdle();
    expect(a.session.meta().endedReason).toBe("task_closed");
  });

  it("an eligible task ends nothing, and an error while classifying ends nothing", async () => {
    const { h, mgr } = setup(8);
    const a = await startChat(h, mgr, "t1");
    await mgr.sweepIdle();
    expect(a.child.killed).toBe(false);
    (h.deps as { classifyAssistant: unknown }).classifyAssistant = () => { throw new Error("boom"); };
    await expect(mgr.sweepIdle()).resolves.toBeUndefined();
    expect(a.child.killed).toBe(false);
    (h.deps as { refreshTask: unknown }).refreshTask = async () => { throw new Error("disk"); };
    await mgr.sweepIdle();
    expect(a.child.killed).toBe(false);
  });

  it("the task is read fresh from the store row on disk, not from memory", async () => {
    const { h, mgr } = setup(8);
    const a = await startChat(h, mgr, "t1");
    (h.deps as { refreshTask: unknown }).refreshTask = async () => ({ ...h.tasks.get("t1")!, claimToken: "from-disk" });
    await mgr.sweepIdle();
    expect(a.child.killed).toBe(true);
    expect(a.session.meta().endedReason).toBe("task_taken");
  });

  it("a chat ended for another reason while the task is being read is not ended again, and its made-room hint survives", async () => {
    const { h, mgr } = setup(1);
    const a = await startChat(h, mgr, "t1");
    let kills = 0;
    a.child.kill = () => { kills++; a.child.killed = true; return true; }; // lingers: the entry stays registered while it is ending
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { refreshTask: unknown }).refreshTask = async (id: string) => { if (id !== "t1") return h.tasks.get(id); await gate; return { ...h.tasks.get("t1")!, claimToken: "tok" }; };
    const sweeping = mgr.sweepIdle(); // the read is pending
    await startChat(h, mgr, "t2", false); // makes room: t1 ends as made_room
    expect(kills).toBe(1);
    release();
    await sweeping;
    expect(kills).toBe(1);
    expect(a.session.meta().endedReason).toBe("made_room");
    a.child.emitExit(0);
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    const items = (frames.find((f) => f.type === "snapshot") as { items: { id: string; text?: string }[] }).items;
    expect(items.at(-1)).toMatchObject({ id: "h-ended", text: expect.stringMatching(/make room/) });
  });

  it("the live page gets the end notice of a routine end as info, not as an error", async () => {
    for (const [reason, text] of [["made_room", /make room/], ["task_taken", /no longer run as a chat/]] as const) {
      const { h, mgr } = setup(8);
      const a = await startChat(h, mgr, "t1");
      mgr.endTask("t1", reason);
      const notice = a.session.snapshot();
      const items = notice.type === "snapshot" ? notice.items : [];
      expect(items.at(-1)).toMatchObject({ kind: "notice", level: "info", text: expect.stringMatching(text) });
      expect(h.children).toHaveLength(1);
    }
  });
});

// @covers FR-01.86
describe("Remote Control at the limit (E-1)", () => {
  it("the manager keeps the chat with Remote Control on and ends the other one, though it is the newer", async () => {
    const { h, mgr } = setup(2);
    const a = await startChat(h, mgr, "t1");
    h.state.clock += 1000;
    const b = await startChat(h, mgr, "t2");
    mgr.remote.set("t1", true);
    a.detach(); b.detach();
    await startChat(h, mgr, "t3", false);
    expect(a.child.killed).toBe(false);
    expect(b.child.killed).toBe(true);
  });
});
