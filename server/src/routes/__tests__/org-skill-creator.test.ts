import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { LeadwrightCliOutcome, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { registerSkillCreatorRoute } from "../org-skill-creator.js";
import { leadsRoot, write } from "./org-assistant.fixtures.js";


const draft = { revision: 1, messages: [{ role: "assistant", text: "Which reports?" }], ready: false, costUsd: 0.1 };
const plan = { name: "review", intent: "Review notes", capabilities: ["Compare"], scenarios: ["A change"], boundaries: [], instructions: "Read" };
const success = (creator: unknown): LeadwrightCliOutcome => ({
  kind: "ok", reply: { ok: true, command: "skill creator", contractVersion: 2, creator },
});
function fixture(...responses: LeadwrightCliOutcome[]) {
  write();
  const run = vi.fn<typeof runLeadwrightOperatorCli>();
  for (const response of responses) run.mockResolvedValueOnce(response);
  const app = new Hono();
  registerSkillCreatorRoute(app, { leadsRoot, honoHost: "127.0.0.1", leadwrightCheckoutRoot: undefined,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }), runOperatorCli: run });
  const post = (value: unknown, site = "same-origin") => app.request("/api/org/skill-creator", {
    method: "POST", body: JSON.stringify(value),
    headers: { origin: "http://localhost:5173", "sec-fetch-site": site, "content-type": "application/json" },
  });
  return { post, run };
}


// @covers FR-01.84
it("restricts the draft to operator actions and preserves legacy reviewed drafts without model turns", async () => {
  const ready = { ...draft, plan, ready: true, audit: "Reviewed" };
  const saved = { ...ready, ready: false, revision: 2, folder: "/skills/review" };
  const { post, run } = fixture(success(ready), success(saved));
  const turn = { action: "turn", message: "Help me review notes", revision: 0, base: "notes" };
  expect((await post(turn, "cross-site")).status).toBe(403);
  for (const bad of [null, {}, { action: "save", revision: 1, plan }, { ...turn, revision: -1 },
    { ...turn, message: " " }, { action: "read", folder: "/tmp" }, { ...turn, tools: ["Read"] }])
    expect((await post(bad)).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
  expect((await post(turn)).status).toBe(400);
  const r = await post({ action: "read" });
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(await r.json()).toEqual(ready);
  expect(run.mock.calls[0]?.[2]?.input).toEqual({ creator: { action: "read" } });
  expect(await (await post({ action: "save", revision: 1 })).json()).toEqual(saved);
});

// @covers FR-01.84
it("rejects incomplete reports, malformed steps, stale writes and unverified saves", async () => {
  const { post } = fixture(success({ ...draft, plan, ready: true }), success({ ...draft, plan: { ...plan, step: {} } }),
    success(draft), success(draft), success(draft), success({ ...draft, revision: 2, messages: [] }));
  for (const req of [{ action: "read" }, { action: "read" }, { action: "discard", revision: 1 }, { action: "save", revision: 0 }])
    expect((await post(req)).status).toBe(502);
  expect(await (await post({ action: "read" })).json()).toEqual(draft);
  expect((await post({ action: "discard", revision: 1 })).status).toBe(200);
});


// @covers FR-01.84
it("forwards a learning draft and explicit activation with exact source and revisions", async () => {
  const source = { assistantId: "planner", learnings: [{ line: 1, hash: "a".repeat(16) }] };
  const saved = { ...draft, plan, folder: "/skills/review", audit: "Reviewed", source };
  const { post, run } = fixture(success({ ...draft, source }), success(saved), success({ ...draft, source: { ...source, assistantId: "other" } }));
  const turn = { action: "turn", message: "Make the weekly brief.", revision: 0, source };
  expect((await post({ ...turn, base: "notes", tools: ["Read"] })).status).toBe(400);
  expect((await post({ ...turn, source: { ...source, learnings: [{ ...source.learnings[0], text: "unverified" }] } })).status).toBe(400);
  expect((await post({ ...turn, source: { ...source, learnings: [...source.learnings, ...source.learnings] } })).status).toBe(400);
  expect((await post({ ...turn, source: { ...source, assistantId: "../other" } })).status).toBe(400);
  expect((await post({ action: "activate", revision: 1, assistantRevision: 3, folder: "/untrusted" })).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
  expect((await post(turn)).status).toBe(400);
  expect(await (await post({ action: "read" })).json()).toEqual({ ...draft, source });
  const activate = { action: "activate", revision: 1, assistantRevision: 3 };
  expect((await post(activate, "cross-site")).status).toBe(403);
  expect(await (await post(activate)).json()).toEqual(saved);
  expect(run.mock.calls[1]?.[2].input).toEqual({ creator: activate });
  expect((await post({ action: "activate", revision: 1, assistantRevision: 3 })).status).toBe(502);
});

// @covers FR-01.84
it("checks more than six lines and refuses a foreign exclusion", async () => {
  const source = { assistantId: "planner", learnings: Array.from({ length: 41 }, (_, i) => ({ line: i + 1, hash: "b".repeat(16) })) };
  const result = { problems: [{ line: 41, reason: "Source unavailable." }] };
  const { post } = fixture(success(result), success({ problems: [{ line: 42, reason: "Other" }] }));
  expect(await (await post({ action: "inspect", source })).json()).toEqual(result);
  expect((await post({ action: "inspect", source })).ok).toBe(false);
});

// @covers FR-01.84
it("binds a restore to the current assistant and skill without exposing the local path", async () => {
  const lookup = { action:"previous", assistantId:"planner", skill:"new-brief", assistantRevision:7 };
  const restored = { source:{ assistantId:"planner" }, plan:{ name:"new-brief" }, base:"/skills/brief" };
  const { post } = fixture(success({ previous:"brief" }), success(restored), success({ ...restored, source:{ assistantId:"other" } }));
  expect(await (await post(lookup)).json()).toEqual({ previous:"brief" });
  expect(await (await post({ ...lookup, restore:true })).json()).toEqual({ previous:"brief" });
  expect((await post({ ...lookup, restore:true })).status).toBe(502);
});

// @covers FR-01.84
it("requires the reviewed token for reference changes and rejects unexpected overwrites", async () => {
  const token = "a".repeat(64);
  const preview = { target:"/guides/ux.md", before:"Forms", after:"Forms and labels", token, written:false };
  const q = { action:"reference", revision:3, name:"ux-guide", mode:"append" };
  const { post, run } = fixture(success(preview), success({ ...preview, written:true }),
    success({ ...preview, written:true, token:"b".repeat(64) }), success({ ...preview, after:"Overwrite" }));
  expect((await post({ ...q, name:"../other" })).status).toBe(400);
  expect((await post({ ...q, approval:true })).status).toBe(400);
  expect(await (await post(q)).json()).toEqual(preview);
  expect(await (await post({ ...q, approval:token })).json()).toEqual({ ...preview, written:true });
  expect((await post({ ...q, approval:token })).status).toBe(502);
  expect((await post(q)).status).toBe(502);
  expect(run).toHaveBeenCalledTimes(4);
});

// @covers FR-01.84
it("returns only document names and grants one confirmed Markdown file", async () => {
  const grant = { action:"grantDocument", target:"/guides/forms.md", confirm:true };
  const { post, run } = fixture(success({ documents:[], target:grant.target }), success({ documents:["forms"], added:"forms" }));
  expect(await (await post({ action:"documents" })).json()).toEqual({ documents:[] });
  expect((await post({ ...grant, confirm:false })).status).toBe(400);
  expect((await post({ ...grant, target:"forms.md" })).status).toBe(400);
  expect(await (await post(grant)).json()).toEqual({ documents:["forms"], added:"forms" });
  expect(run).toHaveBeenCalledTimes(2);
});

// @covers FR-01.84
it("returns only an allowed phase for the requested creator revision", async () => {
  const q = {action:"activity", revision:4};
  const {post,run} = fixture(success({activity:"checking",messages:["hidden"]}),success({activity:"other"}));
  expect((await post({ ...q, revision:-1 })).status).toBe(400);
  expect(await (await post(q)).json()).toEqual({activity:"checking"});
  expect(run.mock.calls[0]?.[2]?.input).toEqual({ creator:q });
  expect((await post(q)).status).toBe(502);
});

// @covers FR-01.84
it("accepts six valid capability mappings for 25 selected learnings previously reviewed in five groups", async () => {
  const learnings = Array.from({ length:25 }, (_, i) => ({ line:i+1, hash:(i+1).toString(16).padStart(16,"0") }));
  const groups = Array.from({ length:5 }, (_, i) => ({ lines:learnings.slice(i*5,i*5+5).map(row=>row.line), capability:"Review reports", guidance:"Read notes" }));
  const mapped = [...groups.slice(0,4).map(group=>group.lines), [21,22,23], [24,25]].map(lines=>({lines,capability:1,treatment:plan.instructions,unresolved:false}));
  const projected = { ...draft, ready:true, audit:"Reviewed", plan, source:{assistantId:"planner",learnings}, batches:[{themes:groups, exceptions:"Retain exceptions"}], coverage:mapped };
  const { post } = fixture(success(projected),success({...projected,coverage:mapped.slice(1)}),success({...projected,coverage:[...mapped,mapped[0]]}),success({...projected,coverage:mapped.map(row=>({...row,unresolved:true}))}));
  expect(await (await post({ action:"read" })).json()).toEqual(projected);
  for (let i=0; i<3; i++) expect((await post({action:"read"})).status).toBe(502);
});
// @covers FR-01.84
it("requires combined publication capability and preserves exact activation recovery", async () => {
  const source = { assistantId: "planner", learnings: [{ line: 1, hash: "a".repeat(16) }] };
  const saved = { ...draft, revision: 2, creatorPrepareVersion: 1, plan, folder: "/skills/review", audit: "Reviewed", source };
  const combined = { action: "saveAndActivate", revision: 1, assistantRevision: 7 };
  const refused: LeadwrightCliOutcome = { kind: "refused", exit: "failed", reply: { ok: false, command: "skill creator", contractVersion: 2,
    error: { code: "failed", reason: "creator-saved-inactive", message: "Synthetic private details" } } };
  const { post, run } = fixture(success(saved), refused, success(saved), success({ ...saved, revision: 1 }));
  expect((await post(combined, "cross-site")).status).toBe(403);
  expect((await post({ ...combined, folder: "/untrusted" })).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
  expect(await (await post(combined)).json()).toEqual(saved);
  expect(run.mock.calls[0]?.[2]).toMatchObject({requiredCreatorPrepareVersion:1,input:{creator:combined}});
  const failed = await post(combined);
  expect(failed.status).toBe(502);
  expect(await failed.json()).toMatchObject({error:"leadwright_failed",reason:"creator-saved-inactive"});
  expect(await (await post({action:"read"})).json()).toEqual(saved);
  expect((await post(combined)).status).toBe(502);
});
