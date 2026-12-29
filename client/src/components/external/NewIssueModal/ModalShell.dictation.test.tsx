import { it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ModalShell } from "./ModalShell";
import { useTaskDictationPending } from "./TaskDictationPending";
import { PALETTE } from "./palette";
import type { ActionDefinition } from "../../../lib/externalApi";

const TASK_ACTION: ActionDefinition = { id:"new-task", label:"New task", kind:"external_launch" };

// @covers FR-01.38
it("blocks both submit paths while field dictation is pending but permits closing",()=>{
  const submit=vi.fn(), close=vi.fn();
  function Field() {
    const pending=useTaskDictationPending();
    return <><button type="button" onClick={()=>pending(true)}>Record</button><button type="button" onClick={()=>pending(false)}>Discard</button></>;
  }
  render(<ModalShell open onOpenChange={close} mode="new-task" action={TASK_ACTION} palette={PALETTE["new-task"]} canSubmit submitting={false} error={null} onSubmit={submit}><Field/></ModalShell>);
  fireEvent.click(screen.getByText("Record"));
  expect(screen.getByTestId("new-issue-save-btn")).toBeDisabled();
  expect(screen.getByTestId("new-issue-launch-btn")).toBeDisabled();
  fireEvent.submit(screen.getByTestId("new-issue-modal-form"));
  fireEvent.click(screen.getByTestId("new-issue-save-btn"));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("new-issue-modal-close"));
  expect(close).toHaveBeenCalledWith(false);
  fireEvent.click(screen.getByText("Discard"));
  expect(screen.getByTestId("new-issue-launch-btn")).toBeEnabled();
  fireEvent.submit(screen.getByTestId("new-issue-modal-form"));
  expect(submit).toHaveBeenCalledTimes(1);
});
