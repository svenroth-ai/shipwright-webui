/*
 * useTakeOver.no-launch.test.ts — E-5 (FR-01.28): a role gained by take over must not
 * make useAutoLaunch type anything. The two hooks run together on ONE socket stand-in,
 * as in EmbeddedTerminal.
 *
 * What is pinned: with no explicit launch pending, no `data` frame leaves the tab on a
 * reader -> writer change. A launch the person clicked within the last 30 seconds
 * (pendingLaunch) is a different matter and unchanged by this feature: that is an
 * explicit click, and useAutoLaunch already sends it on ANY role gain (for example the
 * previous writer closing). See the report of iterate-2026-12-20-terminal-take-over.
 */

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useAutoLaunch } from "./useAutoLaunch";
import { useTakeOver } from "./useTakeOver";
import type { UseAutoLaunchOptions } from "./useAutoLaunch";

function gate() {
  return {
    dataSeenInitiallyRef: { current: true },
    lastPtyDataAtRef: { current: 0 },
    onDataChunk: vi.fn(),
    onReplaySnapshot: vi.fn(),
    resetGate: vi.fn(),
  };
}

describe("take over never launches", () => {
  // @covers FR-01.28
  it("reader -> writer by take over: no data frame, no launch command, only take-writer and redraw", () => {
    const send = vi.fn();
    const g = gate();
    const coord = { pendingLaunch: null, consumeLaunch: vi.fn(), cancelLaunch: vi.fn() };
    const render = (role: "reader" | "writer") => {
      const socket = { ready: true, role, shellKind: "pwsh", terminalReset: false, ptyReused: true, replayOnly: false, send };
      const take = useTakeOver(socket as never, () => true);
      useAutoLaunch({ taskId: "t1", socket, coord, gate: g } as unknown as UseAutoLaunchOptions);
      return take;
    };
    const { result, rerender } = renderHook(({ role }: { role: "reader" | "writer" }) => render(role), {
      initialProps: { role: "reader" as "reader" | "writer" },
    });
    act(() => result.current.run());
    rerender({ role: "writer" });
    const sent = send.mock.calls.map((c) => c[0] as { type: string; launch?: boolean });
    expect(sent.map((m) => m.type)).toEqual(["take-writer", "redraw"]);
    expect(sent.some((m) => m.launch === true)).toBe(false);
    expect(coord.consumeLaunch).not.toHaveBeenCalled();
  });
});
