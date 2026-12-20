/*
 * FR-01.86 unit 4 (R-10) - taskUsesChat takes the per-task `view` into account.
 */
import { describe, expect, it } from "vitest";

import { taskUsesChat } from "./taskViewMode";

const task = (extra: object = {}) => ({ runtime: "claude" as const, claimedBy: undefined, leadTaskKind: undefined, assistantSession: undefined, ...extra });

describe("taskUsesChat with a per-task view", () => {
  // @covers FR-01.86
  it("a task switched to the terminal is not a chat although the setting says chat", () => {
    expect(taskUsesChat("chat", task())).toBe(true);
    expect(taskUsesChat("chat", task({ view: "terminal" }))).toBe(false);
  });

  // @covers FR-01.86
  it("the stored field never makes a chat of a terminal setting", () => {
    expect(taskUsesChat("terminal", task())).toBe(false);
    expect(taskUsesChat(undefined, task())).toBe(false);
  });
});
