/*
 * org-assistant.test.ts — the assistant page's reads (assistant-sessions
 * WU 14B, AS-9): the page view from Leadwright's state file, and the two
 * CLI reads (`skill show`, `skill control-status`) through WU B2's client
 * with a scripted spawn. Every test writes into its own temp leadsRoot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { createOrgApiRouter } from "../org.js";
import { registerAssistantPageRoutes, type AssistantPageRouteDeps } from "../org-assistant.js";
import { runLeadwrightCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, refusal, scriptedSpawn, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { Hono } from "hono";

const ASSISTANTS = {
  planner: makeAssistant("planner", {
    name: "Content planner",
    stage: "proposes",
    readRoots: ["C:/content"],
    budget: { window: "rolling-7d", usd: 20 },
  }),
  writer: makeAssistant("writer", {
    name: "Content writer",
    reports_to: "planner",
    stage: "acts",
    approver: "planner",
    wake: { event: { type: "output_approved", from: "planner" } },
  }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

function output(assistant: string, day: number, status: string, extra: Record<string, unknown> = {}) {
  const base = { rev: 1, assistant, name: "content plan", ref: `plan-${day}.md`, at: `2026-11-${String(day).padStart(2, "0")}T08:00:00Z`, status };
  if (status === "approved") return { ...base, approvedBy: "you", ...extra };
  if (status === "rejected") return { ...base, reason: "too much video", ...extra };
  return { ...base, ...extra };
}

/** Twelve finished outputs of the planner (days 1..12), plus open ones and another assistant's. */
function twelveFinished(): Record<string, unknown> {
  const outputs: Record<string, unknown> = {};
  for (let day = 1; day <= 12; day++) outputs[`o${day}`] = output("planner", day, day === 7 ? "rejected" : "approved");
  outputs.draft = output("planner", 20, "draft");
  outputs.proposed = output("planner", 21, "proposed");
  outputs.theirs = output("writer", 22, "approved");
  return outputs;
}

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-assistant-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

function write(outputs?: unknown) {
  writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), ...(outputs === undefined ? {} : { outputs }) });
}

function app(extra: Partial<AssistantPageRouteDeps> = {}) {
  const hono = new Hono();
  registerAssistantPageRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, ...extra });
  return hono;
}

/** The real WU B2 client over a scripted spawn. */
function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runCli: typeof runLeadwrightCli = (root, args, options) => runLeadwrightCli(root, args, { ...options, spawn: spawn as never });
  return { runCli, calls, spawn };
}

describe("GET /api/org/leads/:leadId/page — the page view", () => {
  // @covers FR-01.71
  it("returns all twelve finished outputs newest first, without open ones or another assistant's", async () => {
    write(twelveFinished());
    const res = await app().request("/api/org/leads/planner/page");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.finished).toHaveLength(12);
    expect(body.finished.map((o: { id: string }) => o.id)).toEqual(["o12", "o11", "o10", "o9", "o8", "o7", "o6", "o5", "o4", "o3", "o2", "o1"]);
    expect(body.finished[5]).toMatchObject({ id: "o7", status: "rejected", reason: "too much video", ref: "plan-7.md" });
    expect(body.finishedError).toBeNull();
  });

  // @covers FR-01.71
  it("names the settings: stage, wake, approver, reports-to, manages, roots and budget", async () => {
    write();
    const planner = await (await app().request("/api/org/leads/planner/page")).json();
    expect(planner).toMatchObject({
      id: "planner",
      name: "Content planner",
      skill: "planner",
      reportsTo: null,
      manages: [{ id: "writer", name: "Content writer" }],
      stage: "proposes",
      status: "active",
      wake: { schedule: "0 * * * *", event: null, from: null },
      output: "planner output",
      approver: null,
      trustsApprover: false,
      approvedInARow: 0,
      readRoots: ["C:/content"],
      writeRoots: [],
      budgetUsd: 20,
      finished: [],
    });
    const writer = await (await app().request("/api/org/leads/writer/page")).json();
    expect(writer).toMatchObject({
      reportsTo: { id: "planner", name: "Content planner" },
      approver: { id: "planner", name: "Content planner" },
      trustsApprover: false,
      approvedInARow: null,
      wake: { schedule: null, event: "output_approved", from: { id: "planner", name: "Content planner" } },
      budgetUsd: null,
    });
  });

  // @covers FR-01.71
  it("trustsApprover is true only when the operator switched on trust for exactly this approver (WU 6)", async () => {
    const trusting = { ...ASSISTANTS, writer: { ...ASSISTANTS.writer, trustApprovals: { planner: true } } };
    writeLeadwrightState(leadsRoot, leadwrightStateDoc(trusting));
    const writer = await (await app().request("/api/org/leads/writer/page")).json();
    expect(writer.trustsApprover).toBe(true);
    // Trust recorded for someone who is not the current approver does not count; the operator as approver has none.
    const other = { ...ASSISTANTS, writer: { ...ASSISTANTS.writer, trustApprovals: { someone: true } } };
    writeLeadwrightState(leadsRoot, leadwrightStateDoc(other));
    expect((await (await app().request("/api/org/leads/writer/page")).json()).trustsApprover).toBe(false);
    expect((await (await app().request("/api/org/leads/planner/page")).json()).trustsApprover).toBe(false);
  });

  // @covers FR-01.80
  it("approvedInARow: five approved (Inbox, in-session, executing, done, failed) then a declined one reads 5 on a proposes assistant, null on acts", async () => {
    const decided = (day: number, kind: string, state: string, decidedBy: string, extra: Record<string, unknown> = {}) => ({
      rev: 2, kind, assistant: "planner", at: `2026-11-${String(day).padStart(2, "0")}T08:00:00Z`, state, decidedBy, ...extra,
    });
    const items = {
      i1: decided(1, "task_proposal", "declined", "you"),
      i2: decided(2, "task_proposal", "done", "you", { resultTaskId: "t-1" }),
      i3: decided(3, "watcher_answer", "failed", "operator-turn:t-9", { consentText: "yes" }),
      i4: decided(4, "message", "approved", "you"),
      i5: decided(5, "output_approval", "executing", "you"),
      i6: decided(6, "task_proposal", "approved", "operator-turn:t-12"),
    };
    writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), items });
    const planner = await (await app().request("/api/org/leads/planner/page")).json();
    expect(planner.approvedInARow).toBe(5);
    expect((await (await app().request("/api/org/leads/writer/page")).json()).approvedInARow).toBeNull();
  });

  // @covers FR-01.80
  it("approvedInARow is null when the items subtree is damaged, and the page still loads", async () => {
    writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), items: { bad: { rev: 1, kind: "nonsense" } } });
    const res = await app().request("/api/org/leads/planner/page");
    expect(res.status).toBe(200);
    expect((await res.json()).approvedInARow).toBeNull();
  });

  // @covers FR-01.71
  it("a damaged outputs subtree empties only What it finished; the page and the org chart still load", async () => {
    write({ bad: { rev: 1, assistant: "planner", name: "x", at: "yesterday", status: "approved" } });
    const res = await app().request("/api/org/leads/planner/page");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.finished).toEqual([]);
    expect(body.finishedError).toMatch(/outputs/);
    const chart = await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/org-chart");
    expect(chart.status).toBe(200);
  });

  // @covers FR-01.71
  it("refuses an archived or unknown assistant (403), a malformed id (400), and answers 404 leadwright_absent with no state file", async () => {
    expect((await app().request("/api/org/leads/planner/page")).status).toBe(404);
    expect(await (await app().request("/api/org/leads/planner/page")).json()).toEqual({ error: "leadwright_absent" });
    write();
    expect((await app().request("/api/org/leads/old/page")).status).toBe(403);
    expect((await app().request("/api/org/leads/nobody/page")).status).toBe(403);
    expect((await app().request("/api/org/leads/--config/page")).status).toBe(400);
  });

  // @covers FR-01.71
  it("is mounted on the /api/org router behind its host allowlist", async () => {
    write();
    expect((await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/leads/planner/page")).status).toBe(200);
    expect((await createOrgApiRouter({ leadsRoot, honoHost: "0.0.0.0" }).request("/api/org/leads/planner/page")).status).toBe(403);
  });
});

const skillReply = { contractVersion: 2, ok: true, command: "skill show", id: "planner", skill: "planner", skillMdPath: "C:/skills/planner/SKILL.md", text: "# Planner\n\nPlans content." };
const controlReply = (underControl: boolean, changedSinceControl = false) => ({
  contractVersion: 2, ok: true, command: "skill control-status", id: "planner", skill: "planner", skillDir: "C:/skills/planner",
  underControl, changedSinceControl, lines: underControl ? ["holds"] : ["not under control"], durationMs: 40,
});

describe("GET /api/org/leads/:leadId/skill — `leadwright skill show`", () => {
  // @covers FR-01.71
  it("runs `skill show <id>` with the leads folder and returns the text, never the absolute path", async () => {
    write();
    const { runCli, calls } = scripted([{ stdout: skillReply, code: 0 }]);
    const res = await app({ runCli }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ skill: "planner", text: "# Planner\n\nPlans content." });
    expect(calls[0].args.slice(1)).toEqual(["skill", "show", "planner"]);
    expect((calls[0].options.env as Record<string, string>).LEADWRIGHT_LEADS_ROOT).toBe(leadsRoot);
    expect(calls[0].stdin).toBe("");
  });

  // @covers FR-01.71
  it("maps a refusal by its exit code (not-found 404) and an unset checkout to 503", async () => {
    write();
    const { runCli } = scripted([{ stdout: { ...refusal("not-found"), command: "skill show" }, code: 6 }]);
    expect((await app({ runCli }).request("/api/org/leads/planner/skill")).status).toBe(404);
    const res = await app({ leadwrightCheckoutRoot: undefined }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "leadwright_not_configured" });
  });

  // @covers FR-01.71
  it("refuses a reply for another command, another assistant or without the text (502)", async () => {
    write();
    const other = scripted([{ stdout: { ...skillReply, command: "state get" }, code: 0 }]);
    const res = await app({ runCli: other.runCli }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(502);
    // Since WU 4A1 the CLI client itself refuses a reply naming another command (outcome unknown), before this route's check.
    expect(await res.json()).toMatchObject({ error: "leadwright_transport_failed" });
    const otherId = scripted([{ stdout: { ...skillReply, id: "someone-else" }, code: 0 }]);
    const wrongTarget = await app({ runCli: otherId.runCli }).request("/api/org/leads/planner/skill");
    expect(wrongTarget.status).toBe(502);
    expect(await wrongTarget.json()).toEqual({ error: "leadwright_reply_invalid" });
    const noText = scripted([{ stdout: { ...skillReply, text: 7 }, code: 0 }]);
    expect((await app({ runCli: noText.runCli }).request("/api/org/leads/planner/skill")).status).toBe(502);
    // WU 9B (from the 14B review): a reply for a skill the state file does not name for this assistant is not shown.
    const otherSkill = scripted([{ stdout: { ...skillReply, skill: "someone-elses-skill" }, code: 0 }]);
    const wrongSkill = await app({ runCli: otherSkill.runCli }).request("/api/org/leads/planner/skill");
    expect(wrongSkill.status).toBe(502);
    expect(await wrongSkill.json()).toEqual({ error: "leadwright_reply_invalid" });
  });

  // @covers FR-01.71
  it("keeps a refusal's free text (which can name host paths) out of the browser", async () => {
    write();
    const denied = scripted([{ stdout: { ...refusal("denied"), command: "skill show", error: { code: "denied", message: "C:/skills/planner lies outside C:/roots", reason: "skill-outside-roots" } }, code: 5 }]);
    const res = await app({ runCli: denied.runCli }).request("/api/org/leads/planner/skill");
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "denied", reason: "skill-outside-roots" });
    expect(text).not.toContain("C:/");
  });

  // @covers FR-01.71
  it("drops a refusal reason that is not a slug", async () => {
    write();
    const odd = scripted([{ stdout: { ...refusal("denied"), command: "skill show", error: { code: "denied", message: "x", reason: "C:/skills is outside" } }, code: 5 }]);
    const res = await app({ runCli: odd.runCli }).request("/api/org/leads/planner/skill");
    expect(await res.json()).toEqual({ error: "denied" });
  });

  // @covers FR-01.71
  it("refuses a reply that answers for another assistant", async () => {
    write();
    const other = scripted([{ stdout: { ...skillReply, id: "writer" }, code: 0 }]);
    expect((await app({ runCli: other.runCli }).request("/api/org/leads/planner/skill")).status).toBe(502);
  });

  // @covers FR-01.71
  it("never runs the CLI for an id that is not a chart assistant", async () => {
    write();
    const runCli = vi.fn();
    expect((await app({ runCli }).request("/api/org/leads/old/skill")).status).toBe(403);
    expect((await app({ runCli }).request("/api/org/leads/-x/skill")).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
  });
});

describe("GET /api/org/leads/:leadId/control-status — `leadwright skill control-status`", () => {
  // @covers FR-01.71
  it("returns underControl and changedSinceControl (never lines or skillDir) for a skill not under control and for one under control", async () => {
    write();
    const off = scripted([{ stdout: controlReply(false), code: 0 }]);
    const res = await app({ runCli: off.runCli }).request("/api/org/leads/planner/control-status");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ underControl: false, changedSinceControl: false });
    expect(off.calls[0].args.slice(1)).toEqual(["skill", "control-status", "planner"]);
    const on = scripted([{ stdout: controlReply(true, true), code: 0 }]);
    expect(await (await app({ runCli: on.runCli }).request("/api/org/leads/planner/control-status")).json()).toEqual({
      underControl: true,
      changedSinceControl: true,
    });
  });

  // @covers FR-01.71
  it("passes a failed check through as 502 with its reason but never its message, and refuses a malformed reply", async () => {
    write();
    const failed = scripted([{ stdout: { ...refusal("failed", { reason: "skill-check-root-unset" }), command: "skill control-status", error: { code: "failed", message: "no skillCheckRoot", reason: "skill-check-root-unset" } }, code: 1 }]);
    const res = await app({ runCli: failed.runCli }).request("/api/org/leads/planner/control-status");
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: "leadwright_failed", reason: "skill-check-root-unset" });
    const bad = scripted([{ stdout: { ...controlReply(false), underControl: "no" }, code: 0 }]);
    expect((await app({ runCli: bad.runCli }).request("/api/org/leads/planner/control-status")).status).toBe(502);
  });
});
