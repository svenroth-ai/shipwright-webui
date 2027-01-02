import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CreatorPrepareStatus } from "./CreatorOverview";

describe("CreatorPrepareStatus", () => {
  it("reflects only reported phase transitions and distinguishes reuse", () => {
    const props = { title: "Preparing skill", description: "Checking the draft." };
    const { rerender } = render(<CreatorPrepareStatus {...props} />);
    const states = () => Array.from(screen.getByTestId("creator-prepare-status").querySelectorAll("li"), row => row.dataset.state);
    expect(states()).toEqual(["pending", "pending", "pending", "pending"]);
    rerender(<CreatorPrepareStatus {...props} phase="validating" />);
    expect(states()).toEqual(["active", "pending", "pending", "pending"]);
    rerender(<CreatorPrepareStatus {...props} phase="testing" />);
    expect(states()).toEqual(["completed", "active", "pending", "pending"]);
    rerender(<CreatorPrepareStatus {...props} phase="auditing" />);
    expect(states()).toEqual(["completed", "completed", "active", "pending"]);
    rerender(<CreatorPrepareStatus {...props} phase="verifying" />);
    expect(states()).toEqual(["completed", "completed", "completed", "active"]);
    rerender(<CreatorPrepareStatus {...props} phase="reused" />);
    expect(states()).toEqual([]);
  });
});
