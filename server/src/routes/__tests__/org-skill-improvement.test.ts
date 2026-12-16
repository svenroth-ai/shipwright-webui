import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it } from "vitest";

import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { registerSkillImprovementRoute } from "../org-skill-improvement.js";

const body = { action: "preview", source: "learning", scope: "personal", line: 2, hash: "a".repeat(16) };
const suggestion = { kind: "code", title: "Keep replies short", reason: "The operator asked for short replies.",
  change: "Output must be at most 120 words.", source: body.source, scope: body.scope,
  line: body.line, hash: body.hash, token: "imp-" + "b".repeat(32) };
const preview = { skill: "planner", affected: ["planner"], suggestions: [suggestion], active: [] };
let leadsRoot: string;

beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-skill-improvement-"));
  writeLeadwrightState(leadsRoot, leadwrightStateDoc({ planner: makeAssistant("planner") }));
});
afterEach(() => rmSync(leadsRoot, { recursive: true, force: true }));

function fixture(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const app = new Hono();
  registerSkillImprovementRoute(app, {
    leadsRoot,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    runOperatorCli: (root, args, options) => runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps }),
  });
  const post = (value: unknown, overrides?: Record<string, string>, id = "planner") =>
    app.request("/api/org/leads/" + id + "/skill/improve", {
      method: "POST", body: JSON.stringify(value),
      headers: { origin: "http://localhost:5173", "sec-fetch-site": "same-origin", "content-type": "application/json", ...overrides },
    });
  return { post, calls };
}

const supported = () => ({ ...contractReply(), stdout: { ...contractReply().stdout as object, commands: ["skill improve <id> --stdin"] } });
const success = (improvement: unknown) => ({ code: 0, stdout: { contractVersion: 2, ok: true, command: "skill improve", improvement, changed: true, hostPath: "C:/private" } });

// @covers FR-01.83
it("sends exact current learning coordinates and the operator secret only on stdin, projecting only the allowed fields", async () => {
  const { post, calls } = fixture([supported(), success({ ...preview, suggestions: [{ ...suggestion, debug: "C:/private" }] })]);
  const response = await post(body);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(preview);
  expect(calls.map((call) => call.args.slice(1))).toEqual([["contract"], ["skill", "improve", "planner", "--stdin"]]);
  expect(JSON.parse(calls[1].stdin)).toEqual({ improvement: body, operatorSecret: SECRET });
  expect(calls[1].args).not.toContain(SECRET);
});

// @covers FR-01.83
it("rejects unauthorised, malformed and path-shaped requests before invoking Leadwright", async () => {
  const { post, calls } = fixture([]);
  expect((await post(body, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await post(body, { origin: "null" })).status).toBe(403);
  expect((await post(body, { "content-type": "text/plain" })).status).toBe(415);
  expect((await post(body, undefined, "planner%2F")).status).toBe(400);
  expect((await post(body, undefined, "other")).status).toBe(403);
  for (const input of [
    { ...body, text: "a rule the browser invented" }, { ...body, line: 0 },
    { ...body, hash: "bad" }, { ...body, action: "apply" }, { action: "undo", token: "x" },
    { action: "status", token: "x" }, { ...body, token: "preview must not write" },
  ]) expect((await post(input)).status).toBe(400);
  expect(calls).toHaveLength(0);
});

// @covers FR-01.83
it("passes shared apply and explicit undo separately, refuses stale tokens, and reports a fresh status", async () => {
  const apply = { ...body, action: "apply", scope: "shared", token: "imp-" + "b".repeat(32) };
  const undo = { action: "undo", scope: "shared", token: "imp-" + "c".repeat(32) };
  const state = { skill: "planner", affected: ["planner", "other"], suggestions: [],
    active: [{ title: suggestion.title, scope: "shared", affected: ["planner", "other"], token: "imp-" + "c".repeat(32), drift: ["owners-changed"] }] };
  const { post, calls } = fixture([supported(), { code: 4, stdout: {
    ...refusal("conflict", { reason: "stale-improvement", message: "C:/private" }), command: "skill improve",
  } }, supported(), success(state), supported(), success({ ...state, affected: [], active: [] })]);
  const old = await post(apply);
  expect(old.status).toBe(412);
  expect(await old.json()).toEqual({ error: "conflict", reason: "stale-improvement" });
  expect(await (await post({ action: "status" })).json()).toEqual(state);
  expect(await (await post(undo)).json()).toEqual({ ...state, affected: [], active: [] });
  expect(JSON.parse(calls[1].stdin).improvement).toEqual(apply);
  expect(JSON.parse(calls[5].stdin).improvement).toEqual(undo);
});

// @covers FR-01.83
it("distinguishes an old CLI and invalid replies including an unconfirmed write", async () => {
  const { post, calls } = fixture([contractReply(), supported(), success({ ...preview, affected: ["other"] }),
    supported(), success({ ...preview, active: [{ affected: "not an array" }] })]);
  expect(await (await post(body)).json()).toEqual({ error: "skill_improvement_unavailable" });
  expect((await post(body)).status).toBe(502);
  expect(await (await post({ ...body, action: "apply", token: "imp-" + "b".repeat(32) })).json())
    .toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
  expect(calls).toHaveLength(5);
});

const assess = { ...body, action: "assess" };
const program = { code: "text => text.includes('Next steps')", tests: [
  { input: "## Next steps", expected: true }, { input: "", expected: false },
] };
const assessment = { state: "ready", message: "Two tests match the expected outcomes.", cached: true };

// @covers FR-01.83
it("coalesces identical assessments, bounds different concurrent assessments and sends the exact selector over stdin", async () => {
  const { post, calls } = fixture([supported(), success({ ...preview, assessment,
    suggestions: [{ ...suggestion, program, verification: "Two tests passed.", question: "Is the title fixed?" }] })]);
  const [first, duplicate, other] = await Promise.all([post(assess), post(assess), post({ ...assess, line: 3 })]);
  expect(first.status).toBe(200);
  expect(duplicate.status).toBe(200);
  expect(other.status).toBe(429);
  expect(await first.json()).toEqual({ ...preview, assessment,
    suggestions: [{ ...suggestion, program, verification: "Two tests passed.", question: "Is the title fixed?" }] });
  expect(calls).toHaveLength(2);
  expect(JSON.parse(calls[1].stdin).improvement).toEqual(assess);
});

// @covers FR-01.83
it("rejects incomplete assessment requests, invalid program limits and unverifiable tokens", async () => {
  const { post, calls } = fixture([]);
  for (const input of [
    { ...assess, line: undefined }, { ...assess, hash: undefined }, { ...assess, source: "skill" }, { ...assess, scope: undefined },
    { ...assess, token: suggestion.token }, { ...assess, program },
  ]) expect((await post(input)).status).toBe(400);
  expect(calls).toHaveLength(0);

  for (const extra of [
    { program: { ...program, code: "a".repeat(4097) } },
    { program: { ...program, tests: [program.tests[0]] } },
    { program: { ...program, tests: [{ input: "a".repeat(1025), expected: true }, program.tests[1]] } },
    { program: { ...program, tests: [{ input: "", expected: "true" }, program.tests[1]] } },
    { question: 3 }, { verification: true }, { kind: "configuration", token: suggestion.token },
  ]) {
    const route = fixture([supported(), success({ ...preview, assessment, suggestions: [{ ...suggestion, ...extra }] })]);
    expect((await route.post(assess)).status).toBe(502);
  }
});

// @covers FR-01.83
it("projects advisory configuration and named budget fallback without a token", async () => {
  const budget = { state: "budget", message: "The rolling budget is used.", cached: false };
  const advisory = { ...suggestion, kind: "configuration", token: undefined };
  const { post } = fixture([supported(), success({ ...preview, assessment: budget, suggestions: [advisory] })]);
  expect(await (await post(assess)).json()).toEqual({ ...preview, assessment: budget, suggestions: [advisory] });
});
