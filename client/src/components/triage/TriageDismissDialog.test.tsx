/**
 * The Dismiss form of a phone or tablet (FR-01.38): nothing is sent before its
 * button, and a rebuilt form cannot send the same item a second time.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { entry } from "../../test/triageFixtures";
import { TriageDismissDialog } from "./TriageDismissDialog";

const api = vi.hoisted(() => ({ dismiss: vi.fn() }));
vi.mock("../../lib/triageApi", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  dismissTriageItem: api.dismiss,
  fetchTriage: vi.fn(async () => ({ items: [], origin: { write: { available: true } } })),
}));

const item = entry("p1", { id: "trg-d1" }).item;
const request = { kind: "dismiss" as const, projectId: "p1", item };

function mount(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <TriageDismissDialog request={request} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.dismiss.mockReset();
});

// @covers FR-01.38
describe("TriageDismissDialog", () => {
  it("sends the typed reason only when its button is pressed", async () => {
    api.dismiss.mockResolvedValue({ ok: true });
    mount(new QueryClient());
    fireEvent.change(screen.getByTestId("triage-dismiss-dialog-reason"), { target: { value: " noise " } });
    expect(api.dismiss).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("triage-dismiss-dialog-confirm"));
    await waitFor(() => expect(api.dismiss).toHaveBeenCalledWith("p1", { triageId: "trg-d1", reason: "noise" }));
  });

  it("keeps the button off in a second form while the first send is still running", async () => {
    api.dismiss.mockReturnValue(new Promise(() => undefined));
    const client = new QueryClient();
    const first = mount(client);
    fireEvent.click(screen.getByTestId("triage-dismiss-dialog-confirm"));
    await waitFor(() => expect(api.dismiss).toHaveBeenCalledTimes(1));
    first.unmount();

    mount(client);
    expect(screen.getByTestId("triage-dismiss-dialog-confirm")).toBeDisabled();
    fireEvent.click(screen.getByTestId("triage-dismiss-dialog-confirm"));
    expect(api.dismiss).toHaveBeenCalledTimes(1);
  });

  it("shows why a send failed and keeps the form open", async () => {
    api.dismiss.mockResolvedValue({ ok: false, status: 409, body: { message: "Already decided" } });
    mount(new QueryClient());
    fireEvent.click(screen.getByTestId("triage-dismiss-dialog-confirm"));
    expect(await screen.findByTestId("triage-dismiss-dialog-error")).toHaveTextContent("Already decided");
  });
});
