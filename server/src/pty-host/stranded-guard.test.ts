import { describe, expect, it, vi } from "vitest";
import { PtyStrandedError } from "../terminal/pty-create-gate.js";
import { StrandedGuard, type HostInspection } from "./stranded-guard.js";
import type { SessionInfo } from "./protocol.js";

const info = (key: string, over: Partial<SessionInfo> = {}): SessionInfo =>
  ({ id: `id-${key}`, pid: 1, kind: "shell", program: "pwsh", cwd: "/", cols: 80, rows: 24, key, ...over });

function make(r: HostInspection, o: { pidAlive?: boolean; adopt?: boolean } = {}) {
  const inspect = vi.fn(async () => r);
  const release = vi.fn();
  const adopt = vi.fn(async () => o.adopt ?? false);
  const g = new StrandedGuard({ inspect, pidAlive: () => o.pidAlive ?? true, release, adopt });
  return { g, inspect, release, adopt };
}

// @covers FR-01.28
describe("StrandedGuard", () => {
  it("lets an ordinary task through without looking at the host", async () => {
    const { g, inspect } = make({ status: "gone" });
    await g.ensureAllowed("task-x");
    expect(inspect).not.toHaveBeenCalled();
  });

  it("refuses a stranded key while the host is unreachable and its process is alive", async () => {
    const { g } = make({ status: "unresolved" }, { pidAlive: true });
    g.strand(["task-1"]);
    await expect(g.ensureAllowed("task-1")).rejects.toBeInstanceOf(PtyStrandedError);
    expect(g.isStranded("task-1")).toBe(true);
  });

  it("an indeterminate probe is never 'gone', but a dead host process settles it", async () => {
    const { g } = make({ status: "unresolved" }, { pidAlive: false });
    g.strand(["task-1"]);
    await g.ensureAllowed("task-1");
    expect(g.isStranded("task-1")).toBe(false);
  });

  it("a host that is gone (endpoint refuses) frees every key and drops them from the file", async () => {
    const { g, release } = make({ status: "gone" });
    g.strand(["a", "b"]);
    await g.ensureAllowed("a");
    expect(g.isStranded("b")).toBe(false);
    expect(release).toHaveBeenCalledWith("a");
    expect(release).toHaveBeenCalledWith("b");
  });

  it("an authenticated list without the key frees it; with the key it stays refused", async () => {
    const { g } = make({ status: "alive", sessions: [info("held")] });
    g.strand(["held", "ended"]);
    await g.ensureAllowed("ended");
    await expect(g.ensureAllowed("held")).rejects.toBeInstanceOf(PtyStrandedError);
  });

  it("takes a detached session over on demand and then allows it", async () => {
    const { g, adopt } = make({ status: "alive", sessions: [info("task-1")] }, { adopt: true });
    g.strand(["task-1"]);
    await g.ensureAllowed("task-1");
    expect(adopt).toHaveBeenCalledWith("task-1", expect.any(Array));
    expect(g.isStranded("task-1")).toBe(false);
  });

  it("an unknown inventory (wildcard) refuses everything until a list makes it precise", async () => {
    const { g } = make({ status: "alive", sessions: [info("only")] });
    g.strandAll();
    expect(g.isStranded("anything")).toBe(true);
    await g.ensureAllowed("anything");
    expect(g.isStranded("anything")).toBe(false);
    expect(g.isStranded("only")).toBe(true);
  });

  it("two simultaneous opens share ONE inspection (single flight)", async () => {
    const { g, inspect } = make({ status: "alive", sessions: [] });
    g.strand(["task-1"]);
    await Promise.all([g.ensureAllowed("task-1"), g.ensureAllowed("task-1")]);
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it("a host check slower than the budget leaves the key refused and nothing is killed", async () => {
    vi.useFakeTimers();
    try {
      const g = new StrandedGuard({ inspect: () => new Promise<HostInspection>(() => {}), pidAlive: () => true });
      g.strand(["task-1"]);
      const out = expect(g.ensureAllowed("task-1", 2500)).rejects.toBeInstanceOf(PtyStrandedError);
      await vi.advanceTimersByTimeAsync(2600);
      await out;
    } finally {
      vi.useRealTimers();
    }
  });
});

// @covers FR-01.28
describe("StrandedGuard: a list that predates a key never frees it", () => {
  it("a key stranded while the host is being inspected stays stranded", async () => {
    let answer!: (r: HostInspection) => void;
    const g = new StrandedGuard({ inspect: () => new Promise<HostInspection>((r) => { answer = r; }), pidAlive: () => true });
    g.strand(["task-a"]);
    const pending = g.ensureAllowed("task-a");
    g.strand(["task-k"]); // stranded after the list was requested
    answer({ status: "alive", sessions: [] });
    await pending;
    expect(g.isStranded("task-a")).toBe(false);
    expect(g.isStranded("task-k")).toBe(true);
  });

  it("gone frees only the keys stranded before the check", async () => {
    let answer!: (r: HostInspection) => void;
    const g = new StrandedGuard({ inspect: () => new Promise<HostInspection>((r) => { answer = r; }), pidAlive: () => false });
    g.strand(["task-a"]);
    const pending = g.ensureAllowed("task-a");
    g.strand(["task-k"]);
    answer({ status: "gone" });
    await pending;
    expect(g.isStranded("task-a")).toBe(false);
    expect(g.isStranded("task-k")).toBe(true);
  });
});
