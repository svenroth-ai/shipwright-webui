/*
 * wiring.test.ts — the pty create gate as wired (assistant-sessions WU 4A1,
 * plan review HIGH): a claim Leadwright's daemon wrote to disk refuses a shell
 * although the server's in-memory row is still unclaimed. Temp folders only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { PtyCreateRefusedError } from "../../terminal/pty-create-gate.js";
import { PtyManager, type PtyHandleApi } from "../../terminal/pty-manager.js";
import { createTaskClaimOnDisk, readTaskFile } from "./task-claim-on-disk.js";
import { Hono } from "hono";
import { wireAssistantStart } from "./wiring.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "wu4a1-wiring-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const fakePty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
const state: LeadwrightStateResult = { ok: true, state: { schemaVersion: 1, assistants: { planner: {} as never } } };
const writeTasks = (sessions: Record<string, unknown>) => writeFileSync(path.join(dir, "sdk-sessions.json"), JSON.stringify({ schemaVersion: 4, sessions }));

function wired() {
  const memory: ExternalTask = { taskId: "t1", sessionUuid: "u", title: "x", state: "draft" } as ExternalTask;
  const mgr = new PtyManager({ spawn: () => fakePty() });
  const store = { get: (id: string) => (id === "t1" ? memory : undefined), refreshRowFromDisk: vi.fn(), patch: vi.fn(), persist: vi.fn() };
  vi.spyOn(console, "warn").mockImplementation(() => {});
  wireAssistantStart({ store: store as never, ptyManager: mgr, policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: path.join(dir, "leads"), leadwrightCheckoutRoot: undefined, readState: () => state, audit: () => {} });
  return mgr;
}

describe("the operator-route guard as wired (WU 14A)", () => {
  // @covers FR-01.71
  it("hands out the one guard the start route uses, auditing into the one sink it was given", async () => {
    const entries: unknown[] = [];
    const store = { get: () => undefined, refreshRowFromDisk: vi.fn(), patch: vi.fn(), persist: vi.fn() };
    const wiring = wireAssistantStart({
      store: store as never, ptyManager: new PtyManager({ spawn: () => fakePty() }), policy: resolveTrustedOrigins({}), dataDir: dir,
      leadsRoot: path.join(dir, "leads"), leadwrightCheckoutRoot: undefined, readState: () => state, audit: (e) => entries.push(e),
    });
    const app = new Hono();
    app.post("/restore", wiring.operatorRouteGuard, (c) => c.text("ran"));
    expect((await app.request("/restore", { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
    const ok = await app.request("/restore", { method: "POST", headers: { "Sec-Fetch-Site": "same-origin", Origin: "http://localhost:5173" } });
    expect(ok.status).toBe(200);
    expect(entries).toHaveLength(2);
  });
});

describe("pty create gate as wired", () => {
  // @covers FR-01.10
  it("refuses a shell for a task the daemon claimed on disk while the server's row is stale", () => {
    writeTasks({ t1: { taskId: "t1", claimedBy: "planner" } });
    const mgr = wired();
    expect(mgr.refusesShellCreate("t1")).toBe(true);
    expect(() => mgr.spawn("t1", { cwd: dir, shell: "bash" })).toThrow(PtyCreateRefusedError);
  });

  // @covers FR-01.10
  it("refuses a shell for a task whose claim was released but whose assistant session another server recorded (WU 4A2)", () => {
    const assistantSession = { runId: "r1", assistant: "planner", mode: "start", startedAt: "2026-12-01T10:00:00.000Z", owner: { pid: 1, instance: "other" }, interruptedAt: "2026-12-01T11:00:00.000Z" };
    writeTasks({ t1: { taskId: "t1", assistantSession } });
    expect(wired().refusesShellCreate("t1")).toBe(true);
  });

  // @covers FR-01.10
  it("the ordinary launch is refused for an assistant's task, and names an unusable Leadwright state as such", () => {
    writeTasks({});
    const memory = { claimedBy: "planner" } as ExternalTask;
    const store = { get: () => memory, refreshRowFromDisk: vi.fn(), patch: vi.fn(), persist: vi.fn() };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const base = { store: store as never, ptyManager: new PtyManager({ spawn: () => fakePty() }), policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: dir, leadwrightCheckoutRoot: undefined, audit: () => {} };
    expect(wireAssistantStart({ ...base, readState: () => state }).launchRefusal(memory)).toBe("assistant_task_uses_start_route");
    expect(wireAssistantStart({ ...base, readState: () => ({ ok: false, reason: "invalid", detail: "x" }) }).launchRefusal(memory)).toBe("leadwright_state_unusable");
    expect(wireAssistantStart({ ...base, readState: () => state }).launchRefusal({} as ExternalTask)).toBeNull();
  });

  // @covers FR-01.10
  it("refuses a shell while the task list cannot be read and Leadwright is set up", () => {
    const mgr = wired(); // no sdk-sessions.json written
    expect(mgr.refusesShellCreate("t1")).toBe(true);
  });

  // @covers FR-01.10
  it("refuses a shell when the task list cannot be read and leadwright.json is broken (broken is not absent)", () => {
    const store = { get: () => ({ taskId: "t1" }) as ExternalTask, refreshRowFromDisk: vi.fn(), patch: vi.fn(), persist: vi.fn() };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const mk = (s: LeadwrightStateResult) => {
      const mgr = new PtyManager({ spawn: () => fakePty() });
      wireAssistantStart({ store: store as never, ptyManager: mgr, policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: dir, leadwrightCheckoutRoot: undefined, readState: () => s, audit: () => {} });
      return mgr;
    };
    expect(mk({ ok: false, reason: "invalid", detail: "x" }).refusesShellCreate("t1")).toBe(true);
    expect(mk({ ok: false, reason: "absent" }).refusesShellCreate("t1")).toBe(false);
  });

  // @covers FR-01.10
  it("an ordinary task keeps its shell when one read of the task list fails after a good one", () => {
    writeTasks({ t1: { taskId: "t1" } });
    let fail = 0;
    const claimOnDisk = createTaskClaimOnDisk(path.join(dir, "sdk-sessions.json"), (f, from) => {
      if (fail-- > 0) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      return readTaskFile(f, from);
    });
    const memory = { taskId: "t1" } as ExternalTask;
    const store = { get: () => memory, refreshRowFromDisk: vi.fn(), patch: vi.fn(), persist: vi.fn() };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const mgr = new PtyManager({ spawn: () => fakePty() });
    wireAssistantStart({ store: store as never, ptyManager: mgr, policy: resolveTrustedOrigins({}), dataDir: dir, leadsRoot: dir, leadwrightCheckoutRoot: undefined, readState: () => state, audit: () => {}, claimOnDisk });
    expect(mgr.refusesShellCreate("t1")).toBe(false);
    fail = 1;
    expect(mgr.refusesShellCreate("t1")).toBe(false);
  });

  // @covers FR-01.10
  it("still creates a shell for an ordinary task", () => {
    writeTasks({ t1: { taskId: "t1" } });
    const mgr = wired();
    expect(mgr.refusesShellCreate("t1")).toBe(false);
    expect(mgr.spawn("t1", { cwd: dir, shell: "bash" }).taskId).toBe("t1");
  });
});

describe("createTaskClaimOnDisk", () => {
  // @covers FR-01.10
  it("re-reads only when the file changed, and answers undefined for a file that never parsed", () => {
    const file = path.join(dir, "sdk-sessions.json");
    let reads = 0;
    let body = JSON.stringify({ sessions: { t1: { claimedBy: "planner", leadTaskKind: "bogus" } } });
    let version = "1";
    const read = createTaskClaimOnDisk(file, (_f, ifChangedFrom) => {
      if (version === ifChangedFrom) return { version, text: null };
      reads++;
      return { version, text: body };
    });
    expect(read("t1")).toEqual({ claimedBy: "planner" });
    expect(read("t2")).toBeNull();
    expect(reads).toBe(1);
    expect(createTaskClaimOnDisk(path.join(dir, "missing.json"))("t1")).toBeUndefined();
    body = "{broken";
    version = "2";
    expect(createTaskClaimOnDisk(file, () => ({ version, text: body }))("t1")).toBeUndefined();
  });

  // @covers FR-01.10
  it("keeps the last good list while Leadwright's rename makes the file briefly unreadable", () => {
    const file = path.join(dir, "sdk-sessions.json");
    writeTasks({ t1: { taskId: "t1" } });
    let failures = 0;
    const read = createTaskClaimOnDisk(file, (f, from) => {
      if (failures > 0) {
        failures--;
        throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      }
      return readTaskFile(f, from);
    });
    expect(read("t1")).toEqual({});
    failures = 2; // both tries of one lookup fail
    expect(read("t1")).toEqual({});
  });

  // @covers FR-01.10
  it("reads the real file through one descriptor", () => {
    writeTasks({ t1: { taskId: "t1", claimedBy: "planner" } });
    const file = path.join(dir, "sdk-sessions.json");
    const first = readTaskFile(file, "");
    expect(first.text).toContain("planner");
    expect(readTaskFile(file, first.version).text).toBeNull();
  });
});
