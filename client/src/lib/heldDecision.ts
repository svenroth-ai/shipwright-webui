/*
 * useHeldDecision — the one way an Inbox entry is decided. It knows nothing of
 * who decides: the caller says how to send, what the person saw (`rev`) and
 * which list shows the entry.
 *
 * While a decision runs every button of the entry is disabled. Afterwards
 * (success or not) the list is read again. A lost reply (`mayHaveRun`) may have
 * decided the entry anyway, so its buttons stay held, in every place it is shown
 * (the hold is kept per entry, not per button set), until a read of the list has
 * SUCCEEDED after that reply; while the re-read fails they stay held and
 * `recheck` re-reads (never re-sends).
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useIsMutating, useMutation, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";

/** `rev` was sent; `shown` is the revision on screen when it failed (newer if the entry changed under an open menu). */
export interface DecisionFailure<V, R> {
  error: Error;
  sent: V;
  rev: R;
  shown: R;
  /** After a plain refusal: what the re-read it caused showed (`revAfter`). */
  next?: R;
}

/** Per query client (the one that holds the lists): entry key -> when a decision on it may have run unseen. */
type Holds = { since: Map<string, number>; failed: Map<string, DecisionFailure<unknown, unknown>>; listeners: Set<() => void> };
const holdsByClient = new WeakMap<QueryClient, Holds>();
function holdsOf(qc: QueryClient): Holds {
  let h = holdsByClient.get(qc);
  if (h === undefined) {
    h = { since: new Map(), failed: new Map(), listeners: new Set() };
    holdsByClient.set(qc, h);
  }
  return h;
}
function setHeld(h: Holds, entryKey: string, at: number | null): void {
  if (at === null) h.since.delete(entryKey);
  else h.since.set(entryKey, at);
  h.listeners.forEach((l) => l());
}

/** The last failure is kept per entry too: turning the device rebuilds the buttons while a request runs. */
function setFailed(h: Holds, entryKey: string, failure: DecisionFailure<unknown, unknown> | null): void {
  if (failure === null) h.failed.delete(entryKey);
  else h.failed.set(entryKey, failure);
  h.listeners.forEach((l) => l());
}

/** Leaving a page forgets the shown failures, as it did when each button set kept its own. */
export function useForgetDecisionFailuresOnLeave(): void {
  const qc = useQueryClient();
  useEffect(() => () => holdsOf(qc).failed.clear(), [qc]);
}

interface Options<V, R> {
  /** Names the entry across all places it is shown. */
  entryKey: string;
  /** One per entry: every place disables together while any of them decides. */
  mutationKey: readonly unknown[];
  /** The list that shows the entry; only a successful read of it ends a hold. */
  listKey: QueryKey;
  /** The revision on screen now. */
  rev: R;
  /** The revision a decision carries: what the person saw when they chose. */
  revOf: (sent: V) => R;
  send: (decision: V) => Promise<unknown>;
  /** True: the server may have executed the decision although the reply says otherwise. */
  mayHaveRun: (error: Error) => boolean;
  /** The server confirmed it: take the entry out of the cached list now. */
  onDecided: (qc: QueryClient, sent: V) => void;
  /** The entry's revision in the list just read; undefined when it is not listed. Lets a plain refusal stay over it. */
  revAfter?: (qc: QueryClient) => R | undefined;
  /** What else to read again, besides the list. */
  alsoRead?: readonly QueryKey[];
}

export function useHeldDecision<V, R>({ entryKey, mutationKey, listKey, rev, revOf, send, mayHaveRun, onDecided, revAfter, alsoRead = [] }: Options<V, R>) {
  const qc = useQueryClient();
  const holds = holdsOf(qc);
  const subscribe = useCallback(
    (onChange: () => void) => {
      holds.listeners.add(onChange);
      return () => void holds.listeners.delete(onChange);
    },
    [holds],
  );
  const heldAt = useSyncExternalStore(subscribe, () => holds.since.get(entryKey) ?? null);
  const stored = useSyncExternalStore(subscribe, () => holds.failed.get(entryKey) ?? null) as DecisionFailure<V, R> | null;
  const listReadAt = useSyncExternalStore(
    useCallback((onChange: () => void) => qc.getQueryCache().subscribe(onChange), [qc]),
    () => qc.getQueryState(listKey)?.dataUpdatedAt ?? 0,
  );
  const held = heldAt !== null && listReadAt <= heldAt;
  // A successful read since the lost reply ends the hold for every button set of this entry.
  useEffect(() => {
    if (heldAt !== null && listReadAt > heldAt) setHeld(holds, entryKey, null);
  }, [holds, heldAt, listReadAt, entryKey]);

  const decidingElsewhere = useIsMutating({ mutationKey }) > 0;
  const decide = useMutation<unknown, Error, V>({
    mutationKey,
    mutationFn: send,
    onMutate: () => {
      setHeld(holds, entryKey, null);
      setFailed(holds, entryKey, null);
    },
    onSuccess: (_result, sent) => onDecided(qc, sent),
    onError: (error, sent) => {
      setFailed(holds, entryKey, { error, sent, rev: revOf(sent), shown: rev });
      if (mayHaveRun(error)) setHeld(holds, entryKey, Date.now());
    },
    // Read again before the buttons come back, also after a failure: a lost reply may have decided the entry anyway.
    onSettled: async (_result, error) => {
      await Promise.all([listKey, ...alsoRead].map((queryKey) => qc.invalidateQueries({ queryKey })));
      const failed = holds.failed.get(entryKey);
      if (error && !mayHaveRun(error) && revAfter && failed?.error === error) setFailed(holds, entryKey, { ...failed, next: revAfter(qc) });
    },
  });

  return {
    pending: decide.isPending || decidingElsewhere,
    held,
    /** What this button set sent last. */
    sent: decide.variables,
    /** The last failure of the entry, over whatever revision is shown. */
    lastFailure: stored,
    /** As `failure`, and also over the revision the re-read after a plain refusal brought. */
    lingeringFailure: stored !== null && [stored.rev, stored.shown, stored.next].includes(rev) ? stored : null,
    /** A failure belongs to the revisions it happened between: a later one starts clean. */
    failure: stored !== null && (stored.rev === rev || stored.shown === rev) ? stored : null,
    reset: () => {
      setFailed(holds, entryKey, null);
      decide.reset();
    },
    mutate: decide.mutate,
    mutateAsync: decide.mutateAsync,
    recheck: () => void qc.invalidateQueries({ queryKey: listKey }),
  };
}

/** Drops one entry of a cached list without counting as a read: a local edit must not end another entry's hold. */
export function dropFromList<T>(qc: QueryClient, listKey: QueryKey, without: (old: T) => T): void {
  const readAt = qc.getQueryState(listKey)?.dataUpdatedAt;
  qc.setQueryData<T>(listKey, (old) => (old === undefined ? old : without(old)), { updatedAt: readAt });
}
