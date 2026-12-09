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

  it("manual: an arrow key moves only the focus, a click chooses; disabled chooses nothing", () => {
    const onChange = vi.fn();
    const { rerender } = render(<SegmentedControl options={OPTIONS} value="watches" onChange={onChange} label="Mode" manual />);
    screen.getByRole("radio", { name: "Watches" }).focus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "Watches" }), { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "Acts" })).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Acts" }));
    expect(onChange.mock.calls).toEqual([["acts"]]);
    screen.getByRole("radio", { name: "Acts" }).focus();
    rerender(<SegmentedControl options={OPTIONS} value="watches" onChange={onChange} label="Mode" manual disabled />);
    fireEvent.click(screen.getByRole("radio", { name: "Acts" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    // While saving it only says it is disabled, so the focus stays where it was.
    expect(screen.getByRole("radio", { name: "Acts" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("radio", { name: "Acts" })).toHaveFocus();
  });
});
