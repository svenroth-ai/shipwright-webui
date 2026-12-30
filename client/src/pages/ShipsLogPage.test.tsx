/*
 * ShipsLogPage (A16) — composes the Captain's Drawer + promptbox + graduation
 * card + logbook under `/projects/:projectId/log`; "Open board" escapes to the
 * board filtered by the project; an unknown project is an honest not-found.
 */

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

import ShipsLogPage from "./ShipsLogPage";
import type { Project } from "../types";
import type { RunsResponse } from "../lib/runDataApi";

const PROJECT: Project = {
  id: "p1",
  name: "Atlas",
  path: "/tmp/atlas",
  profile: "custom",
  status: "active",
  lastActive: "2026-07-14T00:00:00Z",
  createdAt: "2026-07-14T00:00:00Z",
};

const projectsMock =
  vi.fn<() => { data: Project[]; isLoading: boolean; isError: boolean; refetch: () => void }>();
const runsMock = vi.fn<() => { data: RunsResponse | undefined }>();
const setActiveProjectId = vi.fn();

vi.mock("../hooks/useSwFreshness", () => ({ useSwFreshness: () => undefined }));
vi.mock("../hooks/useProjects", () => ({ useProjects: () => projectsMock() }));
vi.mock("../hooks/useRunData", () => ({ useProjectRuns: () => runsMock() }));
vi.mock("../hooks/useIntentReport", () => ({ useIntentReport: () => ({ data: undefined }) }));
vi.mock("../hooks/useProjectFilter", () => ({
  useProjectFilter: () => ({ activeProjectId: null, setActiveProjectId }),
}));

// The four parts are unit-tested on their own; stub them here so the page test
// asserts COMPOSITION, not their internals.
vi.mock("../components/shipslog/CaptainsDrawer", () => ({
  CaptainsDrawer: () => <div data-testid="stub-drawer" />,
}));
vi.mock("../components/shipslog/ScopedIteratePromptbox", () => ({
  ScopedIteratePromptbox: () => <div data-testid="stub-promptbox" />,
}));
vi.mock("../components/shipslog/GraduationCard", () => ({
  GraduationCard: ({ date }: { date: string | null }) => (
    <div data-testid="stub-graduation" data-date={date ?? ""} />
  ),
}));
vi.mock("../components/shipslog/LogEntryList", () => ({
  LogEntryList: () => <div data-testid="stub-logbook" />,
}));
vi.mock("../components/shipslog/ShipsLogDocumentsPanel", () => ({
  ShipsLogDocumentsPanel: ({ projectId }: { projectId: string }) => (
    <div data-testid="stub-docs-panel" data-project-id={projectId} />
  ),
}));

// Radix DropdownMenu needs these jsdom shims to open (same as the phone-menu test).
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  if (!proto.hasPointerCapture) proto.hasPointerCapture = () => false;
  if (!proto.setPointerCapture) proto.setPointerCapture = () => {};
  if (!proto.releasePointerCapture) proto.releasePointerCapture = () => {};
  if (!proto.scrollIntoView) proto.scrollIntoView = () => {};
});

function Loc() {
  const l = useLocation();
  return <div data-testid="loc">{l.pathname + l.search}</div>;
}

function renderPage(projectId = "p1") {
  return render(
    <MemoryRouter initialEntries={[`/projects/${projectId}/log`]}>
      <Routes>
        <Route path="/projects/:projectId/log" element={<ShipsLogPage />} />
        <Route path="/" element={<Loc />} />
        <Route path="/projects" element={<Loc />} />
        <Route path="/wizard" element={<Loc />} />
      </Routes>
    </MemoryRouter>,
  );
}

const okRuns = (): RunsResponse => ({
  status: "ok",
  runs: [
    { runId: "r2", ts: "2026-07-12T00:00:00Z" } as never,
    { runId: "r1", ts: "2026-07-05T00:00:00Z" } as never,
  ],
  runCount: 2,
  gradeTrend: [],
  pipelinePhaseDurations: [],
  skippedLines: 0,
});

beforeEach(() => {
  projectsMock.mockReset();
  runsMock.mockReset();
  setActiveProjectId.mockReset();
  projectsMock.mockReturnValue({
    data: [PROJECT],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  runsMock.mockReturnValue({ data: okRuns() });
});

describe("ShipsLogPage", () => {
  // @covers FR-01.59
  it("composes the drawer + promptbox + graduation + logbook with a Ship's-Log header", () => {
    renderPage();
    expect(screen.getByTestId("ships-log-page")).toBeInTheDocument();
    expect(screen.getByText("Atlas")).toBeInTheDocument();
    expect(screen.getByText("Ship’s Log")).toBeInTheDocument();
    expect(screen.getByTestId("stub-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("stub-promptbox")).toBeInTheDocument();
    expect(screen.getByTestId("stub-graduation")).toBeInTheDocument();
    expect(screen.getByTestId("stub-logbook")).toBeInTheDocument();
  });

  // @covers iterate-2026-08-31-shipslog-documents-panel
  it("renders the Documents panel as a second column, for the current project", () => {
    renderPage();
    expect(screen.getByTestId("stub-docs-panel")).toHaveAttribute("data-project-id", "p1");
  });

  // @covers FR-01.59
  it("passes the EARLIEST run date as the graduation baseline", () => {
    renderPage();
    // runs are ts-desc [r2=Jul12, r1=Jul5]; the baseline is the earliest (Jul 5).
    expect(screen.getByTestId("stub-graduation")).toHaveAttribute("data-date", "2026-07-05T00:00:00Z");
  });

  // @covers FR-01.59
  it("'Open board' escapes to the board filtered by this project", async () => {
    renderPage();
    await userEvent.click(screen.getByTestId("ships-log-open-board"));
    expect(setActiveProjectId).toHaveBeenCalledWith("p1");
    expect(screen.getByTestId("loc")).toHaveTextContent("/?projectId=p1");
  });

  // @covers FR-01.59
  // The app design (FR-01.38) has ONE primary action in this title bar, "New";
  // "Open board" is the outlined secondary one.
  // @covers FR-01.38
  it("'Open board' is the secondary button next to the primary New", () => {
    renderPage();
    expect(screen.getByTestId("ships-log-open-board")).not.toHaveClass("btn-primary");
    expect(screen.getByTestId("ships-log-open-board")).toHaveTextContent("Open board");
  });

  // @covers FR-01.38
  it("has a way back to Projects and a header search for the iterate specs", async () => {
    renderPage();
    expect(screen.getByRole("button", { name: "Back to Projects" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Search iterate specs" }));
    expect(screen.getByTestId("shipslog-iterate-search")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search iterate specs" })).toBeInTheDocument();
  });

  // @covers FR-01.51 — the guided front door + register-manually escape hatch
  // also live on a project's home (iterate-2026-07-23-intent-launcher-front-door).
  it("header launcher offers the guided wizard + register-manually", async () => {
    renderPage();
    await userEvent.click(screen.getByTestId("shipslog-create-trigger"));
    const content = await screen.findByTestId("shipslog-create-content");
    expect(within(content).getByTestId("create-menu-guided")).toBeInTheDocument();
    expect(
      within(content).getByTestId("create-menu-register-manually"),
    ).toBeInTheDocument();
  });

  // @covers FR-01.51
  it("header launcher 'Guided' opens the Intent Wizard", async () => {
    renderPage();
    await userEvent.click(screen.getByTestId("shipslog-create-trigger"));
    await userEvent.click(await screen.findByTestId("create-menu-guided"));
    expect(screen.getByTestId("loc")).toHaveTextContent("/wizard");
  });

  // @covers FR-01.51 — the launcher trigger rides the canonical .btn-primary.
  it("header launcher trigger uses the standard .btn-primary", () => {
    renderPage();
    expect(screen.getByTestId("shipslog-create-trigger")).toHaveClass(
      "btn-primary",
    );
  });

  // @covers FR-01.59
  it("unknown project → honest not-found, no fabricated logbook", () => {
    projectsMock.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    renderPage("ghost");
    expect(screen.getByText(/not registered/i)).toBeInTheDocument();
    expect(screen.queryByTestId("stub-logbook")).toBeNull();
  });

  // @covers FR-01.01 — trg-0f040744 finding 1: a failed projects load must
  // not be reported as "this project is not registered" (a different,
  // false claim) — same project id, different reason the page has nothing.
  it("failed projects load → load-error state, never the not-registered claim", () => {
    const refetch = vi.fn();
    projectsMock.mockReturnValue({ data: [], isLoading: false, isError: true, refetch });
    renderPage("p1");
    expect(screen.getByTestId("ships-log-load-error")).toBeInTheDocument();
    expect(screen.queryByText(/not registered/i)).toBeNull();
    expect(screen.queryByTestId("stub-logbook")).toBeNull();
  });

  // @covers FR-01.01
  it("load-error retry calls refetch", async () => {
    const refetch = vi.fn();
    projectsMock.mockReturnValue({ data: [], isLoading: false, isError: true, refetch });
    renderPage("p1");
    await userEvent.click(screen.getByTestId("ships-log-load-error-retry"));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
