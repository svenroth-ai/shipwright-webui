/*
 * chat-manager.final.test.ts — stop on a resumed chat, answers built from copies,
 * the setting re-read at a start, a kill that is retried, and the frame order of a
 * socket (FR-01.86, AC-7, AC-10, E-12, E-13).
 */
import { describe, expect, it } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatSession } from "./chat-session.js";
import { harness, holdAfterFirst, sendAs } from "./chat-test-deps.js";
import { chatWsEvents, MAX_FRAMES_IN_FLIGHT } from "./chat-ws.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
function setup() {
  const h = harness();
  return { h, mgr: new ChatManager(h.deps) };
}
/** A chat that ran and whose child exited while a client stayed attached: ended, entry kept. */
async function endedChat() {
  const s = setup();
  const att = s.mgr.attach("t1", () => undefined, () => undefined);
  await s.mgr.handle("t1", { type: "send", text: "one" }, att.session);
  s.h.children[0]?.line(initLine());
  await tick();
  s.h.children[0]?.emitExit(0);
  expect(s.mgr.sessionOf("t1")!.meta().status).toBe("ended");
  return { ...s, att };
}

describe("stop on a resumed chat (the session was ended before)", () => {
  it("stop while the resume start still awaits leaves no child", async () => { // @covers FR-01.86
    const { h, mgr, att } = await endedChat();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; } // the entry exists: its earlier conversation was read long ago;
    const sending = mgr.handle("t1", { type: "send", text: "again" }, att.session);
    await tick();
    expect(mgr.sessionOf("t1")!.meta().status).toBe("starting");
    expect(await mgr.handle("t1", { type: "stop" }, att.session)).toBeNull();
    release();
    expect((await sending)?.code).toBe("start_cancelled");
    expect(h.children).toHaveLength(1);
    expect(mgr.isLive("t1")).toBe(false);
  });

  it("stop after the spawn and before init kills the resumed child", async () => { // @covers FR-01.86
    const { h, mgr, att } = await endedChat();
    await mgr.handle("t1", { type: "send", text: "again" }, att.session);
    expect(h.children).toHaveLength(2);
    expect(mgr.sessionOf("t1")!.meta().status).toBe("starting");
    expect(await mgr.handle("t1", { type: "stop" }, att.session)).toBeNull();
    expect(h.children[1]?.killed).toBe(true);
    expect(mgr.isLive("t1")).toBe(false);
  });

  it("a resume that fails to start leaves the session ended with its old reason", async () => { // @covers FR-01.86
    const { h, mgr, att } = await endedChat();
    h.state.trusted = false;
    expect((await mgr.handle("t1", { type: "send", text: "again" }, att.session))?.code).toBe("folder_not_trusted");
    expect(mgr.sessionOf("t1")!.meta()).toMatchObject({ status: "ended", endedReason: "process_ended" });
  });
});

describe("answers are built from copies", () => {
  it("deciding a request while the session is over the cap still carries the original input", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const n = Math.ceil(CHAT_LIMITS.sessionBudgetBytes / (256 * 1024)) + 4;
    for (let i = 0; i < n; i++) s.add({ kind: "permission", id: `req:p${i}`, toolName: "Write", input: { content: "x".repeat(256 * 1024), n: i }, state: "pending" });
    const line = JSON.parse(s.decidePermission("req:p0", "allow")) as { response: { response: { updatedInput: { n: number; content: string } } } };
    expect(line.response.response.updatedInput.n).toBe(0);
    expect(line.response.response.updatedInput.content).toHaveLength(256 * 1024);
  });
});

describe("the setting is read again at a start", () => {
  it("a start while taskView is not chat is chat_disabled and spawns nothing", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.state.taskView = "terminal";
    expect((await sendAs(mgr, "t1", { type: "send", text: "hi" }))?.code).toBe("chat_disabled");
    expect(h.children).toHaveLength(0);
  });
});

describe("a kill that has no effect is retried", () => {
  it("stdin is ended first, and a later sweep kills again", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    mgr.attach("t1", () => undefined, () => undefined)();
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const child = h.children[0]!;
    let kills = 0;
    child.kill = () => { kills++; if (kills > 1) child.emitExit(null, "SIGKILL"); return true; };
    mgr.endTask("t1", "stopped");
    expect(kills).toBe(1);
    expect(child.stdin.writableEnded).toBe(true);
    expect(mgr.isLive("t1")).toBe(true);
    mgr.sweepIdle();
    expect(kills).toBe(2);
    expect(mgr.isLive("t1")).toBe(false);
  });
});

describe("the frame order of one socket", () => {
  function socket(mgr: ChatManager) {
    const sent: { code?: string }[] = [];
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (t: string) => sent.push(JSON.parse(t)), close: () => undefined };
    const ev = chatWsEvents(mgr, "t1");
    ev.onOpen?.({} as never, ws as never);
    return { sent, ws, post: (o: unknown) => ev.onMessage?.({ data: JSON.stringify(o) } as never, ws as never) };
  }
  const interrupts = (c: { sent: Record<string, unknown>[] }) => c.sent.filter((m) => (m.request as { subtype?: string } | undefined)?.subtype === "interrupt").length;

  it("end is handled even at the in-flight cap", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = holdAfterFirst(gate);
    const sock = socket(mgr);
    for (let i = 0; i < MAX_FRAMES_IN_FLIGHT; i++) sock.post({ type: "send", text: `m${i}` });
    await tick();
    sock.post({ type: "end" });
    await tick();
    release();
    await tick();
    expect(h.children).toHaveLength(0);
    expect(sock.sent.some((f) => f.code === "too_many_frames")).toBe(false);
  });

  it("send then stop in the same tick: the stop queues behind the send and, with no init yet, ends the chat", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const sock = socket(mgr);
    sock.post({ type: "send", text: "go" });
    sock.post({ type: "stop" });
    await tick();
    await tick();
    expect(h.children).toHaveLength(1);
    expect(h.children[0]?.killed).toBe(true); // a chat that has not started its turn has nothing to interrupt: it is ended
  });

  it("send, init, then stop interrupts the turn, and a repeated stop writes one interrupt", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const sock = socket(mgr);
    sock.post({ type: "send", text: "go" });
    await tick();
    h.children[0]?.line(initLine());
    await tick();
    sock.post({ type: "stop" });
    sock.post({ type: "stop" });
    sock.post({ type: "stop" });
    await tick();
    expect(interrupts(h.children[0] as never)).toBe(1);
    expect(h.children[0]?.killed).toBe(false);
  });
});
