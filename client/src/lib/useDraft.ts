/*
 * useDraft — typed input that must survive a remount (FR-01.38). Turning a
 * tablet moves the Inbox details between a side panel and a bottom sheet, which
 * rebuilds the form; the text is kept here per QueryClient (one per app, one per
 * test). Setting the initial value drops the entry, so nothing piles up.
 */
import { useCallback, useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

const stores = new WeakMap<QueryClient, Map<string, unknown>>();

/** Leaving a page forgets its drafts: no dialog reopens by itself on the way back. */
export function useForgetDraftsOnLeave(): void {
  const client = useQueryClient();
  useEffect(() => () => void stores.get(client)?.clear(), [client]);
}

/** Drops these drafts when the owner goes away (its details were closed or replaced). */
export function useForgetDraftsWith(keys: readonly string[]): void {
  const client = useQueryClient();
  const joined = JSON.stringify(keys);
  useEffect(
    () => () => {
      for (const key of JSON.parse(joined) as string[]) stores.get(client)?.delete(key);
    },
    [client, joined],
  );
}

export function useDraft<T>(key: string, initial: T): [T, (value: T) => void] {
  const client = useQueryClient();
  let store = stores.get(client);
  if (!store) {
    store = new Map();
    stores.set(client, store);
  }
  const map = store;
  const [state, setState] = useState(() => ({ key, value: map.has(key) ? (map.get(key) as T) : initial }));
  // The same component can be reused for another entry: read that entry's draft.
  if (state.key !== key) setState({ key, value: map.has(key) ? (map.get(key) as T) : initial });
  const set = useCallback(
    (value: T) => {
      if (value === initial) map.delete(key);
      else map.set(key, value);
      setState({ key, value });
    },
    [map, key, initial],
  );
  return [state.value, set];
}
