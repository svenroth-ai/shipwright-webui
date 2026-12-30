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
  it("remembers the request until the change shows the stop or the run ends", () => {
    for (const ended of [{ next_step: "stop" }, { run_active: false }]) {
      const stops = createSwStopRequests();
      stops.remember("/p", "a", "later");
      expect(stops.read("/p", change())).toBe("later");
      expect(stops.read("/p", change(ended))).toBeNull();
      expect(stops.read("/p", change())).toBeNull();
    }
  });
});
