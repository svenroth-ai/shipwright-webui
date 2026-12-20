// @covers FR-01.86
import { describe, it, expect } from "vitest";

import type { TaskView } from "../../../lib/taskViewMode";
import { missionMiddle, type MissionMiddle } from "./missionMiddle";

describe("missionMiddle", () => {
  // @covers FR-01.86
  it.each<[TaskView, boolean, boolean, boolean, MissionMiddle]>([
    ["chat", false, false, false, "chat"],
    ["chat", true, false, false, "designgate"],
    ["chat", true, true, false, "designgate"],
    ["chat", false, true, false, "feed"], // the gate answer is still loading
    ["chat", false, false, true, "feed"], // phone: unchanged
    ["pending", false, false, false, "feed"], // the view is not decided yet
    ["pending", true, false, false, "designgate"],
    ["terminal", false, false, false, "feed"],
    ["terminal", true, false, false, "designgate"],
    ["terminal", false, false, true, "feed"],
  ])("view %s, gate %s, loading %s, phone %s -> %s", (view, isDesignGate, gateLoading, phone, expected) => {
    expect(missionMiddle({ view, isDesignGate, gateLoading, phone })).toBe(expected);
  });
});
