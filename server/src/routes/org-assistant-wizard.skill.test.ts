/*
 * org-assistant-wizard.skill.test.ts - skill cases of org-assistant-wizard.test (split out to keep each file under 300 lines; pure move).
 */
import { describe, expect, it, vi } from "vitest";
import { SKILL_CHECK_TIMEOUT_MS } from "./org-assistant-wizard.js";
import { BROKEN, ok, INTENT, setup, post } from "./org-assistant-wizard.fixtures.js";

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
    runOperatorCli.mockResolvedValueOnce(ok({ taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner", snapshotDirectory: "C:/fixtures/private/files", resultPath: "C:/x", task: {} }));
    const res = await app.request("/api/org/assistants/skill-check-task", post({ skill: "content-planner" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner", snapshotDirectory: "C:/fixtures/private/files" });
    expect(runOperatorCli.mock.calls[0][1]).toEqual(["skill", "check-task", "create", "content-planner", "--require-snapshot"]);
    expect(runOperatorCli.mock.calls[0][2]).toMatchObject({ leadsRoot: "C:/leads-test", sdkSessionsPath: "C:/data/sdk-sessions.json",
      requiredCommandUsage: "skill check-task create <assistant|skill> [--control on] [--require-snapshot]" });
  });

  // @covers FR-01.73
  // @covers FR-01.83
  it("does not prepare the legacy model task for an existing shared skill", async () => {
    const state = { ok: true, state: { schemaVersion: 1, assistants: {
      planner: { skill: "writing", status: "active" }, writer: { skill: "writing", status: "inactive" },
    } } } as const;
    const { app, runOperatorCli } = setup({ readState: () => state as never });
    for (const skill of ["planner", "writing"]) {
      const response = await app.request("/api/org/assistants/skill-check-task", post({ skill }));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "shared_skill_model_task_refused" });
    }
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("reports that an older CLI needs an update and never retries with unprotected arguments", async () => { // @covers FR-01.73
    const { app, runOperatorCli } = setup();
    runOperatorCli.mockResolvedValueOnce({ kind: "transport_failed", code: "command_unsupported" });
    const response = await app.request("/api/org/assistants/skill-check-task", post({ skill: "content-planner" }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "skill_snapshot_update_needed" });
    expect(runOperatorCli).toHaveBeenCalledTimes(1);
    expect(runOperatorCli.mock.calls[0][1]).toContain("--require-snapshot");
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
    runOperatorCli.mockResolvedValueOnce(ok({ taskId: "0b3c9a8e-0000-4000-8000-000000000002", skill: "content-planner", assistant: "planner", snapshotDirectory: "C:/fixtures/private/files", resultPath: "C:/x", task: {}, control: true }));
    const res = await app.request("/api/org/assistants/skill-check-task", post({ skill: "planner", control: true }));
    expect(res.status).toBe(200);
    expect(runOperatorCli.mock.calls[0][1]).toEqual(["skill", "check-task", "create", "planner", "--require-snapshot", "--control", "on"]);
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
