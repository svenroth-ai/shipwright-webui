/*
 * org-learning-lines.test.ts — edit and remove one learnings line from the
 * assistant page (assistant-sessions WU 14C, AS-11): `leadwright learning
 * edit|remove --line <n> --if-match <hash>` through WU B2's real client over a
 * scripted spawn, behind the operator-route guard. Every test writes into its
 * own temp leadsRoot; nothing starts Leadwright.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerLearningLineRoutes, LEARNING_TEXT_MAX } from "../org-learning-lines.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

const LIST_HASH = "0123456789abcdef";
const hashOf = (n: number) => `${n}`.repeat(16).slice(0, 16);
const lineOf = (n: number, text = `thing ${n}`) => ({ line: n, text: `- 2026-11-0${n}: ${text} → task-${n}`, hash: hashOf(n), valid: true, folded: false });

function listReply(command: "learning edit" | "learning remove", lines: ReturnType<typeof lineOf>[], extra: Record<string, unknown> = {}) {
  return { contractVersion: 1, ok: true, command, id: "planner", lines, unfolded: lines.length, listHash: LIST_HASH, remind: false, item: null, line: 2, changed: true, ...extra };
}

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-learning-lines-"));
  writeLeadwrightState(leadsRoot, leadwrightStateDoc(ASSISTANTS));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

const JSON_HEADERS = { "content-type": "application/json" };
const BROWSER = { ...JSON_HEADERS, "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

function app(replies: Scripted[], honoHost = "127.0.0.1") {
  const { spawn, calls } = scriptedSpawn(replies);
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) => runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  const audit: OperatorRouteAuditEntry[] = [];
  const hono = new Hono();
  registerLearningLineRoutes(hono, {
    leadsRoot,
    honoHost,
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: (e) => audit.push(e) }),
    runOperatorCli,
  });
  return { hono, calls, audit };
}
const post = (hono: Hono, verb: "edit" | "remove", body: unknown, headers: Record<string, string> = BROWSER, id = "planner") =>
  hono.request(`/api/org/leads/${id}/learnings/${verb}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("POST /api/org/leads/:leadId/learnings/edit — `leadwright learning edit`, operator only", () => {
  // @covers FR-01.71
  it("sends the line number, its hash as If-Match and the new words on stdin beside the operator secret, and answers the new list", async () => {
    const lines = [lineOf(1), lineOf(2, "better words")];
    const { hono, calls, audit } = app([contractReply(), { stdout: { ...listReply("learning edit", lines), path: "C:/leads/planner/learnings.md" }, code: 0 }]);
    const res = await post(hono, "edit", { line: 2, hash: hashOf(2), text: "better words" });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ lines, unfolded: 2, listHash: LIST_HASH, remind: false });
    expect(text).not.toContain("C:/leads");
    expect(calls.map((c) => c.args.slice(1))).toEqual([["contract"], ["learning", "edit", "planner", "--line", "2", "--if-match", hashOf(2), "--stdin"]]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ text: "better words", operatorSecret: SECRET });
    expect(calls[1].args.join(" ")).not.toContain(SECRET);
    expect(text).not.toContain(SECRET);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ outcome: "passed", path: "/api/org/leads/planner/learnings/edit", userAgent: "test browser" });
  });

  // @covers FR-01.71
  it("a stale line is 412 conflict carrying the lines as they are now, without the CLI's message or any host path", async () => {
    const current = { lines: [lineOf(1), lineOf(2, "someone else's words")], unfolded: 2, listHash: LIST_HASH };
    const conflict = { ...refusal("conflict", { current, message: "line 2 changed since it was read; read the list again (C:/leads/planner/learnings.md)" }), command: "learning edit" };
    const { hono } = app([contractReply(), { stdout: conflict, code: 4 }]);
    const res = await post(hono, "edit", { line: 2, hash: hashOf(2), text: "my words" });
    expect(res.status).toBe(412);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "conflict", current });
    expect(text).not.toContain("C:/");
  });

  // @covers FR-01.71
  it("leaves a conflict's current out when it does not read as the lines, instead of forwarding it", async () => {
    const conflict = { ...refusal("conflict", { current: { lines: [{ line: 1, text: "x" }], unfolded: 1, listHash: LIST_HASH, secretish: "C:/leads" } }), command: "learning edit" };
    const { hono } = app([contractReply(), { stdout: conflict, code: 4 }]);
    const res = await post(hono, "edit", { line: 1, hash: hashOf(1), text: "x" });
    expect(res.status).toBe(412);
    expect(await res.json()).toEqual({ error: "conflict" });
  });

  // @covers FR-01.71
  it("passes Leadwright's refusal of the words (validation, 422) as its slug only, and a busy file as the retryable 409", async () => {
    const validation = { ...refusal("validation", { reason: "line-too-long", message: "line 2 cannot be changed: the finished line would be 700 characters (C:/x)" }), command: "learning edit" };
    const busy = { ...refusal("busy", { message: "another writer holds the lock on the learnings file C:/x" }), command: "learning edit" };
    const { hono } = app([contractReply(), { stdout: validation, code: 3 }, contractReply(), { stdout: busy, code: 8 }]);
    const refused = await post(hono, "edit", { line: 2, hash: hashOf(2), text: "words" });
    expect(refused.status).toBe(422);
    const text = await refused.text();
    expect(text).not.toContain("C:/");
    expect(JSON.parse(text).error).toBe("validation");
    const locked = await post(hono, "edit", { line: 2, hash: hashOf(2), text: "words" });
    expect(locked.status).toBe(409);
    expect((await locked.json()).error).toBe("busy");
  });

  // @covers FR-01.71
  // @covers FR-01.71
  it("says whether a failed write may have landed (applied / outcomeUnknown as booleans, never the message), and caps the body before parsing it", async () => {
    const failed = { ...refusal("failed"), command: "learning edit", error: { code: "failed", message: "audit write failed at C:/x", applied: true } };
    const { hono } = app([contractReply(), { stdout: failed, code: 1 }]);
    const res = await post(hono, "edit", { line: 2, hash: hashOf(2), text: "words" });
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain("C:/");
    expect(JSON.parse(text)).toMatchObject({ error: "leadwright_failed", applied: true, outcomeUnknown: false });
    const { hono: second, calls } = app([]);
    const big = await post(second, "edit", { line: 2, hash: hashOf(2), text: "x".repeat(10_000) });
    expect(big.status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it("refuses a malformed body (400) and an oversized or empty text before any CLI call", async () => {
    const { hono, calls } = app([]);
    const ok = { line: 2, hash: hashOf(2), text: "words" };
    for (const bad of [{ ...ok, line: 0 }, { ...ok, line: 1.5 }, { ...ok, line: "2" }, { ...ok, line: 10_000_000 }]) expect((await post(hono, "edit", bad)).status).toBe(400);
    for (const bad of [{ ...ok, hash: "--config" }, { ...ok, hash: LIST_HASH.toUpperCase() }, { ...ok, hash: undefined }]) expect((await post(hono, "edit", bad)).status).toBe(400);
    for (const bad of [{ ...ok, text: "" }, { ...ok, text: "   " }, { ...ok, text: 7 }, { ...ok, text: "x".repeat(LEARNING_TEXT_MAX + 1) }]) {
      const res = await post(hono, "edit", bad);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_text");
    }
    expect((await post(hono, "edit", "not json")).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("POST /api/org/leads/:leadId/learnings/remove — `leadwright learning remove`, operator only", () => {
  // @covers FR-01.71
  it("runs `learning remove` with the line and its hash and NO text; the operator's identity is the secret on stdin, so the audit names the operator", async () => {
    const { hono, calls, audit } = app([contractReply(), { stdout: listReply("learning remove", [lineOf(1)]), code: 0 }]);
    const res = await post(hono, "remove", { line: 2, hash: hashOf(2) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ lines: [lineOf(1)], unfolded: 1, listHash: LIST_HASH, remind: false });
    expect(calls[1].args.slice(1)).toEqual(["learning", "remove", "planner", "--line", "2", "--if-match", hashOf(2), "--stdin"]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
    // Leadwright's own audit entry (cli_write, caller operator) follows from the secret; the server's guard records this request too.
    expect(audit.map((e) => [e.outcome, e.path])).toEqual([["passed", "/api/org/leads/planner/learnings/remove"]]);
  });

  // @covers FR-01.71
  it("a removal whose line changed since is 412 with the current lines, and nothing is reported as removed", async () => {
    const current = { lines: [lineOf(1)], unfolded: 1, listHash: LIST_HASH };
    const { hono } = app([contractReply(), { stdout: { ...refusal("conflict", { current }), command: "learning remove" }, code: 4 }]);
    const res = await post(hono, "remove", { line: 2, hash: hashOf(2) });
    expect(res.status).toBe(412);
    expect(await res.json()).toEqual({ error: "conflict", current });
  });
});

describe("the learning-line routes' guards", () => {
  // @covers FR-01.71
  it("refuse without a same-origin browser request from a trusted origin, before any CLI call, and audit the refusal", async () => {
    const { hono, calls, audit } = app([]);
    for (const verb of ["edit", "remove"] as const) {
      const body = { line: 1, hash: hashOf(1), text: "words" };
      const noProof = await post(hono, verb, body, { ...JSON_HEADERS });
      expect(noProof.status).toBe(403);
      expect(await noProof.json()).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
      expect((await post(hono, verb, body, { ...BROWSER, origin: "https://evil.example" })).status).toBe(403);
      expect((await post(hono, verb, body, { ...BROWSER, "sec-fetch-site": "cross-site" })).status).toBe(403);
      expect((await post(hono, verb, body, { ...BROWSER, "content-type": "text/plain" })).status).toBe(415);
    }
    expect(calls).toHaveLength(0);
    expect(audit.map((e) => e.outcome)).toEqual(["refused", "refused", "refused", "passed", "refused", "refused", "refused", "passed"]);
  });

  // @covers FR-01.71
  it("refuse a non-chart or archived assistant (403), a malformed id (400) and a host outside the allowlist, before any CLI call", async () => {
    const runOperatorCli = vi.fn();
    const hono = new Hono();
    registerLearningLineRoutes(hono, {
      leadsRoot,
      honoHost: "127.0.0.1",
      leadwrightCheckoutRoot: CHECKOUT,
      operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
      runOperatorCli,
    });
    const body = { line: 1, hash: hashOf(1) };
    expect((await post(hono, "remove", body, BROWSER, "old")).status).toBe(403);
    expect((await post(hono, "remove", body, BROWSER, "nobody")).status).toBe(403);
    expect((await post(hono, "remove", body, BROWSER, "-x")).status).toBe(400);
    expect((await post(app([]).hono, "remove", body, BROWSER)).status).not.toBe(403);
    expect((await post(app([], "0.0.0.0").hono, "remove", body)).status).toBe(403);
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("say the operator secret is unavailable (503) without naming the secret file", async () => {
    const { spawn } = scriptedSpawn([contractReply()]);
    const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
      runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps: { ...secretDeps, readFileSync: () => { throw Object.assign(new Error("ENOENT C:/home/.leadwright-secrets/operator.secret"), { code: "ENOENT" }); } } });
    const hono = new Hono();
    registerLearningLineRoutes(hono, {
      leadsRoot,
      honoHost: "127.0.0.1",
      leadwrightCheckoutRoot: CHECKOUT,
      operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
      runOperatorCli,
    });
    const res = await post(hono, "remove", { line: 1, hash: hashOf(1) });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text).error).toBe("operator_secret_unavailable");
    expect(text).not.toContain("operator.secret");
  });
});
