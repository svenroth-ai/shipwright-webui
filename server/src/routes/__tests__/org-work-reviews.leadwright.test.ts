import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { registerWorkReviewsRoutes } from "../org-work-reviews.js";
import { registerApprovalRoutes } from "../org-approvals.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import {
  leadwrightStateDoc,
  makeAssistant,
  writeLeadwrightState,
} from "../../test/leadwright-state-fixture.js";

const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout ? path.join(checkout, "bin", "leadwright.mjs") : undefined;
const headers = {
  "content-type": "application/json",
  "sec-fetch-site": "same-origin",
  origin: "http://localhost:5173",
  "user-agent": "test",
};
const at = "2026-12-02T10:00:00Z";
let base: string | undefined;

afterEach(() => {
  if (base) rmSync(base, { recursive: true, force: true });
  base = undefined;
});
const post = (app: Hono, url: string, body: unknown = {}) =>
  app.request(url, { method: "POST", headers, body: JSON.stringify(body) });

describe.skipIf(!cli || !existsSync(cli))("real Leadwright versioned work routes", () => {
  // @covers FR-01.87
  it("revalidates a version after external modification and denies approval of changed bytes", async () => {
    base = mkdtempSync(path.join(tmpdir(), "work-reviews-real-"));
    const root = path.join(base, "leads");
    const source = path.join(root, "planner", "work", "result.md");
    mkdirSync(path.dirname(source), { recursive: true });
    const content = "Synthetic event description";
    writeFileSync(source, content);
    const version = {
      kind: "file",
      sha256: createHash("sha256").update(content).digest("hex"),
      bytes: Buffer.byteLength(content),
    };
    writeLeadwrightState(root, {
      ...leadwrightStateDoc({ planner: makeAssistant("planner", { name: "Planner", stage: "proposes" }) }),
      outputs: {
        "out-1": {
          rev: 1,
          assistant: "planner",
          name: "Event description",
          ref: "result.md",
          status: "proposed",
          at,
          version,
        },
      },
      items: {
        "item-1": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at, state: "open" },
      },
    });
    const cfg = path.join(root, "daemon-config.json");
    writeFileSync(
      cfg,
      JSON.stringify({
        leadsRoot: root,
        webuiBaseUrl: "http://127.0.0.1:9",
        secretsDir: path.join(base, "secrets"),
      }),
    );
    execFileSync(process.execPath, [cli!, "secrets", "init", "--config", cfg], {
      env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg },
      windowsHide: true,
    });
    const app = new Hono();
    const deps = {
      leadsRoot: root,
      honoHost: "127.0.0.1",
      leadwrightCheckoutRoot: checkout,
      operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    };
    registerWorkReviewsRoutes(app, deps);
    registerApprovalRoutes(app, deps);
    const check = async () => {
      const response = await post(app, "/api/org/items/item-1/output-version");
      expect(response.status, await response.clone().text()).toBe(200);
      return response.json();
    };
    expect(await check()).toMatchObject({ integrity: "current", sha256: version.sha256 });
    const work = await post(app, "/api/org/leads/planner/work");
    expect(work.status, await work.clone().text()).toBe(200);
    expect(await work.json()).toMatchObject({
      outputs: [{ id: "out-1", integrity: "current" }],
      reviewRules: [],
    });
    writeFileSync(source, "Changed synthetic content");
    expect(await check()).toMatchObject({ integrity: "changed", usable: false });
    const decision = await post(app, "/api/org/items/item-1/approve", { rev: 1 });
    expect(decision.status).toBeGreaterThanOrEqual(400);
    expect(await decision.json()).toMatchObject({ reason: "output-version-changed" });
  }, 90_000);
  // @covers FR-01.87
  it("reads native capability choices and saves the exact ordered plan with a stale revision refusal", async () => {
    base = mkdtempSync(path.join(tmpdir(), "work-plan-real-"));
    const root = path.join(base, "leads");
    const skills = path.join(base, "skills");
    const skill = path.join(skills, "planner");
    mkdirSync(path.join(skill, "baseline"), { recursive: true });
    writeFileSync(
      path.join(skill, "SKILL.md"),
      "---\nname: planner\ndescription: Draft event briefs\n---\n# Planner\nDraft event briefs.",
    );
    writeFileSync(
      path.join(skill, "baseline", "intent.json"),
      JSON.stringify({ capabilities: [{ id: "CAP-1", name: "Draft event briefs" }] }),
    );
    writeLeadwrightState(
      root,
      leadwrightStateDoc({
        planner: makeAssistant("planner", { name: "Planner", stage: "proposes", approver: "you" }),
      }),
    );
    const cfg = path.join(root, "daemon-config.json");
    writeFileSync(
      cfg,
      JSON.stringify({
        leadsRoot: root,
        skillRoots: [skills],
        webuiBaseUrl: "http://127.0.0.1:9",
        secretsDir: path.join(base, "secrets"),
      }),
    );
    execFileSync(process.execPath, [cli!, "secrets", "init", "--config", cfg], {
      env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg },
      windowsHide: true,
    });
    const app = new Hono();
    registerWorkReviewsRoutes(app, {
      leadsRoot: root,
      honoHost: "127.0.0.1",
      leadwrightCheckoutRoot: checkout,
      operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    });
    const read = async () => {
      const res = await post(app, "/api/org/leads/planner/work");
      expect(res.status, await res.clone().text()).toBe(200);
      return res.json();
    };
    const before = await read();
    expect(before).toMatchObject({
      workPlan: [],
      capabilities: expect.arrayContaining([
        {
          assistant: "planner",
          skill: "planner",
          capabilities: [{ id: "CAP-1", name: "Draft event briefs" }],
        },
        {
          assistant: "you",
          skill: "operator",
          capabilities: [{ id: "operator-decision", name: "Final decision" }],
        },
      ]),
    });
    const workPlan = [
      { assistant: "planner", capability: "CAP-1", role: "create", scope: "all", values: [] },
      { assistant: "you", capability: "operator-decision", role: "final", scope: "all", values: [] },
    ];
    const save = await post(app, "/api/org/leads/planner/work/plan", { rev: before.rev, workPlan });
    expect(save.status, await save.clone().text()).toBe(200);
    expect(await read()).toMatchObject({ workPlan, rev: before.rev + 1 });
    expect(
      (await post(app, "/api/org/leads/planner/work/plan", { rev: before.rev, workPlan: [] })).status,
    ).toBe(412);
    expect(await read()).toMatchObject({ workPlan });
  }, 120_000);
  // @covers FR-01.87
  it("uses real shared skill fingerprints, reports drift, and requires an explicit new reference", async () => {
    base = mkdtempSync(path.join(tmpdir(), "shared-skills-real-"));
    const root = path.join(base, "leads");
    const skills = path.join(base, "skills");
    const provider = path.join(skills, "team", "brief");
    mkdirSync(provider, { recursive: true });
    const source = path.join(provider, "SKILL.md");
    writeFileSync(source, "Ask for the brief.");
    writeLeadwrightState(
      root,
      leadwrightStateDoc({
        planner: makeAssistant("planner", { name: "Planner", stage: "proposes", approver: "you" }),
      }),
    );
    const cfg = path.join(root, "daemon-config.json");
    writeFileSync(
      cfg,
      JSON.stringify({
        leadsRoot: root,
        skillRoots: [skills],
        localOnly: true,
        syncRoots: [],
        webuiBaseUrl: "http://127.0.0.1:9",
        secretsDir: path.join(base, "secrets"),
      }),
    );
    execFileSync(process.execPath, [cli!, "secrets", "init", "--config", cfg], {
      env: { ...process.env, LEADWRIGHT_LEADS_ROOT: root, LEADWRIGHT_DAEMON_CONFIG: cfg },
      windowsHide: true,
    });
    const app = new Hono();
    registerWorkReviewsRoutes(app, {
      leadsRoot: root,
      honoHost: "127.0.0.1",
      leadwrightCheckoutRoot: checkout,
      operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    });
    const url = "/api/org/leads/planner/skill-references";
    const read = async () => {
      const res = await post(app, url);
      expect(res.status, await res.clone().text()).toBe(200);
      return res.json() as Promise<{
        rev: number;
        available: { name: string; sha256: string }[];
        assigned: unknown[];
      }>;
    };
    const before = await read();
    const pin = before.available.find((row) => row.name === "team/brief")!;
    expect(pin?.sha256).toMatch(/^[0-9a-f]{64}$/);
    const saved = await post(app, url + "/save", { rev: before.rev, sharedSkills: [pin] });
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect(await read()).toMatchObject({ assigned: [{ ...pin, status: "current" }] });
    writeFileSync(source, "Read the brief now.");
    const drift = await read();
    expect(drift.assigned).toEqual([{ ...pin, status: "changed" }]);
    const current = drift.available.find((row) => row.name === "team/brief")!;
    expect(current.sha256).not.toBe(pin.sha256);
    const update = await post(app, url + "/save", { rev: drift.rev, sharedSkills: [current] });
    expect(update.status, await update.clone().text()).toBe(200);
    expect(await read()).toMatchObject({ assigned: [{ ...current, status: "current" }] });
  }, 120_000);
});
