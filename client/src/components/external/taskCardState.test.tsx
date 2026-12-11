/* The card uses the same session-state label and dot as the task header (FR-01.38). */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { StatePill } from "./taskCardState";

describe("StatePill", () => {
  // Retain the historical test IDs while checking the shared labels and state IDs.
  // @covers FR-01.38
  it("shows the session state word unchanged", () => {
    render(<StatePill state="launch_failed" />);
    const pill = screen.getByTestId("session-state");
    expect(pill.getAttribute("data-state")).toBe("launch_failed");
    expect(pill.textContent).toBe("Launch failed");
    expect(pill.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  // @covers FR-01.38
  it("marks the word for the touch capital letter and carries the state", () => {
    render(<StatePill state="draft" />);
    const pill = screen.getByTestId("session-state");
    expect(pill.getAttribute("data-state")).toBe("draft");
    expect(pill.textContent).toBe("Draft");
    expect(pill.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});
