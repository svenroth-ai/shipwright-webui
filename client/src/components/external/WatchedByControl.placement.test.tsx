/*
 * Where "Watched by" is mounted (iterate-2026-12-07-org-ui-fixes): in the Mission tab row in the column layouts,
 * in the Info view in the phone layout, never in both.
 */
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { MissionPhoneBody } from "./mission/MissionPhoneBody";
import { MissionTabRow } from "./mission/MissionTabRow";

const phoneLayout = vi.fn(() => false);
vi.mock("../../hooks/useTaskDetailLayout", () => ({ useTaskDetailLayout: () => ({ phone: phoneLayout(), tablet: false }) }));
vi.mock("./mission/MissionInfoSidebar", () => ({ MissionInfoSidebar: () => null }));
vi.mock("./mission/MissionLeftPanel", () => ({ MissionLeftPanel: () => null }));
vi.mock("./mission/Instruments", () => ({ Instruments: () => null }));
vi.mock("./ProjectChipMenu", () => ({ ProjectChipMenu: () => null }));
vi.mock("../../hooks/useMissionContext", () => ({ useMissionContext: () => ({ data: undefined }) }));
vi.mock("./WatchedByControl", () => ({
  WatchedByControl: ({ placement }: { placement: string }) => <span data-testid={`watch-in-${placement}`} />,
}));

const task = { taskId: "task-1", projectId: "p1", state: "idle" } as ExternalTask;

// The page renders the tab row in the column layouts and the phone body in the phone layout.
function renderBoth(view: "mission" | "info" = "info") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MissionTabRow value="files" onChange={vi.fn()} taskId={task.taskId} />
        {phoneLayout() && (
          <MissionPhoneBody view={view} task={task} model={{} as never} artifacts={null} runLive={false} activeNode={null}
            onNodeClick={vi.fn()} middle={null} agents={{ agents: [] } as never} request={null} docs={{} as never} />
        )}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Watched by placement", () => {
  // @covers FR-01.71
  it("column layouts: in the tab row only", () => {
    phoneLayout.mockReturnValue(false);
    renderBoth();
    expect(screen.getByTestId("watch-in-row")).toBeInTheDocument();
    expect(screen.queryByTestId("watch-in-panel")).toBeNull();
  });

  // @covers FR-01.71
  it("phone: in the Info view only, and only while that view is on screen", () => {
    phoneLayout.mockReturnValue(true);
    renderBoth();
    expect(screen.getByTestId("watch-in-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("watch-in-row")).toBeNull();
  });

  // @covers FR-01.71
  it("phone: a hidden Info view asks for nothing", () => {
    phoneLayout.mockReturnValue(true);
    renderBoth("mission");
    expect(screen.queryByTestId("watch-in-panel")).toBeNull();
  });
});
