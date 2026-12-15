import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { swipeAxis, swipeResult, useSwipe, SWIPE_MIN_PX } from "./useSwipe";

function Area(props: Parameters<typeof useSwipe>[0] & { onClick?: () => void }) {
  const { handlers, style } = useSwipe(props);
  return (
    <div data-testid="area" style={style} {...handlers}>
      <button type="button" onClick={props.onClick}>inside</button>
    </div>
  );
}

/** jsdom has no PointerEvent: build one that carries what the hook reads. */
function pointer(type: string, el: Element, x: number, y: number, pointerType = "touch", pointerId = 1) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: pointerId } });
  fireEvent(el, event);
}

function drag(dx: number, dy: number, pointerType = "touch") {
  const el = screen.getByText("inside");
  pointer("pointerdown", el, 200, 200, pointerType);
  pointer("pointermove", el, 200 + dx / 2, 200 + dy / 2, pointerType);
  pointer("pointermove", el, 200 + dx, 200 + dy, pointerType);
  pointer("pointerup", el, 200 + dx, 200 + dy, pointerType);
}

// @covers FR-01.38
describe("swipe geometry", () => {
  it("locks the axis only after a clear movement", () => {
    expect(swipeAxis(4, 4)).toBeNull();
    expect(swipeAxis(30, 5)).toBe("x");
    expect(swipeAxis(5, 30)).toBe("y");
    // a diagonal drag belongs to the scroller
    expect(swipeAxis(30, 28)).toBe("y");
  });

  it("needs the minimum travel", () => {
    expect(swipeResult(SWIPE_MIN_PX - 1)).toBeNull();
    expect(swipeResult(-SWIPE_MIN_PX)).toBe("left");
    expect(swipeResult(SWIPE_MIN_PX)).toBe("right");
  });
});

// @covers FR-01.38
describe("useSwipe", () => {
  it("reports a sideways touch swipe with its direction", () => {
    const onSwipe = vi.fn();
    render(<Area onSwipe={onSwipe} />);
    drag(-120, 6);
    drag(120, 6);
    expect(onSwipe.mock.calls).toEqual([["left"], ["right"]]);
  });

  it("ignores a vertical drag, a mouse and a too short swipe", () => {
    const onSwipe = vi.fn();
    render(<Area onSwipe={onSwipe} />);
    drag(-80, 200);
    drag(-120, 0, "mouse");
    drag(-30, 0);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("swallows the click that follows a drag, and only that one", () => {
    const onClick = vi.fn();
    render(<Area onClick={onClick} />);
    drag(-30, 0);
    const el = screen.getByText("inside");
    fireEvent.click(el, { detail: 0 }); // Keyboard or assistive technology activation.
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.click(el, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.click(el, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("clears a cancelled horizontal gesture without swallowing the next activation", () => {
    const onClick = vi.fn();
    const onDrag = vi.fn();
    const onSwipe = vi.fn();
    render(<Area onClick={onClick} onDrag={onDrag} onSwipe={onSwipe} />);
    const el = screen.getByText("inside");
    pointer("pointerdown", el, 200, 200);
    pointer("pointermove", el, 100, 200);
    pointer("pointercancel", el, 100, 200);
    fireEvent.click(el, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSwipe).not.toHaveBeenCalled();
    expect(onDrag.mock.calls).toEqual([[-100], [0]]);
  });

  it("reports the live travel for reveal actions and resets it at the end", () => {
    const onDrag = vi.fn();
    render(<Area onDrag={onDrag} />);
    drag(-100, 0);
    expect(onDrag.mock.calls).toEqual([[-50], [-100], [0]]);
  });

  it("leaves a touch at the screen edge to the system", () => {
    const onSwipe = vi.fn();
    render(<Area onSwipe={onSwipe} />);
    const el = screen.getByText("inside");
    pointer("pointerdown", el, 5, 200);
    pointer("pointermove", el, 150, 200);
    pointer("pointerup", el, 150, 200);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("leaves a touch inside a sideways scroller to that scroller", () => {
    const onSwipe = vi.fn();
    render(<Area onSwipe={onSwipe} />);
    const el = screen.getByText("inside");
    el.style.overflowX = "auto";
    Object.defineProperties(el, { scrollWidth: { value: 500 }, clientWidth: { value: 100 } });
    drag(-120, 0);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("gives up the gesture when a second finger lands", () => {
    const onSwipe = vi.fn();
    render(<Area onSwipe={onSwipe} />);
    const el = screen.getByText("inside");
    pointer("pointerdown", el, 200, 200, "touch", 1);
    pointer("pointerdown", el, 100, 100, "touch", 2);
    pointer("pointermove", el, 40, 200, "touch", 1);
    pointer("pointerup", el, 40, 200, "touch", 1);
    expect(onSwipe).not.toHaveBeenCalled();
  });
});
