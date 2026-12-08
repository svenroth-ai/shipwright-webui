import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { useDialogHandoff } from "./useDialogHandoff";

// @covers FR-01.38
describe("useDialogHandoff", () => {
  it("opens only after the menu has closed and handled its own focus", async () => {
    const open = vi.fn();
    const { result } = renderHook(() => useDialogHandoff());
    result.current.later(open);
    expect(open).not.toHaveBeenCalled();
    result.current.onCloseAutoFocus();
    expect(open).not.toHaveBeenCalled(); // the menu focuses its button first
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a menu closed without a choice, and never opens twice", async () => {
    const open = vi.fn();
    const { result } = renderHook(() => useDialogHandoff());
    result.current.onCloseAutoFocus();
    result.current.later(open);
    result.current.onCloseAutoFocus();
    result.current.onCloseAutoFocus();
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("opens nothing once its menu is gone", () => {
    vi.useFakeTimers();
    const open = vi.fn();
    const { result, unmount } = renderHook(() => useDialogHandoff());
    result.current.later(open);
    unmount();
    vi.advanceTimersByTime(500);
    expect(open).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("still opens, once, when the menu never reports that it closed", () => {
    vi.useFakeTimers();
    const open = vi.fn();
    const { result } = renderHook(() => useDialogHandoff());
    result.current.later(open);
    vi.advanceTimersByTime(500);
    result.current.onCloseAutoFocus();
    expect(open).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
