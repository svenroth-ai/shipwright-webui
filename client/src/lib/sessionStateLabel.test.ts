import { describe, expect, it } from "vitest";

import { sessionBadgeLabel, sessionStateLabel } from "./sessionStateLabel";

describe("sessionStateLabel", () => {
  // @covers FR-01.38
  it("reads as plain words at every width: no underscores, no machine id", () => {
    expect(sessionStateLabel("awaiting_external_start")).toBe("awaiting launch");
    expect(sessionStateLabel("launch_failed")).toBe("launch failed");
    expect(sessionStateLabel("draft")).toBe("draft");
  });

  // @covers FR-01.38
  it("the badge words are the ones the board shows", () => {
    expect(sessionBadgeLabel("launch_failed")).toBe("Launch failed");
    expect(sessionBadgeLabel("active")).toBe("In progress");
    expect(sessionBadgeLabel("awaiting_external_start")).toBe("Awaiting launch");
  });
});
