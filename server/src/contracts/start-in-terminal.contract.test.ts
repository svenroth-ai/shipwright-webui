/*
 * start-in-terminal.contract.test.ts — the published start contract
 * (server/src/contracts/start-in-terminal.contract.json, WU 4A3) against the
 * route's real behaviour. Leadwright (LW 4B) vendors the file and generates
 * its client stub from it, so a route that changes without the file breaks a
 * consumer silently. This test fails when:
 *   - the route path, the daemon header or the liveness states in code differ
 *     from the file;
 *   - a real success answer (POST and GET) has a field the file does not list,
 *     lacks one it lists, or carries a value of another type or outside its enum;
 *   - the route answers a refusal with another status than the file says, or a
 *     refusal code the file does not list (source scan of every file that
 *     writes one), or the file lists a code no source writes any more.
 * The route runs with fakes (no process, no real home), as start-route.test.ts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DAEMON_TOKEN_HEADER } from "../core/leadwright-daemon-token.js";
import type { LeadwrightStateResult } from "../core/leadwright-state-reader.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { ASSISTANT, SESSION_UUID, TASK_ID, makeLeadsFixture, type LeadsFixture } from "../external/assistant-start/assistant-start.test-fixtures.js";
import { createLivenessRouter } from "../external/assistant-start/liveness-route.js";
import { LIVENESS_STATES, THIS_SERVER } from "../external/assistant-start/session-run.js";
import { createStartAuth } from "../external/assistant-start/start-auth.js";
import { START_ROUTE } from "../external/assistant-start/start-route.js";
import { TOKEN, harness as startHarness } from "../external/assistant-start/start-route.test-fixtures.js";
import { createOperatorRouteGuard } from "../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../routes/org-write-guard.js";

const SRC = path.join(import.meta.dirname, "..");
const contract = JSON.parse(readFileSync(path.join(import.meta.dirname, "start-in-terminal.contract.json"), "utf8")) as Contract;

interface FieldSpec {
  type: string;
  const?: unknown;
  enum?: string[];
  onlyWhen?: string;
}
interface ErrorSpec {
  error: string;
  status: number;
  on: string[];
  source: string;
}
interface Contract {
  contractVersion: number;
  route: { path: string; methods: string[] };
  auth: { daemon: { header: string } };
  operations: { POST: { success: { status: number; fields: Record<string, FieldSpec> } }; GET: { success: { status: number; fields: Record<string, FieldSpec> } } };
  livenessStates: string[];
  interruptReasons: string[];
  operatorRouteRefusalReasons: string[];
  operatorRouteRefusalReasonsNotAnsweredHere: Record<string, string>;
  errors: ErrorSpec[];
}

/** Checks one JSON answer against a contract field table; returns the problems (empty = it matches). */
function problemsOf(body: Record<string, unknown>, fields: Record<string, FieldSpec>, present: (name: string, spec: FieldSpec) => boolean): string[] {
  const problems: string[] = [];
  for (const [name, spec] of Object.entries(fields)) {
    const required = present(name, spec);
    if (!(name in body)) {
      if (required) problems.push(`missing field '${name}'`);
      continue;
    }
    const value = body[name];
    const types = spec.type.split("|");
    const actual = value === null ? "null" : typeof value;
    if (!types.includes(actual)) problems.push(`field '${name}' is ${actual}, the contract says ${spec.type}`);
    if ("const" in spec && value !== spec.const) problems.push(`field '${name}' is ${JSON.stringify(value)}, the contract says ${JSON.stringify(spec.const)}`);
    if (spec.enum !== undefined && value !== null && !spec.enum.includes(value as string)) problems.push(`field '${name}' value '${String(value)}' is not in the contract's list`);
  }
  for (const name of Object.keys(body)) if (!(name in fields)) problems.push(`field '${name}' is not in the contract`);
  return problems;
}

describe("the contract file and the code agree on the constants", () => {
  // @covers FR-01.71
  it("route path, methods, daemon header and the liveness and refusal vocabularies", () => {
    expect(contract.contractVersion).toBeGreaterThanOrEqual(1);
    expect(contract.route.path).toBe(START_ROUTE);
    expect(contract.route.methods).toEqual(["POST", "GET"]);
    expect(contract.auth.daemon.header).toBe(DAEMON_TOKEN_HEADER);
    expect(contract.livenessStates).toEqual([...LIVENESS_STATES]);
    expect(contract.operations.GET.success.fields.liveness.enum).toEqual([...LIVENESS_STATES]);
    const interruptReasons = /type AssistantInterruptReason =([^;]*);/.exec(readFileSync(path.join(SRC, "core", "task-assistant-session.ts"), "utf8"))?.[1] ?? "";
    expect([...interruptReasons.matchAll(/"([a-z_]+)"/g)].map((m) => m[1])).toEqual(contract.interruptReasons);
    const refusals = /type OperatorRouteRefusal =([^;]*);/.exec(readFileSync(path.join(SRC, "lib", "operator-route-guard.ts"), "utf8"))?.[1] ?? "";
    expect([...refusals.matchAll(/"([a-z_]+)"/g)].map((m) => m[1])).toEqual(contract.operatorRouteRefusalReasons);
  });
});

describe("the refusal codes", () => {
  const FILES: Record<string, string> = {
    "start-route": "external/assistant-start/start-route.ts",
    "liveness-route": "external/assistant-start/liveness-route.ts",
    "start-auth": "external/assistant-start/start-auth.ts",
    "session-run": "external/assistant-start/session-run.ts",
    "org-write-guard": "routes/org-write-guard.ts",
    "operator-route-guard": "lib/operator-route-guard.ts",
    "leadwright-cli-http": "core/leadwright-cli-http.ts",
  };
  /** Codes the source files write that these routes never answer (the operator CLI's own mapping; a server log line). */
  // operator_route_unavailable: refuseWithoutFetchMetadata (trust set only) when no guard ran; the start routes never call it.
  const NOT_ANSWERED_BY_THESE_ROUTES = new Set(["operator_secret_unavailable", "operator_route_audit_failed", "operator_route_unavailable"]);

  const codesIn = (file: string): Set<string> => {
    const text = readFileSync(path.join(SRC, file), "utf8");
    const out = new Set<string>();
    for (const m of text.matchAll(/error: ((?:"[a-z_]+"(?:\s*\|\s*)?)+)/g)) for (const c of m[1].matchAll(/"([a-z_]+)"/g)) out.add(c[1]);
    return out;
  };

  // @covers FR-01.71
  it("every code a source file writes is in the contract, and every code in the contract is written by the source it names", () => {
    const listed = new Map(contract.errors.map((e) => [e.error, e]));
    expect(listed.size).toBe(contract.errors.length); // no duplicates
    for (const file of Object.values(FILES)) {
      for (const code of codesIn(file)) {
        if (NOT_ANSWERED_BY_THESE_ROUTES.has(code)) continue;
        expect(listed.has(code), `'${code}' (written in ${file}) is missing from the contract`).toBe(true);
      }
    }
    for (const spec of contract.errors) {
      const file = FILES[spec.source];
      expect(file, `unknown source '${spec.source}' for '${spec.error}'`).toBeDefined();
      expect(codesIn(file).has(spec.error), `'${spec.error}' is no longer written in ${file}`).toBe(true);
      expect(spec.on.every((m) => ["POST", "GET"].includes(m))).toBe(true);
    }
  });

  // 3f-bis doubt review (low): sec_fetch_site_missing is in the guard's vocabulary but only the trust route answers it.
  // @covers FR-01.71
  it("sec_fetch_site_missing is marked as answered only by the trust route, and only org-approvals.ts calls refuseWithoutFetchMetadata", () => {
    const notHere = contract.operatorRouteRefusalReasonsNotAnsweredHere;
    expect(Object.keys(notHere)).toEqual(["sec_fetch_site_missing"]);
    expect(contract.operatorRouteRefusalReasons).toContain("sec_fetch_site_missing");
    expect(notHere.sec_fetch_site_missing).toMatch(/only by the trust route/);
    for (const file of ["external/assistant-start/start-route.ts", "external/assistant-start/liveness-route.ts", "external/assistant-start/start-auth.ts", "external/assistant-start/wiring.ts"]) {
      expect(readFileSync(path.join(SRC, file), "utf8"), file).not.toMatch(/refuseWithoutFetchMetadata/);
    }
    const approvals = readFileSync(path.join(SRC, "routes", "org-approvals.ts"), "utf8");
    expect(approvals.match(/refuseWithoutFetchMetadata\(c\)/g)).toHaveLength(1);
    expect(approvals).toMatch(/app\.post\("\/api\/org\/leads\/:leadId\/trust"/);
  });
});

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
    const all = Object.keys(spec).sort();
    const record = h.row().assistantSession as unknown as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(required);
    expect(Object.keys(record.owner as object).sort()).toEqual(["instance", "pid"]);
    const { recordInterrupted } = await import("../external/assistant-start/session-run.js");
    expect(await recordInterrupted(h.store, TASK_ID, record.runId as string, "process_exited", new Date())).toBe(true);
    expect(Object.keys(h.row().assistantSession as object).sort()).toEqual(all);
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
