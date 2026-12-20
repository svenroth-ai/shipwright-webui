/*
 * pty-manager.take-writer.test.ts — FR-01.28 (iterate-2026-12-20-terminal-take-over).
 *
 * A real PtyManager with a fake pty: the explicit take-over of the writer slot by a
 * reader connection. The FakePty/makeSpawn doubles are a verbatim duplicate of the
 * sibling suites (per their convention; pty-manager.test.ts is bloat-baselined).
 */

import { describe, expect, it, vi } from "vitest";
import { PtyManager, type PtySpawnFn, type PtyHandleApi, type ConnectionSubscription } from "./pty-manager.js";

interface FakePty extends PtyHandleApi {
  __writes: string[];
  __resizes: Array<{ cols: number; rows: number }>;
  __killed: boolean;
  __emit(data: string): void;
  __exit(exitCode: number, signal?: number): void;
}

function createFakePty(): FakePty {
  const dataListeners: Array<(s: string) => void> = [];
  const exitListeners: Array<(e: { exitCode: number; signal?: number }) => void> = [];
  const fake: FakePty = {
    __writes: [],
    __resizes: [],
    __killed: false,
    onData(cb) {
      dataListeners.push(cb);
      return { dispose() { /* noop */ } };
    },
    onExit(cb) {
      exitListeners.push(cb);
      return { dispose() { /* noop */ } };
    },
    write(data) {
      fake.__writes.push(data);
    },
    resize(cols, rows) {
      fake.__resizes.push({ cols, rows });
    },
    kill() {
      fake.__killed = true;
      for (const l of exitListeners) l({ exitCode: 0 });
    },
    __emit(data) {
      for (const l of dataListeners) l(data);
    },
    __exit(exitCode, signal) {
      for (const l of exitListeners) l({ exitCode, signal });
    },
  };
  return fake;
}

function makeSpawn(): { fn: PtySpawnFn; calls: Array<{ shell: string; args: string[]; cwd: string }>; lastPty: () => FakePty } {
  const calls: Array<{ shell: string; args: string[]; cwd: string }> = [];
  let last: FakePty | undefined;
  const fn: PtySpawnFn = (shell, args, opts) => {
    calls.push({ shell, args: [...args], cwd: opts.cwd });
    last = createFakePty();
    return last;
  };
  return {
    fn,
    calls,
    lastPty: () => {
      if (!last) throw new Error("no pty spawned yet");
      return last;
    },
  };
}


interface Conn {
  id: string;
  promoted: ReturnType<typeof vi.fn>;
  demoted: ReturnType<typeof vi.fn>;
}

function bind(mgr: PtyManager, taskId: string, id: string): { conn: Conn; role: "writer" | "reader" } {
  const conn: Conn = { id, promoted: vi.fn(), demoted: vi.fn() };
  const { role } = mgr.attach(taskId, conn);
  const sub: ConnectionSubscription = { onData: () => undefined, onPromoteToWriter: conn.promoted, onDemoteToReader: conn.demoted };
  mgr.subscribeForConnection(taskId, conn, sub);
  return { conn, role };
}

function setup(): { mgr: PtyManager; spawn: ReturnType<typeof makeSpawn> } {
  const spawn = makeSpawn();
  const mgr = new PtyManager({ spawn: spawn.fn, scheduleChunkWrite: (cb) => cb() });
  mgr.spawn("t1", { cwd: "/tmp", shell: "bash" });
  return { mgr, spawn };
}

describe("PtyManager.takeWriter (FR-01.28)", () => {
  // @covers FR-01.28
  it("AC-2/AC-3: a reader takes the slot, the former writer is demoted, each is told once", () => {
    const { mgr } = setup();
    const a = bind(mgr, "t1", "A");
    const b = bind(mgr, "t1", "B");
    expect(a.role).toBe("writer");
    expect(b.role).toBe("reader");
    expect(mgr.takeWriter("t1", b.conn)).toBe("taken");
    expect(mgr.getRole("t1", b.conn)).toBe("writer");
    expect(mgr.getRole("t1", a.conn)).toBe("reader");
    expect(b.conn.promoted).toHaveBeenCalledTimes(1);
    expect(a.conn.demoted).toHaveBeenCalledTimes(1);
    expect(a.conn.promoted).not.toHaveBeenCalled();
    expect(b.conn.demoted).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("AC-4: the session keeps running, nothing is written, resized or killed by the handover", () => {
    const { mgr, spawn } = setup();
    const a = bind(mgr, "t1", "A");
    const b = bind(mgr, "t1", "B");
    const pty = spawn.lastPty();
    mgr.takeWriter("t1", b.conn);
    expect(pty.__writes).toEqual([]);
    expect(pty.__resizes).toEqual([]);
    expect(pty.__killed).toBe(false);
    expect(mgr.get("t1")).toBeDefined();
    expect(mgr.attachCount("t1")).toBe(2);
    expect(a.conn).toBeDefined();
  });

  // @covers FR-01.28
  it("E-1: the writer taking over itself is a no-op without messages", () => {
    const { mgr } = setup();
    const a = bind(mgr, "t1", "A");
    expect(mgr.takeWriter("t1", a.conn)).toBe("already-writer");
    expect(a.conn.promoted).not.toHaveBeenCalled();
    expect(a.conn.demoted).not.toHaveBeenCalled();
    expect(mgr.getRole("t1", a.conn)).toBe("writer");
  });

  // @covers FR-01.28
  it("E-2: two readers ask in a row, exactly one writer remains and both outcomes are consistent", () => {
    const { mgr } = setup();
    const a = bind(mgr, "t1", "A");
    const b = bind(mgr, "t1", "B");
    const c = bind(mgr, "t1", "C");
    mgr.takeWriter("t1", b.conn);
    mgr.takeWriter("t1", c.conn);
    const roles = [a, b, c].map((x) => mgr.getRole("t1", x.conn));
    expect(roles.filter((r) => r === "writer")).toHaveLength(1);
    expect(mgr.getRole("t1", c.conn)).toBe("writer");
    // Every demotion that was announced matches the server's final view.
    expect(a.conn.demoted).toHaveBeenCalledTimes(1);
    expect(b.conn.demoted).toHaveBeenCalledTimes(1);
    expect(c.conn.demoted).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("E-3: bytes the former writer already queued are delivered in order after the switch", () => {
    const spawn = makeSpawn();
    const ticks: Array<() => void> = [];
    const mgr = new PtyManager({ spawn: spawn.fn, scheduleChunkWrite: (cb) => ticks.push(cb) });
    mgr.spawn("t1", { cwd: "/tmp", shell: "bash" });
    const a = bind(mgr, "t1", "A");
    const b = bind(mgr, "t1", "B");
    const big = "x".repeat(3000) + "END";
    mgr.write("t1", big); // A's paste, written in chunks across scheduler ticks
    mgr.takeWriter("t1", b.conn);
    mgr.write("t1", "after"); // B's first keystroke queues behind it
    while (ticks.length > 0) ticks.shift()!();
    expect(spawn.lastPty().__writes.join("")).toBe(big + "after");
    expect(mgr.getRole("t1", a.conn)).toBe("reader");
  });

  // @covers FR-01.28
  it("E-4: the former writer closing right after losing the role does not move the new writer", () => {
    const { mgr } = setup();
    const a = bind(mgr, "t1", "A");
    const b = bind(mgr, "t1", "B");
    const c = bind(mgr, "t1", "C");
    mgr.takeWriter("t1", c.conn);
    mgr.detach("t1", a.conn);
    expect(mgr.getRole("t1", c.conn)).toBe("writer");
    expect(mgr.getRole("t1", b.conn)).toBe("reader");
    expect(b.conn.promoted).not.toHaveBeenCalled();
    // The new writer leaves later: the normal promotion still works.
    mgr.detach("t1", c.conn);
    expect(mgr.getRole("t1", b.conn)).toBe("writer");
  });

  // @covers FR-01.28
  it("E-5: a handover does not latch hadDataWritten (the reuse flag)", () => {
    const { mgr } = setup();
    bind(mgr, "t1", "A");
    const b = bind(mgr, "t1", "B");
    mgr.takeWriter("t1", b.conn);
    const fresh = mgr.attach("t1", { id: "late" });
    expect(fresh.hadPriorWriter).toBe(false);
  });

  // @covers FR-01.28
  it("AC-5: an unattached connection and an unknown task change nothing", () => {
    const { mgr } = setup();
    const a = bind(mgr, "t1", "A");
    expect(mgr.takeWriter("t1", { id: "ghost" })).toBe("unbound");
    expect(mgr.takeWriter("nope", a.conn)).toBe("unbound");
    expect(mgr.getRole("t1", a.conn)).toBe("writer");
    expect(a.conn.demoted).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("AC-6: a connection attaching while another writes stays a reader (no implicit take-over)", () => {
    const { mgr } = setup();
    const a = bind(mgr, "t1", "A");
    const b = bind(mgr, "t1", "B");
    const b2 = bind(mgr, "t1", "B2"); // B's reconnect
    expect(b.role).toBe("reader");
    expect(b2.role).toBe("reader");
    expect(mgr.getRole("t1", a.conn)).toBe("writer");
  });
});
