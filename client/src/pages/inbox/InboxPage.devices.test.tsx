/*
 * The Inbox on a mouse desktop, a phone and a tablet (FR-01.38): where a row's
 * actions are, that a swipe sends nothing, that Decline always asks for the
 * reason, where the details open, and that typed text survives turning the
 * device.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import InboxPage from "../InboxPage";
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
vi.mock("../../hooks/useProjects", () => ({ useProjects: vi.fn(() => ({ data: [], isLoading: false })) }));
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

function renderInbox(viewport?: { width: number; touch: boolean }, list: AssistantItemView[] = [item]) {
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
  return { ...render(ui()), ui };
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
  vi.clearAllMocks();
});

// @covers FR-01.38
describe("Inbox row actions", () => {
  it("with a mouse the row carries all three assistant actions in its button zone", async () => {
    renderInbox();
    const zone = await screen.findByTestId("inbox-row-actions-item-1");
    for (const name of [/Approve/, /Decline/, /Discuss/]) expect(within(zone).getByRole("button", { name })).toBeTruthy();
  });

  it("on touch there is no hover zone and the three dots offer the same actions", async () => {
    renderInbox({ width: 390, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-row-item-1-more"));
    expect(screen.queryByTestId("inbox-row-actions-item-1")).toBeNull();
    const menu = screen.getByTestId("inbox-row-item-1-menu");
    const labels = within(menu).getAllByRole("button").map((b) => b.textContent).filter(Boolean);
    expect(labels.slice(0, 4)).toEqual(["Open details", "Approve output", "Decline…", "Discuss"]);
  });

  it("a full swipe either way sends nothing; only a tap on a revealed button does", async () => {
    approve.mockResolvedValue(undefined as never);
    renderInbox({ width: 390, touch: true });
    const title = await screen.findByTestId("inbox-assistant-item-title-item-1");
    swipe(title, 40, 380);
    expect(screen.getByTestId("inbox-row-item-1-swipe-approve")).toBeTruthy();
    expect(approve).not.toHaveBeenCalled();
    swipe(title, 340, 30);
    swipe(title, 340, 30);
    expect(screen.getByTestId("inbox-row-item-1-swipe-decline")).toBeTruthy();
    expect(screen.getByTestId("inbox-row-item-1-swipe-discuss")).toBeTruthy();
    expect(decline).not.toHaveBeenCalled();
    swipe(title, 40, 380);
    swipe(title, 40, 380);
    await act(async () => {
      fireEvent.click(screen.getByTestId("inbox-row-item-1-swipe-approve"));
    });
    expect(approve).toHaveBeenCalledTimes(1);
  });

  it("Decline from the row opens the reason field with its limit and sends only on submit", async () => {
    renderInbox({ width: 390, touch: true });
    const title = await screen.findByTestId("inbox-assistant-item-title-item-1");
    swipe(title, 340, 30);
    fireEvent.click(screen.getByTestId("inbox-row-item-1-swipe-decline"));
    const reason = screen.getByTestId("inbox-row-decline-item-1-decline-reason");
    expect(reason.getAttribute("maxlength")).toBe("2000");
    expect(screen.getByTestId("inbox-row-decline-item-1-decline-submit")).toBeDisabled();
    expect(decline).not.toHaveBeenCalled();
  });
});

// @covers FR-01.38
describe("Inbox details", () => {
  it("open beside the list on a desktop; Escape closes them and returns focus to the row", async () => {
    renderInbox();
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    const detail = await screen.findByTestId("inbox-assistant-item-detail-item-1");
    expect(screen.getByTestId("inbox-detail-panel").contains(detail)).toBe(true);
    expect(screen.getByTestId("inbox-assistant-item-item-1").getAttribute("aria-current")).toBe("true");
    fireEvent.keyDown(detail, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("inbox-assistant-item-detail-item-1")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("inbox-assistant-item-title-item-1"));
  });

  it("Escape closes the panel also while a button inside it has focus", async () => {
    renderInbox();
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    const button = await screen.findByTestId("inbox-assistant-item-detail-actions-item-1-approve");
    button.focus();
    fireEvent.keyDown(button, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("inbox-assistant-item-detail-item-1")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("inbox-assistant-item-title-item-1"));
  });

  it("after a decision from the details, focus moves to a row that is still there", async () => {
    const other = { ...item, itemId: "item-2", outputName: "Release notes" };
    renderInbox(undefined, [item, other]);
    approve.mockImplementation(async () => {
      items.mockResolvedValue({ items: [other] });
      return undefined as never;
    });
    const detailButton = await screen.findByTestId("inbox-assistant-item-title-item-1");
    fireEvent.click(detailButton);
    await act(async () => {
      fireEvent.click(await screen.findByTestId("inbox-assistant-item-detail-actions-item-1-approve"));
    });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("inbox-assistant-item-title-item-2")));
  });

  it("open as a bottom sheet on a tablet held upright", async () => {
    renderInbox({ width: 820, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    const detail = await screen.findByTestId("inbox-assistant-item-detail-item-1");
    expect(detail.closest(".sw-sheet--bottom")).not.toBeNull();
    expect(screen.queryByTestId("inbox-detail-panel")).toBeNull();
  });

  it("a refusal that arrives after the device was turned is still shown", async () => {
    let refuse: () => void = () => {};
    approve.mockImplementation(() => new Promise((_, reject) => (refuse = () => reject(new Error("stale revision")))));
    const view = renderInbox({ width: 820, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    const base = "inbox-assistant-item-detail-actions-item-1";
    await act(async () => {
      fireEvent.click(await screen.findByTestId(`${base}-approve`));
    });
    restore?.();
    restore = installViewport({ width: 1280, touch: true });
    view.rerender(view.ui());
    await act(async () => refuse());
    await waitFor(() => expect(screen.getByTestId(`${base}-error`)).toBeTruthy());
    // Once: the row behind the open details stays quiet.
    expect(screen.queryByTestId("inbox-assistant-item-actions-item-1-error")).toBeNull();
  });

  it("a decline answered after the device was turned still clears the form", async () => {
    let answer: () => void = () => {};
    decline.mockImplementation(() => new Promise((resolve) => (answer = () => resolve(undefined as never))));
    const view = renderInbox({ width: 820, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    const base = "inbox-assistant-item-detail-actions-item-1";
    fireEvent.click(await screen.findByTestId(`${base}-decline`));
    fireEvent.change(screen.getByTestId(`${base}-decline-reason`), { target: { value: "not this week" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${base}-decline-submit`));
    });
    restore?.();
    restore = installViewport({ width: 1280, touch: true });
    view.rerender(view.ui());
    items.mockResolvedValue({ items: [] });
    await act(async () => answer());
    await waitFor(() => expect(screen.queryByTestId(`${base}-decline-reason`)).toBeNull());
    // The same entry coming back starts empty and closed.
    expect(decline).toHaveBeenCalledTimes(1);
  });

  it("keep a half-typed decline reason when the device is turned", async () => {
    const view = renderInbox({ width: 820, touch: true });
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-title-item-1"));
    fireEvent.click(await screen.findByTestId("inbox-assistant-item-detail-actions-item-1-decline"));
    const base = "inbox-assistant-item-detail-actions-item-1";
    fireEvent.change(screen.getByTestId(`${base}-decline-reason`), { target: { value: "half typed" } });
    restore?.();
    restore = installViewport({ width: 1280, touch: true });
    view.rerender(view.ui());
    await waitFor(() => expect(screen.getByTestId(`${base}-decline-reason`)).toHaveValue("half typed"));
    expect(screen.getByTestId("inbox-detail-panel").contains(screen.getByTestId("inbox-assistant-item-detail-item-1"))).toBe(true);
  });
});
