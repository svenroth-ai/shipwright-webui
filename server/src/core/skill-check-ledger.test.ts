/*
 * skill-check-ledger.test.ts — the skills this server's skill check reported
 * (assistant-sessions WU 9B, AS-14): a name counts until it expires, and the
 * ledger stays bounded.
 */
import { describe, expect, it } from "vitest";

import { createSkillCheckLedger } from "./skill-check-ledger.js";

describe("createSkillCheckLedger", () => {
  // @covers FR-01.71
  it("holds a checked skill until its time is up, and forgets the oldest past the cap", () => {
    let now = 1_000;
    const ledger = createSkillCheckLedger({ ttlMs: 100, max: 2, now: () => now });
    expect(ledger.has("a")).toBe(false);
    ledger.record("a");
    expect(ledger.has("a")).toBe(true);
    now += 101;
    expect(ledger.has("a")).toBe(false);
    ledger.record("a");
    ledger.record("b");
    ledger.record("a"); // re-checked: now the newest
    ledger.record("c");
    expect(ledger.has("b")).toBe(false);
    expect(ledger.has("a")).toBe(true);
    expect(ledger.has("c")).toBe(true);
  });
});
