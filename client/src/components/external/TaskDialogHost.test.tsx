/*
 * The board's task dialogs belong to the page: they outlive the card or the
 * whole board body that asked for them.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TaskDialogHost } from "./TaskDialogHost";
import { useTaskDialogs } from "./taskDialogContext";
import type { ExternalTask } from "../../lib/externalApi";

vi.mock("./EditTaskModal", () => ({
  EditTaskModal: ({ open, task, deleted }: { open: boolean; task: ExternalTask; deleted?: boolean }) =>
    open ? <input aria-label={`edit ${task.title}`} data-deleted={String(Boolean(deleted))} defaultValue="" /> : null,
}));

const TASK = { taskId: "t1", title: "Report", state: "active" } as unknown as ExternalTask;
const run = vi.fn();

function Card() {
  const host = useTaskDialogs()!;
  return (
    <>
      <button type="button" onClick={() => host.edit(TASK)}>edit</button>
      <button type="button" onClick={() => host.confirmDelete(TASK, run)}>delete</button>
      <button type="button" onClick={() => host.confirmEndSession("Report", run)}>done</button>
    </>
  );
}

const page = (tasks: ExternalTask[], body: "phone" | "wide" | "none") => (
  <TaskDialogHost tasks={tasks}>
    {body === "phone" ? <section><Card /></section> : body === "wide" ? <div><Card /></div> : null}
  </TaskDialogHost>
);

// @covers FR-01.38
describe("TaskDialogHost", () => {
  it("keeps the edit dialog and its text while the board body is swapped, showing the task as it is now", () => {
    const view = render(page([TASK], "phone"));
    fireEvent.click(screen.getByText("edit"));
    fireEvent.change(screen.getByLabelText("edit Report"), { target: { value: "typed" } });
    view.rerender(page([{ ...TASK, title: "Report v2" }], "wide"));
    expect(screen.getByLabelText("edit Report v2")).toHaveValue("typed");
    expect(screen.getByLabelText("edit Report v2")).toHaveAttribute("data-deleted", "false");
    view.rerender(page([], "none"));
    expect(screen.getByLabelText("edit Report")).toHaveValue("typed");
    // gone from the list: the dialog is told so
    expect(screen.getByLabelText("edit Report")).toHaveAttribute("data-deleted", "true");
  });

  it.each([
    ["delete", "confirm-delete-dialog", "confirm-delete-confirm"],
    ["done", "confirm-end-session-dialog", "confirm-end-session-confirm"],
  ])("keeps the %s question when the card is gone, and runs it on confirm", (ask, dialog, confirm) => {
    run.mockClear();
    const view = render(page([TASK], "phone"));
    fireEvent.click(screen.getByText(ask));
    view.rerender(page([TASK], "none"));
    expect(screen.getByTestId(dialog)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(confirm));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(dialog)).toBeNull();
  });
});
