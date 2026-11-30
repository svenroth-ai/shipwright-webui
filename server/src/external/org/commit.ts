/*
 * commit.ts — POST /api/external/org/leads/commit
 * (iterate-2026-09-07-leadwright-setup-wizard, W14).
 *
 * The wizard's Finish action. Re-builds the proposal against FRESH state
 * (never trusts the client's earlier verdict-time snapshot), checks the
 * resubmitted digest against the one the operator actually approved at the
 * verdict step (409 verdict_stale on drift — leadwright.json or the
 * answers changed between preview and commit), then performs the legacy
 * write sequence via commit-writes.ts.
 *
 * Since assistant-sessions WU B1 the existing assistants are read from
 * leadwright.json (`readLeadwrightState`), exactly like the verdict route.
 * The legacy WRITE path (charter.md, daemon-config.json, org-chart.json) is
 * unchanged and lives entirely in commit-writes.ts until WU B2 freezes it
 * and WU 14C replaces it with a Leadwright CLI call.
 *
 * Server-side validation here only re-checks the SHAPE constraints
 * leadwright's own published contract carries (kebab-case lead id, relative
 * charter/learnings paths, allowed_skills pattern, absolute path-shaped
 * additions) — it never re-implements leadwright's semantic judgment. That
 * stays the verdict step's job, via the real check-setup.ts subprocess.
 */
import type { Hono } from "hono";

import { mergeLeadProposal, computeProposalDigest } from "./leadwright-proposal-merge.js";
import { RESTART_NOTICE, writeLegacyLead, writeNewCharterFile, type WithOrgFileLockFn } from "./commit-writes.js";
import { OrgFileSymlinkEscapeError } from "./org-file-lock.js";
import { runLeadwrightPreflight } from "../../core/leadwright-preflight-transport.js";
import { readLeadwrightState } from "../../core/leadwright-state-reader.js";
import { validateCommitBody, type CommitRequestBody } from "./commit-validate.js";
import { stateFailureResponse } from "./assistants-view.js";
import type { ReadLeadwrightStateFn } from "./verdict.js";

export { RESTART_NOTICE };
export type { CommitRequestBody };

export interface CommitCoreDeps {
  leadsRoot: string;
  leadwrightCheckoutRoot: string | undefined;
  webuiBaseUrl: string;
  withOrgFileLockFn?: WithOrgFileLockFn;
  writeCharterFn?: typeof writeNewCharterFile;
  runLeadwrightPreflightFn?: typeof runLeadwrightPreflight;
  /** Test seam; defaults to the one leadwright.json reader. */
  readLeadwrightStateFn?: ReadLeadwrightStateFn;
}

export type CommitCoreResult =
  | { status: 200; body: { committed: true; leadId: string; restartRequired: true; restartNotice: string } }
  | { status: 200; body: { committed: false; stage: "daemon-config"; fragment: string } }
  | { status: 400; body: { error: string } }
  | { status: 403 | 404 | 500 | 502; body: { error: string; detail?: string } }
  | {
      status: 409;
      body: {
        error: "verdict_stale" | "org_chart_lead_exists" | "daemon_config_locked" | "org_chart_locked" | "verdict_not_ok";
        findings?: unknown;
      };
    }
  | { status: 503; body: { error: "leadwright_not_configured" } };

export async function commitCore(deps: CommitCoreDeps, requestBody: unknown): Promise<CommitCoreResult> {
  if (!deps.leadwrightCheckoutRoot) {
    return { status: 503, body: { error: "leadwright_not_configured" } };
  }

  const validated = validateCommitBody(requestBody);
  if (!validated.ok) {
    return { status: 400, body: { error: validated.reason } };
  }
  const { leadId, lead, daemonConfigAdditions, charterContent, expectedProposalDigest } = validated.value;

  const read = (deps.readLeadwrightStateFn ?? ((root: string) => readLeadwrightState(root)))(deps.leadsRoot);
  if (!read.ok) return stateFailureResponse(read);

  const proposal = mergeLeadProposal({
    state: read.state,
    leadsRoot: deps.leadsRoot,
    webuiBaseUrl: deps.webuiBaseUrl,
    leadId,
    lead,
    daemonConfigAdditions,
    charterContent,
  });
  if (computeProposalDigest(proposal) !== expectedProposalDigest) {
    return { status: 409, body: { error: "verdict_stale" } };
  }

  // External-review fix (openai, high — security): `expectedProposalDigest`
  // is a PLAIN, unsigned SHA-256 of the proposal — proving nothing about
  // WHETHER leadwright's actual verdict was green, only that the client's
  // claimed digest matches what a fresh server-side merge produces for the
  // SAME proposal shape. This re-runs leadwright's REAL check-setup.ts
  // against the exact proposal about to be written, so the write can never
  // happen without a genuinely fresh, server-observed green verdict.
  const runPreflight = deps.runLeadwrightPreflightFn ?? runLeadwrightPreflight;
  const reverify = await runPreflight(deps.leadwrightCheckoutRoot, proposal);
  if (!reverify.ranOk) {
    return { status: 502, body: { error: "leadwright_transport_failed", detail: reverify.reason } };
  }
  if (!reverify.result.ok) {
    return { status: 409, body: { error: "verdict_not_ok", findings: reverify.result.findings } };
  }

  try {
    const outcome = await writeLegacyLead(deps.leadsRoot, leadId, lead, charterContent, daemonConfigAdditions, {
      withOrgFileLockFn: deps.withOrgFileLockFn,
      writeCharterFn: deps.writeCharterFn,
    });
    switch (outcome.status) {
      case "committed":
        return { status: 200, body: { committed: true, leadId, restartRequired: true, restartNotice: RESTART_NOTICE } };
      case "daemon_config_missing":
        return { status: 200, body: { committed: false, stage: "daemon-config", fragment: outcome.fragment } };
      case "lead_exists":
        return { status: 409, body: { error: "org_chart_lead_exists" } };
      case "daemon_config_locked":
        return { status: 409, body: { error: "daemon_config_locked" } };
      case "symlink_forbidden":
        return { status: 403, body: { error: "symlink_forbidden", detail: outcome.path } };
    }
  } catch (err) {
    if (err instanceof OrgFileSymlinkEscapeError) {
      return { status: 403, body: { error: "symlink_forbidden", detail: err.path } };
    }
    if ((err as NodeJS.ErrnoException)?.code === "ELOCKED") {
      return { status: 409, body: { error: "org_chart_locked" } };
    }
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { status: 404, body: { error: "org_chart_missing" } };
    }
    throw err;
  }
}

export type CommitRouteDeps = CommitCoreDeps;

export function registerCommitRoute(app: Hono, deps: CommitRouteDeps): void {
  const coreDeps: CommitCoreDeps = { ...deps };
  app.post("/api/external/org/leads/commit", async (c) => {
    let requestBody: unknown;
    try {
      requestBody = await c.req.json();
    } catch {
      return c.json({ error: "invalid_request_body" }, 400);
    }
    const result = await commitCore(coreDeps, requestBody);
    return c.json(result.body, result.status);
  });
}
