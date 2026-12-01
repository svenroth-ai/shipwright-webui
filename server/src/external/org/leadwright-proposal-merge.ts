/*
 * leadwright-proposal-merge.ts — the ONE place that builds the full
 * PreflightStdinInput for a new lead's answers
 * (iterate-2026-09-07-leadwright-setup-wizard, W14; the reads moved to
 * leadwright.json in assistant-sessions WU B1).
 *
 * Reused by both the verdict route (preview, read-only) and the commit
 * route (write) so they can never see a different proposal for "the same"
 * submission.
 *
 * Since LW 0A2 the pre-flight takes the assistants from leadwright.json and
 * ignores `orgChart` and `charters`. The existing assistants therefore come
 * from the leadwright.json document the server read (`assistants`, so the
 * digest changes when that file changes between preview and commit). The
 * legacy roster, every other lead's charter and the on-disk daemon config
 * are no longer read for the proposal. `orgChart` and `charters` carry only
 * the NEW lead's answers: the pre-flight ignores them, but the digest must
 * still cover them so an edited answer is caught as `verdict_stale`.
 */
import { createHash } from "node:crypto";

import type { LeadwrightState } from "../../core/leadwright-state-reader.js";
import type { PreflightCharter, PreflightLead, PreflightStdinInput } from "../../types/leadwright-preflight.js";
import { ORG_ROOT } from "./assistants-view.js";

export type { PreflightCharter };

export interface DaemonConfigAdditions {
  path: string;
  actionId: string;
  pluginDirs: string[];
}

export interface MergeLeadProposalInput {
  /** The current leadwright.json document (readLeadwrightState). */
  state: LeadwrightState;
  leadsRoot: string;
  webuiBaseUrl: string;
  leadId: string;
  lead: PreflightLead;
  daemonConfigAdditions: DaemonConfigAdditions;
  /** This lead's charter.md content. Defaults to "". */
  charterContent?: string;
}

/** Canonical (key-sorted, recursive) JSON stringify — stable regardless of
 *  input object key insertion order, so the digest reflects VALUE identity
 *  only, matching what a re-submission with reordered keys should mean. */
export function canonicalStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function computeProposalDigest(proposal: PreflightStdinInput): string {
  return createHash("sha256").update(canonicalStringify(proposal)).digest("hex");
}

export function mergeLeadProposal(input: MergeLeadProposalInput): PreflightStdinInput {
  const { state, leadsRoot, webuiBaseUrl, leadId, lead, daemonConfigAdditions, charterContent } = input;
  return {
    // Only the slice the pre-flight checks: the reader also carries `outputs`
    // and the WebUI-only `outputsInvalid` (WU 14B), which Leadwright's closed
    // root schema would refuse as an unknown property.
    assistants: { schemaVersion: state.schemaVersion, assistants: state.assistants },
    orgChart: { version: 2, po: ORG_ROOT, leads: { [leadId]: lead } },
    charters: [{ leadId, content: charterContent ?? "" }],
    daemonConfig: {
      leadsRoot,
      webuiBaseUrl,
      leadProjectRoots: { [leadId]: daemonConfigAdditions.path },
      leadActionIds: { [leadId]: daemonConfigAdditions.actionId },
      leadPluginDirs: { [leadId]: daemonConfigAdditions.pluginDirs },
    },
  };
}
