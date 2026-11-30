/*
 * reminderProblems — what is WRONG with the reminder answer, as data
 * (mockup page 06). The rule: when something is wrong, never show "nothing
 * due". A project whose answer could not be read is `unavailable`; a failed
 * triage read (`triageError`) and damaged store lines (`reminderCorruptLines`)
 * are surfaced next to the data that was read. A project that only SHARES
 * another registration's store is not counted twice for damaged lines.
 * A reminder tool that is simply NOT INSTALLED (`notInstalled`, e.g. a
 * standalone WebUI without the Shipwright plugins) is no problem at all: there
 * can be no reminders to miss, so it raises no banner and no "!" (`notSetUp`).
 */
import { hasData, remindersNotSetUp, type ReminderProjectDue } from "../../lib/remindersApi";

export interface ReminderProblems {
  /** Projects whose reminders could not be read at all (tool missing, unknown version, ...). */
  unavailable: { projectId: string; state: string; reason: string | null }[];
  /** Projects whose parked triage items were not checked. */
  triageErrors: { projectId: string; detail: string }[];
  /** Damaged lines across distinct reminder stores. */
  corruptLines: number;
  /** The whole request failed (the server did not answer): the same "unavailable". */
  requestFailed: boolean;
  any: boolean;
  /**
   * Part of the answer is missing (a project unreadable, the request failed, or parked triage not checked), so the
   * count is only what WAS read: the sidebar badge shows a "!" for it. Damaged lines alone do not (the rest was read).
   */
  cannotRead: boolean;
  /** Every project answered "the reminder tool is not installed here": reminders are off, quietly (no banner, no "!"). */
  notSetUp: boolean;
}

export function reminderProblems(
  projects: readonly ReminderProjectDue[] | undefined,
  requestFailed: boolean,
): ReminderProblems {
  const unavailable: ReminderProblems["unavailable"] = [];
  const triageErrors: ReminderProblems["triageErrors"] = [];
  let corruptLines = 0;
  const notSetUp = remindersNotSetUp(projects, requestFailed);
  // Quiet ONLY when the whole machine has no reminder tool (notSetUp: then there is nothing to report).
  for (const p of notSetUp ? [] : (projects ?? [])) {
    if (!hasData(p)) {
      unavailable.push({ projectId: p.projectId, state: p.state, reason: typeof p.reason === "string" ? p.reason : null });
      continue;
    }
    if (typeof p.triageError === "string") triageErrors.push({ projectId: p.projectId, detail: p.triageError });
    if (!p.remindersSharedWithProjectId) corruptLines += p.reminderCorruptLines ?? 0;
  }
  return {
    unavailable,
    triageErrors,
    corruptLines,
    requestFailed,
    any: requestFailed || unavailable.length > 0 || triageErrors.length > 0 || corruptLines > 0,
    cannotRead: requestFailed || unavailable.length > 0 || triageErrors.length > 0,
    notSetUp,
  };
}
