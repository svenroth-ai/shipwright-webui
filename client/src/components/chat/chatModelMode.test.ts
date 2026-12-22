import { describe, expect, it } from "vitest";

import { CHAT_MODES } from "../../types/chatWire";
import { MODE_OPTIONS, MODEL_OPTIONS, modeLabel, modeShort, modelChecked, modelLabel, modelOptionLabel, modelShort } from "./chatModelMode";

describe("model and mode tables", () => {
  // @covers FR-01.86
  it.each([
    [null, "Default"], ["", "Default"], ["claude-opus-4-7", "Opus 4.7"], ["claude-sonnet-5-5[1m]", "Sonnet 5.5"], ["Claude-Haiku-4", "Haiku 4"], ["claude-fake-1", "claude-fake-1"],
  ])("modelLabel(%s) = %s", (id, want) => {
    expect(modelLabel(id)).toBe(want);
  });

  // @covers FR-01.86
  it.each([
    ["claude-sonnet-5-5", "Sonnet 5.5"],
    ["claude-sonnet-5-5-20261001", "Sonnet 5.5"],
    ["claude-opus-5", "Opus 5"],
    ["claude-opus-5-20261001", "Opus 5"],
    ["claude-haiku-4-5[1m]", "Haiku 4.5"],
    ["sonnet", "Sonnet"],
    ["claude-sonnet-20261001", "Sonnet"],
    ["claude-3-5-sonnet-20241022", "Sonnet"],
    ["claude-fake-1", "claude-fake-1"],
  ])("the version comes from the id by pattern: %s is shown as %s", (id, want) => {
    expect(modelLabel(id)).toBe(want);
  });

  // @covers FR-01.86
  it("no list of versions exists in the code: modelChecked still works by family", () => {
    const sonnet = MODEL_OPTIONS.find((o) => o.value === "sonnet")!;
    expect(modelChecked("claude-sonnet-5-5-20261001", sonnet)).toBe(true);
    expect(modelChecked("claude-opus-5", sonnet)).toBe(false);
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

describe("short chip labels for narrow screens", () => {
  // @covers FR-01.86
  it("mode and model", () => {
    expect([null, "acceptEdits", "auto", "plan"].map((m) => modeShort(m as never))).toEqual(["Ask", "Edits", "Auto", "Plan"]);
    expect([null, "claude-opus-5", "sonnet", "claude-haiku-4"].map(modelShort)).toEqual(["Default", "Opus", "Sonnet", "Haiku"]); // the narrow label stays the family
    expect(modelShort("some-very-long-model-identifier")).toBe("some-very...");
  });
});

describe("modelOptionLabel: the menu names family and version like the pill", () => {
  // @covers FR-01.86
  it("takes the id the CLI says each alias resolves to, the family name until it did, Default as it is", () => {
    const [def, opus, sonnet] = [MODEL_OPTIONS[0]!, MODEL_OPTIONS[1]!, MODEL_OPTIONS[2]!];
    const models = [{ value: "opus", model: "claude-opus-5-5" }, { value: "sonnet", model: "claude-sonnet-5-5[1m]" }];
    expect(modelOptionLabel(def, models)).toBe("Default");
    expect(modelOptionLabel(opus, models)).toBe("Opus 5.5");
    expect(modelOptionLabel(sonnet, models)).toBe(modelLabel("claude-sonnet-5-5"));
    expect(modelOptionLabel(sonnet, undefined)).toBe("Sonnet");
    expect(modelOptionLabel(MODEL_OPTIONS[3]!, models)).toBe("Haiku");
  });
});
