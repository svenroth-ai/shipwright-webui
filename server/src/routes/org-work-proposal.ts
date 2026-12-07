/*
 * org-work-proposal.ts — what the Inbox shows of a proposal to start a work
 * session (FR-01.82): the folder it can start in, as this server reads it from
 * the stored request, and the item's whole text, uncut, so the operator reads
 * the command he approves.
 *
 * The text is shown only when its last lines are exactly the stored command and
 * that command's digest is the one the approval will be bound to. Otherwise the
 * operator is told not to approve (the start route would run the stored
 * command, not what the text shows). An ordinary task proposal is left alone.
 */
import { readWorkSnapshot } from "../core/leadwright-work-state.js";
import { workDigest } from "../external/assistant-work/body.js";

export const MISMATCH_WARNING =
  "The command of this proposal cannot be shown: it does not match what would be started. Do not approve it.";

export const approvalStatement = (folder: string): string =>
  `If you approve, a Claude Code session with your rights can be started in this folder: ${folder}`;

export interface WorkProposal {
  requestId: string | undefined;
  answerSha256: string;
  reason: string | undefined;
}

export interface WorkProposalText {
  text: string;
  /** False: the stored request is unreadable or not what the text shows; Approve is not offered. */
  matches: boolean;
}

/** Item id to the text to show; no entry for an item that is not a work proposal. One read of the state file. */
export function workProposalTexts(leadsRoot: string, proposals: Map<string, WorkProposal>): Map<string, WorkProposalText> {
  const read = readWorkSnapshot(leadsRoot, ...[...proposals.values()].flatMap((p) => (p.requestId === undefined ? [] : [p.requestId])));
  const out = new Map<string, WorkProposalText>();
  for (const [itemId, { requestId, answerSha256, reason }] of proposals) {
    const request = read.ok && requestId !== undefined && Object.hasOwn(read.snapshot.requests, requestId) ? read.snapshot.requests[requestId] : undefined;
    if (request !== undefined && request.work === undefined) continue;
    const work = request?.work;
    const matches =
      request !== undefined && work !== undefined && reason !== undefined &&
      work.sha256 === answerSha256 &&
      workDigest(work.kind, work.project, request.text) === answerSha256 &&
      reason.endsWith(`\n${request.text}`);
    out.set(itemId, { matches, text: matches ? `${approvalStatement(work.project)}\n\n${reason}` : MISMATCH_WARNING });
  }
  return out;
}
