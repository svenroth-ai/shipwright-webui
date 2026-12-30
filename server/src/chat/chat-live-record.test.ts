/*
 * chat-live-record.test.ts — the durable record of the chats with a running process
 * (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-1 and R-3).
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { ChatLiveRecord, liveRecordFile } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";

const file = () => liveRecordFile(mkdtempSync(path.join(os.tmpdir(), "chat-live-")), 3847);
const on = { wish: true, mode: "default", model: null, pid: null, procStart: null, exits: 0 };
const chatsOf = (at: string) => new ChatLiveRecord(at).snapshot().chats;

afterEach(() => { vi.useRealTimers(); });

function setup(graceMs = 20) {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const h = harness();
  const at = file();
  const record = new ChatLiveRecord(at);
  const mgr = new ChatManager(h.deps);
  mgr.lifecycle.use(record, { graceMs });
  /** What a freshly started server would read. */
  const stored = async () => { await record.flush(); return Object.fromEntries(Object.entries(chatsOf(at)).map(([id, c]) => [id, c.wish])); };
  const say = () => sendAs(mgr, "t1", { type: "send", text: "hi" });
  return { h, at, record, mgr, stored, say };
}

describe("the file", () => {
  it("round-trips through a fresh reader, one file per server port", async () => { // @covers FR-01.86
    const at = file();
    expect(path.basename(at)).toBe("chat-live-3847.json");
    const a = new ChatLiveRecord(at, { now: () => 5 });
    a.put("t1", on);
    a.put("t2", { ...on, wish: false });
    a.patch("t2", { wish: true, mode: "plan", pid: 7, procStart: "s" });
    a.patch("t9", { wish: true }); // not recorded: a change adds nothing
    a.put("t3", on);
    a.remove("t3");
    a.setChoices({ t2: true });
    a.setRounds([1, 2]);
    await a.flush();
    const read = new ChatLiveRecord(at).snapshot();
    expect(read.chats).toEqual({ t1: { ...on, aliveAt: 5 }, t2: { wish: true, mode: "plan", model: null, pid: 7, procStart: "s", aliveAt: 5, exits: 0 } });
    expect(read).toMatchObject({ choices: { t2: true }, rounds: [1, 2] });
  });

  it.each(["", "{torn", "[]", "null", '{"schemaVersion":2,"chats":{"t1":{"wish":true}}}', '{"schemaVersion":1,"chats":[1]}', '{"schemaVersion":1,"chats":{"t1":{"wish":"yes"}}}'])("reads %j as empty and can be written again", async (text) => { // @covers FR-01.86
    const at = file();
    writeFileSync(at, text);
    const r = new ChatLiveRecord(at);
    expect(r.snapshot().chats).toEqual({});
    r.put("t1", on);
    await r.flush();
    expect(Object.keys(chatsOf(at))).toEqual(["t1"]);
  });

  it("a missing file reads as empty, and a failed write is logged and breaks nothing", async () => { // @covers FR-01.86
    const at = file();
    expect(chatsOf(at)).toEqual({});
    writeFileSync(at + ".blocker", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const r = new ChatLiveRecord(path.join(at + ".blocker", "x.json"));
    expect(() => r.put("t1", on)).not.toThrow();
    await r.flush();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("what the manager writes", () => {
  it("adds a started chat with its wish and follows a change of it", async () => { // @covers FR-01.86
    const s = setup();
    await s.say();
    expect(await s.stored()).toEqual({ t1: false });
    s.mgr.remote.set("t1", true);
    expect(await s.stored()).toEqual({ t1: true });
    s.mgr.remote.settingSaved(false); // clears every own choice
    expect(await s.stored()).toEqual({ t1: false });
    s.mgr.remote.settingSaved(true);
    expect(await s.stored()).toEqual({ t1: true });
    s.mgr.killAll();
  });

  it.each(["stopped", "idle_timeout", "made_room", "view_switched", "task_closed", "task_taken"] as const)("removes it when the server ends the chat as %s", async (reason) => { // @covers FR-01.86
    const s = setup();
    await s.say();
    s.mgr.endTask("t1", reason);
    expect(await s.stored()).toEqual({});
  });

  it("removes a process that ended by itself, only after the grace a dying server needs", async () => { // @covers FR-01.86
    const s = setup(40);
    await s.say();
    s.h.children[0]!.line(initLine());
    // The grace runs on a fake clock: reading the file takes longer than the grace on a loaded host.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    s.h.children[0]!.emitExit(1);
    await vi.advanceTimersByTimeAsync(39);
    expect(Object.keys(s.record.snapshot().chats)).toEqual(["t1"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.record.snapshot().chats).toEqual({});
    vi.useRealTimers(); // the file is read on real time
    expect(await s.stored()).toEqual({});
  });

  it("keeps the entry when the server shuts down, also for exits seen during the shutdown", async () => { // @covers FR-01.86
    const s = setup(10);
    await s.say();
    s.h.children[0]!.emitExit(null, "SIGINT"); // the console signal reaches the child before the server is gone
    s.mgr.killAll();
    await new Promise((r) => setTimeout(r, 40));
    expect(Object.keys(await s.stored())).toEqual(["t1"]);
    const t = setup();
    await t.say();
    t.mgr.killAll();
    expect(Object.keys(await t.stored())).toEqual(["t1"]);
  });

  it("writes nothing for a spawn that fails", async () => { // @covers FR-01.86
    const s = setup();
    s.h.deps.spawn = () => { throw new Error("spawn ENOENT"); };
    expect((await s.say())?.code).toBe("spawn_failed");
    await s.record.flush();
    expect(() => readFileSync(s.at)).toThrow();
  });
});
