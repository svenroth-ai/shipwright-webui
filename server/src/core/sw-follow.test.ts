/* The page of a 2.0 change keeps up with a run that ends or starts (FR-01.86). Invented changes only. */
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSwContinue } from "../external/sw-start/continue-change.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { createSwChangeReader, SW_FOLLOW_GAP_MS, SW_FOLLOW_MAX_MS } from "./sw-change-reader.js";
import { swChatFrame } from "./sw-chat.js";
import { createSwStopRequests } from "./sw-stop.js";

const change = (over: Record<string, unknown> = {}) => ({ schema_version: 1, id: "one", next_step: "implement", run_active: true, ...over }) as unknown as SwChangeDetail;
const output = (over: Record<string, unknown> = {}) => JSON.stringify(change(over));

afterEach(() => vi.useRealTimers());

describe("following a change", () => {
  // @covers FR-01.86
  it("reads at once and then at a short pause until the run is over, and no further", async () => {
    vi.useFakeTimers();
    let active = true;
    const run = vi.fn(async () => output({ run_active: active }));
    const reader = createSwChangeReader({ run });
    reader.replace("/p", change());
    reader.follow!("/p", "one", (c) => c.run_active !== true);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3 * SW_FOLLOW_GAP_MS);
    expect(run).toHaveBeenCalledTimes(4);
    active = false;
    await vi.advanceTimersByTimeAsync(SW_FOLLOW_GAP_MS);
    expect(reader.peek("/p", "one")?.run_active).toBe(false);
    const after = run.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(run).toHaveBeenCalledTimes(after);
  });

  // @covers FR-01.86
  it("gives up after its time, also where the reads fail", async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => Promise.reject(new Error("The status command failed.")));
    const reader = createSwChangeReader({ run });
    reader.follow!("/p", "one", () => true);
    await vi.advanceTimersByTimeAsync(SW_FOLLOW_MAX_MS + SW_FOLLOW_GAP_MS);
    const done = run.mock.calls.length;
    expect(done).toBeGreaterThan(50);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(done);
  });
});

describe("a stop that ends the step", () => {
  // @covers FR-01.86
  it("is said until no run is active, although the stop is already recorded", () => {
    const stops = createSwStopRequests(() => 0);
    stops.remember("/p", "one", "The running step is being stopped.", "r1", true);
    expect(stops.read("/p", change({ next_step: "stop", steps: [{ step: "stop", time: "2026-01-01T00:00:00Z" }] }), "r1")).toBe("The running step is being stopped.");
    expect(stops.read("/p", change({ next_step: "stop", run_active: false }), "r1")).toBeNull();
  });
});

describe("what follows", () => {
  const followed = (status: Record<string, unknown>) => {
    const follow = vi.fn();
    const spawn = vi.fn(async (command: string, args: string[]) => {
      if (command === "git") return { code: 0, stdout: "worktree /p/w\nbranch refs/heads/change/one\n", stderr: "" };
      return { code: 0, stdout: args[2] === "stop" ? '{"step": "stop-requested", "reason": "later"}\n' : output(status), stderr: "" };
    });
    const flow = createSwContinue({
      changes: { expire: vi.fn(), replace: vi.fn(), follow }, adder: { add: vi.fn() }, spawn: spawn as never,
      startRun: vi.fn(async () => ({ error: null })) as never, dataDir: mkdtempSync(path.join(tmpdir(), "sw-follow-")),
    });
    return { follow, flow };
  };
  const project = { id: "p", path: "/p" };

  // @covers FR-01.86
  it("an ended step is followed until the run is over, a step that is finished first is not", async () => {
    const ended = followed({});
    await ended.flow.requestStop(project, change(), { endStep: { says: "now", end: () => true } });
    expect(ended.follow).toHaveBeenCalledTimes(1);
    const until = ended.follow.mock.calls[0]![2] as (c: SwChangeDetail) => boolean;
    expect([until(change()), until(change({ next_step: "stop", run_active: false }))]).toEqual([false, true]);
    const after = followed({});
    await after.flow.requestStop(project, change(), { says: "after" });
    expect(after.follow).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a resumed change is followed until it shows its run", async () => {
    const resumed = followed({ run_active: false });
    await resumed.flow.continueChange(project, "one");
    expect(resumed.follow).toHaveBeenCalledTimes(1);
    const until = resumed.follow.mock.calls[0]![2] as (c: SwChangeDetail) => boolean;
    expect([until(change({ run_active: false })), until(change())]).toEqual([false, true]);
  });
});

describe("a waiting message of a stopped change", () => {
  const frame = (over: Record<string, unknown>) => swChatFrame("p", { change: change(over), error: null }, path.join(tmpdir(), "no-runs"));

  // @covers FR-01.86
  it("is marked as held only where no run works and the change stands on a stop", () => {
    expect(frame({ next_step: "stop", run_active: false }).stopped).toBe(true);
    expect(frame({ next_step: "stop", run_active: true }).stopped).toBeUndefined();
    expect(frame({ run_active: false }).stopped).toBeUndefined();
    expect(frame({ next_step: "stop", run_active: null }).stopped).toBeUndefined();
  });
});
