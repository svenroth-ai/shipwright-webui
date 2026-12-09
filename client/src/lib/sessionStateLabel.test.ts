import { describe, expect, it } from "vitest";

import { sessionStateLabel } from "./sessionStateLabel";

describe("sessionStateLabel", () => {
  // @covers FR-01.38
  it("keeps the raw state word for a mouse", () => {
    expect(sessionStateLabel("awaiting_external_start", false)).toBe("awaiting_external_start");
    expect(sessionStateLabel("launch_failed", false)).toBe("launch_failed");
  });

  // @covers FR-01.38
  it("reads as plain words on touch", () => {
    expect(sessionStateLabel("awaiting_external_start", true)).toBe("awaiting launch");
    expect(sessionStateLabel("launch_failed", true)).toBe("launch failed");
    expect(sessionStateLabel("draft", true)).toBe("draft");
  });
});
