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
import { createTaskClaimOnDisk } from "./task-claim-on-disk.js";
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

describe("pty create gate as wired", () => {
  // @covers FR-01.10
  it("refuses a shell for a task the daemon claimed on disk while the server's row is stale", () => {
    writeTasks({ t1: { taskId: "t1", claimedBy: "planner" } });
    const mgr = wired();
    expect(mgr.refusesShellCreate("t1")).toBe(true);
    expect(() => mgr.spawn("t1", { cwd: dir, shell: "bash" })).toThrow(PtyCreateRefusedError);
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
  it("still creates a shell for an ordinary task", () => {
    writeTasks({ t1: { taskId: "t1" } });
    const mgr = wired();
    expect(mgr.refusesShellCreate("t1")).toBe(false);
    expect(mgr.spawn("t1", { cwd: dir, shell: "bash" }).taskId).toBe("t1");
  });
});

describe("createTaskClaimOnDisk", () => {
  // @covers FR-01.10
  it("re-reads only when the file changed, and answers undefined for an unusable file", () => {
    const file = path.join(dir, "sdk-sessions.json");
    let reads = 0;
    let body = JSON.stringify({ sessions: { t1: { claimedBy: "planner", leadTaskKind: "bogus" } } });
    let mtimeMs = 1;
    const read = createTaskClaimOnDisk(file, {
      statSync: () => ({ size: body.length, mtimeMs }),
      readFileSync: () => {
        reads++;
        return body;
      },
    });
    expect(read("t1")).toEqual({ claimedBy: "planner" });
    expect(read("t2")).toBeNull();
    expect(reads).toBe(1);
    body = "{broken";
    mtimeMs = 2;
    expect(read("t1")).toBeUndefined();
    expect(createTaskClaimOnDisk(path.join(dir, "missing.json"))("t1")).toBeUndefined();
  });
});
