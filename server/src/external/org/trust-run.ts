/*
 * external/org/trust-run.ts — "N proposals in a row approved" for a `proposes` assistant (wake-session WU 9,
 * FR-01.80). A hint for the operator's own, manual switch to `acts`; nothing here changes a stage or writes anything.
 *
 * Contract consumed: Leadwright `origin/main` 4e1c4b3 (unit 5, PR 194), `Item` in the vendored
 * `leadwright-state.schema.json`. What was read there, not in the brief:
 *   - the operator's own decision is `decidedBy: "you"` (the brief says `operator`; Leadwright's `OPERATOR_APPROVER`
 *     is `you`), and a Go typed in the session is `operator-turn:<turn>`. Any other `decidedBy` is an assistant
 *     approver's decision, which says nothing about whether the operator trusts the proposals.
 *   - an approved item moves on to `executing`, then `done` or `failed` when the daemon carried it out. All four are
 *     "the operator approved": a failed execution is not a decline.
 *   - an item has `at` (when it was opened) and no decision time, so "most recent" is by `at`, newest first. Known gap:
 *     an old item declined late sorts behind newer-opened approvals and does not stop the count until Leadwright
 *     records a decision time; equal `at` values are ordered by item id, descending, which is not chronological.
 *
 * `decidedBy` is trusted as Leadwright wrote it: the state file is the trust boundary (as in the answer route, unit 5).
 * The count measures the operator's decisions, not their outcome: an approved item that Leadwright later marked `failed`
 * (for example "not executed: the assistant left proposes") still counts as approved.
 * A round-brake `message` item (an approval of the conversation going on) is not told apart from a proposal: known gap.
 */

import type { LeadwrightItem, LeadwrightItemKind } from "../../core/leadwright-state-items.js";

/** The kinds a `proposes` assistant puts before the operator (brief 6): its own proposals, answers, messages and outputs. */
const PROPOSAL_KINDS: ReadonlySet<LeadwrightItemKind> = new Set(["task_proposal", "watcher_answer", "message", "output_approval"]);

const APPROVED_STATES: ReadonlySet<string> = new Set(["approved", "executing", "done", "failed"]);

/** `you` (the Inbox's Approve or Decline) or `operator-turn:<turn>` (the operator's Go in the session). */
function decidedByOperator(item: LeadwrightItem): boolean {
  return typeof item.decidedBy === "string" && (item.decidedBy === "you" || item.decidedBy.startsWith("operator-turn:"));
}

/**
 * How many of `assistantId`'s most recent operator-decided proposal items were approved, newest first, stopping at the
 * first declined one. Open and gone items, notices (approving one sends nothing), items an assistant approver decided
 * and kinds that are not proposals are skipped: they neither count nor stop the count.
 */
export function approvedInARow(items: Record<string, LeadwrightItem>, assistantId: string): number {
  const decided: Array<{ id: string; t: number; approved: boolean }> = [];
  for (const [id, item] of Object.entries(items)) {
    if (item.assistant !== assistantId || !PROPOSAL_KINDS.has(item.kind) || item.notice === true || !decidedByOperator(item)) continue;
    const t = Date.parse(item.at);
    if (Number.isNaN(t)) continue; // the schema makes this unreachable; an item without a usable time has no place in the order
    if (item.state === "declined") decided.push({ id, t, approved: false });
    else if (APPROVED_STATES.has(item.state)) decided.push({ id, t, approved: true });
  }
  decided.sort((x, y) => y.t - x.t || (x.id < y.id ? 1 : x.id > y.id ? -1 : 0));
  let count = 0;
  for (const d of decided) {
    if (!d.approved) break;
    count += 1;
  }
  return count;
}
