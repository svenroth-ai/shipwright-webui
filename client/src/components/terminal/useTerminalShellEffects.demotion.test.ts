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

function render(initial: { ready: boolean; role: Role }) {
  return renderHook(
    (p: { ready: boolean; role: Role }) => {
      const [armed, setArmed] = useState(false);
      useTerminalShellEffects({
        socket: { ready: p.ready, role: p.role, reconnecting: false } as unknown as UseTerminalSocketResult,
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
    rerender({ ready: true, role: "reader" });
    expect(result.current).toBe(true);
  });

  // @covers FR-01.28
  it("the notice clears when the role returns to writer", () => {
    const { result, rerender } = render({ ready: true, role: "writer" });
    rerender({ ready: true, role: "reader" });
    rerender({ ready: true, role: "writer" });
    expect(result.current).toBe(false);
  });
});
