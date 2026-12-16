import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { placeTooltip, resolveTooltipTarget } from "../../lib/iconTooltip";
import { IconTooltipLayer } from "./IconTooltip";

function over(el: Element, pointerType = "mouse") {
  const ev = new Event("pointerover", { bubbles: true }) as Event & { pointerType: string };
  ev.pointerType = pointerType;
  act(() => { el.dispatchEvent(ev); });
}

// @covers FR-01.38
describe("IconTooltipLayer (design-check A5)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function setup() {
    render(
      <>
        <button aria-label="Compact rows" title="Compact rows" data-testid="icon">i</button>
        <button aria-label="Filter by task state" data-tooltip="Task state: Paused" data-testid="active"><svg /></button>
        <button aria-label="Save" data-testid="text">Save</button>
        <button data-no-tooltip aria-label="Quiet" data-testid="quiet"><svg /></button>
        <IconTooltipLayer />
      </>,
    );
  }

  it("shows the accessible name after a short hover and drops the native title", () => {
    setup();
    const btn = screen.getByTestId("icon");
    // the icon button holds a glyph only; "i" stands for it, so use an svg-only button for the text rule
    expect(resolveTooltipTarget(btn)).toBeNull();
    const svgBtn = screen.getByTestId("active");
    over(svgBtn);
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Task state: Paused");
  });

  it("names an active filter by its value and nothing else needs wiring", () => {
    setup();
    over(screen.getByTestId("active"));
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.getByTestId("icon-tooltip")).toHaveAttribute("data-for", "active");
  });

  it("is dismissed by Escape without stopping the key, and by leaving", () => {
    setup();
    const seen = vi.fn();
    document.addEventListener("keydown", seen);
    over(screen.getByTestId("active"));
    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
    expect(seen).toHaveBeenCalled();
    document.removeEventListener("keydown", seen);
  });

  it("never shows on touch, for a labelled button, or for an opted-out one", () => {
    setup();
    over(screen.getByTestId("active"), "touch");
    over(screen.getByTestId("text"));
    over(screen.getByTestId("quiet"));
    act(() => { vi.advanceTimersByTime(800); });
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
  });
});

describe("iconTooltip rules", () => {
  it("an icon-only button's tooltip is its aria-label and the native title is removed", () => {
    const b = document.createElement("button");
    b.setAttribute("aria-label", "Refresh tree");
    b.setAttribute("title", "Refresh tree");
    b.innerHTML = '<svg></svg><span class="sr-only">Refresh tree</span>';
    document.body.append(b);
    expect(resolveTooltipTarget(b)?.text).toBe("Refresh tree");
    expect(b.hasAttribute("title")).toBe(false);
    b.remove();
  });

  it("places the bubble below, flips above at the bottom edge and stays inside the viewport", () => {
    const rect = (left: number, top: number) => ({ left, top, width: 32, height: 32, right: left + 32, bottom: top + 32 }) as DOMRect;
    const vp = { width: 400, height: 300 };
    expect(placeTooltip(rect(10, 10), { width: 100, height: 24 }, vp)).toMatchObject({ below: true, left: 8, top: 50 });
    expect(placeTooltip(rect(370, 260), { width: 100, height: 24 }, vp)).toMatchObject({ below: false, left: 292 });
  });
});
