/*
 * AuditLogModal — bounded, paginated structured view of a lead's
 * `audit.jsonl` (Docs block "Open log", AC-2). Never fetches the whole
 * growing file: each page is `fetchLeadAuditLog`'s bounded response, with a
 * "Load older" button appending the next page via its `nextCursor`.
 */

import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { AlertCircle, FileQuestion, Loader2 } from "lucide-react";

import { fetchLeadAuditLog, type AuditLogEntry } from "../../lib/orgApi";
import { ApiError } from "../../lib/externalApi";
import { OrgViewerDialog } from "./OrgViewerDialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadId: string;
}

function EntryRow({ entry }: { entry: AuditLogEntry }) {
  if (!entry.parsed) {
    return (
      <pre className="whitespace-pre-wrap break-all rounded-[6px] bg-[var(--color-muted-bg,#ede8e1)]/40 p-2 text-[12px] text-[var(--color-muted,#6b7280)]">
        {entry.raw}
      </pre>
    );
  }
  return (
    <pre className="whitespace-pre-wrap break-all rounded-[6px] bg-[var(--color-muted-bg,#ede8e1)]/40 p-2 text-[12px] text-[var(--color-text,#1a1a1a)]">
      {JSON.stringify(entry.parsed, null, 2)}
    </pre>
  );
}

export function AuditLogModal({ open, onOpenChange, leadId }: Props) {
  // Code-review fix: pages were previously accumulated via a side effect
  // inside `queryFn` (`setPages` called from there). That silently broke on
  // a cache-served remount — close the modal, reopen it within the default
  // 5-minute gcTime, and TanStack Query serves the cached page WITHOUT
  // re-invoking `queryFn`, so local `pages` state (re-initialized empty on
  // remount) never got populated and the modal rendered blank. One query
  // PER cursor page (via `useQueries`), with entries derived directly from
  // each query's own `data` rather than a side effect, has no such gap: a
  // cache hit on remount still returns `data` immediately.
  const [cursors, setCursors] = useState<(number | undefined)[]>([undefined]);

  const queries = useQueries({
    queries: cursors.map((cursor) => ({
      queryKey: ["org", "lead-audit", leadId, cursor],
      queryFn: () => fetchLeadAuditLog(leadId, { before: cursor }),
      enabled: open,
      retry: false,
    })),
  });

  const isLoading = queries[0]?.isLoading ?? false;
  // Doubt-review fix: reading only queries[0]'s error hid a failure on any
  // page after the first — existing rows just sat there with no error UI
  // and no way to retry the page that actually failed.
  const error = queries.find((q) => q.error)?.error;
  const isFetching = queries.some((q) => q.isFetching);
  const lastQuery = queries[queries.length - 1];
  const lastFailed = lastQuery?.isError ?? false;
  const hasMore = lastQuery?.data ? lastQuery.data.nextCursor !== null : true;

  const notFound = error instanceof ApiError && error.status === 404;
  const entries: AuditLogEntry[] = queries.flatMap((q) => q.data?.entries ?? []);

  function loadOlder() {
    // Doubt-review fix: a failed last page must be RETRIED at its own
    // cursor, not re-derived from `lastQuery.data` (undefined on error) —
    // that previously fell back to `undefined`, silently re-fetching page
    // ONE into a new slot instead of the page that actually failed.
    if (lastFailed) {
      void lastQuery?.refetch();
      return;
    }
    const next = lastQuery?.data?.nextCursor ?? undefined;
    // Doubt-review fix: two rapid clicks can both fire before `cursors`'s
    // state update is reflected in a re-render, so both computed the SAME
    // `next` from the same stale `lastQuery` closure and appended a
    // duplicate cursor. The functional updater sees each prior queued
    // update in order, so this idempotency check catches the second click.
    setCursors((prev) => (prev[prev.length - 1] === next ? prev : [...prev, next]));
  }

  return (
    <OrgViewerDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setCursors([undefined]);
        }
        onOpenChange(o);
      }}
      testId="org-audit-log-modal"
      closeTestId="org-audit-log-close"
      title={`${leadId}/audit.jsonl`}
      subtitle="Newest first."
      mono
    >
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {isLoading && entries.length === 0 && (
              <div className="flex h-full items-center justify-center text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="org-audit-log-loading">
                <Loader2 size={16} className="mr-2 animate-spin" /> Loading…
              </div>
            )}
            {!isLoading && notFound && entries.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="org-audit-log-not-found">
                <FileQuestion size={20} aria-hidden="true" />
                <span>No audit log recorded yet.</span>
              </div>
            )}
            {!isLoading && error && !notFound && entries.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-error, #DC2626)" }} data-testid="org-audit-log-error">
                <AlertCircle size={20} aria-hidden="true" />
                <span>Couldn't load the audit log: {error instanceof Error ? error.message : "unknown error"}</span>
              </div>
            )}
            {entries.length > 0 && (
              <div className="flex flex-col gap-2" data-testid="org-audit-log-entries">
                {entries.map((entry, i) => (
                  <EntryRow key={i} entry={entry} />
                ))}
                {lastFailed && (
                  <span
                    className="self-center text-[12px]"
                    style={{ color: "var(--color-error, #DC2626)" }}
                    data-testid="org-audit-log-page-error"
                  >
                    Couldn't load the next page — try again.
                  </span>
                )}
                {hasMore && (
                  <button
                    type="button"
                    disabled={isFetching}
                    onClick={loadOlder}
                    className="ax-btn2 mt-2 self-center"
                    data-testid="org-audit-log-load-older"
                  >
                    {isFetching ? "Loading…" : lastFailed ? "Retry" : "Load older entries"}
                  </button>
                )}
              </div>
            )}
          </div>
    </OrgViewerDialog>
  );
}
