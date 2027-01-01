import { describe, expect, it } from "vitest";

import { coreModelName } from "./turn-model.js";

describe("the model a step reports to the core (FR-01.86)", () => {
  // @covers FR-01.86
  it.each([
    ["sonnet", "sonnet"], ["opus[1m]", "opus"],
    ["claude-sonnet-5-5", "sonnet"], ["claude-opus-4-1-20250805", "opus"], ["claude-opus-5-5[1m]", "opus"],
    ["claude-haiku-4-5-20251001", "haiku"], ["claude-fable-5-1", "fable"], ["claude-sonnet-4-20250514", "sonnet"],
  ])("names %s as the core's %s", (reported, core) => expect(coreModelName(reported)).toBe(core));

  // @covers FR-01.86
  it.each(["claude-newfamily-1-0", "gpt-6.3-astra", "us.anthropic.claude-opus-4-1-20250805-v1:0", "claude-opus-4-1@20250805", "my-opus", "claude-opus", "claude-3-5-sonnet-20241022"])(
    "leaves %s as the client said it", (reported) => expect(coreModelName(reported)).toBe(reported));

  // @covers FR-01.86
  it.each([undefined, null, 7, "", "  "])("names nothing for %o", (reported) => expect(coreModelName(reported)).toBeUndefined());
});
