/*
 * Where "Watched by" is mounted (iterate-2026-12-07-org-ui-fixes): in the Mission tab row from 600px, below that in
 * the Info view, never in both.
 */
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { MissionInfoPanel } from "./mission/MissionInfoPanel";
import { MissionTabRow } from "./mission/MissionTabRow";

const width = vi.fn(() => "expanded");
vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => width() }));
vi.mock("../../hooks/useMissionContext", () => ({ useMissionContext: () => ({ data: undefined }) }));
vi.mock("../../hooks/useSessionInfo", () => ({ useSessionInfo: () => ({ data: undefined, isError: false, isFetching: false, refetch: vi.fn() }) }));
vi.mock("../../hooks/useProjects", () => ({ useProject: () => ({ data: undefined, isSuccess: false }) }));
vi.mock("./WatchedByControl", () => ({
  WatchedByControl: ({ placement }: { placement: string }) => <span data-testid={`watch-in-${placement}`} />,
}));

const task = { taskId: "task-1", projectId: "p1", state: "idle" } as ExternalTask;

function renderBoth(active = true) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MissionTabRow value="files" onChange={vi.fn()} taskId={task.taskId} />
        <MissionInfoPanel task={task} onOpenOutput={vi.fn()} active={active} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Watched by placement", () => {
  // @covers FR-01.71
  it.each(["medium", "expanded"])("%s width: in the tab row only", (w) => {
    width.mockReturnValue(w);
    renderBoth();
    expect(screen.getByTestId("watch-in-row")).toBeInTheDocument();
    expect(screen.queryByTestId("watch-in-panel")).toBeNull();
  });

  // @covers FR-01.71
  it("phone: in the Info view only, and only while that view is on screen", () => {
    width.mockReturnValue("compact");
    renderBoth();
    expect(screen.getByTestId("watch-in-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("watch-in-row")).toBeNull();
  });

  // @covers FR-01.71
  it("phone: a hidden Info panel asks for nothing", () => {
    width.mockReturnValue("compact");
    renderBoth(false);
    expect(screen.queryByTestId("watch-in-panel")).toBeNull();
  });
});
