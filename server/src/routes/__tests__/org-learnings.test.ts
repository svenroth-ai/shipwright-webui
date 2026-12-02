/*
 * org-learnings.test.ts — fold an assistant's learnings and the Inbox's fold
 * reminder (assistant-sessions WU 10, AS-16, decision 10): the list through
 * `leadwright learning list`, the operator's fold through `leadwright
 * learning fold --if-match <listHash>` behind the operator-route guard, and
 * the open `learning_fold` items of Leadwright's state file. The CLI is WU
 * B2's real client over a scripted spawn; every test writes into its own temp
 * leadsRoot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { createOrgApiRouter } from "../org.js";
import { createCliReadLimiter } from "../org-cli-read-gate.js";
import { registerLearningFoldRoute, registerLearningRoutes } from "../org-learnings.js";
import { runLeadwrightCli, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner" }),
  writer: makeAssistant("writer", { name: "Content writer", status: "inactive" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

const HASH = "0123456789abcdef";
const NEW_HASH = "fedcba9876543210";
const line = (n: number, folded: boolean) => ({ line: n, text: `- 2026-11-0${n}: learned thing ${n} → task-${n}`, hash: `${n}`.repeat(16).slice(0, 16), valid: true, folded });

function listReply(command: "learning list" | "learning fold", folded: boolean, count = 5) {
  const lines = Array.from({ length: count }, (_, i) => line(i + 1, folded));
  return {
    contractVersion: 1,
    ok: true,
    command,
    id: "planner",
    lines,
    unfolded: folded ? 0 : count,
    listHash: folded ? NEW_HASH : HASH,
    remind: !folded && count >= 5,
    item: folded ? null : "item-1",
    path: "C:/leads/planner/learnings.md",
    ...(command === "learning fold" ? { folded: folded ? lines : [], changed: true } : {}),
  };
}

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-learnings-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

function write(extra: Record<string, unknown> = {}) {
  writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), ...extra });
}

function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runCli: typeof runLeadwrightCli = (root, args, options) => runLeadwrightCli(root, args, { ...options, spawn: spawn as never });
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
    runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  return { runCli, runOperatorCli, calls };
}

const JSON_HEADERS = { "content-type": "application/json" };
const BROWSER = { ...JSON_HEADERS, "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

describe("POST /api/org/leads/:leadId/learnings/list — `leadwright learning list`", () => {
  function app(runCli?: typeof runLeadwrightCli, { configured = true } = {}) {
    const hono = new Hono();
    registerLearningRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: configured ? CHECKOUT : undefined, runCli });
    return hono;
  }

  // @covers FR-01.71
  it("runs `learning list <id>` with no secret and returns each line's folded flag, unfolded, listHash and remind, never the host path", async () => {
    write();
    const { runCli, calls } = scripted([{ stdout: listReply("learning list", false), code: 0 }]);
    const res = await app(runCli).request("/api/org/leads/planner/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      lines: listReply("learning list", false).lines.map(({ line: n, text, hash, valid, folded }) => ({ line: n, text, hash, valid, folded })),
      unfolded: 5,
      listHash: HASH,
      remind: true,
    });
    expect(JSON.stringify(body)).not.toContain("C:/leads");
    expect(calls[0].args.slice(1)).toEqual(["learning", "list", "planner"]);
    expect(calls[0].stdin).toBe("");
    expect((calls[0].options.env as Record<string, string>).LEADWRIGHT_LEADS_ROOT).toBe(leadsRoot);
  });

  // @covers FR-01.71
  it("refuses a reply without a usable list hash or with a malformed line (502), and an unset checkout (503)", async () => {
    write();
    const bad = scripted([{ stdout: { ...listReply("learning list", false), listHash: "nope" }, code: 0 }]);
    expect((await app(bad.runCli).request("/api/org/leads/planner/learnings/list", { method: "POST" })).status).toBe(502);
    const badLine = scripted([{ stdout: { ...listReply("learning list", false), lines: [{ line: 0, text: "x", hash: HASH, valid: true, folded: false }] }, code: 0 }]);
    expect((await app(badLine.runCli).request("/api/org/leads/planner/learnings/list", { method: "POST" })).status).toBe(502);
    // WU 14C: a line without its hash cannot be edited or removed, so the whole list is refused rather than shown half-usable.
    const noHash = scripted([{ stdout: { ...listReply("learning list", false), lines: [{ line: 1, text: "x", valid: true, folded: false }] }, code: 0 }]);
    expect((await app(noHash.runCli).request("/api/org/leads/planner/learnings/list", { method: "POST" })).status).toBe(502);
    const res = await app(undefined, { configured: false }).request("/api/org/leads/planner/learnings/list", { method: "POST" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "leadwright_not_configured" });
  });

  // @covers FR-01.71
  it("runs the list through the shared read limiter: concurrent lists of one assistant share one process, and past the cap the answer is 429 (WU 14C)", async () => {
    write();
    const { runCli, calls } = scripted([{ stdout: listReply("learning list", false), code: 0 }]);
    const hono = new Hono();
    registerLearningRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, runCli, cliReads: createCliReadLimiter(1) });
    const post = () => hono.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    const [a, b] = await Promise.all([post(), post()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(calls).toHaveLength(1);

    write({ assistants: { ...ASSISTANTS, other: makeAssistant("other") } });
    const slow = new Promise<never>(() => {});
    const busyRun = vi.fn(() => slow);
    const full = new Hono();
    const limiter = createCliReadLimiter(1);
    registerLearningRoutes(full, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, runCli: busyRun as never, cliReads: limiter });
    void full.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    await new Promise((r) => setImmediate(r));
    const refused = await full.request("/api/org/leads/other/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "leadwright_busy", retryable: true });
    expect(busyRun).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("never runs the CLI for an archived, unknown or malformed assistant id", async () => {
    write();
    const runCli = vi.fn();
    expect((await app(runCli).request("/api/org/leads/old/learnings/list", { method: "POST" })).status).toBe(403);
    expect((await app(runCli).request("/api/org/leads/nobody/learnings/list", { method: "POST" })).status).toBe(403);
    expect((await app(runCli).request("/api/org/leads/-x/learnings/list", { method: "POST" })).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("is mounted on the /api/org router behind its write guard: a cross-site or non-JSON POST is refused before the CLI", async () => {
    write();
    const router = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const crossSite = await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: { ...JSON_HEADERS, "sec-fetch-site": "cross-site" } });
    expect(crossSite.status).toBe(403);
    const sameSite = await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: { ...JSON_HEADERS, "sec-fetch-site": "same-site" } });
    expect(sameSite.status).toBe(403);
    const plain = await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: { "content-type": "text/plain" } });
    expect(plain.status).toBe(415);
    // A same-origin JSON POST reaches the route (no checkout configured here: 503, not a guard refusal).
    expect((await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: BROWSER, body: "{}" })).status).toBe(503);
  });
});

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
