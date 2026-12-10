import { describe, expect, it, vi } from "vitest";
import type { OracleOutcome, OracleVerdict } from "./codex-oracle-runner.js";
import { CodexTaskWatcher } from "./codex-task-watcher.js";
import type { ExternalTask } from "./sdk-sessions-store.js";
import { validateExternalTask } from "./sdk-sessions-validate.js";

const task: ExternalTask = {
  taskId: "task-1", sessionUuid: "session-1", cwd: "/project", pluginDirs: [],
  state: "active", title: "Reconcile invoice totals", projectId: "project-1",
  runtime: "codex", phase: "iterate", createdAt: "2026-12-10T00:00:00Z",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
};
const WINDOW = 600_000;

function fixture(initialVerdict: OracleVerdict = "not_done", currentTask = task) {
  const clock = { now: WINDOW, data: 0 as number | null, input: null as number | null };
  const context = { verdict: initialVerdict, campaign: false, screen: "", attached: false };
  const persist = vi.fn(async () => undefined);
  const write = vi.fn();
  const stored = { ...currentTask };
  const patch = vi.fn((_taskId: string, update: Partial<ExternalTask>) => Object.assign(stored, update));
  const runOracle = vi.fn(async (): Promise<OracleOutcome> => ({
    kind: "ok", result: { verdict: context.verdict, phase: "iterate", session: task.sessionUuid, evidence: {} },
  }));
  const ptyManager = { getLastDataAt: () => clock.data, lastInputAt: () => clock.input, attachCount: () => Number(context.attached), write };
  const startWatcher = () => new CodexTaskWatcher({
    store: { list: () => [stored], get: () => stored, patch, persist },
    ptyManager,
    getProjectById: () => ({ path: "/project" }),
    runOracle,
    isAutonomousCampaign: () => context.campaign,
    stallTimeoutMs: WINDOW,
    now: () => clock.now,
    peekTerminalText: () => context.screen,
  });
  const watcher = startWatcher();
  const nextStall = async () => {
    clock.data = clock.now + 60_000; // genuine output, beyond the echo window
    clock.now = clock.data + WINDOW;
    await watcher.tick();
  };
  return { clock, context, watcher, write, patch, runOracle, nextStall, stored, persist };
}

describe("Codex stall reminder submission and limits", () => {
  // @covers FR-01.74/AC04
  it.each(["not_done", "no_oracle"] as const)("submits the named task with one Enter for %s", async (verdict) => {
    const title = `Reconcile\x1b[201~\r\ninvoice totals`;
    const { watcher, write } = fixture(verdict, { ...task, title });
    await watcher.tick();
    expect(write.mock.calls).toEqual([["task-1", "\x1b[200~[Shipwright] Checking in on: Reconcile 201 invoice totals. Reply with a SHIPWRIGHT-STATUS block whether you are done or still working. If you are still working, continue after the reply.\x1b[201~\r", "server"]]);
  });

  // @covers FR-01.74/AC11
  it("switches to one Inbox notice after two reminders despite fresh output and terminal replacement", async () => {
    const { watcher, write, clock, nextStall } = fixture();
    await watcher.tick();
    await nextStall();
    clock.data = null;
    await watcher.tick();
    expect(watcher.snapshot()).toEqual([]);
    await nextStall();
    expect(write).toHaveBeenCalledTimes(2);
    expect(watcher.snapshot()).toEqual([expect.objectContaining({ kind: "nudge_limit_reached" })]);
    clock.data = clock.now + 1;
    clock.now = clock.data;
    await watcher.tick();
    expect(watcher.snapshot()).toEqual([]);
  });

  // @covers FR-01.74/AC11
  it("keeps the persisted limit across watcher restart and completion-check failure", async () => {
    const { watcher, write, stored, clock, runOracle, nextStall } = fixture();
    await watcher.tick();
    await nextStall();
    const reloaded = validateExternalTask(stored.taskId, JSON.parse(JSON.stringify(stored)), 4);
    expect(reloaded?.codexNudgeBudget).toMatchObject({ sent: 2 });
    const restarted = fixture("not_done", reloaded!);
    restarted.clock.now = clock.now + WINDOW;
    restarted.runOracle.mockResolvedValueOnce({ kind: "failed", reason: "offline" });
    await restarted.watcher.tick();
    expect(write).toHaveBeenCalledTimes(2);
    expect(restarted.write).not.toHaveBeenCalled();
    expect(restarted.watcher.snapshot()).toEqual([expect.objectContaining({ kind: "nudge_limit_reached" })]);
    expect(runOracle).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.74/AC11
  it("does not spend a reminder when the terminal attaches during reservation", async () => {
    const { context, watcher, persist, stored, write, nextStall } = fixture();
    await watcher.tick();
    persist.mockImplementationOnce(async () => { context.attached = true; });
    await nextStall();
    expect(write).toHaveBeenCalledTimes(1);
    expect(stored.codexNudgeBudget?.sent).toBe(1);
    context.attached = false;
    await nextStall();
    expect(write).toHaveBeenCalledTimes(2);
    await nextStall();
    expect(watcher.snapshot()).toEqual([expect.objectContaining({ kind: "nudge_limit_reached" })]);
  });

  // @covers FR-01.74/AC11
  it("clears an old Inbox notice when input resets the budget without producing output", async () => {
    const { watcher, clock, patch, write, nextStall } = fixture();
    await watcher.tick();
    await nextStall();
    await watcher.tick();
    expect(watcher.snapshot()).toEqual([expect.objectContaining({ kind: "nudge_limit_reached" })]);
    clock.input = ++clock.now;
    patch("task-1", { codexNudgeBudget: undefined }); // input hook persisted the reset
    await watcher.tick();
    expect(watcher.snapshot()).toEqual([]);
    clock.now += WINDOW;
    await watcher.tick();
    expect(write).toHaveBeenCalledTimes(3);
  });

  // @covers FR-01.74/AC04
  it("does not submit after Done if the task closes while reserving the slot", async () => {
    const { watcher, persist, patch, write } = fixture();
    persist.mockImplementationOnce(async () => { patch("task-1", { state: "done", codexNudgeBudget: undefined }); });
    await watcher.tick();
    expect(write).not.toHaveBeenCalled();
    expect(watcher.snapshot()).toEqual([]);
  });

  // @covers FR-01.74/AC04
  it("gives a fresh budget after operator input, without nudging immediately", async () => {
    const { watcher, write, clock, nextStall } = fixture();
    await watcher.tick();
    await nextStall();
    await nextStall();
    clock.input = ++clock.now;
    await watcher.tick();
    expect(write).toHaveBeenCalledTimes(2);
    expect(watcher.snapshot()).toEqual([]);
    clock.now += WINDOW;
    await watcher.tick();
    await nextStall();
    expect(write).toHaveBeenCalledTimes(4);
  });

  // @covers FR-01.74/AC04
  it("clears the Inbox and resets the budget on an authoritative done verdict", async () => {
    const { watcher, write, patch, context, nextStall } = fixture();
    await watcher.tick();
    await nextStall();
    await nextStall();
    context.verdict = "done";
    await watcher.tick();
    expect(patch).toHaveBeenCalledWith("task-1", { state: "done", boardColumn: "done", codexNudgeBudget: undefined });
    expect(watcher.snapshot()).toEqual([]);
    patch("task-1", { state: "active" }); // reopened task
    context.verdict = "not_done";
    await nextStall();
    expect(write).toHaveBeenCalledTimes(3);
  });

  // @covers FR-01.74/AC04
  it("honours a still-working reply on not_done without accepting a contradictory done report", async () => {
    const { watcher, write, context, patch, nextStall } = fixture();
    await watcher.tick();
    context.screen = '```SHIPWRIGHT-STATUS\n{"phase":"iterate","done":false}\n```';
    await nextStall();
    expect(write).toHaveBeenCalledTimes(1);
    context.screen = '```SHIPWRIGHT-STATUS\n{"phase":"iterate","done":true}\n```';
    await nextStall();
    expect(write).toHaveBeenCalledTimes(2);
    expect(patch).not.toHaveBeenCalledWith("task-1", expect.objectContaining({ state: "done" }));
  });

  // @covers FR-01.74/AC04
  it("clears prior watcher notices and stays silent once the session owns an autonomous campaign", async () => {
    const { watcher, write, runOracle, context, nextStall } = fixture();
    await watcher.tick();
    context.campaign = true;
    await nextStall();
    expect(write).toHaveBeenCalledTimes(1);
    expect(runOracle).toHaveBeenCalledTimes(1);
    expect(watcher.snapshot()).toEqual([]);
  });
});
