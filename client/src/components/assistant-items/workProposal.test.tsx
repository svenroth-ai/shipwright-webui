/*
 * workProposal.test.tsx — a proposal to start a work session (FR-01.82): it
 * reads "Start session", its text appears once and in full, and Approve is not
 * available when the command does not match.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { AssistantItemRow } from "./AssistantItemRow";
import { AssistantItemDialog } from "./AssistantItemDialog";
import { AssistantWaiting } from "../org/assistant/AssistantSections";
import type { AssistantItemView } from "../../lib/itemsApi";
import { approveLabel, canApprove, itemSentence } from "./assistantItemModel";

const state = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock("./useAssistantItems", () => ({ useAssistantItems: () => ({ items: state.items, error: null, isPending: false, unread: false }) }));

const COMMAND = "/shipwright-iterate --autonomous Check every handler for a missing timeout.";
const proposal = (over: Partial<AssistantItemView> = {}): AssistantItemView => ({
  itemId: "item-1",
  rev: 1,
  kind: "task_proposal",
  assistantId: "ada",
  assistantName: "Ada",
  at: "2026-12-07T10:00:00Z",
  reason: `Proposed work\n${COMMAND}`,
  outputName: null,
  sessionTaskId: null,
  messageText: `If you approve, a session can be started.\n\nProposed work\n${COMMAND}`,
  messageToName: null,
  watcher: null,
  work: "startable",
  decidedBy: null,
  consentText: null,
  ...over,
});

const surfaces: Array<[string, (item: AssistantItemView) => React.ReactElement]> = [
  ["the Inbox row", (item) => <AssistantItemRow item={item} onOpen={() => undefined} />],
  ["the detail sheet", (item) => <AssistantItemDialog item={item} onClose={() => undefined} />],
  ["the assistant page", () => <AssistantWaiting id="ada" />],
];

function show(ui: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}
const occurrences = () => (document.body.textContent ?? "").split(COMMAND).length - 1;

describe("a work proposal", () => {
  // @covers FR-01.82
  it("reads Start session and says that approving can start one; an ordinary proposal keeps Create task", () => {
    expect(approveLabel(proposal())).toBe("Start session");
    expect(itemSentence(proposal())).toContain("Approving can start a session");
    expect(approveLabel(proposal({ work: null, messageText: null }))).toBe("Create task");
  });

  // @covers FR-01.82
  it.each(surfaces)("shows its text exactly once on %s", (_name, surface) => {
    state.items = [proposal()];
    show(surface(proposal()));
    if (_name === "the assistant page") {
      expect(occurrences()).toBe(0);
      expect(screen.queryByRole("button", {name:"Approve: Start session"})).toBeNull();
      fireEvent.click(screen.getByTestId("inbox-assistant-item-title-item-1"));
    }
    expect(occurrences()).toBe(1);
    expect(screen.getByRole("button", { name: "Approve: Start session" })).toHaveProperty("disabled", false);
  });

  // @covers FR-01.82
  it.each(surfaces)("offers no Approve on %s when the command does not match", (_name, surface) => {
    const item = proposal({ work: "mismatch", messageText: "The command of this proposal cannot be shown." });
    state.items = [item];
    show(surface(item));
    if (_name === "the assistant page") fireEvent.click(screen.getByTestId("inbox-assistant-item-title-item-1"));
    expect(canApprove(item)).toBe(false);
    expect(screen.getByRole("button", { name: "Approve: Start session" })).toHaveProperty("disabled", true);
    expect(occurrences()).toBe(0);
    expect(document.body.textContent).toContain("could not be checked");
  });
});
