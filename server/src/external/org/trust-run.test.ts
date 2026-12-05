/*
 * trust-run.test.ts — "N proposals in a row approved" (wake-session WU 9, FR-01.80): which items count, which stop the
 * count and which are skipped. Pure function over items; no file is touched.
 */
import { describe, expect, it } from "vitest";

import type { LeadwrightItem } from "../../core/leadwright-state-items.js";
import { approvedInARow } from "./trust-run.js";

function item(day: number, over: Partial<LeadwrightItem> = {}): LeadwrightItem {
  return { rev: 2, kind: "task_proposal", assistant: "a", at: `2026-11-${String(day).padStart(2, "0")}T08:00:00Z`, state: "done", decidedBy: "you", ...over };
}

describe("approvedInARow", () => {
  // @covers FR-01.80
  it("counts the newest five approved and stops at the sixth, a declined one", () => {
    const items: Record<string, LeadwrightItem> = { old: item(1, { state: "approved" }), no: item(2, { state: "declined" }) };
    [3, 4, 5, 6, 7].forEach((d, i) => (items[`ok${i}`] = item(d, { state: ["approved", "executing", "done", "failed", "approved"][i] as LeadwrightItem["state"] })));
    expect(approvedInARow(items, "a")).toBe(5);
  });

  // @covers FR-01.80
  it("counts both decidedBy forms and every proposal kind, and a declined newest item gives 0", () => {
    const items = {
      t: item(1, { kind: "task_proposal" }),
      w: item(2, { kind: "watcher_answer", decidedBy: "operator-turn:t-4" }),
      m: item(3, { kind: "message" }),
      o: item(4, { kind: "output_approval", decidedBy: "operator-turn:t-5" }),
    };
    expect(approvedInARow(items, "a")).toBe(4);
    expect(approvedInARow({ ...items, last: item(9, { state: "declined" }) }, "a")).toBe(0);
  });

  // @covers FR-01.80
  it("skips what is not an operator decision on this assistant's proposals: open, gone, notice, assistant approver, other kinds, other assistants", () => {
    const items = {
      ok: item(1),
      open: item(2, { state: "open", decidedBy: undefined }),
      gone: item(3, { state: "gone", decidedBy: undefined }),
      notice: item(4, { kind: "watcher_answer", notice: true, state: "declined" }),
      byAssistant: item(5, { kind: "output_approval", decidedBy: "planner", state: "declined" }),
      confirm: item(6, { kind: "assistant_approval", state: "declined" }),
      fold: item(7, { kind: "learning_fold", state: "declined" }),
      theirs: item(8, { assistant: "b", state: "declined" }),
      theirMessage: item(9, { assistant: "b", kind: "message", state: "declined" }),
      theirOutput: item(10, { assistant: "b", kind: "output_approval", state: "declined" }),
      // The brief's word `operator` is not what Leadwright writes (`you`); an unknown form never counts or stops.
      unknownForm: item(11, { decidedBy: "operator", state: "declined" }),
      lookalike: item(12, { decidedBy: "operator-turnip:t-1", state: "declined" }),
      noTime: item(13, { at: "not a time", state: "declined" }),
    };
    expect(approvedInARow(items, "a")).toBe(1);
  });

  // @covers FR-01.80
  it("orders by when the item was opened, newest first, ties by id, whatever the object order", () => {
    const items = { z: item(5, { state: "declined" }), a: item(9), b: item(9) };
    expect(approvedInARow(items, "a")).toBe(2);
    expect(approvedInARow({ b: items.b, a: items.a, z: items.z }, "a")).toBe(2);
    expect(approvedInARow({}, "a")).toBe(0);
  });
});
