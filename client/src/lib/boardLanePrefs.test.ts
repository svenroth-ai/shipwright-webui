// @covers FR-01.38
import { afterEach, describe, expect, it } from "vitest";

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
});
