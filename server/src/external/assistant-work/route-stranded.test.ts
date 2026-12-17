/*
 * A work session start resolves the PTY host's inventory first (an unknown inventory refuses every key), and
 * a refusal takes the new card back: no card, nothing spawned.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PtyStrandedError } from "../../terminal/pty-create-gate.js";
import { arrange, fixture, harness, type Fixture } from "./work.test-fixtures.js";

let fx: Fixture;
beforeEach(() => {
  fx = fixture();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); fx.cleanup(); });

// @covers FR-01.28
describe("POST /api/external/assistant-work: PTY host guard", () => {
  it("a refused preflight takes the card back and spawns nothing", async () => {
    const h = await harness(fx);
    (h.ptyManager as { preflight?: () => Promise<void> }).preflight = async () => { throw new PtyStrandedError("any"); };
    const res = await h.post(arrange(fx));
    expect(res.status).toBe(500); // the published contract: start_failed, no new error name
    expect(JSON.stringify(res.json)).toContain("start_failed");
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.store.list()).toHaveLength(0);
  });

  it("an allowed preflight starts the session as before", async () => {
    const h = await harness(fx);
    const preflight = vi.fn(async () => {});
    (h.ptyManager as { preflight?: () => Promise<void> }).preflight = preflight;
    const res = await h.post(arrange(fx));
    expect(res.status).toBe(200);
    expect(preflight).toHaveBeenCalledTimes(1);
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });
});
