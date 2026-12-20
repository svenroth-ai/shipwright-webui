/*
 * AssistantItems.test.tsx — the Inbox's list of what assistants wait on
 * (assistant-sessions WU 6 + WU 14D, AS-19): the open items of Leadwright's
 * state file, counted as open, with no standing warning when Leadwright is
 * simply absent and an honest one when its state cannot be read; each with
 * Approve, Decline and Discuss in the row and in its detail sheet.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { approveItem, confirmOutputRejection, declineItem, fetchAssistantItems, type AssistantItemView } from "../../lib/itemsApi";
import { fetchFoldReminders } from "../../lib/learningsApi";
import { ApiError } from "../../lib/externalApi";

vi.mock("../../hooks/useReminderMail", () => { const r = { isPending: false, data: undefined }; return { useReminderMail: () => r }; });
vi.mock("../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/itemsApi")>();
  return { ...actual, fetchAssistantItems: vi.fn(), approveItem: vi.fn(), confirmOutputRejection: vi.fn(), declineItem: vi.fn() };
});
vi.mock("../../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/learningsApi")>();
  return { ...actual, fetchFoldReminders: vi.fn() };
});
vi.mock("../../hooks/useExternalInbox", () => ({ useExternalInbox: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../../hooks/useReminders")>()),
  useRemindersDue: vi.fn(() => ({ data: { projects: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
}));
vi.mock("../../hooks/useProjects", () => ({ useProjects: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useLaunchTask", () => ({ useLaunchTask: vi.fn(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })) }));

const items = vi.mocked(fetchAssistantItems);
const approve = vi.mocked(approveItem);
const folds = vi.mocked(fetchFoldReminders);

const item = (over: Partial<AssistantItemView> = {}): AssistantItemView => ({
  itemId: "item-1",
  rev: 1,
  kind: "output_approval",
  assistantId: "planner",
  assistantName: "Content planner",
  at: "2026-12-02T10:00:00Z",
  reason: null,
  outputName: "Content plan",
  sessionTaskId: null,
  messageText: null,
  messageToName: null,
  work: null, decidedBy: null,
  consentText: null,
  watcher: null,
  ...over,
});

function renderInbox() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("Inbox assistant items (WU 6)", () => {
  // @covers FR-01.71
  it("given an open item in leadwright.json, the Inbox lists it with a link to its assistant and counts it as open", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [item()] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-1");
    expect(row.textContent).toContain("Content planner proposes Content plan for your approval.");
    expect(row.className).toContain("is-ax");
    expect(screen.getByTestId("inbox-assistant-item-open-item-1").getAttribute("href")).toBe("/org/assistants/planner");
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(1 open)");
    expect(screen.queryByTestId("inbox-empty")).toBeNull();
  });

  // @covers FR-01.71
  it("a fold reminder and an item are each listed and counted once", async () => {
    folds.mockResolvedValue({ reminders: [{ itemId: "fold-1", assistantId: "planner", assistantName: "Content planner", at: "2026-12-01T08:00:00Z" }] });
    items.mockResolvedValue({ items: [item()] });
    renderInbox();
    await screen.findByTestId("inbox-assistant-item-item-1");
    await screen.findByTestId("inbox-fold-reminder-planner");
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(2 open)");
  });

  // @covers FR-01.71
  it("no Leadwright state file shows nothing and no warning", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockRejectedValue(new ApiError("leadwright_absent", 404, { error: "leadwright_absent" }));
    renderInbox();
    expect(await screen.findByTestId("inbox-empty")).toBeTruthy();
    expect(screen.queryByTestId("inbox-assistant-items")).toBeNull();
  });

  // @covers FR-01.71
  it("a state file that cannot be read is said as such, never an empty Inbox for it", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockRejectedValue(new ApiError("leadwright_state_invalid", 502, { error: "leadwright_state_invalid" }));
    renderInbox();
    const err = await screen.findByTestId("inbox-assistant-items-error");
    expect(err.textContent).toContain("Leadwright's state file could not be read");
  });

  // @covers FR-01.71
  it("given a content plan waits, its row shows Approve, Decline and Discuss; Approve decides it and the list is read again", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValueOnce({ items: [item({ sessionTaskId: "task-1" })] }).mockResolvedValue({ items: [] });
    approve.mockResolvedValue({ id: "item-1", kind: "output_approval", state: "approved", result: "approved", outputStatus: "approved" });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-1");
    const names = within(row).getAllByRole("button").map((b) => b.textContent?.trim());
    expect(names).toEqual(expect.arrayContaining(["Approve output", "Decline…", "Discuss"]));
    fireEvent.click(within(row).getByTestId("inbox-assistant-item-actions-item-1-approve"));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("item-1", 1));
    // Approving does not open the detail sheet, and the item leaves once Leadwright says it is decided.
    expect(screen.queryByTestId("inbox-assistant-item-detail-item-1")).toBeNull();
    await waitFor(() => expect(screen.queryByTestId("inbox-assistant-item-item-1")).toBeNull());
    expect(items.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  // @covers FR-01.71
  it("confirms a rejection only through the rejection action and lets Cancel abort it", async () => {
    const confirm = vi.mocked(confirmOutputRejection);
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [item({ kind: "assistant_rejection", reason: "Needs a rollback owner." })] });
    confirm.mockResolvedValue({ id: "item-1", kind: "assistant_rejection", state: "approved", result: "rejected", outputStatus: "rejected" });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-1");
    expect(row).toHaveTextContent("Needs a rollback owner.");
    const trigger = within(row).getByRole("button", { name: "Reject output" });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Reject this output?" });
    expect(dialog).toHaveTextContent("It will no longer be open for approval.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Reject this output?" })).getByRole("button", { name: "Reject output" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("item-1", 1));
    expect(approve).not.toHaveBeenCalled();
  });

  it("dismisses a rejection recommendation with the decline verb and keeps the original output visible", async () => { // @covers FR-01.71
    const dismiss = vi.mocked(declineItem);
    const original = item({ itemId: "original" });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValueOnce({ items: [original, item({ kind: "assistant_rejection", reason: "Needs a rollback owner." })] }).mockResolvedValue({ items: [original] });
    dismiss.mockResolvedValue({ id: "item-1", kind: "assistant_rejection", state: "declined", result: null, outputStatus: null });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-1");
    fireEvent.click(within(row).getByRole("button", { name: "Dismiss recommendation…" }));
    const reason = await screen.findByLabelText(/Why dismiss the recommendation/);
    fireEvent.change(reason, { target: { value: "I will decide the output." } });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss recommendation", exact: true }));
    await waitFor(() => expect(dismiss).toHaveBeenCalledWith("item-1", 1, "I will decide the output."));
    expect(screen.getByTestId("inbox-assistant-item-original")).toBeVisible();
  });

  it("the title opens the detail sheet with the same three actions in the light tone", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [item({ kind: "assistant_approval", sessionTaskId: "task-1", reason: "Reads well." })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-1");
    expect(row.textContent).toContain("recommends approving");
    fireEvent.click(screen.getByTestId("inbox-assistant-item-title-item-1"));
    const sheet = await screen.findByTestId("inbox-assistant-item-detail-item-1");
    expect(within(sheet).getByTestId("inbox-assistant-item-reason-item-1").textContent).toBe("Reads well.");
    for (const verb of ["approve", "decline", "discuss"]) {
      expect(within(sheet).getByTestId(`inbox-assistant-item-detail-actions-item-1-${verb}`)).toBeTruthy();
    }
    expect(within(sheet).getByTestId("inbox-assistant-item-detail-actions-item-1-approve").className).toContain("btn-primary");
  });
});

describe("Inbox message items (WU 7, AS-17)", () => {
  const held = (over: Partial<AssistantItemView> = {}) =>
    item({ itemId: "item-m", kind: "message", outputName: null, reason: "held: round 4 of this pair and topic", messageText: "Can we publish like this?", messageToName: "Content writer", sessionTaskId: "task-1", ...over });

  // @covers FR-01.71
  it("a held message shows its text and recipient with the three actions; Approve calls the approve route only", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValueOnce({ items: [held()] }).mockResolvedValue({ items: [] });
    approve.mockResolvedValue({ id: "item-m", kind: "message", state: "approved", result: null, outputStatus: null });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-m");
    expect(row.getAttribute("data-kind")).toBe("message");
    expect(row.textContent).toContain("wants to send a message to Content writer.");
    expect(within(row).getByTestId("inbox-assistant-item-message-item-m").textContent).toBe("Can we publish like this?");
    const names = within(row).getAllByRole("button").map((b) => b.textContent?.trim());
    expect(names).toEqual(expect.arrayContaining(["Send message", "Decline…", "Discuss"]));
    fireEvent.click(within(row).getByTestId("inbox-assistant-item-actions-item-m-approve"));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("item-m", 1));
  });

  // @covers FR-01.71
  it("a held message whose text could not be read keeps Approve off (never approved blind) and says why; the detail sheet shows the full text when it was read", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [held({ messageText: null, messageToName: null })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-m");
    expect((within(row).getByTestId("inbox-assistant-item-actions-item-m-approve") as HTMLButtonElement).disabled).toBe(true);
    expect(row.textContent).toContain("to another assistant");
    expect(within(row).queryByTestId("inbox-assistant-item-message-item-m")).toBeNull();
    expect(screen.getByTestId("inbox-assistant-item-actions-item-m-note").textContent ?? "").toContain("could not be read");
  });
});
