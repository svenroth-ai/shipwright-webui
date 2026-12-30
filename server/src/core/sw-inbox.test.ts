/*
 * The open product decisions of a Shipwright 2.0 status export as Inbox
 * entries. Invented changes and findings only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { swInboxEntries, swProjectQuestions } from "./sw-inbox.js";
import type { SwSnapshot } from "./sw-status-reader.js";

const change = (id: string, confirmation: unknown) => ({ id, intent: "x", next_step: "stop", confirmation });
const finding = (id: string, over: Record<string, unknown>) => ({
  id, state: "open", title: `Finding ${id}`, location: "a.py", rule: "R-1", needs_decision: false, due: false,
  return_date: null, ...over,
});

const snapshot: SwSnapshot = {
  error: null,
  status: {
    schema_version: 1,
    changes: [
      change("one", { question: "Is this right?", answer: "Yes.", proposal: "# Change: one", unavailable: null }),
      change("two", { question: null, answer: null, proposal: "# Change: two", unavailable: "no decision" }),
      change("three", null),
    ] as never,
    open_findings: [
      finding("F-1", { needs_decision: true }),
      finding("F-2", { state: "deferred", due: true, return_date: "2026-12-29" }),
      finding("F-3", {}),
      { file: "F-4.json", unavailable: "not JSON" },
    ],
  },
};

describe("Shipwright 2.0 product decisions in the Inbox", () => {
  // @covers FR-01.04
  it("lists confirmations and the findings that need a decision or are due, nothing else", () => {
    const rows = swProjectQuestions("p", snapshot);
    expect(rows.map((r) => [r.refId, r.title])).toEqual([
      ["one", "Is this right?"],
      ["two", "two: confirmation needed"],
      ["F-1", "Finding F-1"],
      ["F-2", "Finding F-2"],
    ]);
    expect(rows[0].text).toBe("**Question:** Is this right?\n\n**Proposed answer:** Yes.\n\n# Change: one");
    expect(rows[1].text).toContain("**Cannot be confirmed:** no decision");
    expect(rows[3].text).toContain("Due since 2026-12-29.");
    expect(new Set(rows.map((r) => r.sessionUuid)).size).toBe(4);
  });

  // @covers FR-01.04
  it("says so when the status cannot be read", () => {
    expect(swProjectQuestions("p", { status: null, error: "boom" })).toMatchObject([{ notice: "error", text: "boom" }]);
    expect(swProjectQuestions("p", { status: null, error: null })).toMatchObject([{ notice: "loading" }]);
  });

  // @covers FR-01.04
  it("reads 2.0 projects only", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-inbox-"));
    writeFileSync(path.join(dir, "sw.py"), "");
    const projects: Record<string, object> = {
      old: { id: "old", path: dir, settings: {} },
      sw: { id: "sw", path: dir, settings: { shipwrightVersion: "2.0" } },
    };
    let reads = 0;
    const deps = { getKnownProjectIds: () => Object.keys(projects), getProjectById: (id: string) => projects[id] };
    const rows = swInboxEntries(deps, { read: () => (reads++, snapshot) });
    rmSync(dir, { recursive: true, force: true });
    expect(rows.every((r) => r.projectId === "sw")).toBe(true);
    expect([rows.length, reads]).toEqual([4, 1]);
  });
  // @covers FR-01.04
  it("lists every stopped change with its reason, whether or not a decision answers it", () => {
    const stopped = (id: string, question: unknown) => ({ id, intent: "x", next_step: "stop", question });
    const rows = swProjectQuestions("p", {
      error: null,
      status: {
        schema_version: 1,
        changes: [
          stopped("limit", { question: "Three rejections.", answer_kind: "decision", unavailable: null,
            decision: { id: "limit-answer", type: "engineering", affected: ["FR-1", "FR-2"] } }),
          stopped("product", { question: "Which wording?", answer_kind: "decision", unavailable: null,
            decision: { id: "product-answer", type: "product", affected: [] } }),
          stopped("failed", { question: "The test step failed three times.", answer_kind: "resume",
            decision: null, unavailable: null }),
          stopped("blocked", { question: "Blocked.", answer_kind: "unavailable", decision: null,
            unavailable: "Resolve the blocker first." }),
          stopped("odd", { answer_kind: "decision", decision: null }),
          stopped("running", null),
        ] as never,
      },
    });
    expect(rows.map((r) => [r.refId, r.stop, r.title])).toEqual([
      ["limit", "decision", "Three rejections."],
      ["product", "product", "Which wording?"],
      ["failed", "other", "The test step failed three times."],
      ["blocked", "other", "Blocked."],
      ["odd", "other", "odd: stopped"],
    ]);
    expect(rows[0].text).toBe("**Stopped:** Three rejections.\n\nIt needs a decision to continue.\n\nAffected: FR-1, FR-2");
    expect(rows[2].text).toContain("Resume clears the stop; work continues only when a run is started.");
    expect(rows[3].text).toContain("**Cannot be answered:** Resolve the blocker first.");
    expect(rows[4].text).toContain("How to answer it is not reported.");
  });
});
