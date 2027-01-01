/*
 * org-assistant-wizard.test.ts — the new-assistant wizard's routes
 * (assistant-sessions WU 9A, AS-13): every Leadwright call goes through the
 * CLI client (faked here; nothing is spawned and no real leads folder is
 * touched), the two operator calls sit behind the operator-route guard, a
 * broken leadwright.json is never treated as absent, and the record the
 * wizard sends reaches `state create` unchanged.
 */
import { describe, expect, it } from "vitest";
import type { LeadwrightCliOutcome } from "../core/leadwright-cli-client.js";
import { ABSENT, BROKEN, ok, setup, post, SAME_ORIGIN } from "./org-assistant-wizard.fixtures.js";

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

describe("assistant model preferences", () => {
  it("projects verified price IDs from the paired command contract", async () => {
    const { app, checkContract } = setup();
    checkContract.mockResolvedValueOnce(ok({ assistantModelsVersion: 1, pricedModels: ["claude-sonnet-5-6"] }));
    const result = await app.request("/api/org/assistants/model-catalogue");
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ pricedModels: ["claude-sonnet-5-6"], models: expect.arrayContaining(["claude-sonnet-5-6"]) });
  });
  it("refuses old contract and invalid price data", async () => {
    const { app, checkContract } = setup();
    for (const contract of [{}, { assistantModelsVersion: 1, pricedModels: ["invalid"] }]) {
      checkContract.mockResolvedValueOnce(ok(contract));
      expect((await app.request("/api/org/assistants/model-catalogue")).status).toBe(503);
    }
  });
  it("reads only effective model values for the requested assistant", async () => {
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce(ok({ chat: { legacy: false, assistantModel: "claude-sonnet-5-6", learningModel: "claude-haiku-5-5", assessmentModel: null, extra: "hidden" } }));
    const result = await app.request("/api/org/assistants/model-options?for=planner", { headers: SAME_ORIGIN });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ legacy: false, assistantModel: "claude-sonnet-5-6", learningModel: "claude-haiku-5-5", assessmentModel: null });
    expect(runOperatorCli.mock.calls[0][1]).toEqual(["assistant", "chat"]);
    expect(runOperatorCli.mock.calls[0][2]).toMatchObject({ input: { chat: { action: "modelOptions", assistantId: "planner" } } });
  });
});
