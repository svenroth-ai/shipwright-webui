/*
 * chat-continue-safety.test.ts — the bounds of the continue (FR-01.86): a held session is never resumed by a click, a record
 * that cannot be written stops the continue and not the user's message, only a marked start sends, and a user who types the
 * reserved words is still a user.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { ChatContinues } from "./chat-continue.js";
import { CONTINUE_TEXT } from "./chat-continue-text.js";
import { initLine } from "./chat-fake-child.js";
import type { Entry } from "./chat-manager-entry.js";
import { parseCliLine } from "./chat-protocol.js";
import { after, captureLog, finishStarted as finish, onDisk, pause, server, world } from "./chat-reconnect-test-deps.js";
import { ChatSession } from "./chat-session.js";
import { sendAs, type Harness } from "./chat-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });

async function cutOff(h: Harness, at: string, setting = false) {
  const s = server(h, at, setting);
  await s.say("t1");
  h.children[0]!.line(initLine({ session_id: h.tasks.get("t1")!.sessionUuid }));
  await pause();
  await s.stop();
  return h.children.length;
}
const sentTexts = (h: Harness, from: number) => h.children.slice(from).flatMap((c) => c.sent.filter((m) => m.type === "user").map((m) => JSON.stringify(m)));
const reasons = () => log.of("chat not continued after restart").map((l) => l.reason);

/** A restart whose reconnect waits (in `untilQuiet`, or on the earlier child) until `open` is called. */
async function waiting(probes: Parameters<typeof after>[3] = {}, prepare: (h: Harness, at: string) => void = () => undefined) {
  const { h, at } = world("t1");
  const n = await cutOff(h, at, true);
  prepare(h, at);
  let open!: () => void;
  const gate = new Promise<void>((r) => { open = r; });
  const quiet = h.state.sessionMtime!;
  h.state.sessionMtime = h.state.clock;
  const s = after(h, at, true, { ...probes, sleep: async () => { await gate; h.state.clock += 60_000; } });
  const run = s.run();
  await pause(50);
  h.state.sessionMtime = quiet; // the file is quiet when the click comes
  return { h, at, n, s, run, open };
}

describe("a click on a chat with a pending continue", () => {
  it("does not resume a session that a registered process holds", async () => { // @covers FR-01.86
    const { h, n, s } = await waiting();
    h.deps.sessionHeld = async () => true;
    expect(await s.mgr.startForRemote("t1")).toBe(false);
    expect(h.children).toHaveLength(n);
    expect(sentTexts(h, n)).toEqual([]);
    expect(reasons()).toEqual(["session_held_by_process"]);
  });

  it("does not resume while the earlier child lives, registered or not", async () => { // @covers FR-01.86
    const { h, n, s } = await waiting({ isPidAlive: () => true }, (_h, at) => {
      const state = onDisk(at);
      state.chats.t1!.pid = 4242;
      writeFileSync(at, JSON.stringify(state));
    });
    expect(await s.mgr.startForRemote("t1")).toBe(false);
    expect(h.children).toHaveLength(n);
    expect(reasons()).toEqual(["session_held_by_process"]);
  });
});

describe("a continue that cannot be counted on disk", () => {
  const failAfterRound = (s: ReturnType<typeof after>) => {
    const real = s.record.flush.bind(s.record);
    let calls = 0;
    s.record.flush = async () => (++calls === 1 ? real() : false); // the round is written, the count is not
    return () => { s.record.flush = real; };
  };

  it("still delivers the message of the user that waits for the start, and counts nothing", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await cutOff(h, at);
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    let asked = 0;
    const real = h.deps.taskView;
    h.deps.taskView = async () => { if (++asked > 1) await gate; return real(); };
    const s = after(h, at);
    const restore = failAfterRound(s);
    const run = s.run();
    await pause(100);
    const sent = sendAs(s.mgr, "t1", { type: "send", text: "mine" });
    await pause(20);
    open();
    expect(await sent).toBeNull();
    await finish(h, n, run);
    restore();
    await s.record.flush();
    expect(sentTexts(h, n)).toHaveLength(1);
    expect(sentTexts(h, n)[0]).toContain("mine");
    expect(onDisk(at).chats.t1!.continuedAt ?? []).toHaveLength(0);
    expect(reasons()).toEqual(["user_message"]); // the message took the continue when it arrived
  });

  it("starts nothing without a waiting message, and counts nothing", async () => { // @covers FR-01.86
    const { h, at, n, s, run, open } = await waiting();
    const real = s.record.flush.bind(s.record);
    s.record.flush = async () => false;
    expect(await s.mgr.startForRemote("t1")).toBe(false);
    s.record.flush = real;
    await s.record.flush();
    expect(h.children).toHaveLength(n);
    expect(onDisk(at).chats.t1!.continuedAt ?? []).toHaveLength(0);
    open();
    await finish(h, n, run);
    expect(sentTexts(h, n)).toEqual([]);
  });
});

describe("only a start marked for the continue sends it", () => {
  const send = (start: Parameters<ChatContinues["send"]>[1]) => {
    const written: string[] = [];
    const continues = new ChatContinues(() => null, async () => true);
    const session = new ChatSession("t1");
    continues.offer("t1");
    continues.send({ taskId: "t1", session, proc: { write: (l: string) => written.push(l) } } as unknown as Entry, start);
    return written.length;
  };

  it("sends for the marked start and not for another one that needs a conversation", () => { // @covers FR-01.86
    expect(send({ continuation: true })).toBe(1);
    expect(send({ needsConversation: true } as never)).toBe(0);
    expect(send({})).toBe(0);
  });
});

describe("the reserved words typed by a user", () => {
  it("show as the line at once, and still count as the user's message", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await cutOff(h, at);
    const s = after(h, at);
    await finish(h, n, s.run());
    await s.record.flush();
    expect(onDisk(at).chats.t1!.continuedAt).toHaveLength(1);
    await sendAs(s.mgr, "t1", { type: "send", text: `${CONTINUE_TEXT}\n` });
    await s.record.flush();
    expect(s.mgr.sessionOf("t1")!.items.filter((i) => i.kind === "user").at(-1)).toMatchObject({ continued: true });
    expect(onDisk(at).chats.t1!.continuedAt ?? []).toHaveLength(0);
  });

  it("show as the line when they come from another device", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    const feed = (o: unknown) => session.feed(parseCliLine(JSON.stringify(o)));
    const uuid = "00000000-0000-4000-8000-0000000000bb";
    feed({ type: "command_lifecycle", command_uuid: uuid, state: "queued" });
    feed({ type: "command_lifecycle", command_uuid: uuid, state: "started" });
    feed(initLine());
    feed({ type: "user", message: { role: "user", content: [{ type: "text", text: CONTINUE_TEXT }] }, uuid, isReplay: true, origin: { kind: "human" } });
    expect(session.items.find((i) => i.kind === "user")).toMatchObject({ remote: true, continued: true });
  });
});
