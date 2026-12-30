/*
 * useTriage.ts — TanStack Query hooks for the Triage tab + sidebar badge.
 *
 * Polling cadence: 30 s (matches transcript poll). Auto-suppressed when
 * the tab is not active (TanStack `enabled` flag). Sidebar counts hook
 * has exponential-backoff on 5xx after 3 consecutive failures (LOW
 * external review #14).
 */

import { useCallback } from "react";
import {
  type QueryClient,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { snoozeMutationKey, triageWriteKey } from "./useSnoozePending";
import {
  amendTriageItem,
  dismissTriageItem,
  fetchTriage,
  getTriageCounts,
  promoteTriageItem,
  snoozeTriageItem,
  type AmendBody,
  type PromoteBody,
  type PromoteResult,
  type StatusFlipBody,
  type TriageCountsResponse,
  type TriageItem,
  type TriageListResponse,
  type TriageOrigin,
} from "../lib/triageApi";
import type { TriageEntry } from "../lib/triageFilterSort";

const POLL_MS = 30_000;
const WRITE_AVAILABILITY_RETRY_MS = 1_000;

const itemsKey = (projectId: string) => ["triage", "items", projectId] as const;
const countsKey = ["triage", "counts"] as const;

/** The longest a finished write waits for the reloaded list. */
export const LIST_WAIT_MS = 8_000;

/**
 * Reloads the project's list. A write returns this, so it counts as pending
 * until the list shows it; a list request that hangs frees the buttons anyway.
 */
function reloadList(qc: QueryClient, projectId: string): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    qc.invalidateQueries({ queryKey: itemsKey(projectId) }),
    new Promise((done) => (timer = setTimeout(done, LIST_WAIT_MS))),
  ]).finally(() => clearTimeout(timer));
}

const DEGRADED_ORIGIN: TriageOrigin = { available: false, behind: null };

/**
 * Shared query config for the triage list endpoint. `useTriageItems` and
 * `useTriageDrift` reuse the SAME queryKey + queryFn so TanStack fetches once
 * and each hook applies its own `select` — no duplicate request.
 */
function triageListQuery(projectId: string | undefined, enabled: boolean, poll = true) {
  return {
    queryKey: itemsKey(projectId ?? ""),
    queryFn: (): Promise<TriageListResponse> =>
      projectId
        ? fetchTriage(projectId)
        : Promise.resolve({ items: [], origin: DEGRADED_ORIGIN }),
    enabled: Boolean(projectId) && enabled,
    refetchInterval: poll
      ? (query: { state: { data?: TriageListResponse } }) =>
          query.state.data?.origin.write?.checking === true || query.state.data?.items.some((i) => i.sw === "notice" && !i.detail)
            ? WRITE_AVAILABILITY_RETRY_MS // also 1 s: a 2.0 project that is not read yet
            : POLL_MS
      : (false as const),
    refetchIntervalInBackground: false,
  };
}

export function useTriageItems(
  projectId: string | undefined,
  opts: { enabled?: boolean } = {},
) {
  return useQuery<TriageListResponse, Error, TriageItem[]>({
    ...triageListQuery(projectId, opts.enabled ?? true),
    select: (r) => r.items,
  });
}

/**
 * Origin drift for the staleness banner (shares the list query — no extra
 * fetch). `behind > 0` means locally-visible dismisses may lag until a pull.
 */
export function useTriageDrift(
  projectId: string | undefined,
  opts: { enabled?: boolean } = {},
) {
  // Read-only observer: every card mounts one, and each observer would run its
  // own interval timer — the page's useAllTriageItems owns the polling.
  return useQuery<TriageListResponse, Error, TriageOrigin>({
    ...triageListQuery(projectId, opts.enabled ?? true, false),
    select: (r) => r.origin,
  });
}

/**
 * Aggregated view for the Triage page (iterate-2026-11-08-triage-page-redesign).
 * Derived from `triageListQuery` — same queryKey AND queryFn (the raw
 * `TriageListResponse`) — so it shares the exact cache entry the per-card
 * `useTriageDrift` / modal `useTriageItems` observers use. It is now the
 * POLLING OWNER of the page (the per-project sections that used to drive the
 * 30 s poll are gone), so the refetch interval is NOT overridden here.
 * `combine` is a module-level function so the aggregate keeps a stable
 * identity until a query result actually changes.
 */
export interface TriageProjectStatus {
  projectId: string;
  isLoading: boolean;
  isError: boolean;
  behind: number | null;
  originAvailable: boolean;
  refetch: () => void;
}

export interface TriageAggregate {
  entries: TriageEntry[];
  statuses: TriageProjectStatus[];
}

export function useAllTriageItems(projectIds: readonly string[]): TriageAggregate {
  const combine = useCallback(
    (results: UseQueryResult<TriageListResponse>[]): TriageAggregate => ({
      entries: results.flatMap((r, i) =>
        (r.data?.items ?? []).map((item) => ({ projectId: projectIds[i], item })),
      ),
      statuses: results.map((r, i) => ({
        projectId: projectIds[i],
        isLoading: r.isLoading,
        isError: r.isError,
        behind: r.data?.origin.behind ?? null,
        originAvailable: r.data?.origin.available !== false,
        refetch: () => void r.refetch(),
      })),
    }),
    [projectIds],
  );
  return useQueries({
    queries: projectIds.map((id) => triageListQuery(id, true)),
    combine,
  });
}

export function useTriageCounts(opts: { enabled?: boolean } = {}) {
  return useQuery<TriageCountsResponse>({
    queryKey: countsKey,
    queryFn: getTriageCounts,
    enabled: opts.enabled ?? true,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    retry: (failureCount, _error) => failureCount < 3,
    retryDelay: (failureCount) => Math.min(15_000 * 2 ** failureCount, 300_000),
  });
}

export function usePromoteTriageItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation<PromoteResult, Error, PromoteBody>({
    mutationKey: triageWriteKey(projectId, "promote"),
    mutationFn: (body) => promoteTriageItem(projectId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: countsKey });
      void qc.invalidateQueries({ queryKey: ["external-tasks"] });
      return reloadList(qc, projectId);
    },
  });
}

export function useDismissTriageItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: triageWriteKey(projectId, "dismiss"),
    mutationFn: (body: StatusFlipBody) => dismissTriageItem(projectId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: countsKey });
      return reloadList(qc, projectId);
    },
  });
}

export function useSnoozeTriageItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: snoozeMutationKey(projectId),
    mutationFn: (body: StatusFlipBody) => snoozeTriageItem(projectId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: countsKey });
      return reloadList(qc, projectId);
    },
  });
}

/**
 * Live-refetching view of a single item — a caller (TriageDetailModal) that
 * holds `item` as a one-time prop snapshot from a parent's card click stays
 * current after a mutation invalidates the shared list cache (e.g. Edit /
 * amend), instead of displaying stale pre-mutation content in an already-open
 * modal. Falls back to the prop when the cache has no entry yet (first paint)
 * or the item fell out of the resolved set.
 */
export function useTriageDisplayItem(projectId: string, item: TriageItem): TriageItem {
  const liveItems = useTriageItems(projectId);
  return liveItems.data?.find((i) => i.id === item.id) ?? item;
}

export function useAmendTriageItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: triageWriteKey(projectId, "amend"),
    mutationFn: (body: AmendBody) => amendTriageItem(projectId, body),
    onSuccess: () => reloadList(qc, projectId),
  });
}
