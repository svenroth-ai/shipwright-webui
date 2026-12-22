/*
 * chat-reconnect-ageing.test.ts — review round 5 of the chat that stays reachable (FR-01.86): every entry ages on its own
 * (R-2a), a record that cannot be written is retried with a growing delay, and a registration in an unknown format holds.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { ChatLiveRecord, liveRecordFile } from "./chat-live-record.js";
import { after, before, captureLog, finish, onDisk, pause, uuidOf, world } from "./chat-reconnect-test-deps.js";
import { sendAs } from "./chat-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });

describe("an entry the loop guard kept", () => {
  it("ages on its own while another chat keeps the record fresh, and is then dropped, never started", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    await before(h, at, { t1: null, t2: null }, true);
    const state = onDisk(at);
    state.rounds = [h.deps.now(), h.deps.now(), h.deps.now()];
    writeFileSync(at, JSON.stringify(state));
    const s = after(h, at, true);
    s.mgr.lifecycle.use(s.record, { heartbeatMs: 20 });
    await s.run();
    s.mgr.remote.noteSetting(true); // the settings read at boot
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" });
    h.state.clock += h.deps.idleMs + 1;
    await pause(80); // the heartbeat
    await s.mgr.lifecycle.flush(1_000);
    expect(onDisk(at).chats.t1!.aliveAt).toBe(h.deps.now());
    expect(onDisk(at).chats.t2!.aliveAt).toBe(state.chats.t2!.aliveAt);
    s.mgr.killAll();
    await s.mgr.lifecycle.flush(1_000);
    const n = h.children.length;
    const next = after(h, at, true);
    await finish(h, n, next.run());
    expect(h.children).toHaveLength(n + 1);
    expect(h.calls[n]!.argv).toContain(uuidOf(1));
    expect(await next.stored()).toEqual(["t1"]);
    expect(log.of("not reconnected")).toEqual([{ level: "info", message: "chat not reconnected after restart", taskId: "t2", reason: "record_too_old" }]);
    next.mgr.killAll();
  });
});

describe("a record that cannot be written", () => {
  it("is retried with a growing delay, warns once per code, says when it is written again, and starts over", async () => { // @covers FR-01.86
    const at = liveRecordFile(world().at.replace(/[^\\/]+$/, ""), 3848);
    let tries = 0;
    let code: string | null = "ELOCKED";
    const lock = async () => { tries++; if (code) throw Object.assign(new Error("locked"), { code }); return async () => undefined; };
    const record = new ChatLiveRecord(at, { lock, retryMs: 10 });
    const warnings = () => log.lines.filter((l) => l.includes("could not be written"));
    const again = () => log.lines.filter((l) => l.includes("written again"));
    record.setRounds([1]);
    await pause(400); // 10 + 20 + 40 + 80 + 160: a flat delay would be about forty tries
    expect(tries).toBeGreaterThanOrEqual(3);
    expect(tries).toBeLessThanOrEqual(7);
    record.setRounds([2]);
    await record.flush();
    expect(warnings()).toHaveLength(1);
    code = "EPERM";
    await record.flush();
    await record.flush();
    expect(warnings()).toHaveLength(2);
    code = null;
    await record.flush();
    expect(onDisk(at).rounds).toEqual([2]);
    expect(again()).toHaveLength(1);
    code = "ELOCKED";
    record.setRounds([3]);
    await record.flush();
    const from = tries;
    await pause(80);
    expect(tries).toBeGreaterThan(from); // the delay is back at its base
    code = null;
    await pause(200);
    await record.flush();
    expect(onDisk(at).rounds).toEqual([3]);
    record.stop();
  });
});

describe("a registration in an unknown format on a pid from before the boot", () => {
  it.each([["an unknown format", "2026-12-22T10:00:00.000Z"], ["no start time", null]])("holds the session with %s, while the process has the recorded start", async (_n, registered) => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    const state = onDisk(at);
    Object.assign(state.chats.t1!, { pid: 4711, procStart: "1000" });
    writeFileSync(at, JSON.stringify(state));
    h.state.clock += 30_000;
    await after(h, at, true, { uptimeSec: () => 10, sessionHolder: async (_u, isStale) => ((await isStale(4711, registered)) ? null : 4711), processStart: async () => "1000" }).run();
    expect(h.children).toHaveLength(n);
    expect(log.of("not reconnected")).toMatchObject([{ reason: "session_held_by_process" }]);
  });
});
