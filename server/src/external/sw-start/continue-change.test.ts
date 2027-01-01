/* A read that leads to no write still replaces what the task page holds of the change. Invented changes only. */
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";

import { createSwContinue } from "./continue-change.js";

const change = { schema_version: 1, id: "one", next_step: "stop", run_active: false, question: { question: "Which colour?", answer_kind: "decision" } };

describe("going on with a 2.0 change", () => {
  // @covers FR-01.04
  it("hands the state it read to the task page when nothing is started", async () => {
    const changes = { expire: vi.fn(), replace: vi.fn() };
    const adder = { add: vi.fn() };
    const spawn = vi.fn(async () => ({ stdout: JSON.stringify(change), stderr: "", code: 0 }));
    const { continueChange } = createSwContinue({ changes, adder, spawn: spawn as never });
    const result = await continueChange({ id: "p1", path: "/p" }, "one", { question: "Another stop" });
    expect(result.error).toMatch(/has changed/);
    expect(changes.replace).toHaveBeenCalledWith("/p", change);
  });
});

describe("a message to a change no run works on", () => {
  const idle = { schema_version: 1, id: "one", next_step: "plan", run_active: false };
  const woken = (status: object, listed = "worktree /p/.worktrees/one\nbranch refs/heads/change/one\n") => {
    const spawn = vi.fn(async (command: string, _args: string[]) =>
      ({ stdout: command === "git" ? listed : JSON.stringify({ ...idle, ...status }), stderr: "", code: 0 }));
    const startRun = vi.fn(async (_request: { args: string[]; worktree: string }) => ({ error: null }));
    const flow = createSwContinue({ changes: { expire: vi.fn(), replace: vi.fn() }, adder: { add: vi.fn() }, spawn: spawn as never, startRun, dataDir: tmpdir() });
    return { flow, startRun, spawn };
  };
  const project = { id: "p1", path: "/p" };

  it("starts the one loop in the change's working copy, and nothing else of sw but reads", async () => {
    const { flow, startRun, spawn } = woken({});
    await Promise.all([flow.wake(project, "one"), flow.wake(project, "one")]);
    expect(startRun.mock.calls.map(([r]) => [r.worktree, r.args])).toEqual([["/p/.worktrees/one", ["-m", "sw", "loop", "one"]]]);
    expect(spawn.mock.calls.filter(([c]) => c !== "git").every(([, args]) => args[2] === "status")).toBe(true);
  });

  it("starts nothing for a message a turn already took, and starts for one that still waits", async () => {
    const taken = woken({ waiting_messages: [] });
    await taken.flow.wake(project, "one", ["ab".repeat(16)]);
    expect(taken.startRun).not.toHaveBeenCalled();
    const waits = woken({ waiting_messages: [{ message_id: "cd".repeat(16) }] });
    await waits.flow.wake(project, "one", ["ab".repeat(16), "cd".repeat(16)]);
    expect(waits.startRun).toHaveBeenCalledTimes(1);
    // An older `sw` lists no waiting messages: it cannot be asked, so the loop starts as before.
    const silent = woken({});
    await silent.flow.wake(project, "one", ["ab".repeat(16)]);
    expect(silent.startRun).toHaveBeenCalledTimes(1);
  });

  it("starts nothing at a stop the message did not release", async () => {
    const { flow, startRun } = woken({ next_step: "stop" });
    await flow.wake(project, "one");
    expect(startRun).not.toHaveBeenCalled();
  });

  it("hands the runner the mode the status names", async () => {
    const { flow, startRun } = woken({ mode: "autonomous" });
    await flow.wake(project, "one");
    expect(startRun.mock.calls[0]![0]).toMatchObject({ mode: "autonomous" });
  });

  it("rejects where the status or the working copy cannot be read, or the run never began", async () => {
    const failing = createSwContinue({ changes: { expire: vi.fn(), replace: vi.fn() }, spawn: vi.fn(async () => ({ stdout: "", stderr: "no sw", code: 1 })) as never, dataDir: tmpdir() });
    await expect(failing.wake(project, "one")).rejects.toThrow();
    const elsewhere = woken({}, "worktree /p\nbranch refs/heads/main\n");
    await expect(elsewhere.flow.wake(project, "one")).rejects.toThrow("working copy");
    const unstarted = woken({});
    unstarted.startRun.mockResolvedValueOnce({ error: "The run did not start." } as never);
    await expect(unstarted.flow.wake(project, "one")).rejects.toThrow("did not start");
  });

  it("starts nothing while a run works, where that is unknown, or for a delivered change", async () => {
    for (const status of [{ run_active: true }, { run_active: null }, { delivery: { status: "delivered" } }]) {
      const { flow, startRun } = woken(status);
      await flow.wake(project, "one");
      expect(startRun).not.toHaveBeenCalled();
    }
  });
});
