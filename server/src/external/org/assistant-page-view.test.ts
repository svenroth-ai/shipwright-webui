/*
 * assistant-page-view.test.ts — "What it finished" is capped (assistant-sessions
 * WU 14D, from the WU 14B review): every Approve adds an output, so the page
 * view carries the newest FINISHED_MAX and the total, never an unbounded list.
 */
import { describe, expect, it } from "vitest";

import type { LeadwrightState } from "../../core/leadwright-state-reader.js";
import { makeAssistant } from "../../test/leadwright-state-fixture.js";
import { FINISHED_MAX, toAssistantPageView } from "./assistant-page-view.js";

function stateWith(n: number): LeadwrightState {
  const outputs: Record<string, unknown> = {};
  for (let i = 1; i <= n; i++) {
    const at = new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString();
    outputs[`o${i}`] = { rev: 1, assistant: "planner", name: "content plan", ref: `plan-${i}.md`, status: "approved", at };
  }
  return { schemaVersion: 1, assistants: { planner: makeAssistant("planner", { name: "Content planner" }) }, outputs } as unknown as LeadwrightState;
}

describe("toAssistantPageView: finished outputs", () => {
  // @covers FR-01.71
  it("carries every finished output and its total while there are at most FINISHED_MAX", () => {
    const view = toAssistantPageView(stateWith(12), "planner");
    expect(view?.finished).toHaveLength(12);
    expect(view?.finishedTotal).toBe(12);
  });

  // @covers FR-01.71
  it("above FINISHED_MAX carries the newest FINISHED_MAX and the real total", () => {
    const view = toAssistantPageView(stateWith(FINISHED_MAX + 25), "planner");
    expect(view?.finished).toHaveLength(FINISHED_MAX);
    expect(view?.finishedTotal).toBe(FINISHED_MAX + 25);
    expect(view?.finished[0].id).toBe(`o${FINISHED_MAX + 25}`);
    expect(view?.finished[FINISHED_MAX - 1].id).toBe("o26");
  });
});
