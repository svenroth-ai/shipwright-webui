/*
 * liveness.test.ts — is an assistant's session running, waiting for you,
 * not started, or interrupted (assistant-sessions WU 4A2, brief 4b; spike WU
 * S liveness verdicts). Pure assessment, the GET route (real auth chain),
 * the restart sweep and the inbox notices. No process is started.
 */
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import type { AssistantSessionRecord } from "../../core/task-assistant-session.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../../routes/org-write-guard.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import { ASSISTANT, SESSION_UUID, TASK_ID } from "./assistant-start.test-fixtures.js";
import { assistantSessionNotices, createLivenessRouter, sweepInterrupted } from "./liveness-route.js";
import { DID_NOT_START_MS, STARTS_IN_FLIGHT, THIS_SERVER, UNKNOWN_ASSISTANT, assessLiveness, screenWaitsForYou } from "./session-run.js";
import { createStartAuth } from "./start-auth.js";

const T0 = Date.parse("2026-12-01T10:00:00Z");
const CLAUDE = "C:/bin/claude.exe";
const record = (over: Partial<AssistantSessionRecord> = {}): AssistantSessionRecord => ({
  runId: "run-1",
  assistant: ASSISTANT,
  mode: "start",
  startedAt: new Date(T0).toISOString(),
  owner: { pid: THIS_SERVER.pid, instance: THIS_SERVER.instance },
  ...over,
});
const started = { state: "awaiting_external_start" as const, launchedAt: new Date(T0).toISOString(), assistantSession: record() };
const assess = (over: Partial<Parameters<typeof assessLiveness>[0]> = {}) =>
  assessLiveness({ row: started, ptyProgram: CLAUDE, isClaudeProgram, screen: "● Working…", transcriptExists: true, now: T0 + 1000, ...over });

const PERMISSION_PROMPT = [
  "● Bash(printf x > .claude/settings.local.json)",
  "",
  " Bash command",
  "   printf x > .claude/settings.local.json",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. No, and tell Claude what to do differently (esc)",
].join("\n");
const TRUST_DIALOG = [" Accessing workspace:", " Quick safety check: Is this a project you created or one you trust? ...", " ❯ No, exit", "   Yes, I trust this folder", " Enter to confirm · Esc to cancel"].join("\n");

describe("liveness: the answers", () => {
  // @covers FR-01.10
  it("a session running here is running", () => {
    expect(assess()).toEqual({ liveness: "running" });
  });

  // @covers FR-01.10
  it.each([
    ["a CLI permission prompt", PERMISSION_PROMPT],
    ["the folder-trust dialog", TRUST_DIALOG],
  ])("a session sitting on %s is waiting for you, never running", (_n, screen) => {
    expect(assess({ screen })).toEqual({ liveness: "waiting_for_you" });
  });

  // @covers FR-01.10
  it("an AskUserQuestion menu or ordinary output is not a permission prompt", () => {
    expect(screenWaitsForYou("❯ 1. Red        2. Green\nEnter to select · ↑/↓ to navigate · Esc to cancel")).toBe(false);
    expect(screenWaitsForYou(null)).toBe(false);
    // The model's own prose with the same words, no CLI menu under it:
    expect(screenWaitsForYou("● Do you want to proceed with the second post as well? I can draft it next.")).toBe(false);
  });

  // @covers FR-01.10
  it("model prose above Claude Code's idle input box (a line-leading prompt arrow, no numbered option) is not a permission prompt", () => {
    const idle = ["● Do you want to proceed with the second post as well?", "", "╭──────────────────────╮", "│ ❯                    │", "╰──────────────────────╯", "  ? for shortcuts"].join("\n");
    expect(screenWaitsForYou(idle)).toBe(false);
    expect(screenWaitsForYou(`${idle}\n❯ \n`)).toBe(false);
  });

  // @covers FR-01.10
  it("no transcript within the timeout is 'did not start'; before the timeout it is running", () => {
    expect(assess({ transcriptExists: false, now: T0 + DID_NOT_START_MS })).toEqual({ liveness: "did_not_start" });
    expect(assess({ transcriptExists: false, now: T0 + DID_NOT_START_MS - 1 })).toEqual({ liveness: "running" });
  });

  // WU 4A2 carried to 4A3: a resume reuses the earlier transcript, so existence alone proves nothing.
  // @covers FR-01.10
  it("a resumed session whose transcript was not written since the resume is 'did not start'; written since, it is running", () => {
    const resumed = { ...started, assistantSession: record({ mode: "resume" }) };
    const late = T0 + DID_NOT_START_MS;
    expect(assess({ row: resumed, transcriptExists: true, transcriptMtimeMs: T0 - 60_000, now: late })).toEqual({ liveness: "did_not_start" });
    expect(assess({ row: resumed, transcriptExists: true, transcriptMtimeMs: T0 + 5_000, now: late })).toEqual({ liveness: "running" });
    expect(assess({ row: resumed, transcriptExists: false, transcriptMtimeMs: null, now: late })).toEqual({ liveness: "did_not_start" });
    // Before the timeout an old transcript is still "running"; a first start keeps the existence rule.
    expect(assess({ row: resumed, transcriptExists: true, transcriptMtimeMs: T0 - 60_000, now: late - 1 })).toEqual({ liveness: "running" });
    expect(assess({ transcriptExists: true, transcriptMtimeMs: T0 - 60_000, now: late })).toEqual({ liveness: "running" });
  });

  // @covers FR-01.10
  it("the pty of a started session vanished in this server: interrupted", () => {
    expect(assess({ ptyProgram: undefined })).toEqual({ liveness: "interrupted", reason: "process_exited", recorded: false });
  });

  // @covers FR-01.10
  it("the server that ran it is gone (restart): interrupted; another live server runs it: running elsewhere", () => {
    const other = { ...started, assistantSession: record({ owner: { pid: 4242, instance: "other" } }) };
    expect(assess({ row: other, ptyProgram: undefined, isPidAlive: () => false })).toEqual({ liveness: "interrupted", reason: "owner_gone", recorded: false });
    expect(assess({ row: other, ptyProgram: undefined, isPidAlive: () => true })).toEqual({ liveness: "running_elsewhere" });
  });

  // @covers FR-01.10
  it("a recorded interruption, a done task and a never-started task answer as such; a shell is not a session", () => {
    expect(assess({ row: { ...started, assistantSession: record({ interruptedAt: "x", interruptReason: "owner_gone" }) }, ptyProgram: undefined })).toEqual({ liveness: "interrupted", reason: "owner_gone", recorded: true });
    expect(assess({ row: { ...started, state: "done" } })).toEqual({ liveness: "done" });
    expect(assess({ row: { state: "draft" }, ptyProgram: undefined })).toEqual({ liveness: "not_started" });
    // A Claude Code pty running here outranks an interruption another server's boot pass recorded:
    expect(assess({ row: { ...started, assistantSession: record({ interruptedAt: new Date(T0).toISOString(), interruptReason: "owner_unknown" }) } })).toEqual({ liveness: "running" });
    // A live Claude Code pty with no saved start (a WU 4A1 start whose save failed) is running, not "not started":
    expect(assess({ row: { state: "draft" }, transcriptExists: false, now: T0 + 10 * DID_NOT_START_MS })).toEqual({ liveness: "running" });
    expect(assess({ ptyProgram: "pwsh.exe" }).liveness).toBe("interrupted");
  });
});

// ---------------------------------------------------------------------------
// GET route, sweep, inbox
// ---------------------------------------------------------------------------

const TOKEN = "T".repeat(43);
const URL = `/api/external/tasks/${TASK_ID}/start-in-terminal`;

function harness(over: { task?: Partial<ExternalTask>; state?: LeadwrightStateResult; pty?: string; screen?: string; transcript?: boolean; idleHint?: number | null; transcriptMtimeMs?: number | null; now?: number; audit?: (e: unknown) => void } = {}) {
  let row = { taskId: TASK_ID, sessionUuid: SESSION_UUID, title: "Weekly plan", state: "draft", claimedBy: ASSISTANT, ...over.task } as ExternalTask;
  const store = {
    get: (id: string) => (id === TASK_ID ? row : undefined),
    list: () => [row],
    refreshRowFromDisk: vi.fn(async () => row),
    persist: vi.fn(async (underLock?: (m: Map<string, ExternalTask>) => void) => {
      const m = new Map([[TASK_ID, row]]);
      underLock?.(m);
      row = m.get(TASK_ID)!;
    }),
  };
  const ptyManager = {
    get: () => (over.pty ? ({ shell: over.pty } as never) : undefined),
    peekTerminalText: () => over.screen ?? null,
    idleHint: () => over.idleHint ?? null,
  };
  const verifyToken = (presented: string): DaemonTokenCheck => (presented === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" });
  const policy = resolveTrustedOrigins({}, vi.fn(() => ""));
  const auth = createStartAuth({ verifyToken, browserGuards: [orgWriteGuard, createOperatorRouteGuard({ policy, audit: over.audit ?? (() => {}) })] });
  const deps = {
    store,
    ptyManager,
    leadsRoot: "/leads",
    readState: () => over.state ?? ({ ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: {} as never } } } as LeadwrightStateResult),
    jsonlExistsOnDisk: async () => over.transcript ?? true,
    ...(over.transcriptMtimeMs !== undefined ? { transcriptMtimeMs: async () => over.transcriptMtimeMs ?? null } : {}),
    now: () => new Date(over.now ?? T0 + 1000),
  };
  const app = new Hono().route("/", createLivenessRouter({ ...deps, auth }));
  const get = (headers: Record<string, string>) => app.request(URL, { method: "GET", headers });
  return { get, store, deps, row: () => row };
}

describe("liveness: GET .../start-in-terminal", () => {
  const daemon = { "x-leadwright-daemon-token": TOKEN };

  // @covers FR-01.10
  it("answers the daemon and the operator's own page; a cross-site page and a wrong token are refused", async () => {
    const h = harness({ task: started, pty: CLAUDE });
    expect(await (await h.get(daemon)).json()).toMatchObject({ taskId: TASK_ID, liveness: "running", mode: "start", interruptedAt: null, idleCloseAt: null });
    expect((await h.get({ "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "t" })).status).toBe(200);
    expect((await h.get({ "sec-fetch-site": "cross-site", origin: "http://evil.example" })).status).toBe(403);
    expect((await h.get({ "x-leadwright-daemon-token": "x".repeat(43) })).status).toBe(403);
  });

  // @covers FR-01.10
  it("a browser's same-origin GET without an Origin header is answered and writes no audit line; the daemon token path is unchanged", async () => {
    const audit: unknown[] = [];
    const h = harness({ task: started, pty: CLAUDE, audit: (e) => audit.push(e) });
    for (let i = 0; i < 3; i++) {
      const res = await h.get({ "sec-fetch-site": "same-origin", "user-agent": "t" });
      expect(res.status).toBe(200);
      expect((await res.json()).liveness).toBe("running");
    }
    expect(audit).toEqual([]);
    expect((await h.get(daemon)).status).toBe(200);
    expect((await h.get({ "user-agent": "curl" })).status).toBe(403);
    expect(audit).toHaveLength(1);
  });

  // @covers FR-01.10
  it("the route reads the transcript's mtime for a resumed session: an old transcript past the window is 'did not start'", async () => {
    const resumed = { ...started, assistantSession: record({ mode: "resume" }) } as Partial<ExternalTask>;
    const old = harness({ task: resumed, pty: CLAUDE, transcriptMtimeMs: T0 - 60_000, now: T0 + DID_NOT_START_MS });
    expect((await (await old.get(daemon)).json()).liveness).toBe("did_not_start");
    const fresh = harness({ task: resumed, pty: CLAUDE, transcriptMtimeMs: T0 + 2_000, now: T0 + DID_NOT_START_MS });
    expect((await (await fresh.get(daemon)).json()).liveness).toBe("running");
  });

  // @covers FR-01.10
  it("a vanished pty is reported interrupted and recorded on the row, which the board reads", async () => {
    const h = harness({ task: started });
    const body = await (await h.get(daemon)).json();
    expect(body).toMatchObject({ liveness: "interrupted", reason: "process_exited", recorded: true, interruptedAt: "2026-12-01T10:00:01.000Z" });
    expect(h.row().assistantSession).toMatchObject({ runId: "run-1", interruptedAt: "2026-12-01T10:00:01.000Z", interruptReason: "process_exited" });
    expect(h.row().state).toBe("awaiting_external_start");
  });

  // @covers FR-01.10
  it("a BROWSER read reports an interrupted session but never writes interruptedAt (a design page can fire this GET); the daemon's read does", async () => {
    const h = harness({ task: started });
    const browser = await (await h.get({ "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "t" })).json();
    expect(browser).toMatchObject({ liveness: "interrupted", reason: "process_exited", recorded: false, interruptedAt: null });
    expect(h.store.persist).not.toHaveBeenCalled();
    expect(h.row().assistantSession?.interruptedAt).toBeUndefined();
    const daemonRead = await (await h.get(daemon)).json();
    expect(daemonRead).toMatchObject({ liveness: "interrupted", recorded: true });
    expect(h.row().assistantSession?.interruptedAt).toBe("2026-12-01T10:00:01.000Z");
  });

  // @covers FR-01.10
  it("presence gating: no leadwright.json is 404, a broken one 503, a task that is no assistant's 409", async () => {
    expect((await harness({ state: { ok: false, reason: "absent" } }).get(daemon)).status).toBe(404);
    expect((await harness({ state: { ok: false, reason: "invalid", detail: "x" } as LeadwrightStateResult }).get(daemon)).status).toBe(503);
    const res = await harness({ task: { claimedBy: undefined, launchedAt: "2026-12-01T09:00:00Z", state: "awaiting_external_start" } }).get(daemon);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "not_an_assistant_task" });
  });

  // @covers FR-01.10
  it("reports the idle reaper's hint with the time it will close the session", async () => {
    const h = harness({ task: started, pty: CLAUDE, idleHint: T0 + 3_600_000 });
    expect((await (await h.get(daemon)).json()).idleCloseAt).toBe("2026-12-01T11:00:00.000Z");
  });
});

describe("liveness: the pre-spawn window and rows without a record", () => {
  const daemon = { "x-leadwright-daemon-token": TOKEN };

  // @covers FR-01.10
  it("a start this server is making right now (record written, no pty yet) reads running and is never recorded interrupted", async () => {
    const h = harness({ task: started });
    STARTS_IN_FLIGHT.add(TASK_ID);
    try {
      expect((await (await h.get(daemon)).json()).liveness).toBe("running");
      expect(await sweepInterrupted(h.deps)).toBe(0);
      expect(h.row().assistantSession?.interruptedAt).toBeUndefined();
    } finally {
      STARTS_IN_FLIGHT.delete(TASK_ID);
    }
  });

  // @covers FR-01.10
  it("a row WU 4A1 started (no record) is reported but not recorded by a read; the boot pass records it", async () => {
    const legacy = { state: "awaiting_external_start" as const, launchedAt: new Date(T0).toISOString() };
    const h = harness({ task: legacy });
    expect(await (await h.get(daemon)).json()).toMatchObject({ liveness: "interrupted", reason: "owner_unknown", recorded: false });
    expect(h.row().assistantSession).toBeUndefined();
    expect(await sweepInterrupted(h.deps)).toBe(1);
    // Who started that transcript is unknown (an ordinary launch, or another claimant): no assistant may resume it.
    expect(h.row().assistantSession).toMatchObject({ assistant: UNKNOWN_ASSISTANT, interruptReason: "owner_unknown" });
  });
});

describe("liveness: a failed write", () => {
  // @covers FR-01.10
  it("an interruption that cannot be saved is taken back in memory too", async () => {
    const h = harness({ task: started });
    const original = h.store.persist.getMockImplementation()!;
    h.store.persist.mockImplementationOnce(async (underLock) => {
      await original(underLock);
      throw new Error("disk full");
    });
    await sweepInterrupted(h.deps);
    expect(h.row().assistantSession?.interruptedAt).toBeUndefined();
    expect(h.row().assistantSession?.runId).toBe("run-1");
    // ...and the row is read from disk again, so the store's merge baseline never turns a foreign change into ours.
    expect(h.store.refreshRowFromDisk).toHaveBeenCalledWith(TASK_ID);
  });
});

describe("liveness: restart sweep and inbox", () => {
  // @covers FR-01.10
  it("the sweep records a started session whose server is gone, and leaves a running one alone", async () => {
    const gone = harness({ task: { ...started, assistantSession: record({ owner: { pid: 999_999_999, instance: "before-restart" } }) } });
    expect(await sweepInterrupted(gone.deps)).toBe(1);
    expect(gone.row().assistantSession).toMatchObject({ interruptReason: "owner_gone" });
    const running = harness({ task: started, pty: CLAUDE });
    expect(await sweepInterrupted(running.deps)).toBe(0);
    expect(running.row().assistantSession?.interruptedAt).toBeUndefined();
  });

  // @covers FR-01.10
  it("the inbox lists an interrupted session and an idle one the reaper will close; nothing for a done task or a released claim", () => {
    const interrupted = { taskId: "a", sessionUuid: "s-a", title: "A", state: "awaiting_external_start", claimedBy: ASSISTANT, assistantSession: record({ interruptedAt: "2026-12-01T10:00:00.000Z" }) } as ExternalTask;
    const idle = { taskId: "b", sessionUuid: "s-b", title: "B", state: "awaiting_external_start", claimedBy: ASSISTANT, assistantSession: record() } as ExternalTask;
    const done = { ...interrupted, taskId: "c", state: "done" } as ExternalTask;
    const released = { ...interrupted, taskId: "d", claimedBy: undefined } as ExternalTask;
    const notices = assistantSessionNotices({ list: () => [interrupted, idle, done, released] }, { idleHint: (id) => (id === "b" ? T0 : null) });
    expect(notices).toEqual([
      { kind: "assistant_session", taskId: "a", sessionUuid: "s-a", taskTitle: "A", assistant: ASSISTANT, noticeKind: "interrupted", resumable: true, at: "2026-12-01T10:00:00.000Z" },
      { kind: "assistant_session", taskId: "b", sessionUuid: "s-b", taskTitle: "B", assistant: ASSISTANT, noticeKind: "idle", resumable: true, at: new Date(T0).toISOString() },
    ]);
  });

  // @covers FR-01.10
  it("an interruption no assistant can resume (unknown starter, or another assistant's) is not resumable and never names \"unknown\"", () => {
    const at = "2026-12-01T10:00:00.000Z";
    const nobody = { pid: 0, instance: "unknown" };
    const unknown = { taskId: "a", sessionUuid: "s-a", title: "A", state: "awaiting_external_start", claimedBy: ASSISTANT, assistantSession: record({ assistant: UNKNOWN_ASSISTANT, owner: nobody, interruptedAt: at, interruptReason: "owner_unknown" }) } as ExternalTask;
    const other = { ...unknown, taskId: "b", assistantSession: record({ assistant: "writer", interruptedAt: at }) } as ExternalTask;
    // A row the boot pass wrote before the sentinel (bare "unknown", no owner), claimed by an assistant really named "unknown".
    const legacy = { ...unknown, taskId: "c", claimedBy: "unknown", assistantSession: record({ assistant: "unknown", owner: nobody, interruptedAt: at, interruptReason: "owner_unknown" }) } as ExternalTask;
    // That assistant's own session (a real owner) stays its own and resumable.
    const own = { ...legacy, taskId: "d", assistantSession: record({ assistant: "unknown", interruptedAt: at }) } as ExternalTask;
    const notices = assistantSessionNotices({ list: () => [unknown, other, legacy, own] }, { idleHint: () => null });
    expect(notices.map((n) => [n.kind === "assistant_session" && n.assistant, n.kind === "assistant_session" && n.resumable])).toEqual([[null, false], ["writer", false], [null, false], ["unknown", true]]);
  });
});
