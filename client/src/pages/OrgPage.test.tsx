/*
 * OrgPage.test.tsx — code-review fix: no test previously verified the
 * page's 4 presence-state branches (`loading`/`absent`/`broken`/`present`,
 * AC-6a/AC-6b/AC-7) or AC-1's fixed top-level order (chart -> shared docs ->
 * lead-card list) end-to-end through the composed page. The hook itself is
 * covered by `hooks/useOrgChartPresence.test.ts`; nav-gating consumption by
 * `SidebarNav.test.tsx`/`CommandCenter.test.tsx`. This is the missing piece:
 * `OrgPage.tsx` actually renders the right thing for each state.
 */
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, afterEach } from "vitest";

import OrgPage from "./OrgPage";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { useOrgChart } from "../hooks/useOrgChart";
import { useOrgRoster } from "../hooks/useOrgRoster";
import { useOrgThreads } from "../hooks/useOrgThreads";
import { ApiError } from "../lib/externalApi";
import type { LeadRosterEntry, OrgChartView } from "../lib/orgApi";

vi.mock("../hooks/useOrgChartPresence");
vi.mock("../hooks/useOrgChart");
vi.mock("../hooks/useOrgRoster");
vi.mock("../hooks/useOrgThreads");
// WU 14A: the archived list reads its own query; empty here (OrgArchivedList.test.tsx covers it).
vi.mock("../hooks/useOrgArchived", () => ({
  ORG_ARCHIVED_QUERY_KEY: ["org", "archived"],
  useOrgArchived: () => ({ data: { archived: [] }, isError: false, error: null }),
}));

const mockedPresence = vi.mocked(useOrgChartPresence);
const mockedChart = vi.mocked(useOrgChart);
const mockedRoster = vi.mocked(useOrgRoster);
const mockedThreads = vi.mocked(useOrgThreads);

const CHART: OrgChartView = {
  version: 1,
  po: "sven",
  leads: {
    "acme-lead": {
      domain: "acme",
      name: "Acme Lead",
      reports_to: null,
      manages: [],
      skill: "acme-lead", stage: "watches", status: "active", output: "acme-lead output", wake: { schedule: "0 * * * *", event: null, from: null },
    },
  },
};

const LEAD: LeadRosterEntry = {
  leadId: "acme-lead",
  domain: "acme",
  name: "Acme Lead",
  reportsTo: null,
  skill: "acme-lead",
  stage: "watches",
  status: "active",
  role: { measured: false },
  now: { state: "not-measured" },
  cadence: { measured: false },
  usage: { leadId: "acme-lead", measured: false },
  register: { leadId: "acme-lead", status: "clear" },
};

function chartQuery(overrides: Partial<ReturnType<typeof useOrgChart>> = {}) {
  return {
    data: undefined,
    error: null,
    isPending: false,
    isSuccess: false,
    refetch: vi.fn(),
    ...overrides,
  } as ReturnType<typeof useOrgChart>;
}

function rosterQuery(overrides: Partial<ReturnType<typeof useOrgRoster>> = {}) {
  return {
    data: undefined,
    error: null,
    isLoading: false,
    refetch: vi.fn(),
    ...overrides,
  } as ReturnType<typeof useOrgRoster>;
}

function threadsQuery(overrides: Partial<ReturnType<typeof useOrgThreads>> = {}) {
  return {
    data: {},
    error: null,
    isLoading: false,
    ...overrides,
  } as unknown as ReturnType<typeof useOrgThreads>;
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <OrgPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("OrgPage — presence-state branches", () => {
  it("shows a loading state while presence is still resolving", () => {
    mockedPresence.mockReturnValue("loading");
    mockedChart.mockReturnValue(chartQuery());
    mockedRoster.mockReturnValue(rosterQuery());
    renderPage();
    expect(screen.queryByTestId("org-page-not-installed")).toBeNull();
    expect(screen.queryByTestId("org-page-broken")).toBeNull();
    expect(screen.getByText(/Loading/)).toBeInTheDocument();
  });

  // @covers FR-01.71
  it("shows the not-installed empty state on a confirmed absent (AC-6b)", () => {
    mockedPresence.mockReturnValue("absent");
    mockedChart.mockReturnValue(chartQuery());
    mockedRoster.mockReturnValue(rosterQuery({ error: new ApiError("leadwright_absent", 404, {}) }));
    renderPage();
    expect(screen.getByTestId("org-page-not-installed")).toBeInTheDocument();
    // WU 14A AC: the named not-set-up state, never an empty chart or an archived link.
    expect(screen.queryByTestId("org-chart")).toBeNull();
    expect(screen.queryByTestId("org-archived")).toBeNull();
    // WU B1 AC: a direct /org visit with Leadwright absent shows ONLY the
    // "not set up" state: no New lead / Last night links.
    expect(screen.queryByTestId("org-new-lead-button")).toBeNull();
    expect(screen.queryByTestId("org-inventory-link")).toBeNull();
  });

  // @covers FR-01.71
  it("shows the known roster and rechecks a conflicting chart once", () => {
    const recheck = vi.fn();
    mockedPresence.mockReturnValue("absent");
    mockedChart.mockReturnValue(chartQuery({ refetch: recheck }));
    mockedRoster.mockReturnValue(rosterQuery({ data: { leads: [LEAD] } }));
    mockedThreads.mockReturnValue(threadsQuery());
    renderPage();
    expect(screen.getByTestId("lead-card")).toBeVisible();
    expect(screen.queryByText("Create your first assistant")).toBeNull();
    expect(screen.getByTestId("org-page-broken")).toHaveTextContent("Organization data changed");
    expect(recheck).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("keeps confirmed data visible on a refresh failure and lets the operator retry", () => {
    const refetch = vi.fn();
    mockedPresence.mockReturnValue("broken");
    mockedChart.mockReturnValue(chartQuery({ data: CHART, error: new Error("Refresh failed"), refetch }));
    mockedRoster.mockReturnValue(rosterQuery({ data: { leads: [LEAD] }, refetch }));
    mockedThreads.mockReturnValue(threadsQuery());
    renderPage();
    expect(screen.getByTestId("org-chart")).toBeVisible();
    expect(screen.getByTestId("lead-card")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.73
  it("offers to create the first assistant after local prerequisites are confirmed", async () => {
    mockedPresence.mockReturnValue("absent");
    mockedChart.mockReturnValue(chartQuery());
    mockedRoster.mockReturnValue(rosterQuery({ error: new ApiError("leadwright_absent", 404, {}) }));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => url.endsWith("/onboarding")
      ? { setup: "ready", findings: [], canSetup: true, projects: [] } : url.endsWith("/claude-trust") ? { state: "needed" } : { availability: "cli_ready", reason: null } })));
    try {
      renderPage();
      expect(screen.getByRole("status")).toHaveTextContent("Checking Leadwright setup");
      const link = await screen.findByRole("link", { name: "Create assistant" });
      expect(link).toHaveAttribute("href", "/org/new-lead");
      expect(await screen.findByRole("region", { name: "Claude Code folder trust" })).toBeVisible();
      expect(screen.queryByTestId("org-page-not-installed")).not.toBeInTheDocument();
      expect(screen.queryByTestId("org-new-lead-button")).toBeNull();
      expect(screen.queryByTestId("org-inventory-link")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(screen.getByRole("button", { name: "Set up shared profile" })).toBeVisible();
  });

  // @covers FR-01.71
  it.each([Response.json({ availability: "absent", reason: null }), Response.json({ availability: "broken", reason: "leadwright_state_invalid" }), new Response(null, { status: 503 })])(
    "keeps the shared profile accessible and lets the operator recheck unavailable creation (%s)", async (unavailable) => {
    mockedPresence.mockReturnValue("absent");
    mockedChart.mockReturnValue(chartQuery());
    mockedRoster.mockReturnValue(rosterQuery({ error: new ApiError("leadwright_absent", 404, {}) }));
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/onboarding")
      ? Response.json({ setup: "ready", findings: [], canSetup: true, projects: [] })
      : url.endsWith("/claude-trust") ? Response.json({ state: "root_trusted" })
      : reads++ === 0 ? unavailable : Response.json({ availability: "cli_ready", reason: null })));
    try {
      renderPage();
      expect(await screen.findByText(/Assistant creation is unavailable/)).toBeVisible();
      expect(screen.queryByRole("link", { name: "Create assistant" })).toBeNull();
      expect(screen.queryByRole("heading", { name: "Create your first assistant" })).toBeNull();
      expect(screen.getByRole("button", { name: "Set up shared profile" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByRole("link", { name: "Create assistant" })).toBeVisible();
      expect(reads).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // @covers FR-01.71
  it("shows a page-level error naming the failure when broken, not a blank/broken screen (AC-7)", () => {
    mockedPresence.mockReturnValue("broken");
    mockedChart.mockReturnValue(chartQuery({ error: new Error("leadwright_state_invalid") }));
    mockedRoster.mockReturnValue(rosterQuery());
    renderPage();
    const banner = screen.getByTestId("org-page-broken");
    expect(banner).toHaveTextContent("leadwright_state_invalid");
    expect(screen.queryByTestId("org-new-lead-button")).toBeNull();
    expect(screen.queryByTestId("org-inventory-link")).toBeNull();
  });

  // @covers FR-01.71
  it("renders chart -> shared docs -> lead list, in that fixed order, once present (AC-1)", async () => {
    mockedPresence.mockReturnValue("present");
    mockedChart.mockReturnValue(chartQuery({ data: CHART, isSuccess: true }));
    mockedRoster.mockReturnValue(rosterQuery({ data: { leads: [LEAD] } }));
    mockedThreads.mockReturnValue(threadsQuery());
    renderPage();

    await waitFor(() => expect(screen.getByTestId("org-lead-list")).toBeInTheDocument());
    const chart = screen.getByTestId("org-chart");
    const sharedDocs = screen.getByTestId("org-shared-docs");
    const leadList = screen.getByTestId("org-lead-list");

    // DOM order, not just presence — AC-1's block order is a promise, never
    // a coincidence of how each block happens to render.
    // eslint-disable-next-line no-bitwise
    expect(chart.compareDocumentPosition(sharedDocs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // eslint-disable-next-line no-bitwise
    expect(sharedDocs.compareDocumentPosition(leadList) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByTestId("lead-card")).toHaveLength(1);
    // The buttons sit on the dark title bar: their cluster flips the colour aliases to light values.
    expect(screen.getByTestId("org-inventory-link").closest(".chrome-dark-controls")).not.toBeNull();
    expect(screen.getByTestId("org-new-lead-button").closest(".chrome-dark-controls")).not.toBeNull();
    expect(screen.getByTestId("org-inventory-link")).toHaveAttribute("href", "/org/inventory");
    // WU 14B: the lead card's name opens that assistant's own page.
    expect(screen.getByTestId("lead-page-link")).toHaveAttribute("href", "/org/assistants/acme-lead");
    // WU 14A: the chart node is one link to the same page.
    expect(screen.getByTestId("org-chart-node")).toHaveAttribute("href", "/org/assistants/acme-lead");
  });

  it("opens the Activity modal on click when the roster has at least one lead", async () => {
    mockedPresence.mockReturnValue("present");
    mockedChart.mockReturnValue(chartQuery({ data: CHART, isSuccess: true }));
    mockedRoster.mockReturnValue(rosterQuery({ data: { leads: [LEAD] } }));
    mockedThreads.mockReturnValue(threadsQuery());
    renderPage();

    await waitFor(() => expect(screen.getByTestId("org-activity-button")).toBeInTheDocument());
    expect(screen.queryByTestId("org-audit-timeline-modal")).toBeNull();
    fireEvent.click(screen.getByTestId("org-activity-button"));
    expect(await screen.findByTestId("org-audit-timeline-modal")).toBeInTheDocument();
  });
});
