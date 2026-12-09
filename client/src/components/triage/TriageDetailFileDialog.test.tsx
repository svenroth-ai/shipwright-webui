/** Closing the details while a file is open hands the focus back to the row (FR-01.38). */
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TriageDetailFileDialog } from "./TriageDetailFileDialog";

vi.mock("./TriageFilePanel", () => ({ TriageFilePanel: () => <div /> }));

// @covers FR-01.38
describe("TriageDetailFileDialog", () => {
  it("focuses the row title once the dialog is gone", async () => {
    const dialog = (open: boolean) => (
      <>
        <div data-row="p1">
          <button data-testid="triage-item-a-title">row</button>
        </div>
        {open && (
          <TriageDetailFileDialog
            projectId="p1"
            path="a.md"
            title="A"
            returnFocus="triage-item-a-title"
            returnWithin='[data-row="p1"]'
            onOpenChange={vi.fn()}
            onCloseFile={vi.fn()}
          >
            body
          </TriageDetailFileDialog>
        )}
      </>
    );
    const view = render(dialog(true));
    view.rerender(dialog(false));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("triage-item-a-title")));
  });
});
