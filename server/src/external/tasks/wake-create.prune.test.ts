/*
 * wake-create.prune.test.ts - prune cases of wake-create.test (split out to keep each file under 300 lines; pure move).
 */
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { WAKE_DONE_KEEP } from "../../core/wake-task-retention.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { STORE_PATH } from "../_lead-fields-tag-filter-harness.js";
import { createTasksRouter } from "./routes.js";
import { LEADS_ROOT, verifyToken, DAEMON, WAKE, deps, store, create, Reply } from "./wake-create.fixtures.js";

describe("a create that cannot be saved (FR-01.78)", () => {
  // @covers FR-01.78
  it("a locked task list answers 409 and leaves no row behind, so a retry with the same key makes the task", async () => {
    const locked = Object.assign(new Error("locked"), { code: "ELOCKED" });
    const persist = vi.spyOn(store, "persist").mockRejectedValueOnce(locked);
    const res = await create(WAKE, DAEMON);
    expect(res.status).toBe(409);
    expect(((await res.json()) as Reply).error).toBe("task_list_locked");
    expect(store.list()).toHaveLength(0);
    persist.mockRestore();
    const retry = (await (await create(WAKE, DAEMON)).json()) as Reply;
    expect(retry.reused).toBeUndefined();
    expect(store.list()).toHaveLength(1);
  });

  // @covers FR-01.78
  it("an equal retry that arrives while the first create is being saved waits for it, and is not told 'reused' when the save fails", async () => {
    const locked = Object.assign(new Error("locked"), { code: "ELOCKED" });
    vi.spyOn(store, "persist").mockRejectedValueOnce(locked);
    const [first, retry] = await Promise.all([create(WAKE, DAEMON), create(WAKE, DAEMON)]);
    expect(first.status).toBe(409);
    const body = (await retry.json()) as Reply;
    expect(retry.status).toBe(200);
    expect(body.reused).toBeUndefined();
    expect(store.list()).toHaveLength(1);
  });

  // @covers FR-01.78
  it("pruning never removes a done wake task whose terminal still runs", async () => {
    const make = (n: number) => {
      const t = store.create({ title: `w${n}`, cwd: LEADS_ROOT });
      store.patch(t.taskId, { leadTaskKind: "wake", idempotencyKey: `wake:planner:${n}`, idempotencyBodyHash: "0".repeat(64), state: "done", createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString() });
      return t.taskId;
    };
    const ids = Array.from({ length: WAKE_DONE_KEEP + 2 }, (_, i) => make(i));
    const a = new Hono();
    a.route("/", createTasksRouter({ store, watcher: new SessionWatcher({ projectsDir: "/fake/projects" }), ptyManager: { get: (id: string) => (id === ids[0] ? {} : undefined) }, leadsRoot: LEADS_ROOT, verifyToken }));
    expect((await create({ ...WAKE, idempotencyKey: "wake:planner:new" }, DAEMON, a)).status).toBe(200);
    const left = new Set(store.list().map((t) => t.taskId));
    expect(left.has(ids[0]), "a live terminal keeps its row").toBe(true);
    expect(left.has(ids[1]), "the next oldest is pruned").toBe(false);
  });
});

describe("finished wake tasks are pruned, oldest first (FR-01.78)", () => {
  // @covers FR-01.78
  it("keeps the newest WAKE_DONE_KEEP done wake tasks of the assistant, and leaves other assistants and other tasks alone", async () => {
    vi.useFakeTimers();
    try {
      const make = (assistant: string, n: number, state: "done" | "draft") => {
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 1, 0, 0, n)));
        const t = store.create({ title: `${assistant} ${n}`, cwd: LEADS_ROOT });
        store.patch(t.taskId, { leadTaskKind: "wake", idempotencyKey: `wake:${assistant}:${n}`, idempotencyBodyHash: "0".repeat(64), state });
        return t.taskId;
      };
      const mine = Array.from({ length: WAKE_DONE_KEEP + 3 }, (_, i) => make("planner", i, "done"));
      const running = make("planner", 900, "draft");
      const other = make("writer", 901, "done");
      const ordinary = store.create({ title: "ordinary", cwd: "/tmp" }).taskId;
      store.patch(ordinary, { state: "done" });
      vi.setSystemTime(new Date(Date.UTC(2026, 11, 2)));
      expect((await create({ ...WAKE, idempotencyKey: "wake:planner:new" }, DAEMON)).status).toBe(200);
      const left = new Set(store.list().map((t) => t.taskId));
      for (const gone of mine.slice(0, 3)) expect(left.has(gone), "the oldest are pruned").toBe(false);
      for (const kept of mine.slice(3)) expect(left.has(kept), "the newest are kept").toBe(true);
      expect(left.has(running) && left.has(other) && left.has(ordinary)).toBe(true);
      const reloaded = new SdkSessionsStore(STORE_PATH, deps);
      await reloaded.load();
      expect(reloaded.list().length).toBe(left.size); // the prune was saved with the create
    } finally {
      vi.useRealTimers();
    }
  });
});
