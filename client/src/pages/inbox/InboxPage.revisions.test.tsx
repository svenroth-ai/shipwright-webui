/*
 * What an Inbox decision sends and shows when things change under the person's
 * hands (FR-01.38): the item gets a new revision, a form is closed by a filter,
 * a phone is held sideways.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
import { itemKeys } from "../../lib/itemsApi";
import { approveItem, declineItem, fetchAssistantItems, type AssistantItemView } from "../../lib/itemsApi";
import { installViewport } from "../../test/viewport";

vi.mock("../../hooks/useReminderMail", () => { const r = { isPending: false, data: undefined }; return { useReminderMail: () => r }; });
vi.mock("../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/itemsApi")>();
  return { ...actual, fetchAssistantItems: vi.fn(), approveItem: vi.fn(), declineItem: vi.fn() };
});
vi.mock("../../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/learningsApi")>();
  return { ...actual, fetchFoldReminders: vi.fn(async () => ({ reminders: [] })) };
});
vi.mock("../../hooks/useExternalInbox", () => ({ useExternalInbox: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../../hooks/useReminders")>()),
  useRemindersDue: vi.fn(() => ({ data: { projects: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
}));
vi.mock("../../hooks/useProjects", () => ({ useProjects: vi.fn(() => ({ data: [{ id: "p1", name: "Demo", path: "/demo" }], isLoading: false })) }));
vi.mock("../../hooks/useLaunchTask", () => ({ useLaunchTask: vi.fn(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })) }));

const items = vi.mocked(fetchAssistantItems);
const approve = vi.mocked(approveItem);
const decline = vi.mocked(declineItem);

const item: AssistantItemView = {
  itemId: "item-1",
  rev: 1,
  kind: "output_approval",
  assistantId: "planner",
  assistantName: "Content planner",
  at: "2026-12-02T10:00:00Z",
  reason: null,
  outputName: "Content plan",
  sessionTaskId: "task-1",
  messageText: null,
  messageToName: null,
  work: null,
  decidedBy: null,
  consentText: null,
  watcher: null,
};

let restore: (() => void) | null = null;

function renderInbox(viewport?: { width: number; touch: boolean; height?: number }, list: AssistantItemView[] = [item]) {
  if (viewport) restore = installViewport(viewport);
  items.mockResolvedValue({ items: list });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(ui()), ui, client };
}

/** jsdom has no PointerEvent: one that carries what the swipe reads. */
function pointer(type: string, el: Element, x: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 100 });
  Object.defineProperties(event, { pointerType: { value: "touch" }, pointerId: { value: 1 } });
  fireEvent(el, event);
}

function swipe(el: Element, from: number, to: number) {
  pointer("pointerdown", el, from);
  pointer("pointermove", el, (from + to) / 2);
  pointer("pointermove", el, to);
  pointer("pointerup", el, to);
}

afterEach(() => {
  restore?.();
  restore = null;
  window.localStorage.clear();
  vi.clearAllMocks();
});

const next = { ...item, rev: 2 };

/** The list read again: the item now has a newer revision. */
async function newRevision(client: QueryClient) {
  items.mockResolvedValue({ items: [next] });
  await act(async () => {
    await client.invalidateQueries({ queryKey: itemKeys.list });
  });
}

// @covers FR-01.38
describe("Inbox decisions send what the person saw", () => {
  it("the revision on screen when the menu opened, and the refusal is shown", async () => {
    approve.mockRejectedValue(new Error("stale revision"));
    const view = renderInbox({ width: 390, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-row-item-1-more"));
    await newRevision(view.client);
    fireEvent.click(screen.getByTestId("inbox-row-item-1-menu-approve"));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("item-1", 1));
    expect(await screen.findByTestId("inbox-assistant-item-actions-item-1-error")).toBeTruthy();
  });

  it("the revision on screen when the swipe opened", async () => {
    approve.mockResolvedValue(undefined as never);
    const view = renderInbox({ width: 390, touch: true });
    swipe(await screen.findByTestId("inbox-assistant-item-title-item-1"), 40, 380);
    await newRevision(view.client);
    await act(async () => {
      fireEvent.click(screen.getByTestId("inbox-row-item-1-swipe-approve"));
    });
    expect(approve).toHaveBeenCalledWith("item-1", 1);
  });

  it("a new revision empties the decline reason and says so", async () => {
    const view = renderInbox({ width: 390, touch: true });
    swipe(await screen.findByTestId("inbox-assistant-item-title-item-1"), 340, 30);
    fireEvent.click(screen.getByTestId("inbox-row-item-1-swipe-decline"));
    const base = "inbox-row-decline-item-1";
    fireEvent.change(screen.getByTestId(`${base}-decline-reason`), { target: { value: "too long" } });
    expect(screen.queryByTestId(`${base}-decline-cleared`)).toBeNull();
    await newRevision(view.client);
    await waitFor(() => expect(screen.getByTestId(`${base}-decline-reason`)).toHaveValue(""));
    expect(screen.getByTestId(`${base}-decline-cleared`)).toBeTruthy();
    expect(screen.getByTestId(`${base}-decline-submit`)).toBeDisabled();
  });

  it("a change before anything is typed is announced in the open decline form", async () => {
    const view = renderInbox({ width: 390, touch: true });
    swipe(await screen.findByTestId("inbox-assistant-item-title-item-1"), 340, 30);
    fireEvent.click(screen.getByTestId("inbox-row-item-1-swipe-decline"));
    const base = "inbox-row-decline-item-1";
    expect(screen.queryByTestId(`${base}-decline-cleared`)).toBeNull();
    await newRevision(view.client);
    expect((await screen.findByTestId(`${base}-decline-cleared`)).textContent).toContain("since you opened");
  });

  it("a change between opening the menu and choosing Decline is announced too", async () => {
    const view = renderInbox({ width: 390, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-row-item-1-more"));
    await newRevision(view.client);
    fireEvent.click(screen.getByTestId("inbox-row-item-1-menu-decline"));
    expect(await screen.findByTestId("inbox-row-decline-item-1-decline-cleared")).toBeTruthy();
  });

  it("a failed decline from the hover popover shows its error once", async () => {
    decline.mockRejectedValue(new Error("refused"));
    renderInbox();
    const base = "inbox-assistant-item-actions-item-1";
    fireEvent.click(await screen.findByTestId(`${base}-decline`));
    fireEvent.change(screen.getByTestId(`${base}-decline-reason`), { target: { value: "no" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${base}-decline-submit`));
    });
    await screen.findByTestId(`${base}-decline-error`);
    expect(screen.queryByTestId(`${base}-error`)).toBeNull();
  });

  it("a decline form whose row is hidden (folded group, filter) does not pop up again", async () => {
    renderInbox({ width: 390, touch: true });
    swipe(await screen.findByTestId("inbox-assistant-item-title-item-1"), 340, 30);
    fireEvent.click(screen.getByTestId("inbox-row-item-1-swipe-decline"));
    const reason = "inbox-row-decline-item-1-decline-reason";
    const fold = () => fireEvent.click(document.querySelector('[data-testid="inbox-assistant-items-toggle"]')!);
    fold();
    await waitFor(() => expect(screen.queryByTestId(reason)).toBeNull());
    fold();
    await screen.findByTestId("inbox-assistant-item-item-1");
    expect(screen.queryByTestId(reason)).toBeNull();
  });
});

// @covers FR-01.38
describe("Inbox menu and details by device", () => {
  it("Open details leads the menu and opens them, also with a mouse", async () => {
    renderInbox();
    fireEvent.click(await screen.findByTestId("inbox-row-item-1-more"));
    const menu = screen.getByTestId("inbox-row-item-1-menu");
    expect(within(menu).getAllByRole("button")[0].textContent).toBe("Open details");
    fireEvent.click(screen.getByTestId("inbox-row-item-1-menu-details"));
    expect(await screen.findByTestId("inbox-assistant-item-detail-item-1")).toBeTruthy();
  });

  it.each([
    ["a phone held sideways", { width: 844, height: 390, touch: true }, false],
    ["a tablet held sideways", { width: 1180, height: 820, touch: true }, true],
  ])("on %s the details open as a sheet or beside the list", async (_name, viewport, beside) => {
    renderInbox(viewport);
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    const detail = await screen.findByTestId("inbox-assistant-item-detail-item-1");
    expect(detail.closest(".sw-sheet--bottom") === null).toBe(beside);
  });

  it.each([
    ["a phone", { width: 390, height: 844, touch: true }, true],
    ["upright", { width: 820, height: 1180, touch: true }, false],
    ["sideways", { width: 1180, height: 820, touch: true }, false],
  ])("New reminder (%s) is a sheet only on a phone", async (_name, viewport, sheet) => {
    renderInbox(viewport);
    fireEvent.click(await screen.findByTestId("inbox-new-reminder"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.classList.contains("sw-sheet--bottom")).toBe(sheet);
  });

  it("the detail sheet of an upright tablet has the grab handle", async () => {
    renderInbox({ width: 820, height: 1180, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    await screen.findByTestId("inbox-assistant-item-detail-item-1");
    expect(document.querySelector(".sw-sheet--bottom .sw-sheet-grab")).not.toBeNull();
  });

  it("the decline sheet on a phone is as high as its content", async () => {
    renderInbox({ width: 390, touch: true });
    swipe(await screen.findByTestId("inbox-assistant-item-title-item-1"), 340, 30);
    fireEvent.click(screen.getByTestId("inbox-row-item-1-swipe-decline"));
    expect(screen.getByTestId("inbox-row-decline-item-1-decline-panel").getAttribute("data-detent")).toBe("fit");
  });
});
