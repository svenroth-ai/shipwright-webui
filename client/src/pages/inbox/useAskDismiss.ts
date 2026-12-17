/*
 * useAskDismiss — "Dismiss" for a waiting AskUserQuestion row (FR-01.04, restored
 * by iterate-2026-12-17-lost-controls). Dismissing HIDES the row only: the server
 * remembers the tool-use id as dismissed (POST /api/external/inbox/:id/dismiss);
 * the Claude session behind it is untouched and the task still shows that it
 * waits. Only the `ask_tool` kind has such a route: a text question clears
 * itself when answered (FR-01.04) and the other kinds are read-only hand-offs.
 */
import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { dismissInboxItem, type InboxItem } from "../../lib/externalApi";

export interface AskDismiss {
  /** Resolves true once the server has hidden the question, false when the request failed (the row stays and can be retried). */
  dismiss: () => Promise<boolean>;
  dismissing: boolean;
  failed: boolean;
}

export function useAskDismiss(item: InboxItem): AskDismiss | null {
  const qc = useQueryClient();
  const inFlight = useRef(false); // set synchronously: two activations before the re-render must send ONE request
  const mutation = useMutation({
    mutationFn: dismissInboxItem,
    // On settle, not only on success: a 404 (the question was answered in the terminal meanwhile) must refresh the list too.
    onSettled: () => qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY }),
  });
  if (item.kind !== "ask_tool") return null;
  const toolUseId = item.toolUseId;
  return {
    dismiss: () => {
      if (inFlight.current) return Promise.resolve(false);
      inFlight.current = true;
      return mutation.mutateAsync(toolUseId).then(() => true, () => false).finally(() => {
        inFlight.current = false;
      });
    },
    dismissing: mutation.isPending,
    failed: mutation.isError,
  };
}
