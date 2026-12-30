import { describe, expect, it } from "vitest";

import type { SwChangeDetail } from "./sw-change-reader.js";
import { buildSwMissionContext, swReviewRows, swStage } from "./sw-mission.js";

const change: SwChangeDetail = {
  schema_version: 1,
  id: "invented-change",
  intent: "Show the invented course",
  next_step: "stop",
  reason: "The invented review did not converge.",
  question: { question: "Keep the invented limit?" },
  planned_impact: { "FR-09.01/AC2": { behavior: "modify" } },
  steps: [
    { time: "2026-01-01T10:00:00Z", step: "start", result: "created" },
    { time: "2026-01-01T10:01:00Z", step: "test-first", result: "red" },
    { time: "2026-01-01T10:02:00Z", step: "test-first", result: "red" },
    { time: "2026-01-01T10:03:00Z", step: "review-code", verdict: "rejected", model: "model-x", result: "recorded" },
    { time: "2026-01-01T10:04:00Z", step: "test", result: "verified" },
  ],
  reviews: [
    { step: "review-code", verdict: "rejected", findings: [{ blocking: true, text: "Missing bound" }], reviewer_model: "model-x", checked_revision: "abcdef123456" },
    { step: "review-code", verdict: "approved", findings: [], reviewer_model: "model-x" },
  ],
};
const snapshot = { change, error: null };
const artifactKinds = (c: ReturnType<typeof buildSwMissionContext>) => c.artifacts.map((a) => a.kind);

describe("the Mission view of a 2.0 change", () => {
  // @covers FR-01.66
  it("shows the recorded steps in order, the open question and the reviews with their findings", () => {
    const context = buildSwMissionContext("invented-change", snapshot, { available: true });
    expect(context.record.summary).toBe("Show the invented course");
    expect(context.record.feed.outcome).toBe("Stopped");
    expect(context.record.feed.cards.map((c) => c.text)).toEqual([
      "Start: created",
      "Test first: red (2 times)",
      "Review code: rejected",
      "Test: verified",
      "Open question: Keep the invented limit?",
    ]);
    expect(context.record.feed.cards[2]).toMatchObject({ kind: "review", artifact: "review" });
    expect(artifactKinds(context)).toEqual(["spec", "review"]);
    expect(context.servesFrId).toBe("FR-09.01");
  });

  // @covers FR-01.66
  it("shows the delivery of a delivered change and where it stands", () => {
    const delivered = { ...change, next_step: "Delivered", question: null, delivery: { status: "delivered", date: "2026-01-02", pull_request: "7", revision: "0123abc" } };
    const context = buildSwMissionContext("invented-change", { change: delivered, error: null }, { available: false });
    expect(context.record.stage).toBe("Merge");
    expect(context.record.feed.cards.at(-1)).toMatchObject({ kind: "delivery", artifact: "commit" });
    expect(artifactKinds(context)).toEqual(["review", "commit"]);
    const commit = context.artifacts.find((a) => a.kind === "commit");
    expect(commit?.kind === "commit" && commit.detail).toMatchObject({ prNumber: 7, merge: "merged" });
  });

  // @covers FR-01.66
  it("links the pull request the export names, and only a web address", () => {
    const url = (pull_request_url: string) => {
      const delivered = { ...change, delivery: { status: "delivered", pull_request: "7", pull_request_url } };
      const commit = buildSwMissionContext("invented-change", { change: delivered, error: null }, { available: false })
        .artifacts.find((a) => a.kind === "commit");
      return commit?.kind === "commit" && commit.detail?.type === "commit" ? commit.detail.prUrl : undefined;
    };
    expect(url("https://example.invalid/r/pull/7")).toBe("https://example.invalid/r/pull/7");
    expect(url("javascript:alert(1)")).toBeNull();
  });

  // @covers FR-01.66
  it("does not show a change as running that no loop works on", () => {
    const open = { ...change, next_step: "build" };
    const shown = (run_active: boolean | null) => {
      const context = buildSwMissionContext("invented-change", { change: { ...open, run_active }, error: null }, { available: false });
      return [context.runLive, context.record.feed.outcome];
    };
    expect([shown(true), shown(null), shown(false)]).toEqual([[true, "In progress"], [true, "In progress"], [false, "Idle"]]);
  });

  // @covers FR-01.66
  it("reads the stage from the next step, or for a stopped change from its last step", () => {
    expect(swStage({ ...change, next_step: "review-plan" })).toBe("Spec");
    expect(swStage(change)).toBe("Test");
    expect(swStage({ schema_version: 1, id: "x", next_step: null })).toBeNull();
  });

  // @covers FR-01.66
  it("reads several records of one review kind as one row and never counts unread findings as none", () => {
    const rows = swReviewRows(change.reviews!);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reviewType: "code", findingsCount: 1, parseStatus: "structured" });
    expect(rows[0].note).toBe("Verdict: rejected, checked at abcdef12; Verdict: approved");
    expect(swReviewRows([{ step: "equivalence", verdict: null, findings: null }])[0].parseStatus).toBe("unstructured");
  });

  // @covers FR-01.66
  it("keeps a confirmation open with its recorded answer and never calls partly read findings complete", () => {
    const answered = { ...change, confirmation: { question: "Keep it?", answer: "yes" }, observed_impact: {} as unknown as string[] };
    const card = buildSwMissionContext("invented-change", { change: answered, error: null }, { available: false }).record.feed.cards.at(-1);
    expect(card).toMatchObject({ text: "To confirm: Keep it?", explanation: "Recorded answer: yes" });
    const [each] = swReviewRows([{ step: "equivalence", verdict: null, findings: null, verdicts: { AC1: "changed" } }]);
    expect(each.note).toBe("AC1 changed");
    const [row] = swReviewRows([change.reviews![0], { step: "review-code", findings: null }]);
    expect(row.parseStatus).toBe("partial");
    expect(row.findings[0].title).toBe("Review 1: Missing bound");
  });

  // @covers FR-01.66
  it("shows the text as unavailable when the document command failed", () => {
    const context = buildSwMissionContext("invented-change", snapshot, { available: false, error: "The show command failed." });
    expect(context.artifacts[0]).toMatchObject({ kind: "spec", state: "unavailable", summary: "The show command failed." });
  });

  // @covers FR-01.66
  it("says it is still reading, or why it cannot, and shows nothing else", () => {
    const reading = buildSwMissionContext("invented-change", { change: null, error: null }, { available: false });
    expect(reading.record).toMatchObject({ pending: true, stage: null });
    expect(reading.artifacts).toEqual([]);
    const failed = buildSwMissionContext("invented-change", { change: null, error: "No such change." }, { available: false });
    expect(failed.record.pending).toBe(false);
    expect(failed.record.summary).toContain("No such change.");
  });
});
