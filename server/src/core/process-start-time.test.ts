/*
 * process-start-time.test.ts — the start time that tells a process from a later one with the same pid (FR-01.86).
 */
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import { processStartTime } from "./process-start-time.js";

describe("processStartTime", () => {
  it("is stable for a running process and null for one that is gone", async () => { // @covers FR-01.86
    const mine = await processStartTime(process.pid);
    expect(mine).toMatch(/\S/);
    expect(await processStartTime(process.pid)).toBe(mine);
    const dead = spawnSync(process.execPath, ["-e", ""]).pid!;
    expect(await processStartTime(dead)).toBeNull();
  }, 60_000);
});
