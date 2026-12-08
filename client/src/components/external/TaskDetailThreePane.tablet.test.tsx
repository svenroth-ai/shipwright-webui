/*
 * Tablet columns (FR-01.38, mobile-app unit 3): 220px files | terminal | 280px
 * right card. Without 480px for the terminal the files move into the right card.
 * The card starts open; hiding it is transient, never written to the persisted
 * desktop preference. (An upright tablet gets the phone layout instead.)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { TaskDetailThreePane } from "./TaskDetailThreePane";
import { ViewerToggle } from "./ViewerToggle";
import { useFocusMode } from "./focus-mode-context";
import { STORAGE_KEYS } from "../../hooks/useThreePaneLayout";
import { installViewport } from "../../test/viewport";

let restore = () => {};

function Probe() {
  return <span data-testid="files-in-right">{String(useFocusMode().filesInRight)}</span>;
}

function shell(containerWidth: number, viewerRequestKey = 0) {
  return (
    <TaskDetailThreePane
      containerWidth={containerWidth}
      viewerRequestKey={viewerRequestKey}
      left={<div />}
      center={<><ViewerToggle /><Probe /></>}
      right={<div />}
    />
  );
}
const collapsed = (pane: string) => screen.getByTestId(pane).getAttribute("data-collapsed") === "true";

beforeEach(() => localStorage.clear());
afterEach(() => restore());

// @covers FR-01.38
describe("tablet columns", () => {
  it("the right card hides and returns by its button, and a file reopens it", () => {
    restore = installViewport({ width: 1024, touch: true });
    const { rerender } = render(shell(900));
    fireEvent.click(screen.getByTestId("viewer-toggle"));
    expect(collapsed("pane-right")).toBe(true);
    expect(screen.getByTestId("splitter-right").className).toContain("hidden");
    act(() => {
      rerender(shell(900, 1));
    });
    expect(collapsed("pane-right")).toBe(false);
    expect(screen.getByTestId("viewer-toggle")).toHaveAttribute("aria-pressed", "true");
  });

  it("room for the right card but not for a file column: open, files inside it", () => {
    restore = installViewport({ width: 1024, touch: true });
    render(shell(900));
    expect(screen.getByTestId("files-in-right")).toHaveTextContent("true");
    expect(collapsed("pane-right")).toBe(false);
  });

  it("room for all three columns", () => {
    restore = installViewport({ width: 1180, touch: true });
    render(shell(1050));
    expect(screen.getByTestId("files-in-right")).toHaveTextContent("false");
    expect(collapsed("pane-right")).toBe(false);
    expect(screen.getByTestId("splitter-left").className).not.toContain("hidden");
  });

  it("a new column plan starts with the right card open again (rotation)", () => {
    restore = installViewport({ width: 1180, touch: true });
    const { rerender } = render(shell(1050));
    fireEvent.click(screen.getByTestId("viewer-toggle"));
    expect(collapsed("pane-right")).toBe(true);
    act(() => {
      rerender(shell(900));
    });
    expect(collapsed("pane-right")).toBe(false);
  });

  it("never writes the persisted desktop preference, also not from the splitter keys", () => {
    restore = installViewport({ width: 1180, touch: true });
    render(shell(1050));
    const before = localStorage.getItem(STORAGE_KEYS.leftWidth);
    fireEvent.keyDown(screen.getByTestId("splitter-left"), { key: "ArrowRight" });
    fireEvent.keyDown(screen.getByTestId("splitter-right"), { key: "End" });
    fireEvent.click(screen.getByTestId("viewer-toggle"));
    expect(localStorage.getItem(STORAGE_KEYS.leftWidth)).toBe(before);
    expect(localStorage.getItem(STORAGE_KEYS.rightCollapsed)).toBe("false");
  });

  it("ignores a desktop 'files collapsed' choice and cannot be dragged", () => {
    localStorage.setItem(STORAGE_KEYS.leftCollapsed, "true");
    restore = installViewport({ width: 1180, touch: true });
    render(shell(1050));
    expect(collapsed("pane-left")).toBe(false);
    expect(screen.getByTestId("splitter-left")).toHaveAttribute("data-panel-resize-handle-enabled", "false");
    expect(screen.getByTestId("splitter-right")).toHaveAttribute("data-panel-resize-handle-enabled", "false");
  });

  it("the fixed left splitter is out of the tab order, the right one stays reachable", () => {
    restore = installViewport({ width: 1180, touch: true });
    render(shell(1050));
    expect(screen.getByTestId("splitter-left")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByTestId("splitter-right")).toHaveAttribute("tabindex", "0");
  });

  it("measures again when a hidden row is shown", () => {
    restore = installViewport({ width: 1024, touch: true });
    let width = 0;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width }) as DOMRect);
    const row = (visible: boolean) => (
      <TaskDetailThreePane visible={visible} left={<div />} center={<Probe />} right={<div />} />
    );
    const { rerender } = render(row(false));
    width = 900;
    rerender(row(true));
    expect(screen.getByTestId("files-in-right")).toHaveTextContent("true");
    rect.mockRestore();
  });

  it("desktop with a mouse: viewer stays open and there is no viewer button", () => {
    restore = installViewport({ width: 1440 });
    render(shell(1200));
    expect(collapsed("pane-right")).toBe(false);
    expect(screen.queryByTestId("viewer-toggle")).toBeNull();
  });
});
