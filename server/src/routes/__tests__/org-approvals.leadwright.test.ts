/*
 * org-approvals.leadwright.test.ts — WU 6's approval routes against the REAL
 * Leadwright CLI (assistant-sessions WU 6, AS-15). Runs only with
 * SHIPWRIGHT_LEADWRIGHT_CHECKOUT set to a Leadwright checkout that has the
 * `item` commands (origin/main 99da696 or later, dependencies installed), the
 * same switch as org-learnings.leadwright.test.ts; skipped in CI. Everything
 * lives in one temp folder: a leads folder with a minimal daemon config and
 * its own secrets folder created by Leadwright's `secrets init`. No daemon,
 * no assistant, nothing under the real home.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { registerApprovalRoutes } from "../org-approvals.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout ? path.join(checkout, "bin", "leadwright.mjs") : undefined;
const live = cli !== undefined && existsSync(cli);

const H = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test" };
const AT = "2026-12-02T10:00:00Z";

let base: string;
let root: string;
let savedLeadsRoot: string | undefined;

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), "wu6-lw-"));
  root = path.join(base, "leads");
  savedLeadsRoot = process.env.LEADWRIGHT_LEADS_ROOT;
});
afterEach(() => {
  if (savedLeadsRoot === undefined) delete process.env.LEADWRIGHT_LEADS_ROOT;
  else process.env.LEADWRIGHT_LEADS_ROOT = savedLeadsRoot;
  rmSync(base, { recursive: true, force: true });
});

function setUp(): Hono {
  const output = (name: string) => ({ rev: 2, assistant: "planner", name, ref: `plans/${name}.md`, status: "proposed", at: AT });
  const item = (ref: string) => ({ rev: 1, kind: "output_approval", assistant: "planner", ref, at: AT, state: "open" });
  writeLeadwrightState(root, {
    ...leadwrightStateDoc({
      planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }),
      writer: makeAssistant("writer", { name: "Content writer", stage: "acts", approver: "planner", reports_to: "planner" }),
    }),
    outputs: { "out-a": output("a"), "out-b": output("b") },
    items: { "item-a": item("out-a"), "item-b": item("out-b") },
  });
  const cfg = path.join(root, "daemon-config.json");
  writeFileSync(cfg, JSON.stringify({ leadsRoot: root, webuiBaseUrl: "http://127.0.0.1:9", secretsDir: path.join(base, "secrets") }));
  execFileSync(process.execPath, [cli as string, "secrets", "init", "--config", cfg], {
    env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg },
    windowsHide: true,
  });
  process.env.LEADWRIGHT_LEADS_ROOT = root;
  const app = new Hono();
  registerApprovalRoutes(app, {
    leadsRoot: root,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: checkout,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
  });
  return app;
}

const post = (app: Hono, route: string, body: unknown) => app.request(route, { method: "POST", headers: H, body: JSON.stringify(body) });
const state = () => JSON.parse(readFileSync(path.join(root, "leadwright.json"), "utf8")) as { items: Record<string, { state: string }>; outputs: Record<string, { status: string }> };

describe.skipIf(!live)("approval routes against the real Leadwright CLI (set SHIPWRIGHT_LEADWRIGHT_CHECKOUT to run)", () => {
  // @covers FR-01.71
  it("approve reads approved in the state file; decline with a reason that starts with -- is taken as a value and rejects the output", async () => {
    const app = setUp();
    const approved = await post(app, "/api/org/items/item-a/approve", {});
    expect(approved.status).toBe(200);
    expect(state().items["item-a"]?.state).toBe("approved");
    expect(state().outputs["out-a"]?.status).toBe("approved");
    const declined = await post(app, "/api/org/items/item-b/decline", { reason: "--not an option" });
    expect(declined.status).toBe(200);
    expect(state().items["item-b"]?.state).toBe("declined");
    expect(state().outputs["out-b"]?.status).toBe("rejected");
  }, 90_000);

  // @covers FR-01.71
  it("a refusal returns Leadwright's reason and changes nothing: an item that is not open", async () => {
    const app = setUp();
    expect((await post(app, "/api/org/items/item-a/approve", {})).status).toBe(200);
    const again = await post(app, "/api/org/items/item-a/decline", { reason: "too late" });
    expect(again.status).toBeGreaterThanOrEqual(400);
    expect(state().items["item-a"]?.state).toBe("approved");
    expect(state().outputs["out-a"]?.status).toBe("approved");
  }, 90_000);
  // @covers FR-01.71
  it("trust switches on with Leadwright's fewer-than-10 warning, and off again", async () => {
    const app = setUp();
    const on = await post(app, "/api/org/leads/writer/trust", { approver: "planner", trusted: true });
    expect(on.status).toBe(200);
    const body = await on.json();
    expect(body.trusted).toBe(true);
    expect(typeof body.warning).toBe("string");
    const off = await post(app, "/api/org/leads/writer/trust", { approver: "planner", trusted: false });
    expect(off.status).toBe(200);
    expect((await off.json()).trusted).toBe(false);
  }, 90_000);
});

// @covers FR-01.71
it.skipIf(!live)("acknowledges only a daily notice against a compatible real CLI, refusing an older CLI safely", async () => {
  const app = setUp();
  const file = path.join(root, "leadwright.json");
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const at = new Date();
  const day = `${at.getFullYear()}-${String(at.getMonth()+1).padStart(2,"0")}-${String(at.getDate()).padStart(2,"0")}`;
  doc.items.notice = { rev: 1, kind: "brake", assistant: "planner", ref: `wake-day:${day}`, notice: true, at: at.toISOString(), state: "open", reason: `planner reached 100 wakes today (${day}); automatic starts pause until local midnight; eligible work stays pending` };
  doc.runtime = { answersPerSession: {}, answersPerTurnRef: {}, consumedEvents: {}, requests: {}, roundsPerPairTopic: {}, skillCheckTasks: {}, ...doc.runtime, wakesPerDay: { planner: { day, count: 100 } } };
  writeFileSync(file, JSON.stringify(doc));
  const response = await post(app, "/api/org/items/notice/approve", { rev: 1 });
  const after = JSON.parse(readFileSync(file, "utf8"));
  if (process.env.SHIPWRIGHT_DAILY_NOTICE_EXPECT_OLD === "1") {
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(after).toEqual(doc);
  } else {
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ kind: "brake", state: "approved", outputStatus: null });
    expect(after.items.notice).toMatchObject({ state: "approved", reason: doc.items.notice.reason });
    expect(after.runtime).toEqual(doc.runtime);
    expect(after.outputs).toEqual(doc.outputs);
  }
}, 90_000);
