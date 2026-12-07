/*
 * route-once.test.ts — one session per request, the limits, and what is left
 * behind when a start fails (FR-01.82).
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createLedger, LEDGER_FILE } from "./ledger.js";
import { arrange, fixture, harness, type Fixture } from "./work.test-fixtures.js";

let fx: Fixture;
beforeEach(() => {
  fx = fixture();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  fx.cleanup();
});

describe("one session per request", () => {
  // @covers FR-01.82
  it("answers a repeat with the same task and starts nothing again, also after the state moved on", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    const first = await h.post(body);
    arrange(fx, { requestState: "done", status: "inactive" });
    const again = await h.post(body);
    expect(again.json).toEqual({ started: true, taskId: first.json.taskId, reused: true });
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.82
  it("starts one session for two requests that arrive together", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    const [a, b] = await Promise.all([h.post(body), h.post(body)]);
    expect(a.json.taskId).toBe(b.json.taskId);
    expect([a.json.reused, b.json.reused].filter(Boolean)).toHaveLength(1);
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.82
  it("refuses the same key with another command, and a key whose card was deleted", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    const first = await h.post(body);
    const other = arrange(fx, { prompt: "/shipwright-iterate --autonomous Something else" });
    expect((await h.post(other)).json.error).toBe("idempotency_conflict");
    h.store.delete(first.json.taskId!);
    await h.store.persist();
    expect((await h.post(body)).json.error).toBe("idempotency_conflict");
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.82
  it("never starts again a key whose earlier start did not finish", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    const card = h.store.create({ title: body.title, cwd: fx.project });
    h.store.patch(card.taskId, { assistantWork: { assistant: "planner", requestId: "req-1", kind: "iterate", project: fx.project, sha256: body.sha256, startedAt: new Date().toISOString(), owner: { pid: 1, instance: "gone" } } });
    createLedger(fx.data).put({ key: body.idempotencyKey, assistant: "planner", requestId: "req-1", project: fx.project, sha256: body.sha256, taskId: card.taskId, at: new Date().toISOString(), state: "reserved", owner: { pid: 1, instance: "gone" } });
    // An ordinary shell on that card later is no proof that the work ran.
    h.ptys.set(card.taskId, { shell: "pwsh" });
    expect((await h.post(body)).json.error).toBe("start_failed");
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.promote).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("never starts again a key that was recorded but whose card was never saved", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    createLedger(fx.data).put({ key: body.idempotencyKey, assistant: "planner", requestId: "req-1", project: fx.project, sha256: body.sha256, taskId: "never-saved", at: new Date().toISOString(), state: "reserved", owner: { pid: 1, instance: "gone" } });
    expect((await h.post(body)).json.error).toBe("idempotency_conflict");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("starts nothing when its ledger cannot be read", async () => {
    writeFileSync(path.join(fx.data, LEDGER_FILE), "{broken");
    const h = await harness(fx);
    expect((await h.post(arrange(fx))).json.error).toBe("start_failed");
    expect(h.spawn).not.toHaveBeenCalled();
  });
});

describe("a start that fails leaves nothing behind", () => {
  // @covers FR-01.82
  it("removes card and key when the spawn throws, so the request can be sent again", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    h.spawn.mockImplementationOnce(() => { throw new Error("no pty"); });
    expect(await h.post(body)).toEqual({ status: 500, json: { error: "start_failed" } });
    expect(h.store.list()).toHaveLength(0);
    expect((await h.post(body)).json.started).toBe(true);
  });

  // @covers FR-01.82
  it("ends a process that came up although the spawn threw", async () => {
    const h = await harness(fx);
    h.spawn.mockImplementationOnce((taskId: string, opts: { claude?: { program: string } }) => {
      h.ptys.set(taskId, { shell: opts.claude!.program });
      throw new Error("late failure");
    });
    expect((await h.post(arrange(fx))).json.error).toBe("start_failed");
    expect(h.kill).toHaveBeenCalled();
    expect(h.ptys.size).toBe(0);
  });

  // @covers FR-01.82
  it("does not report a start when the terminal it got is a shell", async () => {
    const h = await harness(fx);
    h.spawn.mockImplementationOnce(() => ({ shell: "pwsh" }) as never);
    expect((await h.post(arrange(fx))).json.error).toBe("start_failed");
    expect(h.store.list()).toHaveLength(0);
  });

  // @covers FR-01.82
  it("starts nothing without a usable claude executable", async () => {
    const h = await harness(fx, { claudeExecutable: () => ({ ok: false, reason: "a .cmd shim" }) });
    expect((await h.post(arrange(fx))).json.error).toBe("start_failed");
    expect(h.store.list()).toHaveLength(0);
  });
});

describe("limits", () => {
  const send = (h: Awaited<ReturnType<typeof harness>>, project: string, requestId: string) => h.post(arrange(fx, { project, requestId }));

  // @covers FR-01.82
  it("runs one work session per project and two in all; an ended one frees its slot", async () => {
    const h = await harness(fx);
    const first = await send(h, fx.project, "a");
    expect((await send(h, fx.project, "b")).json.error).toBe("limit_reached");
    expect((await send(h, fx.other, "c")).json.started).toBe(true);
    expect((await send(h, fx.third, "d")).json.error).toBe("limit_reached");
    h.ptys.delete(first.json.taskId!);
    expect((await send(h, fx.third, "d")).json.started).toBe(true);
  });

  // @covers FR-01.82
  it("holds the slot of a card marked Done until its process is gone", async () => {
    const h = await harness(fx);
    const first = await send(h, fx.project, "a");
    h.store.patch(first.json.taskId!, { state: "done" });
    expect((await send(h, fx.project, "b")).json.error).toBe("limit_reached");
    h.ptys.delete(first.json.taskId!);
    expect((await send(h, fx.project, "b")).json.started).toBe(true);
  });

  // @covers FR-01.82
  it("allows six starts per assistant in 24 hours", async () => {
    let clock = Date.parse("2026-12-07T00:00:00Z");
    const h = await harness(fx, { now: () => new Date(clock) });
    for (let i = 0; i < 6; i++) {
      const res = await send(h, fx.project, `r${i}`);
      expect(res.json.started).toBe(true);
      h.ptys.clear();
    }
    expect(await send(h, fx.project, "r6")).toEqual({ status: 429, json: { error: "limit_reached" } });
    clock += 25 * 60 * 60 * 1000;
    expect((await send(h, fx.project, "r6")).json.started).toBe(true);
  });

  // @covers FR-01.82
  it("counts a session of another server only while that server is alive", async () => {
    createLedger(fx.data).put({ key: "request:planner:x", assistant: "planner", requestId: "x", project: fx.project, sha256: "0".repeat(64), taskId: "t-else", at: new Date().toISOString(), state: "started", owner: { pid: 4242, instance: "other" } });
    let alive = true;
    const h = await harness(fx, { pidAlive: () => alive });
    expect((await send(h, fx.project, "a")).json.error).toBe("limit_reached");
    alive = false;
    expect((await send(h, fx.project, "a")).json.started).toBe(true);
  });
});
