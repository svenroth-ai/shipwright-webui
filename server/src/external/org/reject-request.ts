/*
 * external/org/reject-request.ts — request validation + `performReject` +
 * status mapping for the browser-facing reject route (campaign
 * shadow-proposals-webui, W3). Mirrors `countersign-request.ts`.
 */

import { performReject, type RejectCoreDeps, type RejectOutcome } from "./reject-core.js";
import { OrgSymlinkEscapeError } from "./decisions-lock.js";
import { AuditUnwritableError } from "./decisions-audit.js";
import { RejectedFileUnwritableError } from "./decisions-rejected.js";
import { osAuthor, parseDecisionIdentity, auditUnwritableResult, FINGERPRINT_RE } from "./decision-request-common.js";

export interface HandleRejectRequestDeps extends RejectCoreDeps {
  /** Who is deciding. Defaults to the OS user running the server. */
  author?: () => string;
}

export interface RejectRequestResult {
  status: 200 | 400 | 403 | 404 | 409 | 503;
  body: Record<string, unknown>;
}

export async function handleRejectRequest(
  deps: HandleRejectRequestDeps,
  rawBody: unknown,
): Promise<RejectRequestResult> {
  const body = (rawBody ?? {}) as { timestamp?: unknown; leadId?: unknown; reason?: unknown; fingerprint?: unknown };
  const id = parseDecisionIdentity(body);
  if (!id.ok) return { status: id.status, body: id.body };
  const { timestamp, leadId } = id;
  const { reason, fingerprint } = body;
  if (fingerprint !== undefined && fingerprint !== null && (typeof fingerprint !== "string" || !FINGERPRINT_RE.test(fingerprint))) {
    return { status: 400, body: { error: "fingerprint_invalid" } };
  }
  if (reason !== undefined && reason !== null && typeof reason !== "string") {
    return { status: 400, body: { error: "reason_invalid" } };
  }

  let outcome: RejectOutcome;
  try {
    outcome = await performReject(
      deps,
      timestamp,
      leadId,
      (deps.author ?? osAuthor)(),
      typeof reason === "string" ? reason : null,
      fingerprint,
    );
  } catch (err) {
    if (err instanceof OrgSymlinkEscapeError) {
      return { status: 403, body: { error: "symlink_forbidden", path: err.path } };
    }
    if (err instanceof AuditUnwritableError) return auditUnwritableResult(err);
    if (err instanceof RejectedFileUnwritableError) {
      return { status: 409, body: { error: "rejected_file_unwritable", message: err.message, ...(err.auditWritten ? { auditWritten: true } : {}) } };
    }
    if ((err as NodeJS.ErrnoException)?.code === "ELOCKED") {
      return { status: 409, body: { error: "locked" } };
    }
    throw err;
  }

  switch (outcome.status) {
    case "not_found":
      return { status: 404, body: { error: "proposal_not_found", timestamp, leadId } };
    case "decision_owner_registry_unavailable":
      return { status: 503, body: { error: outcome.status } };
    case "lead_unknown":
      return { status: 404, body: { error: "lead_unknown", leadId } };
    case "entry_changed":
      return { status: 409, body: { error: "entry_changed", timestamp, leadId } };
    case "reason_rejected":
      return { status: 400, body: { error: outcome.error, timestamp, leadId } };
    case "duplicate_identity":
      return {
        status: 409,
        body: { error: "duplicate_proposal_identity", timestamp, leadId, count: outcome.count },
      };
    case "audit_pending":
      return {
        status: 409,
        body: {
          error: "countersign_audit_pending",
          timestamp,
          leadId,
          number: outcome.number, ...(outcome.decisionId ? { decisionId: outcome.decisionId } : {}),
          message: "Logged, but the audit record is missing: fix the lead's audit file, then countersign again to finish",
        },
      };
    case "already_countersigned":
      return {
        status: 409,
        body: { error: "already_countersigned", timestamp, leadId, number: outcome.number, ...(outcome.decisionId ? { decisionId: outcome.decisionId } : {}) },
      };
    default:
      return {
        status: 200,
        body: {
          rejected: true,
          alreadyRejected: outcome.status === "already_rejected",
          // truthful: false when this call wrote no audit record (the identical one was already there, or the entry was gone)
          recorded: outcome.status === "rejected" && outcome.recorded,
          // a retry with another reason found this webui's earlier record and reused it (`null` = that one had no reason)
          ...(outcome.status === "rejected" && outcome.existingReason !== undefined ? { reasonKept: true, existingReason: outcome.existingReason } : {}),
        },
      };
  }
}
