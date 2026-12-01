/*
 * task-lead-kind.ts — assistant-sessions WU 4A1 (binding: keep the ExternalTask
 * fields `leadTaskKind`, `skillCheckSkill`, `skillCheckControl`).
 *
 * Leadwright reads `leadTaskKind` ("task" | "skill-check") and
 * `skillCheckSkill` from the task record in `task-launch-spec` (Leadwright
 * origin/main `lib/task-launch-spec.ts`, TASK_KIND_FIELD / SKILL_CHECK_SKILL_FIELD);
 * whoever creates a skill-check task writes them (Leadwright unit 9), plus
 * `skillCheckControl` (whether control is switched on). The WebUI never
 * writes them; its store loader validates every field it knows and drops the
 * rest, so without this module a WebUI persist would silently delete them.
 * Malformed values are dropped per field (the store's soft-drop rule). Lives
 * in its own module so the grandfathered sdk-sessions-store stays within its
 * bloat ceiling.
 */

import type { TaskAssistantSessionFields } from "./task-assistant-session.js";
import type { TaskTriageLink } from "./task-triage-link.js";

export type LeadTaskKind = "task" | "skill-check";

export interface TaskLeadKindFields {
  leadTaskKind?: LeadTaskKind;
  skillCheckSkill?: string;
  skillCheckControl?: boolean;
}

/** Read the fields from a persisted record; malformed values are absent. */
export function readTaskLeadKindFields(src: Record<string, unknown>): TaskLeadKindFields {
  const out: TaskLeadKindFields = {};
  if (src.leadTaskKind === "task" || src.leadTaskKind === "skill-check") out.leadTaskKind = src.leadTaskKind;
  if (typeof src.skillCheckSkill === "string" && src.skillCheckSkill !== "") out.skillCheckSkill = src.skillCheckSkill;
  if (typeof src.skillCheckControl === "boolean") out.skillCheckControl = src.skillCheckControl;
  return out;
}

/** The ExternalTask fields that live outside the grandfathered store module. */
export interface ExternalTaskSideFields extends TaskTriageLink, TaskLeadKindFields, TaskAssistantSessionFields {}
