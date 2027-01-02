import type { AssistantSchedules } from "./assistantSchedules";
import type { SetupSuggestion } from "./setupSuggestions";
import type { LearningFocus } from "./learningFocus";
/*
 * assistantApi.ts — the assistant page's reads (assistant-sessions WU 14B,
 * AS-9) over `/api/org/leads/:id/{page,skill,control-status}`.
 *
 * Every type below is a VERBATIM mirror of `server/src/types/org-assistant.ts`
 * (canonical) — CLAUDE.md DO-NOT #7, guarded by
 * `server/src/types/org-assistant-schema-sync.test.ts`.
 */

import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

import type { IntentView } from "./assistantWizardApi";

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

function assistantUrl(id: string, tail: "/page" | "/skill" | "/skill-overview" | "/control-status"): string {
  return `${ORG_API}/leads/${encodeURIComponent(id)}${tail}`;
}

/** Query keys of the page's reads, so a later unit (9B's Edit and Fix) can invalidate them. */
export const assistantKeys = {
  page: (id: string) => ["org", "assistant", id] as const,
  skill: (id: string) => ["org", "assistant-skill", id] as const,
  overview: (id: string) => ["org", "assistant-skill-overview", id] as const,
};

/** Plain words for Leadwright's named refusal reasons (`error.reason`); the CLI's own text stays on the server. */
const REASON_TEXT: Record<string, string> = {
  "skill-check-root-unset": "control checks are not set up in Leadwright",
  "skill-not-found": "the skill has no SKILL.md in Leadwright's skill folders",
  "skill-md-too-large": "the SKILL.md is larger than Leadwright shows (128 KiB)",
  "skill-outside-roots": "the skill lies outside the skill folders Leadwright allows",
  "skill-roots-empty": "no skill folders are set up in Leadwright",
};

/** Plain words for a failed Leadwright CLI read (the server's `leadwrightCliHttp` codes). */
export function cliErrorText(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "unknown error";
  if (err.code === "leadwright_not_configured") return "the Leadwright checkout is not configured for the Command Center";
  if (err.code === "leadwright_transport_failed") return "Leadwright did not answer";
  if (err.code === "leadwright_contract_mismatch") return "this Leadwright speaks another version of its command line";
  if (err.code === "invalid_state") return "Leadwright's state file is damaged, so Leadwright will not read it";
  if (err.code === "leadwright_busy") return "Leadwright is busy with other reads; try again in a moment";
  const reason = err.payload.reason;
  return typeof reason === "string" ? (REASON_TEXT[reason] ?? `${err.code} (${reason})`) : err.code;
}

/** `GET /api/org/leads/:id/page` — the page view from Leadwright's state file. */
export async function fetchAssistantPage(id: string): Promise<AssistantPageView> {
  const r = await fetch(assistantUrl(id, "/page"), { cache: "no-store" });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as AssistantPageView;
}

/**
 * `GET /api/org/leads/:id/skill` — the SKILL.md text for the read-only
 * viewer. A 404 stays an {@link ApiError} (the viewer's "doesn't exist"
 * state); any other failure becomes an Error carrying plain words.
 */
export async function fetchAssistantSkillText(id: string): Promise<string> {
  const r = await fetch(assistantUrl(id, "/skill"), { cache: "no-store" });
  if (!r.ok) {
    const err = await decodeApiError(r);
    if (err.status === 404) throw err;
    throw new Error(cliErrorText(err));
  }
  return ((await r.json()) as AssistantSkillView).text;
}

export async function fetchAssistantSkillOverview(id: string, skill: string, signal?: AbortSignal): Promise<AssistantSkillOverviewView> {
  const r = await fetch(assistantUrl(id, "/skill-overview"), { cache: "no-store", signal });
  if (!r.ok) throw await decodeApiError(r);
  const data = (await r.json()) as AssistantSkillOverviewView;
  if (data?.skill !== skill) throw new ApiError("assistant_skill_changed", 409, {});
  return data;
}

/** Only called after the operator explicitly requests a full check. */
export async function fetchAssistantControl(id: string, skill: string): Promise<AssistantControlView> {
  const query = new URLSearchParams({ skill });
  const r = await fetch(assistantUrl(id, "/control-status") + "?" + query, { cache: "no-store" });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as AssistantControlView;
}
