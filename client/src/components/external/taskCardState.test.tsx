/*
 * The session state is shown verbatim: the desktop keeps its words (underscores
 * and all), phone and tablet only capitalise the first letter in CSS (FR-01.38).
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { StatePill } from "./taskCardState";

describe("StatePill", () => {
  // @covers FR-01.38
  it("shows the session state word unchanged", () => {
    render(<StatePill state="launch_failed" />);
    expect(screen.getByTestId("session-state").textContent).toBe("launch_failed");
  });

  // @covers FR-01.38
  it("marks the word for the touch capital letter and carries the state", () => {
    render(<StatePill state="draft" />);
    const pill = screen.getByTestId("session-state");
    expect(pill.getAttribute("data-state")).toBe("draft");
    expect(pill.querySelector(".sw-session-word")?.textContent).toBe("draft");
  });
});
