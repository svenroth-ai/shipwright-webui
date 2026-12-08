/*
 * @covers FR-01.38
 * A phone/tablet lane collapses to its heading, hides, and shows each entry as
 * one line that opens on demand.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { BoardLane } from "./BoardLane";
import { LifecycleBadge } from "./CampaignLaneCard";
import { CampaignStrip, campaignSegments } from "./CampaignStrip";
import { PipelineStrip, pipelineSegments } from "./PipelineStrip";
import { RunStatusBadge } from "./SingleSessionRunCard";
import { LaneStrip } from "../common/LaneStrip";
import { BOARD_LANES_KEY, setLanePref } from "../../lib/boardLanePrefs";
import type { Campaign } from "../../lib/campaignsApi";
import type { RunConfigV2 } from "../../lib/run-config-v2";

afterEach(() => localStorage.removeItem(BOARD_LANES_KEY));

// the strips' buttons need the app's query client and router
const inApp = (ui: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const PROJECT = { id: "p1", name: "p", path: "/p" } as never;

function lane() {
  return render(
    <BoardLane lane="campaigns" title="Campaigns" count={1} testId="lane">
      <LaneStrip testId="strip" name="alpha" state="active" progress="1/3" action={<button type="button">Launch B2</button>}>
        <p>full card</p>
      </LaneStrip>
    </BoardLane>,
  );
}

// @covers FR-01.38
describe("BoardLane", () => {
  it("collapses to its heading and remembers it across a remount", () => {
    const first = lane();
    fireEvent.click(screen.getByTestId("lane-collapse"));
    expect(screen.queryByTestId("strip")).toBeNull();
    first.unmount();
    lane();
    expect(screen.getByTestId("lane-collapse").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("strip")).toBeNull();
  });

  it("renders nothing while hidden", () => {
    lane();
    act(() => setLanePref("campaigns", { hidden: true }));
    expect(screen.queryByTestId("lane")).toBeNull();
  });

  it("opens a strip into the full card on demand", () => {
    lane();
    expect(screen.queryByText("full card")).toBeNull();
    expect(screen.getByTestId("strip-toggle").textContent).toContain("alphaactive1/3");
    // the action stands beside the toggle and does not open the line
    fireEvent.click(screen.getByRole("button", { name: "Launch B2" }));
    expect(screen.queryByText("full card")).toBeNull();
    fireEvent.click(screen.getByTestId("strip-chevron"));
    expect(screen.getByText("full card")).toBeTruthy();
    fireEvent.click(screen.getByTestId("strip-toggle"));
    expect(screen.queryByText("full card")).toBeNull();
  });
});

// @covers FR-01.38
describe("state and progress of a strip", () => {
  it("labels the state of a strip with the same badge as the card", () => {
    const stateOf = (strip: Parameters<typeof render>[0]) =>
      inApp(strip as ReactElement).container.querySelector(".lane-strip-state")!.innerHTML;
    const campaign = { slug: "alpha", status: "active", done: 1, total: 3, nextPending: null, steps: [] } as unknown as Campaign;
    expect(stateOf(<CampaignStrip campaign={campaign} />)).toBe(
      render(<LifecycleBadge status="active" />).container.innerHTML,
    );
    const config = { runId: "run-abc", status: "in_progress", pipeline: [], phase_tasks: [] } as unknown as RunConfigV2;
    expect(stateOf(<PipelineStrip config={config} project={PROJECT}>card</PipelineStrip>)).toBe(
      render(<RunStatusBadge status="in_progress" />).container.innerHTML,
    );
  });

  it("draws one segment per step of a campaign and of a pipeline", () => {
    const steps = ["complete", "in_progress", "failed", "pending", "pending"].map((status, i) => ({ id: `S${i}`, status }));
    expect(campaignSegments({ steps, nextPending: { id: "S3" } } as unknown as Campaign)).toEqual([
      "done", "running", "failed", "todo", "todo",
    ]);
    const config = {
      status: "in_progress",
      pipeline: ["project", "plan", "build"],
      phase_tasks: [{ phase: "project", status: "done" }, { phase: "plan", status: "awaiting_launch" }],
    } as unknown as RunConfigV2;
    expect(pipelineSegments(config)).toEqual(["done", "ready", "todo"]);
    const { container } = inApp(
      <PipelineStrip config={{ ...config, runId: "run-x" } as RunConfigV2} project={PROJECT}>card</PipelineStrip>,
    );
    expect([...container.querySelectorAll(".lane-strip-seg i")].map((i) => i.getAttribute("data-s"))).toEqual([
      "done", "ready", "todo",
    ]);
    expect(container.textContent).toContain("1 of 3");
  });

});
