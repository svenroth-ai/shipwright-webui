/*
 * boardFilterModel — pure matching/counting for search, task-state and tag filters.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 */
import { describe, expect, it } from "vitest";

import type { ExternalTask } from "./externalApi";
import {
  NO_TASK_STATE,
  countTags,
  countTaskStates,
  matchesSearch,
  matchesTags,
  matchesTaskState,
  parseSearch,
} from "./boardFilterModel";

const t = (over: Partial<ExternalTask>): ExternalTask =>
  ({ taskId: over.taskId ?? "t", title: "x", ...over }) as ExternalTask;

describe("search", () => {
  // @covers FR-01.01
  it("matches title and description, case-insensitively, all terms required", () => {
    const task = t({ title: "Fix Login bug", description: "OAuth redirect loops" });
    expect(matchesSearch(task, parseSearch("login"))).toBe(true);
    expect(matchesSearch(task, parseSearch("OAUTH redirect"))).toBe(true);
    expect(matchesSearch(task, parseSearch("login billing"))).toBe(false);
  });

  // @covers FR-01.01
  it("an empty / whitespace query matches everything", () => {
    expect(parseSearch("   ")).toEqual([]);
    expect(matchesSearch(t({ title: "a" }), [])).toBe(true);
  });

  // @covers FR-01.01
  it("a task without a description is searched by title only (no 'undefined' match)", () => {
    expect(matchesSearch(t({ title: "alpha" }), parseSearch("undefined"))).toBe(false);
  });
});

describe("task state", () => {
  // @covers FR-01.01
  it("selecting a state keeps only tasks carrying it; the none-bucket keeps unset ones", () => {
    const paused = t({ taskStateId: "paused" });
    const unset = t({});
    expect(matchesTaskState(paused, new Set(["paused"]))).toBe(true);
    expect(matchesTaskState(unset, new Set(["paused"]))).toBe(false);
    expect(matchesTaskState(unset, new Set([NO_TASK_STATE]))).toBe(true);
    expect(matchesTaskState(paused, new Set())).toBe(true);
  });

  // @covers FR-01.01
  it("counts per state with a bucket for unset", () => {
    const m = countTaskStates([t({ taskStateId: "a" }), t({ taskStateId: "a" }), t({})]);
    expect(m.get("a")).toBe(2);
    expect(m.get(NO_TASK_STATE)).toBe(1);
  });
});

describe("tags", () => {
  const task = t({ tags: ["ui", "urgent"] });
  // @covers FR-01.01
  it("any = at least one selected tag; all = every selected tag", () => {
    expect(matchesTags(task, new Set(["ui", "billing"]), "any")).toBe(true);
    expect(matchesTags(task, new Set(["ui", "billing"]), "all")).toBe(false);
    expect(matchesTags(task, new Set(["ui", "urgent"]), "all")).toBe(true);
    expect(matchesTags(t({}), new Set(["ui"]), "any")).toBe(false);
    expect(matchesTags(t({}), new Set(), "all")).toBe(true);
  });

  // @covers FR-01.01
  it("countTags is most-used first, skips machine-owned lead tags, counts a task once per tag", () => {
    const counts = countTags([
      t({ tags: ["ui", "ui", "lead:po", "lead-wait:po"] }),
      t({ tags: ["ui", "api"] }),
      t({ tags: ["api", "docs"] }),
    ]);
    expect(counts).toEqual([
      { tag: "api", count: 2 },
      { tag: "ui", count: 2 },
      { tag: "docs", count: 1 },
    ]);
  });
});
