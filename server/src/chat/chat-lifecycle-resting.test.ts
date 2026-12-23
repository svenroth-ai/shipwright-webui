/*
 * chat-lifecycle-resting.test.ts — a chat whose process ended by itself keeps its place on the record while Remote Control is
 * wanted, and every chat that leaves the record says why (FR-01.86, iterate-2026-12-23-chat-remote-reconnect-restart, P-1 to P-10).
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatLiveRecord, liveRecordFile } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { captureLog, onDisk, pause } from "./chat-reconnect-test-deps.js";
import { harness, sendAs, TASK_UUID } from "./chat-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
const left = () => log.of("left the reconnect record").map((l) => [l.taskId, l.reason]);

function setup(wish = true, graceMs = 10) {
  const h = harness();
  h.state.sessionMtime = h.state.clock - 3_600_000;
  const at = liveRecordFile(mkdtempSync(path.join(os.tmpdir(), "chat-resting-")), 3847);
  const record = new ChatLiveRecord(at, { now: () => h.deps.now() });
  const mgr = new ChatManager(h.deps);
  mgr.lifecycle.use(record, { graceMs });
  mgr.remote.noteSetting(wish);
  const entry = async () => { await record.flush(); return onDisk(at).chats.t1; };
  const say = () => sendAs(mgr, "t1", { type: "send", text: "hi" });
  /** The process of the n-th spawn ends by itself, and the grace passes. */
  const die = async (n = h.children.length - 1) => { h.children[n]!.line(initLine()); h.children[n]!.emitExit(1); await pause(graceMs + 40); };
  /** As if earlier server lives had counted: the restart carries the number over. */
  const seed = async (exits: number) => {
    record.put("t1", { wish: true, mode: "default", model: null, pid: null, procStart: null, exits });
    expect(await mgr.startForRemote("t1", { cause: "restart" })).toBe(true);
  };
  return { h, at, record, mgr, entry, say, die, seed };
}

const phoneMessage = (h: ReturnType<typeof setup>["h"]) => {
  const child = h.children[0]!;
  const uuid = "00000000-0000-4000-8000-0000000000bb";
  child.line({ type: "command_lifecycle", command_uuid: uuid, state: "queued" });
  child.line({ type: "command_lifecycle", command_uuid: uuid, state: "started" });
  child.line(initLine());
  child.line({ type: "user", message: { role: "user", content: [{ type: "text", text: "from the phone" }] }, parent_tool_use_id: null, uuid, isReplay: true, origin: { kind: "human" }, session_id: TASK_UUID });
};

describe("the record of an old server", () => {
  const read = (exits: unknown) => {
    const at = liveRecordFile(mkdtempSync(path.join(os.tmpdir(), "chat-resting-")), 3847);
    writeFileSync(at, JSON.stringify({ schemaVersion: 1, aliveAt: 1, rounds: [], choices: {}, chats: { t1: { wish: true, mode: null, model: null, pid: null, procStart: null, aliveAt: 1, ...(exits === undefined ? {} : { exits }) } } }));
    return new ChatLiveRecord(at).snapshot().chats.t1!.exits;
  };

  it("reads an entry without a count as never ended by itself, and takes only a whole number", () => { // @covers FR-01.86
    expect([undefined, -1, 1.5, "2", null].map(read)).toEqual([0, 0, 0, 0, 0]);
    expect(read(2)).toBe(2);
  });
});

describe("a process that ended by itself", () => {
  it("keeps a resting entry while Remote Control is wanted, and logs no removal", async () => { // @covers FR-01.86
    const s = setup();
    await s.say();
    await s.die();
    expect(await s.entry()).toMatchObject({ wish: true, pid: null, procStart: null, exits: 1 });
    expect(left()).toEqual([]);
    s.mgr.killAll();
  });

  it("leaves the record when Remote Control is off, with one line naming the reason", async () => { // @covers FR-01.86
    const s = setup(false);
    await s.say();
    await s.die();
    expect(await s.entry()).toBeUndefined();
    expect(left()).toEqual([["t1", "process_ended"]]);
  });

  it("counts a broken pipe as an end of its own", async () => { // @covers FR-01.86
    const s = setup();
    await s.say();
    s.h.children[0]!.emit("error", new Error("EPIPE"));
    await pause(60);
    expect((await s.entry())?.exits).toBe(1);
    s.mgr.killAll();
  });

  it("keeps the entry with its pid when the server goes down during the grace", async () => { // @covers FR-01.86
    const s = setup(true, 40);
    await s.say();
    s.h.children[0]!.emitExit(null, "SIGINT");
    s.mgr.killAll();
    await pause(80);
    expect(await s.entry()).toMatchObject({ exits: 0 });
  });

  it("lets a stop during the grace win", async () => { // @covers FR-01.86
    const s = setup(true, 40);
    await s.say();
    s.h.children[0]!.emitExit(1);
    s.mgr.endTask("t1", "stopped");
    await pause(80);
    expect(await s.entry()).toBeUndefined();
    expect(left()).toEqual([["t1", "stopped"]]);
  });

  it("lets a new process during the grace win", async () => { // @covers FR-01.86
    const s = setup(true, 40);
    await s.say();
    s.h.children[0]!.emitExit(1);
    await s.say();
    await pause(80);
    expect(await s.entry()).toMatchObject({ exits: 0 });
    expect(left()).toEqual([]);
    s.mgr.killAll();
  });
});

describe("a deliberate end", () => {
  it.each(["stopped", "idle_timeout", "made_room", "view_switched", "task_closed", "task_taken"] as const)("removes a resting chat as %s", async (reason) => { // @covers FR-01.86
    const s = setup();
    await s.say();
    await s.die();
    s.mgr.endTask("t1", reason);
    expect(await s.entry()).toBeUndefined();
    expect(left()).toEqual([["t1", reason]]);
  });

  it("logs nothing for a task that was never on the record", async () => { // @covers FR-01.86
    const s = setup();
    s.mgr.endTask("t1", "task_closed");
    await s.record.flush();
    expect(left()).toEqual([]);
  });

  it("of all chats forgets the resting ones too, a server shutdown does not", async () => { // @covers FR-01.86
    const a = setup();
    await a.say();
    await a.die();
    a.mgr.endAll("stopped");
    expect(await a.entry()).toBeUndefined();
    expect(left()).toEqual([["t1", "stopped"]]);
    const b = setup();
    await b.say();
    await b.die();
    b.mgr.killAll();
    expect((await b.entry())?.exits).toBe(1);
  });

  it("of all chats also forgets a chat that is only on the record, so it does not come back", async () => { // @covers FR-01.86
    const s = setup();
    s.record.put("t9", { wish: true, mode: "default", model: null, pid: null, procStart: null, exits: 1 }); // left over the limit by an earlier start
    s.mgr.endAll("stopped");
    await s.record.flush();
    expect(onDisk(s.at).chats).toEqual({});
    expect(left()).toEqual([["t9", "stopped"]]);
    expect(s.mgr.lifecycle.skipsReconnect("t9")).toBe(true);
  });

  it("switching Remote Control off keeps a resting entry and only changes its wish", async () => { // @covers FR-01.86
    const s = setup();
    await s.say();
    await s.die();
    s.mgr.remote.set("t1", false);
    expect(await s.entry()).toMatchObject({ wish: false, exits: 1 });
    s.mgr.remote.set("t1", true);
    expect((await s.entry())?.wish).toBe(true);
    expect(left()).toEqual([]);
    s.mgr.killAll();
  });
});

describe("the count of ends in a row", () => {
  it("is carried by a start of the reconnect and grows with the next own end", async () => { // @covers FR-01.86
    const s = setup();
    await s.seed(2);
    expect((await s.entry())?.exits).toBe(2);
    await s.die();
    expect((await s.entry())?.exits).toBe(3);
    s.mgr.killAll();
  });

  it("is reset by a message typed in the Command Center", async () => { // @covers FR-01.86
    const s = setup();
    await s.seed(2);
    await s.say();
    s.h.children[0]!.line(initLine());
    await pause();
    expect((await s.entry())?.exits).toBe(0);
    s.mgr.killAll();
  });

  it("is reset by a message even when the process dies before it says anything", async () => { // @covers FR-01.86
    const s = setup();
    await s.seed(2);
    await s.say();
    s.h.children[0]!.emitExit(1);
    await pause(60);
    expect((await s.entry())?.exits).toBe(1);
    s.mgr.killAll();
  });

  it("is reset by a message from the phone", async () => { // @covers FR-01.86
    const s = setup();
    await s.seed(2);
    phoneMessage(s.h);
    await pause();
    expect(s.mgr.sessionOf("t1")!.items.some((i) => i.kind === "user" && i.remote === true)).toBe(true);
    expect((await s.entry())?.exits).toBe(0);
    s.mgr.killAll();
  });

  it("is not reset by lines that carry no new message", async () => { // @covers FR-01.86
    const s = setup();
    await s.seed(2);
    s.h.children[0]!.line(initLine());
    s.h.children[0]!.line({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "ok" }] }, session_id: TASK_UUID });
    s.h.children[0]!.line(resultLine());
    await pause();
    expect((await s.entry())?.exits).toBe(2);
    s.mgr.killAll();
  });

  it("is reset by Connect now", async () => { // @covers FR-01.86
    const s = setup();
    s.record.put("t1", { wish: true, mode: "default", model: null, pid: null, procStart: null, exits: 3 });
    expect(await s.mgr.startForRemote("t1")).toBe(true);
    expect((await s.entry())?.exits).toBe(0);
    s.mgr.killAll();
  });
});
