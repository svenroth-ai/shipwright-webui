/*
 * leadwright-process.exited.test.ts — a Leadwright CLI that exits before the
 * deadline while a descendant keeps its pipes open (assistant-sessions WU 14C,
 * from the WU 9B doubt review), and the child's REAL end reported to the
 * caller. The child is a fake: nothing is spawned.
 */
import { describe, expect, it, vi } from "vitest";

import { LEADWRIGHT_KILL_FALLBACK_MS, runLeadwrightProcess } from "./leadwright-process.js";
import { fakeChild } from "./leadwright-process.test-fixtures.js";

const spec = { command: "node", args: [], cwd: "." };

describe("a CLI that already exited when the deadline hits", () => {
  // @covers FR-01.71
  it("on win32 never runs taskkill for the dead PID (it could name a stranger's tree), and lets go of the pipes so `close` can follow", async () => {
    const child = Object.assign(fakeChild(), { exitCode: 0, signalCode: null });
    const treeKill = vi.fn();
    const onClosed = vi.fn();
    const run = await runLeadwrightProcess(spec, "skill check", { spawn: (() => child) as never, timeoutMs: 5, platform: "win32", treeKill, onClosed });
    expect(run).toMatchObject({ ran: false, mayHaveRun: true });
    expect(treeKill).not.toHaveBeenCalled();
    expect(child.kill).not.toHaveBeenCalled();
    expect(child.stdout.destroyed).toBe(true);
    expect(child.stderr.destroyed).toBe(true);
    expect(child.stdin.destroyed).toBe(true);
    // The real end is reported by `close`, not by the settle.
    expect(onClosed).not.toHaveBeenCalled();
    child.emit("close", 0, null);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("on win32 treats a child that ended by a signal as exited too, and the output cap behaves the same", async () => {
    const child = Object.assign(fakeChild(), { exitCode: null, signalCode: "SIGTERM" });
    const treeKill = vi.fn();
    const pending = runLeadwrightProcess(spec, "skill check", { spawn: (() => child) as never, maxOutputBytes: 4, platform: "win32", treeKill });
    child.stdout.emit("data", Buffer.alloc(8, 120));
    expect(await pending).toMatchObject({ ran: false, mayHaveRun: true });
    expect(treeKill).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("on POSIX still signals the process group of an exited leader: the group outlives it and a live member keeps its id", async () => {
    const child = Object.assign(fakeChild(), { exitCode: 0, signalCode: null });
    const treeKill = vi.fn();
    await runLeadwrightProcess(spec, "skill check", { spawn: (() => child) as never, timeoutMs: 5, platform: "linux", treeKill });
    expect(treeKill).toHaveBeenCalledWith(child, "SIGKILL", { platform: "linux" });
  });

  // @covers FR-01.71
  it("on win32 a child that is still running at the deadline is tree-killed as before", async () => {
    vi.useFakeTimers();
    try {
      const child = Object.assign(fakeChild(), { exitCode: null, signalCode: null });
      const treeKill = vi.fn();
      const pending = runLeadwrightProcess(spec, "skill check", { spawn: (() => child) as never, timeoutMs: 50, platform: "win32", treeKill });
      vi.advanceTimersByTime(50);
      await pending;
      expect(treeKill).toHaveBeenCalledWith(child, "SIGKILL", { platform: "win32" });
      vi.advanceTimersByTime(LEADWRIGHT_KILL_FALLBACK_MS);
      expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("onClosed — the child's real end", () => {
  // @covers FR-01.71
  it("fires once on `close` after a normal run, and once when the deadline killed the child and it only closes later", async () => {
    const quick = fakeChild();
    const closedQuick = vi.fn();
    setImmediate(() => quick.emit("close", 0, null));
    await runLeadwrightProcess(spec, "x", { spawn: (() => quick) as never, onClosed: closedQuick });
    expect(closedQuick).toHaveBeenCalledTimes(1);

    const hung = fakeChild();
    const closedHung = vi.fn();
    const run = await runLeadwrightProcess(spec, "x", { spawn: (() => hung) as never, timeoutMs: 5, treeKill: vi.fn(), onClosed: closedHung });
    expect(run).toMatchObject({ ran: false, mayHaveRun: true });
    expect(closedHung).not.toHaveBeenCalled();
    hung.emit("close", null, "SIGKILL");
    hung.emit("close", null, "SIGKILL");
    expect(closedHung).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("fires for a spawn that failed, whether it threw or reported an error, and a throwing callback never changes the result", async () => {
    const threw = vi.fn();
    const a = await runLeadwrightProcess(spec, "x", {
      spawn: (() => {
        throw new Error("ENOENT");
      }) as never,
      onClosed: threw,
    });
    expect(a).toMatchObject({ ran: false, mayHaveRun: false });
    expect(threw).toHaveBeenCalledTimes(1);

    const child = fakeChild();
    setImmediate(() => child.emit("error", new Error("spawn node ENOENT")));
    const bad = vi.fn(() => {
      throw new Error("bookkeeping broke");
    });
    const b = await runLeadwrightProcess(spec, "x", { spawn: (() => child) as never, onClosed: bad });
    expect(b).toMatchObject({ ran: false, mayHaveRun: false });
    expect(bad).toHaveBeenCalledTimes(1);
  });
});
