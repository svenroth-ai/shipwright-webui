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
import { readTaskAssistantWork, type TaskAssistantWorkFields } from "./task-assistant-work.js";
import { readTaskIdempotency, type TaskIdempotencyFields } from "./task-idempotency.js";
import type { TaskTriageLink } from "./task-triage-link.js";

/**
 * `wake` (wake-session WU 4, FR-01.78): the internal task Leadwright's daemon
 * creates when an assistant wakes. Accepted on create only with the daemon
 * token (external/tasks/wake-create.ts); hidden from the board and backlog.
 */
export type LeadTaskKind = "task" | "skill-check" | "wake";

export interface TaskLeadKindFields {
  leadTaskKind?: LeadTaskKind;
  skillCheckSkill?: string;
  skillCheckControl?: boolean;
}

/** Read the fields (and the create idempotency pair, task-idempotency.ts) from a persisted record; malformed values are absent. */
export function readTaskLeadKindFields(src: Record<string, unknown>): TaskLeadKindFields & TaskIdempotencyFields & TaskAssistantWorkFields {
  const out: TaskLeadKindFields & TaskIdempotencyFields & TaskAssistantWorkFields = { ...readTaskIdempotency(src), ...readTaskAssistantWork(src) };
  if (src.leadTaskKind === "task" || src.leadTaskKind === "skill-check" || src.leadTaskKind === "wake") out.leadTaskKind = src.leadTaskKind;
  if (typeof src.skillCheckSkill === "string" && src.skillCheckSkill !== "") out.skillCheckSkill = src.skillCheckSkill;
  if (typeof src.skillCheckControl === "boolean") out.skillCheckControl = src.skillCheckControl;
  return out;
}

/** The ExternalTask fields that live outside the grandfathered store module. */
export interface ExternalTaskSideFields extends TaskTriageLink, TaskLeadKindFields, TaskAssistantSessionFields, TaskIdempotencyFields, TaskAssistantWorkFields {}
