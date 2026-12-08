/*
 * @covers FR-01.38
 * A phone/tablet lane collapses to its heading, hides, and shows each entry as
 * one line that opens on demand.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BoardLane } from "./BoardLane";
import { LifecycleBadge } from "./CampaignLaneCard";
import { CampaignStrip, campaignNextStep, campaignSegments } from "./CampaignStrip";
import { PipelineStrip, pipelineNextStep, pipelineSegments } from "./PipelineStrip";
import { RunStatusBadge } from "./SingleSessionRunCard";
import { LaneStrip } from "../common/LaneStrip";
import { BOARD_LANES_KEY, setLanePref } from "../../lib/boardLanePrefs";
import type { Campaign } from "../../lib/campaignsApi";
import type { RunConfigV2 } from "../../lib/run-config-v2";

afterEach(() => localStorage.removeItem(BOARD_LANES_KEY));

function lane() {
  return render(
    <BoardLane lane="campaigns" title="Campaigns" count={1} testId="lane">
      <LaneStrip testId="strip" name="alpha" state="active" progress="1/3" next="Next: B2">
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
    expect(screen.getByTestId("strip-toggle").textContent).toContain("alphaactive1/3Next: B2");
    fireEvent.click(screen.getByTestId("strip-toggle"));
    expect(screen.getByText("full card")).toBeTruthy();
  });
});

// @covers FR-01.38
describe("next step of a strip", () => {
  it("names the campaign's next unit, or the start of a draft", () => {
    const c = (over: Partial<Campaign>) =>
      ({ status: "active", done: 1, total: 3, nextPending: { id: "B2" }, ...over }) as unknown as Campaign;
    expect(campaignNextStep(c({}))).toBe("Next: B2");
    expect(campaignNextStep(c({ nextPending: null }))).toBe("");
  });

  it("labels the state of a strip with the same badge as the card", () => {
    const stateOf = (strip: Parameters<typeof render>[0]) =>
      render(strip).container.querySelector(".lane-strip-state")!.innerHTML;
    const campaign = { slug: "alpha", status: "active", done: 1, total: 3, nextPending: null, steps: [] } as unknown as Campaign;
    expect(stateOf(<CampaignStrip campaign={campaign} />)).toBe(
      render(<LifecycleBadge status="active" />).container.innerHTML,
    );
    const config = { runId: "run-abc", status: "in_progress", pipeline: [], phase_tasks: [] } as unknown as RunConfigV2;
    expect(stateOf(<PipelineStrip config={config}>card</PipelineStrip>)).toBe(
      render(<RunStatusBadge status="in_progress" />).container.innerHTML,
    );
  });

  it("draws one segment per step of a campaign and of a pipeline", () => {
    const steps = ["complete", "in_progress", "failed", "pending", "pending"].map((status, i) => ({ id: `S${i}`, status }));
    expect(campaignSegments({ steps, nextPending: { id: "S3" } } as unknown as Campaign)).toEqual([
      "done", "running", "failed", "ready", "todo",
    ]);
    const config = {
      status: "in_progress",
      pipeline: ["project", "plan", "build"],
      phase_tasks: [{ phase: "project", status: "done" }, { phase: "plan", status: "awaiting_launch" }],
    } as unknown as RunConfigV2;
    expect(pipelineSegments(config)).toEqual(["done", "ready", "todo"]);
    const { container } = render(
      <PipelineStrip config={{ ...config, runId: "run-x" } as RunConfigV2}>card</PipelineStrip>,
    );
    expect([...container.querySelectorAll(".lane-strip-seg i")].map((i) => i.getAttribute("data-s"))).toEqual([
      "done", "ready", "todo",
    ]);
    expect(container.textContent).toContain("1 of 3");
  });

  it("names the running phase before the waiting one", () => {
    const config = (...tasks: [string, string][]) =>
      ({ phase_tasks: tasks.map(([phase, status]) => ({ phase, status })) }) as unknown as RunConfigV2;
    expect(pipelineNextStep(config(["plan", "awaiting_launch"], ["build", "in_progress"]))).toBe("Now: build");
    expect(pipelineNextStep(config(["plan", "awaiting_launch"]))).toBe("Next: plan");
    expect(pipelineNextStep(config(["plan", "done"]))).toBe("");
  });
});
