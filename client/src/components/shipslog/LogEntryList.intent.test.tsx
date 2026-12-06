/*
 * LogEntryList - CAP/SCN labels on a log entry (intent pyramid U9a): shown when
 * the intent report knows the run's requirements, nothing when it does not; the
 * label is one button into the intent view and the entry itself is unchanged.
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { LogEntryList } from "./LogEntryList";
import type { RunsResponse, RunDataJoin } from "../../lib/runDataApi";
import { intentReportFixture } from "./intentReportFixture";

const runsMock = vi.fn<() => { data: RunsResponse | undefined }>();
vi.mock("../../hooks/useRunData", () => ({ useProjectRuns: () => runsMock() }));
vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: () => ({ data: [] }) }));

function run(runId: string, affectedFrs: string[]): RunDataJoin {
  return {
    runId, ts: "2026-07-12T10:00:00Z", source: "iterate", intent: "feature", changeType: "feature",
    summary: `run ${runId}`, description: null, commit: "abcdef1234567", specImpact: "add", specImpactRaw: "add",
    affectedFrs, newFrs: [], tests: { passed: 1, total: 1, skipped: null }, gates: null, phaseDurations: null,
    campaign: null, subIterateId: null,
  };
}

const renderList = (props: Partial<React.ComponentProps<typeof LogEntryList>> = {}) =>
  render(
    <MemoryRouter>
      <LogEntryList projectId="p1" {...props} />
    </MemoryRouter>,
  );

beforeEach(() => {
  runsMock.mockReset();
  runsMock.mockReturnValue({
    data: { status: "ok", runs: [run("r-known", ["FR-02.01"]), run("r-unknown", ["FR-77.01"])], runCount: 2, gradeTrend: [], pipelinePhaseDurations: [], skippedLines: 0 },
  });
});

// @covers FR-01.59
describe("LogEntryList - intent labels", () => {
  it("labels an entry with the CAPs and SCNs it touched and links the intent view", async () => {
    const onOpenIntent = vi.fn();
    renderList({ intentReport: intentReportFixture(), onOpenIntent });
    const label = screen.getByTestId("shipslog-intent-labels-r-known");
    expect(label.textContent).toBe("SCN-02");
    await userEvent.click(label);
    expect(onOpenIntent).toHaveBeenCalledTimes(1);
  });

  it("shows nothing for a run the report does not know", () => {
    renderList({ intentReport: intentReportFixture(), onOpenIntent: () => {} });
    expect(screen.queryByTestId("shipslog-intent-labels-r-unknown")).toBeNull();
    expect(screen.getByTestId("shipslog-entry-r-unknown")).toBeTruthy();
  });

  it("shows no label at all without a report (existing projects look as before)", () => {
    const first = renderList({ onOpenIntent: () => {} });
    expect(screen.queryByTestId("shipslog-intent-labels-r-known")).toBeNull();
    first.unmount();
    renderList({ intentReport: null });
    expect(screen.queryByTestId("shipslog-intent-labels-r-known")).toBeNull();
  });
});