/*
 * AssistantItems.watcher.test.tsx — a watcher's proposed answer in the Inbox (assistant-sessions WU 12, AS-6, AS-19).
 * Rendered through the real InboxPage with the items list mocked at the fetch seam:
 *   - a question still open: the row reads "Proposed: <answer>", is linked to its question for screen readers and has
 *     Approve, Decline and Discuss;
 *   - a watcher that does not act (stage Proposes): the row says up front that Approve does not send and the answer goes
 *     in the terminal (stage-semantics decision of the orchestrator, 2026-12-03);
 *   - a notice item reads as a notice: its reason shown, Approve only closes it;
 *   - the question answered in the terminal: "Already answered in the terminal, nothing sent" and no buttons;
 *   - Approve calls the approve route only: nothing is written into a session from the Inbox.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { approveItem, fetchAssistantItems, type AssistantItemView, type WatcherAnswerView } from "../../lib/itemsApi";
import { fetchFoldReminders } from "../../lib/learningsApi";

vi.mock("../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/itemsApi")>();
  return { ...actual, fetchAssistantItems: vi.fn(), approveItem: vi.fn(), declineItem: vi.fn() };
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

const watcher = (over: Partial<WatcherAnswerView> = {}): WatcherAnswerView => ({
  stage: "acts",
  form: "answer",
  proposedAnswer: "Keep it one release, warn on use.",
  why: "a watcher in stage proposes asks to answer the watched session",
  question: "open",
  questionText: "Keep the old --legacy-gate flag for one release, or drop it now?",
  sessionTitle: "Weekly plan",
  ...over,
});

const watcherItem = (over: Partial<AssistantItemView> = {}, w: Partial<WatcherAnswerView> = {}): AssistantItemView => ({
  itemId: "item-w",
  kind: "watcher_answer",
  assistantId: "watcher",
  assistantName: "Campaign assistant",
  at: "2026-12-03T10:00:00Z",
  reason: "a watcher in stage proposes asks to answer the watched session; proposed answer: Keep it one release, warn on use.",
  outputName: null,
  sessionTaskId: "task-7",
  messageText: null,
  messageToName: null,
  watcher: watcher(w),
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

const A = (verb: string) => `inbox-assistant-item-actions-item-w-${verb}`;

describe("a watcher's proposed answer (WU 12)", () => {
  // @covers FR-01.71
  it("a question still open: the row reads Proposed: <answer>, is linked to its question and has Approve, Decline and Discuss", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(row.getAttribute("data-kind")).toBe("watcher_answer");
    expect(screen.getByTestId("inbox-assistant-item-title-item-w").textContent).toBe("Proposed: Keep it one release, warn on use.");
    // The row is described by its question line (the link for screen readers).
    const describedBy = row.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const question = document.getElementById(describedBy!);
    expect(question?.textContent).toBe('The session "Weekly plan" asked: "Keep the old --legacy-gate flag for one release, or drop it now?"');
    const names = within(row).getAllByRole("button").map((b) => b.textContent?.trim());
    expect(names).toEqual(expect.arrayContaining(["Approve", "Decline…", "Discuss"]));
    // An acting watcher's Approve sends: no warning that it would not.
    expect(within(row).queryByTestId(`${A("note")}`)).toBeNull();
    expect((within(row).getByTestId(A("approve")) as HTMLButtonElement).disabled).toBe(false);
  });

  // @covers FR-01.71
  it("Approve calls the approve route only; the Inbox writes nothing into the session", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValueOnce({ items: [watcherItem()] }).mockResolvedValue({ items: [] });
    approve.mockResolvedValue({ id: "item-w", kind: "watcher_answer", state: "approved", result: null, outputStatus: null });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    fireEvent.click(within(row).getByTestId(A("approve")));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("item-w"));
    expect(approve).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull());
  });

  // @covers FR-01.71
  it("a watcher that does not act: the row says Approve sends only if the watcher then acts, and the answer goes in the terminal", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { stage: "proposes" })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    const note = within(row).getByTestId(A("note"));
    expect(note.textContent).toContain("pproving sends this answer only if");
    expect(note.textContent).toContain("current watcher, active and in stage Acts, when it next runs");
    expect(note.textContent).toContain("it is in proposes now");
    expect(note.textContent).toContain("Answer in the terminal (Discuss opens the session)");
    expect(within(row).getByTestId(A("approve")).getAttribute("aria-describedby")).toBe(note.id);
    // Approve and Decline still work (they close the entry); Discuss opens the session.
    expect((within(row).getByTestId(A("approve")) as HTMLButtonElement).disabled).toBe(false);
    expect((within(row).getByTestId(A("discuss")) as HTMLButtonElement).disabled).toBe(false);
  });

  // @covers FR-01.71
  it("a preview near Leadwright's 600 character cut says only the start is shown and approving sends the whole answer", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { proposedAnswer: "x".repeat(597) + "..." })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(within(row).getByTestId("inbox-assistant-item-item-w-cut").textContent).toContain("approving sends the full answer");
  });

  // @covers FR-01.71
  it("a stuck item with a cut preview does not say approving sends the answer", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { stage: "proposes", proposedAnswer: "x".repeat(597) + "..." })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    const cut = within(row).getByTestId("inbox-assistant-item-item-w-cut").textContent ?? "";
    expect(cut).toContain("Only the start of the answer is shown");
    expect(cut).not.toContain("approving sends");
  });

  // @covers FR-01.71
  it("a watcher whose record is gone cannot send either", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { stage: null })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(within(row).getByTestId(A("note")).textContent).toContain("pproving sends this answer only if");
  });

  // @covers FR-01.71
  it("a notice reads as a notice: its reason is shown and Approve only closes it", async () => {
    folds.mockResolvedValue({ reminders: [] });
    const reason = "not sent, the WebUI refused it: not_an_option; answer it in the terminal (approving this entry only closes it); the answer was: Green";
    items.mockResolvedValue({ items: [watcherItem({ reason }, { form: "notice", proposedAnswer: null, why: reason })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(row.textContent).toContain("not sent");
    expect(screen.getByTestId("inbox-assistant-item-title-item-w").textContent).not.toContain("Proposed:");
    expect(within(row).getByTestId("inbox-assistant-item-item-w-why").textContent).toBe(reason);
    expect(within(row).getByTestId(A("note")).textContent).toContain("his is a notice, not an answer waiting to be sent: Approve only closes it");
  });

  // @covers FR-01.71
  it("the question answered in the terminal: Already answered, nothing sent, and no buttons", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { question: "gone", questionText: null })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(screen.getByTestId("inbox-assistant-item-title-item-w").textContent).toBe("Already answered in the terminal, nothing sent");
    expect(within(row).queryAllByRole("button").map((b) => b.textContent?.trim())).toEqual(["Already answered in the terminal, nothing sent"]); // only the title opens the sheet
    expect(within(row).queryByTestId(A("approve"))).toBeNull();
    expect(within(row).queryByTestId(A("decline"))).toBeNull();
    expect(within(row).queryByTestId(A("discuss"))).toBeNull();
  });

  // @covers FR-01.71
  it("the detail sheet carries the same proposal, its own question link and the same three actions", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    renderInbox();
    await screen.findByTestId("inbox-assistant-item-item-w");
    fireEvent.click(screen.getByTestId("inbox-assistant-item-title-item-w"));
    const sheet = await screen.findByTestId("inbox-assistant-item-detail-item-w");
    expect(sheet.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(sheet.getAttribute("aria-describedby")!)?.textContent).toContain("Weekly plan");
    for (const verb of ["approve", "decline", "discuss"]) {
      expect(within(sheet).getByTestId(`inbox-assistant-item-detail-actions-item-w-${verb}`)).toBeTruthy();
    }
    // The row's and the sheet's question lines never share an id.
    expect(document.querySelectorAll('[id^="ax-question-"]').length).toBe(2);
    expect(new Set([...document.querySelectorAll('[id^="ax-question-"]')].map((e) => e.id)).size).toBe(2);
  });
});
