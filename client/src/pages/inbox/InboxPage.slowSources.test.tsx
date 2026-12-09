// @covers FR-01.64
/*
 * The Inbox rows wait only for the sources that place rows (sessions, tasks, reminders). Leadwright's items, the fold
 * reminders and the mail status can take seconds; their answer sits BELOW the rows, so it never pushes one (FR-01.64).
 */
import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useExternalInbox } from "../../hooks/useExternalInbox";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import { useProjects } from "../../hooks/useProjects";
import { items, folds, watcherItem, renderInbox, task7, projA } from "./AssistantItems.watcher.fixtures";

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

const never = () => new Promise<never>(() => undefined);

describe("Inbox with a slow assistant source", () => {
  // @covers FR-01.64
  it("shows the session rows while Leadwright's items are still pending, with no skeleton and a neutral count", async () => {
    const tp = { kind: "terminal_prompt", taskId: "task-7", sessionUuid: "sess-7", taskTitle: "Weekly plan", promptText: "Continue? (y/n)", bestEffort: true };
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockImplementation(never);
    items.mockImplementation(never);
    renderInbox();
    await screen.findByTestId("inbox-session-sess-7");
    expect(screen.queryByTestId("inbox-skeleton")).toBeNull();
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(– open)");
    expect(screen.queryByTestId("inbox-empty")).toBeNull(); // not "all clear" while an answer is outstanding
  });

  // @covers FR-01.64
  it("a watcher's proposal that arrives late is paired under its question (FR-01.71)", async () => {
    const tp = { kind: "terminal_prompt", taskId: "task-7", sessionUuid: "sess-7", taskTitle: "Weekly plan", promptText: "Continue? (y/n)", bestEffort: true };
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockResolvedValue({ reminders: [] });
    let release: (v: { items: ReturnType<typeof watcherItem>[] }) => void = () => undefined;
    items.mockImplementation(() => new Promise((r) => { release = r as typeof release; }));
    renderInbox();
    const row = await screen.findByTestId("inbox-session-sess-7");
    expect(screen.getByTestId("inbox-filter-all").textContent).toContain("–"); // Open and Awaiting wait for the watchers
    expect(screen.getByTestId("inbox-filter-awaiting").textContent).toContain("–");
    release({ items: [watcherItem()] });
    const late = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(late.getAttribute("data-placement")).toBe("pair");
    expect(row.parentElement?.contains(late)).toBe(true); // in the session's group, under its question
    await waitFor(() => expect(screen.getByTestId("inbox-header-count").textContent).toBe("(2 open)"));
  });

  // @covers FR-01.64
  it("mounted offline and then online: the rows show first, a later non-watcher item goes below them", async () => {
    const tp = { kind: "terminal_prompt", taskId: "task-7", sessionUuid: "sess-7", taskTitle: "Weekly plan", promptText: "Continue? (y/n)", bestEffort: true };
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockResolvedValue({ reminders: [] });
    let release: (v: { items: unknown[] }) => void = () => undefined;
    items.mockImplementation(() => new Promise((r) => { release = r as typeof release; }));
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    try {
      renderInbox();
      const row = await screen.findByTestId("inbox-session-sess-7");
      online.mockReturnValue(true);
      act(() => { window.dispatchEvent(new Event("online")); });
      release({ items: [{ ...watcherItem({ itemId: "item-o", kind: "card_proposal", reason: "proposed card: X" }), watcher: null }] });
      const late = await screen.findByTestId("inbox-assistant-item-item-o");
      expect(row.compareDocumentPosition(late) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // below the rows
    } finally {
      online.mockRestore();
    }
  });

  // @covers FR-01.64
  it("while the task list loads (offline) a watcher is not placed into Unassigned", async () => {
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: undefined, isLoading: true }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    try {
      renderInbox();
      await waitFor(() => expect(items).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull();
      expect(screen.queryByTestId("inbox-project-group-unassigned")).toBeNull();
    } finally {
      online.mockRestore();
    }
  });

  // @covers FR-01.64
  it("with no rows yet and an answer out, says it is checking instead of leaving the body blank", async () => {
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockImplementation(never);
    items.mockImplementation(never);
    renderInbox();
    await screen.findByTestId("inbox-late-checking");
    expect(screen.queryByTestId("inbox-empty")).toBeNull();
  });
});
