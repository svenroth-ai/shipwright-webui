/*
 * Inbox teaching empty state (A07 / FR-01.50).
 *
 * Standalone from InboxPage.test.tsx (which is at its bloat ceiling). Only the
 * empty case is exercised here, so a minimal all-empty hook mock suffices — no
 * task/item fixtures. Asserts the AC1 shape: verbatim heading + sentence, the
 * "approval gate" glossary tooltip, and EXACTLY one call to action.
 */
import { describe, it, expect, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import InboxPage from "./InboxPage";
import { ORG_CHART_QUERY_KEY } from "../hooks/useOrgChart";
import { LeadwrightAbsentError } from "../lib/orgApi";
import { PENDING_LEARNINGS_KEY } from "../lib/pendingLearningsApi";
import type { ProposedDecisionsResult } from "../lib/orgDecisionsApi";
import { glossaryLookup } from "../lib/glossary";

vi.mock("../hooks/useExternalInbox", () => ({
  useExternalInbox: vi.fn(() => ({ data: [], isLoading: false })),
}));
vi.mock("../hooks/useExternalTasks", () => ({
  useExternalTasks: vi.fn(() => ({ data: [], isLoading: false })),
}));
// reminders-webui W3: the page also reads what is due; these tests are about the session entries, so nothing is due.
vi.mock("../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../hooks/useReminders")>()),
  useRemindersDue: vi.fn(() => ({ data: { projects: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
}));
vi.mock("../hooks/useReminderMail", () => { const r = { isPending: false, data: undefined }; return { useReminderMail: () => r }; });
vi.mock("../hooks/useProjects", () => ({
  useProjects: vi.fn(() => ({ data: [], isLoading: false })),
}));
vi.mock("../components/assistant-items/useAssistantItems", () => { const r = { items: [], error: null, isPending: false, unread: false, readAt: 0 }; return { useAssistantItems: () => r }; }); // FR-01.64: the Inbox waits for every source
vi.mock("./inbox/FoldReminders", async (o) => { const r = { reminders: [], error: null, isPending: false }; return { ...(await o<typeof import("./inbox/FoldReminders")>()), useFoldReminders: () => r }; });
vi.mock("../hooks/useLaunchTask", () => ({
  useLaunchTask: vi.fn(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })),
}));

function renderPage(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// @covers FR-01.50
describe("InboxPage teaching empty state (A07 / FR-01.50)", () => {
  it("shows the verbatim heading + teaching sentence", () => {
    renderPage();
    expect(screen.getByText("Your inbox is clear")).toBeInTheDocument();
    expect(screen.getByTestId("inbox-empty-sentence")).toHaveTextContent(
      "When Shipwright needs a decision from you mid-run — a question, or an approval gate — it lands here so you never have to watch the terminal. Nothing is waiting right now.",
    );
  });

  it("glosses 'approval gate' with its glossary explanation (tooltip)", () => {
    renderPage();
    const gloss = screen.getByTestId("inbox-empty-gloss-approval-gate");
    expect(gloss).toHaveTextContent("approval gate");
    expect(gloss).toHaveAttribute("title", glossaryLookup("approval gate"));
  });

  it("drops cached learning rows and counts when the organization disappears", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(ORG_CHART_QUERY_KEY, { leads: {} });
    qc.setQueryData(PENDING_LEARNINGS_KEY, {
      entries: [{
        leadId: "planner",
        timestamp: "2026-12-15T10:01:00.000Z",
        block: "## [2026-12-15T10:01:00.000Z] planner\nKeep synthetic summaries short.",
        body: "Keep synthetic summaries short.",
        evidence: null,
      }],
      skipped: { count: 0, leadIds: [] },
      ambiguous: 1,
    } satisfies ProposedDecisionsResult);
    renderPage(qc);
    expect(screen.getByTestId("inbox-pending-learnings")).toBeVisible();
    expect(screen.getByTestId("inbox-header-count")).toHaveTextContent("(1 open)");
    await act(async () => {
      await qc.fetchQuery({ queryKey: ORG_CHART_QUERY_KEY, staleTime: 0, queryFn: async () => {
        throw new LeadwrightAbsentError();
      } }).catch(() => undefined);
    });
    await waitFor(() => expect(screen.queryByTestId("inbox-pending-learnings")).toBeNull());
    expect(screen.getByTestId("inbox-header-count")).toHaveTextContent("(0 open)");
    expect(screen.getByText("Your inbox is clear")).toBeVisible();
  });

  it("offers EXACTLY one call to action", () => {
    renderPage();
    const empty = screen.getByTestId("inbox-empty");
    expect(within(empty).getAllByRole("button")).toHaveLength(1);
    expect(screen.getByTestId("inbox-empty-cta")).toBeInTheDocument();
  });
});
