/*
 * useChatRemote — Remote Control of a chat task for the info panel's row (FR-01.86, E-10, R-15).
 *
 * React Query: GET while the panel is active and the document visible (every 3 s while the state is moving - connecting or
 * waiting - else every 15 s), POST then the new state at once. 404 and 409 (this task has no chat) are not retried.
 * Imports nothing from components/chat/.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ChatRemoteHttpError, fetchChatRemote, setChatRemote, type RemoteView } from "../lib/chatRemoteApi";

export const REMOTE_FAST_MS = 3_000;
export const REMOTE_SLOW_MS = 15_000;

const key = (taskId: string) => ["chat-remote", taskId] as const;
const visible = (): boolean => typeof document === "undefined" || document.visibilityState !== "hidden";

/** How often to ask next, or false to stop: not while the panel is hidden or the document is in the background. */
export function remoteInterval(active: boolean, state: RemoteView["state"] | undefined, isVisible: boolean, pending = false): number | false {
  if (!active || !isVisible) return false;
  return pending || state === "connecting" || state === "waiting" ? REMOTE_FAST_MS : REMOTE_SLOW_MS;
}

export function useChatRemote(taskId: string, active: boolean) {
  const qc = useQueryClient();
  const query = useQuery<RemoteView>({
    queryKey: key(taskId),
    queryFn: () => fetchChatRemote(taskId),
    enabled: active,
    refetchInterval: (q) => remoteInterval(active, q.state.data?.state, visible(), q.state.data?.pending === true),
    refetchIntervalInBackground: false,
    staleTime: 0,
    retry: (count, err) => !(err instanceof ChatRemoteHttpError && (err.status === 404 || err.status === 409)) && count < 2,
  });
  const mutation = useMutation({
    mutationFn: (change: boolean | "connect") => setChatRemote(taskId, change),
    onSuccess: (view) => {
      qc.setQueryData(key(taskId), view);
      void qc.invalidateQueries({ queryKey: key(taskId) });
    },
  });
  return {
    view: query.data,
    /** The task has no chat (404, 409): the row says it is not available and offers no switch. */
    unavailable: query.error instanceof ChatRemoteHttpError && (query.error.status === 404 || query.error.status === 409),
    isError: query.isError,
    /** The position a request in flight asks for (the switch shows it, busy), else undefined. */
    target: mutation.isPending && typeof mutation.variables === "boolean" ? mutation.variables : undefined,
    pending: mutation.isPending,
    switchError: mutation.isError,
    setEnabled: (enabled: boolean) => mutation.mutate(enabled),
    /** "Connect now": starts the connection without storing the chat's own choice. */
    connect: () => mutation.mutate("connect"),
  };
}
