import type { AssistantSchedules } from "./assistantSchedules";
/*
 * assistantEditApi.ts — the assistant page's Edit dialogs (assistant-sessions
 * WU 9B, AS-14) over `POST /api/org/leads/:id/settings/:group`. Every save
 * goes through Leadwright's CLI on the server with the operator secret and
 * the page's rev as If-Match; the browser never sees the secret.
 *
 * Every type below is a VERBATIM mirror of `server/src/types/org-assistant-edit.ts`
 * (canonical) — CLAUDE.md DO-NOT #7, guarded by
 * `server/src/types/org-assistant-edit-schema-sync.test.ts`.
 */

import type { LearningFocus } from "./learningFocus";
import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";
import { cliErrorText, type AssistantPageView } from "./assistantApi";
import { NetworkError } from "./assistantWizardApi";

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

/** The page's view as the snapshot shape, so a dialog starts from either the same way. */
export function snapshotFromView(view: AssistantPageView): AssistantSettingsSnapshot {
  return {
    rev: view.rev,
    skill: view.skill,
    stage: view.stage,
    status: view.status,
    ...(view.schedules?{schedules:view.schedules}:{}),
    wakeSchedule: view.wake.schedule,
    wakeEvent: view.wake.event,
    wakeFrom: view.wake.from?.id ?? null,
    output: view.output,
    approver: view.approver?.id ?? "you",
    readRoots: view.readRoots,
    ...(view.protectedReadRoots === undefined ? {} : { protectedReadRoots: view.protectedReadRoots }),
    writeRoots: view.writeRoots,
    budgetUsd: view.budgetUsd,
    ...(view.budgetModel === undefined ? {} : { budgetModel: view.budgetModel }),
    ...(view.learningModel === undefined ? {} : { learningModel: view.learningModel }),
  };
}

/** `POST /api/org/leads/:id/settings/:group` — one dialog's save. */
export async function saveAssistantSettings(id: string, group: AssistantEditGroup, rev: number, change: Record<string, unknown>): Promise<AssistantSettingsSavedView> {
  let r: Response;
  try {
    r = await fetch(`${ORG_API}/leads/${encodeURIComponent(id)}/settings/${group}`, {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rev, change }),
    });
  } catch {
    throw new NetworkError();
  }
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as AssistantSettingsSavedView;
}

/** A save that lost the race: another writer changed the record first (412). */
export function isConflict(err: unknown): boolean {
  return err instanceof ApiError && err.status === 412;
}

/** The record as it is now, when a save lost the race (412); null otherwise (or when the server could not project it). */
export function conflictSnapshot(err: unknown): AssistantSettingsSnapshot | null {
  if (!(err instanceof ApiError) || err.status !== 412) return null;
  const current = err.payload.current;
  return typeof current === "object" && current !== null ? (current as AssistantSettingsSnapshot) : null;
}

/** Plain words for a failed save. A 412 is shown by the dialog with the new state, not here. */
export function editErrorText(err: unknown): string {
  // The request may have reached the server before the answer was lost; a retry with the old rev is a harmless 412.
  if (err instanceof NetworkError) return "Couldn't reach the server, so it is not known whether this was saved. The page reads it again; check it before trying again.";
  if (!(err instanceof ApiError)) return "Something went wrong. Try again.";
  const p = err.payload;
  if (p.outcomeUnknown === true) return "Leadwright did not answer clearly, so it is not known whether this was saved. The page reads it again; check it before trying again.";
  if (err.status === 412) return "Someone else changed this assistant while the dialog was open. Nothing was saved.";
  switch (err.code) {
    case "schedules_update_required":
      return "Update Leadwright to save separate schedules. Nothing was saved.";
    case "suggestions_update_required":
      return "Update Leadwright to save setup reminders. Nothing was saved.";
    case "focus_update_required":
      return "Update Leadwright to save learning focus changes. Nothing was saved.";
    case "skill_not_checked":
      return "Run the skill check on this skill first; a skill is changed only after its check. Nothing was saved.";
    case "operator_route_refused":
      return "This change is only allowed from the Command Center page itself, opened at one of its trusted addresses. Nothing was saved.";
    case "operator_secret_unavailable":
      return "Leadwright's operator secret could not be read on the server. Run `leadwright secrets init` once. Nothing was saved.";
    case "validation":
      return `Leadwright refused it: ${typeof p.message === "string" && p.message ? p.message : "a value is not valid"}. Nothing was saved.`;
    case "busy":
      return "Leadwright is busy right now. Nothing was saved; try again in a moment.";
    case "denied":
      return "Leadwright denied the change (the operator secret did not match). Nothing was saved.";
    case "unknown_lead":
      return "This assistant is no longer on the org chart. Nothing was saved.";
    default:
      return err.status < 500 ? `The server refused (${err.code}). Nothing was saved.` : `Couldn't save: ${cliErrorText(err)}.`;
  }
}

export async function refineFocus(id: string, text: string, turns: { question: string; answer: string }[], assistantRevision?: number) {
  const response = await fetch(`${ORG_API}/leads/${encodeURIComponent(id)}/refine-focus`, {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, turns, ...(assistantRevision!==undefined?{structured:true,assistantRevision}:{}) }),
  });
  if (!response.ok) throw await decodeApiError(response);
  return await response.json() as { question: string; draft: string; costUsd: number; learningFocus?: LearningFocus };
}
