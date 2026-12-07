import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SegmentedControl } from "./SegmentedControl";

const OPTIONS = [
  { value: "watches", label: "Watches" },
  { value: "acts", label: "Acts" },
] as const;

// @covers FR-01.38
describe("SegmentedControl", () => {
  it("is a radio group with one checked, tabbable segment", () => {
    render(<SegmentedControl options={OPTIONS} value="watches" onChange={() => {}} label="Mode" />);
    expect(screen.getByRole("radiogroup", { name: "Mode" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Watches" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Acts" })).toHaveAttribute("tabindex", "-1");
  });

  it("changes by click and by arrow key", () => {
    const onChange = vi.fn();
    render(<SegmentedControl options={OPTIONS} value="watches" onChange={onChange} label="Mode" />);
    fireEvent.click(screen.getByRole("radio", { name: "Acts" }));
    fireEvent.keyDown(screen.getByRole("radio", { name: "Watches" }), { key: "ArrowLeft" });
    expect(onChange.mock.calls).toEqual([["acts"], ["acts"]]);
  });
});
