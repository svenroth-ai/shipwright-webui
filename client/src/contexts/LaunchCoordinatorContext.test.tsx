/**
 * FR-01.10.AC04 (pending automatic launch): a launch that has not run yet is
 * cancelled when the person switches straight from one task to another. The
 * task page keeps the same route element across /tasks/A -> /tasks/B, so the
 * provider (and its pending launch) would otherwise survive and could type
 * task A's command into task B's terminal.
 */
import { act, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { StrictMode, useEffect } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  DROPPED_LAUNCH,
  LaunchCoordinatorProvider,
  useLaunchCoordinator,
  type LaunchCoordinator,
} from "./LaunchCoordinatorContext";

const COMMANDS = { powershell: "ps", cmd: "cmd", posix: "sh" };

function Probe({ onCoord, dispatchOnMount }: { onCoord: (c: LaunchCoordinator) => void; dispatchOnMount?: string }) {
  const coord = useLaunchCoordinator();
  onCoord(coord);
  // Child effects run before the parent's: this is how the page body hands a
  // new task's launch over right after a switch.
  useEffect(() => {
    if (dispatchOnMount) coord.dispatchAutoLaunch({ ...COMMANDS, posix: dispatchOnMount }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatchOnMount]);
  return null;
}

function setup(scopeKey: string | undefined) {
  let latest!: LaunchCoordinator;
  const capture = (c: LaunchCoordinator) => {
    latest = c;
  };
  const ui = (key: string | undefined, dispatchOnMount?: string) => (
    <StrictMode>
      <LaunchCoordinatorProvider scopeKey={key}>
        <Probe onCoord={capture} dispatchOnMount={dispatchOnMount} />
      </LaunchCoordinatorProvider>
    </StrictMode>
  );
  const view = render(ui(scopeKey));
  return { view, ui, get: () => latest };
}

describe("LaunchCoordinatorProvider scopeKey (task switch)", () => {
  // @covers FR-01.10
  it("cancels a pending launch when the task changes, with reason task-change", () => {
    const { view, ui, get } = setup("task-A");
    act(() => {
      get().dispatchAutoLaunch(COMMANDS, false);
    });
    expect(get().pendingLaunch).not.toBeNull();

    view.rerender(ui("task-B"));

    expect(get().pendingLaunch).toBeNull();
    expect(get().lastCancelReason).toBe("task-change");
  });

  // @covers FR-01.10
  it("keeps a pending launch while the task stays the same", () => {
    const { view, ui, get } = setup("task-A");
    act(() => {
      get().dispatchAutoLaunch(COMMANDS, false);
    });

    view.rerender(ui("task-A"));

    expect(get().pendingLaunch).not.toBeNull();
    expect(get().lastCancelReason).toBeNull();
  });

  // @covers FR-01.10
  it("does not cancel a launch the new task's own effect dispatches in the switching commit", () => {
    const { view, ui, get } = setup("task-A");
    act(() => {
      get().dispatchAutoLaunch(COMMANDS, false);
    });

    view.rerender(ui("task-B", "launch-for-B"));

    expect(get().pendingLaunch?.commands.posix).toBe("launch-for-B");
    // A's launch was cancelled by the switch (B's dispatch alone would not set this reason).
    expect(get().lastCancelReason).toBe("task-change");
  });

  // @covers FR-01.10
  it("a launch cancelled by A to B does not come back when returning to A", () => {
    const { view, ui, get } = setup("task-A");
    act(() => {
      get().dispatchAutoLaunch(COMMANDS, false);
    });
    view.rerender(ui("task-B"));
    view.rerender(ui("task-A"));
    expect(get().pendingLaunch).toBeNull();
  });

  // @covers FR-01.10
  it("an unresolved scope (undefined) becoming the first task id is not a switch", () => {
    const { view, ui, get } = setup(undefined);
    act(() => {
      get().dispatchAutoLaunch(COMMANDS, false);
    });
    view.rerender(ui("task-A"));
    expect(get().pendingLaunch).not.toBeNull();
  });

  // @covers FR-01.10
  it("the task page hands its task id to the provider", () => {
    const src = readFileSync(path.resolve(__dirname, "../pages/TaskDetailPage.tsx"), "utf8");
    expect(src).toMatch(/<LaunchCoordinatorProvider scopeKey=\{taskId\}>/);
  });

  // @covers FR-01.10
  it("still cancels on the 30 second timeout", () => {
    vi.useFakeTimers();
    try {
      const { get } = setup("task-A");
      act(() => {
        get().dispatchAutoLaunch(COMMANDS, false);
      });
      act(() => {
        vi.advanceTimersByTime(30_001);
      });
      expect(get().pendingLaunch).toBeNull();
      expect(get().lastCancelReason).toBe("timeout");
    } finally {
      vi.useRealTimers();
    }
  });

  // @covers FR-01.86
  it("R-19e: a new launch clears the last cancel reason, so a second timeout in a row is a new event", () => {
    vi.useFakeTimers();
    try {
      const { get } = setup("task-A");
      const seen: Array<string | null> = [];
      for (let i = 0; i < 2; i++) {
        act(() => { get().dispatchAutoLaunch(COMMANDS, false); });
        seen.push(get().lastCancelReason); // the click in between: the reason is reset
        act(() => { vi.advanceTimersByTime(30_001); });
        seen.push(get().lastCancelReason);
      }
      expect(seen).toEqual([null, "timeout", null, "timeout"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("LaunchCoordinatorProvider consumeLaunch", () => {
  // @covers FR-01.10
  it("a late consume of a cancelled launch does not overwrite the task-change reason", () => {
    const { view, ui, get } = setup("task-A");
    let token = 0;
    act(() => {
      token = get().dispatchAutoLaunch(COMMANDS, false);
    });
    view.rerender(ui("task-B"));
    act(() => get().consumeLaunch(token));
    expect(get().lastCancelReason).toBe("task-change");
  });

  // @covers FR-01.10
  it("drops a dispatch that task A's click makes after the person moved to task B (POST still in flight)", () => {
    const { view, ui, get } = setup("task-A");
    const staleDispatch = get().dispatchAutoLaunch; // what task A's CTA holds while its POST /launch is in flight
    view.rerender(ui("task-B"));

    let token = -1;
    act(() => {
      token = staleDispatch(COMMANDS, false);
    });

    expect(token).toBe(DROPPED_LAUNCH);
    expect(get().pendingLaunch).toBeNull();
    expect(get().lastCancelReason).toBe("task-change");
  });

  // @covers FR-01.10
  it("still accepts a dispatch made under the current task", () => {
    const { view, ui, get } = setup("task-A");
    view.rerender(ui("task-B"));
    act(() => {
      get().dispatchAutoLaunch(COMMANDS, false);
    });
    expect(get().pendingLaunch).not.toBeNull();
  });
});
