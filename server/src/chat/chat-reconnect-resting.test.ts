/*
 * chat-reconnect-resting.test.ts — the reconnect at start with chats whose process had ended by itself (FR-01.86,
 * iterate-2026-12-23-chat-remote-reconnect-restart, P-5 to P-7 and P-10).
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { after, before, captureLog, finish, onDisk, pause, uuidOf, world } from "./chat-reconnect-test-deps.js";
import type { LiveChat } from "./chat-live-record.js";
import { sendAs } from "./chat-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
const left = () => log.of("left the reconnect record").map((l) => [l.taskId, l.reason]);
const skipped = () => log.of("not reconnected").map((l) => [l.taskId, l.reason]);

/** Every listed chat ran before the restart; `patch` then says how each stands in the file. */
async function restart(patch: Record<string, Partial<LiveChat>>, setting = true) {
  const { h, at } = world(...Object.keys(patch));
  const n = await before(h, at, Object.fromEntries(Object.keys(patch).map((id) => [id, null])), setting);
  const state = onDisk(at);
  for (const [id, part] of Object.entries(patch)) Object.assign(state.chats[id]!, part);
  writeFileSync(at, JSON.stringify(state));
  const s = after(h, at, setting);
  const argv = () => h.calls.slice(n).map((c) => c.argv[c.argv.indexOf("--resume") + 1]);
  return { h, at, n, s, argv };
}

describe("a resting entry at start", () => {
  it("connects again without a message and carries its count", async () => { // @covers FR-01.86
    const r = await restart({ t1: { exits: 2 } });
    await finish(r.h, r.n, r.s.run());
    expect(r.argv()).toEqual([uuidOf(1)]);
    await r.s.stored();
    expect(onDisk(r.at).chats.t1!.exits).toBe(2);
    r.s.mgr.killAll();
  });

  it("is left out after three own ends in a row, removed with that reason, and counts no round", async () => { // @covers FR-01.86
    const r = await restart({ t1: { exits: 3 } });
    await r.s.run();
    expect(r.argv()).toEqual([]);
    expect(await r.s.stored()).toEqual([]);
    expect(onDisk(r.at).rounds).toEqual([]);
    expect(skipped()).toEqual([["t1", "ended_repeatedly"]]);
    expect(left()).toEqual([["t1", "ended_repeatedly"]]);
  });

  it("with Remote Control off leaves with remote_off, whatever its count", async () => { // @covers FR-01.86
    const r = await restart({ t1: { exits: 3, wish: false } }, false);
    await r.s.run();
    expect(left()).toEqual([["t1", "remote_off"]]);
  });

  it("comes after the running chats, newest first, and only as far as places are left; the rest stays", async () => { // @covers FR-01.86
    const r = await restart({ t1: { exits: 1, aliveAt: 960_000 }, t2: { exits: 1, aliveAt: 990_000 }, t3: { pid: 4711, exits: 0 } });
    r.h.deps.maxProcesses = 2;
    await finish(r.h, r.n, r.s.run());
    expect(r.argv()).toEqual([uuidOf(3), uuidOf(2)]);
    expect(await r.s.stored()).toEqual(["t1", "t2", "t3"]);
    expect(skipped()).toEqual([["t1", "too_many_chats"]]);
    expect(left()).toEqual([]);
    r.s.mgr.killAll();
  });

  it("is not started again for a chat that had a process since this server started", async () => { // @covers FR-01.86
    const r = await restart({ t1: { exits: 1 } });
    r.s.mgr.lifecycle.use(r.s.record, { graceMs: 5 });
    r.s.mgr.remote.noteSetting(true);
    await sendAs(r.s.mgr, "t1", { type: "send", text: "hi" });
    r.h.children[r.n]!.emitExit(1);
    await pause(40);
    await r.s.run();
    expect(r.h.children).toHaveLength(r.n + 1);
    expect(await r.s.stored()).toEqual(["t1"]);
    r.s.mgr.killAll();
  });
});

describe("why a chat left the record", () => {
  it("says record_too_old for an entry past the idle limit", async () => { // @covers FR-01.86
    const r = await restart({ t1: { aliveAt: 0 } });
    await r.s.run();
    expect(left()).toEqual([["t1", "record_too_old"]]);
  });

  it("says nothing for a record that could not be read, and skips the round as such", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    writeFileSync(at, "{torn");
    await after(h, at, true).run();
    expect(log.of("reconnect at start")[0]).toMatchObject({ skipped: "record_unreadable" });
    expect(left()).toEqual([]);
  });

  it("gives the refusal of a reconnect that could not start", async () => { // @covers FR-01.86
    const r = await restart({ t1: {} });
    r.h.tasks.get("t1")!.state = "done";
    await r.s.run();
    expect(left()).toEqual([["t1", "task_done"]]);
  });
});
