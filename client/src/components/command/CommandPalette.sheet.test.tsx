import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installViewport } from "../../test/viewport";
import { CommandPalette } from "./CommandPalette";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

// @covers FR-01.38
describe("command palette surface", () => {
  it.each([
    [390, "sw-sheet--bottom"],
    [1440, "cmd-palette"],
  ])("at %ipx it renders as %s with the search focused", (width, cls) => {
    restore = installViewport({ width });
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} commands={[]} />);
    expect(screen.getByTestId("command-palette").className).toContain(cls);
    expect(screen.getByTestId("command-palette-input")).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("command-palette-input"), { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
