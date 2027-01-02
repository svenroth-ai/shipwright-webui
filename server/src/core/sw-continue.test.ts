import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { continueSwChange, swWhyNothingStarts, swWhyNotResumable } from "./sw-continue.js";

const change = (over: Partial<SwChangeDetail> = {}): SwChangeDetail => ({ schema_version: 1, id: "a", next_step: "build", run_active: false, ...over });
const listed = "worktree /p/w\nbranch refs/heads/change/a\n";
const spawned = (resume: Awaited<ReturnType<CliChildSpawnFn>> = { code: 0, stdout: "", stderr: "" }) =>
  vi.fn<CliChildSpawnFn>(async (command) => (command === "git" ? { code: 0, stdout: listed, stderr: "" } : resume));
const stopped = change({ next_step: "stop", question: { answer_kind: "resume", question: "plan failed repeatedly" } });
const run = (over = {}) => ({ startRun: vi.fn(async () => ({ error: null as string | null })), spawn: spawned(), ...over });
const swCalls = (spawn: ReturnType<typeof spawned>) => spawn.mock.calls.filter(([c]) => c !== "git").map(([, args, o]) => [args[2], o.cwd]);

describe("which changes can be resumed", () => {
  // @covers FR-01.01
  it("is every idle change that does not wait for an answer", () => {
    expect(swWhyNotResumable(change())).toBeNull();
    expect(swWhyNotResumable(stopped)).toBeNull();
    for (const waiting of [
      { next_step: "stop", question: { answer_kind: "decision" } },
      { next_step: "stop", open_decisions: ["d1"] },
      { confirmation: { question: "Ok?", answer: null } },
      { next_step: "stop", question: { answer_kind: "unknown", unavailable: "How to answer it is not recorded." } },
      { next_step: "stop", question: { answer_kind: "unavailable", unavailable: "Resolve the reported blocker." } },
      { next_step: "stop", question: null },
      { run_active: true },
      { run_active: null },
      { delivery: { status: "delivered" } },
      { unavailable: "no" },
    ]) {
      expect(swWhyNotResumable(change(waiting))).not.toBeNull();
    }
  });
});

describe("continuing", () => {
  // @covers FR-01.01
  it("starts a loop alone when nothing is stopped", async () => {
    const deps = run();
    await continueSwChange("/p", "/runs", change(), deps);
    expect(swCalls(deps.spawn)).toEqual([]);
    expect(deps.startRun).toHaveBeenCalledWith(expect.objectContaining({ worktree: "/p/w", args: ["-m", "sw", "loop", "a"] }));
  });

  // @covers FR-01.01
  it("resumes a stop in the worktree first, then starts the loop", async () => {
    const deps = run();
    await continueSwChange("/p", "/runs", stopped, deps);
    expect(swCalls(deps.spawn)).toEqual([["resume", "/p/w"]]);
    expect(deps.startRun).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.01
  it("starts nothing when resume refuses or does not answer", async () => {
    const refused = run({ spawn: spawned({ code: 2, stdout: '{"step":"stop","reason":"Commit pending changes"}', stderr: "" }) });
    await expect(continueSwChange("/p", "/r", stopped, refused)).rejects.toThrow("Commit pending changes");
    const slow = run({ spawn: spawned({ code: null, stdout: "", stderr: "", spawnError: "timeout" }) });
    await expect(continueSwChange("/p", "/r", stopped, slow)).rejects.toThrow("It is not known whether it resumed");
    expect(refused.startRun).not.toHaveBeenCalled();
    expect(slow.startRun).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("says why the new loop stopped at once and names no terminal command", async () => {
    const deps = run({ startRun: vi.fn(async () => ({ error: "no model" })) });
    await expect(continueSwChange("/p", "/r", change(), deps)).rejects.toThrow(/its run stopped at once: no model$/);
  });
});

describe("what a guided change waits for", () => {
  // @covers FR-01.01
  it("runs an idle clarify step, which has asked nothing yet, without sw resume", async () => {
    expect(swWhyNotResumable(change({ next_step: "clarify", question: null, confirmation: null }))).toBeNull();
    const deps = run();
    await continueSwChange("/p", "/r", change({ next_step: "clarify" }), deps);
    expect(swCalls(deps.spawn)).toEqual([]);
    expect(deps.startRun).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.01
  it("says sw's own text for a stop it cannot answer", () => {
    const stop = change({ next_step: "stop", question: { answer_kind: "unavailable", unavailable: "Resolve the reported blocker." } });
    expect(swWhyNotResumable(stop)).toBe("Resolve the reported blocker.");
  });
});

// @covers FR-01.04
describe("after an answer", () => {
  it("leaves a stop that stands now alone and says why", () => {
    expect(swWhyNothingStarts(change({ next_step: "stop", reason: "Again", question: { answer_kind: "resume", question: "Again" } }))).toBe("Stopped: Again");
    expect(swWhyNothingStarts(change({ next_step: "stop", question: { answer_kind: "decision" } }))).toBe("This change waits for your answer; give it in the Inbox.");
    expect(swWhyNothingStarts(change({ next_step: "build" }))).toBeNull();
  });
});
