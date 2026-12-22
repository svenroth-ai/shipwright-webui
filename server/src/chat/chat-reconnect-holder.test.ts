/*
 * chat-reconnect-holder.test.ts — what the reconnect after a restart makes of a registration or a record that cannot be taken at
 * face value (FR-01.86, review round 3): a reused pid, an unknown start time, a choice of a task that is gone.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { after, before, captureLog, finish, onDisk, world } from "./chat-reconnect-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });

describe("a registration or a record that cannot be taken at face value", () => {
  const recordedChild = async (procStart: string | null) => {
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    const state = onDisk(at);
    Object.assign(state.chats.t1!, { pid: 4711, procStart });
    writeFileSync(at, JSON.stringify(state));
    return { h, at, n };
  };
  /** A registration of pid 4711 on the session, with the file's own process start. */
  const registered = (registeredStart: string | null) => async (_uuid: string, isStale: (pid: number, s: string | null) => Promise<boolean>) => ((await isStale(4711, registeredStart)) ? null : 4711);

  it.each([
    ["the file's own start differs", "900", "none", "2000", true, 1],
    ["the file's own start matches", "2000", null, "2000", true, 0],
    ["the recorded child's start differs, no comparable file field", "900", "1000", "2000", false, 1],
    ["another pid than the recorded child's, no comparable file field", "900", "none", "2000", false, 0],
    ["the start time cannot be read", "900", "1000", null, true, 0],
  ] as const)("a registration when %s", async (_n, inFile, recorded, current, comparable, starts) => { // @covers FR-01.86
    const { h, at, n } = await recordedChild(recorded === "none" ? null : recorded);
    if (recorded === "none") { const s = onDisk(at); s.chats.t1!.pid = null; writeFileSync(at, JSON.stringify(s)); }
    const s = after(h, at, true, { sessionHolder: registered(inFile), isPidAlive: () => true, processStart: async () => current, fileStartComparable: comparable });
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + starts);
    if (starts === 0) expect(log.of("not reconnected")).toMatchObject([{ reason: "session_held_by_process" }]);
    s.mgr.killAll();
  });

  it("counts a live child with no recorded start time as the same process", async () => { // @covers FR-01.86
    const { h, at, n } = await recordedChild(null);
    await after(h, at, true, { isPidAlive: () => true, processStart: async () => "2000" }).run();
    expect(h.children).toHaveLength(n);
    expect(log.of("not reconnected")).toMatchObject([{ reason: "orphan_process_alive" }]);
  });

  it("drops the choice of a task that no longer exists", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await before(h, at, { t1: false, t2: false }, true);
    h.tasks.delete("t2");
    const s = after(h, at, true);
    await s.run();
    await s.record.flush();
    expect(onDisk(at).choices).toEqual({ t1: false });
    expect(h.children).toHaveLength(n);
  });
});
