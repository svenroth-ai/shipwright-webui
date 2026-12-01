/*
 * verdict.test.ts — POST /api/external/org/verdict
 * (iterate-2026-09-07-leadwright-setup-wizard, W14).
 *
 * The wizard's "Because you said X -> Y" preview step: builds the proposal
 * from the CURRENT leadwright.json (never a client-assembled guess —
 * leadwright-proposal-merge.ts is the single merge point, shared with the
 * commit route) and runs it through L19's real check-setup.ts subprocess.
 * Never re-implements that validation.
 */
import { describe, it, expect, vi } from "vitest";

import { verdictCore, type VerdictCoreDeps, type VerdictRequestBody } from "./verdict.js";
import type { PreflightResult } from "../../types/leadwright-preflight.js";
import { STATE, VALID_LEAD } from "./commit.test-fixtures.js";

const VALID_BODY: VerdictRequestBody = {
  leadId: "new-lead",
  lead: VALID_LEAD,
  daemonConfigAdditions: { path: "/abs/p1", actionId: "/x", pluginDirs: [] },
  charterContent: "# New Lead",
};

function baseDeps(overrides: Partial<VerdictCoreDeps> = {}): VerdictCoreDeps {
  return {
    leadsRoot: "/leads",
    leadwrightCheckoutRoot: "/leadwright",
    webuiBaseUrl: "http://localhost:5173",
    readLeadwrightStateFn: vi.fn(() => ({ ok: true as const, state: STATE })),
    runLeadwrightPreflightFn: vi.fn(async () => ({
      ranOk: true as const,
      result: { ok: true, findings: [] } satisfies PreflightResult,
    })),
    ...overrides,
  };
}

describe("verdictCore", () => {
  // @covers FR-01.71
  it("503s leadwright_not_configured when leadwrightCheckoutRoot is unset", async () => {
    const deps = baseDeps({ leadwrightCheckoutRoot: undefined });
    const result = await verdictCore(deps, VALID_BODY);
    expect(result).toEqual({ status: 503, body: { error: "leadwright_not_configured" } });
    expect(deps.runLeadwrightPreflightFn).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("400s on a malformed request body", async () => {
    const deps = baseDeps();
    const result = await verdictCore(deps, { leadId: "", lead: null, daemonConfigAdditions: null } as unknown as VerdictRequestBody);
    expect(result.status).toBe(400);
  });

  // @covers FR-01.71
  it("builds the proposal from the CURRENT leadwright.json, then runs it through the real transport", async () => {
    const deps = baseDeps();
    const result = await verdictCore(deps, VALID_BODY);
    expect(result.status).toBe(200);
    expect(deps.readLeadwrightStateFn).toHaveBeenCalledWith("/leads");
    expect(deps.runLeadwrightPreflightFn).toHaveBeenCalledTimes(1);
    const [checkoutRoot, proposal] = (deps.runLeadwrightPreflightFn as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(checkoutRoot).toBe("/leadwright");
    expect(proposal.assistants).toEqual({ schemaVersion: STATE.schemaVersion, assistants: STATE.assistants });
    expect(proposal.orgChart.leads).toEqual({ "new-lead": VALID_LEAD });
    expect(proposal.charters).toEqual([{ leadId: "new-lead", content: "# New Lead" }]);
    expect(proposal.daemonConfig).toMatchObject({ leadsRoot: "/leads", webuiBaseUrl: "http://localhost:5173" });
    expect(proposal.daemonConfig).not.toHaveProperty("orgChartPath");
    if (result.status === 200) {
      expect(result.body.ranOk).toBe(true);
      expect(typeof result.body.proposalDigest).toBe("string");
    }
  });

  // @covers FR-01.71
  it("propagates ranOk:false with a reason when leadwright is not reachable — this is the state that blocks finish", async () => {
    const deps = baseDeps({
      runLeadwrightPreflightFn: vi.fn(async () => ({ ranOk: false as const, reason: "leadwright check-setup produced no parsable output" })),
    });
    const result = await verdictCore(deps, VALID_BODY);
    expect(result.status).toBe(200);
    if (result.status === 200) {
      expect(result.body).toMatchObject({ ranOk: false, reason: expect.stringContaining("no parsable output") });
    }
  });

  // @covers FR-01.71
  it("a missing leadwright.json is the one 404 leadwright_absent, and nothing is sent to leadwright", async () => {
    const deps = baseDeps({ readLeadwrightStateFn: vi.fn(() => ({ ok: false as const, reason: "absent" as const })) });
    const result = await verdictCore(deps, VALID_BODY);
    expect(result).toEqual({ status: 404, body: { error: "leadwright_absent" } });
    expect(deps.runLeadwrightPreflightFn).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("an invalid leadwright.json is a named 502, and nothing is sent to leadwright", async () => {
    const deps = baseDeps({
      readLeadwrightStateFn: vi.fn(() => ({ ok: false as const, reason: "invalid" as const, detail: "/: bad" })),
    });
    const result = await verdictCore(deps, VALID_BODY);
    expect(result).toEqual({ status: 502, body: { error: "leadwright_state_invalid", detail: "/: bad" } });
    expect(deps.runLeadwrightPreflightFn).not.toHaveBeenCalled();
  });
});
