import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation, type Location } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AssistantPage from "./AssistantPage";
import { fetchLeadAuditLog, fetchLeadLearnings, fetchLeadsRoster, fetchOrgChart, LeadwrightAbsentError } from "../lib/orgApi";
import { fetchAssistantControl, fetchAssistantSkillOverview, fetchAssistantPage, fetchAssistantSkillText, type AssistantPageView } from "../lib/assistantApi";
import { ApiError } from "../lib/externalApi";
import { installViewport } from "../test/viewport";
import { fetchLearningList } from "../lib/learningsApi";
import { fetchAssistantMessages } from "../lib/itemsApi";
import { listWakeTasks } from "../lib/wakeTasks";
vi.mock("../lib/itemsApi", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/itemsApi")>(), fetchAssistantMessages: vi.fn(),
}));
vi.mock("../lib/wakeTasks", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/wakeTasks")>(), listWakeTasks: vi.fn(),
}));

vi.mock("../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/orgApi")>();
  return { ...actual, fetchOrgChart: vi.fn(), fetchLeadsRoster: vi.fn(), fetchLeadLearnings: vi.fn(), fetchLeadAuditLog: vi.fn() };
});
vi.mock("../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/learningsApi")>();
  return { ...actual, fetchLearningList: vi.fn(), reconcileLearnings: vi.fn().mockResolvedValue({ promoted: 0, pending: 0, tooLong: 0 }) };
});
vi.mock("../lib/assistantApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/assistantApi")>();
  return { ...actual, fetchAssistantPage: vi.fn(), fetchAssistantSkillText: vi.fn(), fetchAssistantControl: vi.fn(), fetchAssistantSkillOverview: vi.fn() };
});

const chart = vi.mocked(fetchOrgChart);
const audit = vi.mocked(fetchLeadAuditLog);
const roster = vi.mocked(fetchLeadsRoster);
const learnings = vi.mocked(fetchLeadLearnings);
const learningList = vi.mocked(fetchLearningList);
const page = vi.mocked(fetchAssistantPage);
const skill = vi.mocked(fetchAssistantSkillText);
const control = vi.mocked(fetchAssistantControl);
const overview = vi.mocked(fetchAssistantSkillOverview);

function finished(n: number): AssistantPageView["finished"] {
  return Array.from({ length: n }, (_, i) => ({
    id: `o${n - i}`,
    name: "content plan",
    ref: `plan-${n - i}.md`,
    status: i === 2 ? ("rejected" as const) : ("approved" as const),
    at: `2026-11-${String(n - i).padStart(2, "0")}T08:00:00Z`,
    reason: i === 2 ? "too much video" : null,
  }));
}

function view(over: Partial<AssistantPageView> = {}): AssistantPageView {
  return {
    id: "planner",
    rev: 4,
    name: "Content planner",
    skill: "content-planner",
    reportsTo: null,
    manages: [
      { id: "writer", name: "Content writer" },
      { id: "publisher", name: "Content publisher" },
    ],
    stage: "proposes",
    status: "active",
    wake: { schedule: "0 8 * * 1-5", event: null, from: null },
    output: "content plan",
    approver: null,
    trustsApprover: false,
    approvedInARow: null,
    readRoots: [],
    writeRoots: ["C:/content/drafts"],
    budgetUsd: 20,
    finished: finished(12),
    finishedError: null,
    ...over,
    finishedTotal: over.finishedTotal ?? (over.finished ?? finished(12)).length,
  };
}

function setup({ pageView = view(), underControl = false }: { pageView?: AssistantPageView; underControl?: boolean } = {}) {
  chart.mockResolvedValue({
    version: 1,
    po: "you",
    leads: { planner: { domain: "planner", name: "Content planner", reports_to: null, manages: [], skill: "content-planner", stage: "proposes", status: "active", output: "content plan", wake: { schedule: "0 8 * * 1-5", event: null, from: null } } },
  });
  roster.mockResolvedValue({ leads: [] });
  audit.mockResolvedValue({entries: [], total: 0, nextCursor: null});
  vi.mocked(fetchAssistantMessages).mockResolvedValue({messages:[],total:0});
  vi.mocked(listWakeTasks).mockResolvedValue([]);
  learnings.mockResolvedValue("- A post says what you gain.\n");
  learningList.mockResolvedValue({ lines: [{ line: 1, text: "- A post says what you gain.", hash: "0123456789abcdef", folded: false, valid: true }], unfolded: 1, listHash: "0123456789abcdef", remind: false });
  page.mockResolvedValue(pageView);
  control.mockResolvedValue({ underControl, changedSinceControl: false });
  overview.mockResolvedValue({ skill: pageView.skill, baseline: underControl ? "present" : "absent", capabilitiesExcerpt: false,
    intent: { purpose: "Plan the week.", capabilities: [{ id: "CAP-1", text: "Organise topics." }],
      scenarios: [], nonGoals: [{ id: "NG-1", text: "Publishing is outside scope." }], source: "derived" } });
  skill.mockResolvedValue("# Content planner\n\nPlans the week.");
}

function InboxRoute() {
  return <p data-testid="inbox-route">{useLocation().search}</p>;
}

function renderPage(path: string | Partial<Location> = "/org/assistants/planner", previous?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={previous ? [previous, path] : [path]}>
        <Routes>
          <Route path="/org/assistants/:assistantId" element={<AssistantPage />} />
          <Route path="/org" element={<p data-testid="org-route">Org</p>} />
          <Route path="/inbox" element={<InboxRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("AssistantPage (assistant-sessions WU 14B, AS-9)", () => {
  // @covers FR-01.71
  it("opens a separate activity view from the footer, shows all outputs and returns focus", async () => {
    setup();
    renderPage();
    const opener = await screen.findByTestId("assistant-open-activity");
    expect(screen.queryByTestId("assistant-finished")).toBeNull();
    fireEvent.click(opener);
    const dialog = await screen.findByTestId("assistant-activity-dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Outputs" }));
    expect(within(dialog).getAllByTestId("assistant-finished-row")).toHaveLength(12);
    expect(within(dialog).getByText(/too much video/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Back to assistant" }));
    await waitFor(() => expect(screen.queryByTestId("assistant-activity-dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });


  // @covers FR-01.71
  it("groups real timeline records by day, discloses details and filters messages without duplicates", async () => {
    setup();
    const entries = [
      {kind:"wake_start_refused", ts:"2026-12-02T09:00:00Z", data:{reason:"folder_untrusted",taskId:"private-fixture-id"}},
      {kind:"item_executed",ts:"2026-12-02T08:00:00Z",summary:"Reviewed an output",data:{outcome:"done"}},
      {kind:"session_summary",ts:"2026-12-01T10:00:00Z",summary:"Prepared the draft."},
      {kind:"constructor",ts:"2026-12-01T09:00:00Z",data:{reason:"__proto__",outcome:"unchanged"}},
      null,
    ].map(parsed=>({parsed,raw:JSON.stringify(parsed)}));
    audit.mockResolvedValue({entries,total:entries.length,nextCursor:null});
    vi.mocked(fetchAssistantMessages).mockResolvedValue({total:1,messages:[{id:"m1",fromId:"planner",fromName:"Content planner",toId:"writer",toName:"Content writer",about:null,text:"Can we review the draft?",at:"2026-12-01T08:00:00Z",round:1,state:"sent"}]});
    renderPage();
    expect(audit).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId("assistant-open-activity"));
    const dialog=await screen.findByTestId("assistant-activity-dialog");
    const rows=await within(dialog).findAllByTestId("assistant-history-event");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("Automatic work could not start");
    expect(rows[0]).toHaveTextContent("The task folder was not trusted.");
    expect(rows[0]).toHaveTextContent("Check the current settings or task before trying again.");
    expect(rows[1]).toHaveTextContent("Result: Completed");
    expect(rows[1].querySelector("p")?.textContent).not.toContain("Reviewed an output");
    expect(rows[2]).toHaveTextContent("Prepared the draft.");
    expect(rows[3]).toHaveTextContent("Other recorded activity");
    expect(rows[4]).toHaveTextContent("Activity entry could not be read");
    expect(dialog.querySelectorAll(".assistant-activity-day")).toHaveLength(3);
    const details=rows[0].querySelector("details")!;
    expect(details).not.toHaveAttribute("open");
    fireEvent.click(within(rows[0]).getByText("Details"));
    expect(details).toHaveAttribute("open");
    expect(details).toHaveTextContent("private-fixture-id");
    expect(audit).toHaveBeenCalledWith("planner",{before:0,limit:50});
    fireEvent.click(within(dialog).getByRole("radio",{name:"Messages"}));
    expect(await within(dialog).findByText("Can we review the draft?")).toBeVisible();
    expect(within(dialog).queryByTestId("assistant-history-event")).toBeNull();
  });

  // @covers FR-01.71
  it("distinguishes a failed activity read from an empty timeline and can retry", async () => {
    setup();
    audit.mockRejectedValueOnce(new Error("unavailable"));
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-open-activity"));
    const dialog=await screen.findByTestId("assistant-activity-dialog");
    expect(await within(dialog).findByText("Activity could not be loaded.")).toBeVisible();
    expect(within(dialog).queryByText("No recorded activity yet.")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button",{name:"Try again"}));
    expect(await within(dialog).findByText("No recorded activity yet.")).toBeVisible();
    expect(audit).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.71
  it("shows an empty activity timeline for an assistant without an audit file",async()=>{
    setup();
    audit.mockRejectedValueOnce(new ApiError("not_found",404,{error:"not_found"}));
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-open-activity"));
    const dialog=await screen.findByTestId("assistant-activity-dialog");
    expect(await within(dialog).findByText("No recorded activity yet.")).toBeVisible();
    expect(within(dialog).queryByText("Activity could not be loaded.")).toBeNull();
  });

  // @covers FR-01.71
  it("loads older activity from the newest stable window and keeps the earlier records",async()=>{
    setup();
    const records=Array.from({length:51},(_,index)=>{
      const parsed={kind:"session_summary",ts:new Date(Date.UTC(2026,11,1,0,index)).toISOString(),summary:`Report ${index}`};
      return {parsed,raw:JSON.stringify(parsed)};
    }).reverse();
    audit.mockResolvedValueOnce({entries:records.slice(0,50),total:51,nextCursor:50})
      .mockResolvedValueOnce({entries:records,total:51,nextCursor:null});
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-open-activity"));
    const dialog=await screen.findByTestId("assistant-activity-dialog");
    expect(await within(dialog).findAllByTestId("assistant-history-event")).toHaveLength(50);
    fireEvent.click(within(dialog).getByRole("button",{name:"Load more activity"}));
    await waitFor(()=>expect(within(dialog).getAllByTestId("assistant-history-event")).toHaveLength(51));
    expect(audit).toHaveBeenLastCalledWith("planner",{before:0,limit:100});
    expect(within(dialog).queryByRole("button",{name:"Load more activity"})).toBeNull();
  });

  // @covers FR-01.71
  it("collapses only consecutive identical no-change records and retains every original timestamp",async()=>{
    setup();
    const noChange=(ts:string,command="learning reconcile")=>({ts,kind:"cli_write",data:{command,outcome:"unchanged"}});
    const entries=[
      noChange("2026-12-02T09:04:00Z"),
      noChange("2026-12-02T09:03:00Z"),
      {kind:"cli_write",ts:"2026-12-02T09:02:00Z",data:{command:"learning reconcile",outcome:"applied"}},
      noChange("2026-12-02T09:01:00Z"),
      noChange("2026-12-02T09:00:00Z","state update"),
      noChange("2026-12-01T09:00:00Z"),
    ].map(parsed=>({parsed,raw:JSON.stringify(parsed)}));
    audit.mockResolvedValue({entries,total:entries.length,nextCursor:null});
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-open-activity"));
    const dialog=await screen.findByTestId("assistant-activity-dialog");
    const rows=await within(dialog).findAllByTestId("assistant-history-event");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("2 identical entries");
    expect(rows[0]).toHaveTextContent("Checked learning records");
    fireEvent.click(within(rows[0]).getByText("Details"));
    expect(rows[0]).toHaveTextContent("2026-12-02T09:04:00Z");
    expect(rows[0]).toHaveTextContent("2026-12-02T09:03:00Z");
    expect(rows[1]).toHaveTextContent("Result: Completed");
    expect(rows[2]).not.toHaveTextContent("identical entries");
    expect(rows[3]).toHaveTextContent("Assistant settings update");
  });

  // @covers FR-01.71
  it("keeps the watcher summary, focus, learnings and detailed skill tools in their own sections", async () => {
    setup({ pageView: view({ skill: "leadwright-observer", bundledObserver: true, stage: "watches", watcherFocus: "Watch for accessible form labels." }) });
    renderPage();
    const summary = await screen.findByTestId("assistant-job-summary");
    expect(await within(summary).findByText("Plan the week.")).toBeVisible();
    expect(screen.getByTestId("assistant-job")).not.toBeVisible();
    fireEvent.click(screen.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}));
    expect(screen.getByText("Watch for accessible form labels.")).toBeVisible();
    fireEvent.click(screen.getByText("Rules and sources", {exact:true}));
    expect(screen.getByTestId("assistant-learned")).toBeVisible();
    expect(screen.getByTestId("assistant-doing-now")).not.toBeVisible();
    fireEvent.click(screen.getByRole("radio",{name:"Settings"}));
    fireEvent.click(screen.getByTestId("settings-nav-skill"));
    expect(screen.getByTestId("assistant-job")).toBeVisible();
    expect(within(screen.getByTestId("assistant-job")).queryByTestId("assistant-skillmd-edit")).toBeNull();
  });

  // @covers FR-01.71
  it("counts reviewed personal learnings still eligible for the skill and excludes the archive, invalid and unconfirmed lines",async()=>{
    setup();
    const personal={line:1,text:"- 2026-12-01 [source=operator scope=lead]: Keep labels readable. → decision_log.md D78C44D47000000000000000000000000 (learning.release)",hash:"0123456789abcdef",folded:true,valid:true};
    learningList.mockResolvedValue({lines:[personal,
      {...personal,line:2,archivedBy:"version"},
      {...personal,line:3,valid:false},
      {...personal,line:4,text:personal.text.replace("source=operator","source=assistant")},
    ],unfolded:0,listHash:"0123456789abcdef",remind:false});
    renderPage();
    const summary=await screen.findByTestId("assistant-learning-summary");
    expect(await within(summary).findByText("1 confirmed learning")).toBeVisible();
    fireEvent.click(within(summary).getByText("1 confirmed learning"));
    expect(screen.getByTestId("assistant-confirmed-learning-summary")).toBeVisible();
    expect(document.querySelector(".assistant-confirmed-detail")).toHaveAttribute("open");
    expect(screen.getByText("1 confirmed · Improve your skill")).toBeInTheDocument();
  });

  // @covers FR-01.71
  it("returns from a compact settings detail to settings and then to the original Inbox view",async()=>{
    const restore=installViewport({width:390,touch:true});
    try {
      setup();
      renderPage({pathname:"/org/assistants/planner",state:{from:"/inbox"}},"/inbox?view=approvals");
      fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
      fireEvent.click(screen.getByTestId("nav-row-role"));
      expect(screen.getByTestId("assistant-role-settings")).toBeVisible();
      fireEvent.click(screen.getByRole("button",{name:"Back to Assistant settings"}));
      expect(screen.getByTestId("nav-row-role")).toBeVisible();
      fireEvent.click(screen.getByRole("button",{name:"Back to Inbox"}));
      expect(await screen.findByTestId("inbox-route")).toHaveTextContent("?view=approvals");
    } finally {restore();}
  });

  // @covers FR-01.71
  it("shows a short output history and says so when none are finished", async () => {
    setup({ pageView: view({ finished: finished(3) }) });
    const { unmount } = renderPage();
    fireEvent.click(await screen.findByTestId("assistant-open-activity"));
    fireEvent.click(await screen.findByRole("radio", { name: "Outputs" }));
    const section = await screen.findByTestId("assistant-finished");
    expect(within(section).getAllByTestId("assistant-finished-row")).toHaveLength(3);
    expect(within(section).queryByTestId("assistant-finished-more")).toBeNull();
    unmount();
    setup({ pageView: view({ finished: [] }) });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-open-activity"));
    fireEvent.click(await screen.findByRole("radio", { name: "Outputs" }));
    expect(await screen.findByTestId("assistant-finished-empty")).toBeTruthy();
  });

  // @covers FR-01.71
  it("opens the SKILL.md read-only in the existing viewer when the skill name is clicked, with a loading state first", async () => {
    setup();
    let resolve: (text: string) => void = () => undefined;
    skill.mockReturnValue(new Promise<string>((r) => (resolve = r)));
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(screen.getByTestId("settings-nav-skill"));
    const link = await screen.findByTestId("assistant-skill-link");
    expect(link.textContent).toBe("/content-planner");
    expect(screen.queryByText(/Open SKILL\.md/)).toBeNull();
    fireEvent.click(link);
    const viewer = await screen.findByTestId("org-doc-viewer-modal");
    expect(within(viewer).getByText("content-planner/SKILL.md")).toBeTruthy();
    expect(within(viewer).getByTestId("org-doc-viewer-loading")).toBeTruthy();
    resolve("# Content planner\n\nPlans the week.");
    expect(await within(viewer).findByText("Plans the week.")).toBeTruthy();
    expect(skill).toHaveBeenCalledWith("planner");
    expect(within(viewer).queryByRole("textbox")).toBeNull();
  });

  // @covers FR-01.71
  it("shows the skill overview and checks the baseline only on request", async () => {
    setup({ underControl: true });
    let resolve: (v: { underControl: boolean; changedSinceControl: boolean }) => void = () => undefined;
    control.mockReturnValue(new Promise((r) => (resolve = r)));
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(screen.getByTestId("settings-nav-skill"));
    const section = await screen.findByTestId("assistant-skill-overview");
    expect(await within(section).findByText("Plan the week.")).toBeVisible();
    expect(within(section).getByText("Organise topics.")).toBeVisible();
    expect(within(section).getByText("Derived from the skill · awaiting confirmation")).toBeVisible();
    expect(within(section).getByText("Publishing is outside scope.")).not.toBeVisible();
    expect(control).not.toHaveBeenCalled();
    fireEvent.click(within(section).getByRole("button", { name: "Check against baseline" }));
    expect(await within(section).findByText(/Tests may be running/)).toBeVisible();
    resolve({ underControl: true, changedSinceControl: true });
    expect(await within(section).findByText("The skill did not meet its approved baseline.")).toBeVisible();
    expect(control).toHaveBeenCalledExactlyOnceWith("planner", "content-planner");
  });

  // @covers FR-01.71
  it("reports an approved baseline without running tests", async () => {
    setup({ underControl: true });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(screen.getByTestId("settings-nav-skill"));
    expect(await screen.findByText("An approved baseline is on file.")).toBeVisible();
    expect(screen.queryByTestId("assistant-control-hint")).toBeNull();
    expect(screen.queryByTestId("assistant-control-ok")).toBeNull();
    expect(control).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("does not offer a new chat for an inactive assistant and points to its status", async () => {
    setup({pageView:view({status:"inactive"})});
    renderPage();
    await screen.findByTestId("assistant-title");
    expect(screen.queryByRole("link",{name:"Chat with Content planner"})).toBeNull();
    const conversations = await screen.findByTestId("assistant-recent-chats");
    expect(within(conversations).getByRole("link",{name:"Review status"})).toHaveAttribute("href","/org/assistants/planner?tab=settings&setting=status");
    fireEvent.click(within(conversations).getByRole("link",{name:"Review status"}));
    expect(screen.getByTestId("assistant-status-settings")).toBeVisible();
  });

  // @covers FR-01.71
  it("announces the visible schedule and current value to assistive technology", async () => {
    setup();
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(screen.getByTestId("settings-nav-schedule"));
    expect(screen.getByRole("button",{name:"Edit when it runs"})).toHaveAccessibleDescription("Schedule Weekdays at 08:00");
  });

  // @covers FR-01.71
  it("on a phone the back arrow leads to the Org page", async () => {
    const restore = installViewport({ width: 390, touch: true });
    try {
      setup();
      renderPage();
      const back = await screen.findByTestId("assistant-back");
      expect(back).toHaveAttribute("aria-label", "Back to Org");
      fireEvent.click(back);
      expect(await screen.findByTestId("org-route")).toBeTruthy();
    } finally {
      restore();
    }
  });

  // @covers FR-01.71
  it("goes back to the known Inbox entry and keeps its URL state", async () => {
    setup();
    renderPage({ pathname: "/org/assistants/planner", state: { from: "/inbox" } }, "/inbox?view=approvals");
    fireEvent.click(screen.getByRole("button", { name: "Back to Inbox" }));
    expect(await screen.findByTestId("inbox-route")).toHaveTextContent("?view=approvals");
  });

  // @covers FR-01.71
  it("uses the Org fallback from a wizard, query-only or unknown origin", async () => {
    setup();
    renderPage({ pathname: "/org/assistants/planner", search: "?skill=improve", state: { from: "https://example.test/" } }, "/org/assistants/planner");
    fireEvent.click(screen.getByRole("button", { name: "Back to Org" }));
    expect(await screen.findByTestId("org-route")).toBeVisible();
  });

  // @covers FR-01.71
  it("names the settings, gives every setting a working Edit, and heads the page with whom it reports to and steers", async () => {
    setup();
    renderPage();
    const settings = await screen.findByTestId("assistant-settings");
    fireEvent.click(screen.getByRole("radio", { name: "Settings" }));
    fireEvent.click(screen.getByTestId("settings-nav-schedule"));
    expect(within(settings).getByText("Weekdays at 08:00")).toBeVisible();
    fireEvent.click(screen.getByTestId("settings-nav-role"));
    expect(within(settings).getByRole("button", {name: "Edit reports to"})).toHaveTextContent("You");
    expect(within(settings).getByRole("button", {name: "Edit approved by"})).toHaveTextContent("You");
    fireEvent.click(screen.getByTestId("settings-nav-files"));
    expect(within(settings).getByText("Only its own folder")).toBeVisible();
    fireEvent.click(screen.getByTestId("settings-nav-budget"));
    expect(within(settings).getByText("$20 per 7 days")).toBeVisible();
    fireEvent.click(screen.getByTestId("settings-nav-role"));
    // Reporting and approval remain separate edits. Other groups use the shared navigation.
    const edits = within(settings).getAllByRole("button", { name: /^Edit / });
    expect(edits).toHaveLength(2);
    expect(within(settings).getByRole("button", { name: "Edit reports to" })).toBeEnabled();
    expect(within(settings).getByRole("button", { name: "Edit approved by" })).toBeEnabled();
    fireEvent.click(screen.getByTestId("settings-nav-status"));
    expect(within(settings).getByTestId("assistant-status-deactivate")).toHaveTextContent("Make inactive");
    expect(within(settings).getByTestId("assistant-status-archive")).toHaveTextContent("Archive…");
    for (const edit of edits) expect((edit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("settings-nav-role"));
    fireEvent.click(within(settings).getByText("Autonomy"));
    expect(within(settings).getAllByRole("radio")).toHaveLength(3);
    expect((screen.getByTestId("assistant-skill-edit") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId("assistant-title")).toHaveTextContent("Content planner");
    expect(screen.getByText(/Reports to you/)).toBeTruthy();
    expect(screen.getByText("Content writer")).toBeTruthy();
    expect(screen.getByText("Content publisher")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to Org" })).toBeVisible();
    // WU 14D filled the sheet (its items and actions: AssistantWaiting.test.tsx).
    expect(screen.getByTestId("assistant-waiting")).toBeTruthy();
    expect(screen.queryByTestId("assistant-waiting-placeholder")).toBeNull();
    expect(await screen.findByText("A post says what you gain.")).toBeTruthy();
  });

  // @covers FR-01.71
  it("shows only the not-set-up sentence when Leadwright is absent, and an error (not that sentence) when broken", async () => {
    chart.mockRejectedValue(new LeadwrightAbsentError());
    const { unmount } = renderPage();
    expect(await screen.findByTestId("assistant-page-not-installed")).toBeTruthy();
    expect(page).not.toHaveBeenCalled();
    unmount();
    chart.mockRejectedValue(new ApiError("leadwright_state_invalid", 502, {}));
    renderPage();
    expect(await screen.findByTestId("assistant-page-broken")).toBeTruthy();
    expect(screen.queryByTestId("assistant-page-not-installed")).toBeNull();
  });

  // @covers FR-01.71
  it("says an assistant that is not on the org chart is not there", async () => {
    setup();
    page.mockRejectedValue(new ApiError("unknown_lead", 403, {}));
    renderPage("/org/assistants/old");
    expect(await screen.findByTestId("assistant-page-unknown")).toBeTruthy();
  });

  // @covers FR-01.71
  it("reports a refused read that is not about chart membership as an error, not as an unknown assistant", async () => {
    setup();
    page.mockRejectedValue(new ApiError("symlink_forbidden", 403, {}));
    renderPage();
    expect(await screen.findByTestId("assistant-page-error")).toBeTruthy();
    expect(screen.queryByTestId("assistant-page-unknown")).toBeNull();
  });

  // @covers FR-01.71
  it("shows the not-set-up sentence, not an error, when the state file went away after the presence read (WU 14A)", async () => {
    setup();
    page.mockRejectedValue(new ApiError("leadwright_absent", 404, {}));
    renderPage();
    expect(await screen.findByTestId("assistant-page-not-installed")).toBeTruthy();
    expect(screen.queryByTestId("assistant-page-error")).toBeNull();
  });
});
