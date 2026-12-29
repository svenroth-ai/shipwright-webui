/*
 * useAssistantItems — the one read of what Leadwright's assistants wait on
 * (`GET /api/org/assistant-items`; assistant-sessions WU 6, moved
 * here by WU 14D so the Inbox and the assistant page share the same query and
 * a decision in one place updates the other).
 *
 * The state file is read without the CLI, but an open `message` item's text and recipient come from one
 * `leadwright message list` read per sender (at most four per request), and a watcher's item reads its session's
 * transcript tail. So the query is not refetched on window focus: it runs on mount and every 30 s, and a decision
 * in `AssistantItemActions` invalidates it (WU 7 3f-bis, fixed in WU 12).
 *
 * Presence gating (WU B1): no state file (404 `leadwright_absent`) and a host
 * outside the allowlist are quiet (no items, no banner, no polling); any other
 * refusal is an error the caller shows (broken is not absent). A request that
 * never reached the server keeps the last good list; when there is none yet,
 * `unread` says so (the assistant page must not say "nothing waits"; the Inbox
 * has its own offline banner and ignores it).
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { ApiError } from "../../lib/externalApi";
import { fetchAssistantItems, itemKeys, type AssistantItemView } from "../../lib/itemsApi";

/** Re-read with the rest of the Inbox: an assistant can open an item at any time. */
const POLL_MS = 30_000;
/** Answers that mean "no Leadwright surface here", not "Leadwright is broken" (as for the fold reminders). */
const QUIET = new Set(["leadwright_absent", "host_not_allowed"]);

export function useAssistantItems(): { items: AssistantItemView[]; error: unknown; isPending: boolean; unread: boolean; readAt: number } {
  const query = useQuery({
    queryKey: itemKeys.list,
    queryFn: fetchAssistantItems,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (q) => (q.state.error instanceof ApiError && QUIET.has(q.state.error.code) ? false : POLL_MS),
  });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const next = query.data?.items.reduce((earliest, item) => {
      const expiry = Date.parse(item.dailyWakeBrake?.resumesAt ?? "");
      return expiry > Date.now() ? Math.min(earliest, expiry) : earliest;
    }, Infinity) ?? Infinity;
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [query.data, now]);
  const refused = query.error instanceof ApiError;
  const answered = query.error instanceof ApiError && !QUIET.has(query.error.code);
  return {
    // A server refusal drops the items React Query kept from the last good read; offline keeps them.
    items: refused ? [] : (query.data?.items ?? []).filter(item => !item.dailyWakeBrake || Date.parse(item.dailyWakeBrake.resumesAt) > Math.max(now, Date.now())),
    isPending: query.isPending,
    error: answered ? query.error : null,
    unread: query.isError && !refused && query.data === undefined,
    // When the list last came back from the server (0 before the first read): the Inbox releases a held proposal only
    // after a read that landed later than the hold (WU 12 rework).
    readAt: query.dataUpdatedAt,
  };
}
