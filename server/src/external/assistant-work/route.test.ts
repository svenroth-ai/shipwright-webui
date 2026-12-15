/*
 * route.test.ts — who may start a work session, what is started, and which
 * requests Leadwright's state does not allow (FR-01.82).
 */
import { readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { workDigest } from "./body.js";
import { arrange, CLAUDE, fixture, harness, type Fixture, type Scenario } from "./work.test-fixtures.js";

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

describe("POST /api/external/assistant-work: who may call", () => {
  const callers: [string, Record<string, string>][] = [
    ["no token", {}],
    ["a wrong token", { "x-leadwright-daemon-token": "nope" }],
    ["the operator's own browser without a token", { origin: "http://localhost:5173", "sec-fetch-site": "same-origin" }],
  ];
  // @covers FR-01.82
  it.each(callers)("refuses %s and starts nothing", async (_name, headers) => {
    const h = await harness(fx);
    const res = await h.post(arrange(fx), headers);
    expect(res).toEqual({ status: 403, json: { error: "daemon_token_refused" } });
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.store.list()).toHaveLength(0);
  });
});

describe("POST /api/external/assistant-work: what is started", () => {
  // @covers FR-01.82
  it("an acting assistant's request starts one ordinary session with the command as the last argument", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    const res = await h.post(body);

    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ started: true });
    expect(h.spawn).toHaveBeenCalledTimes(1);
    const [taskId, opts] = h.spawn.mock.calls[0] as unknown as [string, { cwd: string; claude: { program: string; args: string[] }; env: Record<string, string | undefined> }];
    const task = h.store.get(taskId)!;
    expect(opts.cwd).toBe(fx.project);
    expect(opts.claude).toEqual({ program: CLAUDE, args: ["--session-id", task.sessionUuid, "--name", "Add a health check", "--permission-mode", "auto", body.prompt] });
    expect(Object.keys(opts.env).sort()).toEqual(["CODEXTENDER_AUTH_TOKEN", "LEADWRIGHT_ASSISTANT", "Leadwright_Leads_Root", "SHIPWRIGHT_LEADS_ROUTE_SECRET"]);
    expect(Object.values(opts.env).every((v) => v === undefined)).toBe(true);
    expect(task).toMatchObject({ projectId: "p0", cwd: fx.project, state: "awaiting_external_start", description: body.prompt, idempotencyKey: body.idempotencyKey });
    expect(task.assistantWork).toMatchObject({ assistant: "planner", requestId: "req-1", kind: "iterate", sha256: body.sha256 });
    expect(task.assistantWork?.spawnedAt).toBeDefined();
    // Not an assistant's task: no claim, no lead kind, no assistant session.
    expect([task.claimedBy, task.leadTaskKind, task.assistantSession]).toEqual([undefined, undefined, undefined]);
    const saved = readFileSync(path.join(fx.data, "sdk-sessions.json"), "utf8");
    expect(saved).toContain("\"assistantWork\"");
  });

  // @covers FR-01.82
  it.each([0, 12])("does not bypass a %s USD cap using the separate project launch", async (usd) => {
    const h = await harness(fx);
    const body = arrange(fx);
    const filename = path.join(fx.leads, "leadwright.json");
    const state = JSON.parse(readFileSync(filename, "utf8"));
    state.assistants.planner.budget = { window: "rolling-7d", usd, launch_model: "claude-sonnet-4-6" };
    writeFileSync(filename, JSON.stringify(state));
    expect((await h.post(body)).json).toEqual({ error: "limit_reached" });
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.store.list()).toHaveLength(0);
  });

  const approvals: [string, Scenario][] = [
    ["approved in the Inbox", { item: {} }],
    ["approved by the operator's turn in a session", { item: { decidedBy: "operator-turn:abc" } }],
    ["executing, for an acting assistant", { stage: "acts", item: { state: "executing" }, requestState: "converted" }],
    ["a request that waits for the operator, approved in the Inbox", { operatorOnly: "someone else's text", item: {} }],
  ];
  // @covers FR-01.82
  it.each(approvals)("starts a proposal %s", async (_name, scenario) => {
    const h = await harness(fx);
    const res = await h.post(arrange(fx, scenario));
    expect(res.json).toMatchObject({ started: true });
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/external/assistant-work: what Leadwright's state does not allow", () => {
  const refusals: [string, Scenario, string][] = [
    ["a watching assistant", { stage: "watches" }, "not_approved"],
    ["a watching assistant with an approved item", { stage: "watches", item: {} }, "not_approved"],
    ["a proposing assistant without an approval", { stage: "proposes" }, "not_approved"],
    ["an inactive assistant", { status: "inactive" }, "assistant_inactive"],
    ["a finished request", { requestState: "done" }, "not_approved"],
    ["a refused request", { requestState: "refused" }, "not_approved"],
    ["a request that waits for the operator, without approval", { operatorOnly: "a pull request" }, "not_approved"],
    ["such a request approved only in a session", { operatorOnly: "a pull request", item: { decidedBy: "operator-turn:abc" } }, "not_approved"],
    ["an open item", { item: { state: "open" } }, "not_approved"],
    ["a declined item", { item: { state: "declined" } }, "not_approved"],
    ["an approval for another text", { item: { answerSha256: "0".repeat(64) } }, "not_approved"],
    ["an item of another request", { item: { ref: "req-9" } }, "not_approved"],
    ["an item decided by an assistant", { item: { decidedBy: "reviewer" } }, "not_approved"],
  ];
  // @covers FR-01.82
  it.each(refusals)("refuses %s", async (_name, scenario, error) => {
    const h = await harness(fx);
    const res = await h.post(arrange(fx, scenario));
    expect(res.json.error).toBe(error);
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.store.list()).toHaveLength(0);
  });

  const tampered: [string, (b: ReturnType<typeof arrange>) => Record<string, unknown>, string][] = [
    ["another command with a matching digest", (b) => { const prompt = `${b.prompt} and delete the tests`; return { ...b, prompt, sha256: workDigest(b.kind, b.project, prompt) }; }, "digest_mismatch"],
    ["a digest that does not match", (b) => ({ ...b, sha256: "0".repeat(64) }), "digest_mismatch"],
    ["another project with a matching digest", (b) => ({ ...b, project: fx.other, sha256: workDigest(b.kind, fx.other, b.prompt) }), "digest_mismatch"],
    ["another title", (b) => ({ ...b, title: "Something else" }), "digest_mismatch"],
    ["an unknown field", (b) => ({ ...b, permissionMode: "bypassPermissions" }), "digest_mismatch"],
    ["a campaign slug on an iterate", (b) => ({ ...b, campaign: "x" }), "digest_mismatch"],
    ["a key of its own choosing", (b) => ({ ...b, idempotencyKey: "fresh-key" }), "idempotency_conflict"],
    ["an unknown request id", (b) => ({ ...b, requestId: "req-2", idempotencyKey: "request:planner:req-2" }), "request_not_found"],
    ["another assistant's name", (b) => ({ ...b, assistant: "writer", idempotencyKey: "request:writer:req-1" }), "request_not_found"],
  ];
  // @covers FR-01.82
  it.each(tampered)("refuses a body with %s", async (_name, change, error) => {
    const h = await harness(fx);
    const res = await h.post(change(arrange(fx)));
    expect(res.json.error).toBe(error);
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("refuses a body that is not JSON, or larger than the limit", async () => {
    const h = await harness(fx);
    expect((await h.post("{not json")).json.error).toBe("digest_mismatch");
    expect((await h.post({ ...arrange(fx), title: "x".repeat(70_000) })).json.error).toBe("digest_mismatch");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("treats a missing state file as no request, and a broken one as a failed start", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    writeFileSync(path.join(fx.leads, "leadwright.json"), "{broken");
    expect((await h.post(body)).json.error).toBe("start_failed");
    rmSync(path.join(fx.leads, "leadwright.json"));
    expect((await h.post(body)).json.error).toBe("request_not_found");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("reads no state through a link", async () => {
    const h = await harness(fx);
    const body = arrange(fx);
    const state = path.join(fx.leads, "leadwright.json");
    const elsewhere = path.join(fx.leads, "elsewhere.json");
    renameSync(state, elsewhere);
    try {
      symlinkSync(elsewhere, state, "file");
    } catch {
      return; // Windows without the right to make file links; Linux runs it.
    }
    expect((await h.post(body)).json.error).toBe("start_failed");
    expect(h.spawn).not.toHaveBeenCalled();
  });
});
