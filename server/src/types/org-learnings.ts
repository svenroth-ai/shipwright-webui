/*
 * types/org-learnings.ts — canonical shapes of the learnings list, the fold
 * and the Inbox's fold reminder (assistant-sessions WU 10, AS-16, decision
 * 10). Verbatim client mirror: `client/src/lib/learningsApi.ts` (CLAUDE.md
 * DO-NOT #7), guarded by `org-learnings-schema-sync.test.ts`.
 *
 *   POST /api/org/leads/:id/learnings/list  -> LearningListView (`leadwright learning list`)
 *   POST /api/org/leads/:id/learnings/fold  -> LearningListView (`leadwright learning fold`, operator)
 *   POST /api/org/leads/:id/learnings/edit   -> LearningListView (`leadwright learning edit`, operator, WU 14C)
 *   POST /api/org/leads/:id/learnings/remove -> LearningListView (`leadwright learning remove`, operator, WU 14C)
 *   (a stale edit, removal or fold is 412 `{ error: "conflict", current: LearningCurrentView }`)
 *   GET  /api/org/learning-fold-reminders   -> LearningFoldRemindersView (B1's reader, no CLI)
 */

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
