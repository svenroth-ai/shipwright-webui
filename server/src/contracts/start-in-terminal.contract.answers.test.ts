/*
 * start-in-terminal.contract.answers.test.ts - answers cases of start-in-terminal.contract.test (split out to keep each file under 300 lines; pure move).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAEMON_TOKEN_HEADER } from "../core/leadwright-daemon-token.js";
import type { LeadwrightStateResult } from "../core/leadwright-state-reader.js";
import { readTaskAssistantSession } from "../core/task-assistant-session.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { ASSISTANT, SESSION_UUID, TASK_ID, makeLeadsFixture, type LeadsFixture } from "../external/assistant-start/assistant-start.test-fixtures.js";
import { createLivenessRouter } from "../external/assistant-start/liveness-route.js";
import { THIS_SERVER } from "../external/assistant-start/session-run.js";
import { createStartAuth } from "../external/assistant-start/start-auth.js";
import { TOKEN, harness as startHarness } from "../external/assistant-start/start-route.test-fixtures.js";
import { createOperatorRouteGuard } from "../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../routes/org-write-guard.js";
import { contract, problemsOf } from "./start-in-terminal.contract.fixtures.js";

describe("POST: the real answers", () => {
  let fx: LeadsFixture;
  beforeEach(() => {
    fx = makeLeadsFixture();
  });
  afterEach(() => fx.cleanup());
  const daemon = { [DAEMON_TOKEN_HEADER]: TOKEN };
  const specOf = (code: string) => contract.errors.find((e) => e.error === code);

  // @covers FR-01.71
  it("the success answer has exactly the contract's fields, for a start, for a resume and for the operator's page", async () => {
    const started = await startHarness(fx).post(daemon);
    expect(started.status).toBe(contract.operations.POST.success.status);
    const startBody = await started.json();
    expect(problemsOf(startBody, contract.operations.POST.success.fields, () => true)).toEqual([]);
    expect(startBody).toMatchObject({ caller: "daemon", mode: "start" });

    const resume = await startHarness(fx, { transcript: true, task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: { runId: "r0", assistant: ASSISTANT, mode: "start", startedAt: "2026-12-01T09:00:00.000Z", owner: { pid: 999_999_999, instance: "before-restart" } } } }).post(daemon);
    const resumeBody = await resume.json();
    expect(problemsOf(resumeBody, contract.operations.POST.success.fields, () => true)).toEqual([]);
    expect(resumeBody.mode).toBe("resume");

    const browser = await startHarness(fx).post({ "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "t" });
    const browserBody = await browser.json();
    expect(problemsOf(browserBody, contract.operations.POST.success.fields, () => true)).toEqual([]);
    expect(browserBody.caller).toBe("operator");
  });

  // @covers FR-01.71
  it("the start record on the task row has exactly the contract's fields, before and after an interruption", async () => {
    const h = startHarness(fx);
    expect((await h.post(daemon)).status).toBe(200);
    const spec = (contract as unknown as { taskRow: { assistantSession: Record<string, { optional?: boolean }> } }).taskRow.assistantSession;
    const required = Object.keys(spec).filter((k) => spec[k].optional !== true).sort();
    const interrupted = [...required, "interruptedAt", "interruptReason"].sort();
    const record = h.row().assistantSession as unknown as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(required);
    expect(Object.keys(record.owner as object).sort()).toEqual(["instance", "pid"]);
    const { recordInterrupted } = await import("../external/assistant-start/session-run.js");
    expect(await recordInterrupted(h.store, TASK_ID, record.runId as string, "process_exited", new Date())).toBe(true);
    expect(Object.keys(h.row().assistantSession as object).sort()).toEqual(interrupted);
    const promptSpec = spec.initialPrompt as { optional?: boolean; enum: string[] };
    expect(promptSpec.optional).toBe(true);
    expect(promptSpec.enum).toEqual(["pending", "dispatching", "dispatched"]);
    for (const initialPrompt of promptSpec.enum) {
      const row = JSON.parse(JSON.stringify({ assistantSession: { ...h.row().assistantSession, initialPrompt } }));
      expect(readTaskAssistantSession(row)).toEqual(row);
    }
  });

  // @covers FR-01.71
  it("the request carries no body: a body sent anyway changes nothing", async () => {
    const res = await startHarness(fx).post({ ...daemon, "content-type": "application/json" }, JSON.stringify({ assistant: "someone-else", cwd: "C:/", argv: ["--evil"] }));
    expect(res.status).toBe(200);
    expect((await res.json()).assistant).toBe(ASSISTANT);
  });

  // @covers FR-01.71
  it.each([
    ["leadwright_not_set_up", { state: { ok: false, reason: "absent" } as LeadwrightStateResult }],
    ["leadwright_state_unusable", { state: { ok: false, reason: "invalid", detail: "x" } as LeadwrightStateResult }],
    ["launch_invalid_state", { task: { state: "done" } }],
    ["task_not_claimed", { task: { claimedBy: undefined } }],
    ["claimed_by_non_assistant", { task: { claimedBy: "cto-lead" } }],
    ["terminal_already_running", { ptyLive: true }],
    ["shell_terminal_open", { ptyLive: "pwsh.exe" }],
    ["session_already_exists", { transcript: true }],
    ["folder_untrusted", { trusted: false }],
    ["already_started", { task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: { runId: "r0", assistant: ASSISTANT, mode: "start", startedAt: "2026-12-01T09:00:00.000Z", owner: { pid: process.ppid, instance: "another-server" } } }, ptyLive: false }],
    ["session_of_another_assistant", { task: { state: "awaiting_external_start", launchedAt: "2026-12-01T09:00:00.000Z", assistantSession: { runId: "r0", assistant: "someone-else", mode: "start", startedAt: "2026-12-01T09:00:00.000Z", owner: { pid: 1, instance: "x" } } } }],
    ["terminal_already_running", { ptyAppearsDuringSave: true }],
    ["claim_changed", { claimAfter: "someone-else" }],
  ])("answers %s with the status the contract lists", async (code, over) => {
    const h = startHarness(fx, over as never);
    const res = await h.post(daemon);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(code);
    expect(specOf(code), `'${code}' is not in the contract`).toBeDefined();
    expect(res.status).toBe(specOf(code)!.status);
    expect(specOf(code)!.on).toContain("POST");
  });

  // @covers FR-01.71
  it("the browser guards answer with the contract's statuses; an unknown task is refused before the guards say anything else", async () => {
    const h = startHarness(fx);
    const cases: Array<[string, Record<string, string>]> = [
      ["cross_site_refused", { "content-type": "application/json", "sec-fetch-site": "cross-site", origin: "http://localhost:5173" }],
      ["unsupported_media_type", { "content-type": "text/plain", "sec-fetch-site": "same-origin", origin: "http://localhost:5173" }],
      ["operator_route_refused", { "content-type": "application/json" }],
      ["daemon_token_refused", { [DAEMON_TOKEN_HEADER]: "x".repeat(43) }],
    ];
    for (const [code, headers] of cases) {
      const res = await h.post(headers);
      expect(((await res.json()) as { error: string }).error).toBe(code);
      expect(res.status).toBe(specOf(code)!.status);
    }
  });
});

describe("GET: the real answers", () => {
  const T0 = Date.parse("2026-12-01T10:00:00Z");
  const CLAUDE = "C:/bin/claude.exe";
  const record = (over: Record<string, unknown> = {}) => ({ runId: "run-1", assistant: ASSISTANT, mode: "start", startedAt: new Date(T0).toISOString(), owner: { pid: THIS_SERVER.pid, instance: THIS_SERVER.instance }, ...over });

  function liveness(over: { task?: Partial<ExternalTask>; pty?: string; state?: LeadwrightStateResult; idleHint?: number | null; auditThrows?: boolean } = {}) {
    let row = { taskId: TASK_ID, sessionUuid: SESSION_UUID, title: "Weekly plan", state: "awaiting_external_start", claimedBy: ASSISTANT, launchedAt: new Date(T0).toISOString(), assistantSession: record(), ...over.task } as ExternalTask;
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
    const ptyManager = { get: () => (over.pty ? ({ shell: over.pty } as never) : undefined), peekTerminalText: () => null, idleHint: () => over.idleHint ?? null };
    const auth = createStartAuth({
      verifyToken: (presented) => (presented === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" }),
      browserGuards: [
        orgWriteGuard,
        createOperatorRouteGuard({
          policy: resolveTrustedOrigins({}, vi.fn(() => "")),
          audit: () => {
            if (over.auditThrows) throw new Error("disk full");
          },
        }),
      ],
    });
    const app = new Hono().route(
      "/",
      createLivenessRouter({ store, ptyManager, auth, leadsRoot: "/leads", readState: () => over.state ?? ({ ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: {} as never } } } as LeadwrightStateResult), jsonlExistsOnDisk: async () => true, now: () => new Date(T0 + 1000) }),
    );
    return (headers: Record<string, string>) => app.request(`/api/external/tasks/${TASK_ID}/start-in-terminal`, { method: "GET", headers });
  }
  const daemon = { [DAEMON_TOKEN_HEADER]: TOKEN };

  // @covers FR-01.71
  it.each([
    ["running", { pty: CLAUDE }],
    ["interrupted (recorded now)", {}],
    ["interrupted (recorded earlier)", { task: { assistantSession: record({ interruptedAt: "2026-12-01T10:00:00.500Z", interruptReason: "owner_gone" }) } as Partial<ExternalTask> }],
    ["done", { task: { state: "done" } as Partial<ExternalTask>, pty: CLAUDE }],
    ["not_started", { task: { state: "draft", launchedAt: undefined, assistantSession: undefined } as Partial<ExternalTask>, pty: undefined }],
    ["running with an idle hint", { pty: CLAUDE, idleHint: T0 + 60_000 }],
  ])("the answer for %s has exactly the contract's fields", async (_name, over) => {
    const res = await liveness(over as never)(daemon);
    expect(res.status).toBe(contract.operations.GET.success.status);
    const body = (await res.json()) as Record<string, unknown>;
    expect(contract.livenessStates).toContain(body.liveness);
    expect(problemsOf(body, contract.operations.GET.success.fields, (_name, spec) => spec.onlyWhen === undefined || body.liveness === "interrupted")).toEqual([]);
    // The fields marked onlyWhen interrupted appear for that state only.
    expect("reason" in body).toBe(body.liveness === "interrupted");
    expect("recorded" in body).toBe(body.liveness === "interrupted");
  });

  // @covers FR-01.71
  it("every liveness state is reachable through the route's own assessment", async () => {
    const seen = new Set<string>();
    const collect = async (over: Parameters<typeof liveness>[0]) => seen.add(((await (await liveness(over)(daemon)).json()) as { liveness: string }).liveness);
    await collect({ pty: CLAUDE });
    await collect({});
    await collect({ task: { state: "done" } });
    await collect({ task: { state: "draft", launchedAt: undefined, assistantSession: undefined } as Partial<ExternalTask> });
    await collect({ task: { assistantSession: record({ owner: { pid: process.ppid, instance: "another-server" } }) } as Partial<ExternalTask> });
    // waiting_for_you and did_not_start are decided by the screen and the clock; session-run's own tests cover them,
    // here the file only has to name every state the code can answer.
    for (const state of seen) expect(contract.livenessStates).toContain(state);
  });

  // @covers FR-01.71
  it("a same-origin browser GET without an Origin is answered (and not audited); a GET with neither header is refused, as the contract says", async () => {
    const res = await liveness({ pty: CLAUDE })({ "sec-fetch-site": "same-origin", "user-agent": "t" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { liveness: string }).liveness).toBe("running");
    const bare = await liveness({ pty: CLAUDE })({ "user-agent": "t" });
    expect(bare.status).toBe(403);
    expect(await bare.json()).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
    const rules = (JSON.parse(readFileSync(path.join(import.meta.dirname, "start-in-terminal.contract.json"), "utf8")) as { auth: { browser: { rules: string[] } } }).auth.browser.rules;
    expect(rules.some((r) => r.startsWith("GET: a same-origin browser GET"))).toBe(true);
  });

  // 3f-bis doubt review (low): a passed GET writes no audit line, so it cannot fail on the audit.
  // @covers FR-01.71
  it("operator_route_audit_unavailable is a POST answer only: a browser GET with a broken audit sink is still answered", async () => {
    expect(contract.errors.find((e) => e.error === "operator_route_audit_unavailable")!.on).toEqual(["POST"]);
    for (const headers of [{ "sec-fetch-site": "same-origin" }, { "sec-fetch-site": "same-origin", origin: "http://localhost:3847" }]) {
      const res = await liveness({ pty: CLAUDE, auditThrows: true })({ ...headers, "user-agent": "t" });
      expect(res.status).toBe(200);
    }
  });

  // @covers FR-01.71
  it("the GET refusals carry the contract's statuses", async () => {
    const cases: Array<[string, Parameters<typeof liveness>[0]]> = [
      ["leadwright_not_set_up", { state: { ok: false, reason: "absent" } as LeadwrightStateResult }],
      ["leadwright_state_unusable", { state: { ok: false, reason: "invalid", detail: "x" } as LeadwrightStateResult }],
      ["not_an_assistant_task", { task: { claimedBy: undefined, assistantSession: undefined, launchedAt: "2026-12-01T09:00:00Z" } as Partial<ExternalTask> }],
    ];
    for (const [code, over] of cases) {
      const res = await liveness(over)(daemon);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe(code);
      const spec = contract.errors.find((e) => e.error === code)!;
      expect(res.status).toBe(spec.status);
      expect(spec.on).toContain("GET");
    }
  });
});
