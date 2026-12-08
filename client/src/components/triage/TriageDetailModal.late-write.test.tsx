/** A write that answers late leaves the finding opened meanwhile alone (FR-01.38). */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { entry } from "../../test/triageFixtures";
import { TriageDetailModal } from "./TriageDetailModal";

const { dismissSpy } = vi.hoisted(() => ({ dismissSpy: vi.fn() }));
const idle = { mutateAsync: vi.fn(), isPending: false };
vi.mock("../../hooks/useTriage", () => ({
  useDismissTriageItem: () => ({ mutateAsync: dismissSpy, isPending: false }),
  useSnoozeTriageItem: () => idle,
  usePromoteTriageItem: () => idle,
  useAmendTriageItem: () => idle,
  useTriageDrift: () => ({ data: { available: false, behind: null } }),
  useTriageDisplayItem: (_projectId: string, item: unknown) => item,
}));
vi.mock("../../hooks/useProjectActions", () => ({
  useProjectActions: () => ({ data: undefined, isLoading: false }),
}));
vi.mock("../../hooks/useStartCampaign", () => ({ useStartCampaign: () => idle }));

// @covers FR-01.38
describe("TriageDetailModal, a write that answers late", () => {
  it("does not close the details once another finding replaced it", async () => {
    let answer: (v: { ok: true }) => void = () => undefined;
    dismissSpy.mockReturnValue(new Promise((done) => (answer = done)));
    const onOpenChange = vi.fn();
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <TriageDetailModal
          open
          onOpenChange={onOpenChange}
          projectId="p1"
          item={entry("p1", { id: "trg-late0001" }).item}
          onFixNow={vi.fn()}
          onNavigateToBoard={vi.fn()}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByTestId("triage-dismiss"));
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => answer({ ok: true }));
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
