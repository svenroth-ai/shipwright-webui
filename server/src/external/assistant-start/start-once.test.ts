/*
 * start-once.test.ts — an assistant task starts once, across WebUI servers
 * and restarts, and an interrupted session starts again only on request
 * (assistant-sessions WU 4A2, brief 4b; WU 4A1 doubt review MUSTs).
 *
 * Route level: the start route harness (fakes, no process). Store level: two
 * real SdkSessionsStore instances on one temp task list with the real
 * proper-lockfile, i.e. two WebUI servers sharing registryDir.
 */
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as lockfile from "proper-lockfile";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SdkSessionsStore, type ExternalTask, type SdkSessionsStoreDeps } from "../../core/sdk-sessions-store.js";
import type { AssistantSessionRecord } from "../../core/task-assistant-session.js";
import { ASSISTANT, TASK_ID, makeLeadsFixture, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { THIS_SERVER, UNKNOWN_ASSISTANT, claimStartSlot, recordInterrupted, releaseStartSlot } from "./session-run.js";
import { type LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import { makeAssistant } from "../../test/leadwright-state-fixture.js";
import { TOKEN, harness as harnessFor } from "./start-route.test-fixtures.js";

let fx: LeadsFixture;
beforeEach(() => {
  fx = makeLeadsFixture();
});
afterEach(() => fx.cleanup());
const harness = (over: Parameters<typeof harnessFor>[1] = {}) => harnessFor(fx, over);
const daemon = { "x-leadwright-daemon-token": TOKEN };

const record = (over: Partial<AssistantSessionRecord> = {}): AssistantSessionRecord => ({
  runId: "run-1",
  assistant: ASSISTANT,
  mode: "start",
  startedAt: "2026-12-01T09:00:00.000Z",
  owner: { pid: THIS_SERVER.pid, instance: THIS_SERVER.instance },
  ...over,
});

function withBudget(usd: number | null): LeadwrightStateResult {
  const assistant = makeAssistant(ASSISTANT, { budget: { window: "rolling-7d", usd } });
  return { ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: assistant as never } } };
}

describe("start once: the route", () => {
  // @covers FR-01.10
  it.each([false, true])("stops a zero-budget task before launch preparation (resume=%s)", async (resuming) => {
    const interrupted = record({ interruptedAt: "2026-12-01T09:30:00.000Z", interruptReason: "process_exited" });
    const h = harness({ state: withBudget(0), ...(resuming ? {
      transcript: true,
      task: { state: "awaiting_external_start", launchedAt: interrupted.startedAt, assistantSession: interrupted },
    } : {}) });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "assistant_budget_stopped" });
    expect(h.runCli).not.toHaveBeenCalled();
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.row().assistantSession).toEqual(resuming ? interrupted : undefined);
  });

  // @covers FR-01.10
  it("takes back the start reservation when the budget becomes zero during the save", async () => {
    let usd: number | null = null;
    const h = harness({ readState: () => withBudget(usd), beforeLock: () => { usd = 0; } });
    expect(await (await h.post(daemon)).json()).toEqual({ error: "assistant_budget_stopped" });
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.row().assistantSession).toBeUndefined();
    expect(h.row().launchedAt).toBeUndefined();
  });
  // @covers FR-01.10
  it("records the start on the row under the lock before the process exists", async () => {
    const h = harness();
    let rowAtSpawn: ExternalTask | undefined;
    h.spawn.mockImplementationOnce(() => ((rowAtSpawn = structuredClone(h.row())), { shell: "claude.exe" } as never));
    expect((await h.post(daemon)).status).toBe(200);
    expect(rowAtSpawn).toMatchObject({ state: "awaiting_external_start", assistantSession: { mode: "start", owner: THIS_SERVER } });
  });

  // @covers FR-01.10
  it("a session another live WebUI server runs is refused, and nothing starts here", async () => {
    const h = harness({ task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: record({ owner: { pid: process.ppid, instance: "other-server" } }) } });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "already_started", liveness: "running_elsewhere" });
    expect(h.runCli).not.toHaveBeenCalled();
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("a start another server records while Leadwright answers wins: this one is refused at the compare-and-set", async () => {
    let calls = 0;
    const h = harness({
      beforeLock: (row) => {
        if (++calls === 1) Object.assign(row, { state: "awaiting_external_start", launchedAt: "2026-12-01T10:00:00.000Z", assistantSession: record({ runId: "theirs", owner: { pid: process.ppid, instance: "other" } }) });
      },
    });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "already_started" });
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.row().assistantSession?.runId).toBe("theirs");
  });

  // @covers FR-01.10
  it("a failed spawn takes the recorded start back", async () => {
    const h = harness({ spawnThrows: new Error("boom") });
    const res = await h.post(daemon);
    expect(res.status).toBe(500);
    expect(h.row().state).toBe("draft");
    expect(h.row().launchedAt).toBeUndefined();
    expect(h.row().assistantSession).toBeUndefined();
  });

  // @covers FR-01.10
  it("a terminal that comes up while the start is recorded wins: nothing is spawned or tagged, the record is taken back", async () => {
    const h = harness({ ptyAppearsDuringSave: true });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("terminal_already_running");
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.row().assistantSession).toBeUndefined();
    expect(h.row().launchedAt).toBeUndefined();
  });

  // @covers FR-01.10
  it("an operator shell that comes up while the start is recorded is answered shell_terminal_open and the record is taken back", async () => {
    const h = harness({ ptyAppearsDuringSave: "pwsh.exe" });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("shell_terminal_open");
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.row().assistantSession).toBeUndefined();
  });

  // @covers FR-01.10
  it("a session whose process is gone after a restart is recorded interrupted, then resumes from its transcript with the checked perimeter", async () => {
    const h = harness({ transcript: true, task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: record({ owner: { pid: 999_999_999, instance: "before-restart" } }) } });
    const res = await h.post(daemon);
    expect(res.status).toBe(200);
    expect((await res.json()).mode).toBe("resume");
    const argv: string[] = h.spawn.mock.calls[0][1].claude.args;
    expect(argv.slice(0, 2)).toEqual(["--resume", h.row().sessionUuid]);
    expect(argv).not.toContain("--session-id");
    expect(argv).not.toContain("/content:content-plan Plan the week - three posts");
    expect(argv[argv.indexOf("--settings") + 1]).toBe(fx.settingsPath);
    expect(argv[argv.indexOf("--permission-mode") + 1]).toBe("default");
    expect(argv).toContain("--strict-mcp-config");
    expect(h.row().assistantSession).toMatchObject({ mode: "resume", owner: THIS_SERVER });
    expect(h.row().assistantSession?.interruptedAt).toBeUndefined();
  });

  // @covers FR-01.10
  it("an interrupted session with no transcript yet starts fresh", async () => {
    const h = harness({ task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: record({ interruptedAt: "2026-12-01T09:30:00.000Z", interruptReason: "process_exited" }) } });
    expect((await (await h.post(daemon)).json()).mode).toBe("start");
    expect(h.spawn.mock.calls[0][1].claude.args[0]).toBe("--session-id");
  });

  // @covers FR-01.10
  it("a session started before this record existed (WU 4A1) is refused as 4A1 did: its owner is unknown (the boot pass records it)", async () => {
    const h = harness({ transcript: true, task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z" } });
    expect(await (await h.post(daemon)).json()).toMatchObject({ error: "session_already_exists" });
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("a late write for an older run (rollback or interruption) leaves a row holding a newer run untouched", async () => {
    let row = { taskId: "t1", state: "awaiting_external_start", launchedAt: "2026-12-01T10:00:00.000Z", assistantSession: record({ runId: "run-2" }) } as ExternalTask;
    const store = { persist: vi.fn(async (underLock?: (m: Map<string, ExternalTask>) => void) => {
      const m = new Map([["t1", { ...row }]]);
      underLock?.(m);
      row = m.get("t1")!;
    }) };
    await releaseStartSlot(store, "t1", "run-1", { state: "draft", launchedAt: undefined, assistantSession: undefined });
    expect(await recordInterrupted(store, "t1", "run-1", "process_exited", new Date())).toBe(false);
    expect(row.assistantSession).toEqual(record({ runId: "run-2" }));
    expect(row.state).toBe("awaiting_external_start");
  });

  // @covers FR-01.10
  it("a session the boot pass recorded with an unknown starter is never resumed", async () => {
    const h = harness({ transcript: true, task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: record({ assistant: UNKNOWN_ASSISTANT, owner: { pid: 0, instance: "unknown" }, interruptedAt: "2026-12-01T09:30:00.000Z", interruptReason: "owner_unknown" }) } });
    expect((await (await h.post(daemon)).json()).error).toBe("session_of_another_assistant");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("an assistant named \"unknown\" never resumes a session whose starter is unknown, with the sentinel or the older bare literal", async () => {
    const nobody = { pid: 0, instance: "unknown" };
    const state = { ok: true as const, state: { schemaVersion: 1, assistants: { unknown: {} as never } } };
    for (const assistant of [UNKNOWN_ASSISTANT, "unknown"]) {
      const h = harness({ state, transcript: true, task: { claimedBy: "unknown", state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: record({ assistant, owner: nobody, interruptedAt: "2026-12-01T09:30:00.000Z", interruptReason: "owner_unknown" }) } });
      const res = await h.post(daemon);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe("session_of_another_assistant");
      expect(h.spawn).not.toHaveBeenCalled();
    }
  });

  // @covers FR-01.10
  it("the compare-and-set refuses an assistant named \"unknown\" an unknown starter's session too, but not its own", async () => {
    const at = "2026-12-01T09:30:00.000Z";
    const claim = async (session: AssistantSessionRecord) => {
      const row = { taskId: "t1", state: "awaiting_external_start", claimedBy: "unknown", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: session } as ExternalTask;
      const store = { persist: vi.fn(async (underLock?: (m: Map<string, ExternalTask>) => void) => underLock?.(new Map([["t1", row]]))) };
      return claimStartSlot(store, "t1", "unknown", { mode: "resume", from: "interrupted" }, new Date());
    };
    const nobody = { pid: 0, instance: "unknown" };
    expect(await claim(record({ assistant: UNKNOWN_ASSISTANT, owner: nobody, interruptedAt: at }))).toEqual({ ok: false, error: "session_of_another_assistant" });
    expect(await claim(record({ assistant: "unknown", owner: nobody, interruptedAt: at }))).toEqual({ ok: false, error: "session_of_another_assistant" });
    expect((await claim(record({ assistant: "unknown", interruptedAt: at }))).ok).toBe(true);
  });

  // @covers FR-01.10
  it("another assistant's interrupted session is never resumed by a new claimant", async () => {
    const h = harness({ transcript: true, task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: record({ assistant: "writer", interruptedAt: "2026-12-01T09:30:00.000Z" }) } });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("session_of_another_assistant");
    expect(h.spawn).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Two WebUI servers, one task list
// ---------------------------------------------------------------------------

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function realDeps(over: Partial<SdkSessionsStoreDeps> = {}): SdkSessionsStoreDeps {
  return {
    readFile: (p, e) => fsp.readFile(p, e as BufferEncoding),
    writeFile: (p, d) => fsp.writeFile(p, d),
    existsSync: (p) => fs.existsSync(p),
    mkdirSync: (p, o) => void fs.mkdirSync(p, o),
    ensureFile: (p) => void (fs.existsSync(p) || fs.writeFileSync(p, "")),
    lock: async (p) => lockfile.lock(p, { retries: { retries: 50, minTimeout: 5, maxTimeout: 50 } }),
    rename: (from, to) => fsp.rename(from, to),
    ...over,
  };
}

async function sharedTaskList(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wu4a2-"));
  dirs.push(dir);
  const file = path.join(dir, "sdk-sessions.json");
  const row = { taskId: TASK_ID, sessionUuid: "0f9c2a5e-aaaa-4bbb-8ccc-dddddddddddd", cwd: dir, pluginDirs: [], state: "draft", title: "t", projectId: "unassigned", runtime: "claude", createdAt: "2026-12-01T08:00:00.000Z", claimedBy: ASSISTANT, inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } };
  fs.writeFileSync(file, JSON.stringify({ schemaVersion: 4, sessions: { [TASK_ID]: row } }));
  return file;
}

describe("start once: two servers sharing the task list", () => {
  // @covers FR-01.10
  it("exactly one of two concurrent starts wins, and the loser sees the winner's record", async () => {
    const file = await sharedTaskList();
    const a = new SdkSessionsStore(file, realDeps());
    const b = new SdkSessionsStore(file, realDeps());
    await a.load();
    await b.load();
    const serverB = { pid: process.pid, instance: "server-b" };
    const now = new Date("2026-12-01T10:00:00Z");
    const [ra, rb] = await Promise.all([
      claimStartSlot(a, TASK_ID, ASSISTANT, { mode: "start", from: "free" }, now),
      claimStartSlot(b, TASK_ID, ASSISTANT, { mode: "start", from: "free" }, now, serverB),
    ]);
    expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
    const loser = ra.ok ? rb : ra;
    expect(loser).toEqual({ ok: false, error: "already_started" });
    const disk = JSON.parse(fs.readFileSync(file, "utf8")).sessions[TASK_ID];
    expect(disk.state).toBe("awaiting_external_start");
    const winner = (ra.ok ? ra : rb) as Extract<typeof ra, { ok: true }>;
    expect(disk.assistantSession.runId).toBe(winner.record.runId);
  });

  // @covers FR-01.10
  it("a server restarted after a start refuses a second start from its fresh memory", async () => {
    const file = await sharedTaskList();
    const before = new SdkSessionsStore(file, realDeps());
    await before.load();
    expect((await claimStartSlot(before, TASK_ID, ASSISTANT, { mode: "start", from: "free" }, new Date())).ok).toBe(true);
    const after = new SdkSessionsStore(file, realDeps());
    await after.load();
    expect(after.get(TASK_ID)?.assistantSession?.owner.instance).toBe(THIS_SERVER.instance);
    expect(await claimStartSlot(after, TASK_ID, ASSISTANT, { mode: "start", from: "free" }, new Date())).toEqual({ ok: false, error: "already_started" });
  });

  // @covers FR-01.10
  it("a write that fails leaves neither the file nor this server's memory saying 'started'", async () => {
    const file = await sharedTaskList();
    const store = new SdkSessionsStore(file, realDeps({ rename: async () => Promise.reject(Object.assign(new Error("disk full"), { code: "ENOSPC" })) }));
    await store.load();
    await expect(claimStartSlot(store, TASK_ID, ASSISTANT, { mode: "start", from: "free" }, new Date())).rejects.toThrow();
    expect(store.get(TASK_ID)?.state).toBe("draft");
    expect(store.get(TASK_ID)?.assistantSession).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(file, "utf8")).sessions[TASK_ID].state).toBe("draft");
  });
});
