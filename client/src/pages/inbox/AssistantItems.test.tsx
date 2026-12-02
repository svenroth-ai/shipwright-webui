/*
 * AssistantItems.test.tsx — the Inbox's list of what assistants wait on
 * (assistant-sessions WU 6, AS-19): the open items of Leadwright's state file,
 * counted as open, with no standing warning when Leadwright is simply absent
 * and an honest one when its state cannot be read.
 */
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { itemSentence } from "./AssistantItems";
import { fetchAssistantItems, type AssistantItemView } from "../../lib/itemsApi";
import { fetchFoldReminders } from "../../lib/learningsApi";
import { ApiError } from "../../lib/externalApi";

vi.mock("../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/itemsApi")>();
  return { ...actual, fetchAssistantItems: vi.fn() };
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
const folds = vi.mocked(fetchFoldReminders);

const item = (over: Partial<AssistantItemView> = {}): AssistantItemView => ({
  itemId: "item-1",
  kind: "output_approval",
  assistantId: "planner",
  assistantName: "Content planner",
  at: "2026-12-02T10:00:00Z",
  reason: null,
  outputName: "Content plan",
  outputRef: "plans/week-49.md",
  sessionTaskId: null,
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
  it("the Inbox page shows no Approve, Decline or Discuss for an item yet (WU 14D) and never writes into a session", async () => {
    folds.mockResolvedValue({ reminders: [] });
    items.mockResolvedValue({ items: [item({ kind: "assistant_approval", sessionTaskId: "task-1" })] });
    renderInbox();
    const row = await screen.findByTestId("inbox-assistant-item-item-1");
    expect(row.textContent).toContain("was approved by an assistant and waits for your confirm");
    expect(row.querySelectorAll("button")).toHaveLength(0);
  });

  // @covers FR-01.71
  it("says each kind in words, and an unknown kind of a newer Leadwright still reads", () => {
    expect(itemSentence(item({ kind: "brake" }))).toBe("hit a loop brake and waits for you.");
    expect(itemSentence(item({ kind: "message" }))).toContain("message");
    expect(itemSentence(item({ kind: "somethingNew" }))).toBe("waits for you.");
    expect(itemSentence(item({ kind: "output_approval", outputName: null }))).toBe("proposes an output for your approval.");
  });
});
