/*
 * commit.test-fixtures.ts — the shared leadwright.json document and new-lead
 * answers used by verdict.test.ts and leadwright-proposal-merge.test.ts.
 * (The commit route itself is frozen since assistant-sessions WU B2; its
 * test needs no fixtures.)
 */
import type { LeadwrightState } from "../../core/leadwright-state-reader.js";
import type { PreflightLead } from "../../types/leadwright-preflight.js";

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
