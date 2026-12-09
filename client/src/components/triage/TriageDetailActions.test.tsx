/**
 * The button bar of an entry's details (FR-01.38): a phone lists everything but
 * Fix now under More; a touch tablet opens Snooze as its own form.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { TriageDetailActions } from "./TriageDetailActions";

const device = vi.hoisted(() => ({ width: "compact" }));
vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => device.width, useInputMode: () => "touch" }));

function mount() {
  const calls = { onFixNow: vi.fn(), onDismiss: vi.fn(), onPromote: vi.fn(), onEdit: vi.fn(), onSnoozed: vi.fn(), onForm: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TriageDetailActions
        projectId="p1"
        itemId="trg-a1"
        reason=""
        fixNowSecondary={false}
        fixNowLoading={false}
        dismissing={false}
        writeDisabled={false}
        writeDisabledReason=""
        {...calls}
      />
    </QueryClientProvider>,
  );
  return calls;
}

const fromMore = (testId: string) => {
  fireEvent.click(screen.getByTestId("triage-more"));
  fireEvent.click(screen.getByTestId(testId));
};

// @covers FR-01.38
describe("TriageDetailActions", () => {
  it("lists the rest under More on a phone", () => {
    device.width = "compact";
    const calls = mount();
    fromMore("triage-promote");
    fromMore("triage-snooze");
    fromMore("triage-dismiss");
    fromMore("triage-edit-toggle");
    expect(calls.onPromote).toHaveBeenCalled();
    expect(calls.onForm.mock.calls).toEqual([["snooze"], ["dismiss"]]);
    expect(calls.onEdit).toHaveBeenCalled();
    expect(calls.onDismiss).not.toHaveBeenCalled();
    expect(screen.queryByTestId("triage-more-sheet")).toBeNull();
  });

  it("opens Snooze as a form at its button on a touch tablet", () => {
    device.width = "expanded";
    const calls = mount();
    const snooze = screen.getByTestId("triage-snooze");
    fireEvent.click(snooze);
    expect(calls.onForm).toHaveBeenCalledWith("snooze", snooze);
  });

  it("asks through the Dismiss form on a touch tablet: one tap never dismisses", () => {
    device.width = "expanded";
    const calls = mount();
    const dismiss = screen.getByTestId("triage-dismiss");
    fireEvent.click(dismiss);
    expect(calls.onForm).toHaveBeenCalledWith("dismiss", dismiss);
    expect(calls.onDismiss).not.toHaveBeenCalled();
  });
});
