// @covers FR-01.64
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import TriagePage from "./TriagePage";

const project = (id: string) => ({
  id,
  name: `Project ${id}`,
  path: `/tmp/${id}`,
  profile: "vite-hono",
  status: "active",
  createdAt: "",
  lastActive: "",
  settings: { color: "#abc" },
});
const projects = vi.hoisted(() => ({ list: [] as unknown[], loading: false }));
vi.mock("../hooks/useProjects", () => ({
  useProjects: () => ({ data: projects.list, isLoading: projects.loading, isSuccess: !projects.loading }),
}));
vi.mock("../components/external/ProjectFilterDropdown", () => ({
  ProjectFilterDropdown: ({ onChange }: { onChange?: (id: string | null) => void }) => <button type="button" data-testid="scope-b" onClick={() => onChange?.("b")} />,
}));
vi.mock("../hooks/useProjectActions", () => ({ useProjectActions: () => ({ isLoading: false, data: undefined }) }));
vi.mock("../hooks/useStartCampaign", () => ({ useStartCampaign: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("../hooks/useTriageTaskLinks", () => ({ useTriageTaskLinks: () => new Map() }));

type Status = { projectId: string; isLoading: boolean; isError: boolean; behind: number | null; originAvailable: boolean; refetch: () => void };
const aggregate = vi.hoisted(() => ({ value: { entries: [], statuses: [] } as { entries: unknown[]; statuses: Status[] } }));
vi.mock("../hooks/useTriage", () => ({
  useAllTriageItems: () => aggregate.value,
  useTriageDrift: () => ({ data: { available: true, behind: 0 } }),
  usePromoteTriageItem: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDismissTriageItem: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSnoozeTriageItem: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAmendTriageItem: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTriageDisplayItem: (_p: string, item: unknown) => item,
}));

const status = (projectId: string, isLoading: boolean): Status => ({
  projectId, isLoading, isError: false, behind: 0, originAvailable: true, refetch: vi.fn(),
});

function ui() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/triage"]}>
        <TriagePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("TriagePage while its lists load", () => {
  beforeEach(() => {
    localStorage.clear();
    projects.loading = false;
    projects.list = [project("a")];
    aggregate.value = { entries: [], statuses: [status("a", true)] };
  });

  // @covers FR-01.64
  it("stands the skeleton, with no empty state and no made-up counts", () => {
    render(ui());
    expect(screen.getByTestId("triage-skeleton")).toBeTruthy();
    expect(screen.queryByTestId("triage-empty-state")).toBeNull();
    expect(screen.queryByTestId("triage-all-filtered-out")).toBeNull();
    expect(screen.getByTestId("triage-header-count").textContent).toBe("(–)");
    expect(screen.queryByTestId("triage-loading-a")).toBeNull();
  });

  // @covers FR-01.64
  it("answers the empty state, not the skeleton, once the project has answered", () => {
    aggregate.value = { entries: [], statuses: [status("a", false)] };
    render(ui());
    expect(screen.queryByTestId("triage-skeleton")).toBeNull();
    expect(screen.getByTestId("triage-empty-state")).toBeTruthy();
    expect(screen.getByTestId("triage-header-count").textContent).toBe("(0)");
  });

  // @covers FR-01.64
  it("never brings the skeleton back once the list was shown (a project registered later)", () => {
    aggregate.value = { entries: [], statuses: [status("a", false)] };
    const { rerender } = render(ui());
    projects.list = [project("a"), project("b")];
    aggregate.value = { entries: [], statuses: [status("a", false), status("b", true)] };
    rerender(ui());
    expect(screen.queryByTestId("triage-skeleton")).toBeNull();
  });

  // @covers FR-01.64
  it("waits for every project while all of them are in view", () => {
    projects.list = [project("a"), project("b")];
    aggregate.value = { entries: [], statuses: [status("a", false), status("b", true)] };
    render(ui());
    expect(screen.getByTestId("triage-skeleton")).toBeTruthy();
  });

  // @covers FR-01.64
  it("shows a dash, not (0), while the project list itself is still loading (no statuses yet)", () => {
    projects.loading = true;
    projects.list = [];
    aggregate.value = { entries: [], statuses: [] };
    render(ui());
    expect(screen.getByTestId("triage-skeleton")).toBeTruthy();
    expect(screen.getByTestId("triage-header-count").textContent).toBe("(–)");
  });

  // @covers FR-01.64
  it("shows dashes again when a scope switch lands on a project that is still loading", () => {
    projects.list = [project("a"), project("b")];
    aggregate.value = { entries: [], statuses: [status("a", false), status("b", true)] };
    render(ui());
    expect(screen.getByTestId("triage-header-count").textContent).toBe("(–)");
    expect(screen.getByTestId("triage-tile-open").textContent).toContain("–");
  });

  // @covers FR-01.64
  it("after the first load, a scope switch to a loading project says so in one line, not a blank body", () => {
    projects.list = [project("a"), project("b")];
    aggregate.value = { entries: [], statuses: [status("a", false), status("b", false)] };
    const { rerender } = render(ui());
    fireEvent.click(screen.getAllByTestId("scope-b")[0]!); // scope: project b only
    aggregate.value = { entries: [], statuses: [status("a", false), status("b", true)] };
    rerender(ui());
    expect(screen.queryByTestId("triage-skeleton")).toBeNull();
    expect(screen.getByTestId("triage-loading-scope").textContent).toBe("Loading Project b…");
    expect(screen.queryByTestId("triage-empty-state")).toBeNull();
    aggregate.value = { entries: [], statuses: [status("a", false), status("b", false)] };
    rerender(ui());
    expect(screen.queryByTestId("triage-loading-scope")).toBeNull();
  });
});
