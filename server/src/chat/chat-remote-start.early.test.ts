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
    pendingSends: 0,
    proc: null as unknown,
    starting: null as unknown,
    session: { cmds, items: [] as { kind: string }[], meta: () => ({ status: state.status }), setStatus: (s: string) => { state.status = s; } },
  };
  return { cmds, state, items: entry.session.items, entry: entry as unknown as Entry & { proc: unknown } };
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

describe("a start without a message is idle once no user message was sent since it (item 5)", () => {
  const go = async (setup: (x: ReturnType<typeof stub>) => void, during: (x: ReturnType<typeof stub>) => void) => {
    const x = stub();
    setup(x);
    await startForRemote({ entry: x.entry, ensure: async () => { x.state.status = "starting"; x.entry.proc = { hasExited: false }; }, tidy: vi.fn() });
    during(x);
    x.cmds.onAnswered?.();
    return x;
  };

  // @covers FR-01.86
  it("a revived session with earlier items and the unverified-CLI notice still turns idle", async () => {
    const x = await go((s) => s.items.push({ kind: "user" }, { kind: "text" }, { kind: "notice" }), () => undefined);
    expect(x.state.status).toBe("idle");
  });

  // @covers FR-01.86
  it("a user message sent during the start keeps the normal flow (the chat stays starting)", async () => {
    const x = await go(() => undefined, (s) => s.items.push({ kind: "user" }));
    expect(x.state.status).toBe("starting");
  });

  // @covers FR-01.86
  it("an answer before bind with a send waiting keeps the chat starting", async () => {
    const x = await go(() => undefined, (s) => { (s.entry as unknown as { pendingSends: number }).pendingSends = 1; });
    expect(x.state.status).toBe("starting");
  });
});
