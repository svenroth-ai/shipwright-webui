import { describe, expect, it } from "vitest";

import { CHAT_MODES } from "../../types/chatWire";
import { MODE_OPTIONS, MODEL_OPTIONS, modeLabel, modelChecked, modelLabel } from "./chatModelMode";

describe("model and mode tables", () => {
  // @covers FR-01.86
  it.each([
    [null, "Default"], ["", "Default"], ["claude-opus-4-7", "Opus"], ["claude-sonnet-5-5[1m]", "Sonnet"], ["Claude-Haiku-4", "Haiku"], ["claude-fake-1", "claude-fake-1"],
  ])("modelLabel(%s) = %s", (id, want) => {
    expect(modelLabel(id)).toBe(want);
  });

  // @covers FR-01.86
  it("options send aliases, Default sends nothing, bypassPermissions is never offered", () => {
    expect(MODEL_OPTIONS.map((o) => o.value)).toEqual([null, "opus", "sonnet", "haiku"]);
    expect(MODE_OPTIONS.map((o) => o.value)).toEqual([...CHAT_MODES]);
    expect(MODE_OPTIONS.map((o) => o.value as string)).not.toContain("bypassPermissions");
    expect(modeLabel(null)).toBe("Ask before edits");
    expect(modeLabel("plan")).toBe("Plan mode");
  });

  // @covers FR-01.86
  it("exactly one model option is checked for a confirmed id", () => {
    for (const id of [null, "claude-opus-4", "claude-haiku-4-5", "claude-fake-1"]) expect(MODEL_OPTIONS.filter((o) => modelChecked(id, o))).toHaveLength(1);
  });
});
