import { act, render, screen, within, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";

import { OrgDecisionsProposedModal } from "./OrgDecisionsProposedModal";
import { fetchProposedDecisions, countersignDecision, parseProposedDecisions } from "../../lib/orgDecisionsApi";
import { rejectDecision } from "../../lib/orgRejectApi";
import { PENDING_LEARNINGS_KEY } from "../../lib/pendingLearningsApi";
import { assistantChatKey } from "../../lib/assistantChatApi";
import { ApiError } from "../../lib/externalApi";

vi.mock("../../lib/orgDecisionsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/orgDecisionsApi")>();
  return { ...actual, fetchProposedDecisions: vi.fn(), countersignDecision: vi.fn() };
});

vi.mock("../../lib/orgRejectApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/orgRejectApi")>();
  return { ...actual, rejectDecision: vi.fn() };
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
  it("hides a redundant empty proposal panel but keeps skipped-entry warnings visible", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    qc.setQueryData(PENDING_LEARNINGS_KEY, res([]));
    render(<QueryClientProvider client={qc}>
      <OrgDecisionsProposedModal open learningOnly inline hideEmpty assistantId="acme-lead" onOpenChange={() => {}} />
    </QueryClientProvider>);
    expect(screen.queryByRole("region", { name: "Review learnings" })).toBeNull();
    act(() => { qc.setQueryData(PENDING_LEARNINGS_KEY, { entries: [], skipped: { count: 1, leadIds: [] } }); });
    expect(await screen.findByTestId("org-decisions-proposed-skipped")).toHaveTextContent("1 entry");
  });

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
    expect(screen.getByText("Apply learning to")).toBeVisible();
    expect(screen.getByText("Priority",{exact:true})).not.toBeVisible();
    fireEvent.click(screen.getByText("Source and details"));
    expect(screen.getByText("Priority",{exact:true})).toBeVisible();
    expect(screen.getByText("Studio",{exact:true})).toBeVisible();
    expect(screen.queryByText("Earlier context")).toBeNull();
    expect(screen.queryByText("Foreign proposal.")).toBeNull();
    expect(screen.queryByText("Use plain wording.")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Next proposal"}));
    expect(screen.getByText("Keep the main action visible.")).not.toBeVisible();
    expect(screen.getByText("Use plain wording.")).toBeVisible();
    expect(screen.getByText("Shared profile",{exact:true})).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Previous proposal"}));
    expect(screen.getByText("Keep the main action visible.")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Add note"}));
    const note = screen.getByLabelText("Note for the decisions log (optional)");
    fireEvent.change(note,{target:{value:"Retain my draft note."}});
    act(()=>qc.setQueryData(PENDING_LEARNINGS_KEY,res([
      ...proposal("acme-lead",2,"Learning (all leads, importance 2): Use plain wording."),
      ...proposal("acme-lead",1,`Learning (context ${contextId}@3, importance 3): Keep the main action visible.`),
    ])));
    await waitFor(()=>expect(screen.getByText("1 of 2")).toBeVisible());
    expect(note).toHaveValue("Retain my draft note.");
    expect(screen.getByText("Keep the main action visible.")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Next proposal"}));
    act(()=>qc.setQueryData(PENDING_LEARNINGS_KEY,res([
      ...proposal("acme-lead",2,"Learning (all leads, importance 2): Use plain wording."),
      ...proposal("acme-lead",1,`Learning (context ${contextId}@3, importance 3): Keep the changed action visible.`),
    ])));
    fireEvent.click(screen.getByRole("button",{name:"Previous proposal"}));
    expect(await screen.findByText("Keep the changed action visible.")).toBeVisible();
    expect(screen.getByRole("button",{name:/Confirm learning proposal from/})).toBeDisabled();
    expect(screen.getByRole("button",{name:"I have read the new version"})).toBeVisible();
  });

  // @covers FR-01.71
  it("pages linearly through settled receipts even when the first proposal is still open", async () => {
    const entries = [ENTRY, {...ENTRY,timestamp:"2026-08-17T10:00:00.000Z",block:"second",body:"second"}, {...ENTRY,timestamp:"2026-08-17T11:00:00.000Z",block:"third",body:"third"}];
    let pending = entries;
    mockedFetch.mockImplementation(async()=>res(pending));
    mockedCountersign.mockImplementation(async timestamp=>{
      const number=entries.findIndex(entry=>entry.timestamp===timestamp)+1;
      pending=pending.filter(entry=>entry.timestamp!==timestamp);
      return {ok:true,alreadyCountersigned:false,number,adr:`ADR-000${number}`,edited:false};
    });
    const qc = new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={qc}><OrgDecisionsProposedModal open inline assistantId="acme-lead" onOpenChange={()=>{}} /></QueryClientProvider>);
    await screen.findByText("1 of 3");
    const next=()=>fireEvent.click(screen.getByRole("button",{name:"Next proposal"}));
    const previous=()=>fireEvent.click(screen.getByRole("button",{name:"Previous proposal"}));
    next();
    fireEvent.click(screen.getByTestId(`org-decisions-proposed-countersign-${entries[1].timestamp}|acme-lead|0`));
    await waitFor(()=>expect(screen.getByText(/ADR-0002/)).toBeVisible());
    next();
    fireEvent.click(screen.getByTestId(`org-decisions-proposed-countersign-${entries[2].timestamp}|acme-lead|0`));
    await waitFor(()=>expect(screen.getByText(/ADR-0003/)).toBeVisible());
    expect(screen.getByRole("button",{name:"Next proposal"})).toBeDisabled();
    previous(); previous();
    expect(screen.getByText("1 of 3")).toBeVisible();
    next(); next();
    expect(screen.getByText(/ADR-0003/)).toBeVisible();
    expect(screen.getByRole("button",{name:"Next proposal"})).toBeDisabled();
  });

  // @covers FR-01.71
  it("continues to the next surviving proposal after rejection, or the previous receipt at the end", async () => {
    const entries = Array.from({length:5},(_,index)=>({
      ...ENTRY, timestamp:`2026-08-17T1${index}:00:00.000Z`, block:`Proposal ${index+1}`, body:`Proposal ${index+1}`,
    }));
    let pending = entries;
    mockedFetch.mockImplementation(async()=>res(pending));
    mockedCountersign.mockImplementation(async timestamp=>{
      const number=entries.findIndex(entry=>entry.timestamp===timestamp)+1;
      pending=pending.filter(entry=>entry.timestamp!==timestamp);
      return {ok:true,alreadyCountersigned:false,number,adr:`ADR-000${number}`,edited:false};
    });
    vi.mocked(rejectDecision).mockImplementation(async timestamp=>{
      pending=pending.filter(entry=>entry.timestamp!==timestamp);
      return {ok:true,alreadyRejected:false,recorded:true};
    });
    const qc = new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={qc}><OrgDecisionsProposedModal open inline assistantId="acme-lead" onOpenChange={()=>{}} /></QueryClientProvider>);
    await screen.findByText("1 of 5");
    const next=()=>fireEvent.click(screen.getByRole("button",{name:"Next proposal"}));
    for(const index of [1,2]){
      next();
      fireEvent.click(screen.getByTestId(`org-decisions-proposed-countersign-${entries[index].timestamp}|acme-lead|0`));
      await waitFor(()=>expect(screen.getByText(`Countersigned as ADR-000${index+1}.`)).toBeVisible());
    }
    next();
    const reject=async (index:number)=>{
      fireEvent.click(screen.getByTestId(`org-decisions-proposed-reject-${entries[index].timestamp}|acme-lead|0`));
      fireEvent.click(screen.getByRole("button",{name:"Confirm reject"}));
      await waitFor(()=>expect(vi.mocked(rejectDecision)).toHaveBeenCalledWith(entries[index].timestamp,"acme-lead","",expect.any(String)));
    };
    await reject(3);
    await waitFor(()=>expect(screen.getByText("4 of 4")).toBeVisible());
    expect(screen.getByTestId(`org-decisions-proposed-entry-${entries[4].timestamp}|acme-lead|0`)).toBeVisible();
    await reject(4);
    await waitFor(()=>expect(screen.getByText("Countersigned as ADR-0003.")).toBeVisible());
    expect(screen.getByRole("button",{name:"Next proposal"})).toBeDisabled();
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
