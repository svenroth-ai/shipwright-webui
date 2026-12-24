/*
 * chat-continue-doubt.test.ts — the guarantees of the continue under attack (FR-01.86): the user's send or stop takes a
 * waiting continue even when refused; the bound over time; the holder asked again before the child; a lock a killed server
 * left; a chat the user started while the round failed; the order of the rows.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { continueTimes, mayContinue } from "./chat-continue-limit.js";
import { CONTINUE_TEXT } from "./chat-continue-text.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatLiveRecord } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { after, answerInitialize, captureLog, finishStarted as finish, nobody, onDisk, pause, server, uuidOf, world } from "./chat-reconnect-test-deps.js";
import { planReconnect } from "./chat-restart-reconnect.js";
import { sendAs, type Harness } from "./chat-test-deps.js";
import type { ChatClientFrame, ChatServerFrame } from "./chat-types.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });

const MIN = 60_000;

/** The server before the restart: every chat has a turn that is still running. */
async function cutOff(h: Harness, at: string, ids: string[] = ["t1"], setting = false) {
  const s = server(h, at, setting);
  for (const [i, id] of ids.entries()) {
    await s.say(id);
    h.children[i]!.line(initLine({ session_id: h.tasks.get(id)!.sessionUuid }));
    await pause();
  }
  await s.stop();
  return h.children.length;
}
const sentTexts = (h: Harness, from: number) => h.children.slice(from).flatMap((c) => c.sent.filter((m) => m.type === "user").map((m) => JSON.stringify(m)));
const continuesSent = (h: Harness, from: number) => sentTexts(h, from).filter((t) => t.includes(CONTINUE_TEXT.slice(0, 40)));
const reasons = () => log.of("chat not continued after restart").map((l) => l.reason);

/** A restart whose reconnect waits for a quiet session file until `open` is called. */
async function waiting() {
  const { h, at } = world("t1");
  const n = await cutOff(h, at, ["t1"], true);
  let open!: () => void;
  const gate = new Promise<void>((r) => { open = r; });
  const quiet = h.state.sessionMtime!;
  h.state.sessionMtime = h.state.clock;
  const s = after(h, at, true, { sleep: async () => { await gate; h.state.clock += MIN; } });
  const run = s.run();
  await pause(50);
  const calm = () => { h.state.sessionMtime = quiet; };
  return { h, at, n, s, run, open, calm };
}

describe("the user's act while the continue waits", () => {
  it.each([["a send", { type: "send", text: "do something else" }, "user_message"], ["a stop", { type: "stop" }, "user_stop"]] as const)("takes it, although %s is refused", async (_n, frame, reason) => { // @covers FR-01.86
    const { h, at, n, s, run, open, calm } = await waiting();
    const refusal = await sendAs(s.mgr, "t1", frame as ChatClientFrame);
    expect(refusal?.code).toBe(frame.type === "send" ? "session_maybe_live_elsewhere" : "not_running");
    await s.record.flush();
    expect(onDisk(at).chats.t1!.turn ?? false).toBe(false);
    calm();
    open();
    await finish(h, n, run);
    expect(sentTexts(h, n)).toEqual([]);
    expect(reasons()).toEqual([reason]);
  });

  it("takes it when the start text of a launch is refused", async () => { // @covers FR-01.86
    const { h, n, s, run, open, calm } = await waiting();
    const real = { find: h.deps.findSession, view: h.deps.taskView };
    let asked = 0;
    h.deps.findSession = async () => null; // no conversation yet: the text is about to be sent
    h.deps.taskView = async () => (++asked === 1 ? real.view() : "terminal"); // and the start refuses
    await expect(s.mgr.startFromServer("t1", "the launch text")).rejects.toMatchObject({ code: expect.any(String) });
    Object.assign(h.deps, { findSession: real.find, taskView: real.view });
    calm();
    open();
    await finish(h, n, run);
    expect(continuesSent(h, n)).toEqual([]);
    expect(reasons()).toEqual(["user_message"]);
  });

  it("keeps it when a launch finds a conversation and so sends no text", async () => { // @covers FR-01.86
    const { h, n, s, run, open, calm } = await waiting();
    calm();
    expect(await s.mgr.startFromServer("t1", "the launch text")).toEqual({ started: false });
    open();
    await finish(h, n, run);
    expect(sentTexts(h, n)).toHaveLength(1);
    expect(continuesSent(h, n)).toHaveLength(1);
    expect(reasons()).toEqual([]);
  });

  it("sends the message alone when it succeeds", async () => { // @covers FR-01.86
    const { h, n, s, run, open, calm } = await waiting();
    calm();
    expect(await sendAs(s.mgr, "t1", { type: "send", text: "mine" })).toBeNull();
    open();
    await finish(h, n, run);
    expect(sentTexts(h, n)).toHaveLength(1);
    expect(sentTexts(h, n)[0]).toContain("mine");
  });
});

/** A restart of a chat whose record holds these continue times (minutes before now; negative: in the future). */
async function restartWith(minutesAgo: number[]) {
  const { h, at } = world("t1");
  const n = await cutOff(h, at);
  const state = onDisk(at);
  state.chats.t1!.continuedAt = minutesAgo.map((m) => h.state.clock - m * MIN);
  writeFileSync(at, JSON.stringify(state));
  const s = after(h, at);
  await finish(h, n, s.run());
  await s.record.flush();
  return { h, at, n };
}

describe("how often a chat is continued without the user", () => {
  it.each([
    ["two within the hour: refused", [59, 1], false],
    ["one of two older than an hour: allowed", [61, 1], true],
    ["both older than an hour: allowed", [61, 60], true],
    ["five in total: allowed", [500, 400, 300, 200, 100], true],
    ["six in total, the seventh: refused", [600, 500, 400, 300, 200, 100], false],
    ["times in the future after the clock was set back: refused", [-120, -90], false],
  ])("%s", async (_n, ago, allowed) => { // @covers FR-01.86
    const { h, n } = await restartWith(ago);
    expect(continuesSent(h, n)).toHaveLength(allowed ? 1 : 0);
    if (!allowed) expect(reasons()).toEqual(["continue_limit"]);
  });

  it("counts a time in the future as now, and writes it so", async () => { // @covers FR-01.86
    expect(mayContinue([10 * MIN, 9 * MIN], 0)).toBe(false);
    const { h, at } = await restartWith([-120]);
    const times = onDisk(at).chats.t1!.continuedAt!;
    expect(times).toHaveLength(2);
    expect(Math.max(...times)).toBeLessThanOrEqual(h.state.clock);
  });

  it("reads the number an earlier build wrote as that many continues at the entry's time", () => { // @covers FR-01.86
    expect(continueTimes(undefined, 2, 500)).toEqual([500, 500]);
    expect(continueTimes(undefined, 99, 500)).toHaveLength(6);
    expect(continueTimes(undefined, undefined, 500)).toEqual([]);
    expect(continueTimes([1, "x", 2], 5, 500)).toEqual([1, 2]);
  });
});

describe("a session taken while the count was written", () => {
  it("is not resumed by the reconnect", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await cutOff(h, at);
    const s = after(h, at);
    h.deps.sessionHeld = async () => (s.record.snapshot().chats.t1?.continuedAt?.length ?? 0) > 0;
    await s.run();
    expect(h.children).toHaveLength(n);
    expect(reasons()).toEqual(["session_held_by_process"]);
  });

  it("is not resumed by Connect now, and nothing is counted", async () => { // @covers FR-01.86
    const { h, at, n, s, run, open, calm } = await waiting();
    h.deps.sessionHeld = async () => (s.record.snapshot().chats.t1?.continuedAt?.length ?? 0) > 0;
    calm();
    expect(await s.mgr.startForRemote("t1")).toBe(false);
    await s.record.flush();
    expect(h.children).toHaveLength(n);
    expect(onDisk(at).chats.t1!.continuedAt ?? []).toEqual([]);
    expect(reasons()).toEqual(["session_held_by_process"]);
    open();
    await finish(h, n, run);
    expect(sentTexts(h, n)).toEqual([]);
  });
});

describe("a lock a killed server left", () => {
  it("is outlasted by the round write at the start", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await cutOff(h, at);
    mkdirSync(`${at}.weblock`);
    const s = after(h, at);
    await finish(h, n, s.run());
    expect(continuesSent(h, n)).toHaveLength(1);
  }, 45_000);
});

describe("a round that fails after the user started a chat", () => {
  it("leaves the mark of that chat's new turn", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await cutOff(h, at, ["t1", "t2"]);
    let fail!: () => void;
    const gate = new Promise<void>((r) => { fail = r; });
    const mgr = new ChatManager(h.deps);
    const record = new ChatLiveRecord(at, { now: () => h.deps.now(), lock: async () => { await gate; throw Object.assign(new Error("locked"), { code: "ELOCKED" }); } });
    const run = planReconnect(mgr, record, h.deps, async () => mgr.remote.noteSetting(false), nobody)();
    const sent = sendAs(mgr, "t1", { type: "send", text: "mine" });
    await pause(20);
    answerInitialize(h, n);
    await sent;
    h.children[n]!.line(initLine({ session_id: uuidOf(1) }));
    await pause();
    expect(record.snapshot().chats.t1!.turn).toBe(true);
    fail();
    await run;
    expect(record.snapshot().chats.t1!.turn).toBe(true);
    expect(record.snapshot().chats.t2!.turn ?? false).toBe(false);
    record.stop();
  });
});

describe("a message sent before the continue is confirmed", () => {
  it("shows below the continue, as after a reload", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await cutOff(h, at);
    const s = after(h, at);
    const run = s.run();
    for (let i = 0; i < 100 && h.children.length === n; i++) await pause(10);
    answerInitialize(h, n);
    for (let i = 0; i < 100 && sentTexts(h, n).length === 0; i++) await pause(10);
    const written = h.children[n]!.sent.find((m) => m.type === "user")!;
    let shown: { id: string; text?: string }[] = [];
    s.mgr.attach("t1", (f: ChatServerFrame) => {
      if (f.type === "snapshot") shown = [...f.items] as typeof shown;
      if (f.type === "item_added") shown.push(f.item as (typeof shown)[number]);
    });
    h.children[n]!.line(initLine({ session_id: uuidOf(1) }));
    await sendAs(s.mgr, "t1", { type: "send", text: "mine" });
    h.children[n]!.line({ type: "user", message: written.message, uuid: written.uuid, isReplay: true });
    await run;
    const order = (items: readonly { kind?: string; text?: string }[]) => items.filter((i) => i.kind === "user").map((i) => i.text).slice(-2);
    expect(order(s.mgr.sessionOf("t1")!.items as never)).toEqual([CONTINUE_TEXT, "mine"]);
    expect(order(shown as never)).toEqual([CONTINUE_TEXT, "mine"]);
    h.children[n]!.line(resultLine());
  });
});

describe("a line another device or program announced", () => {
  const spent = async (line: Record<string, unknown>) => {
    const { h, at } = world("t1");
    const n = await cutOff(h, at);
    const s = after(h, at);
    await finish(h, n, s.run());
    const uuid = "00000000-0000-4000-8000-0000000000cc";
    h.children[n]!.line({ type: "command_lifecycle", command_uuid: uuid, state: "queued" });
    h.children[n]!.line({ type: "user", uuid, isReplay: true, ...line });
    await pause();
    await s.record.flush();
    expect(s.mgr.sessionOf("t1")!.items.filter((i) => i.kind === "user" && i.remote)).toHaveLength(1); // shown either way
    return onDisk(at).chats.t1!.continuedAt ?? [];
  };
  const says = (content: string) => ({ message: { role: "user", content } });

  it.each([
    ["from another session, by its origin", { ...says("done"), origin: { kind: "peer" } }],
    ["from a background task, by its origin", { ...says("done"), origin: { kind: "task-notification" } }],
    ["without an origin, opening as a delivery", says("<task-notification>\n<task-id>1</task-id>")],
  ])("%s, leaves the count", async (_n, line) => { // @covers FR-01.86
    expect(await spent(line)).toHaveLength(1);
  });

  it.each([
    ["typed on the phone", { ...says("go on"), origin: { kind: "human" } }],
    ["without an origin and with ordinary text", says("go on")],
    ["typed by a human who quotes such a tag", { ...says("<task-notification> what is this?"), origin: { kind: "human" } }],
  ])("%s, clears the count", async (_n, line) => { // @covers FR-01.86
    expect(await spent(line)).toEqual([]);
  });
});

describe("a shutdown while a continue start is being checked", () => {
  it("leaves the mark for the next server", async () => { // @covers FR-01.86
    const { h, at, n, s, run, open, calm } = await waiting();
    let answer!: () => void;
    const held = new Promise<boolean>((r) => { answer = () => r(false); });
    h.deps.sessionHeld = () => held;
    calm();
    const clicked = s.mgr.startForRemote("t1");
    await pause(20);
    s.mgr.killAll();
    answer();
    expect(await clicked).toBe(false);
    open();
    await run;
    await s.record.flush();
    expect(h.children).toHaveLength(n);
    expect(onDisk(at).chats.t1!.turn).toBe(true);
  });
});
