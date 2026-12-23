/*
 * org-skill-write.test.ts — the operator saves a SKILL.md (FR-01.81):
 * `leadwright skill write <id> --if-match <hash>` through the real CLI client
 * over a scripted spawn, behind the operator-route guard. Every test has its
 * own temp leadsRoot; nothing starts Leadwright.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerSkillWriteRoute, SKILL_WRITE_TIMEOUT_MS } from "../org-skill-write.js";
import { runLeadwrightOperatorCli, type RunLeadwrightOperatorCliOptions } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const HASH = "a".repeat(64);
const NEXT_HASH = "b".repeat(64);
const TEXT = "\uFEFF---\r\nname: planner\r\n---\r\n\r\n<!-- note -->\r\nPlan äöü.\r\n";

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-skill-write-"));
  writeLeadwrightState(
    leadsRoot,
    leadwrightStateDoc({ planner: makeAssistant("planner"), old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }) }),
  );
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

function app(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const options: RunLeadwrightOperatorCliOptions[] = [];
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, o) => {
    options.push(o ?? {});
    return runLeadwrightOperatorCli(root, args, { ...o, spawn: spawn as never, secretDeps });
  };
  const audit: OperatorRouteAuditEntry[] = [];
  const hono = new Hono();
  registerSkillWriteRoute(hono, {
    leadsRoot,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: (e) => audit.push(e) }),
    runOperatorCli,
  });
  return { hono, calls, audit, options };
}

const post = (hono: Hono, body: unknown, headers: Record<string, string> = BROWSER, id = "planner") =>
  hono.request(`/api/org/leads/${id}/skill/write`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

const BODY = { skill: "planner", hash: HASH, text: TEXT };
const backupUsage = "skill backup <id> --stdin";
const backupCapable = (): Scripted => {
  const reply = contractReply();
  return { ...reply, stdout: { ...(reply.stdout as object), commands: [backupUsage] } };
};

const postBackup = (hono: Hono, body: object, headers: Record<string, string> = BROWSER) =>
  hono.request("/api/org/leads/planner/skill/backup", { method: "POST", headers, body: JSON.stringify(body) });

it("guards and validates skill backup reads and restores before calling Leadwright", async () => { // @covers FR-01.81
  const directory = "C:/skills/.leadwright-skill-backup-000000";
  const result = { contractVersion: 2, ok: true, command: "skill backup", id: "planner", skill: "planner",
    affected: ["planner"], backupDirectory: directory, token: HASH, contents: "private" };
  const { hono, calls, options } = app([backupCapable(), { stdout: result, code: 0 }, backupCapable(),
    { stdout: { ...result, token: null }, code: 0 }]);
  expect((await postBackup(hono, { action: "restore", token: HASH, path: directory })).status).toBe(400);
  expect((await postBackup(hono, { action: "status" }, { ...BROWSER, origin: "https://elsewhere.invalid", "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect(calls).toHaveLength(0);
  const status = await postBackup(hono, { action: "status" });
  expect(status.headers.get("cache-control")).toBe("no-store");
  expect(await status.json()).toEqual({ skill: "planner", affected: ["planner"], backupDirectory: directory, token: HASH });
  expect((await postBackup(hono, { action: "restore", token: HASH })).status).toBe(200);
  expect(options[1]?.input).toEqual({ backup: { action: "restore", token: HASH } });
});

it("refuses an unprotected write on an older CLI before sending the draft", async () => { // @covers FR-01.81
  const { hono, calls } = app([contractReply()]);
  const reply = await post(hono, BODY);
  expect(reply.status).toBe(503);
  expect(await reply.json()).toEqual({ error: "skill_backup_update_needed" });
  expect(calls.map((call) => call.args.slice(1))).toEqual([["contract"]]);
});


const success = (extra: Record<string, unknown> = {}) => ({
  contractVersion: 2,
  ok: true,
  command: "skill write",
  id: "planner",
  skill: "planner",
  skillMdPath: "C:/skills/planner/SKILL.md",
  previousHash: HASH,
  hash: NEXT_HASH,
  changed: true,
  warnings: [
    { code: "permission-keys-changed", keys: ["allowed-tools"], message: "the frontmatter changed allowed-tools" },
    { code: "skill-shared", assistants: ["writer"], message: "the same SKILL.md is the skill of writer too" },
  ],
  check: {
    ran: true,
    findings: { skill: "planner", findings: [{ limit: "body-max-lines", kind: "hard", detail: "600 lines" }], inventory: [{ file: "C:/skills/x" }] },
    score: {},
    intent: {},
    control: { underControl: true, changedSinceControl: true, lines: ["C:/skills/planner/test.py failed"], durationMs: 1 },
    steps: [],
    superseded: false,
    durationMs: 2,
  },
  ...extra,
});

const refused = (code: Parameters<typeof refusal>[0], extra: Record<string, unknown> = {}) => ({ ...refusal(code, extra), command: "skill write" });

describe("POST /api/org/leads/:leadId/skill/write", () => {
  // @covers FR-01.81
  it("passes the loaded hash and the exact text on, secret on stdin only, with a deadline past the skill check, and answers no host path", async () => {
    const { hono, calls, audit, options } = app([backupCapable(), { stdout: success(), code: 0 }]);
    const res = await post(hono, BODY);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      hash: NEXT_HASH,
      changed: true,
      warnings: [
        { code: "permission-keys-changed", message: "the frontmatter changed allowed-tools", keys: ["allowed-tools"], assistants: [] },
        { code: "skill-shared", message: "the same SKILL.md is the skill of writer too", keys: [], assistants: ["writer"] },
      ],
      check: { ran: true, reason: null, findings: [{ limit: "body-max-lines", kind: "hard", detail: "600 lines" }], underControl: true, changedSinceControl: true, superseded: false },
    });
    expect(text).not.toContain("C:/");
    expect(text).not.toContain(SECRET);
    expect(calls.map((c) => c.args.slice(1))).toEqual([["contract"], ["skill", "write", "planner", "--if-match", HASH, "--stdin"]]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ text: TEXT, operatorSecret: SECRET });
    expect(calls[1].args.join(" ")).not.toContain(SECRET);
    expect(options[0].timeoutMs).toBe(SKILL_WRITE_TIMEOUT_MS);
    expect(SKILL_WRITE_TIMEOUT_MS).toBeGreaterThanOrEqual(150_000);
    expect(audit[0]).toMatchObject({ outcome: "passed", path: "/api/org/leads/planner/skill/write" });
  });

  // @covers FR-01.81
  it("a check that did not run keeps the success and forwards only its slug; a drifted check never turns a done write into an error", async () => {
    const notRun = success({ warnings: [], check: { ran: false, reason: "skill-check-timeout", message: "C:/sc/control.py hung", durationMs: 1 } });
    const drifted = success({ warnings: "?", check: 7 });
    const { hono } = app([backupCapable(), { stdout: notRun, code: 0 }, backupCapable(), { stdout: drifted, code: 0 }]);
    const first = await (await post(hono, BODY)).text();
    expect(first).not.toContain("C:/");
    expect(JSON.parse(first).check).toMatchObject({ ran: false, reason: "skill-check-timeout" });
    const second = await post(hono, BODY);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ warnings: [], check: { ran: false, reason: "skill-check-output-invalid" } });
  });

  // @covers FR-01.81
  it("a changed file is 412 with the file as it is now", async () => {
    const current = { hash: NEXT_HASH, text: "now\r\n" };
    const { hono } = app([backupCapable(), { stdout: refused("conflict", { current }), code: 4 }]);
    const res = await post(hono, BODY);
    expect(res.status).toBe(412);
    expect(await res.json()).toEqual({ error: "conflict", current });
  });

  // @covers FR-01.81
  it.each(["skill-frontmatter-invalid", "skill-name-changed"])("%s keeps Leadwright's sentence, which names the line", async (reason) => {
    const message = "the new SKILL.md is refused: the frontmatter is not valid YAML (BAD_INDENT at line 3)";
    const { hono } = app([backupCapable(), { stdout: refused("validation", { reason, message }), code: 3 }]);
    const res = await post(hono, BODY);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "validation", reason, message });
  });

  // @covers FR-01.81
  it.each([
    ["validation", 3, { reason: "skill-md-too-large" }, 422, { error: "validation", reason: "skill-md-too-large" }],
    ["denied", 5, { reason: "skill-md-linked" }, 403, { error: "denied", reason: "skill-md-linked" }],
    ["not-found", 6, { reason: "skill-not-found" }, 404, { error: "not_found", reason: "skill-not-found" }],
    ["busy", 8, {}, 409, { error: "busy" }],
    ["failed", 1, { applied: true }, 502, { error: "leadwright_failed", applied: true, outcomeUnknown: false }],
  ] as const)("maps %s without the CLI's message", async (code, exit, extra, status, expected) => {
    const { hono } = app([backupCapable(), { stdout: refused(code, { ...extra, message: "failed at C:/skills/planner" }), code: exit }]);
    const res = await post(hono, BODY);
    expect(res.status).toBe(status);
    const text = await res.text();
    expect(text).not.toContain("C:/");
    expect(JSON.parse(text)).toEqual(expected);
  });

  // @covers FR-01.81
  it("lets the largest SKILL.md Leadwright accepts through the body cap", async () => {
    const { hono, calls } = app([backupCapable(), { stdout: success(), code: 0 }]);
    const text = "\u0001".repeat(128 * 1024); // 6 bytes each once JSON-escaped, the worst case
    expect((await post(hono, { ...BODY, text })).status).toBe(200);
    expect(JSON.parse(calls[1].stdin).text).toBe(text);
  });

  // @covers FR-01.81
  it("an unreadable success reply says the outcome is unknown", async () => {
    const { hono } = app([backupCapable(), { stdout: success({ hash: "nope" }), code: 0 }]);
    const res = await post(hono, BODY);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
  });

  // @covers FR-01.81
  it("runs nothing for another skill than the one loaded, a bad body, an oversized body, or an assistant not on the chart", async () => {
    const { hono, calls } = app([]);
    const moved = await post(hono, { ...BODY, skill: "other" });
    expect(moved.status).toBe(409);
    expect(await moved.json()).toEqual({ error: "skill_changed" });
    for (const bad of [{ ...BODY, hash: "A".repeat(64) }, { ...BODY, hash: "--config" }, { ...BODY, text: 1 }, { ...BODY, skill: "" }]) {
      expect((await post(hono, bad)).status).toBe(400);
    }
    expect((await post(hono, "not json")).status).toBe(400);
    expect((await post(hono, { ...BODY, text: "x".repeat(900 * 1024) })).status).toBe(413);
    expect((await post(hono, BODY, BROWSER, "old")).status).toBe(403);
    expect((await post(hono, BODY, BROWSER, "nobody")).status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.81
  it("refuses without a same-origin browser request from a trusted origin, before any CLI call, and audits it", async () => {
    const { hono, calls, audit } = app([]);
    expect((await post(hono, BODY, { "content-type": "application/json" })).status).toBe(403);
    expect((await post(hono, BODY, { ...BROWSER, origin: "https://evil.example" })).status).toBe(403);
    expect((await post(hono, BODY, { ...BROWSER, "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post(hono, BODY, { ...BROWSER, "content-type": "text/plain" })).status).toBe(415);
    expect(calls).toHaveLength(0);
    expect(audit.filter((e) => e.outcome === "refused")).toHaveLength(3);
  });
});
