/*
 * org-assistant-edit.leadwright.test.ts — WU 9B's edit route against the
 * REAL Leadwright CLI (assistant-sessions WU 9B, AS-14). Runs only with
 * SHIPWRIGHT_LEADWRIGHT_CHECKOUT set to a Leadwright checkout that has
 * `state update --group` (origin/main 99da696 or later, dependencies
 * installed), the same switch as org-approvals.leadwright.test.ts; skipped in
 * CI. Everything lives in one temp folder: a leads folder with a minimal
 * daemon config and its own secrets folder created by Leadwright's
 * `secrets init`. No daemon, no assistant, nothing under the real home.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { registerAssistantEditRoutes, settingsSnapshot } from "../org-assistant-edit.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { createSkillCheckLedger, type SkillCheckLedger } from "../../core/skill-check-ledger.js";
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
  base = mkdtempSync(path.join(tmpdir(), "wu9b-lw-"));
  root = path.join(base, "leads");
  savedLeadsRoot = process.env.LEADWRIGHT_LEADS_ROOT;
});
afterEach(() => {
  if (savedLeadsRoot === undefined) delete process.env.LEADWRIGHT_LEADS_ROOT;
  else process.env.LEADWRIGHT_LEADS_ROOT = savedLeadsRoot;
  rmSync(base, { recursive: true, force: true });
});

function setUp(ledger: SkillCheckLedger = createSkillCheckLedger()): Hono {
  writeLeadwrightState(
    root,
    leadwrightStateDoc({
      planner: makeAssistant("planner", { name: "Content planner", stage: "proposes", output: { name: "content plan", check: "checks/plan.py" } }),
      writer: makeAssistant("writer", { name: "Content writer", stage: "acts", reports_to: "planner" }),
    }),
  );
  const cfg = path.join(root, "daemon-config.json");
  writeFileSync(cfg, JSON.stringify({ leadsRoot: root, webuiBaseUrl: "http://127.0.0.1:9", secretsDir: path.join(base, "secrets") }));
  execFileSync(process.execPath, [cli as string, "secrets", "init", "--config", cfg], {
    env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg },
    windowsHide: true,
  });
  process.env.LEADWRIGHT_LEADS_ROOT = root;
  const app = new Hono();
  registerAssistantEditRoutes(app, {
    leadsRoot: root,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: checkout,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    skillCheckLedger: ledger,
  });
  return app;
}

type Record_ = { rev: number; wake: unknown; output: Record<string, unknown>; budget?: Record<string, unknown>; readRoots: string[]; writeRoots: string[]; approver: string; stage: string; status: string; skill: string };
const assistant = (id: string) => (JSON.parse(readFileSync(path.join(root, "leadwright.json"), "utf8")) as { assistants: Record<string, Record_> }).assistants[id]!;
const save = (app: Hono, id: string, group: string, rev: number, change: unknown) =>
  app.request(`/api/org/leads/${id}/settings/${group}`, { method: "POST", headers: H, body: JSON.stringify({ rev, change }) });

describe.skipIf(!live)("assistant edit route against the real Leadwright CLI (set SHIPWRIGHT_LEADWRIGHT_CHECKOUT to run)", () => {
  // @covers FR-01.71
  it("updates only the learning priority, rejects stale changes and supports clearing", async () => {
    const app = setUp();
    const before = assistant("planner");
    const res = await save(app, "planner", "focus", before.rev, { watcherFocus: "Release edits" });
    expect(res.status, await res.clone().text()).toBe(200);
    const now = assistant("planner");
    expect(now).toMatchObject({ watcherFocus: "Release edits", skill: before.skill, stage: before.stage });
    expect((await save(app, "planner", "focus", before.rev, { watcherFocus: "" })).status).toBe(412);
    expect((await save(app, "planner", "focus", now.rev, { watcherFocus: "", skill: "other" })).status).toBe(400);
    expect((await save(app, "planner", "focus", now.rev, { watcherFocus: "" })).status).toBe(200);
    expect(assistant("planner")).toMatchObject({ watcherFocus: "" });
  }, 90_000);

  // @covers FR-01.71
  it("wake + output round trip: the state file holds the new wake and name, the output keeps its check, the rev moves on", async () => {
    const app = setUp();
    const before = assistant("planner").rev;
    const res = await save(app, "planner", "wake-output", before, { wake: { event: { type: "output_approved", from: "writer" } }, outputName: "weekly plan" });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await res.json();
    const now = assistant("planner");
    expect(body).toEqual({ id: "planner", rev: now.rev, changed: true });
    expect(now.rev).toBeGreaterThan(before);
    expect(now.wake).toEqual({ event: { type: "output_approved", from: "writer" } });
    expect(now.output).toMatchObject({ name: "weekly plan", check: "checks/plan.py" });
  }, 90_000);

  // @covers FR-01.71
  it("Leadwright's own If-Match: a stale rev is exit 4 with error.current, which the route projects to a usable snapshot", async () => {
    setUp();
    const rev = assistant("planner").rev;
    const outcome = await runLeadwrightOperatorCli(checkout, ["state", "update", "planner", "--group", "stage", "--if-match", String(rev + 7)], { leadsRoot: root, input: { change: { stage: "acts" } } });
    expect(outcome.kind).toBe("refused");
    if (outcome.kind !== "refused") return;
    expect(outcome.exit).toBe("conflict");
    expect(settingsSnapshot(outcome.reply.error?.current)).toMatchObject({ rev, stage: "proposes", output: "content plan" });
    expect(assistant("planner").stage).toBe("proposes");
  }, 90_000);

  // @covers FR-01.71
  it("a first budget sends only the window and usd; Leadwright accepts it and fills its thresholds; null is no cap", async () => {
    const app = setUp();
    const r1 = await save(app, "writer", "budget", assistant("writer").rev, { usd: 12 });
    expect(r1.status, await r1.clone().text()).toBe(200);
    expect(assistant("writer").budget).toMatchObject({ window: "rolling-7d", usd: 12 });
    const r2 = await save(app, "writer", "budget", assistant("writer").rev, { usd: null });
    expect(r2.status, await r2.clone().text()).toBe(200);
    expect(assistant("writer").budget?.usd).toBeNull();
  }, 90_000);

  // @covers FR-01.71
  it("roots, approver, stage and status (archived) are accepted as the route sends them", async () => {
    const app = setUp();
    const folder = path.join(base, "content");
    const steps: Array<[string, string, unknown, (r: Record_) => void]> = [
      ["writer", "roots", { readRoots: [folder], writeRoots: [folder] }, (r) => expect(r.readRoots).toEqual([folder])],
      ["writer", "approver", { approver: "planner" }, (r) => expect(r.approver).toBe("planner")],
      ["writer", "stage", { stage: "proposes" }, (r) => expect(r.stage).toBe("proposes")],
      ["writer", "status", { status: "archived" }, (r) => expect(r.status).toBe("archived")],
    ];
    for (const [id, group, change, check] of steps) {
      const res = await save(app, id, group, assistant(id).rev, change);
      expect(res.status, `${group}: ${await res.clone().text()}`).toBe(200);
      check(assistant(id));
    }
  }, 180_000);

  // @covers FR-01.71
  it("a checked skill name Leadwright cannot resolve (no skillRoots) is refused by Leadwright too and nothing changes", async () => {
    const ledger = createSkillCheckLedger();
    ledger.record("content-writer");
    const app = setUp(ledger);
    const res = await save(app, "planner", "skill", assistant("planner").rev, { skill: "content-writer" });
    const body = await res.json();
    // Since Leadwright f67d6d6 (the declared minimum) the CLI resolves the name itself.
    expect(res.status, JSON.stringify(body)).toBe(422);
    expect(body).toMatchObject({ reason: "skill-roots-empty" });
    expect(assistant("planner").skill).toBe("planner");
  }, 90_000);
});
