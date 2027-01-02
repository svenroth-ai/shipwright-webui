import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";

import { OrgSharedDocs } from "./OrgSharedDocs";
import { AssistantContextAssignments } from "./OrgContexts";
import { listAssistantChats, saveAssistantChatContext } from "../../lib/assistantChatApi";
import { fetchOrgChart, fetchOrgFileText } from "../../lib/orgApi";
import { fetchProposedDecisions } from "../../lib/orgDecisionsApi";

vi.mock("../../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/orgApi")>();
  return { ...actual, fetchOrgChart: vi.fn(), fetchOrgFileText: vi.fn() };
});

vi.mock("../../lib/orgDecisionsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/orgDecisionsApi")>();
  return { ...actual, fetchProposedDecisions: vi.fn() };
});

vi.mock("../../lib/assistantChatApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/assistantChatApi")>();
  return { ...actual, listAssistantChats: vi.fn(), saveAssistantChatContext: vi.fn() };
});

const mockedFetchProposedDecisions = vi.mocked(fetchProposedDecisions);

const mockedFetchOrgChart = vi.mocked(fetchOrgChart);
const mockedFetchOrgFileText = vi.mocked(fetchOrgFileText);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderTiles(section = "profile") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/org?tab=shared&shared="+section]}><OrgSharedDocs /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("OrgSharedDocs", () => {
  it("edits an owned document from shared settings and saves the exact context revision", async () => {
    const context = {contextId:"00000000-0000-4000-8000-000000000001",revision:7,name:"Synthetic product",brief:"Background",assistantIds:[],references:[],documents:[{name:"voice.md",text:"Original"}]};
    mockedFetchOrgChart.mockResolvedValue({version:1,po:"sven",leads:{}});
    vi.mocked(listAssistantChats).mockResolvedValue({contexts:[context],conversations:[],contextDocumentsVersion:1});
    vi.mocked(saveAssistantChatContext).mockResolvedValue({context:{...context,revision:8}});
    renderTiles("contexts");
    fireEvent.click(await screen.findByRole("button",{name:/Synthetic product/}));
    fireEvent.click(screen.getByRole("button",{name:"voice.md"}));
    fireEvent.change(screen.getByLabelText("Contents of voice.md"),{target:{value:"Revised"}});
    fireEvent.click(screen.getByRole("button",{name:"Save context"}));
    await waitFor(()=>expect(saveAssistantChatContext).toHaveBeenCalledWith({...context,documents:[{name:"voice.md",text:"Revised"}]}));
  });

  it("changes membership without submitting or clearing existing documents", async () => {
    const context = {contextId:"00000000-0000-4000-8000-000000000001",revision:7,name:"Synthetic product",brief:"Background",assistantIds:["designer"],references:["voice.md"],documents:[{name:"note.md",text:"Original"}]};
    vi.mocked(listAssistantChats).mockResolvedValue({contexts:[context],conversations:[],contextDocumentsVersion:1});
    vi.mocked(saveAssistantChatContext).mockResolvedValue({context:{...context,revision:8,assistantIds:[]}});
    const cache = new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={cache}><MemoryRouter><AssistantContextAssignments assistantId="designer"/></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button",{name:"Remove Synthetic product"}));
    await waitFor(()=>expect(saveAssistantChatContext).toHaveBeenCalledWith({...context,assistantIds:[],documents:undefined}));
  });

  // @covers FR-01.71
  it("makes all five document viewers available through the shared groups", () => {
    renderTiles();
    expect(screen.getByTestId("org-shared-doc-view-sharedprofile.md")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-nav-practices"));
    expect(screen.getByTestId("org-shared-doc-view-conventions.md")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-nav-decisions"));
    expect(screen.getByTestId("org-shared-doc-view-decision_log.md")).toBeInTheDocument();
    expect(screen.getByTestId("org-shared-doc-view-decisions-proposed.md")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-nav-files"));
    expect(screen.getByTestId("org-shared-doc-view-leadwright.json")).toBeInTheDocument();
  });

  // @covers FR-01.71
  it("opens the dedicated write-capable modal for decisions-proposed.md, not the generic read-only viewer", async () => {
    mockedFetchProposedDecisions.mockResolvedValue({ entries: [], skipped: { count: 0, leadIds: [] } });
    renderTiles("decisions");

    fireEvent.click(screen.getByTestId("org-shared-doc-view-decisions-proposed.md"));

    await waitFor(() =>
      expect(screen.getByTestId("org-decisions-proposed-modal")).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("org-doc-viewer-modal")).not.toBeInTheDocument();
    expect(mockedFetchProposedDecisions).toHaveBeenCalled();
  });

  it("opens the markdown viewer for a markdown tile and fetches its text", async () => {
    mockedFetchOrgFileText.mockResolvedValue("# Conventions body");
    renderTiles("practices");

    fireEvent.click(screen.getByTestId("org-shared-doc-view-conventions.md"));

    await waitFor(() => expect(screen.getByTestId("org-doc-viewer-modal")).toBeInTheDocument());
    expect(mockedFetchOrgFileText).toHaveBeenCalledWith("conventions.md");
    await waitFor(() => expect(screen.getByText("Conventions body")).toBeInTheDocument());
  });

  // @covers FR-01.71
  it("opens the JSON viewer for the leadwright.json tile, stringifying the assistants view via fetchOrgChart", async () => {
    mockedFetchOrgChart.mockResolvedValue({ version: 1, po: "sven", leads: {} });
    renderTiles("files");

    expect(screen.getByText("leadwright.json")).toBeInTheDocument();
    expect(screen.queryByText("org-chart.json")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("org-shared-doc-view-leadwright.json"));

    await waitFor(() => expect(screen.getByTestId("org-doc-viewer-json")).toBeInTheDocument());
    expect(mockedFetchOrgChart).toHaveBeenCalled();
    expect(mockedFetchOrgFileText).not.toHaveBeenCalled();
  });

  it("opens the markdown viewer for decision_log.md and fetches its text", async () => {
    mockedFetchOrgFileText.mockResolvedValue("# Decision log body");
    renderTiles("decisions");

    fireEvent.click(screen.getByTestId("org-shared-doc-view-decision_log.md"));

    await waitFor(() => expect(screen.getByTestId("org-doc-viewer-modal")).toBeInTheDocument());
    expect(mockedFetchOrgFileText).toHaveBeenCalledWith("decision_log.md");
  });

  it("closing the modal via onOpenChange unmounts it", async () => {
    mockedFetchOrgFileText.mockResolvedValue("body");
    renderTiles();

    fireEvent.click(screen.getByTestId("org-shared-doc-view-sharedprofile.md"));
    await waitFor(() => expect(screen.getByTestId("org-doc-viewer-modal")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("org-doc-viewer-close"));
    await waitFor(() => expect(screen.queryByTestId("org-doc-viewer-modal")).not.toBeInTheDocument());
  });
});
