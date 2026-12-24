import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { blockDigest } from "../../lib/orgBlockDigest";
import type { ProposedDecisionEntry } from "../../lib/orgDecisionsApi";

export interface DecisionDraft {
  digest: string;
  text: string;
  saved?: string;
}
type Review = { draft?: DecisionDraft; pending?: boolean };
type Store = { entries: Map<string, Review>; listeners: Set<() => void> };
// Private wording exists only in this app instance's memory, outside persisted query data.
const stores = new WeakMap<QueryClient, Store>();

function storeFor(client: QueryClient): Store {
  let store = stores.get(client);
  if (!store) {
    store = { entries: new Map(), listeners: new Set() };
    stores.set(client, store);
  }
  return store;
}

function identity(entry: ProposedDecisionEntry) {
  return JSON.stringify([entry.timestamp, entry.leadId]);
}

function update(store: Store, key: string, change: Partial<Review>) {
  const value = { ...store.entries.get(key), ...change };
  if (!value.draft && !value.pending) store.entries.delete(key);
  else store.entries.set(key, value);
  for (const listener of store.listeners) listener();
}

export function useDecisionDraft(entry: ProposedDecisionEntry) {
  const store = storeFor(useQueryClient());
  const key = identity(entry);
  const subscribe = useCallback((listener: () => void) => {
    store.listeners.add(listener);
    return () => { store.listeners.delete(listener); };
  }, [store]);
  const snapshot = useCallback(() => store.entries.get(key), [store, key]);
  const data = useSyncExternalStore(subscribe, snapshot);
  return {
    draft: data?.draft,
    pending: !!data?.pending,
    setDraft: (draft?: DecisionDraft) => {
      if (!store.entries.get(key)?.pending) update(store, key, { draft });
    },
  };
}

export function beginDecision(client: QueryClient, entry: ProposedDecisionEntry, approval?: { line?: string }) {
  const store = storeFor(client);
  const key = identity(entry);
  const current = store.entries.get(key);
  const draft = current?.draft;
  if (current?.pending || (draft && (
    draft.digest !== blockDigest(entry.block) || draft.text !== draft.saved || (approval && draft.saved !== approval.line)
  ))) return false;
  update(store, key, { pending: true });
  return true;
}

export function finishDecision(client: QueryClient, entry: ProposedDecisionEntry, resolved: boolean) {
  update(storeFor(client), identity(entry), resolved ? { pending: false, draft: undefined } : { pending: false });
}
