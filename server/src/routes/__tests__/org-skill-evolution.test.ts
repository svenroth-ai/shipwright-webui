import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { LeadwrightCliOutcome, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { registerSkillEvolutionRoute } from "../org-skill-evolution.js";
import { leadsRoot, write } from "./org-assistant.fixtures.js";

const hash = "a".repeat(16);
const token = "b".repeat(64);
const version = { audit: "Clear intent. No edits.", token, title: "Prepare clearer notes", summary: "Add a checklist.", line: 1, hash,
  changes: [{ path: "SKILL.md", before: "# Notes", after: "# Notes\n- Check the summary." }],
  checks: ["Skill check passed"], examples: [{ input: "Notes", expected: "Short summary" }] };
const base = { skill: "planner", affected: ["planner"] };
const success = (evolution: unknown): LeadwrightCliOutcome => ({
  kind: "ok", reply: { ok: true, command: "skill evolve", contractVersion: 2, evolution },
});

function fixture(...responses: LeadwrightCliOutcome[]) {
  write();
  const run = vi.fn<typeof runLeadwrightOperatorCli>();
  for (const response of responses) run.mockResolvedValueOnce(response);
  const app = new Hono();
  registerSkillEvolutionRoute(app, { leadsRoot, honoHost: "127.0.0.1", leadwrightCheckoutRoot: undefined,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }), runOperatorCli: run });
  const post = (value: unknown, site = "same-origin") => app.request("/api/org/leads/planner/skill/evolve", {
    method: "POST", body: JSON.stringify(value),
    headers: { origin: "http://localhost:5173", "sec-fetch-site": site, "content-type": "application/json" },
  });
  return { post, run };
}

// @covers FR-01.83
it("forwards only action selectors, checks identity and preserves the version details", async () => {
  const { post, run } = fixture(success({ ...base, draft: version }), success({ ...base, draft: version }),
    success({ ...base, current: version }), success(base));
  const operations = [{ action: "prepare", line: 1, hash }, { action: "status" }, { action: "activate", token }, { action: "rollback", token }];
  for (const [index, request] of operations.entries()) {
    const response = await post(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(index < 2 ? { ...base, draft: version } : index === 2 ? { ...base, current: version } : base);
    expect(run.mock.calls[index]?.slice(1)).toEqual([["skill", "evolve", "planner"], {
      leadsRoot, requiredCommandUsage: index === 0 || index === 2 ? "skill evolve <id> --stdin (audit required)" : "skill evolve <id> --stdin", timeoutMs: index === 1 ? 30_000 : 255_000,
      input: { evolution: request },
    }]);
  }
});

// @covers FR-01.83
it("refuses cross-site requests, caller content and invalid coordinates before the CLI", async () => {
  const { post, run } = fixture();
  expect((await post({ action: "status" }, "cross-site")).status).toBe(403);
  for (const body of [{ action: "status", code: "anything" }, { action: "activate", token: "short" },
    { action: "prepare", line: 0, hash }, { action: "prepare", line: 1, hash, source: "learning" },
    { action: "rollback", token, changes: [] }]) expect((await post(body)).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
});

// @covers FR-01.83
it("rejects rewritten target paths, different learning hashes and stale write replies", async () => {
  const { post } = fixture(success({ ...base, draft: { ...version, changes: [{ ...version.changes[0], path: "../SKILL.md" }] } }),
    success({ ...base, draft: { ...version, hash: "c".repeat(16) } }), success({ ...base, current: version }),
    success({ ...base, message: "Which summary is intended?" }));
  expect((await post({ action: "status" })).status).toBe(502);
  expect((await post({ action: "prepare", line: 1, hash })).status).toBe(502);
  expect((await post({ action: "rollback", token })).status).toBe(502);
  const clarification = await post({ action: "prepare", line: 1, hash });
  expect(await clarification.json()).toEqual({ ...base, message: "Which summary is intended?" });
});

// @covers FR-01.84
it("refuses a legacy draft without a prompt review while retaining rollback", async () => {
  const old = { ...version, audit: undefined };
  const { post } = fixture(success({ ...base, draft: old }), success({ ...base, current: old }), success({ ...base, current: old, draft: old }));
  expect((await post({ action: "status" })).status).toBe(502);
  expect((await post({ action: "status" })).status).toBe(200);
  const mixed = await (await post({ action: "status" })).json();
  expect(mixed.current.token).toBe(token);
  expect(mixed.draft).toBeUndefined();
});


// @covers FR-01.83
it("validates scoped consolidation, explicit review and the backend capability before forwarding", async () => {
  const scope = "personal";
  const lesson = { decision: "learning.weekly-summary", hash };
  const state = { scope, available: [{ ...lesson, text: "Put the decision before background." }], active: [] };
  const { post, run } = fixture(success({ ...base, consolidation: state }),
    success({ ...base, consolidation: { ...state, active: [{ token, valid: true, rules: 1, unavailable: [] }] } }));
  expect((await post({ action: "consolidation-status", scope }, "cross-site")).status).toBe(403);
  expect((await post({ action: "consolidation-prepare", scope, lessons: [{ ...lesson, text: "injected" }] })).status).toBe(400);
  expect((await post({ action: "consolidation-activate", scope, token, reviewed: false })).status).toBe(400);
  expect((await post({ action: "consolidation-status", scope })).status).toBe(200);
  expect(run.mock.calls[0]?.[2]).toMatchObject({ requiredCommandUsage: "skill evolve <id> --stdin (consolidation)", timeoutMs: 30000 });
  expect((await post({ action: "consolidation-activate", scope, token, reviewed: true })).status).toBe(200);
});


// @covers FR-01.83
it("projects exact managed examples and refuses a write reply for a different scope or retired rule", async () => {
  const scope = "shared";
  const decision = "learning.summary";
  const report = { ...base, affected: ["planner", "writer"], consolidation: { scope, available: [],
    active: [{ token, rules: 1, valid: false, unavailable: [{ index: 0, decisions: [decision] }] }] } };
  const { post } = fixture(success({ ...report, consolidation: { ...report.consolidation, draft: {
    token, audit: "Review", answer: { outstanding: [], rules: [{ decisions: [decision],
      instruction: "Open with the action.", examples: [{ decision, situation: "An action was assigned.", expected: "Open with the assigned action." }],
      step: { name: "format", config: {}, transform: { code: "(input) => input.trim()", tests: [
        { input: " A", expected: "A" }, { input: " B", expected: "B" },
      ] } },
    }] },
  } } }), success(report), success(report));
  const prepared = await post({ action: "consolidation-prepare", scope, lessons: [{ decision, hash }] });
  expect(prepared.status).toBe(200);
  expect(await prepared.json()).toMatchObject({ consolidation: { draft: { rules: [{
    examples: [{ decision, expected: "Open with the assigned action." }], step: { name: "format", code: "(input) => input.trim()" },
  }] } } });
  expect((await post({ action: "consolidation-status", scope: "personal" })).status).toBe(502);
  expect((await post({ action: "consolidation-retire", scope, token, rule: 0, reviewed: true })).status).toBe(502);
});


// @covers FR-01.83
it("requires version support and validates the exact preview and assigned-version receipt", async () => {
  const scope = "personal";
  const decision = "learning.summary";
  const name = "lw-version-" + "b".repeat(24);
  const state = { scope, available: [], active: [] };
  const { post, run } = fixture(success({ ...base, consolidation: { ...state, draft: { token, audit: "Checked", answer: {
    outstanding: [], rules: [{ decisions: [decision], instruction: "Open with the decision.",
      examples: [{ decision, situation: "Monday was chosen.", expected: "Open with Monday." }] }],
    }, version: { name, before: "Original", after: "Original\nOpen with the decision." } } } }),
    success({ ...base, consolidation: { ...state, version: { name, previous: "planner", token, valid: true } } }),
    success({ ...base, consolidation: state }));
  const prepared = await post({ action: "consolidation-prepare", scope, lessons: [{ decision, hash }], delivery: "version" });
  expect(prepared.status).toBe(200);
  expect(await prepared.json()).toMatchObject({ consolidation: { draft: { comparison: { name, before: "Original", after: "Original\nOpen with the decision." } } } });
  expect(run.mock.calls[0]?.[2]).toMatchObject({ requiredCommandUsage: "skill evolve <id> --stdin (consolidation versions)" });
  expect((await post({ action: "consolidation-activate", scope, token, reviewed: true })).status).toBe(200);
  expect((await post({ action: "consolidation-version-rollback", scope, token, reviewed: false })).status).toBe(400);
  expect((await post({ action: "consolidation-version-rollback", scope, token, reviewed: true })).status).toBe(200);
});
