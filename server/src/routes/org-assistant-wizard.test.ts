/*
 * org-assistant-wizard.test.ts — the new-assistant wizard's routes
 * (assistant-sessions WU 9A, AS-13): every Leadwright call goes through the
 * CLI client (faked here; nothing is spawned and no real leads folder is
 * touched), the two operator calls sit behind the operator-route guard, a
 * broken leadwright.json is never treated as absent, and the record the
 * wizard sends reaches `state create` unchanged.
 */
import { describe, expect, it, vi } from "vitest";

import type { LeadwrightCliOutcome, LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import type { LeadwrightStateResult } from "../core/leadwright-state-reader.js";
import { createOperatorRouteGuard } from "../lib/operator-route-guard.js";
import { WIZARD_CLIENT_HEADER, createAssistantWizardRouter, SKILL_CHECK_TIMEOUT_MS, type AssistantWizardRouteDeps } from "./org-assistant-wizard.js";

const ORIGIN = "http://localhost:5173";
const SAME_ORIGIN = { origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const PRESENT: LeadwrightStateResult = { ok: true, state: { schemaVersion: 1, assistants: {} } } as unknown as LeadwrightStateResult;
const ABSENT: LeadwrightStateResult = { ok: false, reason: "absent" };
const BROKEN: LeadwrightStateResult = { ok: false, reason: "invalid", detail: "/assistants/x: is required" };

const ok = (reply: Record<string, unknown>): LeadwrightCliOutcome => ({ kind: "ok", reply: { contractVersion: 2, ok: true, command: null, ...reply } as LeadwrightCliReply });

const INTENT = {
  purpose: "Plans our content every week from the topics we already have.",
  capabilities: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `CAP-${n}`, name: `Cap ${n}`, text: `does ${n}`, status: "assumption" })),
  scenarios: [{ id: "SCN-1", text: "Monday 08:00, it plans the week", caps: ["CAP-1"] }],
  non_goals: [{ id: "NG-1", text: "Publish anything", status: "assumption" }, { id: "bogus", text: "dropped" }],
};

function setup(over: Partial<AssistantWizardRouteDeps> = {}) {
  const runCli = vi.fn(async (_root: string | undefined, _args: string[], _opts?: unknown): Promise<LeadwrightCliOutcome> => ok({}));
  const runOperatorCli = vi.fn(async (_root: string | undefined, _args: string[], _opts?: unknown): Promise<LeadwrightCliOutcome> => ok({}));
  const checkContract = vi.fn(async (): Promise<LeadwrightCliOutcome> => ok({ command: "contract" }));
  const policy = { mode: "loopback" as const, isAllowed: (o: string | null) => o === ORIGIN, isOwnOrigin: (o: string) => o === ORIGIN, describe: () => "test" };
  const deps: AssistantWizardRouteDeps = {
    honoHost: "127.0.0.1",
    leadsRoot: "C:/leads-test",
    leadwrightCheckoutRoot: "C:/lw",
    sdkSessionsPath: "C:/data/sdk-sessions.json",
    operatorGuard: createOperatorRouteGuard({ policy: policy as never, audit: () => {} }),
    readState: () => PRESENT,
    runCli: runCli as never,
    runOperatorCli: runOperatorCli as never,
    checkContract: checkContract as never,
    ...over,
  };
  const router = createAssistantWizardRouter(deps);
  const app = {
    request: (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (!headers.has(WIZARD_CLIENT_HEADER)) headers.set(WIZARD_CLIENT_HEADER, "wizard");
      return router.request(url, { ...init, headers });
    },
  };
  return { app, router, runCli, runOperatorCli, checkContract };
}

const post = (body: unknown, headers: Record<string, string> = SAME_ORIGIN) => ({ method: "POST", headers, body: JSON.stringify(body) });

describe("GET /api/org/assistants/create-availability — presence, with the CLI as the only way to the first assistant", () => {
  // @covers FR-01.73
  it("present when leadwright.json reads; the CLI is not asked", async () => {
    const { app, checkContract } = setup();
    expect(await (await app.request("/api/org/assistants/create-availability")).json()).toEqual({ availability: "present", reason: null });
    expect(checkContract).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("absent file + CLI answering contract version 1 is cli_ready (the first create makes the file)", async () => {
    const { app, checkContract } = setup({ readState: () => ABSENT });
    expect(await (await app.request("/api/org/assistants/create-availability")).json()).toEqual({ availability: "cli_ready", reason: null });
    expect(checkContract).toHaveBeenCalledWith("C:/lw", { leadsRoot: "C:/leads-test" });
  });

  // @covers FR-01.73
  it("absent file and no usable CLI stays absent, naming the code (not configured, other contract version)", async () => {
    for (const [outcome, reason] of [
      [{ kind: "not_configured" }, "leadwright_not_configured"],
      [{ kind: "contract_mismatch", expected: 1, actual: 2 }, "leadwright_contract_mismatch"],
    ] as const) {
      const { app } = setup({ readState: () => ABSENT, checkContract: (async () => outcome) as never });
      expect(await (await app.request("/api/org/assistants/create-availability")).json()).toEqual({ availability: "absent", reason });
    }
  });

  // @covers FR-01.73
  it("a broken file is broken, never absent, and the CLI is not asked", async () => {
    const { app, checkContract } = setup({ readState: () => BROKEN });
    expect(await (await app.request("/api/org/assistants/create-availability")).json()).toEqual({ availability: "broken", reason: "leadwright_state_invalid" });
    expect(checkContract).not.toHaveBeenCalled();
  });
});

describe("GET /api/org/assistants/wake-options — the picker from `wake options --new`", () => {
  // @covers FR-01.73
  it("projects each option to the exact wake.event it stores", async () => {
    const { app, runCli } = setup();
    runCli.mockResolvedValueOnce(
      ok({
        options: [
          { event: { type: "output_approved", from: "content-planner" }, label: "Content plan approved — Content planner", source: "content-planner", sourceStatus: "active" },
          { event: { type: "triage_entry" }, label: "A triage entry arrives", source: null },
        ],
      }),
    );
    const res = await app.request("/api/org/assistants/wake-options");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      options: [
        { type: "output_approved", from: "content-planner", label: "Content plan approved — Content planner", sourceStatus: "active" },
        { type: "triage_entry", from: null, label: "A triage entry arrives", sourceStatus: null },
      ],
    });
    expect(runCli.mock.calls[0][1]).toEqual(["wake", "options", "--new"]);
  });

  // @covers FR-01.73
  it("a broken leadwright.json refuses before the CLI runs", async () => {
    const { app, runCli } = setup({ readState: () => BROKEN });
    expect((await app.request("/api/org/assistants/wake-options")).status).toBe(502);
    expect(runCli).not.toHaveBeenCalled();
  });
});

describe("GET /api/org/assistants/skill-check — the synchronous check, no task", () => {
  // @covers FR-01.73
  it("runs `skill check <target>` with the long deadline and projects purpose, CAP/SCN/NG (at most five each) and control", async () => {
    const { app, runCli, runOperatorCli } = setup();
    runCli.mockResolvedValueOnce(ok({ skill: "content-planner", skillDir: "C:/skills/content-planner", durationMs: 812, intent: INTENT, control: { underControl: false, changedSinceControl: false, lines: [], durationMs: 3 } }));
    const res = await app.request(`/api/org/assistants/skill-check?target=${encodeURIComponent("C:\\skills\\content-planner")}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown> & { intent: { capabilities: unknown[]; nonGoals: unknown[] } };
    expect(body.skill).toBe("content-planner");
    expect(body.intent.capabilities).toHaveLength(5);
    expect(body.intent.capabilities[0]).toEqual({ id: "CAP-1", text: "Cap 1: does 1" });
    expect(body.intent.nonGoals).toEqual([{ id: "NG-1", text: "Publish anything" }]);
    expect(body).not.toHaveProperty("skillDir");
    expect(runCli.mock.calls[0][1]).toEqual(["skill", "check", "C:\\skills\\content-planner"]);
    expect(runCli.mock.calls[0][2]).toMatchObject({ timeoutMs: SKILL_CHECK_TIMEOUT_MS });
    // No task is created by the synchronous check.
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("refuses a UNC share and a device path without running anything: Leadwright must never be asked to open a host the operator did not name (WU 14C)", async () => {
    const { app, runCli } = setup();
    for (const target of ["\\\\host\\share\\skill", "//host/share/skill", "\\\\?\\C:\\skills", "\\\\.\\pipe\\x", "//?/C:/skills", "\\??\\UNC\\host\\share", "\\skills\\x"]) {
      expect((await app.request(`/api/org/assistants/skill-check?target=${encodeURIComponent(target)}`)).status, target).toBe(400);
    }
    expect(runCli).not.toHaveBeenCalled();
    // A drive path and a POSIX path still pass.
    runCli.mockResolvedValue(ok({ skill: "x", durationMs: 1, intent: INTENT, control: { underControl: true, changedSinceControl: false } }));
    expect((await app.request(`/api/org/assistants/skill-check?target=${encodeURIComponent("D:/skills/x")}`)).status).toBe(200);
    expect((await app.request(`/api/org/assistants/skill-check?target=${encodeURIComponent("/home/me/skills/x")}`)).status).toBe(200);
  });

  // @covers FR-01.73
  it("refuses a target the CLI could read as an option, or a relative path, without running anything", async () => {
    const { app, runCli } = setup();
    for (const target of ["--stdin", "skills/x", "", "you"]) {
      expect((await app.request(`/api/org/assistants/skill-check?target=${encodeURIComponent(target)}`)).status).toBe(400);
    }
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("a reply without the intent is 502 leadwright_reply_invalid, never an empty check", async () => {
    const { app, runCli } = setup();
    runCli.mockResolvedValueOnce(ok({ skill: "x", durationMs: 1, intent: "none", control: { underControl: true, changedSinceControl: false } }));
    const res = await app.request("/api/org/assistants/skill-check?target=planner");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "leadwright_reply_invalid" });
  });

  // @covers FR-01.73
  it("a skill with no intent written yet (parts left out) shows an empty intent instead of failing the check", async () => {
    const { app, runCli } = setup();
    runCli.mockResolvedValueOnce(ok({ skill: "x", durationMs: 1, intent: {}, control: { underControl: false, changedSinceControl: false } }));
    const res = await app.request("/api/org/assistants/skill-check?target=planner");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { intent: unknown }).intent).toEqual({ purpose: "", capabilities: [], scenarios: [], nonGoals: [] });
  });
});

describe("skill-check task — the intent/upgrade step as a board task", () => {
  // @covers FR-01.73
  it("creates through the operator CLI with the task list, behind the operator-route guard", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner", resultPath: "C:/x", task: {} }));
    const res = await app.request("/api/org/assistants/skill-check-task", post({ skill: "content-planner" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner" });
    expect(runOperatorCli.mock.calls[0][1]).toEqual(["skill", "check-task", "create", "content-planner"]);
    expect(runOperatorCli.mock.calls[0][2]).toEqual({ leadsRoot: "C:/leads-test", sdkSessionsPath: "C:/data/sdk-sessions.json" });
  });

  // @covers FR-01.73
  it("a request the operator-route guard refuses never reaches the CLI", async () => {
    const { app, runOperatorCli } = setup();
    const res = await app.request("/api/org/assistants/skill-check-task", post({ skill: "content-planner" }, { "content-type": "application/json" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "operator_route_refused" });
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("reads the result: pending carries nothing, done carries the intent, what changed and the commit", async () => {
    const { app, runCli } = setup();
    const id = "0b3c9a8e-0000-4000-8000-000000000001";
    runCli.mockResolvedValueOnce(ok({ taskId: id, status: "pending", result: null }));
    expect(await (await app.request(`/api/org/assistants/skill-check-task/${id}`)).json()).toEqual({ taskId: id, status: "pending", intent: null, changed: [], skillCommit: null, resultProblem: false });
    runCli.mockResolvedValueOnce(ok({ taskId: id, status: "done", result: { findings: [], intent: INTENT, changed: ["declared the output"], skillCommit: "abc1234" } }));
    const done = (await (await app.request(`/api/org/assistants/skill-check-task/${id}`)).json()) as Record<string, unknown>;
    expect(done).toMatchObject({ status: "done", changed: ["declared the output"], skillCommit: "abc1234", resultProblem: false });
    expect(runCli.mock.calls[1][1]).toEqual(["skill", "check-task", "result", id]);
    expect((await app.request("/api/org/assistants/skill-check-task/not-a-uuid")).status).toBe(400);
  });
});

describe("WU 9B — the assistant page reuses the wizard's routes", () => {
  // @covers FR-01.71
  it("the control hint's Fix asks for the task with control on, for the assistant named", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ taskId: "0b3c9a8e-0000-4000-8000-000000000002", skill: "content-planner", assistant: "planner", resultPath: "C:/x", task: {}, control: true }));
    const res = await app.request("/api/org/assistants/skill-check-task", post({ skill: "planner", control: true }));
    expect(res.status).toBe(200);
    expect(runOperatorCli.mock.calls[0][1]).toEqual(["skill", "check-task", "create", "planner", "--control", "on"]);
    expect((await app.request("/api/org/assistants/skill-check-task", post({ skill: "planner", control: "on" }))).status).toBe(400);
    expect(runOperatorCli).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("the wake Edit's picker is `wake options <id>`, and only a reply for that assistant is believed", async () => {
    const { app, runCli } = setup();
    runCli.mockResolvedValueOnce(ok({ id: "planner", options: [{ event: { type: "task_done" }, label: "A task is done", source: null }] }));
    const res = await app.request("/api/org/assistants/wake-options?for=planner");
    expect(res.status).toBe(200);
    expect(runCli.mock.calls[0][1]).toEqual(["wake", "options", "planner"]);
    runCli.mockResolvedValueOnce(ok({ id: "someone", options: [] }));
    expect((await app.request("/api/org/assistants/wake-options?for=planner")).status).toBe(502);
    expect((await app.request("/api/org/assistants/wake-options?for=--new")).status).toBe(400);
    expect(runCli).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.71
  it("a readable skill check records the skill in the ledger the skill Edit reads; an unreadable one does not", async () => {
    const record = vi.fn();
    const { app, runCli } = setup({ skillCheckLedger: { record, has: () => false } });
    runCli.mockResolvedValueOnce(ok({ skill: "planner-v2", durationMs: 1, intent: {}, control: { underControl: false, changedSinceControl: false } }));
    expect((await app.request("/api/org/assistants/skill-check?target=planner")).status).toBe(200);
    expect(record).toHaveBeenCalledWith("planner-v2");
    runCli.mockResolvedValueOnce(ok({ skill: "other", durationMs: 1, intent: "none", control: {} }));
    expect((await app.request("/api/org/assistants/skill-check?target=writer")).status).toBe(502);
    expect(record).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/org/assistants — Finish = `state create <id> --stdin` with the operator secret", () => {
  const RECORD = {
    name: "Content publisher",
    skill: "content-publisher",
    reports_to: null,
    stage: "proposes",
    wake: { event: { type: "output_approved", from: "content-planner" } },
    output: { name: "published post" },
    approver: "you",
    readRoots: [],
    writeRoots: [],
    budget: { window: "rolling-7d", usd: null, pause_at: 0.85, hard_stop_at: 0.95 },
    learnings_path: "learnings.md",
    max_concurrent_tasks: 1,
    model: "balanced",
    status: "active",
  };

  // @covers FR-01.73
  it("AS-13: proposes + wake 'Content plan approved — Content planner' reaches the CLI unchanged, approver you", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ id: "publisher", assistant: { ...RECORD, rev: 1 }, workDir: "C:/leads-test/publisher/work", changed: true }));
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: RECORD }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "publisher", name: "Content publisher", stage: "proposes", status: "active" });
    const [, args, opts] = runOperatorCli.mock.calls[0];
    expect(args).toEqual(["state", "create", "publisher"]);
    expect((opts as { input: { record: typeof RECORD } }).input.record).toEqual(RECORD);
    expect((opts as { input: { record: typeof RECORD } }).input.record.wake).toEqual({ event: { type: "output_approved", from: "content-planner" } });
  });

  // @covers FR-01.73
  it("works with leadwright.json absent (the first assistant), refuses on a broken file", async () => {
    const absent = setup({ readState: () => ABSENT });
    absent.runOperatorCli.mockResolvedValueOnce(ok({ id: "publisher", assistant: { ...RECORD, rev: 1 } }));
    expect((await absent.app.request("/api/org/assistants", post({ id: "publisher", record: RECORD }))).status).toBe(200);
    const broken = setup({ readState: () => BROKEN });
    expect((await broken.app.request("/api/org/assistants", post({ id: "publisher", record: RECORD }))).status).toBe(502);
    expect(broken.runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("refuses a field the wizard never sets, or a bad id, before the CLI runs", async () => {
    const { app, runOperatorCli } = setup();
    expect((await app.request("/api/org/assistants", post({ id: "publisher", record: { ...RECORD, trustApprovals: { x: true } } }))).status).toBe(400);
    expect((await app.request("/api/org/assistants", post({ id: "--stdin", record: RECORD }))).status).toBe(400);
    expect((await app.request("/api/org/assistants", post({ id: "publisher", record: [] }))).status).toBe(400);
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("a validation refusal says which field (422 + message); other refusals answer only the code", async () => {
    const { app, runOperatorCli } = setup();
    const refused = (exit: string, code: string, message: string): LeadwrightCliOutcome =>
      ({ kind: "refused", exit, reply: { contractVersion: 2, ok: false, command: "state create", error: { code, message, reason: "skill-not-found" } } }) as never;
    runOperatorCli.mockResolvedValueOnce(refused("validation", "validation", "approver must be you or reports_to"));
    const v = await app.request("/api/org/assistants", post({ id: "publisher", record: RECORD }));
    expect(v.status).toBe(422);
    expect(await v.json()).toEqual({ error: "validation", reason: "skill-not-found", message: "approver must be you or reports_to" });
    runOperatorCli.mockResolvedValueOnce(refused("denied", "denied", "the working folder C:\\x cannot be used"));
    const d = await app.request("/api/org/assistants", post({ id: "publisher", record: RECORD }));
    expect(d.status).toBe(403);
    expect(await d.json()).toEqual({ error: "denied", reason: "skill-not-found" });
  });

  // @covers FR-01.73
  it("a call that may have run says so (502, outcomeUnknown) and carries no stderr", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce({ kind: "transport_failed", code: "no_json_reply", reason: "stderr C:\\secret\\path", outcomeUnknown: true });
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: RECORD }));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "leadwright_transport_failed", outcomeUnknown: true });
    expect(text).not.toContain("secret");
  });
});

describe("plan-review hardening — reads a page on another site can start, bodies, unreadable write replies", () => {
  // @covers FR-01.73
  it("a GET the browser marks cross-site or same-site is refused before any Leadwright process starts", async () => {
    const { app, runCli, checkContract } = setup({ readState: () => ABSENT });
    for (const site of ["cross-site", "same-site"]) {
      for (const url of ["/api/org/assistants/skill-check?target=planner", "/api/org/assistants/wake-options", "/api/org/assistants/create-availability"]) {
        const res = await app.request(url, { headers: { "sec-fetch-site": site } });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "cross_site_read_refused" });
      }
    }
    expect(runCli).not.toHaveBeenCalled();
    expect(checkContract).not.toHaveBeenCalled();
    expect((await app.request("/api/org/assistants/create-availability", { headers: { "sec-fetch-site": "same-origin" } })).status).toBe(200);
  });

  // @covers FR-01.73
  it("a check ended at the deadline keeps its slot until its process is really gone, so the cap bounds live processes (WU 14C)", async () => {
    const { app, runCli } = setup();
    const closers: Array<() => void> = [];
    const killed: LeadwrightCliOutcome = { kind: "transport_failed", code: "not_run", reason: "timed out", outcomeUnknown: true };
    runCli.mockImplementation(async (_root, _args, opts) => {
      closers.push((opts as { onClosed: () => void }).onClosed);
      return killed;
    });
    expect((await app.request("/api/org/assistants/skill-check?target=planner")).status).toBe(502);
    expect((await app.request("/api/org/assistants/skill-check?target=publisher")).status).toBe(502);
    // Both answers settled, both children still alive: nothing new may start.
    const third = await app.request("/api/org/assistants/skill-check?target=writer");
    expect(third.status).toBe(429);
    expect(runCli).toHaveBeenCalledTimes(2);
    closers[0]();
    runCli.mockResolvedValue(ok({ skill: "x", durationMs: 1, intent: INTENT, control: { underControl: true, changedSinceControl: false } }));
    expect((await app.request("/api/org/assistants/skill-check?target=writer")).status).toBe(200);
  });

  // @covers FR-01.73
  it("a check that ended with its process (a reply, or nothing started) frees its slot at once", async () => {
    const { app, runCli } = setup();
    runCli.mockResolvedValue({ kind: "not_configured" });
    for (const target of ["planner", "publisher", "writer", "editor"]) expect((await app.request(`/api/org/assistants/skill-check?target=${target}`)).status).toBe(503);
    expect(runCli).toHaveBeenCalledTimes(4);
  });

  // @covers FR-01.73
  it("the same skill check runs once while it is running, and a third different target is busy", async () => {
    const { app, runCli } = setup();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const reply = ok({ skill: "x", durationMs: 1, intent: INTENT, control: { underControl: true, changedSinceControl: false } });
    runCli.mockImplementation(async () => {
      await gate;
      return reply;
    });
    const a1 = app.request("/api/org/assistants/skill-check?target=planner");
    const a2 = app.request("/api/org/assistants/skill-check?target=planner");
    const b = app.request("/api/org/assistants/skill-check?target=publisher");
    await new Promise((r) => setTimeout(r, 0));
    const c = await app.request("/api/org/assistants/skill-check?target=writer");
    expect(c.status).toBe(429);
    expect(await c.json()).toEqual({ error: "busy" });
    release();
    expect((await a1).status).toBe(200);
    expect((await a2).status).toBe(200);
    expect((await b).status).toBe(200);
    expect(runCli).toHaveBeenCalledTimes(2);
    expect((await app.request("/api/org/assistants/skill-check?target=writer")).status).toBe(200);
  });

  // @covers FR-01.73
  it("a create Leadwright answered ok to, with a reply this server cannot read, says the outcome is unknown", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ id: "publisher" }));
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "Publisher" } }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
  });

  // @covers FR-01.73
  it("a POST body over 64 KB is refused before it is parsed or the CLI runs; a task result read honours a broken state file", async () => {
    const { app, runOperatorCli, runCli } = setup({ readState: () => BROKEN });
    const big = JSON.stringify({ id: "publisher", record: { name: "x".repeat(70 * 1024) } });
    const res = await app.request("/api/org/assistants", { method: "POST", headers: { ...SAME_ORIGIN, "content-length": String(big.length) }, body: big });
    expect(res.status).toBe(413);
    expect(runOperatorCli).not.toHaveBeenCalled();
    expect((await app.request("/api/org/assistants/skill-check-task/0b3c9a8e-0000-4000-8000-000000000001")).status).toBe(502);
    expect(runCli).not.toHaveBeenCalled();
  });
});

describe("code-review hardening — client header, refused writes keep their outcome", () => {
  // @covers FR-01.73
  it("a GET without the wizard client's header starts nothing (plain-http origins send no Sec-Fetch-Site)", async () => {
    const { router, runCli } = setup();
    const res = await router.request("/api/org/assistants/skill-check?target=planner");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "client_header_required" });
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("a HEAD (answered by the GET handlers) gets the same checks: no header or cross-site starts nothing", async () => {
    const { router, runCli, checkContract } = setup({ readState: () => ABSENT });
    for (const url of ["/api/org/assistants/skill-check?target=planner", "/api/org/assistants/create-availability"]) {
      expect((await router.request(url, { method: "HEAD" })).status).toBe(403);
      expect((await router.request(url, { method: "HEAD", headers: { "sec-fetch-site": "cross-site", [WIZARD_CLIENT_HEADER]: "wizard" } })).status).toBe(403);
    }
    expect(runCli).not.toHaveBeenCalled();
    expect(checkContract).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("a create Leadwright refused with exit failed and no `applied` says the outcome is unknown, never its message", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce({ kind: "refused", exit: "failed", reply: { contractVersion: 2, ok: false, command: "state create", error: { code: "failed", message: "C:\\x broke" } } } as never);
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "P" } }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toMatchObject({ error: "leadwright_failed", applied: null, outcomeUnknown: true });
    expect(body).not.toHaveProperty("message");
    runOperatorCli.mockResolvedValueOnce({ kind: "refused", exit: "busy", reply: { contractVersion: 2, ok: false, command: "state create", error: { code: "busy", message: "locked" } } } as never);
    expect(await (await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "P" } }))).json()).toEqual({ error: "busy", retryable: true });
  });
});

describe("doubt-review hardening — writes whose outcome is not a clean refusal", () => {
  // @covers FR-01.73
  it("a contract mismatch in a write's own reply is outcome unknown, and the CLI's `actual` never reaches the browser", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce({ kind: "contract_mismatch", expected: 1, actual: { path: "C:/secret/dir" } } as never);
    const res = await app.request("/api/org/assistants", post({ id: "publisher", record: { name: "P" } }));
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "leadwright_contract_mismatch", outcomeUnknown: true });
    expect(text).not.toContain("secret");
  });
});
