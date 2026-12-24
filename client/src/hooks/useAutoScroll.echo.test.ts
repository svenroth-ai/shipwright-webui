/*
 * useAutoScroll - the reader's upward move within the echo window of the hook's own scroll (FR-01.86).
 * The hook's own writes only move down, so text that streams in must not pull a slow scroll-up back.
 */
import { act, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAutoScroll } from "./useAutoScroll";

function container(scrollTop: number): HTMLDivElement {
  const outer = document.createElement("div");
  outer.appendChild(document.createElement("div"));
  document.body.appendChild(outer);
  Object.defineProperty(outer, "scrollHeight", { configurable: true, get: () => 1000 });
  Object.defineProperty(outer, "clientHeight", { configurable: true, get: () => 500 });
  outer.scrollTop = scrollTop;
  return outer;
}

/** A scroller as a browser keeps it: scrollTop is limited to scrollHeight - clientHeight. `size.h` is the content height. */
function limited(size: { h: number }, start: number): HTMLDivElement {
  const outer = document.createElement("div");
  outer.appendChild(document.createElement("div"));
  document.body.appendChild(outer);
  let top = start;
  Object.defineProperty(outer, "scrollHeight", { configurable: true, get: () => size.h });
  Object.defineProperty(outer, "clientHeight", { configurable: true, get: () => 500 });
  Object.defineProperty(outer, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = Math.max(0, Math.min(v, size.h - 500)); } });
  return outer;
}
let resized: () => void = () => undefined;
class FakeObserver {
  constructor(cb: () => void) { resized = cb; }
  observe(): void { /* driven by hand */ }
  disconnect(): void { /* nothing to release */ }
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useAutoScroll - an upward move right after our own scroll", () => {
  // @covers FR-01.86
  it("detaches, although the move falls into the echo window", () => {
    const el = container(480);
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement | null }).current = el;
    const { result } = renderHook(() => useAutoScroll(ref, "dep-0"));
    act(() => {
      result.current.scrollToBottom(); // our own write, as each streamed piece of text causes
      el.scrollTop = 440; // the reader moves up at once: distance 60, still inside the at-bottom band
      el.dispatchEvent(new Event("scroll"));
    });
    expect(result.current.isAtBottom).toBe(false);
  });

  // @covers FR-01.86
  it("still treats our own downward scroll as ours", () => {
    const el = container(300);
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement | null }).current = el;
    const { result } = renderHook(() => useAutoScroll(ref, "dep-0"));
    act(() => {
      result.current.scrollToBottom();
      el.scrollTop = 500;
      el.dispatchEvent(new Event("scroll"));
    });
    expect(result.current.isAtBottom).toBe(true);
  });

  // @covers FR-01.86
  it("does not read its own pin after growth as the reader moving up when more content arrives before the echo", () => {
    vi.stubGlobal("ResizeObserver", FakeObserver);
    const size = { h: 1000 };
    const el = limited(size, 500);
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement | null }).current = el;
    const { result } = renderHook(() => useAutoScroll(ref, "dep-0"));
    act(() => {
      size.h = 1100; resized(); // a line came back: pinned to 600, the end
      size.h = 1130; // the next flush adds 30 px before the scroll event of the pin is delivered
      el.dispatchEvent(new Event("scroll"));
    });
    expect(el.scrollTop).toBe(600);
    expect(result.current.isAtBottom).toBe(true);
  });

  // @covers FR-01.86
  it("does not read its own pin after a shrink as the reader moving up", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 0; });
    const size = { h: 1000 };
    const el = limited(size, 500);
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement | null }).current = el;
    const { result, rerender } = renderHook(({ dep }) => useAutoScroll(ref, dep), { initialProps: { dep: 0 } });
    act(() => { vi.advanceTimersByTime(100); });
    act(() => {
      size.h = 900; el.scrollTop = 500; // the content lost 100 px: the browser limits the offset to 400
    });
    rerender({ dep: 1 }); // new content: the hook pins to the (lower) end
    act(() => {
      size.h = 930; // and 30 px more arrive before the scroll event of that pin
      el.dispatchEvent(new Event("scroll"));
    });
    expect(result.current.isAtBottom).toBe(true);
  });
});
