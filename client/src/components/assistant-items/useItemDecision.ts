/*
 * useItemDecision — the one way an assistant item is approved or declined
 * (assistant-sessions WU 14D, AS-19). The Inbox row (its hover buttons, its
 * three-dot menu, its swipe), the Inbox details and the assistant page all
 * decide through this hook. The hold after a lost reply (the server's
 * `outcomeUnknown`, a dropped connection, an unexplained 5xx: `mayHaveRun`) is
 * the shared one (`lib/heldDecision.ts`).
 */
import { assistantKeys } from "../../lib/assistantApi";
import { dropFromList, useHeldDecision } from "../../lib/heldDecision";
import { approveItem, confirmOutputRejection, declineItem, itemKeys, type AssistantItemView, type AssistantItemsView } from "../../lib/itemsApi";
import { mayHaveRun } from "./assistantItemModel";

/** `rev` is the revision the person saw when they chose, not the one the list holds by now. */
type Rev = AssistantItemView["rev"];
type Decision = { verb: "approve"; rev: Rev } | { verb: "decline"; rev: Rev; reason: string };

export function useItemDecision(item: AssistantItemView) {
  const decide = useHeldDecision<Decision, Rev>({
    entryKey: item.itemId,
    mutationKey: ["item-decision", item.itemId],
    listKey: itemKeys.list,
    rev: item.rev,
    revOf: (d) => d.rev,
    send: (d) => (d.verb === "approve" ? (item.kind === "assistant_rejection" ? confirmOutputRejection : approveItem)(item.itemId, d.rev) : declineItem(item.itemId, d.rev, d.reason)),
    mayHaveRun,
    // Decided: drop it from the cached list now (the re-read confirms it; a failed re-read cannot revive it).
    onDecided: (client) =>
      dropFromList<AssistantItemsView>(client, itemKeys.list, (old) => ({ ...old, items: old.items.filter((i) => i.itemId !== item.itemId) })),
    // The assistant's page too: an approved output moves to "What it finished".
    alsoRead: [
      assistantKeys.page(item.assistantId),
      // An approved held message is delivered: its state on both assistants' pages changes (WU 7).
      itemKeys.allMessages,
      // A reviewer, lead and final approver can share this output or assignment.
      ["assistant-work"],
      ["item-output-version", item.itemId],
    ],
  });

  return {
    pending: decide.pending,
    held: decide.held,
    verb: decide.sent?.verb ?? decide.failure?.sent.verb,
    error: decide.failure?.error ?? null,
    reset: decide.reset,
    approve: (rev: Rev) => decide.mutate({ verb: "approve", rev }),
    // The promise, not a per-call callback: that one is dropped when turning the device rebuilds the form.
    // A failure is already shown from the mutation's state.
    decline: (reason: string, rev: Rev, onDone?: () => void) => void decide.mutateAsync({ verb: "decline", rev, reason }).then(onDone, () => {}),
    recheck: decide.recheck,
  };
}

export type ItemDecision = ReturnType<typeof useItemDecision>;
