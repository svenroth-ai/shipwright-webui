/*
 * MissionTopRow on a tablet in the four-tab layout (FR-01.38): the header carries
 * Grade · Tests · Serves and the Shiplog link, and no project pill (a task is
 * moved from its menu); a real phone keeps them in its Info tab.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { MissionTopRow } from "./MissionTopRow";
import type { ExternalTask } from "../../../lib/externalApi";

const width = vi.hoisted(() => ({ value: "medium" as "compact" | "medium" }));
vi.mock("../../../hooks/useMissionState", () => ({ useMissionState: () => "done" }));
vi.mock("../../../hooks/useWidthClass", () => ({ useWidthClass: () => width.value, useInputMode: () => "touch" }));
vi.mock("../../../hooks/useIsCompactViewport", () => ({ useIsCompactViewport: () => true }));
vi.mock("../../../hooks/useTaskDetailLayout", () => ({ useTaskDetailLayout: () => ({ phone: true, tablet: false }) }));

const PROJECTS = [
  { id: "proj-alpha", name: "Alpha", path: "/tmp/alpha", profile: "custom", status: "active" as const, lastActive: "2026-04-01", createdAt: "2026-04-01" },
];

const task: ExternalTask = {
  taskId: "task-42",
  sessionUuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  cwd: "C:/tmp/demo",
  pluginDirs: [],
  title: "Tablet header demo",
  projectId: "proj-alpha",
  state: "active",
  createdAt: "2026-04-20",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
};

function renderRow() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["projects"], PROJECTS);
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ data: PROJECTS }), { status: 200, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <MissionTopRow task={task} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  width.value = "medium";
});

describe("MissionTopRow — tablet in the four-tab layout", () => {
  // @covers FR-01.38
  it("shows the Shiplog link and the instruments in the header", () => {
    renderRow();
    expect(screen.getByTestId("mission-open-ships-log-header")).toHaveAttribute("href", "/projects");
    expect(screen.getByTestId("task-detail-sub-row")).toBeInTheDocument();
    expect(screen.getByTestId("mission-instruments")).toBeInTheDocument();
    expect(screen.queryAllByTestId("project-chip-trigger")).toHaveLength(0); // no project pill: a task is moved from its menu
  });

  // @covers FR-01.38
  it("leaves them to the Info tab on a real phone", () => {
    width.value = "compact";
    renderRow();
    expect(screen.queryByTestId("mission-open-ships-log-header")).toBeNull();
  });
});
