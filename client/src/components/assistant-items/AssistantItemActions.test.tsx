/*
 * AssistantItemActions.test.tsx — Approve, Decline, Discuss for an item an
 * assistant waits on (assistant-sessions WU 14D, AS-19). The calls are the
 * itemsApi functions (mocked here; the routes behind them are pinned by the
 * server's org-approvals tests). Nothing is typed into a session: Discuss
 * only navigates, and the source has no write path at all
 * (assistant-item-actions-no-writepath.test.ts).
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantItemActions } from "./AssistantItemActions";
import { decisionErrorText, itemSentence, mayHaveRun, unavailableNote } from "./assistantItemModel";
import { approveItem, declineItem, itemKeys, type AssistantItemView, type ItemDecisionView } from "../../lib/itemsApi";
import { assistantKeys } from "../../lib/assistantApi";
import { ApiError } from "../../lib/externalApi";

vi.mock("../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/itemsApi")>();
  return { ...actual, approveItem: vi.fn(), declineItem: vi.fn() };
});

const approve = vi.mocked(approveItem);
const decline = vi.mocked(declineItem);

const item = (over: Partial<AssistantItemView> = {}): AssistantItemView => ({
  itemId: "item-1",
  rev: 1,
  kind: "output_approval",
  assistantId: "planner",
  assistantName: "Content planner",
  at: "2026-12-02T10:00:00Z",
  reason: null,
  outputName: "Content plan",
  sessionTaskId: "task-7",
  messageText: null,
  messageToName: null,
  work: null, decidedBy: null,
  consentText: null,
  watcher: null,
  ...over,
});

const decided = (state: "approved" | "declined"): ItemDecisionView => ({ id: "item-1", kind: "output_approval", state, result: state === "approved" ? "approved" : "rejected", outputStatus: state === "approved" ? "approved" : "rejected" });

function TaskProbe() {
  const loc = useLocation();
  const params = useParams();
  return <div data-testid="task-probe" data-task-id={params.id ?? ""} data-search={loc.search} />;
}

function renderActions(view: AssistantItemView, tone: "dark" | "light" = "dark") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const onRow = vi.fn();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <Routes>
          <Route
            path="/inbox"
            element={
              <div onClick={onRow} data-testid="row">
                <AssistantItemActions item={view} tone={tone} testIdBase="acts" />
              </div>
            }
          />
          <Route path="/tasks/:id" element={<TaskProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { invalidate, onRow, qc };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("AssistantItemActions (WU 14D, AS-19)", () => {
  // @covers FR-01.85
  it("allows declining a message without granting permission to send to an unknown recipient", () => {
    renderActions(item({ kind: "message", messageText: "Review the launch.", messageToName: null }));
    expect(screen.getByTestId("acts-decline")).toBeEnabled();
    expect(screen.getByTestId("acts-approve")).toBeDisabled();
    expect(approve).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it.each(["dark", "light"] as const)("given a content plan waits, the %s tone shows Approve, Decline and Discuss, all enabled", (tone) => {
    renderActions(item(), tone);
    for (const id of ["acts-approve", "acts-decline", "acts-discuss"]) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(false);
    }
    expect(screen.getByTestId("acts-approve").textContent).toContain("Approve");
    expect(screen.queryByTestId("acts-note")).toBeNull();
  });

  // @covers FR-01.71
  it("Approve calls item approve once, says it is running, then reads the list and the assistant's page again", async () => {
    let resolve!: (v: ItemDecisionView) => void;
    approve.mockReturnValue(new Promise((r) => (resolve = r)));
    const { invalidate, onRow } = renderActions(item());
    fireEvent.click(screen.getByTestId("acts-approve"));
    expect(onRow).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("acts-approve").textContent).toContain("Approving…"));
    for (const id of ["acts-approve", "acts-decline", "acts-discuss"]) expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => resolve(decided("approved")));
    expect(approve).toHaveBeenCalledTimes(1);
    expect(approve).toHaveBeenCalledWith("item-1", 1);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: itemKeys.list }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: assistantKeys.page("planner") });
    expect(decline).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("Decline asks for a reason first and sends it trimmed; without one nothing is sent", async () => {
    decline.mockResolvedValue(decided("declined"));
    renderActions(item());
    fireEvent.click(screen.getByTestId("acts-decline"));
    const submit = (await screen.findByTestId("acts-decline-submit")) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("acts-decline-reason"), { target: { value: "   " } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("acts-decline-reason"), { target: { value: "  Not this week  " } });
    fireEvent.click(submit);
    await waitFor(() => expect(decline).toHaveBeenCalledWith("item-1", 1, "Not this week"));
    await waitFor(() => expect(screen.queryByTestId("acts-decline-panel")).toBeNull());
    expect(approve).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("Discuss opens exactly that item's session terminal and decides nothing", () => {
    renderActions(item({ sessionTaskId: "task-7" }));
    fireEvent.click(screen.getByTestId("acts-discuss"));
    const probe = screen.getByTestId("task-probe");
    expect(probe.getAttribute("data-task-id")).toBe("task-7");
    expect(probe.getAttribute("data-search")).toContain("pane=terminal");
    expect(approve).not.toHaveBeenCalled();
    expect(decline).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("a lost reply (outcomeUnknown) holds Approve and Decline until the list was read successfully again; a failed read keeps them held", async () => {
    approve.mockRejectedValue(new ApiError("leadwright_reply_invalid", 502, { error: "leadwright_reply_invalid", outcomeUnknown: true }));
    const { invalidate, qc } = renderActions(item());
    fireEvent.click(screen.getByTestId("acts-approve"));
    const err = await screen.findByTestId("acts-error");
    expect(err.textContent).toContain("may have done it anyway");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: itemKeys.list });
    await screen.findByTestId("acts-held");
    const approveBtn = () => screen.getByTestId("acts-approve") as HTMLButtonElement;
    expect(approveBtn().disabled).toBe(true);
    expect((screen.getByTestId("acts-decline") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("acts-discuss") as HTMLButtonElement).disabled).toBe(false);
    // The re-read fails: still held. "Check again" re-reads, it never sends the decision again.
    await act(async () => {
      await qc.fetchQuery({ queryKey: itemKeys.list, queryFn: () => Promise.reject(new Error("down")) }).catch(() => undefined);
    });
    expect(approveBtn().disabled).toBe(true);
    fireEvent.click(screen.getByTestId("acts-recheck"));
    expect(approve).toHaveBeenCalledTimes(1);
    // A successful read after the lost reply: the item is still open, so it can be tried again.
    await act(async () => {
      await qc.fetchQuery({ queryKey: itemKeys.list, queryFn: () => Promise.resolve({ items: [item()] }), staleTime: 0 });
    });
    await waitFor(() => expect(approveBtn().disabled).toBe(false));
    expect(screen.queryByTestId("acts-held")).toBeNull();
  });

  // @covers FR-01.71
  it("the hold after a lost reply covers every place the item is shown, and a confirmed decision leaves the cached list at once", async () => {
    approve.mockRejectedValueOnce(new ApiError("leadwright_reply_invalid", 502, { error: "leadwright_reply_invalid", outcomeUnknown: true }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    qc.setQueryData(itemKeys.list, { items: [item()] });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AssistantItemActions item={item()} tone="dark" testIdBase="row" />
          <AssistantItemActions item={item()} tone="light" testIdBase="sheet" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByTestId("sheet-approve"));
    await screen.findByTestId("row-held");
    expect((screen.getByTestId("row-approve") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("row-decline") as HTMLButtonElement).disabled).toBe(true);
    // A successful read ends the hold everywhere; then a confirmed approve drops the item from the cache.
    await act(async () => {
      await qc.fetchQuery({ queryKey: itemKeys.list, queryFn: () => Promise.resolve({ items: [item()] }), staleTime: 0 });
    });
    await waitFor(() => expect((screen.getByTestId("row-approve") as HTMLButtonElement).disabled).toBe(false));
    approve.mockResolvedValueOnce(decided("approved"));
    fireEvent.click(screen.getByTestId("row-approve"));
    await waitFor(() => expect(qc.getQueryData<{ items: AssistantItemView[] }>(itemKeys.list)?.items).toEqual([]));
  });

  // @covers FR-01.71
  it("a dropped connection or an unexplained 5xx may hide a write and holds; a definite refusal does not", () => {
    expect(mayHaveRun(new TypeError("Failed to fetch"))).toBe(true);
    expect(mayHaveRun(new SyntaxError("Unexpected end of JSON input"))).toBe(true);
    expect(mayHaveRun(new ApiError("http_502", 502, {}))).toBe(true);
    expect(mayHaveRun(new ApiError("leadwright_reply_invalid", 502, { outcomeUnknown: true }))).toBe(true);
    expect(mayHaveRun(new ApiError("operator_secret_unavailable", 503, {}))).toBe(false);
    expect(mayHaveRun(new ApiError("invalid_state", 409, {}))).toBe(false);
    expect(mayHaveRun(new ApiError("conflict", 412, {}))).toBe(false);
  });

  // @covers FR-01.71
  it("another item's confirmed decision does not end a hold: only a real read of the list does", async () => {
    approve.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    approve.mockResolvedValueOnce({ ...decided("approved"), id: "item-2" });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    qc.setQueryData(itemKeys.list, { items: [item(), item({ itemId: "item-2" })] });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AssistantItemActions item={item()} tone="dark" testIdBase="a" />
          <AssistantItemActions item={item({ itemId: "item-2" })} tone="dark" testIdBase="b" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByTestId("a-approve"));
    await screen.findByTestId("a-held");
    fireEvent.click(screen.getByTestId("b-approve"));
    await waitFor(() => expect(qc.getQueryData<{ items: AssistantItemView[] }>(itemKeys.list)?.items.map((i) => i.itemId)).toEqual(["item-1"]));
    expect((screen.getByTestId("a-approve") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("a-held")).toBeTruthy();
  });

  // @covers FR-01.71
  it("an ordinary refusal does not hold the buttons", async () => {
    approve.mockRejectedValue(new ApiError("conflict", 412, { error: "conflict" }));
    renderActions(item());
    fireEvent.click(screen.getByTestId("acts-approve"));
    await screen.findByTestId("acts-error");
    await waitFor(() => expect((screen.getByTestId("acts-approve") as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByTestId("acts-held")).toBeNull();
  });

  // @covers FR-01.71
  it("an item from no session cannot Discuss; a kind Leadwright does not decide offers neither verb", () => {
    expect(unavailableNote(item({ sessionTaskId: null }))).toContain("did not come from a session");
    expect(unavailableNote(item({ kind: "brake" }))).toContain("no Approve or Decline");
    renderActions(item({ kind: "brake", sessionTaskId: null }));
    expect((screen.getByTestId("acts-approve") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("acts-decline") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("acts-discuss") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("acts-note").textContent).toMatch(/^Leadwright takes no Approve or Decline/);
  });

  // @covers FR-01.71
  it("says each refusal in plain words; Leadwright's own sentence only for its refusals", () => {
    expect(decisionErrorText(new ApiError("decision_in_progress", 409, { error: "decision_in_progress", retryable: true }))).toContain("still running");
    expect(mayHaveRun(new ApiError("decision_in_progress", 409, { error: "decision_in_progress" }))).toBe(false);
    expect(decisionErrorText(new ApiError("conflict", 412, { error: "conflict", message: "x" }))).toContain("changed since you saw it");
    expect(decisionErrorText(new ApiError("denied", 403, { error: "denied", message: "only the approver approves" }))).toBe("only the approver approves");
    expect(decisionErrorText(new ApiError("operator_secret_unavailable", 503, { error: "operator_secret_unavailable" }))).toContain("operator secret");
    expect(decisionErrorText(new ApiError("leadwright_not_configured", 503, {}))).toContain("not configured");
    expect(decisionErrorText(new Error("offline"))).toContain("offline");
  });

  // @covers FR-01.71
  it("says each kind in words, and an unknown kind of a newer Leadwright still reads", () => {
    expect(itemSentence(item({ kind: "brake" }))).toBe("hit a loop brake and waits for you.");
    expect(itemSentence(item({ kind: "message" }))).toContain("message to another assistant");
    expect(itemSentence(item({ kind: "card_proposal" }))).toBe("proposes a task card and waits for your OK.");
    expect(itemSentence(item({ kind: "somethingNew" }))).toBe("waits for you.");
    expect(itemSentence(item({ kind: "output_approval", outputName: null }))).toBe("proposes an output for your approval.");
  });
});

// @covers FR-01.71
it("dismisses an active daily wake notice without approval or discussion", async () => {
  decline.mockResolvedValue({ id: "item-1", kind: "brake", state: "declined", result: null, outputStatus: null });
  const view = item({ kind: "brake", sessionTaskId: null, dailyWakeBrake: { resumesAt: "2026-12-30T00:00:00Z" } });
  renderActions(view);
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Discuss" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await waitFor(() => expect(decline).toHaveBeenCalledWith(view.itemId, view.rev, "Dismissed daily wake notice"));
  expect(approve).not.toHaveBeenCalled();
});
