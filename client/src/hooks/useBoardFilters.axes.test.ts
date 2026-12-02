/*
 * useBoardFilters — the three axes added for GitHub #660 (search, task state,
 * tags) and how they combine with the existing ones.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ExternalTask } from "../lib/externalApi";
import { NO_TASK_STATE } from "../lib/boardFilterModel";
import { useBoardFilters } from "./useBoardFilters";

const task = (id: string, over: Partial<ExternalTask> = {}): ExternalTask =>
  ({ taskId: id, title: id, state: "draft", ...over }) as ExternalTask;

const TASKS = [
  task("login-bug", { description: "OAuth loop", taskStateId: "paused", tags: ["ui", "urgent"], state: "active" }),
  task("billing", { taskStateId: "under-review", tags: ["api"] }),
  task("docs", { tags: ["ui"] }),
];
const ids = (r: { current: ReturnType<typeof useBoardFilters> }) => r.current.filteredTasks.map((t) => t.taskId);

describe("useBoardFilters — search / task state / tags", () => {
  // @covers FR-01.01
  it("search narrows by title and description", () => {
    const { result } = renderHook(() => useBoardFilters(TASKS));
    act(() => result.current.setSearch("oauth"));
    expect(ids(result)).toEqual(["login-bug"]);
    act(() => result.current.setSearch("BILL"));
    expect(ids(result)).toEqual(["billing"]);
  });

  // @covers FR-01.01
  it("task-state filter is multi-select OR, with a bucket for 'no task state'", () => {
    const { result } = renderHook(() => useBoardFilters(TASKS));
    act(() => result.current.toggleTaskState("paused"));
    expect(ids(result)).toEqual(["login-bug"]);
    act(() => result.current.toggleTaskState(NO_TASK_STATE));
    expect(ids(result)).toEqual(["login-bug", "docs"]);
    expect(result.current.taskStateCounts.get("paused")).toBe(1);
  });

  // @covers FR-01.01
  it("tag filter: any vs all; counts ignore the active filters", () => {
    const { result } = renderHook(() => useBoardFilters(TASKS));
    act(() => {
      result.current.toggleTag("ui");
      result.current.toggleTag("urgent");
    });
    expect(ids(result)).toEqual(["login-bug", "docs"]); // any
    act(() => result.current.setTagMode("all"));
    expect(ids(result)).toEqual(["login-bug"]);
    expect(result.current.tagCounts.find((t) => t.tag === "ui")?.count).toBe(2);
  });

  // @covers FR-01.01
  it("axes AND together with the session-state filter and 'clear all' resets every one", () => {
    const { result } = renderHook(() => useBoardFilters(TASKS));
    act(() => {
      result.current.toggleStatus("active");
      result.current.toggleTag("ui");
      result.current.setSearch("login");
    });
    expect(ids(result)).toEqual(["login-bug"]);
    act(() => result.current.setSearch("zzz"));
    expect(ids(result)).toEqual([]);
    expect(result.current.noFilterMatches).toBe(true);
    act(() => result.current.clearAllFilters());
    expect(ids(result)).toEqual(["login-bug", "billing", "docs"]);
    expect(result.current.search).toBe("");
    expect(result.current.tagFilter.size).toBe(0);
    expect(result.current.noFilterMatches).toBe(false);
  });
});
