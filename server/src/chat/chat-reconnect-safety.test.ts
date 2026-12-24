/*
 * chat-reconnect-safety.test.ts — the bounds of the start without a user act (FR-01.86, iterate-2026-12-22-chat-stays-reachable,
 * review round 2): mode and model survive, a held session is never resumed, choices survive, the record is full state and its
 * removals belong to a process, a restart loop ends, and the log holds codes only.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatLiveRecord } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { after, before, captureLog, finish, onDisk, pause, recordOf, server, uuidOf, world } from "./chat-reconnect-test-deps.js";
import { sendAs } from "./chat-test-deps.js";
let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
const flagOf = (argv: string[], name: string) => argv[argv.indexOf(name) + 1];
const TEN_MIN = 10 * 60_000;
describe("permission mode and model", () => {
  it("come back with the chat, whatever the Settings default says", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    h.deps.chatDefaultMode = async () => "auto";
    const s = server(h, at, true);
    await s.say("t1");
    expect(flagOf(h.calls[0]!.argv, "--permission-mode")).toBe("auto");
    h.children[0]!.line(initLine({ session_id: uuidOf(1), permissionMode: "plan", model: "claude-opus-5-5" }));
    h.children[0]!.line(resultLine()); // the turn is over: nothing to continue
    await pause();
    await s.stop();
    const n = h.children.length;
    await finish(h, n, after(h, at, true).run());
    expect(flagOf(h.calls[n]!.argv, "--permission-mode")).toBe("plan");
    expect(flagOf(h.calls[n]!.argv, "--model")).toBe("claude-opus-5-5");
  });

  it.each([["an unknown mode", "bypassPermissions"], ["no mode", null]])("starts in default with %s in the record, and drops an invalid model", async (_n, mode) => { // @covers FR-01.86
    const { h, at } = world("t1");
    h.deps.chatDefaultMode = async () => "auto";
    const n = await before(h, at, { t1: null }, true);
    const state = onDisk(at);
    Object.assign(state.chats.t1!, { mode, model: "--dangerous" });
    writeFileSync(at, JSON.stringify(state));
    await finish(h, n, after(h, at, true).run());
    expect(flagOf(h.calls[n]!.argv, "--permission-mode")).toBe("default");
    expect(h.calls[n]!.argv).not.toContain("--model");
  });

  it("also hold for a message that reaches the chat before its reconnect", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    h.deps.chatDefaultMode = async () => "auto";
    const n = await before(h, at, { t1: null }, true);
    const state = onDisk(at);
    state.chats.t1!.mode = "plan";
    writeFileSync(at, JSON.stringify(state));
    const s = after(h, at, true);
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" });
    expect(flagOf(h.calls[n]!.argv, "--permission-mode")).toBe("plan");
  });
});

describe("a session that a live process holds", () => {
  it("is not resumed: a process registered on the session id", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    const s = after(h, at, true, { sessionHolder: async (uuid) => (uuid === uuidOf(1) ? 4711 : null) });
    await s.run();
    expect(h.children).toHaveLength(n);
    expect(log.of("not reconnected")).toMatchObject([{ taskId: "t1", reason: "session_held_by_process" }]);
    expect(await s.stored()).toEqual([]);
  });

  it("but Connect now keeps its own rules", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    const s = after(h, at, false, { sessionHolder: async () => 4711 });
    expect(await s.mgr.startForRemote("t1")).toBe(true);
    expect(h.children).toHaveLength(n + 1);
    s.mgr.killAll();
  });

  it("is not resumed: the earlier server's child, same pid and start time", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    const state = onDisk(at);
    Object.assign(state.chats.t1!, { pid: 4711, procStart: "1000" });
    writeFileSync(at, JSON.stringify(state));
    await after(h, at, true, { isPidAlive: (p) => p === 4711, processStart: async () => "1000" }).run();
    expect(h.children).toHaveLength(n);
    expect(log.of("not reconnected")).toMatchObject([{ reason: "orphan_process_alive" }]);
    writeFileSync(at, JSON.stringify(state));
    await finish(h, n, after(h, at, true, { isPidAlive: () => true, processStart: async () => "2000" }).run()); // the pid belongs to another process now
    expect(h.children).toHaveLength(n + 1);
  });

  it("records the child's pid and start time", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const mgr = new ChatManager(h.deps);
    const record = recordOf(h, at);
    mgr.lifecycle.use(record, { processStart: async (pid) => `start-of-${pid}` });
    const spawn = h.deps.spawn;
    h.deps.spawn = (...a) => Object.assign(spawn(...a), { pid: 4711 });
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    await pause();
    await record.flush();
    expect(onDisk(at).chats.t1).toMatchObject({ pid: 4711, procStart: "start-of-4711" });
  });
});

describe("a record that is too old", () => {
  it("is left alone past the idle limit, with one line", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await before(h, at, { t1: null, t2: null }, true);
    h.state.clock += h.deps.idleMs + 1;
    const s = after(h, at, true);
    await s.run();
    expect(h.children).toHaveLength(n);
    expect(log.of("chat reconnect at start")).toEqual([{ level: "info", message: "chat reconnect at start", entries: 2, skipped: "record_too_old" }]);
    expect(await s.stored()).toEqual([]);
  });

  it("is refreshed about once a minute while a chat runs", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const mgr = new ChatManager(h.deps);
    const record = recordOf(h, at);
    mgr.lifecycle.use(record, { heartbeatMs: 20 });
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    await record.flush();
    const first = onDisk(at).aliveAt;
    h.state.clock += 60_000;
    await pause(80);
    await record.flush();
    expect(onDisk(at).aliveAt).toBe(first + 60_000);
    mgr.killAll();
  });
});

describe("the chat's own choice", () => {
  it("off survives the restart and the next message does not switch Remote Control on", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: false }, true);
    const s = after(h, at, true);
    await s.run();
    expect(h.children).toHaveLength(n);
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" });
    expect(h.children[n]!.sent.some((m) => (m.request as { subtype?: string } | undefined)?.subtype === "remote_control")).toBe(false);
    s.mgr.killAll();
    const again = after(h, at, true); // a second restart keeps it too
    expect(again.mgr.remote.view("t1")).toMatchObject({ on: false, own: true });
  });

  it("is kept for a resting chat, and a chat that never chose stays on the setting", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const s = server(h, at, true);
    await s.say("t2");
    s.mgr.remote.set("t1", false); // no process
    await s.stop();
    expect(onDisk(at).choices).toEqual({ t1: false });
    const next = after(h, at, true);
    expect(next.mgr.remote.view("t1")).toMatchObject({ on: false, own: true });
    expect(next.mgr.remote.view("t2")).toMatchObject({ own: false });
  });

  it("is cleared by saving the setting", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const s = server(h, at, true);
    s.mgr.remote.set("t1", false);
    s.mgr.remote.settingSaved(false);
    await s.stop();
    expect(onDisk(at).choices).toEqual({});
  });
});

describe("the record is full state", () => {
  it("repairs a failed removal with the next write", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    let broken = false;
    const lock = async () => { if (broken) throw Object.assign(new Error("locked"), { code: "ELOCKED" }); return async () => undefined; };
    const record = new ChatLiveRecord(at, { now: () => h.deps.now(), lock });
    const mgr = new ChatManager(h.deps);
    mgr.lifecycle.use(record);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    await record.flush();
    broken = true;
    mgr.endTask("t1", "stopped");
    await record.flush();
    expect(Object.keys(onDisk(at).chats)).toEqual(["t1"]);
    broken = false;
    await sendAs(mgr, "t2", { type: "send", text: "hi" });
    await record.flush();
    expect(Object.keys(onDisk(at).chats)).toEqual(["t2"]);
    mgr.killAll();
  });

  it("holds no entry after stop and an immediate shutdown", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const s = server(h, at);
    await s.say("t1");
    s.mgr.endTask("t1", "stopped");
    await s.stop();
    expect(onDisk(at).chats).toEqual({});
  });

  it("does not hold the shutdown longer than the limit", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const mgr = new ChatManager(h.deps);
    mgr.lifecycle.use(new ChatLiveRecord(at, { lock: () => new Promise(() => undefined) }));
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const t0 = Date.now();
    await mgr.lifecycle.flush(50);
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
});

describe("a change belongs to a process", () => {
  it("a refusal that arrives after a message started the chat leaves its entry", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    let release!: (pid: number) => void;
    let asked!: () => void;
    const asking = new Promise<void>((r) => { asked = r; });
    const s = after(h, at, true, { sessionHolder: () => new Promise<number>((r) => { release = r; asked(); }) });
    const done = s.run();
    await asking; // not a fixed wait: on a slow machine the reconnect had not asked yet and there was nothing to release
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" }); // the reconnect is still asking who holds the session
    release(4711);
    await done;
    expect(h.children).toHaveLength(n + 1);
    expect(await s.stored()).toEqual(["t1"]);
    s.mgr.killAll();
  });

  it("the late exit of an old process leaves the newer one's entry", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const mgr = new ChatManager(h.deps);
    const record = recordOf(h, at);
    mgr.lifecycle.use(record, { graceMs: 30 });
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0]!.emitExit(1); // ends by itself: its removal waits
    await sendAs(mgr, "t1", { type: "send", text: "again" });
    expect(h.children).toHaveLength(2);
    await pause(80);
    await record.flush();
    expect(Object.keys(onDisk(at).chats)).toEqual(["t1"]);
    mgr.killAll();
  });
});

describe("a restart loop", () => {
  const round = async (h: ReturnType<typeof world>["h"], at: string) => {
    const s = after(h, at, true);
    const n = h.children.length;
    await finish(h, n, s.run());
    await s.record.flush();
    s.mgr.killAll();
    return h.children.length - n;
  };

  it("skips the reconnect after three rounds within ten minutes, once", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    await before(h, at, { t1: null }, true);
    expect([await round(h, at), await round(h, at), await round(h, at)]).toEqual([1, 1, 1]);
    expect(await round(h, at)).toBe(0);
    expect(log.of("chat reconnect at start").at(-1)).toMatchObject({ skipped: "reconnect_loop_guard" });
    expect(await round(h, at)).toBe(1); // the entries stayed: the next start has something to try
  });

  it("counts only the last ten minutes", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    h.deps.idleMs = 24 * TEN_MIN; // the record is never too old here
    await before(h, at, { t1: null }, true);
    for (let i = 0; i < 5; i++) {
      expect(await round(h, at)).toBe(1);
      h.state.clock += TEN_MIN / 2;
    }
  });
});

describe("the log at start", () => {
  it("says how many entries were read, or that the record was unreadable", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    await after(h, at, true).run();
    expect(log.of("chat reconnect at start")).toEqual([{ level: "info", message: "chat reconnect at start", entries: 0 }]);
    writeFileSync(at, "{torn");
    await after(h, at, true).run();
    expect(log.of("chat reconnect at start")[1]).toEqual({ level: "info", message: "chat reconnect at start", entries: 0, skipped: "record_unreadable" });
  });

  it("gives a failure as task id and a code, never the text of an error", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await before(h, at, { t1: null, t2: null }, true);
    const secret = "C:/Users/x/secret https://claude.ai/code/session_FIXTURE";
    h.deps.spawn = () => { throw new Error(secret); };
    const s = after(h, at, true, { sessionHolder: async (uuid) => { if (uuid === uuidOf(2)) throw new Error(secret); return null; } });
    await s.run();
    expect(h.children).toHaveLength(n);
    expect(log.of("not reconnected")).toEqual(expect.arrayContaining([
      { level: "info", message: "chat not reconnected after restart", taskId: "t1", reason: "spawn_failed" },
      { level: "info", message: "chat not reconnected after restart", taskId: "t2", reason: "error" },
    ]));
    expect(log.lines.join("\n")).not.toMatch(/secret|claude\.ai/);
  });
});
