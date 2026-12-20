/*
 * ws-sockets.test.ts - the terminal sockets the chat <-> terminal switch closes with a reason (FR-01.86 unit 4, item 6).
 */
import { describe, expect, it, vi } from "vitest";

import { buildWsHandlers } from "./ws-upgrade-handler.js";
import { makeCtx, makePtyManager, makeWs } from "./ws-upgrade-handler.fixtures.js";
import { closeTerminalSockets, trackedTaskCount, trackTerminalSocket, VIEW_SWITCHED_CLOSE_CODE, VIEW_SWITCHED_CLOSE_REASON } from "./ws-sockets.js";

const sock = (readyState = 1) => ({ readyState, close: vi.fn() });

describe("closeTerminalSockets", () => {
  // @covers FR-01.86
  it("closes every open socket of the task with code 4001 and the reason view_switched, and no other task's", () => {
    const a = sock();
    const b = sock();
    const other = sock();
    trackTerminalSocket("ws-t1", a);
    trackTerminalSocket("ws-t1", b);
    trackTerminalSocket("ws-t2", other);
    expect(closeTerminalSockets("ws-t1")).toBe(2);
    expect(a.close).toHaveBeenCalledWith(VIEW_SWITCHED_CLOSE_CODE, VIEW_SWITCHED_CLOSE_REASON);
    expect(b.close).toHaveBeenCalledWith(4001, "view_switched");
    expect(other.close).not.toHaveBeenCalled();
    expect(closeTerminalSockets("ws-t2")).toBe(1);
  });

  // @covers FR-01.86
  it("skips sockets that are already closing and survives one that throws", () => {
    const dead = sock(3);
    const bad = { readyState: 1, close: vi.fn(() => { throw new Error("gone"); }) };
    const good = sock();
    trackTerminalSocket("ws-t3", dead);
    trackTerminalSocket("ws-t3", bad);
    trackTerminalSocket("ws-t3", good);
    expect(closeTerminalSockets("ws-t3")).toBe(1);
    expect(dead.close).not.toHaveBeenCalled();
    expect(good.close).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a socket opened through the upgrade handler is the one that gets closed", () => {
    const ctx = makeCtx({ ptyManager: makePtyManager({ remainingAttachCount: 0 }) });
    const ws = makeWs();
    (ws as unknown as { readyState: number }).readyState = 1;
    buildWsHandlers(ctx).onOpen?.({} as Event, ws as never);
    expect(closeTerminalSockets("task-1")).toBeGreaterThanOrEqual(1);
    expect((ws as unknown as { close: ReturnType<typeof vi.fn> }).close).toHaveBeenCalledWith(4001, "view_switched");
  });

  // @covers FR-01.86
  it("untracks a socket on close and on error and drops the empty key", () => {
    const raw = new EventTarget();
    const ws = { readyState: 1, close: vi.fn(), raw: raw as never };
    const before = trackedTaskCount();
    trackTerminalSocket("ws-t9", ws);
    expect(trackedTaskCount()).toBe(before + 1);
    raw.dispatchEvent(new Event("close"));
    expect(trackedTaskCount()).toBe(before);
    expect(closeTerminalSockets("ws-t9")).toBe(0);
    const raw2 = new EventTarget();
    const ws2 = { readyState: 1, close: vi.fn(), raw: raw2 as never };
    trackTerminalSocket("ws-t9", ws2);
    raw2.dispatchEvent(new Event("error"));
    expect(trackedTaskCount()).toBe(before);
  });
});
