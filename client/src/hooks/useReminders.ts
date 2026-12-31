/*
 * useReminders — the one shared read of what is due (campaign reminders-webui,
 * W3). ONE query key for the Inbox page and the sidebar count, so they never
 * disagree and never cost a second CLI run. The server asks the Shipwright
 * reminder CLI (the WebUI never reads or writes reminders.jsonl itself).
 *
 * The count is an alert, so it only counts what was actually READ: a project
 * whose answer is a problem state contributes nothing to the number, and the
 * Inbox page shows the problem itself (never as "nothing due").
 */
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import {
  fetchRemindersDue,
  hasData,
  reminderAdd,
  reminderDone,
  reminderSnooze,
  type ReminderAddBody,
  type RemindersDueResponse,
  type ReminderProjectDue,
} from "../lib/remindersApi";

export const REMINDERS_KEY = ["reminders-due"] as const;

/** Due reminders change by the day, not by the second; a focus refetch covers the rest. */
const POLL_MS = 120_000;

/** Clients whose next read was asked for by the operator ("Try again", "Check again"). */
const freshNext = new WeakSet<QueryClient>();

export function useRemindersDue() {
  const qc = useQueryClient();
  return useQuery<RemindersDueResponse>({
    queryKey: REMINDERS_KEY,
    queryFn: () => fetchRemindersDue(freshNext.delete(qc)),
    // Last known values are being confirmed: ask again soon.
    refetchInterval: (query) => (query.state.data?.projects.some((p) => p.lastKnown) ? 1_000 : POLL_MS),
    refetchIntervalInBackground: false,
    staleTime: 60_000, // a tab refocus must not start a burst of tool runs (writes invalidate explicitly)
    retry: false,
  });
}

/** Ask again, past a failure the server still holds; the polls stay as they are. */
export function useRemindersRecheck(): () => Promise<void> {
  const qc = useQueryClient();
  return useCallback(() => {
    freshNext.add(qc);
    return qc.refetchQueries({ queryKey: REMINDERS_KEY });
  }, [qc]);
}

/** Items the operator has to look at: due reminders + expired parked triage. Confirmed answers only: a bare number carries no mark. */
export function countDueItems(projects: readonly ReminderProjectDue[] | undefined): number {
  let n = 0;
  for (const p of projects ?? []) if (hasData(p) && !p.lastKnown) n += p.items?.length ?? 0;
  return n;
}

function useWrite<V>(fn: (v: V) => ReturnType<typeof reminderDone>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Returned, so the mutation settles (and the row stays locked) only once the list is re-read; also after a refusal,
    // which usually means the entry was already handled elsewhere.
    onSettled: () => qc.invalidateQueries({ queryKey: REMINDERS_KEY }),
  });
}

export const useReminderDone = () =>
  useWrite<{ projectId: string; id: string }>((v) => reminderDone(v.projectId, v.id));

export const useReminderSnooze = () =>
  useWrite<{ projectId: string; id: string; until: string }>((v) => reminderSnooze(v.projectId, v.id, v.until));

export const useReminderAdd = () =>
  useWrite<{ projectId: string; body: ReminderAddBody }>((v) => reminderAdd(v.projectId, v.body));
