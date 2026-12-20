/*
 * useTakeOver.no-launch.test.ts — E-5 (FR-01.28): a role gained by take over must not
 * make useAutoLaunch type anything. The two hooks run together on ONE socket stand-in,
 * as in EmbeddedTerminal.
 *
 * Pinned: no `data` frame leaves the tab on a reader -> writer change by take over,
 * and a launch still pending in this tab is CANCELLED by the request, not typed into a
 * session where a program may already run.
 */

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as coordModule from "../../contexts/LaunchCoordinatorContext";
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
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // @covers FR-01.28
  it("a fresh pending launch is cancelled by the request and no data frame is ever sent", () => {
    const send = vi.fn();
    const g = gate();
    const coord = {
      pendingLaunch: {
        launchToken: 1,
        commands: { powershell: "claude p", cmd: "claude c", posix: "claude x" },
        resume: false,
        expiresAt: Date.now() + 30_000,
      } as unknown,
      consumeLaunch: vi.fn(),
      cancelLaunch: vi.fn((reason: string) => {
        void reason;
        coord.pendingLaunch = null;
      }),
    };
    vi.spyOn(coordModule, "useLaunchCoordinator").mockReturnValue(coord as never);
    const render = (role: "reader" | "writer") => {
      const socket = { ready: true, role, shellKind: "bash", terminalReset: false, ptyReused: false, replayOnly: false, send };
      const take = useTakeOver(socket as never, () => true);
      useAutoLaunch({ taskId: "t1", socket, coord, gate: g } as unknown as UseAutoLaunchOptions);
      return take;
    };
    const { result, rerender } = renderHook(({ role }: { role: "reader" | "writer" }) => render(role), {
      initialProps: { role: "reader" as "reader" | "writer" },
    });
    act(() => result.current.run());
    expect(coord.cancelLaunch).toHaveBeenCalledWith("role-not-writer");
    rerender({ role: "writer" });
    const sent = send.mock.calls.map((c) => c[0] as { type: string });
    expect(sent.map((m) => m.type)).toEqual(["take-writer", "redraw"]);
    expect(coord.consumeLaunch).not.toHaveBeenCalled();
  });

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
