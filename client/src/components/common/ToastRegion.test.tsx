import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastRegion } from "./ToastRegion";
import { dismissToast, getToasts, showNotice, showUndoToast, UNDO_TOAST_MS } from "../../lib/undoToast";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  act(() => {
    for (const t of getToasts()) dismissToast(t.id);
  });
  vi.useRealTimers();
});

// @covers FR-01.38
describe("undo toast", () => {
  it("runs the undo once and goes away", () => {
    const onUndo = vi.fn();
    render(<ToastRegion />);
    act(() => {
      showUndoToast({ message: "Moved to Done", onUndo });
    });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("undo-toast")).toBeNull();
  });

  it("disappears by itself, but waits while the pointer is on it", () => {
    render(<ToastRegion />);
    act(() => {
      showUndoToast({ message: "Moved", onUndo: () => {} });
    });
    fireEvent.pointerEnter(screen.getByTestId("undo-toast"));
    act(() => {
      vi.advanceTimersByTime(UNDO_TOAST_MS * 2);
    });
    expect(screen.getByTestId("undo-toast")).toBeInTheDocument();
    fireEvent.pointerLeave(screen.getByTestId("undo-toast"));
    act(() => {
      vi.advanceTimersByTime(UNDO_TOAST_MS);
    });
    expect(screen.queryByTestId("undo-toast")).toBeNull();
  });

  it("keeps at most three", () => {
    for (let i = 0; i < 5; i++) showUndoToast({ message: String(i), onUndo: () => {} });
    expect(getToasts().map((t) => t.message)).toEqual(["2", "3", "4"]);
  });
});

// @covers FR-01.38
describe("notice with an action", () => {
  it("shows its own button, runs it once and goes away; it is not an Undo", () => {
    const run = vi.fn();
    render(<ToastRegion />);
    act(() => {
      showNotice("A new version of the app is ready.", { action: { label: "Reload", run } });
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("undo-toast")).toBeNull();
  });
});
