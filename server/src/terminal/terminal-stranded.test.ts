/*
 * A task whose terminal may still run in the PTY host gets no second terminal: the prewarm route answers
 * 409 terminal_still_running, the WS upgrade is rejected with that reason, and the manager hands the typed
 * error through unchanged (it is not a cwd or spawn failure).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PtyManager, type PtySpawnFn } from "./pty-manager.js";
import { PtyStrandedError } from "./pty-create-gate.js";
import { createTerminalRoutes } from "./routes.js";
import type { SdkSessionsStore, ExternalTask } from "../core/sdk-sessions-store.js";

const TASK_ID = "11111111-2222-3333-4444-555555555555";
const task = (cwd: string): ExternalTask => ({
  taskId: TASK_ID, sessionUuid: "00000000-0000-0000-0000-000000000001", cwd, pluginDirs: [], state: "active", title: "t",
  projectId: "unassigned", createdAt: "2026-12-17T00:00:00.000Z",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, firstJsonlObservedAt: "2026-12-17T00:00:00.000Z",
}) as ExternalTask;
const storeOf = (cwd: string): SdkSessionsStore =>
  ({ get: (id: string) => (id === TASK_ID ? task(cwd) : undefined), patch: () => {}, persist: async () => {} }) as unknown as SdkSessionsStore;
function fakeUpgrade(createEvents: (c: unknown) => unknown): MiddlewareHandler {
  return (async (c) => {
    try { await createEvents(c); return c.body(null, 101); } catch (err) { return c.json({ upgradeRejected: (err as Error).message }, 400); }
  }) as MiddlewareHandler;
}

let cwd = "";
afterEach(() => { if (cwd) fs.rmSync(cwd, { recursive: true, force: true }); cwd = ""; });

function app(spawn: PtySpawnFn, preflight: (id: string) => Promise<void>): Hono {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "stranded-routes-"));
  const ptyManager = new PtyManager({ spawn, watchdogEnabled: false });
  ptyManager.setSpawnPreflight(preflight);
  const a = new Hono();
  createTerminalRoutes({ store: storeOf(cwd), ptyManager, upgradeWebSocket: fakeUpgrade as never, allowedOrigins: () => true, resolveShell: () => "bash" })(a);
  return a;
}
const stranded = async (id: string): Promise<void> => { throw new PtyStrandedError(id); };
const neverSpawn: PtySpawnFn = () => { throw new Error("must not spawn"); };

// @covers FR-01.28
describe("a stranded task gets no second terminal", () => {
  it("prewarm: 409 terminal_still_running with the plain message, and no spawn", async () => {
    const spawn = vi.fn(neverSpawn);
    const res = await app(spawn, stranded).request(`/api/terminal/${TASK_ID}/spawn`, { method: "POST", headers: { origin: "http://127.0.0.1" } });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "terminal_still_running", detail: expect.stringContaining("may still be running") });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("WS upgrade: rejected with terminal_still_running before any handler is built", async () => {
    const spawn = vi.fn(neverSpawn);
    const res = await app(spawn, stranded).request(`/api/terminal/${TASK_ID}/ws`, { headers: { origin: "http://127.0.0.1" } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ upgradeRejected: "terminal_still_running" });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("an ordinary task is not delayed: the preflight resolves and the terminal starts", async () => {
    const preflight = vi.fn(async () => {});
    const spawn = vi.fn((): never => { throw new Error("cannot create process, error code: 267"); });
    const res = await app(spawn, preflight).request(`/api/terminal/${TASK_ID}/spawn`, { method: "POST", headers: { origin: "http://127.0.0.1" } });
    expect(preflight).toHaveBeenCalledWith(TASK_ID);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "task_cwd_unusable" });
  });

  it("the manager passes a stranded refusal from the spawn function through unchanged", () => {
    const m = new PtyManager({ spawn: () => { throw new PtyStrandedError(TASK_ID); }, watchdogEnabled: false });
    expect(() => m.spawn(TASK_ID, { cwd: os.tmpdir(), shell: "bash" })).toThrow(PtyStrandedError);
  });

  it("preflight is skipped for a task that already has a terminal", async () => {
    const preflight = vi.fn(async () => {});
    const m = new PtyManager({ spawn: () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as never, watchdogEnabled: false });
    m.setSpawnPreflight(preflight);
    m.spawn(TASK_ID, { cwd: os.tmpdir(), shell: "bash" });
    await m.preflight(TASK_ID);
    expect(preflight).not.toHaveBeenCalled();
    m.killAll();
  });

  it("paste-image: 409 terminal_still_running instead of a silent ptyWritten=false", async () => {
    const spawn = vi.fn(neverSpawn);
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.set("image", new File([png], "p.png", { type: "image/png" }));
    const res = await app(spawn, stranded).request(`/api/terminal/${TASK_ID}/paste-image`, {
      method: "POST", body: form, headers: { origin: "http://127.0.0.1", "content-length": String(png.length + 300) },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "terminal_still_running" });
    expect(spawn).not.toHaveBeenCalled();
  });
});
