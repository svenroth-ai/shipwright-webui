/*
 * AssistantItems.watcher.paired.test.tsx - paired cases of AssistantItems.watcher.test (split out to keep each file under 300 lines; pure move).
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import InboxPage from "../InboxPage";
import { useExternalInbox } from "../../hooks/useExternalInbox";
import type { AskToolInboxItem } from "../../lib/externalApi";
import { type AssistantItemView } from "../../lib/itemsApi";
import { items, folds, watcherItem, qcOf, renderInboxSettled, askRow, board, A } from "./AssistantItems.watcher.fixtures";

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

describe("a watcher's proposed answer (WU 12) - paired", () => {
  // @covers FR-01.71
  it("paired: right under the session's question row in its project group, described by that question, not under Your assistants", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    await renderInboxSettled();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(row.getAttribute("data-placement")).toBe("pair");
    expect(row.className).toContain("ax-pair");
    expect(within(row).getByTestId("inbox-assistant-item-hook-item-w").getAttribute("aria-hidden")).toBe("true");
    const group = screen.getByTestId("inbox-project-group-proj-a");
    expect(group.contains(row)).toBe(true);
    expect(screen.getByTestId("inbox-group-count-proj-a").textContent).toBe("2");
    // Right after the question row: nothing listed between the two.
    const session = screen.getByTestId("inbox-card-tu-7");
    const listed = [...group.querySelectorAll('[role="listitem"]')];
    expect(listed.indexOf(row)).toBe(listed.indexOf(session) + 1);
    expect(session.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The description is the session row's question, on the row and on its title button.
    const target = document.getElementById(row.getAttribute("aria-describedby")!);
    expect(target?.textContent).toBe("Keep the old --legacy-gate flag for one release, or drop it now?");
    expect(session.contains(target)).toBe(true);
    expect(screen.getByTestId("inbox-assistant-item-title-item-w").getAttribute("aria-describedby")).toBe(target?.id);
    // No own question line, and the sentence points up.
    expect(within(row).queryByTestId("inbox-assistant-item-item-w-question")).toBeNull();
    expect(row.textContent).toContain("proposes this answer to the question above");
    expect(screen.queryByTestId("inbox-assistant-items-group")).toBeNull();
    for (const verb of ["approve", "decline", "discuss"]) expect(within(row).getByTestId(A(verb))).toBeTruthy();
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(2 open)");
  });

  // @covers FR-01.71
  it("the Awaiting reply chip counts the proposal and, under that filter, it stays paired under its question", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    await renderInboxSettled();
    await screen.findByTestId("inbox-assistant-item-item-w");
    expect(screen.getByTestId("inbox-filter-awaiting").textContent).toContain("2");
    fireEvent.click(screen.getByTestId("inbox-filter-awaiting"));
    expect(screen.getByTestId("inbox-assistant-item-item-w").getAttribute("data-placement")).toBe("pair");
  });

  // @covers FR-01.71
  it("no session row in the Inbox: a plain row in the task's project group that names the session", async () => {
    board({ withRow: false });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    await renderInboxSettled();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(row.getAttribute("data-placement")).toBe("plain");
    expect(screen.getByTestId("inbox-project-group-proj-a").contains(row)).toBe(true);
    expect(document.getElementById(row.getAttribute("aria-describedby")!)?.textContent).toContain('The session "Weekly plan"');
    expect(screen.queryByTestId("inbox-assistant-items-group")).toBeNull();
    expect(screen.getByTestId("inbox-filter-all")).toBeTruthy();
  });

  // @covers FR-01.71
  it("a task not on the board: the plain row is in the Unassigned group and Discuss still opens its session", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    await renderInboxSettled();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(screen.getByTestId("inbox-project-group-unassigned").contains(row)).toBe(true);
    expect((within(row).getByTestId(A("discuss")) as HTMLButtonElement).disabled).toBe(false);
  });

  // @covers FR-01.71
  it("when the question row a proposal sat under leaves, the items are read again at once and the answered proposal leaves with it", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    const view = await renderInboxSettled();
    expect((await screen.findByTestId("inbox-assistant-item-item-w")).getAttribute("data-placement")).toBe("pair");
    const reads = items.mock.calls.length;
    // The fresh read says the question it answered is gone (answered in the terminal).
    items.mockResolvedValue({ items: [watcherItem({}, { question: "gone", questionText: null })] });
    board({ withRow: false });
    view.rerender(
      <QueryClientProvider client={qcOf(view)}>
        <MemoryRouter initialEntries={["/inbox"]}>
          <InboxPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(items.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull());
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(0 open)");
  });

  // @covers FR-01.71
  it("when another question replaces the one a proposal sat under, it is shown plain until the items are read again", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    const view = await renderInboxSettled();
    expect((await screen.findByTestId("inbox-assistant-item-item-w")).getAttribute("data-placement")).toBe("pair");
    let land: (v: { items: AssistantItemView[] }) => void = () => {};
    items.mockImplementationOnce(() => new Promise((r) => (land = r)));
    const next: AskToolInboxItem = { ...askRow, toolUseId: "tu-8" };
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [next], isLoading: false }) as never);
    view.rerender(
      <QueryClientProvider client={qcOf(view)}>
        <MemoryRouter initialEntries={["/inbox"]}>
          <InboxPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("inbox-assistant-item-item-w").getAttribute("data-placement")).toBe("plain"));
    // The fresh read says the question it answered is gone: the proposal leaves.
    land({ items: [watcherItem({}, { question: "gone", questionText: null })] });
    await waitFor(() => expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull());
  });
});
