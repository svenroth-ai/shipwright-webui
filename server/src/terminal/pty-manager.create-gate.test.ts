/*
 * pty-manager.create-gate.test.ts — the start route owns an assistant task's
 * pty (assistant-sessions WU 4A1, spike WU S). New file: pty-manager.test.ts
 * is bloat-baselined. Covers the gate in PtyManager.spawn(), the prewarm
 * route's answer and the WS upgrade's replay-only branch; the paste-image
 * route's spawn is inside its own non-fatal try/catch (routes.ts).
 */
import { describe, expect, it, vi } from "vitest";

import { PtyCreateRefusedError } from "./pty-create-gate.js";
import { PtyManager, PtySpawnRejectedError, type PtyHandleApi, type PtySpawnFn } from "./pty-manager.js";
import { buildWsHandlers } from "./ws-upgrade-handler.js";
import { flushAsync, makeCtx, makePtyManager, makeTask, makeWs, readSent } from "./ws-upgrade-handler.fixtures.js";

function fakePty(): PtyHandleApi {
  return {
    onData: () => ({ dispose() {} }),
    onExit: () => ({ dispose() {} }),
    write() {},
    resize() {},
    kill() {},
  } as unknown as PtyHandleApi;
}

function manager(refuse: (taskId: string) => string | null) {
  const calls: Array<{ file: string; args: string[] }> = [];
  const spawn: PtySpawnFn = (file, args) => {
    calls.push({ file, args: [...args] });
    return fakePty();
  };
  const mgr = new PtyManager({ spawn });
  mgr.setCreateGate(refuse);
  return { mgr, calls };
}

const assistantOnly = (taskId: string) => (taskId === "assistant-task" ? "this is an assistant's task" : null);

describe("PtyManager create gate", () => {
  // @covers FR-01.10
  it("refuses a shell for an assistant's task and still creates one for any other task", () => {
    const { mgr, calls } = manager(assistantOnly);
    expect(() => mgr.spawn("assistant-task", { cwd: "/tmp", shell: "bash" })).toThrow(PtyCreateRefusedError);
    expect(mgr.refusesShellCreate("assistant-task")).toBe(true);
    mgr.spawn("plain-task", { cwd: "/tmp", shell: "bash" });
    expect(calls).toEqual([{ file: "bash", args: [] }]);
  });

  // @covers FR-01.10
  it("the start route's Claude Code spawn is not gated, runs only a claude program, and counts as launched", () => {
    const { mgr, calls } = manager(assistantOnly);
    mgr.spawn("assistant-task", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: ["--session-id", "x"] } });
    expect(calls).toEqual([{ file: "C:/bin/claude.exe", args: ["--session-id", "x"] }]);
    expect(mgr.refusesShellCreate("assistant-task")).toBe(false);
    expect(mgr.attach("assistant-task", { id: "A" }).hadPriorWriter).toBe(true);
  });

  // @covers FR-01.10
  it("argv for a shell, or a shell for argv, is rejected", () => {
    const { mgr } = manager(() => null);
    expect(() => mgr.spawn("t1", { cwd: "/tmp", claude: { program: "bash", args: ["-c", "x"] } })).toThrow(PtySpawnRejectedError);
    expect(() => mgr.spawn("t2", { cwd: "/tmp", claude: { program: "claude.cmd", args: [] } })).toThrow(PtySpawnRejectedError);
    expect(() => mgr.spawn("t3", { cwd: "/tmp", shell: "claude.exe" })).toThrow(PtySpawnRejectedError);
  });

  // @covers FR-01.10
  it("an existing pty is returned as before, whatever the gate says (idempotent ensure)", () => {
    const { mgr, calls } = manager(() => null);
    mgr.spawn("t1", { cwd: "/tmp", shell: "bash" });
    mgr.setCreateGate(() => "now refused");
    expect(mgr.spawn("t1", { cwd: "/tmp", shell: "bash" }).taskId).toBe("t1");
    expect(calls).toHaveLength(1);
  });
});

describe("WS upgrade for an assistant's task with no pty", () => {
  // @covers FR-01.10
  it("goes replay-only: no shell is spawned", async () => {
    const pm = makePtyManager({ ptyExistsBefore: false });
    (pm as unknown as { refusesShellCreate: (id: string) => boolean }).refusesShellCreate = vi.fn(() => true);
    const ctx = makeCtx({ ptyManager: pm, task: makeTask({ state: "awaiting_external_start" }) });
    const ws = makeWs();
    buildWsHandlers(ctx).onOpen?.({} as Event, ws as never);
    await flushAsync();
    expect(pm.__mocks.spawn).not.toHaveBeenCalled();
    expect(readSent(ws).length).toBeGreaterThan(0);
  });
});
