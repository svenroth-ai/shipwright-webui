/*
 * sw-ended-run.ts — a run of this server that ended and left its change waiting
 * for the operator although `sw` records no stop: a reviewer that could not run,
 * or a run that broke down. The change then has a next step and no run, and
 * nothing moves it but "Resume". Also when such an end makes a held status old.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { swApprovalWait } from "./sw-approval.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { swLastRunFailure, swNewestRun, swReportedLine, swRunOutcome, swRunTail } from "./sw-last-run.js";
import { words } from "./sw-mission-steps.js";
import { SW_RUN_EXIT } from "./sw-runner.js";

/** `sw loop` hands back with this code: a review it cannot run itself is pending. */
const REVIEW_PENDING_EXIT = 3;
/** Step times carry whole seconds. */
const SLACK_MS = 1_000;

export interface SwEndedRun {
  /**
   * What happened and at which step, in the WebUI's words: what the run printed can name a terminal command,
   * which has no place beside "Resume". The change's own page shows it.
   */
  said: string;
  /** The run folder: another run that ends the same way is another entry. */
  run: string;
}

/** When the newest run of this server ended; null while it works, or without one. */
export function swNewestRunEndedAt(runs: string): number | null {
  const newest = swNewestRun(runs);
  const ended = Date.parse((newest && swRunOutcome(path.join(runs, newest))?.endedAt) || "");
  return Number.isFinite(ended) ? ended : null;
}

/** Only a change that `sw` says no run works on and that "Resume" would continue. */
function resumableByStatus(change: SwChangeDetail): boolean {
  if (change.run_active !== false || change.delivery?.status === "delivered" || change.unavailable) return false;
  if (!change.next_step || change.next_step === "stop" || swApprovalWait(change)) return false;
  return !change.question && !(change.confirmation?.question && !change.confirmation.answer);
}

/** The exit code of an ended run; undefined while it works or without a record. */
function exitCode(folder: string): number | null | undefined {
  try {
    return (JSON.parse(readFileSync(path.join(folder, SW_RUN_EXIT), "utf-8")) as { code?: number | null }).code ?? null;
  } catch {
    return undefined;
  }
}

/** Whether the run ended with a report under the step it had announced and that is still next: it could not run. */
function couldNotRun(folder: string, nextStep: string): boolean {
  if (exitCode(folder) !== REVIEW_PENDING_EXIT) return false;
  try {
    const reports = swRunTail(folder).split("\n").flatMap((line) => swReportedLine(line) ?? []);
    return reports.at(-1)?.step === nextStep && reports.at(-2)?.step === nextStep;
  } catch {
    return false; // no log
  }
}

/** Why the newest run here left the change waiting; null when it did not, or the change has moved since. */
export function swEndedRun(runs: string, change: SwChangeDetail): SwEndedRun | null {
  if (!resumableByStatus(change)) return null;
  const run = swNewestRun(runs);
  if (!run) return null;
  const folder = path.join(runs, run);
  const step = `the step "${words(change.next_step!)}"`;
  const moved = [...(change.steps ?? []).map((s) => s.time), typeof change.last_activity === "string" ? change.last_activity : undefined];
  if (swLastRunFailure(runs, moved)) {
    const code = exitCode(folder);
    if (code === undefined) return { said: `The run ended without a result at ${step}.`, run };
    return { said: `The run broke off at ${step}${code === null ? "" : ` (exit code ${code})`}.`, run };
  }
  const ended = swNewestRunEndedAt(runs);
  if (ended === null || moved.some((time) => Date.parse(time ?? "") > ended + SLACK_MS)) return null;
  return couldNotRun(folder, change.next_step!) ? { said: `${step.charAt(0).toUpperCase()}${step.slice(1)} could not run.`, run } : null;
}
