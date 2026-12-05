/*
 * wake-close.test.ts — the daemon-only close route, the in-session `task done`
 * grace close, and the liveness activity time (wake-session WU 4, FR-01.78).
 * No process is started: the terminal is a recorder.
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { assistantSessionNotices, lastActivityMs } from "./liveness-route.js";
import { SESSION_CLOSE_GRACE_MS, createWakeCloseRouter, endTerminal, endTerminalSoon } from "./wake-close.js";

const TOKEN = "W".repeat(43);
const verifyToken = (p: string): DaemonTokenCheck => (p === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" });
const URL = "/api/external/tasks/t-1/wake-close";

function setup(task: Partial<ExternalTask> | null, over: { live?: boolean; persistError?: string; killThrows?: boolean } = {}) {
  let row = task === null ? undefined : ({ taskId: "t-1", state: "in_progress", boardColumn: "doing", leadTaskKind: "wake", ...task } as ExternalTask);
  let live = over.live ?? true;
  const kill = vi.fn(async () => {
    if (over.killThrows) throw new Error("boom");
    live = false;
  });
  const saved: string[] = [];
  const store = {
    get: () => row,
    patch: vi.fn((_id: string, p: Partial<ExternalTask>) => (row = { ...row!, ...p })),
    persist: vi.fn(async () => {
      if (over.persistError) throw Object.assign(new Error("x"), { code: over.persistError });
      saved.push(row!.state);
    }),
  };
  const pty = { get: () => (live ? {} : undefined), kill };
  const app = new Hono().route("/", createWakeCloseRouter({ store, ptyManager: pty, verifyToken }));
  const post = (headers: Record<string, string> = {}, url = URL) => app.request(url, { method: "POST", headers });
  return { post, store, kill, saved, row: () => row, pty };
}

describe("POST /api/external/tasks/:id/wake-close", () => {
  // @covers FR-01.78
  it("marks the wake task done, saves it, and only then ends its terminal", async () => {
    const h = setup({});
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ closed: true, taskId: "t-1", wasDone: false, terminalEnded: true });
    expect(h.row()).toMatchObject({ state: "done", boardColumn: "done" });
    expect(h.saved).toEqual(["done"]);
    expect(h.store.persist.mock.invocationCallOrder[0]).toBeLessThan(h.kill.mock.invocationCallOrder[0]);
  });

  // @covers FR-01.78
  it.each([
    ["no token", {}, "daemon_token_required"],
    ["a wrong token", { "x-leadwright-daemon-token": "X".repeat(43) }, "daemon_token_refused"],
    ["a browser's same-origin headers", { origin: "http://localhost:5173", "sec-fetch-site": "same-origin", "content-type": "application/json" }, "daemon_token_required"],
  ])("refuses %s and changes nothing", async (_n, headers, error) => {
    const h = setup({});
    const res = await h.post(headers);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe(error);
    expect(h.row()?.state).toBe("in_progress");
    expect(h.kill).not.toHaveBeenCalled();
    expect(h.store.persist).not.toHaveBeenCalled();
  });

  // @covers FR-01.78
  it("answers 404 for an unknown task and 409 for a task that is not a wake task", async () => {
    expect((await setup(null).post({ "x-leadwright-daemon-token": TOKEN })).status).toBe(404);
    const h = setup({ leadTaskKind: undefined });
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("not_a_wake_task");
    expect(h.kill).not.toHaveBeenCalled();
    expect(h.row()?.state).toBe("in_progress");
  });

  // @covers FR-01.78
  it("is idempotent: a done task with a lingering terminal still has the terminal ended, one without answers terminalEnded false", async () => {
    const lingering = setup({ state: "done", boardColumn: "done" });
    expect(await (await lingering.post({ "x-leadwright-daemon-token": TOKEN })).json()).toMatchObject({ wasDone: true, terminalEnded: true });
    expect(lingering.store.persist).not.toHaveBeenCalled();
    const none = setup({ state: "done" }, { live: false });
    expect(await (await none.post({ "x-leadwright-daemon-token": TOKEN })).json()).toMatchObject({ wasDone: true, terminalEnded: false });
  });

  // @covers FR-01.78
  it("a locked task list restores the row, answers 409 retryable, and ends nothing; another save error is thrown", async () => {
    const locked = setup({}, { persistError: "ELOCKED" });
    const res = await locked.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("task_list_locked");
    expect(locked.row()).toMatchObject({ state: "in_progress", boardColumn: "doing" });
    expect(locked.kill).not.toHaveBeenCalled();
    expect((await setup({}, { persistError: "EIO" }).post({ "x-leadwright-daemon-token": TOKEN })).status).toBe(500);
  });
});

describe("ending the terminal", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // @covers FR-01.78
  it("endTerminal never throws: a failing kill is reported as not ended, and no terminal means nothing to end", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await endTerminal(setup({}, { killThrows: true }).pty, "t-1")).toBe(false);
    expect(warn).toHaveBeenCalled();
    expect(await endTerminal(setup({}, { live: false }).pty, "t-1")).toBe(false);
    expect(await endTerminal({ get: () => ({}) }, "t-1")).toBe(false); // a manager without kill
    warn.mockRestore();
  });

  // @covers FR-01.78
  it("the session's own `task done` ends the terminal after the grace, not before", async () => {
    const h = setup({});
    endTerminalSoon(h.pty, "t-1");
    await vi.advanceTimersByTimeAsync(SESSION_CLOSE_GRACE_MS - 1);
    expect(h.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(h.kill).toHaveBeenCalledTimes(1);
    const none = setup({}, { live: false });
    endTerminalSoon(none.pty, "t-1");
    await vi.advanceTimersByTimeAsync(SESSION_CLOSE_GRACE_MS * 2);
    expect(none.kill).not.toHaveBeenCalled();
  });
});

describe("the inbox notices", () => {
  // @covers FR-01.78
  it("an interrupted or idle wake is never offered for a restart from the inbox", () => {
    const record = { runId: "r", assistant: "planner", mode: "start", startedAt: "2026-12-01T10:00:00Z", interruptedAt: "2026-12-01T10:05:00Z", owner: { pid: 1, instance: "x" } };
    const row = (kind?: string) => ({ taskId: kind ?? "plain", sessionUuid: "u", title: "t", state: "awaiting_external_start", claimedBy: "planner", leadTaskKind: kind, assistantSession: record }) as never;
    const notices = assistantSessionNotices({ list: () => [row("wake"), row()] }, { idleHint: () => null });
    expect(notices.map((n) => n.taskId)).toEqual(["plain"]);
  });
});

describe("lastActivityMs", () => {
  // @covers FR-01.78
  it("is the later of the last output and the operator's last input, and null without a terminal here", () => {
    const pty = (data: number, input: number, live = true) => ({ get: () => (live ? {} : undefined), getLastDataAt: () => data, lastInputAt: () => input }) as never;
    expect(lastActivityMs(pty(1000, 5000), "t")).toBe(5000);
    expect(lastActivityMs(pty(9000, 5000), "t")).toBe(9000);
    expect(lastActivityMs(pty(9000, 5000, false), "t")).toBeNull();
    expect(lastActivityMs(pty(0, 0), "t")).toBeNull();
    expect(lastActivityMs({ get: () => ({}) } as never, "t")).toBeNull(); // a manager that tracks nothing
  });
});
