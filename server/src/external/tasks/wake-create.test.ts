/*
 * wake-create.test.ts — POST /api/external/tasks for wake tasks and for the
 * idempotency key of any kind (wake-session WU 4, FR-01.78). An in-memory task
 * list, the real tasks router, a stub daemon-token check (the real daemon.token
 * is never read).
 */
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import { SdkSessionsStore, type SdkSessionsStoreDeps } from "../../core/sdk-sessions-store.js";
import { WAKE_DONE_KEEP } from "../../core/wake-task-retention.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { STORE_PATH, inMemoryDeps } from "../_lead-fields-tag-filter-harness.js";
import { createTasksRouter } from "./routes.js";

const TOKEN = "D".repeat(43);
const LEADS_ROOT = "/leads";
const verifyToken = (presented: string): DaemonTokenCheck => (presented === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" });
const DAEMON = { "x-leadwright-daemon-token": TOKEN };
const WAKE = { leadTaskKind: "wake", idempotencyKey: "wake:planner:w-1", title: "planner wakes (schedule)", description: "due since 09:00" };

let deps: SdkSessionsStoreDeps;
let store: SdkSessionsStore;
let app: Hono;

function appFor(s: SdkSessionsStore): Hono {
  const a = new Hono();
  a.route("/", createTasksRouter({ store: s, watcher: new SessionWatcher({ projectsDir: "/fake/projects" }), ptyManager: { get: () => undefined }, leadsRoot: LEADS_ROOT, verifyToken }));
  return a;
}

beforeEach(async () => {
  deps = inMemoryDeps();
  store = new SdkSessionsStore(STORE_PATH, deps);
  await store.load();
  app = appFor(store);
});

const create = (body: Record<string, unknown>, headers: Record<string, string> = {}, a: Hono = app) =>
  a.request("/api/external/tasks", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

type Reply = { task?: { taskId: string; leadTaskKind?: string; idempotencyKey?: string; idempotencyBodyHash?: string; projectId: string; cwd: string; state: string }; reused?: boolean; error?: string };

describe("a wake task is created only with the daemon token (FR-01.78)", () => {
  // @covers FR-01.78
  it("stores the kind, needs no project and no cwd, and keeps the key with its body hash", async () => {
    const res = await create(WAKE, DAEMON);
    expect(res.status).toBe(200);
    const { task } = (await res.json()) as Reply;
    expect(task).toMatchObject({ leadTaskKind: "wake", idempotencyKey: "wake:planner:w-1", projectId: "unassigned", cwd: LEADS_ROOT, state: "draft" });
    expect(task?.idempotencyBodyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(store.list()).toHaveLength(1);
  });

  // @covers FR-01.78
  it.each([
    ["without a token (the browser's create, or any local caller)", {}, "wake_requires_daemon_token"],
    ["with a token that is not the daemon token", { "x-leadwright-daemon-token": "X".repeat(43) }, "daemon_token_refused"],
    ["from a browser page: Origin and Sec-Fetch-Site headers are no credential", { origin: "http://localhost:5173", "sec-fetch-site": "same-origin" }, "wake_requires_daemon_token"],
    ["with the operator's leads-route secret header instead of the daemon token", { "x-leads-route-secret": "s".repeat(32) }, "wake_requires_daemon_token"],
  ])("refuses a wake create %s, and stores nothing", async (_label, headers, error) => {
    const res = await create(WAKE, headers);
    expect(res.status).toBe(403);
    expect(((await res.json()) as Reply).error).toBe(error);
    expect(store.list()).toHaveLength(0);
    const reloaded = new SdkSessionsStore(STORE_PATH, deps);
    await reloaded.load();
    expect(reloaded.list()).toHaveLength(0);
  });

  // @covers FR-01.78
  it("a wake create needs a key of kind wake, and such a key belongs to no other kind", async () => {
    for (const [body, error] of [
      [{ leadTaskKind: "wake", title: "t" }, "idempotency_key_required"],
      [{ leadTaskKind: "wake", title: "t", idempotencyKey: "task:planner:w-1" }, "idempotency_key_kind_mismatch"],
      [{ title: "t", cwd: "/tmp", idempotencyKey: "wake:planner:w-1" }, "idempotency_key_kind_mismatch"],
      [{ leadTaskKind: "wake", title: "t", idempotencyKey: "wake:Planner:w 1" }, "invalid_idempotency_key"],
    ] as Array<[Record<string, unknown>, string]>) {
      const res = await create(body, DAEMON);
      expect(res.status).toBe(400);
      expect(((await res.json()) as Reply).error).toBe(error);
    }
    expect(store.list()).toHaveLength(0);
  });

  // @covers FR-01.78
  it("keeps today's rule for the other kinds: a kind in the body is dropped, with or without a token", async () => {
    for (const headers of [{}, DAEMON]) {
      const res = await create({ title: "t", cwd: "/tmp", leadTaskKind: "skill-check" }, headers);
      expect(res.status).toBe(200);
      expect(((await res.json()) as Reply).task?.leadTaskKind).toBeUndefined();
    }
  });

  // @covers FR-01.78
  it("still needs a cwd or a project for an ordinary task (the cwd default is the wake task's only)", async () => {
    const res = await create({ title: "t" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("cwd_required");
  });
});

describe("the idempotency key of any kind (FR-01.78)", () => {
  // @covers FR-01.78
  it("a repeat with the same key and body returns the same task, also after a restart", async () => {
    const first = (await (await create(WAKE, DAEMON)).json()) as Reply;
    const again = (await (await create(WAKE, DAEMON)).json()) as Reply;
    expect(again.reused).toBe(true);
    expect(again.task?.taskId).toBe(first.task?.taskId);

    const restarted = new SdkSessionsStore(STORE_PATH, deps);
    await restarted.load();
    const afterRestart = (await (await create({ ...WAKE }, DAEMON, appFor(restarted))).json()) as Reply;
    expect(afterRestart.reused).toBe(true);
    expect(afterRestart.task?.taskId).toBe(first.task?.taskId);
    expect(restarted.list()).toHaveLength(1);
  });

  // @covers FR-01.78
  it("the order of the body's keys does not matter, and the key itself is not part of the hash", async () => {
    await create({ title: "t", cwd: "/tmp", tags: ["a"], idempotencyKey: "task:planner:k-1" }, DAEMON);
    const res = await create({ tags: ["a"], cwd: "/tmp", idempotencyKey: "task:planner:k-1", title: "t" }, DAEMON);
    expect(((await res.json()) as Reply).reused).toBe(true);
    expect(store.list()).toHaveLength(1);
  });

  // @covers FR-01.78
  it("a repeat with the same key and another body answers 409 and stores nothing", async () => {
    await create(WAKE, DAEMON);
    const res = await create({ ...WAKE, description: "another reason" }, DAEMON);
    expect(res.status).toBe(409);
    expect(((await res.json()) as Reply).error).toBe("idempotency_conflict");
    expect(store.list()).toHaveLength(1);
    const plain = await create({ title: "t", cwd: "/tmp", idempotencyKey: "task:planner:k-2" }, DAEMON);
    expect(plain.status).toBe(200);
    expect((await create({ title: "other", cwd: "/tmp", idempotencyKey: "task:planner:k-2" }, DAEMON)).status).toBe(409);
  });

  // @covers FR-01.78
  it("an unauthenticated repeat of a wake key never learns whether the key exists", async () => {
    await create(WAKE, DAEMON);
    const res = await create(WAKE, {});
    expect(res.status).toBe(403);
    expect(((await res.json()) as Reply).task).toBeUndefined();
  });

  // @covers FR-01.78
  it("two equal creates at once make one task", async () => {
    const both = await Promise.all([create(WAKE, DAEMON), create(WAKE, DAEMON)]);
    const bodies = (await Promise.all(both.map((r) => r.json()))) as Reply[];
    expect(new Set(bodies.map((b) => b.task?.taskId)).size).toBe(1);
    expect(bodies.filter((b) => b.reused === true)).toHaveLength(1);
    expect(store.list()).toHaveLength(1);
  });

  // @covers FR-01.78
  it("a key that is not of the form <kind>:<assistant>:<id> is refused", async () => {
    for (const idempotencyKey of ["w-1", "wake:planner", "Wake:planner:1", 7]) {
      const res = await create({ title: "t", cwd: "/tmp", idempotencyKey }, DAEMON);
      expect(res.status).toBe(400);
      expect(((await res.json()) as Reply).error).toBe("invalid_idempotency_key");
    }
  });

  // @covers FR-01.79
  it.each([
    ["without a token (the browser's create, or any local caller)", {}, "idempotency_requires_daemon_token"],
    ["with a token that is not the daemon token", { "x-leadwright-daemon-token": "X".repeat(43) }, "daemon_token_refused"],
    ["from a browser page: Origin and Sec-Fetch-Site headers are no credential", { origin: "http://localhost:5173", "sec-fetch-site": "same-origin" }, "idempotency_requires_daemon_token"],
  ])("refuses a create of a non-wake kind that carries a key, %s, and stores nothing (WU 5 hardening)", async (_label, headers, error) => {
    const res = await create({ title: "t", cwd: "/tmp", idempotencyKey: "request:planner:r-1" }, headers);
    expect(res.status).toBe(403);
    expect(((await res.json()) as Reply).error).toBe(error);
    expect(store.list()).toHaveLength(0);
  });

  // @covers FR-01.79
  it("a create without a key stays open, and a keyed create with the daemon token still works", async () => {
    expect((await create({ title: "t", cwd: "/tmp" })).status).toBe(200);
    const keyed = await create({ title: "k", cwd: "/tmp", idempotencyKey: "task_proposal:planner:i-1" }, DAEMON);
    expect(keyed.status).toBe(200);
    expect(((await keyed.json()) as Reply).task?.idempotencyKey).toBe("task_proposal:planner:i-1");
    expect(store.list()).toHaveLength(2);
  });

  // @covers FR-01.79
  it("an unauthenticated repeat of a non-wake key never learns whether the key exists", async () => {
    await create({ title: "t", cwd: "/tmp", idempotencyKey: "request:planner:r-2" }, DAEMON);
    const res = await create({ title: "t", cwd: "/tmp", idempotencyKey: "request:planner:r-2" });
    expect(res.status).toBe(403);
    expect(((await res.json()) as Reply).task).toBeUndefined();
  });
});

describe("no task list shows a wake task unless asked (FR-01.78)", () => {
  const list = async (query = "") => ((await (await app.request(`/api/external/tasks${query}`)).json()) as { tasks: Array<{ taskId: string; leadTaskKind?: string }> }).tasks;

  // @covers FR-01.78
  it("the list leaves wake tasks out, ?kind=wake returns only them, and the one-task read still finds a wake task", async () => {
    const wake = ((await (await create(WAKE, DAEMON)).json()) as Reply).task!;
    const plain = ((await (await create({ title: "t", cwd: "/tmp" })).json()) as Reply).task!;
    expect((await list()).map((t) => t.taskId)).toEqual([plain.taskId]);
    expect((await list("?projectId=unassigned")).map((t) => t.taskId)).not.toContain(wake.taskId);
    expect((await list("?kind=wake")).map((t) => t.taskId)).toEqual([wake.taskId]);
    expect((await app.request(`/api/external/tasks/${wake.taskId}`)).status).toBe(200);
  });
});

describe("the session's own task done (FR-01.78)", () => {
  // @covers FR-01.78
  it("/close ends a wake task's terminal after the grace, and leaves an ordinary task's terminal alone", async () => {
    vi.useFakeTimers();
    try {
      const kill = vi.fn(async () => {});
      const a = new Hono();
      a.route("/", createTasksRouter({ store, watcher: new SessionWatcher({ projectsDir: "/fake/projects" }), ptyManager: { get: () => ({}), kill } as never, leadsRoot: LEADS_ROOT, verifyToken }));
      const wake = ((await (await create(WAKE, DAEMON, a)).json()) as Reply).task!;
      const plain = ((await (await create({ title: "t", cwd: "/tmp" }, {}, a)).json()) as Reply).task!;
      expect((await a.request(`/api/external/tasks/${plain.taskId}/close`, { method: "POST" })).status).toBe(200);
      expect((await a.request(`/api/external/tasks/${wake.taskId}/close`, { method: "POST" })).status).toBe(200);
      expect(kill).not.toHaveBeenCalled(); // answered first
      await vi.advanceTimersByTimeAsync(2_000);
      expect(kill).toHaveBeenCalledTimes(1);
      expect(kill).toHaveBeenCalledWith(wake.taskId);
      expect(store.get(wake.taskId)?.state).toBe("done");
    } finally {
      vi.useRealTimers();
    }
  });
});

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
