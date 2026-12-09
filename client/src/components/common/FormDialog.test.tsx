/*
 * A form sheet keeps its shape and its input however the phone is turned, and a
 * drag on its head does not throw the input away.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FormDialog } from "./FormDialog";

let width = "compact";
let input = "mouse";
vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => width, useInputMode: () => input }));

const onOpenChange = vi.fn();
const form = () => (
  <FormDialog open onOpenChange={onOpenChange} testId="form" title="Edit task" subtitle="s" className="desktop" header={null}>
    <form>
      <input aria-label="Title" defaultValue="" />
    </form>
  </FormDialog>
);

// @covers FR-01.38
describe("FormDialog on a phone", () => {
  it("stays the bottom sheet with the typed text when the phone is turned", () => {
    width = "compact";
    const view = render(form());
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "half typed" } });
    for (const next of ["medium", "compact"]) {
      width = next;
      view.rerender(form());
      expect(screen.getByTestId("form").className).toContain("sw-sheet--bottom");
      expect(screen.getByLabelText("Title")).toHaveValue("half typed");
    }
  });

  it("draws the grab handle but is not closed by a drag on its head", () => {
    width = "compact";
    onOpenChange.mockClear();
    render(form());
    const head = screen.getByTestId("sheet-drag-handle");
    fireEvent.pointerDown(head, { clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(head, { clientY: 600, pointerId: 1 });
    fireEvent.pointerUp(head, { clientY: 600, pointerId: 1 });
    expect(onOpenChange).not.toHaveBeenCalled();
    // the handle is part of the sheet's look (FR-01.38); typed input must survive a drag
    expect(document.querySelector(".sw-sheet-grab")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

// @covers FR-01.38
describe("FormDialog description", () => {
  const dialog = (describedBy?: string | null) => (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      testId="form"
      title="Edit task"
      subtitle="s"
      className="desktop"
      describedBy={describedBy}
      header={
        <>
          <Dialog.Title>Edit task</Dialog.Title>
          <Dialog.Description>What this does</Dialog.Description>
        </>
      }
    >
      <form>
        <p id="warning">Tasks are removed too.</p>
      </form>
    </FormDialog>
  );

  it("keeps the header's description linked when no id is given", () => {
    width = "expanded";
    render(dialog());
    expect(screen.getByTestId("form")).toHaveAccessibleDescription("What this does");
  });

  it("reads out the named element, on a phone sheet too", () => {
    for (const next of ["expanded", "compact"]) {
      width = next;
      const view = render(dialog("warning"));
      expect(screen.getByTestId("form")).toHaveAccessibleDescription("Tasks are removed too.");
      view.unmount();
    }
  });
});

// @covers FR-01.38
describe("FormDialog on a tablet", () => {
  it("is the centred dialog, also by touch", () => {
    width = "medium";
    input = "touch";
    render(
      <FormDialog open onOpenChange={onOpenChange} testId="form" title="t" subtitle="s" className="desktop" header={null}>
        <form />
      </FormDialog>,
    );
    expect(screen.getByTestId("form").className).toContain("desktop");
  });
});

// @covers FR-01.38
describe("FormDialog without its own header", () => {
  it("shows the title, the subtitle and a close button on a tablet", () => {
    width = "medium";
    onOpenChange.mockClear();
    render(
      <FormDialog open onOpenChange={onOpenChange} testId="form" title="Decline" subtitle="Nothing is sent yet." className="desktop">
        <form />
      </FormDialog>,
    );
    expect(screen.getByRole("dialog", { name: "Decline" })).toHaveAccessibleDescription("Nothing is sent yet.");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
