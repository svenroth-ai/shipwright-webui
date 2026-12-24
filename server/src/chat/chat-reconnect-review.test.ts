/*
 * chat-reconnect-review.test.ts — the external code review of the chat that stays reachable (FR-01.86): a reused pid that holds
 * the session, staged values of a dropped candidate, a round that could not be written, and a reconnect that must neither wait
 * in long steps nor fail loudly.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { ChatLiveRecord } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { planReconnect } from "./chat-restart-reconnect.js";
import { after, before, captureLog, finish, nobody, onDisk, world } from "./chat-reconnect-test-deps.js";
import { sendAs } from "./chat-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
const flagOf = (argv: string[], name: string) => argv[argv.indexOf(name) + 1];

async function recordedPlan(own: boolean | null = null) {
  const { h, at } = world("t1");
  h.deps.chatDefaultMode = async () => "auto";
  const n = await before(h, at, { t1: own }, true);
  const state = onDisk(at);
  Object.assign(state.chats.t1!, { mode: "plan", pid: 4711, procStart: "1000" });
  writeFileSync(at, JSON.stringify(state));
  return { h, at, n };
}

describe("a live registration of the session on the old child's pid", () => {
  it("blocks the start where the file's time cannot be compared, also when the process start differs", async () => { // @covers FR-01.86
    const { h, at, n } = await recordedPlan();
    await after(h, at, true, { sessionHolder: async (_u, isStale) => ((await isStale(4711, "whatever")) ? null : 4711), isPidAlive: () => true, processStart: async () => "2000" }).run();
    expect(h.children).toHaveLength(n);
    expect(log.of("not reconnected")).toMatchObject([{ reason: "session_held_by_process" }]);
  });
});

describe("the staged mode and model of a dropped candidate", () => {
  it.each([
    ["too old", async (w: Awaited<ReturnType<typeof recordedPlan>>) => { w.h.state.clock += w.h.deps.idleMs + 1; return after(w.h, w.at, true); }],
    ["switched off", async (w: Awaited<ReturnType<typeof recordedPlan>>) => { const state = onDisk(w.at); state.choices.t1 = false; writeFileSync(w.at, JSON.stringify(state)); return after(w.h, w.at, true); }],
    ["refused", async (w: Awaited<ReturnType<typeof recordedPlan>>) => after(w.h, w.at, true, { sessionHolder: async () => 99 })],
  ])("are gone when it is %s: a later message starts with the Settings default", async (_n, restart) => { // @covers FR-01.86
    const w = await recordedPlan();
    const s = await restart(w);
    await s.run();
    expect(w.h.children).toHaveLength(w.n);
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" });
    expect(flagOf(w.h.calls[w.n]!.argv, "--permission-mode")).toBe("auto");
    s.mgr.killAll();
  });

  it("stay while the loop guard keeps the entry, and the own choice is restored either way", async () => { // @covers FR-01.86
    const { h, at, n } = await recordedPlan(false);
    const off = after(h, at, true);
    await off.run();
    expect(off.mgr.remote.view("t1")).toMatchObject({ on: false, own: true });
    const w = await recordedPlan();
    const state = onDisk(w.at);
    state.rounds = [w.h.deps.now(), w.h.deps.now(), w.h.deps.now()];
    writeFileSync(w.at, JSON.stringify(state));
    const s = after(w.h, w.at, true);
    await s.run();
    await sendAs(s.mgr, "t1", { type: "send", text: "hi" });
    expect(flagOf(w.h.calls[w.n]!.argv, "--permission-mode")).toBe("plan");
    expect(h.children).toHaveLength(n);
    s.mgr.killAll();
  });
});

describe("a round that cannot be written", () => {
  it.each([["fails", async () => { throw Object.assign(new Error("locked"), { code: "ELOCKED" }); }], ["hangs", () => new Promise<never>(() => undefined)]])("starts nothing and keeps the candidates when the write %s", async (_n, lock) => { // @covers FR-01.86
    const { h, at, n } = await recordedPlan();
    const mgr = new ChatManager(h.deps);
    const record = new ChatLiveRecord(at, { now: () => h.deps.now(), lock });
    await planReconnect(mgr, record, h.deps, async () => mgr.remote.noteSetting(true), { ...nobody, roundWriteMs: 200 })();
    expect(h.children).toHaveLength(n);
    expect(log.of("chat reconnect at start").at(-1)).toMatchObject({ skipped: "round_not_recorded" });
    expect(Object.keys(onDisk(at).chats)).toEqual(["t1"]);
    record.stop();
  });
});

describe("the reconnect's own run", () => {
  it("has nothing to wait for without a record", async () => { // @covers FR-01.86
    const { h } = world();
    const t0 = Date.now();
    await new ChatManager(h.deps).lifecycle.flush(3_000);
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it("never rejects: a failure is one line with a code, without the error's text", async () => { // @covers FR-01.86
    const { h, at } = await recordedPlan();
    const s = after(h, at, true, { uptimeSec: () => { throw new Error("C:/Users/x/secret"); } });
    await expect(s.run()).resolves.toBeUndefined();
    expect(log.lines.filter((l) => l.includes("reconnect after the start failed"))).toEqual(["[chat] the reconnect after the start failed (error)"]);
    expect(log.lines.join("\n")).not.toContain("secret");
  });

  it("looks again every few seconds, so a file that goes quiet is noticed", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    h.state.sessionMtime = h.state.clock;
    const steps: number[] = [];
    const sleep = async (ms: number) => { steps.push(ms); h.state.clock += ms; h.state.sessionMtime = h.state.clock - 3_600_000; };
    const s = after(h, at, true, { sleep });
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + 1);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toBeLessThanOrEqual(5_000);
    s.mgr.killAll();
  });
});
