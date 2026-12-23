import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";

import { DecisionEntryRow } from "./DecisionEntryRow";

afterEach(cleanup);

const NONCE = "3f9a1c0e5b7d42a8916c0d2e4f6a8b1c";
const TS = "2026-11-20T09:15:00.000Z";
const fenced = (line: string) => ({
  timestamp: TS,
  leadId: "acme-lead",
  block:
    `<!-- decisionKey: k1 -->\n## Proposed ${TS} — k1\n\n⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n[FENCED DATA — origin: acme-lead beat b1, x]\n${line}\n⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n\n- **Lead:** acme-lead\n- **Evidence:** card 1\n`,
  body: "",
  evidence: "card 1",
});
const ONE = fenced("Version one.");
const TWO = fenced("Version two.");
const ROW = `${TS}|acme-lead|0`;
function fixture() {
  const client = new QueryClient();
  const approve = vi.fn();
  const ui = (entry: ReturnType<typeof fenced> | null) => (
    <QueryClientProvider client={client}>
      <ul>{entry && <DecisionEntryRow rowKey={ROW} entry={entry} status={{ kind: "idle" }} onCountersign={approve} onReject={vi.fn()} isRepeat={false} />}</ul>
    </QueryClientProvider>
  );
  return { approve, ui };
}

const button = (name: string) => screen.getByRole("button", { name, exact: true });
const edit = () => screen.getByTestId(`org-decisions-proposed-edit-${ROW}`);
const approve = () => screen.getByTestId(`org-decisions-proposed-countersign-${ROW}`);
const wording = () => screen.getByLabelText("Line for the decisions log");
const enter = (value: string) => fireEvent.change(wording(), { target: { value } });

describe("proposal wording", () => {
  // @covers FR-01.71
  it("keeps a draft unsubmitted and uses only its displayed wording after reopening", () => {
    const f = fixture();
    const { rerender } = render(f.ui(ONE));
    fireEvent.click(edit());
    enter("My wording.");
    rerender(f.ui(null));
    rerender(f.ui(ONE));
    expect(approve()).toBeDisabled();
    expect(edit()).toHaveTextContent("Resume editing");
    fireEvent.click(edit());
    expect(wording()).toHaveValue("My wording.");
    fireEvent.click(button("Save draft"));
    expect(f.approve).not.toHaveBeenCalled();
    rerender(f.ui(null));
    rerender(f.ui(ONE));
    expect(screen.getByText("My wording.")).toBeVisible();
    fireEvent.click(approve());
    expect(f.approve).toHaveBeenCalledOnce();
    expect(f.approve).toHaveBeenCalledWith("My wording.", undefined);
  });

  // @covers FR-01.71
  it("preserves an earlier draft under a changed proposal and allows no accidental approval", () => {
    const f = fixture();
    const { rerender } = render(f.ui(ONE));
    fireEvent.click(edit());
    enter("My wording.");
    fireEvent.click(button("Save draft"));
    rerender(f.ui(TWO));
    expect(approve()).toBeDisabled();
    expect(screen.getByText("Version two.")).toBeVisible();
    rerender(f.ui(null));
    rerender(f.ui(TWO));
    fireEvent.click(screen.getByText("View draft for the earlier version"));
    expect(screen.getByText("My wording.")).toBeVisible();
    fireEvent.click(button("Discard earlier draft"));
    expect(approve()).toBeDisabled();
    fireEvent.click(button("I have read the new version"));
    expect(approve()).toBeEnabled();
    expect(f.approve).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("cancels only unsaved changes and explicitly submits the visible replacement", () => {
    const f = fixture();
    render(f.ui(ONE));
    fireEvent.click(edit());
    enter("Saved wording.");
    fireEvent.click(button("Save draft"));
    fireEvent.click(edit());
    enter("First revision.");
    fireEvent.click(button("Cancel"));
    expect(screen.getByText("Saved wording.")).toBeVisible();
    expect(f.approve).not.toHaveBeenCalled();
    fireEvent.click(edit());
    enter("Final revision.");
    fireEvent.click(button("Save and approve"));
    expect(f.approve).toHaveBeenCalledWith("Final revision.", undefined);
  });
});
