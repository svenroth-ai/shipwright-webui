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
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { useExternalInbox } from "../../hooks/useExternalInbox";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import { useProjects } from "../../hooks/useProjects";
import type { AskToolInboxItem, ExternalTask } from "../../lib/externalApi";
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
    answerLength: null,
    answerSha256: null,
    fullAnswer: null,
  ...over,
});

const watcherItem = (over: Partial<AssistantItemView> = {}, w: Partial<WatcherAnswerView> = {}): AssistantItemView => ({
  itemId: "item-w",
  rev: 1,
  kind: "watcher_answer",
  assistantId: "watcher",
  assistantName: "Campaign assistant",
  at: "2026-12-03T10:00:00Z",
  reason: "a watcher in stage proposes asks to answer the watched session; proposed answer: Keep it one release, warn on use.",
  outputName: null,
  sessionTaskId: "task-7",
  messageText: null,
  messageToName: null,
  decidedBy: null,
  consentText: null,
  watcher: watcher(w),
  ...over,
});

const clients = new WeakMap<object, QueryClient>();
const qcOf = (view: object): QueryClient => clients.get(view)!;

function renderInbox() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  clients.set(view, qc);
  return view;
}

afterEach(() => {
  vi.clearAllMocks();
  vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [], isLoading: false }) as never);
  vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [], isLoading: false }) as never);
  vi.mocked(useProjects).mockImplementation(() => ({ data: [], isLoading: false }) as never);
});

const askRow: AskToolInboxItem = {
  kind: "ask_tool",
  taskId: "task-7",
  sessionUuid: "sess-7",
  taskTitle: "Weekly plan",
  toolUseId: "tu-7",
  toolName: "AskUserQuestion",
  input: { questions: [{ question: "Keep the old --legacy-gate flag for one release, or drop it now?", options: [] }] },
  bestEffort: true,
};
const task7 = { taskId: "task-7", sessionUuid: "sess-7", cwd: "/tmp", pluginDirs: [], title: "Weekly plan", projectId: "proj-a", state: "active", createdAt: "2026-12-03T09:00:00Z", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } } as ExternalTask;
const projA = { id: "proj-a", name: "Project A", path: "/tmp/a", profile: "generic", status: "active", lastActive: "2026-12-03T09:00:00Z", createdAt: "2026-12-03T09:00:00Z" };

/** The board: task-7 in Project A, and (when `withRow`) its session asking a question in the Inbox. */
function board({ withRow }: { withRow: boolean }) {
  vi.mocked(useExternalInbox).mockImplementation(() => ({ data: withRow ? [askRow] : [], isLoading: false }) as never);
  vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
  vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
}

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

  // @covers FR-01.71
  it("paired: right under the session's question row in its project group, described by that question, not under Your assistants", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    renderInbox();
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
    renderInbox();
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
    renderInbox();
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
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-w");
    expect(screen.getByTestId("inbox-project-group-unassigned").contains(row)).toBe(true);
    expect((within(row).getByTestId(A("discuss")) as HTMLButtonElement).disabled).toBe(false);
  });

  // @covers FR-01.71
  it("when the question row a proposal sat under leaves, the items are read again at once and the answered proposal leaves with it", async () => {
    board({ withRow: true });
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    const view = renderInbox();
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
    const view = renderInbox();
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

  // @covers FR-01.71
  it("two sessions of one task with the same kind of row: the proposal shows once, under the current session's row", async () => {
    const tp = (sessionUuid: string) => ({ kind: "terminal_prompt", taskId: "task-7", sessionUuid, taskTitle: "Weekly plan", promptText: "Continue? (y/n)", bestEffort: true });
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp("sess-old"), tp("sess-7")], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem()] });
    renderInbox();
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
    renderInbox();
    await waitFor(() => expect(items).toHaveBeenCalled());
    await screen.findByTestId("inbox-empty");
    expect(screen.queryByTestId("inbox-assistant-item-item-w")).toBeNull();
    expect(screen.getByTestId("inbox-header-count").textContent).toBe("(0 open)");
  });

  // @covers FR-01.71
  it("a new question under the same task-named row (a terminal prompt): plain and read again, never shown as its answer", async () => {
    const tp = (promptText: string) => ({ kind: "terminal_prompt", taskId: "task-7", sessionUuid: "sess-7", taskTitle: "Weekly plan", promptText, bestEffort: true });
    vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [tp("Continue A? (y/n)")], isLoading: false }) as never);
    vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
    vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [watcherItem({}, { questionText: null })] });
    const view = renderInbox();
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
    renderInbox();
    const group = await screen.findByTestId("inbox-assistant-items-group");
    expect(within(group).getByTestId("inbox-assistant-item-item-o")).toBeTruthy();
    expect(within(group).queryByTestId("inbox-assistant-item-item-w")).toBeNull();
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
