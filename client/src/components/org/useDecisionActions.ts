/*
 * useDecisionActions — the countersign / reject requests of the proposals window and the
 * per-row state they drive (statuses, pinned "settled" rows, the notice). Split out of
 * OrgDecisionsProposedModal.tsx to stay under the 300-line convention (campaign
 * shadow-proposals-webui, W4); countersign can carry the operator's edited line.
 *
 * E2E-fix (kept): a just-countersigned entry stays pinned in view (`settled`) showing its ADR
 * number until the modal closes - the refetch removes it from the server's list faster than a
 * human can read the "done" banner. Rows with a request in flight are guarded: a double click
 * sends ONE request.
 *
 * Every row status remembers the digest of the block it was produced for (limits closeout): a
 * refetch that puts a rewritten proposal under the same row never shows the old verdict on it
 * (`statusFor` answers idle), and a pinned result of an older version is shown on its own.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { countersignDecision, type ProposedDecisionEntry } from "../../lib/orgDecisionsApi";
import { rejectDecision } from "../../lib/orgRejectApi";
import { PENDING_LEARNINGS_KEY } from "../../lib/pendingLearningsApi";
import { RECORD_EVIDENCE_KEY } from "../../lib/orgRecordEvidenceApi";
import { buildEntryView } from "../../lib/orgProposedView";
import { blockDigest } from "../../lib/orgBlockDigest";
import { pluginReviewOf } from "../../lib/orgPluginReview";
import { isLearningEntry } from "./DecisionEntryDetail";
import { learningKeys, reconcileLearnings } from "../../lib/learningsApi";
import type { EntryStatus } from "./DecisionEntryRow";
import { beginDecision, finishDecision } from "./decisionDrafts";
import { LINE_PROBLEMS, CHANGED, UNWRITABLE, rejectFailureStatus, rejectNotice } from "./decisionMessages";

export { entryKey, entryKeys } from "./decisionEntryKeys";

interface Stamped {
  status: EntryStatus;
  /** `blockDigest` of the entry block the status belongs to. */
  digest: string;
}

export type DecisionReceipt={status:EntryStatus;learningRecovery?:"complete"|"pending"};

export function useDecisionActions(refetch: () => Promise<unknown>) {
  const queryClient = useQueryClient();
  const [statuses, setStatuses] = useState<Record<string, Stamped>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [settled, setSettled] = useState<Record<string, { key: string; entry: ProposedDecisionEntry; status: EntryStatus; digest: string }>>({});
  const refreshProposals = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["org", "decisions-proposed"] }),
    queryClient.invalidateQueries({ queryKey: PENDING_LEARNINGS_KEY }),
  ]);

  const put = (key: string, entry: ProposedDecisionEntry, status: EntryStatus) =>
    setStatuses((prev) => ({ ...prev, [key]: { status, digest: blockDigest(entry.block) } }));

  /** A row's status, but only while its entry is still the version the status was produced for. */
  const statusFor = (key: string, entry: ProposedDecisionEntry, digest: string = blockDigest(entry.block)): EntryStatus => {
    const s = statuses[key];
    return s !== undefined && s.digest === digest ? s.status : { kind: "idle" };
  };

  /** One place that records a row's final status (and pins a `done` row, which the refetch removes from the list). */
  function settle(key: string, entry: ProposedDecisionEntry, status: EntryStatus) {
    put(key, entry, status);
    if (status.kind === "done") {
      const digest = blockDigest(entry.block);
      setSettled((prev) => ({ ...prev, [`${key}|${digest}`]: { key, entry, status, digest } })); // per version: a second done never overwrites the first
    }
  }

  const fail = (key: string, entry: ProposedDecisionEntry, err: unknown) =>
    put(key, entry, { kind: "error", message: err instanceof Error ? err.message : "unknown error" });

  async function handleReject(key: string, entry: ProposedDecisionEntry, reason: string):Promise<DecisionReceipt|undefined> {
    if (!beginDecision(queryClient, entry)) return;
    let resolved = false;
    setNotice(null); // a new action starts: the previous "Rejected" line no longer describes the window
    put(key, entry, { kind: "pending" });
    const review = pluginReviewOf(entry) !== null;
    try {
      const request = [entry.timestamp, entry.leadId, reason, blockDigest(entry.block)] as const;
      const result = review ? await rejectDecision(...request, true) : await rejectDecision(...request);
      const status: EntryStatus = result.ok ? { kind: "rejected", alreadyRejected: result.alreadyRejected } : rejectFailureStatus(result);
      settle(key, entry, status);
      // The rejected row leaves the list (it is filtered below); the notice carries no quote text and only
      // claims what the server says it did.
      if (result.ok) setNotice(rejectNotice(result, `${entry.leadId}, ${entry.timestamp}`));
      resolved = result.ok || status.kind === "resolved-elsewhere";
      const keepAsIs = status.kind === "duplicate" || (!result.ok && (result.reason === "audit-unwritable" || result.reason === "audit-pending"));
      if (!keepAsIs) {
        await Promise.all([refreshProposals(), queryClient.invalidateQueries({ queryKey: ["org", "decisions-rejected-keys"] }), queryClient.invalidateQueries({ queryKey: RECORD_EVIDENCE_KEY })]);
      }
      return {status};
    } catch (err) {
      if (review) put(key, entry, { kind: "blocked", message: "Rejection could not be confirmed. Check the Inbox and rejected decisions before trying again." });
      else fail(key, entry, err);
    } finally {
      finishDecision(queryClient, entry, resolved);
    }
  }

  async function handleCountersign(key: string, entry: ProposedDecisionEntry, line?: string, note?: string):Promise<DecisionReceipt|undefined> {
    if (!beginDecision(queryClient, entry, { line })) return;
    let resolved = false;
    setNotice(null);
    put(key, entry, { kind: "pending" });
    const review = pluginReviewOf(entry) !== null;
    try {
      const request = [entry.timestamp, entry.leadId, line, blockDigest(entry.block), note] as const;
      const edited = line !== undefined && line !== buildEntryView(entry.block, entry.evidence).proposedLine;
      const result = review || edited ? await countersignDecision(...request, true) : await countersignDecision(...request);
      if (result.ok) {
        resolved = true;
        const status:EntryStatus={ kind: "done", alreadyCountersigned: result.alreadyCountersigned, adr: result.decisionLabel ? `Decision ${result.decisionLabel}` : result.adr, edited: result.edited, loggedLineDiffers: result.loggedLineDiffers,
          approvedLine: result.edited && !result.loggedLineDiffers ? line : undefined };
        settle(key,entry,status);
        let learningRecovery=result.learningRecovery;
        if (!review && isLearningEntry(entry.block)) {
          try {
            if (result.learningRecovery === "pending") setNotice("Decision approved. Some learnings still need to be recovered from the assistant’s page.");
            const reconciliation = result.learningRecovery === undefined ? await reconcileLearnings(entry.leadId) : { pending: 0 };
            if (reconciliation.pending > 0) learningRecovery="pending";
            if (reconciliation.pending > 0) setNotice("Decision approved. Some learnings still need to be recovered from the assistant's page.");
          } catch {
            learningRecovery="pending";
            setNotice("Decision approved. Its learning is still awaiting recovery from the assistant's page.");
          }
          void queryClient.invalidateQueries({ queryKey: learningKeys.all(entry.leadId) });
          void queryClient.invalidateQueries({ queryKey: learningKeys.reminders });
          void queryClient.invalidateQueries({ queryKey: ["org", "shared-doc", "sharedprofile.md"] });
          void queryClient.invalidateQueries({ queryKey: ["org", "principal"] });
        }
        // Both surfaces observe the same countersign action's effect: refresh the proposed list (the entry is
        // gone) and the decision_log.md tile (the new entry is there), without the PO re-opening either.
        await Promise.all([refreshProposals(), queryClient.invalidateQueries({ queryKey: ["org", "shared-doc", "decision_log.md"] }), queryClient.invalidateQueries({ queryKey: RECORD_EVIDENCE_KEY })]);
        return {status,learningRecovery};
      }
      const blocked = (message: string) => put(key, entry, { kind: "blocked", message });
      switch (result.reason) {
        case "duplicate":
          put(key, entry, { kind: "duplicate", count: result.count, ...(result.loggedAdr !== undefined ? { loggedAdr: result.loggedAdr } : {}) });
          return;
        case "reject-pending":
          blocked("This proposal was rejected but not removed. Use Reject to finish.");
          return;
        case "audit-unwritable":
          if (result.adr !== undefined) void queryClient.invalidateQueries({ queryKey: ["org", "shared-doc", "decision_log.md"] });
          blocked(result.adr !== undefined
            ? `Logged as ${result.adr}, but the audit record could not be written. ${result.message}. Then ${review ? "record the review request" : "countersign"} again to finish.`
            : UNWRITABLE(result.message));
          return;
        case "entry-changed":
          blocked(CHANGED);
          await refetch(); // show the lead's new version right away
          return;
        case "line-rejected":
          blocked(LINE_PROBLEMS[result.code] ?? "The line was not accepted.");
          return;
        case "not-found":
          put(key, entry, { kind: "resolved-elsewhere" });
          await refetch();
          return;
      }
    } catch (err) {
      if (review) put(key, entry, { kind: "blocked", message: "Recording could not be confirmed. Check the decisions log before trying again." });
      else fail(key, entry, err);
    } finally {
      finishDecision(queryClient, entry, resolved);
    }
  }

  return { statusFor, settled, notice, handleReject, handleCountersign };
}
