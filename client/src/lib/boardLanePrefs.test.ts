// @covers FR-01.38
import { afterEach, describe, expect, it, vi } from "vitest";

import { BOARD_LANES_KEY, getLanePrefs, parseLanePrefs, setLanePref } from "./boardLanePrefs";

afterEach(() => localStorage.removeItem(BOARD_LANES_KEY));

describe("board lane preferences", () => {
  it("shows both lanes open by default, also for unreadable storage", () => {
    for (const raw of [null, "", "nonsense", "null", "[]", '{"campaigns":"yes"}']) {
      expect(parseLanePrefs(raw)).toEqual({
        pipelines: { collapsed: false, hidden: false },
        campaigns: { collapsed: false, hidden: false },
      });
    }
  });

  it("remembers collapsing and hiding per lane", () => {
    setLanePref("campaigns", { collapsed: true });
    setLanePref("pipelines", { hidden: true });
    expect(parseLanePrefs(localStorage.getItem(BOARD_LANES_KEY))).toEqual({
      pipelines: { collapsed: false, hidden: true },
      campaigns: { collapsed: true, hidden: false },
    });
    expect(getLanePrefs()).toBe(getLanePrefs());
  });

  it("still holds the choice for the visit when the browser refuses to store it", () => {
    setLanePref("campaigns", { collapsed: true });
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    setLanePref("campaigns", { hidden: true });
    expect(getLanePrefs().campaigns).toEqual({ collapsed: true, hidden: true });
    refuse.mockRestore();
    setLanePref("campaigns", { hidden: false });
    expect(getLanePrefs().campaigns.hidden).toBe(false);
  });
});
