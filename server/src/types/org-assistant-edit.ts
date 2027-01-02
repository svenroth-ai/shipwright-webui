import type { AssistantSchedules } from "../core/assistant-schedules.js";
/*
 * types/org-assistant-edit.ts — canonical shapes of the assistant page's Edit
 * dialogs (assistant-sessions WU 9B, AS-14). Verbatim client mirror:
 * `client/src/lib/assistantEditApi.ts` (CLAUDE.md DO-NOT #7), guarded by
 * `org-assistant-edit-schema-sync.test.ts`.
 *
 *   POST /api/org/leads/:id/settings/:group  body { rev, change }
 *     200 -> AssistantSettingsSavedView
 *     412 -> { error: "conflict", current: AssistantSettingsSnapshot | null }
 */

/** One edit dialog: Leadwright's `state update --group` groups. */
export type AssistantEditGroup = "focus" | "schedules" | "setup-suggestions" | "skill" | "approver" | "reporting" | "wake-output" | "stage" | "roots" | "budget" | "status";

/** What a saved edit did: the record's new revision, and whether anything changed. */
export interface AssistantSettingsSavedView {
  id: string;
  rev: number;
  changed: boolean;
}

/**
 * The record as Leadwright holds it now, for a dialog that lost a race (412):
 * every setting an Edit shows, by value. `wakeFrom` is the assistant whose
 * output an `output_approved` wake listens to; `approver` is "you" or an
 * assistant id.
 */
export interface AssistantSettingsSnapshot {
  rev: number;
  skill: string;
  stage: "watches" | "proposes" | "acts";
  status: "active" | "inactive" | "archived";
  schedules?: AssistantSchedules;
  wakeSchedule: string | null;
  wakeEvent: string | null;
  wakeFrom: string | null;
  output: string;
  approver: string;
  readRoots: string[];
  protectedReadRoots?: string[];
  writeRoots: string[];
  budgetUsd: number | null;
  budgetModel?: string;
  learningModel?: string;
}
