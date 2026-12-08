/*
 * @covers FR-01.38
 * A phone/tablet lane collapses to its heading, hides, and shows each entry as
 * one line that opens on demand.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BoardLane } from "./BoardLane";
import { campaignNextStep } from "./CampaignStrip";
import { pipelineNextStep } from "./PipelineStrip";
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

  it("names the running phase before the waiting one", () => {
    const config = (...tasks: [string, string][]) =>
      ({ phase_tasks: tasks.map(([phase, status]) => ({ phase, status })) }) as unknown as RunConfigV2;
    expect(pipelineNextStep(config(["plan", "awaiting_launch"], ["build", "in_progress"]))).toBe("Now: build");
    expect(pipelineNextStep(config(["plan", "awaiting_launch"]))).toBe("Next: plan");
    expect(pipelineNextStep(config(["plan", "done"]))).toBe("");
  });
});
