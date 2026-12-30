/*
 * org-learnings.fold.test.ts - fold cases of org-learnings.test (split out to keep each file under 300 lines; pure move).
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { Hono } from "hono";
import { createOrgApiRouter } from "../org.js";
import { registerLearningFoldRoute } from "../org-learnings.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { HASH, NEW_HASH, listReply, leadsRoot, write, scripted, JSON_HEADERS, BROWSER } from "./org-learnings.fixtures.js";

describe("POST /api/org/leads/:leadId/learnings/fold — `leadwright learning fold`, operator only", () => {
  function app(runOperatorCli?: typeof runLeadwrightOperatorCli, honoHost = "127.0.0.1") {
    const audit: OperatorRouteAuditEntry[] = [];
    const hono = new Hono();
    registerLearningFoldRoute(hono, {
      leadsRoot,
      honoHost,
      leadwrightCheckoutRoot: CHECKOUT,
      operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: (e) => audit.push(e) }),
      runOperatorCli,
    });
    return { hono, audit };
  }
  const fold = (hono: Hono, body: unknown, headers: Record<string, string> = BROWSER) =>
    hono.request("/api/org/leads/planner/learnings/fold", { method: "POST", headers, body: JSON.stringify(body) });

  // @covers FR-01.71
  it("folds exactly the list the operator saw: `learning fold <id> --if-match <listHash>`, the secret on stdin only; the reply reads folded", async () => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: listReply("learning fold", true), code: 0 }]);
    const { hono, audit } = app(runOperatorCli);
    const res = await fold(hono, { listHash: HASH });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unfolded).toBe(0);
    expect(body.lines.every((l: { folded: boolean }) => l.folded)).toBe(true);
    expect(body.listHash).toBe(NEW_HASH);
    expect(calls.map((c) => c.args.slice(1))).toEqual([["contract"], ["learning", "fold", "planner", "--if-match", HASH, "--stdin"]]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
    expect(calls[1].args.join(" ")).not.toContain(SECRET);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ outcome: "passed", path: "/api/org/leads/planner/learnings/fold", userAgent: "test browser" });
  });

  // @covers FR-01.71
  it("a list that changed since the operator saw it is 412 conflict, and nothing is reported as folded", async () => {
    write();
    const conflict = { ...refusal("conflict"), command: "learning fold", error: { code: "conflict", message: "the list changed since it was read (C:/leads/planner/learnings.md)" } };
    const { runOperatorCli } = scripted([contractReply(), { stdout: conflict, code: 4 }]);
    const res = await fold(app(runOperatorCli).hono, { listHash: HASH });
    expect(res.status).toBe(412);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "conflict" });
    expect(text).not.toContain("C:/");
  });

  // @covers FR-01.71
  it("a conflicting fold carries the lines as they are now (WU 14C), so the page shows them without another list call", async () => {
    write();
    const current = { lines: listReply("learning list", false, 6).lines, unfolded: 6, listHash: NEW_HASH };
    const conflict = { ...refusal("conflict", { current }), command: "learning fold" };
    const { runOperatorCli } = scripted([contractReply(), { stdout: conflict, code: 4 }]);
    const res = await fold(app(runOperatorCli).hono, { listHash: HASH });
    expect(res.status).toBe(412);
    expect(await res.json()).toEqual({ error: "conflict", current });
  });

  // @covers FR-01.71
  it("refuses without a same-origin browser request from a trusted origin, before any CLI call, and audits the refusal", async () => {
    write();
    const runOperatorCli = vi.fn();
    const { hono, audit } = app(runOperatorCli);
    const noProof = await fold(hono, { listHash: HASH }, { ...JSON_HEADERS });
    expect(noProof.status).toBe(403);
    expect(await noProof.json()).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
    const untrusted = await fold(hono, { listHash: HASH }, { ...BROWSER, origin: "https://evil.example" });
    expect(untrusted.status).toBe(403);
    expect((await fold(hono, { listHash: HASH }, { ...BROWSER, "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await fold(hono, { listHash: HASH }, { ...BROWSER, "content-type": "text/plain" })).status).toBe(415);
    expect(runOperatorCli).not.toHaveBeenCalled();
    // WU 14D: the operator guard runs before orgWriteGuard (as on the approval routes), so the cross-site call is an
    // audited refusal too; the form post passes the guard (audited) and orgWriteGuard answers its 415.
    expect(audit.map((e) => e.outcome)).toEqual(["refused", "refused", "refused", "passed"]);
  });

  // @covers FR-01.71
  it("refuses a missing or malformed list hash (400), a non-chart assistant (403) and a host outside the allowlist, before any CLI call", async () => {
    write();
    const runOperatorCli = vi.fn();
    const { hono } = app(runOperatorCli);
    expect((await fold(hono, {})).status).toBe(400);
    expect((await fold(hono, { listHash: "--config" })).status).toBe(400);
    expect((await hono.request("/api/org/leads/planner/learnings/fold", { method: "POST", headers: BROWSER, body: "not json" })).status).toBe(400);
    expect((await hono.request("/api/org/leads/old/learnings/fold", { method: "POST", headers: BROWSER, body: JSON.stringify({ listHash: HASH }) })).status).toBe(403);
    expect((await fold(app(runOperatorCli, "0.0.0.0").hono, { listHash: HASH })).status).toBe(403);
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("says the operator secret is unavailable (503) without naming the secret file", async () => {
    write();
    const { spawn } = scriptedSpawn([contractReply()]);
    const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
      runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps: { ...secretDeps, readFileSync: () => { throw Object.assign(new Error("ENOENT C:/home/.leadwright-secrets/operator.secret"), { code: "ENOENT" }); } } });
    const res = await fold(app(runOperatorCli).hono, { listHash: HASH });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text).error).toBe("operator_secret_unavailable");
    expect(text).not.toContain("operator.secret");
  });
});

describe("GET /api/org/learning-fold-reminders — the Inbox's fold reminder", () => {
  const item = (assistant: string, state: string, at = "2026-12-01T08:00:00Z", extra: Record<string, unknown> = {}) => ({
    rev: 1, kind: "learning_fold", assistant, ref: "learnings.md", at, state, ...extra,
  });
  const reminders = () => createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/learning-fold-reminders");

  // @covers FR-01.71
  it("shows the open learning_fold item Leadwright keeps while five or more lines are unfolded, and nothing once it is closed", async () => {
    write({ items: { "item-1": item("planner", "open") } });
    const res = await reminders();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reminders: [{ itemId: "item-1", assistantId: "planner", assistantName: "Content planner", at: "2026-12-01T08:00:00Z" }] });
    // Four lines: Leadwright closes the item as gone; a fold closes it as approved by the operator.
    write({ items: { "item-1": item("planner", "gone") } });
    expect(await (await reminders()).json()).toEqual({ reminders: [] });
    write({ items: { "item-1": item("planner", "approved", undefined, { decidedBy: "you" }) } });
    expect(await (await reminders()).json()).toEqual({ reminders: [] });
  });

  // @covers FR-01.71
  it("lists only learning_fold items of assistants that are not archived, oldest first, inactive ones included", async () => {
    write({
      items: {
        b: item("planner", "open", "2026-12-01T09:00:00Z"),
        a: item("writer", "open", "2026-11-30T09:00:00Z"),
        c: item("old", "open"),
        d: { ...item("planner", "open"), kind: "brake" },
        e: item("ghost", "open"),
      },
    });
    const body = await (await reminders()).json();
    expect(body.reminders.map((r: { itemId: string }) => r.itemId)).toEqual(["a", "b"]);
  });

  // @covers FR-01.71
  it("answers 404 leadwright_absent without a state file, and a damaged items subtree as an error while the org chart still loads", async () => {
    const absent = await reminders();
    expect(absent.status).toBe(404);
    expect(await absent.json()).toEqual({ error: "leadwright_absent" });
    write({ items: { bad: item("planner", "open", "yesterday") } });
    const broken = await reminders();
    expect(broken.status).toBe(502);
    expect((await broken.json()).error).toBe("leadwright_state_invalid");
    expect((await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/org-chart")).status).toBe(200);
  });
});
describe("confirmed context learning recovery",()=>{
  it("requires exact digest and current revision and projects safe review entries",async()=>{
    write();
    const reconfirm={decisionId:"D1234",learningDigest:"a".repeat(64),contextId:"00000000-0000-4000-8000-000000000001",revision:3};
    const review={...reconfirm,text:"Use readable headings"};
    const run=vi.fn<typeof runLeadwrightOperatorCli>().mockResolvedValue({kind:"ok",reply:{contractVersion:2,ok:true,command:"learning reconcile",id:"planner",promoted:0,pending:1,tooLong:0,contextReviews:[review]}});
    const hono=new Hono();
    registerLearningFoldRoute(hono,{leadsRoot,honoHost:"127.0.0.1",leadwrightCheckoutRoot:CHECKOUT,operatorGuard:createOperatorRouteGuard({policy:resolveTrustedOrigins({}),audit:()=>undefined}),runOperatorCli:run});
    const post=(body:unknown)=>hono.request("/api/org/leads/planner/learnings/reconcile",{method:"POST",headers:BROWSER,body:JSON.stringify(body)});
    expect(await (await post({})).json()).toEqual({promoted:0,pending:1,tooLong:0,contextReviews:[review]});
    expect((await post({reconfirm:{...reconfirm,revision:0}})).status).toBe(400);
    expect((await post({reconfirm:{...reconfirm,learningDigest:"bad"}})).status).toBe(400);
    expect((await post({reconfirm})).status).toBe(200);
    expect(run).toHaveBeenLastCalledWith(CHECKOUT,["learning","reconcile","planner","--stdin"],expect.objectContaining({requiredAssistantChatVersion:1,input:{reconfirm}}));
    run.mockResolvedValue({kind:"ok",reply:{contractVersion:2,ok:true,command:"learning reconcile",id:"planner",promoted:0,pending:1,tooLong:0,contextReviews:[{...review,text:42}]}});
    expect((await post({})).status).toBe(502);
  });
});
