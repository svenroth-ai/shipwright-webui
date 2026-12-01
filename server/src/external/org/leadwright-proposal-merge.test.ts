/*
 * leadwright-proposal-merge.test.ts — the ONE place that builds the full
 * PreflightStdinInput for a new lead's answers, reused by both the verdict
 * route (preview) and the commit route (write) so they can never see a
 * different proposal for "the same" submission.
 *
 * Since assistant-sessions WU B1 the existing assistants come from the
 * leadwright.json document (`assistants`); the legacy roster, the other
 * leads' charters and the on-disk daemon config are not read any more.
 */
import { describe, it, expect } from "vitest";

import { mergeLeadProposal, computeProposalDigest, type MergeLeadProposalInput } from "./leadwright-proposal-merge.js";
import type { PreflightLead } from "../../types/leadwright-preflight.js";
import { STATE } from "./commit.test-fixtures.js";

const NEW_LEAD: PreflightLead = {
  name: "New Lead",
  domain: "new-domain",
  reports_to: null,
  manages: [],
  charter_path: "new-lead/charter.md",
  learnings_path: "new-lead/learnings.md",
  triggers: { cron: "*/15 * * * *", on: ["chat_session_ended"] },
  max_concurrent_tasks: 2,
  budget: { window: "rolling-7d", usd: 100, pause_at: 0.85, hard_stop_at: 0.95 },
  projects: ["proj-b"],
  allowed_skills: ["/new-action"],
  allowed_tools: [],
  escalation_target: "po",
  model: "balanced",
  paused: false,
};

function input(overrides: Partial<MergeLeadProposalInput> = {}): MergeLeadProposalInput {
  return {
    state: STATE,
    leadsRoot: "/leads",
    webuiBaseUrl: "http://x",
    leadId: "new-lead",
    lead: NEW_LEAD,
    daemonConfigAdditions: { path: "/projects/b", actionId: "action-b", pluginDirs: ["/plugins/b"] },
    ...overrides,
  };
}

describe("mergeLeadProposal", () => {
  // @covers FR-01.71
  it("sends the leadwright.json document as the proposal's assistants", () => {
    expect(mergeLeadProposal(input()).assistants).toEqual({ schemaVersion: STATE.schemaVersion, assistants: STATE.assistants });
  });

  // @covers FR-01.71
  it("sends only schemaVersion and assistants, never the reader's outputs or its WebUI-only outputsInvalid", () => {
    const withOutputs = mergeLeadProposal(input({ state: { ...STATE, outputs: {}, outputsInvalid: "invalid at /outputs/o1" } }));
    expect(Object.keys(withOutputs.assistants as object).sort()).toEqual(["assistants", "schemaVersion"]);
    expect(computeProposalDigest(withOutputs)).toBe(computeProposalDigest(mergeLeadProposal(input())));
  });

  // @covers FR-01.71
  it("carries only the new lead in the (ignored) orgChart, never a legacy roster", () => {
    const proposal = mergeLeadProposal(input());
    expect(proposal.orgChart).toEqual({ version: 2, po: "you", leads: { "new-lead": NEW_LEAD } });
  });

  // @covers FR-01.71
  it("builds the daemonConfig from the server's own values plus this lead's additions, with no chart path", () => {
    const proposal = mergeLeadProposal(input());
    expect(proposal.daemonConfig).toEqual({
      leadsRoot: "/leads",
      webuiBaseUrl: "http://x",
      leadProjectRoots: { "new-lead": "/projects/b" },
      leadActionIds: { "new-lead": "action-b" },
      leadPluginDirs: { "new-lead": ["/plugins/b"] },
    });
  });

  // @covers FR-01.71
  it("builds a charter entry for the new lead only, from charterContent", () => {
    const proposal = mergeLeadProposal(input({ charterContent: "# New Lead Charter\n\n## Band 1\n..." }));
    expect(proposal.charters).toEqual([{ leadId: "new-lead", content: "# New Lead Charter\n\n## Band 1\n..." }]);
  });

  // @covers FR-01.71
  it("defaults charterContent to empty string when omitted (a valid submission per the published contract)", () => {
    expect(mergeLeadProposal(input()).charters).toEqual([{ leadId: "new-lead", content: "" }]);
  });
});

describe("computeProposalDigest", () => {
  // @covers FR-01.71
  it("is deterministic for the same proposal", () => {
    const proposal = mergeLeadProposal(input());
    expect(computeProposalDigest(proposal)).toBe(computeProposalDigest(mergeLeadProposal(input())));
  });

  // @covers FR-01.71
  it("changes when an answer changes", () => {
    const base = computeProposalDigest(mergeLeadProposal(input()));
    const changed = computeProposalDigest(mergeLeadProposal(input({ lead: { ...NEW_LEAD, model: "deep" } })));
    expect(base).not.toBe(changed);
  });

  // @covers FR-01.71
  it("changes when leadwright.json changes (so commit sees a stale preview)", () => {
    const base = computeProposalDigest(mergeLeadProposal(input()));
    const changed = computeProposalDigest(mergeLeadProposal(input({ state: { ...STATE, assistants: {} } })));
    expect(base).not.toBe(changed);
  });

  // @covers FR-01.71
  it("is stable under key-order permutation of the input objects (canonical JSON, not raw JSON.stringify)", () => {
    const a = { ...NEW_LEAD };
    const b: Record<string, unknown> = {};
    for (const k of Object.keys(a).reverse()) b[k] = (a as unknown as Record<string, unknown>)[k];
    expect(computeProposalDigest(mergeLeadProposal(input({ lead: a })))).toBe(
      computeProposalDigest(mergeLeadProposal(input({ lead: b as unknown as PreflightLead }))),
    );
  });
});
