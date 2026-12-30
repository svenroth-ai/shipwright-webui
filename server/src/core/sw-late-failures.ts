/*
 * sw-late-failures.ts — "Resume" and "Start campaign" answer before `sw` has run.
 * What fails afterwards is written where the views already look for a failed run
 * (the run folder), and for a change also kept here for its Inbox row.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { swCleanText, swNewestRun, swRunStartedAt } from "./sw-last-run.js";
import { SW_RUN_EXIT } from "./sw-runner.js";

/** Records why a run that was started at `since` did not work, unless that run already says it. */
export function swRecordRunFailure(runs: string, since: number, error: string, now = Date.now()): void {
  const newest = swNewestRun(runs);
  const own = newest && swRunStartedAt(newest) >= since ? newest : null;
  if (own && existsSync(path.join(runs, own, SW_RUN_EXIT))) return;
  const folder = path.join(runs, own ?? new Date(now).toISOString().replace(/[:.]/g, "-"));
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(folder, SW_RUN_EXIT), JSON.stringify({ code: 1, error, endedAt: new Date(now).toISOString() }), { mode: 0o600 });
  } catch (err) {
    console.warn(`Shipwright 2.0 run failure not recorded: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const resuming = new Set<string>();

/** While `sw` resumes behind the answer the stop is not listed: the snapshot still holds it. */
export function swMarkResuming(projectId: string, changeId: string, on: boolean): void {
  if (on) resuming.add(keyOf(projectId, changeId));
  else resuming.delete(keyOf(projectId, changeId));
}

export const swIsResuming = (projectId: string, changeId: string): boolean => resuming.has(keyOf(projectId, changeId));

const failures = new Map<string, { question: string | null; error: string }>();
const keyOf = (projectId: string, changeId: string) => `${projectId}\n${changeId}`;

/** `question`: the stop that stood when it failed; another stop does not show it. */
export function swRememberFailure(projectId: string, changeId: string, question: string | null, error: string): void {
  failures.set(keyOf(projectId, changeId), { question, error: swCleanText(error) });
}

export function swForgetFailure(projectId: string, changeId: string): void {
  failures.delete(keyOf(projectId, changeId));
}

/** The sentence of the task page, for the Inbox row of this stop; null without one. */
export function swFailureSentence(projectId: string, changeId: string, question: string): string | null {
  const failure = failures.get(keyOf(projectId, changeId));
  if (!failure || (failure.question !== null && failure.question !== question)) return null;
  return `The last run stopped: ${failure.error}`;
}
