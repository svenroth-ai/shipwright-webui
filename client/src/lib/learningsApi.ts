/*
 * learningsApi.ts — an assistant's learnings list, the operator's Fold, and
 * the Inbox's fold reminders (assistant-sessions WU 10, AS-16, decision 10)
 * over `/api/org/leads/:id/learnings/{list,fold,edit,remove}` (edit and remove: WU 14C) and
 * `/api/org/learning-fold-reminders`.
 *
 * Every type below is a VERBATIM mirror of `server/src/types/org-learnings.ts`
 * (canonical) — CLAUDE.md DO-NOT #7, guarded by
 * `server/src/types/org-learnings-schema-sync.test.ts`.
 */

import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

/** One non-blank line of the assistant's learnings file, as Leadwright numbers it. */
export interface LearningLineView {
  line: number;
  text: string;
  /** Leadwright's hash of the line: the If-Match of an edit or a removal. */
  hash: string;
  /** Folded by an earlier fold (the line stays in the file). */
  folded: boolean;
  /** false: Leadwright does not read the line as a learnings line. */
  valid: boolean;
  /** Exact learning incorporated into this assistant's active skill version. */
  archivedBy?: string;
}

export interface LearningListView {
  lines: LearningLineView[];
  /** How many lines are not folded yet. */
  unfolded: number;
  /** The fold's If-Match: the hash of the unfolded lines the operator saw. */
  listHash: string;
  /** Five or more lines are not folded yet (Leadwright's threshold). */
  remind: boolean;
}

/** The lines as they are now: what a conflicting edit, removal or fold (412) carries as `current`. */
export interface LearningCurrentView {
  lines: LearningLineView[];
  unfolded: number;
  listHash: string;
}

/** One open `learning_fold` item of Leadwright's state file. */
export interface LearningFoldReminderView {
  itemId: string;
  assistantId: string;
  assistantName: string;
  at: string;
}

export interface LearningFoldRemindersView {
  reminders: LearningFoldReminderView[];
}

/**
 * Query keys. The list sits UNDER `["org", "lead-learnings", id]` (the raw
 * file read's key), so invalidating that prefix after a fold refreshes both.
 */
export const learningKeys = {
  all: (id: string) => ["org", "lead-learnings", id] as const,
  list: (id: string) => ["org", "lead-learnings", id, "list"] as const,
  reminders: ["org", "learning-fold-reminders"] as const,
};

const JSON_POST = { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store" as const };

function learningsUrl(id: string, tail: "list" | "fold" | "edit" | "remove" | "reconcile"): string {
  return `${ORG_API}/leads/${encodeURIComponent(id)}/learnings/${tail}`;
}

/**
 * `POST /api/org/leads/:id/learnings/list` — `leadwright learning list`. A
 * POST because the command also keeps Leadwright's fold reminder current.
 */
export async function fetchLearningList(id: string): Promise<LearningListView> {
  const r = await fetch(learningsUrl(id, "list"), { ...JSON_POST, body: "{}" });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as LearningListView;
}

export interface ContextLearningApproval { decisionId: string; learningDigest: string; contextId: string; revision: number }
export interface ContextLearningReview extends ContextLearningApproval { text: string }
export interface LearningRecovery { promoted: number; pending: number; tooLong: number; contextReviews?: ContextLearningReview[] }
export async function reconcileLearnings(id: string, reconfirm?: ContextLearningApproval): Promise<LearningRecovery> {
  const r = await fetch(learningsUrl(id, "reconcile"), { ...JSON_POST, body: JSON.stringify(reconfirm ? { reconfirm } : {}) });
  if (!r.ok) throw await decodeApiError(r);
  return await r.json() as LearningRecovery;
}

/** `POST /api/org/leads/:id/learnings/fold` — folds exactly the list the operator saw (`listHash`). */
export async function foldLearnings(id: string, listHash: string): Promise<LearningListView> {
  const r = await fetch(learningsUrl(id, "fold"), { ...JSON_POST, body: JSON.stringify({ listHash }) });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as LearningListView;
}

/**
 * `POST /api/org/leads/:id/learnings/edit` — `leadwright learning edit` (WU 14C): the new words of ONE line, named by its
 * number and the `hash` the list showed. A line that changed since is a 412 whose payload carries `current`.
 */
export async function editLearningLine(id: string, change: { line: number; hash: string; text: string }): Promise<LearningListView> {
  const r = await fetch(learningsUrl(id, "edit"), { ...JSON_POST, body: JSON.stringify(change) });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as LearningListView;
}

/** `POST /api/org/leads/:id/learnings/remove` — `leadwright learning remove` (WU 14C); the same If-Match as an edit. */
export async function removeLearningLine(id: string, target: { line: number; hash: string }): Promise<LearningListView> {
  const r = await fetch(learningsUrl(id, "remove"), { ...JSON_POST, body: JSON.stringify(target) });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as LearningListView;
}

/** The lines as they are now, from a 412's payload; null when the error is not a conflict or carries none. */
export function conflictCurrent(err: unknown): LearningCurrentView | null {
  if (!(err instanceof ApiError) || err.status !== 412) return null;
  const current = err.payload.current as Partial<LearningCurrentView> | null | undefined;
  if (typeof current !== "object" || current === null) return null;
  return Array.isArray(current.lines) && typeof current.unfolded === "number" && typeof current.listHash === "string" ? (current as LearningCurrentView) : null;
}

/** `GET /api/org/learning-fold-reminders` — the open fold reminders (no CLI call). */
export async function fetchFoldReminders(): Promise<LearningFoldRemindersView> {
  const r = await fetch(`${ORG_API}/learning-fold-reminders`, { cache: "no-store" });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as LearningFoldRemindersView;
}
