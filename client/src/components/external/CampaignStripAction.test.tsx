/*
 * @covers FR-01.38
 * The button on a closed campaign or pipeline line: which one is shown, that it
 * uses the card's own launch path, and that two presses start only once.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CampaignStrip } from "./CampaignStrip";
import { MasterRunLaunchButton } from "./MasterRunLaunchButton";
import { PipelineStripAction } from "./PipelineStripAction";
import { useContinuePipeline } from "../../hooks/useContinuePipeline";
import type { Project } from "../../types";
import type { Campaign } from "../../lib/campaignsApi";
import type { PhaseTask, RunConfigV2 } from "../../lib/run-config-v2";

const readiness = vi.hoisted(() => vi.fn());
vi.mock("../../lib/campaignReadinessApi", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchCampaignReadiness: readiness,
}));
const start = vi.hoisted(() => vi.fn(() => new Promise(() => {})));
vi.mock("../../lib/campaignsApi", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  startCampaign: start,
}));
const proceed = vi.hoisted(() => vi.fn(() => new Promise(() => {})));

const create = vi.hoisted(() => vi.fn(() => new Promise(() => {})));
vi.mock("../../lib/externalApi", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getRunConfig: proceed,
  createTask: create,
}));
vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: () => ({ data: [] }) }));

const PROJECT = { id: "p1", name: "p", path: "/p" } as never;
const step = (id: string, status: string, dependsOn: string[] = []) => ({
  id, title: id, slug: id, status, specPath: `spec/${id}.md`, dependsOn,
});
const campaign = (over: Record<string, unknown> = {}) =>
  ({
    slug: "alpha", status: "active", done: 1, total: 3, intent: "", branchStrategy: null, expandsTriage: null,
    steps: [step("B1", "complete"), step("B2", "pending"), step("B3", "pending")],
    nextPending: { id: "B2", specPath: "spec/B2.md" },
    ...over,
  }) as unknown as Campaign;

const inApp = (ui: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  readiness.mockReset();
  readiness.mockResolvedValue({ status: "no-loop" });
  start.mockClear();
  proceed.mockClear();
});

// @covers FR-01.38
describe("closed campaign line", () => {
  it("offers Launch <next step> and asks for confirmation without opening the line", async () => {
    inApp(<CampaignStrip campaign={campaign()} project={PROJECT} />);
    const button = screen.getByTestId("strip-campaign-step-launch-alpha");
    expect(button).toHaveTextContent("Launch B2");
    expect(readiness).not.toHaveBeenCalled(); // no dependencies: nothing to ask yet
    fireEvent.click(button);
    expect(await screen.findByRole("dialog")).toHaveTextContent("spec/B2.md");
    await waitFor(() => expect(readiness).toHaveBeenCalled());
    expect(screen.getByTestId("campaign-strip-alpha-toggle")).toHaveAttribute("aria-expanded", "false");
  });

  it("offers the step the scheduler reports ready when steps depend on each other", async () => {
    const unit = (id: string, ready: boolean) => ({ id, ready, state: "pending", blocked_by: [] });
    readiness.mockResolvedValue({
      status: "report",
      report: { supported: true, finalized: false, branch_strategy: "stacked", units: [unit("B2", false), unit("B3", true)] },
    });
    const c = campaign({ steps: [step("B1", "complete"), step("B2", "pending", ["B9"]), step("B3", "pending", ["B1"])] });
    inApp(<CampaignStrip campaign={c} project={PROJECT} />);
    expect(await screen.findByTestId("strip-campaign-step-launch-alpha-B3")).toHaveTextContent("Launch B3");
  });

  it("starts a draft once, however often line and card are pressed", async () => {
    inApp(<CampaignStrip campaign={campaign({ status: "draft" })} project={PROJECT} />);
    fireEvent.click(screen.getByTestId("campaign-strip-alpha-toggle"));
    fireEvent.click(screen.getByTestId("strip-campaign-start-alpha"));
    fireEvent.click(screen.getByTestId("campaign-start-alpha"));
    await waitFor(() => expect(screen.getByTestId("campaign-start-alpha")).toBeDisabled());
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("has no button for a finished or dismissed campaign", () => {
    inApp(<CampaignStrip campaign={campaign({ status: "complete" })} project={PROJECT} />);
    inApp(<CampaignStrip campaign={campaign({ slug: "beta", dismissed: true })} project={PROJECT} />);
    expect(screen.queryByText(/^(Launch|Start)/)).toBeNull();
  });
});

// @covers FR-01.38
describe("closed pipeline line of a multi-session run", () => {
  const config = { runId: "run-m", status: "in_progress", pipeline: ["plan"], phase_tasks: [] } as unknown as RunConfigV2;
  const ready = { phaseTaskId: "pt-1", phase: "plan", status: "awaiting_launch" } as unknown as PhaseTask;

  it("launches the ready phase once, even when pressed from two places", async () => {
    const action = <PipelineStripAction project={PROJECT} config={config} ready={ready} atDesignGate={false} onReview={() => {}} />;
    inApp(<>{action}{action}</>);
    const [first, second] = screen.getAllByRole("button", { name: "Launch plan" });
    fireEvent.click(first);
    fireEvent.click(second);
    await waitFor(() => expect(proceed).toHaveBeenCalled());
    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it("refuses another phase while one is being launched", async () => {
    const other = { ...ready, phaseTaskId: "pt-2", phase: "build" } as PhaseTask;
    const project = { id: "p2", name: "p", path: "/p" } as never;
    const action = (task: PhaseTask) => (
      <PipelineStripAction project={project} config={config} ready={task} atDesignGate={false} onReview={() => {}} />
    );
    inApp(<>{action(ready)}{action(other)}</>);
    fireEvent.click(screen.getByRole("button", { name: "Launch plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Launch build" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("another phase of this project is being launched");
    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(1));
  });
});

// @covers FR-01.38
describe("closed pipeline line of a single-session run", () => {
  it("creates one master task when line and card are both pressed", async () => {
    const config = { runId: "run-s", status: "in_progress", pipeline: [], phase_tasks: [] } as unknown as RunConfigV2;
    inApp(
      <>
        <MasterRunLaunchButton project={PROJECT} config={config} strip />
        <MasterRunLaunchButton project={PROJECT} config={config} />
      </>,
    );
    fireEvent.click(screen.getByTestId("strip-master-run-launch-run-s"));
    fireEvent.click(screen.getByTestId("master-run-launch-run-s"));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("refuses a named phase while an unnamed continuation is running", async () => {
    const project = { id: "p3", name: "p", path: "/p" } as Project;
    let next!: ReturnType<typeof useContinuePipeline>;
    const Probe = () => {
      next = useContinuePipeline();
      return null;
    };
    inApp(<Probe />);
    void next({ project });
    await expect(next({ project, phaseTaskId: "pt-1" })).resolves.toMatchObject({
      ok: false,
      detail: "another phase of this project is being launched",
    });
    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(1));
  });
});
