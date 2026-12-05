import { describe, expect, it } from "vitest";

import { WAKE_STUCK_AFTER_MS, hideWakeTasks, openWakeTasksOf, wakeAssistant, wakeStatus, type WakeTaskLike } from "./wakeTasks";

const T0 = Date.parse("2026-12-05T10:00:00Z");
const wake = (over: Partial<WakeTaskLike> = {}): WakeTaskLike => ({ taskId: "w1", state: "draft", createdAt: new Date(T0).toISOString(), leadTaskKind: "wake", idempotencyKey: "wake:planner:a", ...over });

describe("wake tasks on the client", () => {
  // @covers FR-01.78
  it("hideWakeTasks drops wake tasks and keeps the rest, in order, without copying a list that has none", () => {
    const plain = [{ taskId: "a" }, { taskId: "b", leadTaskKind: "skill-check" }];
    expect(hideWakeTasks(plain)).toBe(plain);
    expect(hideWakeTasks([{ taskId: "a" }, { taskId: "w", leadTaskKind: "wake" }, { taskId: "b" }]).map((t) => t.taskId)).toEqual(["a", "b"]);
  });

  // @covers FR-01.78
  it("the assistant is read from the key, else from the claim", () => {
    expect(wakeAssistant(wake())).toBe("planner");
    expect(wakeAssistant(wake({ idempotencyKey: undefined, claimedBy: "writer" }))).toBe("writer");
    expect(wakeAssistant(wake({ idempotencyKey: undefined }))).toBeNull();
  });

  // @covers FR-01.78
  it("a live terminal is running, a young task without one is starting, an old one without one is stuck, a done one is done", () => {
    expect(wakeStatus(wake({ liveSession: true }), T0 + WAKE_STUCK_AFTER_MS * 5)).toBe("running");
    expect(wakeStatus(wake(), T0 + WAKE_STUCK_AFTER_MS - 1)).toBe("starting");
    expect(wakeStatus(wake(), T0 + WAKE_STUCK_AFTER_MS)).toBe("stuck");
    expect(wakeStatus(wake({ state: "done" }), T0 + WAKE_STUCK_AFTER_MS * 5)).toBe("done");
    expect(wakeStatus(wake({ createdAt: "garbage" }), T0)).toBe("starting");
  });

  // @covers FR-01.78
  it("openWakeTasksOf lists only this assistant's open wake tasks, newest first", () => {
    const tasks = [wake({ taskId: "old", createdAt: "2026-12-05T08:00:00Z" }), wake({ taskId: "new", createdAt: "2026-12-05T09:00:00Z" }), wake({ taskId: "other", idempotencyKey: "wake:writer:x" }), wake({ taskId: "done", state: "done" }), { ...wake({ taskId: "plain" }), leadTaskKind: undefined }];
    expect(openWakeTasksOf(tasks, "planner", T0).map((x) => x.task.taskId)).toEqual(["new", "old"]);
  });
});
