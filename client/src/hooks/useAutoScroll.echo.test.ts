/*
 * useAutoScroll - the reader's upward move within the echo window of the hook's own scroll (FR-01.86).
 * The hook's own writes only move down, so text that streams in must not pull a slow scroll-up back.
 */
import { act, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";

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

afterEach(() => { document.body.innerHTML = ""; });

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
});
