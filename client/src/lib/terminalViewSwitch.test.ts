/*
 * terminalViewSwitch - the listener a view_switched close installs (FR-01.86 unit 4, final review): one at a time.
 */
import { describe, expect, it, vi } from "vitest";

import { freshViewCloseState, onViewClose } from "./terminalViewSwitch";

describe("onViewClose", () => {
  // @covers FR-01.86
  it("two view_switched closes in a row leave exactly one still-terminal listener", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const state = freshViewCloseState();
    const close = { code: 4001, reason: "view_switched" };
    onViewClose(close, "t1", state, () => undefined);
    onViewClose(close, "t1", state, () => undefined);
    const count = (spy: typeof add) => spy.mock.calls.filter(([t]) => t === "shipwright:task-view-still-terminal").length;
    expect(count(add) - count(remove)).toBe(1);
    state.stopResume?.();
    add.mockRestore();
    remove.mockRestore();
  });
});
