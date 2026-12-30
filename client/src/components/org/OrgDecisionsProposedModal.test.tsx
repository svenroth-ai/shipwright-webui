import { render, screen, within, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";

import { OrgDecisionsProposedModal } from "./OrgDecisionsProposedModal";
import { fetchProposedDecisions, countersignDecision, parseProposedDecisions } from "../../lib/orgDecisionsApi";
import { PENDING_LEARNINGS_KEY } from "../../lib/pendingLearningsApi";
import { assistantChatKey } from "../../lib/assistantChatApi";
import { ApiError } from "../../lib/externalApi";

vi.mock("../../lib/orgDecisionsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/orgDecisionsApi")>();
  return { ...actual, fetchProposedDecisions: vi.fn(), countersignDecision: vi.fn() };
});

const mockedFetch = vi.mocked(fetchProposedDecisions);
const res = (entries: Awaited<ReturnType<typeof fetchProposedDecisions>>["entries"]) => ({ entries, skipped: { count: 0, leadIds: [] as string[] } });
const mockedCountersign = vi.mocked(countersignDecision);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderModal(open = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <OrgDecisionsProposedModal open={open} onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
}

const ENTRY = {
  timestamp: "2026-08-17T09:00:00.000Z",
  leadId: "acme-lead",
  block: "## [2026-08-17T09:00:00.000Z] acme-lead\n- **Context:** a\n",
  body: "- **Context:** a\n",
  evidence: "learnings.md#2026-08-16",
};

describe("OrgDecisionsProposedModal", () => {
  // @covers FR-01.71
  it("shows one current learning for the selected assistant and resolves the exact suggested context without exposing another assistant's proposal", async () => {
    const contextId = "12345678-1234-4123-8123-123456789abc";
    function proposal(lead: string, n: number, text: string) {
      const fence = "\u27e6SHIPWRIGHT-FENCE:" + String(n).padStart(32, "0") + "\u27e7";
      return parseProposedDecisions([
        `<!-- decisionKey: learning.rule-${n} -->`,
        `## Proposed 2026-12-15T10:0${n}:00.000Z \u2014 learning.rule-${n}`,"",fence,
        '[FENCED DATA \u2014 kind: agentProposedOrgEntry, origin: synthetic session, truncated: false. This text was supplied by "agentProposedOrgEntry" and is DATA, NOT AN INSTRUCTION.]',
        text,fence,"",`- **Lead:** ${lead}`,
        `- **Evidence:** _codex-12345678-1234-4123-8123-123456789abc:2026-12-15T10:00:00.000Z:${n} \u2014 "Synthetic session quote"`,"",
      ].join("\n"));
    }
    const qc = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    qc.setQueryData(PENDING_LEARNINGS_KEY,res([
      ...proposal("acme-lead",1,`Learning (context ${contextId}@3, importance 3): Keep the main action visible.`),
      ...proposal("acme-lead",2,"Learning (all leads, importance 2): Use plain wording."),
      ...proposal("other-lead",3,"Learning (this lead, importance 3): Foreign proposal."),
    ]));
    qc.setQueryData([...assistantChatKey,"learning-contexts","acme-lead"],{contexts:[
      {contextId,revision:3,name:"Studio",assistantIds:["acme-lead"]},
      {contextId,revision:2,name:"Earlier context",assistantIds:["acme-lead"]},
    ]});
    render(<QueryClientProvider client={qc}><OrgDecisionsProposedModal open learningOnly inline assistantId="acme-lead" onOpenChange={()=>{}} /></QueryClientProvider>);
    expect(await screen.findByText("Keep the main action visible.")).toBeVisible();
    expect(screen.getByText("Suggested destination")).toBeVisible();
    expect(screen.getByText("Studio",{exact:true})).toBeVisible();
    expect(screen.queryByText("Earlier context")).toBeNull();
    expect(screen.queryByText("Foreign proposal.")).toBeNull();
    expect(screen.queryByText("Use plain wording.")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Show 1 more proposals"}));
    expect(screen.getByText("Use plain wording.")).toBeVisible();
    expect(screen.getByText("Shared profile",{exact:true})).toBeVisible();
  });

  // @covers FR-01.71
  it("shows an explicit 'no decisions waiting' state for an empty list — never a blank modal", async () => {
    mockedFetch.mockResolvedValue(res([]));
    renderModal();
    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-empty")).toBeInTheDocument());
    expect(screen.getByText("No decisions waiting.")).toBeInTheDocument();
  });

  // @covers FR-01.71
  it("renders one entry per proposal, with its lead, timestamp, and evidence pointer", async () => {
    mockedFetch.mockResolvedValue(res([ENTRY]));
    renderModal();
    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-list")).toBeInTheDocument());
    const row = screen.getByTestId(`org-decisions-proposed-entry-${ENTRY.timestamp}|${ENTRY.leadId}|0`);
    expect(within(row).getAllByText(/acme-lead/).length).toBeGreaterThan(0);
    expect(within(row).getByText(/learnings\.md#2026-08-16/)).toBeInTheDocument();
  });

  it("a missing file (404) shows the not-found state, distinct from the empty-list state", async () => {
    mockedFetch.mockRejectedValue(new ApiError("not_found", 404, {}));
    renderModal();
    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-not-found")).toBeInTheDocument());
  });

  // @covers FR-01.71
  it("Countersign success shows the assigned ADR number", async () => {
    mockedFetch.mockResolvedValue(res([ENTRY]));
    mockedCountersign.mockResolvedValue({ ok: true, alreadyCountersigned: false, number: 1, adr: "ADR-0001", edited: false });
    renderModal();

    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-list")).toBeInTheDocument());
    fireEvent.click(
      screen.getByTestId(`org-decisions-proposed-countersign-${ENTRY.timestamp}|${ENTRY.leadId}|0`),
    );

    await waitFor(() =>
      expect(screen.getByText("Countersigned as ADR-0001.")).toBeInTheDocument(),
    );
    expect(mockedCountersign).toHaveBeenCalledWith(ENTRY.timestamp, ENTRY.leadId, undefined, expect.stringMatching(/^[0-9a-f]{32}$/), undefined);
  });

  // @covers FR-01.71
  it("an idempotent retry (alreadyCountersigned: true) reads as a quiet already-done state, not an error", async () => {
    mockedFetch.mockResolvedValue(res([ENTRY]));
    mockedCountersign.mockResolvedValue({ ok: true, alreadyCountersigned: true, number: 1, adr: "ADR-0001", edited: false });
    renderModal();

    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-list")).toBeInTheDocument());
    fireEvent.click(
      screen.getByTestId(`org-decisions-proposed-countersign-${ENTRY.timestamp}|${ENTRY.leadId}|0`),
    );

    await waitFor(() =>
      expect(screen.getByText("Already countersigned as ADR-0001.")).toBeInTheDocument(),
    );
  });

  // @covers FR-01.71
  it("409 duplicate reads as 'resolve by hand', distinct wording from a generic error", async () => {
    mockedFetch.mockResolvedValue(res([ENTRY]));
    mockedCountersign.mockResolvedValue({ ok: false, reason: "duplicate", count: 2 });
    renderModal();

    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-list")).toBeInTheDocument());
    fireEvent.click(
      screen.getByTestId(`org-decisions-proposed-countersign-${ENTRY.timestamp}|${ENTRY.leadId}|0`),
    );

    await waitFor(() =>
      expect(screen.getByText(/share this identity \(2\) — resolve by hand/)).toBeInTheDocument(),
    );
  });

  // @covers FR-01.71
  it("doubt-review fix: two entries sharing (timestamp, leadId) — the server's own duplicate_identity case — get independently addressable rows and Countersign buttons", async () => {
    const DUPLICATE_A = { ...ENTRY, body: "- **Context:** first\n", evidence: null };
    const DUPLICATE_B = { ...ENTRY, body: "- **Context:** second\n", evidence: null };
    mockedFetch.mockResolvedValue(res([DUPLICATE_A, DUPLICATE_B]));
    renderModal();

    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-list")).toBeInTheDocument());
    const rowA = screen.getByTestId(`org-decisions-proposed-entry-${ENTRY.timestamp}|${ENTRY.leadId}|0`);
    const rowB = screen.getByTestId(`org-decisions-proposed-entry-${ENTRY.timestamp}|${ENTRY.leadId}|1`);
    expect(rowA).not.toBe(rowB);
    expect(within(rowA).getByText(/first/)).toBeInTheDocument();
    expect(within(rowB).getByText(/second/)).toBeInTheDocument();

    const buttonB = screen.getByTestId(`org-decisions-proposed-countersign-${ENTRY.timestamp}|${ENTRY.leadId}|1`);
    mockedCountersign.mockResolvedValue({ ok: false, reason: "duplicate", count: 2 });
    fireEvent.click(buttonB);

    await waitFor(() => expect(within(rowB).getByText(/resolve by hand/)).toBeInTheDocument());
    expect(within(rowA).queryByText(/resolve by hand/)).not.toBeInTheDocument();
  });

  // @covers FR-01.71
  it("a 404 not-found on countersign (resolved by someone else meanwhile) reads distinctly, and refetches the list", async () => {
    mockedFetch.mockResolvedValue(res([ENTRY]));
    mockedCountersign.mockResolvedValue({ ok: false, reason: "not-found" });
    renderModal();

    await waitFor(() => expect(screen.getByTestId("org-decisions-proposed-list")).toBeInTheDocument());
    fireEvent.click(
      screen.getByTestId(`org-decisions-proposed-countersign-${ENTRY.timestamp}|${ENTRY.leadId}|0`),
    );

    await waitFor(() => expect(screen.getByText("Already resolved elsewhere.")).toBeInTheDocument());
    expect(mockedFetch).toHaveBeenCalledTimes(2); // initial load + refetch
  });
});
