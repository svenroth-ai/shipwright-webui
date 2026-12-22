/*
 * chat-remote-start.early.test.ts — the idle transition of a start without a message is armed before the spawn (FR-01.86 unit 3a, fix round 1).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Entry } from "./chat-manager-entry.js";
import { SETTLE_FALLBACK_MS, startForRemote } from "./chat-remote-start.js";

afterEach(() => vi.useRealTimers());

function stub() {
  const cmds: { onAnswered: (() => void) | undefined } = { onAnswered: undefined };
  const state = { status: "idle" };
  const entry = {
    proc: null as unknown,
    session: { cmds, meta: () => ({ status: state.status }), isEmpty: true, setStatus: (s: string) => { state.status = s; } },
  };
  return { cmds, state, entry: entry as unknown as Entry & { proc: unknown } };
}

describe("startForRemote arms the idle transition before the spawn", () => {
  // @covers FR-01.86
  it("an answer that arrives before ensure() resolves still turns the chat idle", async () => {
    vi.useFakeTimers();
    const { state, entry, cmds } = stub();
    await startForRemote({
      entry,
      ensure: async () => { state.status = "starting"; entry.proc = { hasExited: false }; cmds.onAnswered?.(); },
      tidy: vi.fn(),
    });
    expect(state.status).toBe("idle");
    expect(cmds.onAnswered).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  // @covers FR-01.86
  it("a refused start leaves no callback and no timer", async () => {
    vi.useFakeTimers();
    const { entry, cmds } = stub();
    const tidy = vi.fn();
    const ok = await startForRemote({ entry, ensure: async () => { throw new Error("refused"); }, tidy });
    expect(ok).toBe(false);
    expect(tidy).toHaveBeenCalled();
    expect(cmds.onAnswered).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  // @covers FR-01.86
  it("a child that exited does not turn a later state idle, and the fallback fires only for the bound child", async () => {
    vi.useFakeTimers();
    const { state, entry, cmds } = stub();
    const child = { hasExited: false };
    await startForRemote({ entry, ensure: async () => { state.status = "starting"; entry.proc = child; }, tidy: vi.fn() });
    expect(cmds.onAnswered).toBeDefined();
    entry.proc = { hasExited: false }; // another child took over
    vi.advanceTimersByTime(SETTLE_FALLBACK_MS + 10);
    expect(state.status).toBe("starting");
    expect(cmds.onAnswered).toBeUndefined();
  });
});
