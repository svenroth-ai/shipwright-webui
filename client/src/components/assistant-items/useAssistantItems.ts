/*
 * useAssistantItems — the one read of what Leadwright's assistants wait on
 * (`GET /api/org/assistant-items`, no CLI call; assistant-sessions WU 6, moved
 * here by WU 14D so the Inbox and the assistant page share the same query and
 * a decision in one place updates the other).
 *
 * Presence gating (WU B1): no state file (404 `leadwright_absent`) and a host
 * outside the allowlist are quiet (no items, no banner, no polling); any other
 * refusal is an error the caller shows (broken is not absent). A request that
 * never reached the server keeps the last good list; when there is none yet,
 * `unread` says so (the assistant page must not say "nothing waits"; the Inbox
 * has its own offline banner and ignores it).
 */
import { useQuery } from "@tanstack/react-query";

import { ApiError } from "../../lib/externalApi";
import { fetchAssistantItems, itemKeys, type AssistantItemView } from "../../lib/itemsApi";

/** Re-read with the rest of the Inbox: an assistant can open an item at any time. */
const POLL_MS = 30_000;
/** Answers that mean "no Leadwright surface here", not "Leadwright is broken" (as for the fold reminders). */
const QUIET = new Set(["leadwright_absent", "host_not_allowed"]);

export function useAssistantItems(): { items: AssistantItemView[]; error: unknown; isPending: boolean; unread: boolean } {
  const query = useQuery({
    queryKey: itemKeys.list,
    queryFn: fetchAssistantItems,
    retry: false,
    refetchInterval: (q) => (q.state.error instanceof ApiError && QUIET.has(q.state.error.code) ? false : POLL_MS),
  });
  const refused = query.error instanceof ApiError;
  const answered = query.error instanceof ApiError && !QUIET.has(query.error.code);
  return {
    // A server refusal drops the items React Query kept from the last good read; offline keeps them.
    items: refused ? [] : (query.data?.items ?? []),
    isPending: query.isPending,
    error: answered ? query.error : null,
    unread: query.isError && !refused && query.data === undefined,
  };
}
