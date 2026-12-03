/*
 * Shared types for the Inbox page split (C7 — 2026-05-26).
 *
 * These types were file-local in `InboxPage.tsx` before the split. They are
 * composed from existing domain types (`InboxItem`, `Project`) — no parallel
 * hand-rolled DTOs (per external-plan-review medium finding #6).
 */
import type { InboxItem } from "../../lib/externalApi";
import type { AssistantItemView } from "../../lib/itemsApi";
import type { Project } from "../../types";
import type { ReminderEntry } from "./reminderModel";

export interface SessionGroup {
  sessionUuid: string;
  taskId: string;
  taskTitle: string;
  items: InboxItem[];
}

export interface ProjectGroup {
  projectId: string;
  projectName: string;
  /**
   * Resolved Project object, so the group header can read
   * `settings.color` for the color-chip override. Absent for the
   * synthesized "Unassigned" bucket.
   */
  project?: Project;
  sessions: SessionGroup[];
  /** Due reminders + expired parked-triage entries of this project (W3); absent = none. */
  reminders?: ReminderEntry[];
  /** A watcher's proposed answers placed in this group (WU 12 rework, `watcherPlacement.ts`); absent = none. */
  watchers?: PlacedWatcher[];
  /** Session items + reminders + placed watcher items. */
  totalItems: number;
}

/** One watcher item in a project group: under its session's awaiting row (`pairedWith`), or a plain row of its own. */
export interface PlacedWatcher {
  item: AssistantItemView;
  /** `question`: the anchor row's identity including its question text (`rowIdentity`), so a new question under a key that names only the task is told apart. */
  pairedWith: { sessionUuid: string; anchorKey: string; rowId: string; question: string } | null;
}
