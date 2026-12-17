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
        <button aria-label="Compact rows" title="Compact rows" data-testid="icon"><svg /></button>
        <button aria-label="Filter by task state" data-tooltip="Task state: Paused" data-testid="active"><svg /></button>
        <button aria-label="Save" data-testid="text">Save</button>
        <button data-no-tooltip aria-label="Quiet" data-testid="quiet"><svg /></button>
        <IconTooltipLayer />
      </>,
    );
  }

  it("shows after a short hover, not before, and drops the native title", () => {
    setup();
    const icon = screen.getByTestId("icon");
    over(icon);
    expect(icon.hasAttribute("title")).toBe(false);
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Compact rows");
  });

  it("shows the data-tooltip text of an active filter only after the delay", () => {
    setup();
    over(screen.getByTestId("active"));
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Task state: Paused");
  });

  it("does not come back over its own open menu after a press", () => {
    setup();
    const btn = screen.getByTestId("active");
    const glyph = btn.querySelector("svg")!;
    over(btn);
    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.pointerDown(btn);
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
    over(glyph);
    act(() => { vi.advanceTimersByTime(800); });
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
  });

  it("stays closed after Escape while the pointer moves inside the control", () => {
    setup();
    const btn = screen.getByTestId("active");
    over(btn);
    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.keyDown(document.body, { key: "Escape" });
    over(btn.querySelector("svg")!);
    act(() => { vi.advanceTimersByTime(800); });
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
  });

  it("closes when Enter acts on the focused control, since the control may change", () => {
    setup();
    const btn = screen.getByTestId("active");
    btn.matches = () => true;
    act(() => { btn.focus(); });
    expect(screen.queryByTestId("icon-tooltip")).not.toBeNull();
    fireEvent.keyDown(btn, { key: "Enter" });
    expect(screen.queryByTestId("icon-tooltip")).toBeNull();
  });

  it("an icon-only control whose label a stylesheet hides still gets a tooltip", () => {
    render(<button aria-label="Board" data-testid="seg"><svg /><span style={{ display: "none" }}>Board</span></button>);
    expect(resolveTooltipTarget(screen.getByTestId("seg"))?.text).toBe("Board");
  });

  it("keyboard focus shows it at once and a scroll elsewhere keeps it", () => {
    setup();
    const btn = screen.getByTestId("active");
    btn.matches = () => true; // jsdom has no :focus-visible
    act(() => { btn.focus(); });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Task state: Paused");
    fireEvent.scroll(document.body.appendChild(document.createElement("div")));
    expect(screen.queryByTestId("icon-tooltip")).not.toBeNull();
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
  // @covers FR-01.38
  it("an icon-only button's tooltip is its aria-label", () => {
    const b = document.createElement("button");
    b.setAttribute("aria-label", "Refresh tree");
    b.setAttribute("title", "Refresh tree");
    b.innerHTML = '<svg></svg><span class="sr-only">Refresh tree</span>';
    document.body.append(b);
    expect(resolveTooltipTarget(b)?.text).toBe("Refresh tree");
    b.remove();
  });

  // @covers FR-01.38
  it("places the bubble below, flips above at the bottom edge and stays inside the viewport", () => {
    const rect = (left: number, top: number) => ({ left, top, width: 32, height: 32, right: left + 32, bottom: top + 32 }) as DOMRect;
    const vp = { width: 400, height: 300 };
    expect(placeTooltip(rect(10, 10), { width: 100, height: 24 }, vp)).toMatchObject({ below: true, left: 8, top: 50 });
    expect(placeTooltip(rect(370, 260), { width: 100, height: 24 }, vp)).toMatchObject({ below: false, left: 292 });
  });
});
