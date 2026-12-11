/*
 * pty-manager.last-input.test.ts — the operator's typing clock the answer
 * route reads (assistant-sessions WU 11, brief 4a: "operator is typing" =
 * input within the last 30 s). New file: pty-manager.test.ts is
 * bloat-baselined. No process runs.
 */
import { describe, expect, it } from "vitest";

import { PtyManager, type PtyHandleApi } from "./pty-manager.js";

function manager() {
  let now = 1_000;
  const written: string[] = [];
  const pty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write: (d: string) => void written.push(d), resize() {}, kill() {} }) as unknown as PtyHandleApi;
  const mgr = new PtyManager({ spawn: () => pty(), now: () => now });
  mgr.spawn("t", { cwd: "/tmp", claude: { program: "C:/bin/claude.exe", args: [] } });
  return { mgr, written, tick: (ms: number) => (now += ms), now: () => now };
}

describe("pty manager: lastInputAt", () => {
  // @covers FR-01.10
  it("is null until the operator writes, then the time of the latest operator write", () => {
    const m = manager();
    expect(m.mgr.lastInputAt("t")).toBeNull();
    m.mgr.write("t", "a");
    expect(m.mgr.lastInputAt("t")).toBe(1_000);
    m.tick(5_000);
    m.mgr.write("t", "b", "operator");
    expect(m.mgr.lastInputAt("t")).toBe(6_000);
    expect(m.written).toEqual(["a", "b"]);
  });

  // @covers FR-01.10
  // @covers FR-01.74
  it("a server write (the answer route) reaches the pty but is not operator input", () => {
    const m = manager();
    m.mgr.write("t", "2", "server");
    expect(m.written).toEqual(["2"]);
    expect(m.mgr.lastInputAt("t")).toBeNull();
  });

  // @covers FR-01.10
  it("a task without a pty has no input time", () => {
    expect(manager().mgr.lastInputAt("other")).toBeNull();
  });

  // @covers FR-01.10
  it("writeIdle: true with nothing draining, false while a chunked burst is in flight or for a task without a pty", () => {
    const m = manager();
    expect(m.mgr.writeIdle("t")).toBe(true);
    expect(m.mgr.writeIdle("other")).toBe(false);
    const entry = (m.mgr as unknown as { entries: Map<string, { chunkWriteBusy?: boolean }> }).entries.get("t")!;
    entry.chunkWriteBusy = true;
    expect(m.mgr.writeIdle("t")).toBe(false);
  });
});
