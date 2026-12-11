/* The card uses the same session-state label and dot as the task header (FR-01.38). */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { StatePill } from "./taskCardState";

describe("StatePill", () => {
  // @covers FR-01.38
  it.each([["launch_failed", "Launch failed"], ["draft", "Draft"]] as const)(
    "shows the shared label for %s without changing its underlying state",
    (state, label) => {
      render(<StatePill state={state} />);
      const pill = screen.getByTestId("session-state");
      expect(pill.getAttribute("data-state")).toBe(state);
      expect(pill.textContent).toBe(label);
      expect(pill.querySelector('[aria-hidden="true"]')).not.toBeNull();
    },
  );
});
