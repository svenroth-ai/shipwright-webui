/*
 * useItemDecision — the one way an assistant item is approved or declined
 * (assistant-sessions WU 14D, AS-19). The Inbox row (its hover buttons, its
 * three-dot menu, its swipe), the Inbox details and the assistant page all
 * decide through this hook.
 *
 * While a decision runs every button of the item is disabled. Afterwards
 * (success or not) the list is read again. A lost reply (the server's
 * `outcomeUnknown`, a dropped connection, an unexplained 5xx: `mayHaveRun`) may
 * have decided the item anyway, so Approve and Decline stay held, in every
 * place the item is shown (the hold is kept per item, not per button set),
 * until a read of the list has SUCCEEDED after that reply; while the re-read
 * fails they stay held and `recheck` re-reads (never re-sends). A decision
 * Leadwright confirmed takes the item out of the cached list at once, so a
 * failed re-read cannot bring its buttons back.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useIsMutating, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { assistantKeys } from "../../lib/assistantApi";
import { approveItem, confirmOutputRejection, declineItem, itemKeys, type AssistantItemView, type AssistantItemsView } from "../../lib/itemsApi";
import { mayHaveRun } from "./assistantItemModel";

/** `rev` is the revision the person saw when they chose, not the one the list holds by now. */
type Rev = AssistantItemView["rev"];
type Decision = { verb: "approve"; rev: Rev } | { verb: "decline"; rev: Rev; reason: string };

/** Per query client (the one that holds the item list): item id -> when a decision on it may have run unseen. */
/** `rev` was sent; `shown` is the revision on screen when it failed (newer if the item changed under an open menu). */
type Failure = { error: Error; verb: Decision["verb"]; rev: Rev; shown: Rev };
type Holds = { since: Map<string, number>; failed: Map<string, Failure>; listeners: Set<() => void> };
const holdsByClient = new WeakMap<QueryClient, Holds>();
function holdsOf(qc: QueryClient): Holds {
  let h = holdsByClient.get(qc);
  if (h === undefined) {
    h = { since: new Map(), failed: new Map(), listeners: new Set() };
    holdsByClient.set(qc, h);
  }
  return h;
}
function setHeld(h: Holds, itemId: string, at: number | null): void {
  if (at === null) h.since.delete(itemId);
  else h.since.set(itemId, at);
  h.listeners.forEach((l) => l());
}

/** The last failure is kept per item too: turning the device rebuilds the buttons while a request runs. */
function setFailed(h: Holds, itemId: string, failure: Failure | null): void {
  if (failure === null) h.failed.delete(itemId);
  else h.failed.set(itemId, failure);
  h.listeners.forEach((l) => l());
}

/** Leaving a page forgets the shown failures, as it did when each button set kept its own. */
export function useForgetDecisionFailuresOnLeave(): void {
  const qc = useQueryClient();
  useEffect(() => () => holdsOf(qc).failed.clear(), [qc]);
}

export function useItemDecision(item: AssistantItemView) {
  const qc = useQueryClient();
  const holds = holdsOf(qc);
  const subscribe = useCallback(
    (onChange: () => void) => {
      holds.listeners.add(onChange);
      return () => holds.listeners.delete(onChange);
    },
    [holds],
  );
  const heldAt = useSyncExternalStore(subscribe, () => holds.since.get(item.itemId) ?? null);
  const stored = useSyncExternalStore(subscribe, () => holds.failed.get(item.itemId) ?? null);
  // A failure belongs to the revisions it happened between: a later one starts clean.
  const failure = stored !== null && (stored.rev === item.rev || stored.shown === item.rev) ? stored : null;
  const listReadAt = useSyncExternalStore(
    useCallback((onChange: () => void) => qc.getQueryCache().subscribe(onChange), [qc]),
    () => qc.getQueryState(itemKeys.list)?.dataUpdatedAt ?? 0,
  );
  const held = heldAt !== null && listReadAt <= heldAt;
  // A successful read since the lost reply ends the hold for every button set of this item.
  useEffect(() => {
    if (heldAt !== null && listReadAt > heldAt) setHeld(holds, item.itemId, null);
  }, [holds, heldAt, listReadAt, item.itemId]);

  // One key per item: the Inbox row, its details and the assistant page disable together while any of them decides.
  const mutationKey = ["item-decision", item.itemId] as const;
  const decidingElsewhere = useIsMutating({ mutationKey }) > 0;
  const decide = useMutation({
    mutationKey,
    mutationFn: (d: Decision) => (d.verb === "approve" ? (item.kind === "assistant_rejection" ? confirmOutputRejection : approveItem)(item.itemId, d.rev) : declineItem(item.itemId, d.rev, d.reason)),
    onMutate: () => {
      setHeld(holds, item.itemId, null);
      setFailed(holds, item.itemId, null);
    },
    onSuccess: () => {
      // Decided: drop it from the cached list now (the re-read below confirms it; a failed re-read cannot revive it).
      // `updatedAt` keeps the last READ time: a local edit must not end another item's hold (only a real read does).
      const readAt = qc.getQueryState(itemKeys.list)?.dataUpdatedAt;
      qc.setQueryData<AssistantItemsView>(
        itemKeys.list,
        (old) => (old === undefined ? old : { ...old, items: old.items.filter((i) => i.itemId !== item.itemId) }),
        { updatedAt: readAt },
      );
    },
    onError: (err, sent) => {
      setFailed(holds, item.itemId, { error: err, verb: sent.verb, rev: sent.rev, shown: item.rev });
      if (mayHaveRun(err)) setHeld(holds, item.itemId, Date.now());
    },
    // Read the list (and the assistant's page: an approved output moves to "What it finished") again before the
    // buttons come back, also after a failure: a lost reply may have decided the item anyway.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: itemKeys.list }),
        qc.invalidateQueries({ queryKey: assistantKeys.page(item.assistantId) }),
        // An approved held message is delivered: its state on both assistants' pages changes (WU 7).
        qc.invalidateQueries({ queryKey: itemKeys.allMessages }),
        // A reviewer, lead and final approver can share this output or assignment.
        qc.invalidateQueries({ queryKey: ["assistant-work"] }),
        qc.invalidateQueries({ queryKey: ["item-output-version", item.itemId] }),
      ]),
  });

  return {
    pending: decide.isPending || decidingElsewhere,
    held,
    verb: decide.variables?.verb ?? failure?.verb,
    error: failure?.error ?? null,
    reset: () => {
      setFailed(holds, item.itemId, null);
      decide.reset();
    },
    approve: (rev: Rev) => decide.mutate({ verb: "approve", rev }),
    // The promise, not a per-call callback: that one is dropped when turning the device rebuilds the form.
    // A failure is already shown from the mutation's state.
    decline: (reason: string, rev: Rev, onDone?: () => void) => void decide.mutateAsync({ verb: "decline", rev, reason }).then(onDone, () => {}),
    recheck: () => void qc.invalidateQueries({ queryKey: itemKeys.list }),
  };
}

export type ItemDecision = ReturnType<typeof useItemDecision>;
