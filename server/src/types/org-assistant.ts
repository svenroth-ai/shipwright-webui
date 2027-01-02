import type { AssistantSchedules } from "../core/assistant-schedules.js";
import type { SetupSuggestion } from "../core/setup-suggestions.js";
import type { LearningFocus } from "../core/learning-focus.js";
/*
 * types/org-assistant.ts — canonical shapes of the assistant page's three
 * reads (assistant-sessions WU 14B, AS-9). Verbatim client mirror:
 * `client/src/lib/assistantApi.ts` (CLAUDE.md DO-NOT #7), guarded by
 * `org-assistant-schema-sync.test.ts`.
 *
 *   GET /api/org/leads/:id/page            -> AssistantPageView (B1's reader)
 *   GET /api/org/leads/:id/skill           -> AssistantSkillView (`leadwright skill show`)
 *   GET /api/org/leads/:id/control-status  -> AssistantControlView (`leadwright skill control-status`)
 */

import type { IntentView } from "./org-assistant-wizard.js";

/** Another assistant named on the page: its id and display name. */
export interface AssistantRefView {
  id: string;
  name: string;
}

/** The wake: exactly one of `schedule` (a cron) or `event` is set. `from`
 *  names the assistant an `output_approved` event listens to. */
export interface AssistantWakeView {
  schedule: string | null;
  event: string | null;
  from: AssistantRefView | null;
}

/** One finished output (approved or rejected), newest first. */
export interface AssistantOutputView {
  id: string;
  name: string;
  ref: string | null;
  status: "approved" | "rejected";
  at: string;
  reason: string | null;
}

export interface AssistantPageView {
  id: string;
  /** The record's revision: every Edit sends it as If-Match (WU 9B). */
  rev: number;
  name: string;
  skill: string;
  watcherFocus?: string;
  learningFocus?: LearningFocus;
  schedules?: AssistantSchedules;
  setupSuggestions?: SetupSuggestion[];
  bundledObserver?: boolean;
  /** null: reports to the operator. */
  reportsTo: AssistantRefView | null;
  manages: AssistantRefView[];
  stage: "watches" | "proposes" | "acts";
  status: "active" | "inactive";
  wake: AssistantWakeView;
  output: string;
  /** null: the operator approves ("you"). */
  approver: AssistantRefView | null;
  /** The operator switched on "Trust its approvals" for this approver (WU 6); false when the operator approves. */
  trustsApprover: boolean;
  trustsRejections?: boolean;
  /**
   * `proposes` only (WU 9, FR-01.80): how many of its most recent proposal items the operator approved in a row (the
   * first declined one stops the count). null: another stage, or the items could not be read. A hint, never a switch.
   */
  approvedInARow: number | null;
  readRoots: string[];
  protectedReadRoots?: string[];
  writeRoots: string[];
  /** USD per rolling 7 days; null: no limit set. */
  budgetUsd: number | null;
  budgetModel?: string;
  learningModel?: string;
  /** The newest approved or rejected outputs, newest first, at most 100 (the page shows 5, More these). */
  finished: AssistantOutputView[];
  /** How many approved or rejected outputs there are in all; above 100 the list is the newest 100 (WU 14D). */
  finishedTotal: number;
  /** Set when the outputs in Leadwright's state file could not be read; `finished` is then empty. */
  finishedError: string | null;
}

/** The skill's SKILL.md text, read through the Leadwright CLI. */
export interface AssistantSkillView {
  skill: string;
  text: string;
  /** The If-Match of a save (FR-01.81); null from a Leadwright without `skill write`. */
  hash: string | null;
}

/** A read-only description and the presence of an approved baseline. */
export interface AssistantSkillOverviewView {
  skill: string;
  intent: IntentView;
  capabilitiesExcerpt: boolean;
  baseline: "present" | "absent" | "unknown";
}

/** `control.py check` through the Leadwright CLI (decision 7: a hint, never a block). */
export interface AssistantControlView {
  underControl: boolean;
  changedSinceControl: boolean;
}
