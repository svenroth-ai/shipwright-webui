import { describe, expect, it, vi } from "vitest";
import { CodexTaskObserver } from "./codex-task-observer.js";
import type { ExternalTask } from "./sdk-sessions-store.js";
import type { OracleOutcome, OracleVerdict } from "./codex-oracle-runner.js";

function oracle(verdict: OracleVerdict, delivery_state?: "error" | "indeterminate"): OracleOutcome {
  return { kind: "ok", result: { verdict, phase: "iterate", session: "session", evidence: { delivery_state } } };
}

function setup(overrides: Partial<ExternalTask> = {}, discoverThreadId?: () => Promise<string | null>) {
  const task: ExternalTask = {
    taskId: "task", sessionUuid: "session", cwd: "/project", pluginDirs: [],
    projectId: "project", title: "Review a draft", state: "active", runtime: "codex", phase: "iterate",
    launchedAt: "2026-12-11T00:00:00Z", createdAt: "2026-12-11T00:00:00Z",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    ...overrides,
  };
  const clock = { now: 0, output: 0 as number | null, input: null as number | null };
  let row = task;
  const replaceRow = (patch: Partial<ExternalTask>) => { row = { ...row, ...patch }; };
  const beforePersist = vi.fn();
  const store = {
    list: () => [row], get: () => row,
    persist: vi.fn(async (apply: (rows: Map<string, ExternalTask>) => void) => {
      beforePersist();
      apply(new Map([[row.taskId, row]]));
    }),
  };
  const ptyManager = { getLastDataAt: () => clock.output, lastInputAt: () => clock.input, write: vi.fn(), attachCount: () => 0 };
  const runOracle = vi.fn<() => Promise<OracleOutcome>>().mockResolvedValue(oracle("not_done"));
  const isAutonomousCampaign = vi.fn(() => false);
  const observer = new CodexTaskObserver({
    store, ptyManager, getProjectById: () => ({ path: "/project" }), runOracle,
    isAutonomousCampaign, discoverThreadId, now: () => clock.now,
  });
  return { task, clock, store, beforePersist, replaceRow, ptyManager, runOracle, isAutonomousCampaign, observer };
}

// @covers FR-01.74
describe("Codex task observation", () => {
  it.each(["light", "codextender"] as const)("never writes or publishes a reminder for a quiet %s task", async (codexIntegrationMode) => {
    const { observer, clock, store, ptyManager, runOracle } = setup({ codexIntegrationMode });
    clock.now = 15 * 60 * 1000;
    for (const outcome of [oracle("not_done"), oracle("no_oracle"), { kind: "failed", reason: "unavailable" }] as const) {
      runOracle.mockResolvedValue(outcome);
      await observer.tick();
      clock.now += 60 * 1000;
      expect(observer.snapshot()).toEqual([]);
    }
    expect(runOracle).toHaveBeenCalledTimes(3);
    expect(ptyManager.write).not.toHaveBeenCalled();
    expect(store.persist).not.toHaveBeenCalled();
  });

  it.each(["active", "closed"] as const)("clears the launch warning on %s", async (resolution) => {
    const { observer, clock, task, runOracle, store } = setup({ state: "awaiting_external_start" });
    clock.now = 89_999;
    await observer.tick();
    expect(observer.snapshot()).toEqual([]);
    clock.now++;
    await observer.tick();
    expect(observer.snapshot()).toEqual([expect.objectContaining({ kind: "launch_confirmation_failed" })]);
    expect(task.state).toBe("awaiting_external_start");
    if (resolution === "active") task.state = "active";
    if (resolution === "closed") clock.output = null;
    await observer.tick();
    expect(observer.snapshot()).toEqual([]);
    expect(runOracle).not.toHaveBeenCalled();
    expect(store.persist).not.toHaveBeenCalled();
  });

  it("clears a launch warning when the start is acknowledged during thread discovery", async () => {
    const discovery = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
    const { observer, clock, task } = setup({ state: "awaiting_external_start" }, discovery);
    clock.now = 90_000;
    await observer.tick();
    expect(observer.snapshot()).toHaveLength(1);
    discovery.mockImplementationOnce(async () => { task.state = "active"; return null; });
    await observer.tick();
    expect(observer.snapshot()).toEqual([]);
  });

  it("reads the replacement row when launch is acknowledged during discovery", async () => {
    const discovery = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
    const { observer, clock, replaceRow, runOracle } = setup({ state: "awaiting_external_start" }, discovery);
    clock.now = 90_000;
    await observer.tick();
    expect(observer.snapshot()).toHaveLength(1);
    clock.now = 15 * 60 * 1000;
    discovery.mockImplementationOnce(async () => { replaceRow({ state: "idle" }); return null; });
    await observer.tick();
    expect(observer.snapshot()).toEqual([]);
    expect(runOracle).not.toHaveBeenCalled();
  });

  it.each(["output", "exit"] as const)("does not publish a new launch warning after terminal %s during discovery", async (activity) => {
    const discovery = vi.fn<() => Promise<string | null>>();
    const { observer, clock } = setup({ state: "awaiting_external_start" }, discovery);
    clock.now = 90_000;
    discovery.mockImplementationOnce(async () => { clock.output = activity === "exit" ? null : clock.now; return null; });
    await observer.tick();
    expect(observer.snapshot()).toEqual([]);
  });

  it("does not confuse shell output with confirmation of a launch", async () => {
    const { observer, clock } = setup({ state: "awaiting_external_start" });
    clock.now = 90_000;
    await observer.tick();
    clock.output = clock.now;
    await observer.tick();
    expect(observer.snapshot()).toEqual([expect.objectContaining({ kind: "launch_confirmation_failed" })]);
  });

  // @covers FR-01.01
  it("drops an earlier delivery failure once there is no project to check", async () => {
    let checkable = true;
    const { clock, store, ptyManager, runOracle } = setup();
    const observer = new CodexTaskObserver({
      store, ptyManager, runOracle, now: () => clock.now,
      getProjectById: () => (checkable ? { path: "/project" } : undefined),
    });
    clock.now = 15 * 60 * 1000;
    runOracle.mockResolvedValue(oracle("delivery_pending", "error"));
    await observer.tick();
    expect(observer.snapshot()).toHaveLength(1);
    checkable = false;
    await observer.tick();
    expect(observer.snapshot()).toEqual([]);
    expect(runOracle).toHaveBeenCalledOnce();
  });

  it("keeps an unresolved delivery failure when the transcript becomes idle", async () => {
    const { observer, clock, task, runOracle, store } = setup();
    clock.now = 15 * 60 * 1000;
    runOracle.mockResolvedValueOnce(oracle("delivery_pending", "error")).mockResolvedValue(oracle("done"));
    await observer.tick();
    expect(observer.snapshot()).toEqual([expect.objectContaining({ kind: "delivery_error" })]);
    task.state = "idle";
    await observer.tick();
    expect(observer.snapshot()).toEqual([expect.objectContaining({ kind: "delivery_error" })]);
    expect(runOracle).toHaveBeenCalledOnce();
    expect(store.persist).not.toHaveBeenCalled();
  });

  it("runs completion only after 15 minutes of inactivity and keeps Done and the board aligned", async () => {
    const { observer, clock, runOracle, store, ptyManager } = setup();
    clock.input = 2000;
    clock.now = clock.input + 15 * 60 * 1000 - 1;
    await observer.tick();
    expect(runOracle).not.toHaveBeenCalled();
    clock.now++;
    runOracle.mockResolvedValue(oracle("done"));
    await observer.tick();
    expect(store.get()).toMatchObject({ state: "done", boardColumn: "done" });
    expect(store.persist).toHaveBeenCalledOnce();
    expect(ptyManager.write).not.toHaveBeenCalled();
  });

  it("does not change task state if activity returns during the completion check", async () => {
    const { observer, clock, runOracle, store } = setup();
    clock.now = 15 * 60 * 1000;
    runOracle.mockImplementation(async () => { clock.output = clock.now; return oracle("done"); });
    await observer.tick();
    expect(store.persist).not.toHaveBeenCalled();
  });

  it.each(["idle", "relaunch"] as const)("ignores a late completion result after %s", async (change) => {
    const { observer, clock, replaceRow, runOracle, store } = setup();
    clock.now = 15 * 60 * 1000;
    runOracle.mockResolvedValueOnce(oracle("delivery_pending", "error"));
    await observer.tick();
    runOracle.mockImplementationOnce(async () => {
      replaceRow(change === "idle" ? { state: "idle" } : { launchedAt: "2026-12-11T00:01:00Z" });
      return oracle("done");
    });
    await observer.tick();
    expect(store.persist).not.toHaveBeenCalled();
    expect(observer.snapshot()).toEqual([expect.objectContaining({ kind: "delivery_error" })]);
  });

  it.each(["idle", "relaunch"] as const)("does not close a task after a concurrent %s is merged under the lock", async (change) => {
    const { observer, clock, replaceRow, runOracle, store, beforePersist } = setup();
    clock.now = 15 * 60 * 1000;
    runOracle.mockResolvedValueOnce(oracle("delivery_pending", "error"));
    await observer.tick();
    const concurrent = change === "idle" ? { state: "idle" as const } : { launchedAt: "2026-12-11T00:01:00Z" };
    beforePersist.mockImplementationOnce(() => replaceRow(concurrent));
    runOracle.mockResolvedValueOnce(oracle("done"));
    await observer.tick();
    expect(store.get()).toMatchObject(concurrent);
    expect(store.get().state).not.toBe("done");
    expect(observer.snapshot()).toEqual([expect.objectContaining({ kind: "delivery_error" })]);
  });

  it("does not attach an old thread when a relaunch was merged under the lock", async () => {
    const { observer, replaceRow, store, beforePersist } = setup({}, async () => "older-thread");
    const launchedAt = "2026-12-11T00:01:00Z";
    beforePersist.mockImplementationOnce(() => replaceRow({ launchedAt }));
    await observer.tick();
    expect(store.get().launchedAt).toBe(launchedAt);
    expect(store.get().threadId).toBeUndefined();
  });

  it.each(["active", "awaiting_external_start"] as const)("leaves a campaign-owned %s task to its campaign", async (state) => {
    const { observer, clock, runOracle, store, isAutonomousCampaign } = setup({ state });
    clock.now = 15 * 60 * 1000;
    isAutonomousCampaign.mockReturnValue(true);
    await observer.tick();
    expect(runOracle).not.toHaveBeenCalled();
    expect(store.persist).not.toHaveBeenCalled();
    expect(observer.snapshot()).toEqual([]);
  });

  it("does not check completion for Claude tasks without Codex runtime", async () => {
    const { observer, clock, runOracle } = setup({ runtime: "claude" });
    clock.now = 15 * 60 * 1000;
    await observer.tick();
    expect(runOracle).not.toHaveBeenCalled();
  });
});
