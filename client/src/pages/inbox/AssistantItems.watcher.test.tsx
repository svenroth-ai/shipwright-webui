/*
 * AssistantItems.watcher.test.tsx — a watcher's proposed answer in the Inbox (assistant-sessions WU 12, AS-6, AS-19,
 * and its rework: placed under the session row it answers, answered ones gone).
 * Rendered through the real InboxPage with the items list mocked at the fetch seam:
 *   - paired: right under the session's question row, inside that project's group, aria-describedby = that row's
 *     question; never also in the "Your assistants" group;
 *   - no session row: a plain row in the task's project group (Unassigned for an unknown task);
 *   - answered: not listed anywhere and not counted;
 *   - a question still open: the row reads "Proposed: <answer>", is linked to its question for screen readers and has
 *     Approve, Decline and Discuss;
 *   - a watcher that does not act (stage Proposes): the row says up front that Approve does not send and the answer goes
 *     in the terminal (stage-semantics decision of the orchestrator, 2026-12-03);
 *   - a notice item reads as a notice: its reason shown, Approve only closes it;
 *   - Approve calls the approve route only: nothing is written into a session from the Inbox.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { items, approve, folds, watcherItem, renderInbox, board, A } from "./AssistantItems.watcher.fixtures";

vi.mock("../../hooks/useReminderMail", () => { const r = { isPending: false, data: undefined }; return { useReminderMail: () => r }; });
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
    expect(names).toEqual(expect.arrayContaining(["Send answer", "Decline…", "Discuss"]));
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
    await waitFor(() => expect(approve).toHaveBeenCalledWith("item-w", 1));
    expect(approve).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull());
  });

  // @covers FR-01.71
  it("a watcher that does not act: the row says Approve sends only if the watcher then acts, and the answer goes in the terminal", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { stage: "watches" })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    const note = within(row).getByTestId(A("note"));
    expect(note.textContent).toContain("pproving sends this answer only if");
    expect(note.textContent).toContain("current watcher, active and in stage Proposes or Acts, when it next runs");
    expect(note.textContent).toContain("it is in watches now");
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
    items.mockResolvedValue({ items: [watcherItem({}, { stage: "watches", proposedAnswer: "x".repeat(597) + "..." })] });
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
  it("the question answered (in the terminal or by the assistant): the proposal is not listed anywhere and not counted", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { question: "gone", questionText: null })] });
    renderInbox();
    await waitFor(() => expect(items).toHaveBeenCalled());
    await screen.findByTestId("inbox-card-tu-7");
    expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull();
    expect(screen.queryByTestId("inbox-assistant-items-group")).toBeNull();
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(1 open)");
  });

  // @covers FR-01.71
  it("only answered proposals: the Inbox reads as clear", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { question: "gone", questionText: null })] });
    renderInbox();
    await waitFor(() => expect(items).toHaveBeenCalled());
    expect(await screen.findByTestId("inbox-empty")).toBeTruthy();
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(0 open)");
  });

});
