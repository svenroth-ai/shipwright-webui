import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { registerWorkReviewsRoutes } from "../org-work-reviews.js";
import type { LeadwrightCliOutcome, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { AT, BROWSER, leadsRoot, post, write, ASSISTANTS } from "./org-approvals.fixtures.js";

const workUrl = "/api/org/leads/planner/work";
const output = {
  id: "out-1",
  groupId: "group-1",
  versionNumber: 1,
  output: {
    assistant: "planner",
    name: "Plan",
    status: "proposed",
    at: AT,
    ref: "private-folder/private.pdf",
  },
  integrity: "current",
  reviews: [],
  blocked: [],
};
const ok = (command: string, body: Record<string, unknown>): LeadwrightCliOutcome => ({
  kind: "ok",
  reply: { contractVersion: 2, ok: true, command, ...body },
});

function fixture() {
  write();
  const run = vi.fn<typeof runLeadwrightOperatorCli>();
  const app = new Hono();
  registerWorkReviewsRoutes(app, {
    leadsRoot,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: "C:/synthetic/leadwright",
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    runOperatorCli: run,
  });
  return { app, run };
}

// @covers FR-01.87
describe("operator work and review routes", () => {
  it("reads a scoped view and exact revision, and keeps raw file references off the wire", async () => {
    const { app, run } = fixture();
    run.mockResolvedValueOnce(
      ok("work show", { work: { assignments: [], outputs: [output], truncated: false } }),
    );
    const response = await post(app, workUrl);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ rev: 1, reviewRules: [], outputs: [{ id: "out-1", integrity: "current" }] });
    expect(JSON.stringify(body)).not.toContain("private-folder");
    expect(run).toHaveBeenCalledWith(
      "C:/synthetic/leadwright",
      ["work", "show", "planner"],
      expect.objectContaining({ requiredWorkReviewsVersion: 1 }),
    );
  });

  it("rejects a work projection whose assistant revision changes during the CLI call", async () => {
    const { app, run } = fixture();
    run.mockImplementationOnce(async () => {
      write({ assistants: { ...ASSISTANTS, planner: { ...ASSISTANTS.planner, rev: 2 } } });
      return ok("work show", { work: { assignments: [], outputs: [output], truncated: false } });
    });
    expect((await post(app, workUrl)).status).toBe(412);
  });

  it("reads pinned shared references with a stable revision and strips private fields", async () => {
    const { app, run } = fixture();
    const pin = { name: "guide", sha256: "a".repeat(64) };
    const catalogue = {
      available: [{ ...pin, hostPath: "private" }],
      assigned: [{ ...pin, status: "changed", hostPath: "private" }],
      truncated: false,
      processOutline: ["Review the draft"],
    };
    run.mockResolvedValueOnce(ok("skill shared", { shared: catalogue }));
    const list = await post(app, "/api/org/skill-references");
    expect(list.status).toBe(200);
    expect(JSON.stringify(await list.json())).not.toContain("private");
    run.mockResolvedValueOnce(ok("skill shared", { shared: catalogue }));
    const page = await post(app, "/api/org/leads/planner/skill-references");
    expect(page.status).toBe(200);
    expect(await page.json()).toMatchObject({ rev: 1, assigned: [{ ...pin, status: "changed" }] });
    run.mockImplementationOnce(async () => {
      write({ assistants: { ...ASSISTANTS, planner: { ...ASSISTANTS.planner, rev: 2 } } });
      return ok("skill shared", { shared: catalogue });
    });
    expect((await post(app, "/api/org/leads/planner/skill-references")).status).toBe(412);
  });

  it("reads plan-capable projections while retaining independent required reviews", async () => {
    const { app, run } = fixture();
    run.mockResolvedValueOnce(
      ok("work show", {
        work: {
          assignments: [],
          outputs: [output],
          truncated: false,
          capabilities: [
            {
              assistant: "you",
              skill: "operator",
              capabilities: [{ id: "operator-decision", name: "Final decision" }],
            },
          ],
          runs: [],
        },
      }),
    );
    const res = await post(app, workUrl);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      workPlan: [],
      reviewRules: [],
      capabilities: expect.any(Array),
      runs: [],
    });
  });

  it("validates scoped writes before invoking CLI and pins the editor revision", async () => {
    const { app, run } = fixture();
    const rules = [{ reviewer: "writer", scope: "extensions", values: ["pdf"], brief: "Check the result." }];
    expect(
      (
        await post(
          app,
          workUrl + "/rules",
          { rev: 1, reviewRules: rules },
          { ...BROWSER, "sec-fetch-site": "cross-site", origin: "https://invalid.example" },
        )
      ).status,
    ).toBe(403);
    expect(
      (await post(app, workUrl + "/rules", { rev: 1, reviewRules: [{ ...rules[0], values: ["../secret"] }] }))
        .status,
    ).toBe(400);
    expect(run).not.toHaveBeenCalled();
    run.mockResolvedValueOnce(ok("state update", { id: "planner", changed: true }));
    expect((await post(app, workUrl + "/rules", { rev: 2, reviewRules: rules })).status).toBe(200);
    expect(run).toHaveBeenCalledExactlyOnceWith(
      "C:/synthetic/leadwright",
      ["state", "update", "planner", "--group", "reviews", "--if-match", "2"],
      expect.objectContaining({ input: { change: { reviewRules: rules } } }),
    );
  });

  it("reports unsupported versions and malformed replies without inventing a work history", async () => {
    const { app, run } = fixture();
    run.mockResolvedValueOnce({
      kind: "transport_failed",
      code: "command_unsupported",
    } as LeadwrightCliOutcome);
    expect(await (await post(app, workUrl)).json()).toEqual({ error: "work_reviews_unavailable" });
    run.mockResolvedValueOnce(
      ok("work show", {
        work: { assignments: [], outputs: [{ ...output, integrity: "unknown" }], truncated: false },
      }),
    );
    expect((await post(app, workUrl)).status).toBe(502);
  });

  it("saves only a valid ordered process and binds the write to the same state revision", async () => {
    const { app, run } = fixture();
    const first = { assistant: "writer", capability: "draft", role: "create", scope: "all", values: [] };
    const final = {
      assistant: "you",
      capability: "operator-decision",
      role: "final",
      scope: "all",
      values: [],
    };
    expect((await post(app, workUrl + "/plan", { rev: 1, workPlan: [final, first] })).status).toBe(400);
    run.mockResolvedValueOnce(ok("state update", { id: "planner", changed: true }));
    const workPlan = [first, final];
    expect((await post(app, workUrl + "/plan", { rev: 2, workPlan })).status).toBe(200);
    expect(run).toHaveBeenCalledExactlyOnceWith(
      "C:/synthetic/leadwright",
      ["state", "update", "planner", "--group", "plan", "--if-match", "2"],
      expect.objectContaining({ requiredWorkPlanVersion: 1, input: { change: { workPlan } } }),
    );
  });

  it("validates and binds the shared skill digest", async () => {
    const { app, run } = fixture();
    const sharedSkills = [{ name: "writing-guide", sha256: "a".repeat(64) }];
    const url = "/api/org/leads/planner/skill-references/save";
    expect(
      (await post(app, url, { rev: 1, sharedSkills: [{ name: "../private", sha256: "x" }] })).status,
    ).toBe(400);
    run.mockResolvedValueOnce(ok("state update", { id: "planner", changed: true }));
    expect((await post(app, url, { rev: 1, sharedSkills })).status).toBe(200);
    expect(run).toHaveBeenCalledExactlyOnceWith(
      "C:/synthetic/leadwright",
      ["state", "update", "planner", "--group", "shared-skills", "--if-match", "1"],
      expect.objectContaining({ requiredSharedSkillsVersion: 1, input: { change: { sharedSkills } } }),
    );
  });
});
