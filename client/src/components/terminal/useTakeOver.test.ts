/*
 * useTakeOver.test.ts — "Take over here" request and the repaint after a role
 * gained that way (FR-01.28, iterate-2026-12-20-terminal-take-over).
 */

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TAKE_OVER_BUSY_MS, useTakeOver } from "./useTakeOver";

type Role = "writer" | "reader" | null;
interface Props {
  ready: boolean;
  role: Role;
}

function setup(initial: Props) {
  const send = vi.fn();
  const syncSizeNow = vi.fn(() => true);
  const hook = renderHook((p: Props) => useTakeOver({ ready: p.ready, role: p.role, send }, syncSizeNow), {
    initialProps: initial,
  });
  return { send, syncSizeNow, ...hook };
}

const types = (send: ReturnType<typeof vi.fn>) => send.mock.calls.map((c) => (c[0] as { type: string }).type);

describe("useTakeOver", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // @covers FR-01.28
  it("AC-2: run() sends one take-writer from a connected reader", () => {
    const { send, result } = setup({ ready: true, role: "reader" });
    act(() => result.current.run());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: "take-writer" });
  });

  // @covers FR-01.28
  it("AC-5: run() sends nothing from a writer, a socket that is not ready, or an unknown role", () => {
    for (const p of [
      { ready: true, role: "writer" },
      { ready: false, role: "reader" },
      { ready: true, role: null },
    ] as Props[]) {
      const { send, result, unmount } = setup(p);
      act(() => result.current.run());
      expect(send).not.toHaveBeenCalled();
      unmount();
    }
  });

  // @covers FR-01.28
  it("a double tap sends a single request and the button reports busy", () => {
    const { send, result } = setup({ ready: true, role: "reader" });
    act(() => result.current.run());
    expect(result.current.busy).toBe(true);
    act(() => result.current.run());
    expect(send).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.28
  it("busy ends by itself when the server never answers, and a new request is possible", () => {
    const { send, result } = setup({ ready: true, role: "reader" });
    act(() => result.current.run());
    act(() => {
      vi.advanceTimersByTime(TAKE_OVER_BUSY_MS + 1);
    });
    expect(result.current.busy).toBe(false);
    act(() => result.current.run());
    expect(send).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.28
  it("E-6: the role gained by take over sends the size and exactly one redraw, nothing else", () => {
    const { send, syncSizeNow, result, rerender } = setup({ ready: true, role: "reader" });
    act(() => result.current.run());
    send.mockClear();
    rerender({ ready: true, role: "writer" });
    expect(syncSizeNow).toHaveBeenCalledTimes(1);
    expect(types(send)).toEqual(["redraw"]);
    expect(result.current.busy).toBe(false);
    // Later renders and a second role flip without a new request add nothing.
    rerender({ ready: true, role: "writer" });
    rerender({ ready: true, role: "reader" });
    rerender({ ready: true, role: "writer" });
    expect(types(send)).toEqual(["redraw"]);
    expect(syncSizeNow).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.28
  it("a role gained because the previous writer left (no request from here) sends nothing", () => {
    const { send, syncSizeNow, rerender } = setup({ ready: true, role: "reader" });
    rerender({ ready: true, role: "writer" });
    expect(send).not.toHaveBeenCalled();
    expect(syncSizeNow).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("E-5: no data frame, no launch flag, nothing typed on the way (only take-writer, then redraw)", () => {
    const { send, result, rerender } = setup({ ready: true, role: "reader" });
    act(() => result.current.run());
    rerender({ ready: true, role: "writer" });
    expect(types(send)).toEqual(["take-writer", "redraw"]);
    for (const c of send.mock.calls) expect(JSON.stringify(c[0])).not.toMatch(/launch|payload/);
  });
});
