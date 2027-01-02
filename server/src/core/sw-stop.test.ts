import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { createSwStopRequests, stopSwRun, SW_STOP_CAUSE, SwNotStopped, SwStopUnknown } from "./sw-stop.js";

const change = (over: Partial<SwChangeDetail> = {}): SwChangeDetail => ({ schema_version: 1, id: "a", next_step: "build", run_active: true, ...over });
const listed = "worktree /p/w\nbranch refs/heads/change/a\n";
const reply = `{"step": "stop-requested", "reason": "The stop takes effect after the current step: ${SW_STOP_CAUSE}"}\n`;
const spawned = (answer: Awaited<ReturnType<CliChildSpawnFn>> = { code: 0, stdout: reply, stderr: "" }) =>
  vi.fn<CliChildSpawnFn>(async (command) => (command === "git" ? { code: 0, stdout: listed, stderr: "" } : answer));

describe("Stop run", () => {
  // @covers FR-01.01
  it("runs sw stop with a fixed cause in the worktree and gives sw's sentence", async () => {
    const spawn = spawned();
    expect(await stopSwRun("/p", change(), spawn)).toEqual({ message: `The stop takes effect after the current step: ${SW_STOP_CAUSE}`, requested: true });
    expect(spawn.mock.calls[1][1]).toEqual(["-m", "sw", "stop", "a", SW_STOP_CAUSE]);
    expect(spawn.mock.calls[1][2]).toMatchObject({ cwd: "/p/w" });
  });

  // @covers FR-01.01
  it("asks nothing of an idle change or one whose liveness is unknown", async () => {
    const spawn = spawned();
    for (const run_active of [false, null]) {
      await expect(stopSwRun("/p", change({ run_active }), spawn)).rejects.toBeInstanceOf(SwNotStopped);
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("tells a refusal from a command that did not answer", async () => {
    const refused = spawned({ code: 2, stdout: '{"step":"stop","reason":"Commit pending changes"}', stderr: "" });
    await expect(stopSwRun("/p", change(), refused)).rejects.toThrow("Commit pending changes");
    const slow = spawned({ code: null, stdout: "", stderr: "", spawnError: "timeout" });
    await expect(stopSwRun("/p", change(), slow)).rejects.toBeInstanceOf(SwStopUnknown);
  });

  // @covers FR-01.01
  // @covers FR-01.86
  it("keeps whether the stop ends the running step, as long as it is remembered", () => {
    const stops = createSwStopRequests();
    stops.remember("/p", "a", "later", "r1");
    expect(stops.endsStep("/p", "a")).toBe(false);
    stops.remember("/p", "a", "now", "r1", true);
    expect(stops.endsStep("/p", "a")).toBe(true);
    stops.forget("/p", "a");
    expect(stops.endsStep("/p", "a")).toBe(false);
  });

  // @covers FR-01.01
  it("remembers the request until a read shows it as over", () => {
    const over: Array<[Partial<SwChangeDetail>, string | null]> = [
      [{ next_step: "stop" }, "r1"],
      [{ run_active: false }, "r1"],
      [{ steps: [{ time: "2026-01-01T00:00:05Z", step: "stop" }] }, "r1"],
      [{}, "r2"],
    ];
    for (const [shown, run] of over) {
      const stops = createSwStopRequests(() => Date.parse("2026-01-01T00:00:00Z"));
      stops.remember("/p", "a", "later", "r1");
      expect(stops.read("/p", change({ steps: [{ time: "2025-12-31T00:00:00Z", step: "stop" }] }), "r1")).toBe("later");
      expect(stops.read("/p", change(shown), run)).toBeNull();
      expect(stops.read("/p", change(), "r1")).toBeNull();
    }
  });
});
