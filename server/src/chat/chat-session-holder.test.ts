/*
 * chat-session-holder.test.ts - whether a live process holds a task's session (FR-01.86). Every probe is the test's own.
 */
import { describe, expect, it } from "vitest";

import { sessionHeldProbe, type HolderProbes } from "./chat-session-holder.js";

const pty = (has = false, stopping: number | null = null) => ({ has: () => has, stoppingSince: () => stopping, preflight: async () => undefined });
/** A registration of pid 7; `registered` and `current` are process start times as FILETIME text. */
const probes = (registration: { registered: string | null } | null, current: string | null = null): HolderProbes => ({
  sessionHolder: async (_uuid, isStale) => (registration && !(await isStale(7, registration.registered)) ? 7 : null),
  processStart: async () => current,
  fileStartComparable: true,
});

describe("who holds a session", () => {
  // @covers FR-01.86
  it("is this server's own terminal of the task, running or still stopping", async () => {
    expect(await sessionHeldProbe(pty(true), probes(null))("t1", "u")).toBe(true);
    expect(await sessionHeldProbe(pty(false, 5), probes(null))("t1", "u")).toBe(true);
  });

  // @covers FR-01.86
  it("is a registered live process, unless its pid now belongs to a later one", async () => {
    const at = "133000000000000000";
    expect(await sessionHeldProbe(pty(), probes({ registered: at }, at))("t1", "u")).toBe(true);
    expect(await sessionHeldProbe(pty(), probes({ registered: at }, "134000000000000000"))("t1", "u")).toBe(false);
    expect(await sessionHeldProbe(pty(), probes(null))("t1", "u")).toBe(false);
  });

  // @covers FR-01.86
  it("counts as held when the probe cannot tell", async () => {
    const broken: HolderProbes = { sessionHolder: async () => { throw new Error("no"); }, processStart: async () => null, fileStartComparable: true };
    expect(await sessionHeldProbe(pty(), broken)("t1", "u")).toBe(true);
  });
});
