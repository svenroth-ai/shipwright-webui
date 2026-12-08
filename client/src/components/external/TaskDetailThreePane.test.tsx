/* Three-pane structure, persistence, keyboard, and compact-mode regression tests. */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

import { TaskDetailThreePane } from "./TaskDetailThreePane";
import { installViewport } from "../../test/viewport";
import {
  STORAGE_KEYS,
  DEFAULT_LEFT,
  DEFAULT_RIGHT,
  STEP_PX,
} from "../../hooks/useThreePaneLayout";

beforeEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

function fireKey(el: Element, key: string) {
  act(() => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true });
    el.dispatchEvent(event);
  });
}

// @covers FR-01.38
describe("TaskDetailThreePane — structure + keyboard", () => {
  it("renders children in three slots with two splitters", () => {
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div data-testid="slot-left">left</div>}
        center={<div data-testid="slot-center">center</div>}
        right={<div data-testid="slot-right">right</div>}
      />,
    );
    expect(screen.getByTestId("slot-left")).toBeTruthy();
    expect(screen.getByTestId("slot-center")).toBeTruthy();
    expect(screen.getByTestId("slot-right")).toBeTruthy();
    expect(screen.getByTestId("splitter-left")).toBeTruthy();
    expect(screen.getByTestId("splitter-right")).toBeTruthy();
  });

  it("splitter handles have role=\"separator\" + aria-valuenow synced to hook", () => {
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    const left = screen.getByTestId("splitter-left");
    expect(left.getAttribute("role")).toBe("separator");
    expect(left.getAttribute("aria-valuenow")).toBe(String(DEFAULT_LEFT));
    const right = screen.getByTestId("splitter-right");
    expect(right.getAttribute("role")).toBe("separator");
    expect(right.getAttribute("aria-valuenow")).toBe(String(DEFAULT_RIGHT));
  });

  it("ArrowRight on left splitter nudges leftWidth +10 px", () => {
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    const left = screen.getByTestId("splitter-left");
    fireKey(left, "ArrowRight");
    expect(left.getAttribute("aria-valuenow")).toBe(String(DEFAULT_LEFT + STEP_PX));
  });

  it("ArrowLeft on left splitter nudges leftWidth -10 px", () => {
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    const left = screen.getByTestId("splitter-left");
    fireKey(left, "ArrowLeft");
    expect(left.getAttribute("aria-valuenow")).toBe(String(DEFAULT_LEFT - STEP_PX));
  });

  it("Enter on left splitter toggles collapsed state (persists immediately)", () => {
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    const left = screen.getByTestId("splitter-left");
    // The initial effect must not persist a collapsed state.
    expect(localStorage.getItem(STORAGE_KEYS.leftCollapsed) ?? "false").toBe("false");
    fireKey(left, "Enter");
    expect(localStorage.getItem(STORAGE_KEYS.leftCollapsed)).toBe("true");
    fireKey(left, "Enter");
    expect(localStorage.getItem(STORAGE_KEYS.leftCollapsed)).toBe("false");
  });

  it("ArrowLeft on right splitter grows rightWidth (+STEP_PX) — the right splitter's semantic is reversed vs. left", () => {
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    const right = screen.getByTestId("splitter-right");
    fireKey(right, "ArrowLeft");
    expect(right.getAttribute("aria-valuenow")).toBe(String(DEFAULT_RIGHT + STEP_PX));
  });

  it("Enter on right splitter toggles rightCollapsed", () => {
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    const right = screen.getByTestId("splitter-right");
    fireKey(right, "Enter");
    expect(localStorage.getItem(STORAGE_KEYS.rightCollapsed)).toBe("true");
  });
});

// @covers FR-01.38
describe("TaskDetailThreePane — collapsed rendering", () => {
  it("collapsed-left sets data-collapsed on the left pane", () => {
    localStorage.setItem(STORAGE_KEYS.leftCollapsed, "true");
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    expect(screen.getByTestId("pane-left").getAttribute("data-collapsed")).toBe("true");
  });

  it("collapsed-right sets data-collapsed on the right pane", () => {
    localStorage.setItem(STORAGE_KEYS.rightCollapsed, "true");
    render(
      <TaskDetailThreePane
        containerWidth={1200}
        left={<div />}
        center={<div />}
        right={<div />}
      />,
    );
    expect(screen.getByTestId("pane-right").getAttribute("data-collapsed")).toBe("true");
  });
});

// @covers FR-01.38
describe("TaskDetailThreePane — phone", () => {
  let restore = () => {};
  afterEach(() => restore());

  const slots = {
    containerWidth: 390,
    left: <button data-testid="slot-left">Left control</button>,
    center: <button data-testid="slot-center">Terminal control</button>,
    right: <button data-testid="slot-right">Viewer control</button>,
  };

  it("keeps all three children mounted and exposes only the pane on screen", () => {
    restore = installViewport({ width: 390, touch: true });
    const view = render(<TaskDetailThreePane {...slots} activePane="right" />);
    expect(screen.getByTestId("splitter-left").className).toContain("hidden");
    expect(screen.getByTestId("splitter-right").className).toContain("hidden");
    expect(screen.getByTestId("pane-right")).not.toHaveAttribute("inert");
    expect(screen.getByTestId("pane-center")).toHaveAttribute("inert");
    expect(screen.getByTestId("pane-center")).toHaveAttribute("aria-hidden", "true");
    const terminal = screen.getByTestId("slot-center");

    view.rerender(<TaskDetailThreePane {...slots} activePane="left" />);
    expect(screen.getByTestId("pane-left")).not.toHaveAttribute("inert");
    expect(screen.getByTestId("slot-center")).toBe(terminal);

    view.rerender(<TaskDetailThreePane {...slots} />);
    expect(screen.getByTestId("pane-center")).not.toHaveAttribute("inert");
    expect(screen.getByTestId("pane-right")).toHaveAttribute("inert");
    expect(screen.getByTestId("slot-center")).toBe(terminal);
  });

  it("desktop keeps the handles and marks nothing inert", () => {
    restore = installViewport({ width: 1440 });
    render(<TaskDetailThreePane {...slots} containerWidth={1280} />);
    expect(screen.getByTestId("splitter-left").className).not.toContain("hidden");
    expect(screen.getByTestId("pane-center")).not.toHaveAttribute("inert");
  });
});
