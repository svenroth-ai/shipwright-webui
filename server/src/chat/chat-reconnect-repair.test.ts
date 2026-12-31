/*
 * chat-reconnect-repair.test.ts — review round 4 of the chat that stays reachable (FR-01.86): a choice made while a chat waits,
 * a session file that is written again during the wait, a record that could not be written or read, a power cut, and a server
 * that never listens.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { SESSION_BUSY_MS } from "./chat-live-elsewhere.js";
import { ChatLiveRecord } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { after, before, captureLog, finish, onDisk, pause, server, world } from "./chat-reconnect-test-deps.js";
import { sendAs } from "./chat-test-deps.js";
import type { ChatClientFrame } from "./chat-types.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
const flagOf = (argv: string[], name: string) => argv[argv.indexOf(name) + 1];

/** A page opens the chat, sends one frame and leaves. */
async function visit(mgr: ChatManager, frame: ChatClientFrame): Promise<void> {
  const page = mgr.attach("t1", () => undefined);
  await pause();
  expect(await mgr.handle("t1", frame, page.session)).toBeNull();
  page();
}

async function recorded(mode: string) {
  const { h, at } = world("t1");
  const n = await before(h, at, { t1: null }, true);
  const state = onDisk(at);
  state.chats.t1!.mode = mode;
  writeFileSync(at, JSON.stringify(state));
  return { h, at, n };
}

describe("a choice made while the chat waits for its reconnect", () => {
  it.each([
    ["mode", { type: "set_mode", mode: "plan" }, "--permission-mode", "plan"],
    ["model", { type: "set_model", model: "sonnet" }, "--model", "sonnet"],
  ] as const)("holds for the %s, after the page has left", async (_n, frame, flag, value) => { // @covers FR-01.86
    const { h, at, n } = await recorded("acceptEdits");
    const s = after(h, at, true);
    await visit(s.mgr, frame);
    await finish(h, n, s.run());
    expect(flagOf(h.calls[n]!.argv, flag)).toBe(value);
    await s.record.flush();
    expect(onDisk(at).chats.t1).toMatchObject(_n === "mode" ? { mode: "plan" } : { model: "sonnet" });
    s.mgr.killAll();
  });

  it("is written to the record at once, also when the start is skipped", async () => { // @covers FR-01.86
    const { h, at } = await recorded("acceptEdits");
    const state = onDisk(at);
    state.rounds = [h.deps.now(), h.deps.now(), h.deps.now()]; // the loop guard: entries stay, nothing starts
    writeFileSync(at, JSON.stringify(state));
    const s = after(h, at, true);
    await s.run();
    await visit(s.mgr, { type: "set_mode", mode: "plan" });
    await s.record.flush();
    expect(onDisk(at).chats.t1).toMatchObject({ mode: "plan" });
    s.mgr.killAll();
  });

  it("forgets the recorded values with the chat", async () => { // @covers FR-01.86
    const { h, at, n } = await recorded("plan");
    h.deps.chatDefaultMode = async () => "auto";
    const s = after(h, at, true);
    s.mgr.endTask("t1", "stopped");
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" });
    expect(flagOf(h.calls[n]!.argv, "--permission-mode")).toBe("auto");
    s.mgr.killAll();
  });
});

describe("a session file that is written again while the chat waits", () => {
  it("is waited for until it is really quiet, with one start", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    h.deps.now = () => Date.now();
    const n = await before(h, at, { t1: null }, true);
    h.state.sessionMtime = Date.now() - SESSION_BUSY_MS + 200;
    const s = after(h, at, true);
    const done = s.run();
    await pause(100);
    h.state.sessionMtime = Date.now() - SESSION_BUSY_MS + 700; // the orphan's last lines
    await finish(h, n, done);
    expect(h.children).toHaveLength(n + 1);
    s.mgr.killAll();
  });

  it("is given up after a few minutes, with one attempt", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    h.state.sessionMtime = h.state.clock;
    let slept = 0;
    let longest = 0;
    const sleep = async (ms: number) => { longest = Math.max(longest, ms); slept += ms; h.state.clock += ms; h.state.sessionMtime = h.state.clock; };
    await after(h, at, true, { sleep }).run();
    expect(h.children).toHaveLength(n);
    expect(slept).toBeGreaterThanOrEqual(2 * 60_000);
    expect(slept).toBeLessThanOrEqual(6 * 60_000);
    expect(longest).toBeLessThanOrEqual(5_000);
    expect(log.of("not reconnected")).toMatchObject([{ reason: "session_maybe_live_elsewhere" }]);
  });
});

describe("a write that failed", () => {
  const flaky = (at: string) => {
    const state = { broken: false };
    const lock = async () => { if (state.broken) throw Object.assign(new Error("locked"), { code: "ELOCKED" }); return async () => undefined; };
    return { state, record: new ChatLiveRecord(at, { lock, retryMs: 20 }) };
  };

  it("of the last chat's removal is repaired without another change", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const { state, record } = flaky(at);
    const mgr = new ChatManager(h.deps);
    mgr.lifecycle.use(record);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    await record.flush();
    state.broken = true;
    mgr.endTask("t1", "stopped");
    await record.flush();
    expect(Object.keys(onDisk(at).chats)).toEqual(["t1"]);
    state.broken = false;
    await pause(120);
    expect(onDisk(at).chats).toEqual({});
    mgr.killAll();
  });

  it("of an explicit off of a chat without a process is repaired too", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const { state, record } = flaky(at);
    const mgr = new ChatManager(h.deps);
    mgr.lifecycle.use(record);
    record.setRounds([1]);
    await record.flush();
    state.broken = true;
    mgr.remote.set("t1", false);
    await record.flush();
    state.broken = false;
    await pause(120);
    expect(onDisk(at).choices).toEqual({ t1: false });
    mgr.killAll();
  });

  it("is tried once more by the shutdown's flush", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    let broken = false;
    const record = new ChatLiveRecord(at, { lock: async () => { if (broken) throw new Error("locked"); return async () => undefined; }, retryMs: 60_000 });
    const mgr = new ChatManager(h.deps);
    mgr.lifecycle.use(record);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    await record.flush();
    broken = true;
    mgr.endTask("t1", "stopped");
    await record.flush();
    broken = false;
    mgr.killAll();
    await mgr.lifecycle.flush(1_000);
    expect(onDisk(at).chats).toEqual({});
  });
});

describe("a record that cannot be read at boot", () => {
  const busy = () => Object.assign(new Error("busy"), { code: "EBUSY" });

  it("is read again after a short lock", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    await before(h, at, { t1: null }, true);
    let calls = 0;
    const record = new ChatLiveRecord(at, { read: (f) => { if (calls++ === 0) throw busy(); return readFileSync(f, "utf8"); } });
    expect(calls).toBe(2);
    expect(Object.keys(record.snapshot().chats)).toEqual(["t1"]);
    expect(record.unreadable).toBe(false);
  });

  it.each([["is foreign", "{torn", undefined], ["stays locked", '{"kept":true}', () => { throw busy(); }]])("is kept aside when it %s", async (_n, text, read) => { // @covers FR-01.86
    const { at } = world("t1");
    writeFileSync(at, text);
    const record = new ChatLiveRecord(at, read ? { read, readRetryMs: 1 } : {});
    expect(record.unreadable).toBe(true);
    record.setRounds([1]);
    await record.flush();
    expect(readFileSync(`${at}.unreadable`, "utf8")).toBe(text);
    record.setRounds([2]);
    await record.flush();
    expect(readFileSync(`${at}.unreadable`, "utf8")).toBe(text); // the one copy stays
    expect(onDisk(at).rounds).toEqual([2]);
  });
});

describe("a recorded pid from before the last system boot", () => {
  const filetime = (ms: number) => String(BigInt(ms) * 10_000n + 116_444_736_000_000_000n);
  let start = "";
  const setup = async () => {
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    start = filetime(h.deps.now() - 3_600_000);
    const state = onDisk(at);
    Object.assign(state.chats.t1!, { pid: 4711, procStart: start });
    writeFileSync(at, JSON.stringify(state));
    h.state.clock += 60_000;
    return { h, at, n };
  };
  const registration = (registered: string) => async (_u: string, isStale: (pid: number, s: string | null) => Promise<boolean>) => ((await isStale(4711, registered)) ? null : 4711);

  it("and its registration do not hold the session", async () => { // @covers FR-01.86
    const { h, at, n } = await setup();
    const s = after(h, at, true, { uptimeSec: () => 10, sessionHolder: registration(start), isPidAlive: () => true, processStart: async () => start, fileStartComparable: true });
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + 1);
    s.mgr.killAll();
  });

  it("does not excuse a registration written since the boot", async () => { // @covers FR-01.86
    const { h, at, n } = await setup();
    const sinceBoot = filetime(h.deps.now() - 5_000);
    await after(h, at, true, { uptimeSec: () => 10, sessionHolder: registration(sinceBoot), processStart: async () => sinceBoot, fileStartComparable: true }).run();
    expect(h.children).toHaveLength(n);
    expect(log.of("not reconnected")).toMatchObject([{ reason: "session_held_by_process" }]);
  });
});

describe("before the server listens", () => {
  it("nothing is written, whatever changes; afterwards it is", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    await before(h, at, { t1: false, t2: false }, true);
    h.tasks.delete("t2");
    const text = readFileSync(at, "utf8");
    h.state.clock += 1_000;
    const s = after(h, at, true);
    s.mgr.remote.noteSetting(true); // what the settings read at boot does
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" });
    await s.mgr.lifecycle.flush(1_000);
    expect(readFileSync(at, "utf8")).toBe(text);
    expect(existsSync(`${at}.unreadable`)).toBe(false);
    await s.run();
    await s.record.flush();
    expect(onDisk(at)).toMatchObject({ choices: { t1: false }, chats: { t1: {} } });
    s.mgr.killAll();
  });

  it("a second server that never listens leaves a running server's record alone", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const first = server(h, at, true);
    await first.say("t1");
    await first.flush();
    const text = readFileSync(at, "utf8");
    const second = after(h, at, true);
    second.mgr.remote.noteSetting(false);
    second.mgr.killAll();
    await second.mgr.lifecycle.flush(1_000);
    expect(readFileSync(at, "utf8")).toBe(text);
    first.mgr.killAll();
  });
});
