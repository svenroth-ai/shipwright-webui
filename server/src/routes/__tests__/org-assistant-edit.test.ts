/*
 * org-assistant-edit.test.ts — the assistant page's Edit dialogs (assistant-
 * sessions WU 9B, AS-14): `leadwright state update <id> --group <g>
 * --if-match <rev>` with the operator secret on stdin, through WU B2's real
 * client over a scripted spawn (no real Leadwright process, no real secret),
 * behind the operator-route guard, in a temp leadsRoot per test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerAssistantEditRoutes, settingsSnapshot, type AssistantEditRouteDeps } from "../org-assistant-edit.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, contractReply, refusal, scriptedSpawn, secretDeps, SECRET, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createSkillCheckLedger } from "../../core/skill-check-ledger.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const ASSISTANTS = {
  planner: makeAssistant("planner", {
    name: "Content planner",
    stage: "proposes",
    rev: 3,
    output: { name: "content plan", check: "checks/plan.py" },
    budget: { window: "rolling-7d", usd: 20, pause_at: 0.8, hard_stop_at: 0.9 },
  }),
  writer: makeAssistant("writer", { name: "Content writer", reports_to: "planner" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-assistant-edit-"));
  writeLeadwrightState(leadsRoot, leadwrightStateDoc(ASSISTANTS));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
    runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  return { runOperatorCli, calls };
}

const audit: OperatorRouteAuditEntry[] = [];
const guard = createOperatorRouteGuard({ policy: resolveTrustedOrigins({}, undefined, { viteDev: true }), audit: (e) => audit.push(e) });

function app(extra: Partial<AssistantEditRouteDeps> = {}) {
  const hono = new Hono();
  registerAssistantEditRoutes(hono, {
    leadsRoot,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: guard,
    skillCheckLedger: createSkillCheckLedger(),
    ...extra,
  });
  return hono;
}

const PAGE = { "Sec-Fetch-Site": "same-origin", Origin: "http://localhost:5173", "Content-Type": "application/json" };
const post = (body: unknown, headers: Record<string, string> = PAGE) => ({ method: "POST", headers, body: JSON.stringify(body) });
const saved = (id: string, rev: number, changed = true) => ({
  stdout: { contractVersion: 2, ok: true, command: "state update", id, changed, assistant: { ...ASSISTANTS.planner, rev } },
  code: 0,
});

describe("POST /api/org/leads/:id/settings/:group — `leadwright state update --group --if-match`", () => {
  // @covers FR-01.71
  it("requires the weekday capability without blocking the earlier date calendar", async () => {
    const contract = contractReply();
    const original = {...contract,stdout:{...contract.stdout,assistantSchedulesVersion:1}};
    const current = {...contract,stdout:{...contract.stdout,assistantSchedulesVersion:1,assistantScheduleWeekdayVersion:1}};
    const { runOperatorCli, calls } = scripted([original,original,saved("planner",4),current,saved("planner",4)]);
    const route = app({ runOperatorCli });
    const url = "/api/org/leads/planner/settings/schedules";
    const base = {frequency:"monthly",timezone:"UTC",times:["09:00"]};
    const body = (match:Record<string,number>) => ({rev:3,change:{schedules:{observation:[{...base,...match}],work:[]}}});
    const denied = await route.request(url,post(body({weekday:1,occurrence:1})));
    expect(denied.status).toBe(503);
    expect(await denied.json()).toEqual({error:"schedules_update_required"});
    expect(calls).toHaveLength(1);
    expect((await route.request(url,post(body({day:1})))).status).toBe(200);
    expect((await route.request(url,post(body({weekday:1,occurrence:1})))).status).toBe(200);
    expect(calls).toHaveLength(5);
  });

  // @covers FR-01.71
  it("refuses unsupported focus changes before invoking an older runtime", async () => {
    const { runOperatorCli, calls } = scripted([contractReply(), contractReply()]);
    const route = app({ runOperatorCli });
    const saved = await route.request("/api/org/leads/planner/settings/focus", post({ rev: 3, change: { watcherFocus: "Notes" } }));
    expect(saved.status).toBe(503);
    expect(await saved.json()).toEqual({ error: "focus_update_required" });
    const refine = await route.request("/api/org/leads/planner/refine-focus", post({ text: "Notes", turns: [] }));
    expect(refine.status).toBe(503);
    expect(calls.map(call => call.args.slice(1))).toEqual([["contract"], ["contract"]]);
  });

  // @covers FR-01.71
  it("passes only explicit focus fields to the refinement command and projects the reply", async () => {
    const contract = contractReply();
    const { runOperatorCli, calls } = scripted([
      { ...contract, stdout: { ...contract.stdout, commands: ["skill refine-focus --stdin"] } },
      { code: 0, stdout: { contractVersion: 2, ok: true, command: "skill refine-focus",
        question: "Which changes?", draft: "", costUsd: 0.01, extra: "private" } },
    ]);
    const route = app({ runOperatorCli });
    const url = "/api/org/leads/planner/refine-focus";
    const focus = { text: "Release notes", turns: [] };
    expect((await route.request(url, post({ ...focus, skill: "another" }))).status).toBe(400);
    expect(calls).toHaveLength(0);
    const response = await route.request(url, post(focus));
    expect(await response.json()).toEqual({ question: "Which changes?", draft: "", costUsd: 0.01 });
    expect(calls[1].args.slice(1)).toEqual(["skill", "refine-focus", "--stdin"]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET, focus });
  });

  it("requires the structured focus capability and binds refinement and saving to the displayed assistant revision", async()=>{
    const fields={objective:"Improve accessibility",include:"Contrast\nMobile labels",exclude:"Release policy",generalization:"Keep product exceptions"};
    const contract=contractReply();
    const {runOperatorCli,calls}=scripted([
      {...contract,stdout:{...contract.stdout,commands:["skill refine-focus --stdin"],learningFocusVersion:1}},
      {code:0,stdout:{contractVersion:2,ok:true,command:"skill refine-focus",question:"",draft:"",learningFocus:fields,costUsd:0.01}},
      {...contract,stdout:{...contract.stdout,commands:["state update <id> --group focus --if-match <rev> --stdin"],learningFocusVersion:1}},
      saved("planner",4),
    ]);
    const route=app({runOperatorCli});
    const refine="/api/org/leads/planner/refine-focus", focus="/api/org/leads/planner/settings/focus";
    const request={text:"Objective: Improve accessibility\nInclude: Contrast",turns:[],structured:true,assistantRevision:3};
    expect((await route.request(refine,post({...request,assistantId:"writer"}))).status).toBe(400);
    expect(await (await route.request(refine,post(request))).json()).toMatchObject({learningFocus:fields,draft:""});
    expect(JSON.parse(calls[1].stdin).focus).toEqual({...request,assistantId:"planner"});
    expect((await route.request(focus,post({rev:3,change:{learningFocus:{...fields,unexpected:"invalid"}}}))).status).toBe(400);
    expect((await route.request(focus,post({rev:3,change:{learningFocus:fields}}))).status).toBe(200);
    expect(JSON.parse(calls[3].stdin).change).toEqual({learningFocus:fields});
  });

  // @covers FR-01.71
  it("negotiates reporting support and forwards an explicit move to You with the displayed revision", async () => { // @covers FR-01.71
    const contract = contractReply();
    const { runOperatorCli, calls } = scripted([
      { ...contract, stdout: { ...contract.stdout, commands: ["state update <id> --group reporting --if-match <rev> --stdin"] } },
      saved("writer", 2),
    ]);
    const url = "/api/org/leads/writer/settings/reporting";
    const route = app({ runOperatorCli });
    expect((await route.request(url, post({ rev: 1, change: { reportsTo: "../folder" } }))).status).toBe(400);
    expect(calls).toHaveLength(0);
    expect((await route.request(url, post({ rev: 1, change: { reportsTo: null } }))).status).toBe(200);
    expect(calls[1].args.slice(1)).toEqual(["state", "update", "writer", "--group", "reporting", "--if-match", "1", "--stdin"]);
    expect(JSON.parse(calls[1].stdin).change).toEqual({ reports_to: null });
  });

  it("saves the wake with the shown rev as If-Match and the secret on stdin only; the output keeps its check", async () => {
    const { runOperatorCli, calls } = scripted([contractReply(), saved("planner", 4)]);
    const res = await app({ runOperatorCli }).request(
      "/api/org/leads/planner/settings/wake-output",
      post({ rev: 3, change: { wake: { event: { type: "output_approved", from: "writer" } }, outputName: " weekly plan " } }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "planner", rev: 4, changed: true });
    expect(calls[1].args.slice(1)).toEqual(["state", "update", "planner", "--group", "wake-output", "--if-match", "3", "--stdin"]);
    expect(JSON.parse(calls[1].stdin)).toEqual({
      operatorSecret: SECRET,
      change: { wake: { event: { type: "output_approved", from: "writer" } }, output: { name: "weekly plan", check: "checks/plan.py" } },
    });
    expect(calls[1].args.join(" ")).not.toContain(SECRET);
  });

  // @covers FR-01.71
  it("a second writer was faster: 412 with the record as it is now, projected to what the dialog shows", async () => {
    const now = { ...ASSISTANTS.planner, rev: 5, wake: { schedule: "0 9 * * *" }, trustApprovals: { writer: true }, learnings_path: "C:/secret/learnings.md" };
    const conflict = { ...refusal("conflict"), error: { code: "conflict", message: "rev 5 at C:/leads/leadwright.json, not 3", current: now } };
    const { runOperatorCli } = scripted([contractReply(), { stdout: conflict, code: 4 }]);
    const res = await app({ runOperatorCli }).request("/api/org/leads/planner/settings/wake-output", post({ rev: 3, change: { wake: { schedule: "0 8 * * *" }, outputName: "content plan" } }));
    expect(res.status).toBe(412);
    const body = await res.json();
    expect(body).toEqual({
      error: "conflict",
      current: {
        rev: 5,
        skill: "planner",
        stage: "proposes",
        status: "active",
        wakeSchedule: "0 9 * * *",
        wakeEvent: null,
        wakeFrom: null,
        output: "content plan",
        approver: "you",
        readRoots: [],
        writeRoots: [],
        budgetUsd: 20,
      },
    });
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  // @covers FR-01.71
  it("a skill change is refused before Leadwright runs unless this server's skill check reported that skill", async () => {
    const ledger = createSkillCheckLedger();
    const none = scripted([]);
    const refused = await app({ runOperatorCli: none.runOperatorCli, skillCheckLedger: ledger }).request("/api/org/leads/planner/settings/skill", post({ rev: 3, change: { skill: "planner-v2" } }));
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "skill_not_checked" });
    expect(none.calls).toHaveLength(0);
    ledger.record("planner-v2");
    const { runOperatorCli, calls } = scripted([contractReply(), saved("planner", 4)]);
    const ok = await app({ runOperatorCli, skillCheckLedger: ledger }).request("/api/org/leads/planner/settings/skill", post({ rev: 3, change: { skill: "planner-v2" } }));
    expect(ok.status).toBe(200);
    expect(JSON.parse(calls[1].stdin).change).toEqual({ skill: "planner-v2" });
  });

  // @covers FR-01.71
  it("turns each dialog's values into that group's fields: stage, approver, roots, budget (thresholds kept), status", async () => {
    const cases: Array<[string, Record<string, unknown>, Record<string, unknown>, string?]> = [
      ["stage", { stage: "acts" }, { stage: "acts" }],
      ["approver", { approver: "planner" }, { approver: "planner" }, "writer"],
      ["approver", { approver: "you" }, { approver: "you" }],
      ["roots", { readRoots: ["C:/content", "/srv/data"], writeRoots: [] }, { readRoots: ["C:/content", "/srv/data"], writeRoots: [] }],
      ["budget", { usd: 12, launchModel: "claude-sonnet-5-5" }, { budget: { window: "rolling-7d", usd: 12, pause_at: 0.8, hard_stop_at: 0.9, launch_model: "claude-sonnet-5-5" } }],
      ["budget", { usd: 35.5 }, { budget: { window: "rolling-7d", usd: 35.5, pause_at: 0.8, hard_stop_at: 0.9 } }],
      ["budget", { usd: 0 }, { budget: { window: "rolling-7d", usd: 0, pause_at: 0.8, hard_stop_at: 0.9 } }],
      ["budget", { usd: null }, { budget: { window: "rolling-7d", usd: null, pause_at: 0.8, hard_stop_at: 0.9 } }],
      ["status", { status: "inactive" }, { status: "inactive" }],
      ["status", { status: "archived" }, { status: "archived" }],
      // Without a budget only the window Leadwright requires; its schema defaults the thresholds.
      ["budget", { usd: 10 }, { budget: { window: "rolling-7d", usd: 10 } }, "writer"],
    ];
    for (const [group, change, sent, id = "planner"] of cases) {
      const { runOperatorCli, calls } = scripted([contractReply(), saved(id, 4)]);
      const res = await app({ runOperatorCli }).request(`/api/org/leads/${id}/settings/${group}`, post({ rev: id === "writer" ? 1 : 3, change }));
      expect(res.status, `${group} ${JSON.stringify(change)}`).toBe(200);
      expect(calls[1].args).toContain(group);
      expect(JSON.parse(calls[1].stdin).change).toEqual(sent);
    }
  });

  // @covers FR-01.71
  it("preserves a previously selected model on a stop-only edit", async () => {
    const oldModel = "claude-sonnet-4-6";
    const budget = { ...ASSISTANTS.planner.budget, launch_model: oldModel };
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ ...ASSISTANTS, planner: { ...ASSISTANTS.planner, budget } }));
    const { runOperatorCli, calls } = scripted([contractReply(), saved("planner", 4)]);
    const endpoint = "/api/org/leads/planner/settings/budget";
    expect((await app({ runOperatorCli }).request(endpoint, post({ rev: 3, change: { usd: 0 } }))).status).toBe(200);
    expect(JSON.parse(calls[1].stdin).change).toEqual({ budget: { ...budget, usd: 0 } });
  });

  // @covers FR-01.71
  it("a rev older than the record now is 412 with the record as it is, without spawning Leadwright; an oversized body is 413", async () => {
    const { runOperatorCli, calls } = scripted([]);
    const stale = await app({ runOperatorCli }).request("/api/org/leads/planner/settings/stage", post({ rev: 2, change: { stage: "acts" } }));
    expect(stale.status).toBe(412);
    const body = await stale.json();
    expect(body.error).toBe("conflict");
    expect(body.current).toMatchObject({ rev: 3, stage: "proposes", output: "content plan", budgetUsd: 20 });
    const big = await app({ runOperatorCli }).request("/api/org/leads/planner/settings/roots", post({ rev: 3, change: { readRoots: ["C:/" + "a".repeat(40 * 1024)], writeRoots: [] } }));
    expect(big.status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("another writer archived it while the dialog was open: 412 with the archived state, not a bare 403", async () => {
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ ...ASSISTANTS, planner: { ...ASSISTANTS.planner, rev: 4, status: "archived", statusBeforeArchive: "active" } }));
    const { runOperatorCli, calls } = scripted([]);
    const res = await app({ runOperatorCli }).request("/api/org/leads/planner/settings/budget", post({ rev: 3, change: { usd: 30 } }));
    expect(res.status).toBe(412);
    expect((await res.json()).current).toMatchObject({ rev: 4, status: "archived" });
    // At its current rev an archived assistant is still refused like any off-chart id.
    expect((await app({ runOperatorCli }).request("/api/org/leads/planner/settings/budget", post({ rev: 4, change: { usd: 30 } }))).status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("refuses bad values before Leadwright runs: an approver that is not the superior, relative roots, a zero budget, an unknown group, a bad rev", async () => {
    const { runOperatorCli, calls } = scripted([]);
    const ask = (group: string, body: unknown, id = "planner") => app({ runOperatorCli }).request(`/api/org/leads/${id}/settings/${group}`, post(body));
    expect((await ask("approver", { rev: 3, change: { approver: "writer" } })).status).toBe(400);
    expect((await ask("approver", { rev: 3, change: { approver: "planner" } })).status).toBe(400);
    expect((await ask("roots", { rev: 3, change: { readRoots: ["content"], writeRoots: [] } })).status).toBe(400);
    expect((await ask("roots", { rev: 3, change: { readRoots: ["C:/a/../b"], writeRoots: [] } })).status).toBe(400);
    expect((await ask("budget", { rev: 3, change: { usd: -1 } })).status).toBe(400);
    expect((await ask("budget", { rev: 3, change: { usd: 2, launchModel: "sonnet" } })).status).toBe(400);
    expect((await ask("wake-output", { rev: 3, change: { wake: { event: { type: "anything" } }, outputName: "x" } })).status).toBe(400);
    expect((await ask("wake-output", { rev: 3, change: { wake: { schedule: "0 8 * * *" }, outputName: " " } })).status).toBe(400);
    expect((await ask("stage", { rev: 3, change: { stage: "rules" } })).status).toBe(400);
    expect((await ask("name", { rev: 3, change: { name: "x" } })).status).toBe(400);
    expect((await ask("stage", { rev: "3", change: { stage: "acts" } })).status).toBe(400);
    expect((await ask("stage", { rev: 3 })).status).toBe(400);
    expect((await ask("stage", { rev: 1, change: { stage: "acts" } }, "old")).status).toBe(403);
    expect((await ask("stage", { rev: 1, change: { stage: "acts" } }, "--config")).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("is refused by the operator-route guard without a trusted Origin, audited with the caller, before anything runs", async () => {
    const { runOperatorCli, calls } = scripted([]);
    const res = await app({ runOperatorCli }).request("/api/org/leads/planner/settings/stage", post({ rev: 3, change: { stage: "acts" } }, { "Content-Type": "application/json", "User-Agent": "curl/8" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "operator_route_refused" });
    expect(calls).toHaveLength(0);
    expect(audit.some((e) => e.outcome === "refused" && e.path === "/api/org/leads/planner/settings/stage")).toBe(true);
  });

  // @covers FR-01.71
  it("keeps Leadwright's sentence for a validation refusal of the operator's own value, but never a host path otherwise", async () => {
    const validation = { ...refusal("validation"), error: { code: "validation", message: "approver must be you or the assistant it reports to" } };
    const v = scripted([contractReply(), { stdout: validation, code: 3 }]);
    const res = await app({ runOperatorCli: v.runOperatorCli }).request("/api/org/leads/planner/settings/stage", post({ rev: 3, change: { stage: "acts" } }));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "validation", message: "approver must be you or the assistant it reports to" });
    const denied = { ...refusal("denied"), error: { code: "denied", message: "C:/secrets/operator is wrong", reason: "operator-secret-mismatch" } };
    const d = scripted([contractReply(), { stdout: denied, code: 5 }]);
    const deniedRes = await app({ runOperatorCli: d.runOperatorCli }).request("/api/org/leads/planner/settings/stage", post({ rev: 3, change: { stage: "acts" } }));
    expect(deniedRes.status).toBe(403);
    expect(await deniedRes.json()).toEqual({ error: "denied", reason: "operator-secret-mismatch" });
  });

  // @covers FR-01.71
  it("an exit-0 reply it cannot read, or a failure Leadwright says was applied, is an unknown outcome (the page re-reads)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const odd = scripted([contractReply(), { stdout: { contractVersion: 2, ok: true, command: "state update", id: "writer", changed: true, assistant: {} }, code: 0 }]);
    const res = await app({ runOperatorCli: odd.runOperatorCli }).request("/api/org/leads/planner/settings/stage", post({ rev: 3, change: { stage: "acts" } }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
    const failed = { ...refusal("failed"), error: { code: "failed", message: "x", applied: true } };
    const f = scripted([contractReply(), { stdout: failed, code: 1 }]);
    const failedRes = await app({ runOperatorCli: f.runOperatorCli }).request("/api/org/leads/planner/settings/stage", post({ rev: 3, change: { stage: "acts" } }));
    expect(failedRes.status).toBe(502);
    expect(await failedRes.json()).toEqual({ error: "leadwright_failed", outcomeUnknown: true });
    warn.mockRestore();
  });

  // @covers FR-01.71
  it("answers the reader's own 404 when Leadwright is not set up (absent is not broken), and runs nothing", async () => {
    rmSync(path.join(leadsRoot, "leadwright.json"));
    const { runOperatorCli, calls } = scripted([]);
    const res = await app({ runOperatorCli }).request("/api/org/leads/planner/settings/stage", post({ rev: 3, change: { stage: "acts" } }));
    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe("settingsSnapshot", () => {
  // @covers FR-01.71
  it("is null for something that is not an assistant record, and fills Leadwright's defaults", () => {
    expect(settingsSnapshot(null)).toBeNull();
    expect(settingsSnapshot({ rev: 1 })).toBeNull();
    const bare = { rev: 2, skill: "s", status: "inactive", output: { name: "o" }, wake: { event: { type: "task_done" } } };
    expect(settingsSnapshot(bare)).toMatchObject({ stage: "watches", approver: "you", wakeEvent: "task_done", wakeFrom: null, budgetUsd: null, readRoots: [] });
  });
});
