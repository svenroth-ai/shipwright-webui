/*
 * FR-01.86 unit 4 - the one decision function and the handover set.
 */
import { describe, expect, it } from "vitest";

import { beginHandover, endHandover, isHandingOver } from "./handover-set.js";
import { settingAllowsChat, taskViewOf } from "./task-view.js";

describe("taskViewOf", () => {
  // @covers FR-01.86
  it("is chat only when the setting is chat and the task has not been switched", () => {
    expect(taskViewOf("chat", {})).toBe("chat");
    expect(taskViewOf("chat", undefined)).toBe("chat");
    expect(taskViewOf("chat", { view: "terminal" })).toBe("terminal");
    expect(taskViewOf("terminal", {})).toBe("terminal");
    expect(taskViewOf(undefined, {})).toBe("terminal");
    expect(taskViewOf("terminal", { view: "terminal" })).toBe("terminal");
  });

  // @covers FR-01.86
  it("settingAllowsChat is the setting alone", () => {
    expect(settingAllowsChat("chat")).toBe(true);
    expect(settingAllowsChat("terminal")).toBe(false);
    expect(settingAllowsChat(undefined)).toBe(false);
  });
});

describe("handover set", () => {
  // @covers FR-01.86
  it("admits one handover per task at a time", () => {
    expect(beginHandover("a")).toBe(true);
    expect(beginHandover("a")).toBe(false);
    expect(beginHandover("b")).toBe(true);
    expect(isHandingOver("a")).toBe(true);
    endHandover("a");
    expect(isHandingOver("a")).toBe(false);
    expect(beginHandover("a")).toBe(true);
    endHandover("a");
    endHandover("b");
  });
});
