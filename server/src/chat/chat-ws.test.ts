/*
 * chat-ws.test.ts — a client that stops reading is closed with 1013 (FR-01.86, E-13).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { CHAT_LIMITS } from "./chat-limits.js";
import { closeIfTooSlow, startBufferWatch } from "./chat-ws.js";

afterEach(() => { vi.useRealTimers(); });

function fakeWs(buffered: number) {
  const closed: [number, string][] = [];
  const raw = { readyState: 1, bufferedAmount: buffered };
  return { ws: { raw, close: (code: number, reason: string) => { closed.push([code, reason]); } } as never, closed, raw };
}

describe("slow client (E-13)", () => {
  it("a socket over the buffer cap is closed with 1013", () => { // @covers FR-01.86
    const { ws, closed } = fakeWs(CHAT_LIMITS.clientBufferBytes + 1);
    expect(closeIfTooSlow(ws)).toBe(true);
    expect(closed).toEqual([[1013, "client too slow"]]);
  });

  it("a socket at or under the cap, or already closing, is left alone", () => { // @covers FR-01.86
    const a = fakeWs(CHAT_LIMITS.clientBufferBytes);
    expect(closeIfTooSlow(a.ws)).toBe(false);
    const b = fakeWs(CHAT_LIMITS.clientBufferBytes + 1);
    b.raw.readyState = 2;
    expect(closeIfTooSlow(b.ws)).toBe(false);
    expect(a.closed.length + b.closed.length).toBe(0);
  });

  it("the timer tick catches a client that stopped reading while the chat was quiet", () => { // @covers FR-01.86
    vi.useFakeTimers();
    const { ws, closed, raw } = fakeWs(0);
    const stop = startBufferWatch(ws, 1000);
    vi.advanceTimersByTime(3000);
    expect(closed).toHaveLength(0);
    raw.bufferedAmount = CHAT_LIMITS.clientBufferBytes + 10;
    vi.advanceTimersByTime(1000);
    expect(closed).toEqual([[1013, "client too slow"]]);
    vi.advanceTimersByTime(5000);
    expect(closed).toHaveLength(1); // stopped after closing
    stop();
  });
});
