/*
 * commit.test-fixtures.ts — shared request/deps builders for commit.ts's
 * test suite, split across commit.test.ts (validation/digest/write-order)
 * and commit-lock.test.ts (lock/symlink error mapping) so neither file
 * ratchets past the bloat ceiling. Also used by verdict.test.ts.
 */
import { vi } from "vitest";

import type { CommitCoreDeps } from "./commit.js";
import type { CommitRequestBody } from "./commit-validate.js";
import { computeProposalDigest } from "./leadwright-proposal-merge.js";
import type { LeadwrightState } from "../../core/leadwright-state-reader.js";
import type { PreflightLead, PreflightOrgChart } from "../../types/leadwright-preflight.js";

/** The legacy roster commit-writes.ts writes into (write path only). */
export const EMPTY_ORG_CHART: PreflightOrgChart = { version: 2, po: "sven", leads: {} };

/** The leadwright.json document the existing assistants are read from. */
export const STATE: LeadwrightState = {
  schemaVersion: 1,
  assistants: {
    writer: {
      rev: 1,
      name: "Writer",
      skill: "write",
      reports_to: null,
      wake: { schedule: "0 9 * * *" },
      output: { name: "draft" },
      status: "active",
      learnings_path: "writer/learnings.md",
      max_concurrent_tasks: 1,
      model: "balanced",
    },
  },
};

export const VALID_LEAD = {
  name: "New Lead",
  domain: "billing",
  reports_to: null,
  manages: [],
  charter_path: "new-lead/charter.md",
  learnings_path: "new-lead/learnings.md",
  triggers: { cron: "0 * * * *", on: [] },
  max_concurrent_tasks: 1,
  budget: { window: "rolling-7d", usd: null, pause_at: 0.85, hard_stop_at: 0.95 },
  projects: ["p1"],
  allowed_skills: ["/x"],
  allowed_tools: [],
  escalation_target: "po",
  model: "balanced",
  paused: false,
} satisfies PreflightLead;

export const ADDITIONS = { path: "/abs/p1", actionId: "/x", pluginDirs: ["/abs/plugins"] };

/** The digest of the proposal spelled out field by field (never via
 *  mergeLeadProposal), so a change to the proposal's shape fails here. */
export function correctDigest(leadsRoot = "/leads"): string {
  return computeProposalDigest({
    assistants: STATE,
    orgChart: { version: 2, po: "you", leads: { "new-lead": VALID_LEAD } },
    charters: [{ leadId: "new-lead", content: "# New Lead" }],
    daemonConfig: {
      leadsRoot,
      webuiBaseUrl: "http://localhost:5173",
      leadProjectRoots: { "new-lead": ADDITIONS.path },
      leadActionIds: { "new-lead": ADDITIONS.actionId },
      leadPluginDirs: { "new-lead": ADDITIONS.pluginDirs },
    },
  });
}

export function validBody(overrides: Partial<CommitRequestBody> = {}): CommitRequestBody {
  return {
    leadId: "new-lead",
    lead: VALID_LEAD,
    daemonConfigAdditions: ADDITIONS,
    charterContent: "# New Lead",
    expectedProposalDigest: correctDigest(),
    ...overrides,
  };
}

export function baseDeps(overrides: Partial<CommitCoreDeps> = {}): CommitCoreDeps {
  return {
    leadsRoot: "/leads",
    leadwrightCheckoutRoot: "/leadwright",
    webuiBaseUrl: "http://localhost:5173",
    readLeadwrightStateFn: vi.fn(() => ({ ok: true as const, state: STATE })),
    writeCharterFn: vi.fn(),
    runLeadwrightPreflightFn: vi.fn(async () => ({ ranOk: true as const, result: { ok: true, findings: [] } })),
    ...overrides,
  };
}
