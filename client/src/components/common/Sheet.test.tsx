// @covers FR-01.38
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dragOutcome, Sheet } from "./Sheet";
import { installViewport } from "../../test/viewport";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function open(width: number) {
  restore = installViewport({ width });
  const onOpenChange = vi.fn();
  render(
    <Sheet open onOpenChange={onOpenChange} title="Actions" testId="s">
      <button type="button">one</button>
    </Sheet>,
  );
  return onOpenChange;
}

describe("Sheet", () => {
  it.each([
    [100, "half", "close"],
    [100, "full", "half"],
    [300, "full", "close"],
    [-80, "half", "full"],
    [20, "half", "half"],
  ] as const)("a drag of %i px from %s gives %s", (dy, detent, expected) => {
    expect(dragOutcome(dy, detent)).toBe(expected);
  });

  it("closes with one swipe a sheet that opened at full height", () => {
    expect(dragOutcome(100, "full", "full")).toBe("close");
  });

  it("is a bottom sheet with a detent on a phone and a panel on a wide screen", () => {
    open(390);
    expect(screen.getByRole("dialog", { name: "Actions" }).className).toContain("sw-sheet--bottom");
    expect(screen.getByTestId("s").dataset.detent).toBe("half");
  });

  it("is a right-hand panel on a wide screen", () => {
    open(1440);
    expect(screen.getByTestId("s").className).toContain("sw-sheet--panel");
    expect(screen.getByTestId("s").dataset.detent).toBeUndefined();
  });

  it("is a popover under its anchor on a wide screen when one is given", () => {
    restore = installViewport({ width: 1440 });
    const anchor = document.createElement("button");
    anchor.getBoundingClientRect = () => ({ bottom: 40, right: 1000 }) as DOMRect;
    render(
      <Sheet open onOpenChange={() => {}} title="Filter" testId="p" anchorRef={{ current: anchor }}>
        x
      </Sheet>,
    );
    expect(screen.getByTestId("p").className).toContain("sw-sheet--popover");
    expect(screen.getByTestId("p").style.top).toBe("44px");
  });

  it("closes on Escape, on the close button and on a swipe down of the head", () => {
    const onOpenChange = open(390);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const head = screen.getByTestId("sheet-drag-handle");
    // jsdom has no PointerEvent: a MouseEvent carries clientY.
    fireEvent(head, new MouseEvent("pointerdown", { clientY: 100, bubbles: true }));
    fireEvent(head, new MouseEvent("pointerup", { clientY: 300, bubbles: true }));
    expect(onOpenChange.mock.calls).toEqual([[false], [false], [false]]);
  });
});
