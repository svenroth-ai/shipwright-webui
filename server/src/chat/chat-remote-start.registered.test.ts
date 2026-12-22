/*
 * chat-remote-start.registered.test.ts — a start without a message never spawns a child for an entry the registry no longer holds
 * (FR-01.86): a page that leaves or a stop while the start is still checking must not leave an untracked process behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatManager } from "./chat-manager.js";
import { harness } from "./chat-test-deps.js";

beforeEach(() => void vi.spyOn(console, "log").mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

/** A resting chat whose start check is held until `release`. */
function held() {
  const h = harness();
  const found = { mtimeMs: h.state.clock - 3_600_000, sizeBytes: 100 };
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let calls = 0;
  h.deps.findSession = async () => { if (calls++ > 0) await gate; return found; }; // the first read is the history's
  const mgr = new ChatManager(h.deps);
  mgr.remote.set("t1", true);
  return { h, mgr, release };
}
const tick = () => new Promise((r) => setTimeout(r, 15));

describe("a start without a message while the entry goes", () => {
  it.each(["remote", "restart"] as const)("stays tracked when a page attaches and leaves during the check (%s)", async (cause) => { // @covers FR-01.86
    const { h, mgr, release } = held();
    const starting = mgr.startForRemote("t1", { cause });
    await tick();
    mgr.attach("t1", () => undefined)();
    release();
    expect(await starting).toBe(true);
    expect(h.children).toHaveLength(1);
    expect(mgr.isLive("t1")).toBe(true);
    mgr.killAll();
    expect(h.children[0]!.killed).toBe(true);
  });

  it.each(["remote", "restart"] as const)("spawns nothing when the task's chat was ended during the check (%s)", async (cause) => { // @covers FR-01.86
    const { h, mgr, release } = held();
    const codes: string[] = [];
    const starting = mgr.startForRemote("t1", { cause, refused: (c) => codes.push(c) });
    await tick();
    mgr.attach("t1", () => undefined)();
    mgr.endTask("t1", "stopped");
    release();
    expect(await starting).toBe(false);
    expect(h.children).toHaveLength(0);
    expect(codes).toEqual(["start_cancelled"]);
  });
});
