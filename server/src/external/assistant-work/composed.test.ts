/*
 * composed.test.ts — the work route inside the server's own wiring: mounted on
 * the assistant start router, sharing the pty manager's create gate and exit
 * listener, with the real close route and the real task list (FR-01.82).
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { wireAssistantStart } from "../assistant-start/wiring.js";
import { registerTasksLifecycle } from "../tasks/lifecycle.js";
import { WORK_ROUTE } from "./route.js";
import { arrange, fixture, harness, TOKEN, type Fixture } from "./work.test-fixtures.js";

let fx: Fixture;
beforeEach(() => {
  fx = fixture();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  fx.cleanup();
});

async function server() {
  const h = await harness(fx);
  let gate: (taskId: string) => string | null = () => null;
  let exit: (taskId: string, meta: never) => void = () => undefined;
  const ptyManager = {
    ...h.ptyManager,
    setCreateGate: (g: typeof gate) => void (gate = g),
    setExitListener: (l: typeof exit) => void (exit = l),
  };
  const wiring = wireAssistantStart({
    store: h.store,
    ptyManager: ptyManager as never,
    policy: resolveTrustedOrigins({}),
    dataDir: fx.data,
    leadsRoot: fx.leads,
    leadwrightCheckoutRoot: undefined,
    projects: h.projects,
    workOverrides: h.overrides,
    claimOnDisk: () => null,
  });
  const app = new Hono();
  app.route("/", wiring.router);
  registerTasksLifecycle(app, { store: h.store, ptyManager: ptyManager as never });
  const start = async (requestId: string) => {
    const res = await app.request(WORK_ROUTE, { method: "POST", headers: { "content-type": "application/json", "x-leadwright-daemon-token": TOKEN }, body: JSON.stringify(arrange(fx, { requestId })) });
    return (await res.json()) as { taskId?: string; error?: string; started?: boolean };
  };
  return { h, app, wiring, start, gate: (id: string) => gate(id), exit: (id: string, meta: unknown) => exit(id, meta as never) };
}

describe("a work card in the composed server", () => {
  // @covers FR-01.82
  it("starts through the mounted route, and no ordinary launch types into the running session", async () => {
    const s = await server();
    const { taskId } = await s.start("a");
    const card = s.h.store.get(taskId!)!;
    expect(s.wiring.launchRefusal(card)).toBe("assistant_work_session_running");
    s.h.ptys.delete(taskId!);
    expect(s.wiring.launchRefusal(card)).toBeNull();
    expect(s.gate(taskId!)).toBeNull();
  });

  // @covers FR-01.82
  it("gets no shell between card and process", async () => {
    const s = await server();
    let during: string | null = null;
    let launch: string | null = null;
    s.h.spawn.mockImplementationOnce((taskId: string, opts: { claude?: { program: string } }) => {
      during = s.gate(taskId);
      launch = s.wiring.launchRefusal(s.h.store.get(taskId)!);
      const meta = { shell: opts.claude!.program };
      s.h.ptys.set(taskId, meta);
      return meta as never;
    });
    expect((await s.start("a")).started).toBe(true);
    expect(during).toMatch(/work session is starting/);
    expect(launch).toBe("assistant_work_session_running");
  });

  // @covers FR-01.82
  it("Done ends the session", async () => {
    const s = await server();
    const { taskId } = await s.start("a");
    vi.useFakeTimers();
    const res = await s.app.request(`/api/external/tasks/${taskId}/close`, { method: "POST" });
    expect(res.status).toBe(200);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(s.h.kill).toHaveBeenCalledWith(taskId);
  });

  // @covers FR-01.82
  it("Done ends the session even when the card cannot be written", async () => {
    const s = await server();
    const { taskId } = await s.start("a");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(s.h.store, "persist").mockRejectedValue(Object.assign(new Error("locked"), { code: "ELOCKED" }));
    vi.useFakeTimers();
    const res = await s.app.request(`/api/external/tasks/${taskId}/close`, { method: "POST" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(s.h.kill).toHaveBeenCalledWith(taskId);
  });

  // @covers FR-01.82
  it("Done on an ordinary card leaves its terminal alone", async () => {
    const s = await server();
    const card = s.h.store.create({ title: "mine", cwd: fx.project });
    s.h.ptys.set(card.taskId, { shell: "pwsh" });
    vi.useFakeTimers();
    await s.app.request(`/api/external/tasks/${card.taskId}/close`, { method: "POST" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(s.h.kill).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("frees the running slot when the process exits", async () => {
    const s = await server();
    const { taskId } = await s.start("a");
    const meta = s.h.ptys.get(taskId!)!;
    s.h.ptys.delete(taskId!);
    s.exit(taskId!, meta);
    await vi.waitFor(() => expect(s.h.overrides.ledger!.entries()[0].endedAt).toBeDefined());
    expect((await s.start("b")).started).toBe(true);
  });
});
