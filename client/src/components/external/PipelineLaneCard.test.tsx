import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { PipelineLaneCard } from "./PipelineLaneCard";
import type { Project } from "../../types";
import type { RunConfigResponse, RunConfigV2, RunMode } from "../../lib/run-config-v2";

// Stub both representations — this test only proves the mode SELECTION + the
// lane wrapper; each card's rendering is covered by its own test.
vi.mock("./SingleSessionRunCard", () => ({
  SingleSessionRunCard: () => <div data-testid="stub-single-session" />,
  RunStatusBadge: () => <span />,
}));
const gate = vi.hoisted(() => ({ active: false }));
vi.mock("../../hooks/useDesignGate", () => ({
  useDesignGate: () => ({ data: { active: gate.active } }),
}));
vi.mock("./PipelineStripAction", () => ({
  PipelineStripAction: ({ atDesignGate }: { atDesignGate: boolean }) =>
    atDesignGate ? <button type="button">Review mockups</button> : null,
}));
vi.mock("./MasterTaskCard", () => ({
  MasterTaskCard: () => <div data-testid="stub-master-task" />,
}));

const PROJECT: Project = {
  id: "p1", name: "proj", path: "/proj", profile: "node",
  status: "active", lastActive: "", createdAt: "",
};

function okResponse(mode?: RunMode): RunConfigResponse {
  const config = {
    schemaVersion: 2,
    runId: "run-a1b2c3d4",
    scope: "full_app",
    autonomy: "guided",
    deploy_target: "none",
    pipeline: ["project"],
    runConditions: { securityEnabled: false, splitMode: null, aikidoClientIdPresent: false },
    splits_frozen: [],
    status: "in_progress",
    completed_phase_task_ids: [],
    phase_tasks: [],
    created_at: "2026-07-09T00:00:00.000Z",
    ...(mode ? { mode } : {}),
  } as RunConfigV2;
  return { status: "ok", config, readyToLaunchTasks: [], diagnostics: { droppedPhaseTaskIds: [], warnings: [] } };
}

/** The run is a one-line strip; open it to reach the run card. */
function renderOpen(mode?: RunMode) {
  render(<PipelineLaneCard runConfig={okResponse(mode)} project={PROJECT} />);
  fireEvent.click(screen.getByTestId("pipeline-strip-run-a1b2c3d4-toggle"));
}

describe("PipelineLaneCard — mode selection", () => {
  beforeEach(() => localStorage.clear());

  // @covers FR-01.38
  it("remembers that a run was opened", () => {
    const first = render(<PipelineLaneCard runConfig={okResponse("single_session")} project={PROJECT} />);
    fireEvent.click(screen.getByTestId("pipeline-strip-run-a1b2c3d4-toggle"));
    first.unmount();
    render(<PipelineLaneCard runConfig={okResponse("single_session")} project={PROJECT} />);
    expect(screen.getByTestId("stub-single-session")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pipeline-strip-run-a1b2c3d4-close"));
    expect(screen.queryByTestId("stub-single-session")).toBeNull();
  });

  // @covers FR-01.38
  it("says on a collapsed lane heading that the mockups wait for review", () => {
    gate.active = true;
    render(<PipelineLaneCard runConfig={okResponse("single_session")} project={PROJECT} />);
    const head = screen.getByTestId("task-board-pipelines-lane-collapse");
    expect(head).not.toHaveTextContent("Review mockups");
    fireEvent.click(head);
    expect(head).toHaveTextContent("Review mockups");
    fireEvent.click(head);
    gate.active = false;
  });

  // @covers FR-01.38
  it("shows the run as one line until the strip is opened", () => {
    render(<PipelineLaneCard runConfig={okResponse("single_session")} project={PROJECT} />);
    expect(screen.getByTestId("pipeline-strip-run-a1b2c3d4-toggle")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("stub-single-session")).toBeNull();
  });

  // @covers FR-01.38
  it("says on the closed line that the mockups wait for review", () => {
    gate.active = true;
    render(<PipelineLaneCard runConfig={okResponse("single_session")} project={PROJECT} />);
    expect(screen.getByTestId("pipeline-strip-run-a1b2c3d4")).toHaveTextContent("Review mockups");
    gate.active = false;
  });

  // @covers FR-01.38
  it("shows a replacing run as one line again", () => {
    const first = okResponse("single_session");
    const { rerender } = render(<PipelineLaneCard runConfig={first} project={PROJECT} />);
    fireEvent.click(screen.getByTestId("pipeline-strip-run-a1b2c3d4-toggle"));
    const next = okResponse("single_session") as Extract<RunConfigResponse, { status: "ok" }>;
    next.config = { ...next.config, runId: "run-ffff0000" };
    rerender(<PipelineLaneCard runConfig={next} project={PROJECT} />);
    expect(screen.getByTestId("pipeline-strip-run-ffff0000-toggle")).toHaveAttribute("aria-expanded", "false");
  });

  // @covers FR-01.01
  it("renders nothing when there is no run-config", () => {
    const { container } = render(<PipelineLaneCard runConfig={undefined} project={PROJECT} />);
    expect(container.firstChild).toBeNull();
  });

  // @covers FR-01.01
  it("renders nothing for a non-ok run-config (missing / v1 / invalid)", () => {
    const { container } = render(<PipelineLaneCard runConfig={{ status: "missing" }} project={PROJECT} />);
    expect(container.firstChild).toBeNull();
  });

  // @covers FR-01.01
  it("renders nothing when no project is resolved", () => {
    const { container } = render(<PipelineLaneCard runConfig={okResponse("single_session")} project={null} />);
    expect(container.firstChild).toBeNull();
  });

  // @covers FR-01.01
  it("renders the SingleSessionRunCard for a single_session run (not MasterTaskCard)", () => {
    renderOpen("single_session");
    expect(screen.getByTestId("task-board-pipelines-lane")).toBeInTheDocument();
    expect(screen.getByText("Pipelines")).toBeInTheDocument();
    expect(screen.getByTestId("stub-single-session")).toBeInTheDocument();
    expect(screen.queryByTestId("stub-master-task")).toBeNull();
  });

  // @covers FR-01.01
  it("renders the MasterTaskCard for a multi_session run (not SingleSessionRunCard)", () => {
    renderOpen("multi_session");
    expect(screen.getByTestId("stub-master-task")).toBeInTheDocument();
    expect(screen.queryByTestId("stub-single-session")).toBeNull();
  });

  // trg-0f040744 finding 2: the absent-read fallback is
  // now "standalone" (the framework's INERT_MODE sentinel), not the retired
  // multi_session literal; the SELECTION behaviour is unchanged either way
  // (anything other than single_session renders MasterTaskCard).
  // @covers FR-01.01
  it("renders the MasterTaskCard for a mode-less legacy run (defaults to standalone, not single_session)", () => {
    renderOpen();
    expect(screen.getByTestId("stub-master-task")).toBeInTheDocument();
    expect(screen.queryByTestId("stub-single-session")).toBeNull();
  });
});
