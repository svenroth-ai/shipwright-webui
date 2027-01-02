/* What Stop of a 2.0 chat does for the running step (core FR-01.11/AC374). */
import { describe, expect, it } from "vitest";

import type { SwChangeDetail } from "./sw-change-reader.js";
import { createSwRunningTurns, swStopKind } from "./sw-stop-now.js";

const AT = Date.parse("2027-01-02T10:00:00+00:00");
const change = (steps: Array<{ step: string; result: string; time: string }>, over: Partial<SwChangeDetail> = {}): SwChangeDetail =>
  ({ schema_version: 1, id: "c", run_active: true, steps, ...over });
const started = (step: string, time = "2027-01-02T10:00:01+00:00") => ({ step, result: "runner-started", time });

async function turnOf(capable: Promise<boolean> | null = Promise.resolve(true)) {
  const turns = createSwRunningTurns(() => AT);
  const end = turns.begin("t", capable ?? undefined);
  await capable?.catch(() => undefined);
  await Promise.resolve();
  return { turns, end, turn: turns.get("t") };
}

describe("swStopKind", () => {
  // @covers FR-01.86
  it("stops the running step at once, and the sync step after it", async () => {
    const { turn } = await turnOf();
    expect(swStopKind(change([started("implement")]), turn)).toBe("now");
    expect(swStopKind(change([started("implement"), started("sync")]), turn)).toBe("after-step");
  });

  // @covers FR-01.86
  it("offers nothing new while the step is not known: none recorded, or only an earlier turn's", async () => {
    const { turn } = await turnOf();
    expect(swStopKind(change([]), turn)).toBeNull();
    expect(swStopKind(change([started("plan", "2027-01-02T09:00:00+00:00")]), turn)).toBeNull();
    expect(swStopKind(change([{ step: "implement", result: "verified", time: "2027-01-02T10:00:01+00:00" }]), turn)).toBeNull();
  });

  // @covers FR-01.86
  it("offers nothing new without a core that takes it, without a run and without a turn", async () => {
    for (const capable of [Promise.resolve(false), Promise.reject(new Error("unread")), null]) {
      const { turn } = await turnOf(capable);
      expect(swStopKind(change([started("implement")]), turn)).toBeNull();
    }
    const { turn, turns, end } = await turnOf();
    expect(swStopKind(change([started("implement")], { run_active: false }), turn)).toBeNull();
    end();
    expect(swStopKind(change([started("implement")]), turns.get("t"))).toBeNull();
  });

  it("is not ended by the turn before it", () => {
    const turns = createSwRunningTurns(() => AT);
    const first = turns.begin("t", undefined);
    turns.begin("t", undefined);
    const second = turns.get("t");
    first();
    expect(turns.get("t")).toBe(second);
  });
});
