import { afterEach, beforeEach, describe, it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { domainsCore, type DomainsRouteDeps, type TaskDomainLookup } from "./domains.js";
import type { OrgChartView } from "../../types/org.js";
import { resetLeadwrightStateCache } from "../../core/leadwright-state-reader.js";
import { makeAssistant, writeAssistants } from "../../test/leadwright-state-fixture.js";

function storeOf(tasks: Array<{ state?: string; domain?: string; claimToken?: string }>): TaskDomainLookup {
  return { list: () => tasks };
}

function chartWithDomains(domains: string[]): OrgChartView {
  const leads: OrgChartView["leads"] = {};
  for (const d of domains) {
    leads[d] = {
      domain: d,
      name: d,
      reports_to: null,
      manages: [],
      skill: d,
      stage: "watches",
      status: "active",
      output: `${d} output`,
    };
  }
  return { version: 1, po: "you", leads };
}

describe("domainsCore", () => {
  // @covers FR-01.71
  it("unions assistant domains with task-store domains, deduplicated and sorted", () => {
    const deps: DomainsRouteDeps = {
      leadsRoot: "/leads",
      store: storeOf([{ domain: "checkout" }, { domain: "billing" }]),
      orgChartFn: () => ({ status: 200, body: chartWithDomains(["billing", "growth"]) }),
    };
    const result = domainsCore(deps);
    expect(result.status).toBe(200);
    if (result.status === 200) {
      expect(result.body.domains).toEqual(["billing", "checkout", "growth"]);
    }
  });

  // @covers FR-01.71
  it("counts unclaimed cards (state=draft, no claimToken) per domain, mirroring isClaimableByLead", () => {
    const deps: DomainsRouteDeps = {
      leadsRoot: "/leads",
      store: storeOf([
        { domain: "billing", state: "draft" },
        { domain: "billing", state: "draft" },
        { domain: "billing", state: "draft", claimToken: "already-claimed" },
        { domain: "billing", state: "done" },
        { domain: "growth", state: "draft" },
      ]),
      orgChartFn: () => ({ status: 200, body: chartWithDomains([]) }),
    };
    const result = domainsCore(deps);
    expect(result.status).toBe(200);
    if (result.status === 200) {
      expect(result.body.unclaimedCounts).toEqual({ billing: 2, growth: 1 });
    }
  });

  // @covers FR-01.71
  it("ignores tasks with no domain", () => {
    const deps: DomainsRouteDeps = {
      leadsRoot: "/leads",
      store: storeOf([{ state: "draft" }]),
      orgChartFn: () => ({ status: 200, body: chartWithDomains([]) }),
    };
    const result = domainsCore(deps);
    expect(result).toEqual({ status: 200, body: { domains: [], unclaimedCounts: {} } });
  });

  // @covers FR-01.71
  it("propagates a non-200 chart read (Leadwright absent)", () => {
    const deps: DomainsRouteDeps = {
      leadsRoot: "/leads",
      store: storeOf([]),
      orgChartFn: () => ({ status: 404, body: { error: "leadwright_absent" } }),
    };
    const result = domainsCore(deps);
    expect(result).toEqual({ status: 404, body: { error: "leadwright_absent" } });
  });
});

describe("domainsCore — against a real leadwright.json", () => {
  let leadsRoot: string;
  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "domains-real-"));
    resetLeadwrightStateCache();
  });
  afterEach(() => rmSync(leadsRoot, { recursive: true, force: true }));

  // @covers FR-01.71
  it("an assistant id is its domain", () => {
    writeAssistants(leadsRoot, { billing: makeAssistant("billing"), growth: makeAssistant("growth") });
    expect(domainsCore({ leadsRoot, store: storeOf([]) })).toEqual({
      status: 200,
      body: { domains: ["billing", "growth"], unclaimedCounts: {} },
    });
  });
});
