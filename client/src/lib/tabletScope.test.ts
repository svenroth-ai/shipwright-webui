import { describe, expect, it } from "vitest";

import { screenClass, TABLET_SCOPE } from "./tabletScope";

describe("tablet scope", () => {
  // @covers FR-01.38
  it("calls a screen with a short side under 600px a phone, in either orientation", () => {
    expect(screenClass({ width: 390, height: 844 })).toBe("phone");
    expect(screenClass({ width: 844, height: 390 })).toBe("phone");
    expect(screenClass({ width: 599, height: 1000 })).toBe("phone");
    expect(screenClass({ width: 600, height: 960 })).toBe("large");
    expect(screenClass({ width: 1180, height: 820 })).toBe("large");
    // an environment that reports no screen size must not call a tablet a phone by accident
    expect(screenClass({ width: 0, height: 0 })).toBe("large");
  });

  // @covers FR-01.38
  it("excludes the compact width and the phone screen", () => {
    document.documentElement.dataset.input = "touch";
    document.documentElement.dataset.width = "medium";
    expect(document.documentElement.matches(TABLET_SCOPE)).toBe(true);
    document.documentElement.dataset.screen = "phone";
    expect(document.documentElement.matches(TABLET_SCOPE)).toBe(false);
    delete document.documentElement.dataset.screen;
    delete document.documentElement.dataset.input;
    delete document.documentElement.dataset.width;
  });
});
