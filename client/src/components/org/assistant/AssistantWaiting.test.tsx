/*
 * AssistantWaiting.test.tsx — the assistant page's "Waiting for you" and
 * "Doing now" sheets (assistant-sessions WU 14D, AS-19, AS-9): this
 * assistant's open items with the SAME Approve, Decline and Discuss as the
 * Inbox (one shared component, one shared query), and a roster that could not
 * be read said as such instead of "not measured".
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantDoingNow, AssistantWaiting } from "./AssistantSections";
import { approveItem, fetchAssistantItems, type AssistantItemView } from "../../../lib/itemsApi";
import { fetchLeadsRoster } from "../../../lib/orgApi";
import { ApiError } from "../../../lib/externalApi";

vi.mock("../../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/itemsApi")>();
  return { ...actual, fetchAssistantItems: vi.fn(), approveItem: vi.fn(), declineItem: vi.fn() };
});
vi.mock("../../../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/orgApi")>();
  return { ...actual, fetchLeadsRoster: vi.fn() };
});

const items = vi.mocked(fetchAssistantItems);
const approve = vi.mocked(approveItem);
const roster = vi.mocked(fetchLeadsRoster);

const item = (over: Partial<AssistantItemView> = {}): AssistantItemView => ({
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
  work: null, decidedBy: null,
  consentText: null,
  watcher: null,
  ...over,
});

function renderWith(node: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("Waiting for you (WU 14D)", () => {
  // @covers FR-01.71
  it("a list that could never be read says so instead of 'Nothing waits for you'", async () => {
    items.mockRejectedValue(new TypeError("Failed to fetch"));
    renderWith(<AssistantWaiting id="planner" />);
    await screen.findByTestId("assistant-waiting-error");
    expect(screen.queryByTestId("assistant-waiting-none")).toBeNull();
  });

  // @covers FR-01.71
  it("given a content plan waits, the planner opens the full detail before deciding; another assistant's item is not here", async () => {
    items.mockResolvedValue({ items: [item(), item({ itemId: "item-2", assistantId: "writer", assistantName: "Content writer" })] });
    approve.mockResolvedValue({ id: "item-1", kind: "output_approval", state: "approved", result: "approved", outputStatus: "approved" });
    renderWith(<AssistantWaiting id="planner" />);
    const entry = await screen.findByTestId("inbox-assistant-item-item-1");
    expect(entry.textContent).toContain("Content plan");
    expect(screen.queryByTestId("inbox-assistant-item-item-2")).toBeNull();
    expect(within(entry).queryByTestId("inbox-assistant-item-actions-item-1-approve")).toBeNull();
    fireEvent.click(within(entry).getByTestId("inbox-assistant-item-title-item-1"));
    expect(approve).not.toHaveBeenCalled();
    for (const verb of ["approve", "decline", "discuss"]) {
      expect((await screen.findByTestId(`inbox-assistant-item-detail-actions-item-1-${verb}`) as HTMLButtonElement).disabled).toBe(false);
    }
    fireEvent.click(screen.getByTestId("inbox-assistant-item-detail-actions-item-1-approve"));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("item-1", 1));
  });

  // @covers FR-01.71
  it("features the first waiting decision, preserves the others and requires the canonical detail", async () => {
    items.mockResolvedValue({items:[item(),item({itemId:"second",outputName:"Another output"}),item({itemId:"foreign",assistantId:"writer"})]});
    renderWith(<AssistantWaiting id="planner" studioFallback={<p>No work waiting</p>}/>);
    const hero=await screen.findByTestId("inbox-assistant-item-title-item-1");
    expect(screen.getByRole("heading",{name:"Content plan"})).toBeVisible();
    expect(screen.queryByText("No work waiting")).toBeNull();
    expect(screen.queryByTestId("inbox-assistant-item-item-foreign")).toBeNull();
    fireEvent.click(screen.getByText("1 more waiting for you"));
    expect(screen.getByTestId("inbox-assistant-item-second")).toBeVisible();
    fireEvent.click(hero);
    expect(approve).not.toHaveBeenCalled();
    expect(await screen.findByTestId("inbox-assistant-item-detail-actions-item-1-approve")).toBeVisible();
  });

  // @covers FR-01.71
  it("keeps a failed decision read out of the ready state and exposes retry", async () => {
    items.mockRejectedValue(new TypeError("offline"));
    renderWith(<AssistantWaiting id="planner" studioFallback={<p>Ready for work</p>}/>);
    expect(await screen.findByTestId("assistant-waiting-error")).toBeVisible();
    expect(screen.queryByText("Ready for work")).toBeNull();
    items.mockResolvedValue({items:[]});
    fireEvent.click(screen.getByRole("button",{name:"Try again"}));
    expect(await screen.findByText("Ready for work")).toBeVisible();
  });

  // @covers FR-01.71
  it("nothing open says so; a state file that cannot be read is said as such", async () => {
    items.mockResolvedValue({ items: [] });
    const { unmount } = renderWith(<AssistantWaiting id="planner" />);
    expect(await screen.findByTestId("assistant-waiting-none")).toBeTruthy();
    unmount();
    items.mockRejectedValue(new ApiError("leadwright_state_invalid", 502, { error: "leadwright_state_invalid" }));
    renderWith(<AssistantWaiting id="planner" />);
    expect((await screen.findByTestId("assistant-waiting-error")).textContent).toContain("could not be read");
  });
});

describe("Doing now (WU 14D, from the 14B review)", () => {
  // @covers FR-01.71
  it("a roster that could not be read is said as such, not as 'not measured'", async () => {
    roster.mockRejectedValue(new Error("offline"));
    renderWith(<AssistantDoingNow id="planner" />);
    expect(await screen.findByTestId("assistant-doing-now-error")).toBeTruthy();
    expect(screen.queryByTestId("assistant-doing-now-unknown")).toBeNull();
  });

  // @covers FR-01.71
  it("an assistant missing from a roster that was read stays 'not measured'", async () => {
    roster.mockResolvedValue({ leads: [] });
    renderWith(<AssistantDoingNow id="planner" />);
    expect(await screen.findByTestId("assistant-doing-now-unknown")).toBeTruthy();
  });
});
