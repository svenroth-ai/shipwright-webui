import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useRouteEnterMotion } from "./useRouteEnterMotion";

function mockMatchMedia(reduce: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

describe("useRouteEnterMotion", () => {
  let el: HTMLElement;
  let animate: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    animate = vi.fn(() => ({ cancel: vi.fn() }));
    el = document.createElement("div");
    (el as unknown as { animate: unknown }).animate = animate;
  });
  afterEach(() => vi.restoreAllMocks());

  function run(reduce: boolean, compact: boolean, from: string, to: string) {
    mockMatchMedia(reduce);
    const { rerender } = renderHook(({ p }) => useRouteEnterMotion(p, compact, () => el), { initialProps: { p: from } });
    expect(animate).not.toHaveBeenCalled(); // never on first render
    rerender({ p: to });
  }

  // @covers FR-01.64
  it("slides in when the phone goes into a task", () => {
    run(false, true, "/inbox", "/tasks/a");
    expect(animate).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.64
  it("does not animate under reduced motion", () => {
    run(true, true, "/inbox", "/tasks/a");
    expect(animate).not.toHaveBeenCalled();
  });

  // @covers FR-01.64
  it("does not animate off the phone or between tabs", () => {
    run(false, false, "/inbox", "/tasks/a");
    expect(animate).not.toHaveBeenCalled();
    animate.mockClear();
    run(false, true, "/inbox", "/triage");
    expect(animate).not.toHaveBeenCalled();
  });
});
