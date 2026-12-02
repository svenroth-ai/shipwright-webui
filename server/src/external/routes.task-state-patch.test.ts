/*
 * PATCH /api/external/tasks/:id — `taskStateId` (user-owned Task state).
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * Unlike the five launch-shaping fields it is NOT frozen: it is editable on a
 * task that has already started (it is board metadata, not launch input).
 */
import { describe, it, expect, beforeEach } from "vitest";
import type { Hono } from "hono";

import { SdkSessionsStore } from "../core/sdk-sessions-store.js";
import { inMemoryDeps, makeApp, STORE_PATH } from "./_routes-edit-fields-harness.js";

describe("PATCH taskStateId", () => {
  let app: Hono;
  let store: SdkSessionsStore;
  let taskId: string;

  beforeEach(async () => {
    store = new SdkSessionsStore(STORE_PATH, inMemoryDeps());
    await store.load();
    app = makeApp(store);
    const res = await app.request("/api/external/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "t", cwd: "/tmp", projectId: "p1" }),
    });
    taskId = ((await res.json()) as { task: { taskId: string } }).task.taskId;
  });

  const patch = (body: Record<string, unknown>) =>
    app.request(`/api/external/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  // @covers FR-01.01
  it("sets, then clears, a valid state id", async () => {
    expect((await patch({ taskStateId: "paused" })).status).toBe(200);
    expect(store.get(taskId)?.taskStateId).toBe("paused");
    expect((await patch({ taskStateId: null })).status).toBe(200);
    expect(store.get(taskId)?.taskStateId).toBeUndefined();
  });

  // @covers FR-01.01
  it("rejects a malformed id with 400 and leaves the task untouched", async () => {
    await patch({ taskStateId: "paused" });
    const res = await patch({ taskStateId: "Not Valid!" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_task_state");
    expect(store.get(taskId)?.taskStateId).toBe("paused");
  });

  // @covers FR-01.01
  it("rejects a locked builtin id (builtins are not per-task selectable)", async () => {
    const res = await patch({ taskStateId: "builtin-done" });
    expect(res.status).toBe(400);
  });

  // @covers FR-01.01
  it("stays editable once the task has started (not a frozen launch field)", async () => {
    store.patch(taskId, { state: "active", launchedAt: "2026-12-02T00:00:00Z" });
    const res = await patch({ taskStateId: "under-review" });
    expect(res.status).toBe(200);
    expect(store.get(taskId)?.taskStateId).toBe("under-review");
  });
});
