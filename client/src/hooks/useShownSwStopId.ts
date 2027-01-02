/*
 * useShownSwStopId — the identifier of the stop whose words the task page of a Shipwright 2.0 change shows, from the
 * query that supplies those words: the chat frame where the chat shows (chat view, or "Open as chat"), else the Mission feed. The task query polls on its
 * own and could name a newer stop than the one on screen. Nothing is fetched here: both are read from the cache.
 */
import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";

import { apiFetch } from "../lib/api";
import { fetchMissionContext } from "../lib/missionContextApi";
import { fetchSwChatFrame, swChatKey } from "../lib/swChatApi";
import type { SwRecordContext } from "../lib/swMissionRecord";
import type { GlobalSettings } from "../types";
import { contextKey } from "./useMissionContext";
import { useSwChatOpened } from "./useSwChatOpened";

export function useShownSwStopId(taskId: string): string | undefined {
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => apiFetch<GlobalSettings>("/settings"), enabled: false });
  const frame = useQuery({ queryKey: swChatKey(taskId), queryFn: () => fetchSwChatFrame(taskId), enabled: false });
  const context = useQuery({ queryKey: contextKey(taskId), queryFn: () => fetchMissionContext(taskId), enabled: false });
  // As the chat does: a frame with nothing in it (the change is being read again) keeps what was shown.
  const last = useRef(frame.data);
  if (frame.data?.items.length || frame.data?.live) last.current = frame.data;
  const opened = useSwChatOpened(taskId);
  if (settings.data?.taskView !== "chat" && !opened) return (context.data as SwRecordContext | undefined)?.record?.swStopId;
  return (last.current ?? frame.data)?.entries.find((entry) => entry.action?.type === "resume")?.action?.stopId;
}
