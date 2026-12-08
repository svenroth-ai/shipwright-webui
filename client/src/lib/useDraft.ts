/*
 * useDraft — typed input that must survive a remount (FR-01.38). Turning a
 * tablet moves the Inbox details between a side panel and a bottom sheet, which
 * rebuilds the form; the text is kept here per QueryClient (one per app, one per
 * test). Setting the initial value drops the entry, so nothing piles up. A draft
 * can be dropped from outside (a send that finished after its form was rebuilt):
 * every reader sees that. `initial` must be a primitive.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

type Store = { map: Map<string, unknown>; owners: Map<string, number>; listeners: Set<() => void> };
const stores = new WeakMap<QueryClient, Store>();

function storeOf(client: QueryClient): Store {
  let store = stores.get(client);
  if (!store) {
    store = { map: new Map(), owners: new Map(), listeners: new Set() };
    stores.set(client, store);
  }
  return store;
}

/** Forgets one draft, also for the form that shows it now. */
export function dropDraft(client: QueryClient, key: string): void {
  const store = storeOf(client);
  if (store.map.delete(key)) store.listeners.forEach((l) => l());
}

/** Leaving a page forgets its drafts: no dialog reopens by itself on the way back. */
export function useForgetDraftsOnLeave(): void {
  const client = useQueryClient();
  useEffect(() => () => stores.get(client)?.map.clear(), [client]);
}

/**
 * Drops these drafts when the owner goes away (its details were closed or
 * replaced). An owner that only moves (a row that changes its place is rebuilt
 * in the same update) takes them along: the drop waits and counts owners.
 */
export function useForgetDraftsWith(keys: readonly string[]): void {
  const client = useQueryClient();
  const joined = JSON.stringify(keys);
  useEffect(() => {
    const mine = JSON.parse(joined) as string[];
    const { owners } = storeOf(client);
    for (const key of mine) owners.set(key, (owners.get(key) ?? 0) + 1);
    return () => {
      for (const key of mine) owners.set(key, (owners.get(key) ?? 1) - 1);
      queueMicrotask(() => {
        for (const key of mine) if (!owners.get(key)) dropDraft(client, key);
      });
    };
  }, [client, joined]);
}

export function useDraft<T>(key: string, initial: T): [T, (value: T) => void] {
  const store = storeOf(useQueryClient());
  const subscribe = useCallback(
    (onChange: () => void) => {
      store.listeners.add(onChange);
      return () => void store.listeners.delete(onChange);
    },
    [store],
  );
  const value = useSyncExternalStore(subscribe, () => (store.map.has(key) ? (store.map.get(key) as T) : initial));
  const set = useCallback(
    (next: T) => {
      if (next === initial) store.map.delete(key);
      else store.map.set(key, next);
      store.listeners.forEach((l) => l());
    },
    [store, key, initial],
  );
  return [value, set];
}
