import { describe, expect, it } from "vitest";

import { CHAT_MODES } from "../../types/chatWire";
import { MODE_OPTIONS, MODEL_OPTIONS, modeLabel, modeShort, modelChecked, modelLabel, modelOptionLabel, modelOptions, modelShort, pillLabel, pillModel } from "./chatModelMode";

describe("model and mode tables", () => {
  // @covers FR-01.86
  it.each([
    [null, "Default"], ["", "Default"], ["claude-opus-4-7", "Opus 4.7"], ["claude-sonnet-5-5[1m]", "Sonnet 5.5"], ["Claude-Haiku-4", "Haiku 4"], ["claude-fable-5-2", "Fable 5.2"], ["claude-fake-1", "Fake 1"], ["some-other-model", "some-other-model"],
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
    ["claude-fake-1", "Fake 1"],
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

describe("the menu and the pill come from the CLI's list (O-3, O-6)", () => {
  const list = [{ value: "default", model: "claude-opus-5-5" }, { value: "opus", model: "claude-opus-5-5" }, { value: "fable", model: "claude-fable-5-2", name: "Fable 5.2" }, { value: "mystery", model: "other" }];

  // @covers FR-01.86
  it("Default first, then the CLI's models in its order, its display name first, else the label read from the id, else the id", () => {
    expect(modelOptions(list).map((o) => [o.value, o.label])).toEqual([[null, "Default"], ["opus", "Opus 5.5"], ["fable", "Fable 5.2"], ["mystery", "other"]]);
  });

  // @covers FR-01.86
  it("without a list the fixed four stay", () => {
    expect(modelOptions(undefined)).toBe(MODEL_OPTIONS);
    expect(modelOptions([{ value: "default", model: "claude-opus-5-5" }])).toBe(MODEL_OPTIONS);
  });

  // @covers FR-01.86
  it("the pill names the model Default stands for once the CLI said it, never a stale value of the chat", () => {
    expect(pillLabel(null, list)).toBe("Opus 5.5");
    expect(pillLabel(null, undefined)).toBe("Default");
    expect(pillLabel("claude-fable-5-2", list)).toBe("Fable 5.2");
    expect(pillLabel("fable", list)).toBe("Fable 5.2"); // the alias itself
    expect(pillLabel("fable", undefined)).toBe("fable");
  });

  // @covers FR-01.86
  it("the checked entry is found by alias or by resolved id, an unknown model checks Default", () => {
    const opts = modelOptions(list);
    expect(modelChecked("claude-fable-5-2", opts[2]!, opts)).toBe(true);
    expect(modelChecked("claude-fable-5-2", opts[0]!, opts)).toBe(false);
    expect(modelChecked("something-else", opts[0]!, opts)).toBe(true);
  });
});

describe("exactly one entry is checked and the short label reads the id (fix round 1)", () => {
  const two = [{ value: "default", model: "claude-sonnet-5-5" }, { value: "sonnet", model: "claude-sonnet-5-5" }, { value: "sonnet[1m]", model: "claude-sonnet-5-5[1m]" }];
  const checkedCount = (model: string | null, models = two) => { const o = modelOptions(models); return o.filter((x) => modelChecked(model, x, o)).map((x) => x.value); };

  // @covers FR-01.86
  it("sonnet and sonnet[1m] never both check; the exact alias, then the exact resolved id, then one deterministic match", () => {
    expect(checkedCount("sonnet")).toEqual(["sonnet"]);
    expect(checkedCount("sonnet[1m]")).toEqual(["sonnet[1m]"]);
    expect(checkedCount("claude-sonnet-5-5[1m]")).toEqual(["sonnet[1m]"]);
    expect(checkedCount("claude-sonnet-5-5")).toEqual(["sonnet"]);
    expect(checkedCount("totally-else")).toEqual([null]);
    expect(checkedCount(null)).toEqual([null]);
  });

  // @covers FR-01.86
  it("two aliases that resolve to the same id check one entry only", () => {
    const same = [{ value: "a", model: "claude-opus-5-5" }, { value: "b", model: "claude-opus-5-5" }];
    expect(checkedCount("claude-opus-5-5", same)).toEqual(["a"]);
  });

  // @covers FR-01.86
  it("the pill's short label comes from the model id Default stands for, so it is the family and not a cut label", () => {
    const list = [{ value: "default", model: "claude-opus-5-5", name: "Opus 5.5 with a very long display name" }];
    expect(pillModel(null, list)).toBe("claude-opus-5-5");
    expect(modelShort(pillModel(null, list))).toBe("Opus");
    expect(modelShort(pillModel(null, undefined))).toBe("Default");
  });
});
