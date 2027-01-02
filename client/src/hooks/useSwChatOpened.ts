/*
 * useSwChatOpened — whether "Open as chat" has opened the chat of a 2.0 change on the page that is showing (terminal
 * view). It lives in the query cache, so the header reads the same source as the chat; leaving the page resets it.
 */
import { useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

const openedKey = (taskId: string) => ["sw-chat-opened", taskId] as const;

export function useSwChatOpened(taskId: string): boolean {
  return useQuery({ queryKey: openedKey(taskId), queryFn: () => false, enabled: false }).data ?? false;
}

/** For the one place that mounts the chat: also opens it, and closes it again when it goes. */
export function useOpenSwChat(taskId: string): [boolean, () => void] {
  const client = useQueryClient();
  const opened = useSwChatOpened(taskId);
  useEffect(() => () => void client.setQueryData(openedKey(taskId), false), [client, taskId]);
  const open = useCallback(() => void client.setQueryData(openedKey(taskId), true), [client, taskId]);
  return [opened, open];
}
