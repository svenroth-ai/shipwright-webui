/* A status export shaped like the one Shipwright 2.0 prints, with invented content. */
import type { SwStatus } from "./sw-status-reader.js";

export function change(id: string, over: Partial<SwStatus["changes"][number]> = {}): SwStatus["changes"][number] {
  return {
    id,
    intent: `Intent of ${id}`,
    next_step: "implement",
    reason: "Commit the implementation",
    stop: null,
    open_decisions: [],
    delivery: { status: "not delivered", date: null, revision: null },
    unavailable: null,
    ...over,
  };
}

export const STATUS: SwStatus = {
  schema_version: 1,
  changes: [
    change("shipped", {
      next_step: "Delivered",
      reason: null,
      delivery: { status: "delivered", date: "2026-12-20T10:00:00+01:00", revision: "abc1234def" },
    }),
    change("building-the-test-view"),
    change("needs-an-answer", { next_step: "clarify", reason: "Record the owner's decision", confirmation: { question: "Keep it?", answer: null } } as never),
    change("needs-consent", { next_step: "stop", stop: null, reason: "Confirm the wording", open_decisions: ["FR-01.01/AC1"] }),
    change("blocked-by-a-check", { next_step: "stop", stop: "Review rejected three times", reason: "Review rejected three times" }),
    change("has-findings", { next_step: "fix", reason: "Fix the failing check" }),
    change("d", { run_active: true } as never),
    change("broken-record", { next_step: null, reason: null, unavailable: "The branch holds no change record" }),
  ],
  campaigns: [
    {
      id: "first-campaign",
      reason: null,
      changes: [
        { id: "a", intent: "First", depends_on: [], state: "delivered", stop: null, unavailable: null },
        { id: "b", intent: "Second", depends_on: ["a"], state: "can start now", stop: null, unavailable: null },
        { id: "c", intent: "Third", depends_on: ["b"], state: "waits", stop: null, unavailable: null },
        { id: "d", intent: "Fourth", depends_on: [], state: "under way", stop: null, unavailable: null },
        { id: "f", intent: "Sixth", depends_on: [], state: "under way", stop: null, unavailable: null, reason: "Without a worktree" },
        { id: "e", intent: "Fifth", depends_on: [], state: "under way", stop: "Stopped", unavailable: null },
      ],
    },
    { id: "bad-plan", reason: "Campaign bad-plan.json: Invalid schema version", changes: [] },
  ],
};
