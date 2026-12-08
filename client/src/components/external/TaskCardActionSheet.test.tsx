import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installViewport } from "../../test/viewport";
import { TaskCardMenu } from "./TaskCardMenu";
import { TaskCardStateSubmenu } from "./TaskCardStateSubmenu";

vi.mock("../../hooks/useTaskStates", () => ({
  useTaskStates: () => ({ data: [{ id: "paused", label: "Paused", color: "amber" }] }),
}));
vi.mock("../../hooks/useExternalTasks", () => ({ useUpdateTask: () => ({ mutate: vi.fn() }) }));

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function setup(width: number) {
  restore = installViewport({ width, touch: width < 600 });
  const handlers = {
    onEdit: vi.fn(),
    onBacklog: vi.fn(),
    onReopen: vi.fn(),
    onClose: vi.fn(),
    onDelete: vi.fn(),
    onMoveColumn: vi.fn(),
  };
  const cardClick = vi.fn();
  render(
    <div onClick={cardClick}>
      <TaskCardMenu taskId="t1" canMoveToBacklog isDone={false} currentColumn="in_progress" {...handlers} />
    </div>,
  );
  return { handlers, cardClick };
}

// @covers FR-01.38
describe("task card actions on a phone", () => {
  it("open as a bottom sheet and never reach the card", async () => {
    const { handlers, cardClick } = setup(390);
    fireEvent.click(screen.getByTestId("task-card-menu-t1"));
    expect(screen.getByRole("dialog", { name: "Task actions" }).className).toContain("sw-sheet--bottom");
    expect(screen.getByTestId("task-card-delete-t1")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("task-card-movecol-trigger-t1"));
    expect(screen.getByRole("dialog", { name: "Move to" })).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-delete-t1")).toBeNull();
    expect(screen.getByTestId("task-card-movecol-in_progress-t1")).toBeDisabled();
    fireEvent.click(screen.getByTestId("task-card-movecol-done-t1"));
    await waitFor(() => expect(handlers.onMoveColumn).toHaveBeenCalledWith("done"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cardClick).not.toHaveBeenCalled();
  });

  it("name the task, start on the menu again after Cancel, and open the task states", () => {
    restore = installViewport({ width: 390, touch: true });
    const noop = () => {};
    render(
      <TaskCardMenu
        taskId="t1" title="Fix the login" canMoveToBacklog={false} isDone onEdit={noop} onBacklog={noop} onReopen={noop}
        onClose={noop} onDelete={noop} onMoveColumn={noop} stateSubmenu={<TaskCardStateSubmenu task={{ taskId: "t1" }} />}
      />,
    );
    fireEvent.click(screen.getByTestId("task-card-menu-t1"));
    expect(screen.getByRole("dialog", { name: "Fix the login" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("task-card-taskstate-trigger-t1"));
    expect(screen.getByRole("dialog", { name: "Task state" })).toBeInTheDocument();
    expect(screen.getByTestId("task-card-taskstate-none-t1").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("task-card-taskstate-paused-t1")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("task-card-action-cancel"));
    fireEvent.click(screen.getByTestId("task-card-menu-t1"));
    expect(screen.getByTestId("task-card-reopen-t1")).toBeInTheDocument();
  });

  it("do not reopen by themselves after the device is turned there and back", () => {
    restore = installViewport({ width: 390, touch: true });
    const noop = () => {};
    const menu = () => (
      <TaskCardMenu taskId="t1" canMoveToBacklog isDone={false} onEdit={noop} onBacklog={noop} onReopen={noop} onClose={noop} onDelete={noop} />
    );
    const view = render(menu());
    fireEvent.click(screen.getByTestId("task-card-menu-t1"));
    expect(screen.getByTestId("task-card-action-sheet")).toBeInTheDocument();
    restore();
    restore = installViewport({ width: 844, touch: true });
    view.rerender(menu());
    restore();
    restore = installViewport({ width: 390, touch: true });
    view.rerender(menu());
    expect(screen.queryByTestId("task-card-action-sheet")).toBeNull();
  });

  it("stay a dropdown menu on a desktop", () => {
    setup(1440);
    fireEvent.pointerDown(screen.getByTestId("task-card-menu-t1"), { button: 0, ctrlKey: false });
    expect(screen.queryByTestId("task-card-action-sheet")).toBeNull();
  });
});
