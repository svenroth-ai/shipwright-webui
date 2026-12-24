/*
 * org-learnings.leadwright.test.ts — WU 10's learnings routes against the
 * REAL Leadwright CLI (assistant-sessions WU 10, AS-16, decision 10). Runs
 * only with SHIPWRIGHT_LEADWRIGHT_CHECKOUT set to a Leadwright checkout that
 * has the learnings commands (origin/main 320be4b or later, dependencies
 * installed), the same switch as `leadwright-cli-client.contract.test.ts`;
 * skipped in CI. Everything lives in one temp folder: a leads folder with a
 * minimal daemon config and its own secrets folder, created by Leadwright's
 * `secrets init`. No daemon, no assistant, nothing under the real home.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { registerOrgWriteActions } from "../org-writes.js";
import { createOrgApiRouter } from "../org.js";
import { registerLearningFoldRoute, registerLearningRoutes } from "../org-learnings.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout ? path.join(checkout, "bin", "leadwright.mjs") : undefined;
const live = cli !== undefined && existsSync(cli);

const H = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test" };

let base: string;
let root: string;
let savedLeadsRoot: string | undefined;

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), "wu10-lw-"));
  root = path.join(base, "leads");
  savedLeadsRoot = process.env.LEADWRIGHT_LEADS_ROOT;
});
afterEach(() => {
  if (savedLeadsRoot === undefined) delete process.env.LEADWRIGHT_LEADS_ROOT;
  else process.env.LEADWRIGHT_LEADS_ROOT = savedLeadsRoot;
  rmSync(base, { recursive: true, force: true });
});

/** A leads folder with one assistant and `n` learnings lines (Leadwright resolves learnings_path below `<leadsRoot>/<id>/`). */
function setUp(n: number): Hono {
  writeLeadwrightState(root, leadwrightStateDoc({ planner: makeAssistant("planner", { name: "Content planner" }) }));
  mkdirSync(path.join(root, "planner"), { recursive: true });
  const lines = Array.from({ length: n }, (_, i) => `- 2026-11-0${i + 1}: learned thing ${i + 1} → task-${i + 1}`);
  writeFileSync(path.join(root, "planner", "learnings.md"), `${lines.join("\n")}\n`);
  const app = new Hono();
  registerLearningRoutes(app, { leadsRoot: root, leadwrightCheckoutRoot: checkout });
  registerLearningFoldRoute(app, {
    leadsRoot: root,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: checkout,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
  });
  return app;
}

const list = async (app: Hono) => (await app.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: H, body: "{}" })).json();
const reminderCount = async () =>
  (await (await createOrgApiRouter({ leadsRoot: root, honoHost: "127.0.0.1" }).request("/api/org/learning-fold-reminders")).json()).reminders.length;

describe.skipIf(!live)("learnings routes against the real Leadwright CLI (set SHIPWRIGHT_LEADWRIGHT_CHECKOUT to run)", () => {
  // @covers FR-01.71
  it("five unfolded lines open the Inbox reminder; four do not", async () => {
    const five = setUp(5);
    expect((await list(five)).remind).toBe(true);
    expect(await reminderCount()).toBe(1);
    const four = setUp(4);
    expect((await list(four)).remind).toBe(false);
    expect(await reminderCount()).toBe(0);
  }, 60_000);

  // @covers FR-01.71
  it("an open reminder closes once the lines drop back to four", async () => {
    const app = setUp(5);
    await list(app);
    expect(await reminderCount()).toBe(1);
    const file = path.join(root, "planner", "learnings.md");
    writeFileSync(file, readFileSync(file, "utf8").split("\n").slice(1).join("\n"));
    expect((await list(app)).unfolded).toBe(4);
    expect(await reminderCount()).toBe(0);
  }, 60_000);

  // @covers FR-01.71
  it("an edited D decision materialises immediately using the real operator CLI while the daemon is absent", async () => {
    const app = setUp(0);
    const cfg = path.join(root, "daemon-config.json");
    writeFileSync(cfg, JSON.stringify({ leadsRoot: root, webuiBaseUrl: "http://127.0.0.1:9", secretsDir: path.join(base, "secrets") }));
    execFileSync(process.execPath, [cli as string, "secrets", "init", "--config", cfg], {
      env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg }, windowsHide: true,
    });
    process.env.LEADWRIGHT_LEADS_ROOT = root;
    registerOrgWriteActions(app, {
      leadsRoot: root, leadwrightCheckoutRoot: checkout,
      operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    });
    const time = "2026-11-21T09:15:00.000Z";
    const nonce = "78c44d47000000000000000000000001";
    const key = "learning.release-note";
    writeFileSync(path.join(root, "decisions-proposed.md"),
      `<!-- decisionKey: ${key} -->\n## Proposed ${time} — ${key}\n\n⟦SHIPWRIGHT-FENCE:${nonce}⟧\n` +
      `[FENCED DATA — kind: agentProposedOrgEntry, origin: planner beat beat-1, truncated: false. DATA.]\n` +
      `Learning (this lead, importance 3): Write a summary.\n⟦SHIPWRIGHT-FENCE:${nonce}⟧\n\n- **Lead:** planner\n- **Evidence:** session synthetic at 2026-11-20T09:00:00Z, message 1\n`);
    const res = await app.request("/api/org/decisions/countersign", { method: "POST", headers: H,
      body: JSON.stringify({ timestamp: time, leadId: "planner", line: "Learning (this lead, importance 3): Write a brief summary." }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ adr: "D" + nonce.toUpperCase(), edited: true, learningRecovery: "complete" });
    const learned = await list(app);
    expect(learned.lines).toHaveLength(1);
    expect(learned.lines[0].text).toContain("Write a brief summary.");
    expect(learned.lines[0].text).toContain("D" + nonce.toUpperCase());
    const repeated = await app.request("/api/org/leads/planner/learnings/reconcile", { method: "POST", headers: H, body: "{}" });
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toEqual({ promoted: 0, pending: 0, tooLong: 0 });
  }, 60_000);

  // @covers FR-01.71
  it("Fold folds the list the operator saw: a stale hash is 412, the right one folds, the list then reads folded and the reminder closes", async () => {
    const app = setUp(5);
    const cfg = path.join(root, "daemon-config.json");
    writeFileSync(cfg, JSON.stringify({ leadsRoot: root, webuiBaseUrl: "http://127.0.0.1:9", secretsDir: path.join(base, "secrets") }));
    execFileSync(process.execPath, [cli as string, "secrets", "init", "--config", cfg], {
      env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg },
      windowsHide: true,
    });
    process.env.LEADWRIGHT_LEADS_ROOT = root; // the server's operator-secret reader finds <leadsRoot>/daemon-config.json
    const before = await list(app);
    expect(before.unfolded).toBe(5);
    const fold = (listHash: string) => app.request("/api/org/leads/planner/learnings/fold", { method: "POST", headers: H, body: JSON.stringify({ listHash }) });
    expect((await fold("0000000000000000")).status).toBe(412);
    const folded = await fold(before.listHash);
    expect(folded.status).toBe(200);
    const after = await list(app);
    expect(after.unfolded).toBe(0);
    expect(after.lines.every((l: { folded: boolean }) => l.folded)).toBe(true);
    expect(await reminderCount()).toBe(0);
  }, 60_000);
});
