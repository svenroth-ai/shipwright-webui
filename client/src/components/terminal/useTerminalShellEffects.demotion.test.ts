/*
 * useTerminalShellEffects — read-only notice timing after a demotion (FR-01.28).
 *
 * A reader at attach waits the grace (the StrictMode double-mount race, ADR-084). A
 * writer demoted by another tab's take over is a deliberate server event: the notice
 * and its button must be there at once, because keystrokes are dropped from then on.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";

import { READONLY_BANNER_GRACE_MS, useTerminalShellEffects } from "./useTerminalShellEffects";
import type { UseTerminalSocketResult } from "../../hooks/useTerminalSocket";

type Role = "writer" | "reader" | null;

interface Props {
  ready: boolean;
  role: Role;
  demotions?: number;
}

function render(initial: Props) {
  return renderHook(
    (p: Props) => {
      const [armed, setArmed] = useState(false);
      useTerminalShellEffects({
        socket: { ready: p.ready, role: p.role, demotions: p.demotions ?? 0, reconnecting: false } as unknown as UseTerminalSocketResult,
        active: false,
        termRef: { current: null },
        fitAddonRef: { current: null },
        disposedRef: { current: false },
        setReadOnlyArmed: setArmed,
        setReconnectingArmed: () => {},
      });
      return armed;
    },
    { initialProps: initial },
  );
}

describe("read-only notice arming", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // @covers FR-01.28
  it("a reader at attach still waits the grace before the notice arms", () => {
    const { result } = render({ ready: true, role: "reader" });
    act(() => {
      vi.advanceTimersByTime(READONLY_BANNER_GRACE_MS - 100);
    });
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current).toBe(true);
  });

  // @covers FR-01.28
  it("a writer demoted by a take over gets the notice at once, without the grace", () => {
    const { result, rerender } = render({ ready: true, role: "writer" });
    expect(result.current).toBe(false);
    rerender({ ready: true, role: "reader", demotions: 1 });
    expect(result.current).toBe(true);
  });

  // @covers FR-01.28
  it("the notice clears when the role returns to writer", () => {
    const { result, rerender } = render({ ready: true, role: "writer" });
    rerender({ ready: true, role: "reader", demotions: 1 });
    rerender({ ready: true, role: "writer", demotions: 1 });
    expect(result.current).toBe(false);
  });

  // @covers FR-01.28
  it("a reconnect of the writer tab (ready drops, lands as reader, then writer-promoted) never shows the notice", () => {
    const seen: boolean[] = [];
    const { result, rerender } = render({ ready: true, role: "writer" });
    const look = () => seen.push(result.current);
    rerender({ ready: false, role: "writer" });
    look();
    rerender({ ready: true, role: "reader" });
    look();
    act(() => {
      vi.advanceTimersByTime(READONLY_BANNER_GRACE_MS - 200);
    });
    look();
    rerender({ ready: true, role: "writer" }); // writer-promoted, inside the grace
    act(() => {
      vi.advanceTimersByTime(READONLY_BANNER_GRACE_MS * 2);
    });
    look();
    expect(seen).toEqual([false, false, false, false]);
  });

  // @covers FR-01.28
  it("a reconnect that keeps ready true (refocus probe) lands as reader and still waits the grace", () => {
    const { result, rerender } = render({ ready: true, role: "writer" });
    rerender({ ready: true, role: "reader" }); // no writer-demoted: demotions unchanged
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(READONLY_BANNER_GRACE_MS + 100);
    });
    expect(result.current).toBe(true);
  });
});
