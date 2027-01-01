import { describe, expect, it } from "vitest";

import { buildProjectLogModel, SW_SPARK_BARS } from "./projectLogStats";
import type { RunDataJoin, RunsResponse } from "./runDataApi";

const runs = Array.from({ length: 400 }, (_, i) => ({
  runId: `c${i}`,
  ts: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  summary: null,
  affectedFrs: [],
  newFrs: [],
  tests: { passed: i, total: 400, skipped: null },
})) as unknown as RunDataJoin[];
const response: RunsResponse = {
  status: "ok",
  runs: [...runs].reverse(),
  runCount: runs.length,
  gradeTrend: [],
  pipelinePhaseDurations: [],
  skippedLines: 0,
};

describe("project card bars", () => {
  // @covers FR-01.59
  it("are the newest changes of a 2.0 project, and still count every change", () => {
    const model = buildProjectLogModel(response, null, true);
    expect(model.spark).toHaveLength(SW_SPARK_BARS);
    expect(model.spark.at(-1)).toBeCloseTo((399 / 400) * 100);
    expect(model.runs).toBe(400);
  });

  // @covers FR-01.59
  it("stay one per run for a 1.0 project", () => {
    expect(buildProjectLogModel(response, null).spark).toHaveLength(400);
  });
});
