/*
 * AssistantItems.watcher.reads.test.tsx - reads cases of AssistantItems.watcher.test (split out to keep each file under 300 lines; pure move).
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import InboxPage from "../InboxPage";
import { useExternalInbox } from "../../hooks/useExternalInbox";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import { useProjects } from "../../hooks/useProjects";
import { items, folds, watcherItem, qcOf, renderInboxSettled, task7, projA, board } from "./AssistantItems.watcher.fixtures";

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

describe("a watcher's proposed answer (WU 12) - reads", () => {
  // @covers FR-01.71
  it("two sessions of one task with the same kind of row: the proposal shows once, under the current session's row", async () => {
    const tp = (sessionUuid: string) => ({ kind: "terminal_prompt", taskId: "task-7", sessionUuid, taskTitle: "Weekly plan", promptText: "Continue? (y/n)", bestEffort: true });
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp("sess-old"), tp("sess-7")], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    await renderInboxSettled();
    await screen.findByTestId("inbox-assistant-item-item-w");
    expect(screen.getAllByTestId("inbox-assistant-item-item-w")).toHaveLength(1);
    const target = document.getElementById(screen.getByTestId("inbox-assistant-item-item-w").getAttribute("aria-describedby")!);
    expect(screen.getByTestId("inbox-session-sess-7").contains(target)).toBe(true);
    expect(document.querySelectorAll(`[id="${target!.id}"]`)).toHaveLength(1);
  });

  // @covers FR-01.71
  it("while the task list is still loading, a proposal is neither shown nor counted", async () => {
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: undefined, isLoading: true }) as never);
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    await renderInboxSettled();
    await waitFor(() => expect(items).toHaveBeenCalled());
    await screen.findByTestId("inbox-skeleton"); // FR-01.64: the page waits for the task list; it does not claim "clear"
    expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull();
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(– open)");
  });

  // @covers FR-01.71
  it("a new question under the same task-named row (a terminal prompt): plain and read again, never shown as its answer", async () => {
    const tp = (promptText: string) => ({ kind: "terminal_prompt", taskId: "task-7", sessionUuid: "sess-7", taskTitle: "Weekly plan", promptText, bestEffort: true });
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp("Continue A? (y/n)")], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { questionText: null })] });
    const view = await renderInboxSettled();
    expect((await screen.findByTestId("inbox-assistant-item-item-w")).getAttribute("data-placement")).toBe("pair");
    const reads = items.mock.calls.length;
    // The re-read fails: the proposal stays held plain rather than pairing under B on the old status.
    items.mockRejectedValue(new TypeError("offline"));
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp("Continue B? (y/n)")], isLoading: false }) as never);
    view.rerender(
      <QueryClientProvider client={qcOf(view)}>
        <MemoryRouter initialEntries={["/inbox"]}>
          <InboxPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(items.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(screen.getByTestId("inbox-assistant-item-item-w").getAttribute("data-placement")).toBe("plain"));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId("inbox-assistant-item-item-w").getAttribute("data-placement")).toBe("plain");
  });

  // @covers FR-01.71
  it("other assistant items stay in the Your assistants group", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem(), { ...watcherItem({ itemId: "item-o", kind: "card_proposal", reason: "proposed card: X" }), watcher: null }] });
    await renderInboxSettled();
    const group = await screen.findByTestId("inbox-assistant-items-group");
    expect(within(group).getByTestId("inbox-assistant-item-item-o")).toBeTruthy();
    expect(within(group).queryByTestId("inbox-assistant-item-item-w")).toBeNull();
  });

  // @covers FR-01.71
  it("the detail sheet carries the same proposal, its own question link and the same three actions", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    await renderInboxSettled();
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
