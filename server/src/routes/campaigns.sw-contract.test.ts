/*
 * An export in the shape of Shipwright 2.0's project-status contract, through
 * the parser and the campaigns route. The route's answer is kept in the client
 * fixture that the lane test renders, so both sides read the same data.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { parseSwStatus } from "../core/sw-status-parse.js";
import { createCampaignsRoutes } from "./campaigns.js";

vi.mock("../core/shipwright-version.js", async (load) => ({
  ...(await load<typeof import("../core/shipwright-version.js")>()),
  hasSwEntry: () => true,
}));

const ROUTE_FIXTURE = new URL("../../../client/src/test/fixtures/sw-campaign-route.json", import.meta.url);

const change = (id: string, over: object) => ({
  id, title: null, intent: `Intent of ${id}`, mode: "autonomous", client: "claude", next_step: "build", reason: null, stop: null,
  open_decisions: [], planned_impact: null, observed_impact: null, evidence: null,
  delivery: { status: "not delivered", date: null, pull_request: null, revision: null, pull_request_url: null },
  unavailable: null, confirmation: null, question: null, last_activity: null, run_active: false, ...over,
});

const member = (id: string, state: string, over: object = {}) => ({
  id, intent: `Intent of ${id}`, depends_on: [] as string[], missing_predecessors: [] as string[], stop: null, reason: null, unavailable: null, state, ...over,
});

const stop = "Review rejected three times";
const unavailable = "The change record cannot be read";

const EXPORT = {
  schema_version: 1,
  main_revision: "abc1234",
  changes: [
    change("shipped", { next_step: "Delivered", delivery: { status: "delivered", date: "2026-12-20T10:00:00+01:00", pull_request: "1", revision: "abc1234", pull_request_url: null } }),
    change("running", { run_active: true }),
    change("idle", {}),
    change("asks", { next_step: "clarify", question: { question: "Which format?", answer_kind: "text", decision: null, unavailable: null } }),
    change("broken", { stop, reason: stop, unavailable }),
  ],
  campaigns: [
    {
      id: "export-feature",
      file: ".shipwright/campaigns/export-feature.json",
      reason: null,
      changes: [
        member("shipped", "delivered"),
        member("running", "under way"),
        member("idle", "under way"),
        member("asks", "under way"),
        member("broken", "under way", { stop, reason: stop, unavailable }),
        member("branch-only", "under way", { reason: "Without a worktree" }),
        member("ready", "can start now"),
        member("waits", "waits", { depends_on: ["shipped", "running"], missing_predecessors: ["running"] }),
      ],
    },
  ],
  open_findings: [],
  findings_evaluated_on: "2026-12-30",
};

describe("a contract-shaped 2.0 export", () => {
  // @covers FR-01.33
  it("is served by the campaigns route as the lane fixture says", async () => {
    const status = parseSwStatus(JSON.stringify(EXPORT));
    const app = createCampaignsRoutes({
      getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }),
      lock: async () => async () => {},
      dismissedStore: { listDismissed: () => new Set() } as never,
      swReader: { read: () => ({ status, error: null }) } as never,
    });
    const body = await (await app.request("/api/campaigns/p1")).json();
    expect(body).toEqual(JSON.parse(readFileSync(ROUTE_FIXTURE, "utf-8")));
  });

  // @covers FR-01.33
  it("is refused when a member field the lane shows has the wrong type", () => {
    for (const wrong of [{ state: "paused" }, { stop: {} }, { unavailable: 1 }, { reason: [] }, { missing_predecessors: "a" }]) {
      const bad = { ...EXPORT, campaigns: [{ ...EXPORT.campaigns[0], changes: [{ ...member("a", "waits"), ...wrong }] }] };
      expect(() => parseSwStatus(JSON.stringify(bad))).toThrow("not in the expected shape");
    }
  });
});
