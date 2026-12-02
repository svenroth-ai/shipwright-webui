/*
 * pty-manager.assistant-session.test.ts — an assistant's Claude Code pty in
 * the pty manager (assistant-sessions WU 4A2, brief 4b): the idle reaper's
 * longer grace with a hint first, the exit listener that records an
 * interrupted session, and the launch-once signal a browser attaching later
 * reads. New file: pty-manager.test.ts is bloat-baselined. No process runs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LeadwrightStateResult } from "../core/leadwright-state-reader.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { wireAssistantStart } from "../external/assistant-start/wiring.js";
import { SPAWNED_RUNS, THIS_SERVER } from "../external/assistant-start/session-run.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { ASSISTANT_GRACE_FACTOR, IdleReaper } from "./idle-reaper.js";
import { PtyManager, type PtyHandleApi } from "./pty-manager.js";

const H = 1000; // stands for the 12 h timeout

/** Deterministic manual scheduler (no fake globals), as idle-reaper.test.ts. */
function scheduler() {
  let now = 0;
  let seq = 0;
  const tasks = new Map<number, { fn: () => void; due: number }>();
  return {
    now: () => now,
    setTimeoutFn: ((fn: () => void, ms: number) => {
      tasks.set(++seq, { fn, due: now + ms });
      return seq as unknown as ReturnType<typeof setTimeout>;
    }) as never,
    clearTimeoutFn: ((id: number) => void tasks.delete(id)) as never,
    advance(ms: number) {
      const target = now + ms;
      for (;;) {
        const next = [...tasks.entries()].filter(([, t]) => t.due <= target).sort((a, b) => a[1].due - b[1].due)[0];
        if (!next) break;
        tasks.delete(next[0]);
        now = next[1].due;
        next[1].fn();
      }
      now = target;
    },
  };
}

describe("idle reaper: an assistant's pty", () => {
  // @covers FR-01.10
  it("is not reaped at the ordinary timeout: a hint with the close time comes first, the reap only after the longer grace", () => {
    const s = scheduler();
    const onReap = vi.fn();
    const reaper = new IdleReaper({ timeoutMs: H, onReap, setTimeoutFn: s.setTimeoutFn, clearTimeoutFn: s.clearTimeoutFn, now: s.now });
    reaper.touch("a", 0, true);
    s.advance(H - 1);
    expect(reaper.hint("a")).toBeNull();
    s.advance(1);
    expect(onReap).not.toHaveBeenCalled();
    expect(reaper.hint("a")).toBe(H * ASSISTANT_GRACE_FACTOR);
    s.advance(H * (ASSISTANT_GRACE_FACTOR - 1) - 1);
    expect(onReap).not.toHaveBeenCalled();
    s.advance(1);
    expect(onReap).toHaveBeenCalledExactlyOnceWith("a");
    expect(reaper.hint("a")).toBeNull();
  });

  // @covers FR-01.10
  it("activity or an attach after the hint clears it and starts the grace over; an ordinary pty is reaped at the timeout as before", () => {
    const s = scheduler();
    const onReap = vi.fn();
    const reaper = new IdleReaper({ timeoutMs: H, onReap, setTimeoutFn: s.setTimeoutFn, clearTimeoutFn: s.clearTimeoutFn, now: s.now });
    reaper.touch("a", 0, true);
    reaper.touch("shell", 0);
    s.advance(H);
    expect(onReap).toHaveBeenCalledExactlyOnceWith("shell");
    reaper.touch("a", 1, true);
    expect(reaper.hint("a")).toBeNull();
    expect(reaper.isArmed("a")).toBe(false);
  });

  // @covers FR-01.10
  it("a configured timeout of ten days still gives the long grace (no timer overflow fires the reap early)", () => {
    const s = scheduler();
    const onReap = vi.fn();
    const TEN_DAYS = 864_000_000;
    const reaper = new IdleReaper({ timeoutMs: TEN_DAYS, onReap, setTimeoutFn: s.setTimeoutFn, clearTimeoutFn: s.clearTimeoutFn, now: s.now });
    reaper.touch("a", 0, true);
    s.advance(TEN_DAYS);
    expect(reaper.hint("a")).not.toBeNull();
    s.advance(TEN_DAYS * (ASSISTANT_GRACE_FACTOR - 1) - 1);
    expect(onReap).not.toHaveBeenCalled();
    s.advance(1);
    expect(onReap).toHaveBeenCalledOnce();
  });

  // @covers FR-01.10
  it("a killed pty that is still emitting does not re-arm the reaper of the task's new, attached pty", () => {
    vi.useFakeTimers();
    try {
      const data: Array<(chunk: string) => void> = [];
      const pty = () => ({ onData: (cb: (chunk: string) => void) => (data.push(cb), { dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
      const mgr = new PtyManager({ spawn: () => pty(), idleTimeoutMs: H });
      const claude = { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } };
      mgr.spawn("t", claude);
      void mgr.kill("t"); // tears down at once; its process has not exited
      mgr.spawn("t", claude);
      mgr.attach("t", { id: "browser" }); // an attached client: the new pty is never idle
      data[0]("late output of the killed pty");
      vi.advanceTimersByTime(H * ASSISTANT_GRACE_FACTOR + 1);
      expect(mgr.get("t")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  // @covers FR-01.10
  it("the pty manager gives a Claude Code pty the assistant grace and a shell the ordinary one", () => {
    vi.useFakeTimers();
    try {
      const kills: string[] = [];
      const pty = (id: string) => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill: () => kills.push(id) }) as unknown as PtyHandleApi;
      const mgr = new PtyManager({ spawn: (file) => pty(file), idleTimeoutMs: H });
      mgr.spawn("assistant", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } });
      mgr.spawn("plain", { cwd: "/tmp", shell: "bash" });
      vi.advanceTimersByTime(H);
      expect(kills).toEqual(["bash"]);
      expect(mgr.idleHint("assistant")).not.toBeNull();
      vi.advanceTimersByTime(H * (ASSISTANT_GRACE_FACTOR - 1));
      expect(kills).toEqual(["bash", "C:/bin/claude.exe"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("exit listener and launch once", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function setup(task: Partial<ExternalTask>) {
    const dir = mkdtempSync(path.join(tmpdir(), "wu4a2-exit-"));
    dirs.push(dir);
    // One exit callback per spawned pty (exits[0] is the first process, exits[1] the next).
    const exits: Array<() => void> = [];
    const pty = () => ({ onData: () => ({ dispose() {} }), onExit: (cb: () => void) => (exits.push(cb), { dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
    const mgr = new PtyManager({ spawn: () => pty() });
    let row = { taskId: "t1", sessionUuid: "u", title: "x", state: "awaiting_external_start", claimedBy: "planner", ...task } as ExternalTask;
    const store = {
      get: (id: string) => (id === "t1" ? row : undefined),
      list: () => [row],
      refreshRowFromDisk: vi.fn(async () => row),
      persist: vi.fn(async (underLock?: (m: Map<string, ExternalTask>) => void) => {
        const m = new Map([["t1", row]]);
        underLock?.(m);
        row = m.get("t1")!;
      }),
    };
    const state: LeadwrightStateResult = { ok: true, state: { schemaVersion: 1, assistants: { planner: {} as never } } };
    wireAssistantStart({ store, ptyManager: mgr, policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: path.join(dir, "leads"), leadwrightCheckoutRoot: undefined, readState: () => state, audit: () => {}, claimOnDisk: () => null });
    return { mgr, exit: (i = exits.length - 1) => exits[i]?.(), row: () => row, store };
  }
  const record = { runId: "r1", assistant: "planner", mode: "start" as const, startedAt: "2026-12-01T10:00:00.000Z", owner: { pid: THIS_SERVER.pid, instance: THIS_SERVER.instance } };

  // @covers FR-01.10
  it("a browser attaching to a started assistant session gets the same process marked launched: it types nothing", () => {
    const { mgr } = setup({ assistantSession: record });
    mgr.spawn("t1", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: ["--session-id", "u"] } });
    expect(mgr.attach("t1", { id: "browser" }).hadPriorWriter).toBe(true);
    expect(() => mgr.spawn("t1", { cwd: "/tmp", shell: "bash" })).not.toThrow(); // idempotent: the same pty, no second process
    expect(mgr.get("t1")?.shell).toBe("C:/bin/claude.exe");
  });

  // @covers FR-01.10
  it("an ordinary operator task's shell still launches once: fresh before the launch, launched after it", () => {
    const { mgr } = setup({ claimedBy: undefined, state: "draft" });
    mgr.spawn("t1", { cwd: "/tmp", shell: "bash" });
    expect(mgr.attach("t1", { id: "first" }).hadPriorWriter).toBe(false);
    mgr.write("t1", "claude --session-id u\r");
    expect(mgr.attach("t1", { id: "second" }).hadPriorWriter).toBe(true);
  });

  // @covers FR-01.10
  it("Claude Code exiting before the task is done records the session interrupted", async () => {
    const h = setup({ assistantSession: record });
    SPAWNED_RUNS.set(h.mgr.spawn("t1", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } }), "r1"); // as the start route does
    h.exit();
    await vi.waitFor(() => expect(h.row().assistantSession?.interruptReason).toBe("process_exited"));
    expect(h.row().assistantSession?.runId).toBe("r1");
  });

  // @covers FR-01.10
  it("an exit whose record cannot be saved is retried once, on a timer that never holds the server open", async () => {
    const real = globalThis.setTimeout;
    const retry = { unref: vi.fn(() => retry) };
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms !== 2_000) return real(fn, ms, ...rest);
      fn(); // the retry fires at once here
      return retry;
    }) as never);
    try {
      const h = setup({ assistantSession: record });
      SPAWNED_RUNS.set(h.mgr.spawn("t1", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } }), "r1");
      h.store.persist.mockRejectedValueOnce(new Error("task list locked"));
      h.exit();
      await vi.waitFor(() => expect(h.row().assistantSession?.interruptReason).toBe("process_exited"));
      expect(retry.unref).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });

  // @covers FR-01.10
  it("an older run's pty exiting after a newer start writes nothing", async () => {
    const h = setup({ assistantSession: { ...record, runId: "r2" } });
    SPAWNED_RUNS.set(h.mgr.spawn("t1", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } }), "r1"); // spawned for r1; the row holds r2
    h.exit();
    await new Promise((r) => setTimeout(r, 10));
    expect(h.row().assistantSession).toEqual({ ...record, runId: "r2" });
  });

  // @covers FR-01.10
  it("a killed pty exiting late, after a new start: the new pty stays, its run is not marked, and a start waits meanwhile", async () => {
    const h = setup({ assistantSession: record });
    const claude = { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } };
    SPAWNED_RUNS.set(h.mgr.spawn("t1", claude), "r1");
    const killed = h.mgr.kill("t1"); // its process has not exited yet (kill() tears down synchronously, then waits)
    expect(h.mgr.get("t1")).toBeUndefined();
    expect(h.mgr.stoppingSince("t1")).not.toBeNull(); // the start route answers terminal_stopping now
    const next = h.mgr.spawn("t1", claude);
    SPAWNED_RUNS.set(next, "r2");
    h.exit(0); // the old process exits only now
    await killed;
    await new Promise((r) => setTimeout(r, 10));
    expect(h.mgr.get("t1")).toBe(next);
    expect(h.mgr.stoppingSince("t1")).toBeNull();
    // r1's exit: a pty of the task runs again, so the check under the lock leaves the record as it is.
    expect(h.row().assistantSession).toEqual(record);
    // A second kill: r2 is killed, r3 starts and is killed too; r2 exiting late never clears r3's stopping marker.
    const killedNext = h.mgr.kill("t1");
    expect(h.mgr.stoppingSince("t1")).not.toBeNull();
    SPAWNED_RUNS.set(h.mgr.spawn("t1", claude), "r3");
    const killedThird = h.mgr.kill("t1");
    h.exit(1); // r2's process exits late
    await killedNext;
    expect(h.mgr.stoppingSince("t1")).not.toBeNull(); // r3 has not exited: a start still waits
    h.exit(2); // r3's own exit clears it
    await killedThird;
    expect(h.mgr.stoppingSince("t1")).toBeNull();
  });

  // @covers FR-01.10
  it("a task whose claim was released keeps its session record and still gets no shell", () => {
    const { mgr } = setup({ claimedBy: undefined, assistantSession: record });
    expect(mgr.refusesShellCreate("t1")).toBe(true);
  });

  // @covers FR-01.10
  it("a done task, or a shell exiting, records nothing", async () => {
    const done = setup({ assistantSession: record, state: "done" });
    SPAWNED_RUNS.set(done.mgr.spawn("t1", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } }), "r1");
    done.exit();
    const shell = setup({ claimedBy: undefined, state: "draft" });
    shell.mgr.spawn("t1", { cwd: "/tmp", shell: "bash" });
    shell.exit();
    await new Promise((r) => setTimeout(r, 10));
    expect(done.store.persist).not.toHaveBeenCalled();
    expect(shell.store.persist).not.toHaveBeenCalled();
  });
});
