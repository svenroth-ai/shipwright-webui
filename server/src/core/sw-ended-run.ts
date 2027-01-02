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
import { SW_RUN_EXIT } from "./sw-runner.js";

/** `sw loop` hands back with this code: a review it cannot run itself is pending. */
const REVIEW_PENDING_EXIT = 3;
/** Step times carry whole seconds. */
const SLACK_MS = 1_000;

export interface SwEndedRun {
  /** Why it ended, in the words the run printed. */
  reason: string;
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

/** The report `sw` ended with under the step it had announced and that is still next: the step could not run. */
function pendingReport(folder: string, nextStep: string): string | null {
  try {
    const exit = JSON.parse(readFileSync(path.join(folder, SW_RUN_EXIT), "utf-8")) as { code?: unknown };
    if (exit.code !== REVIEW_PENDING_EXIT) return null;
    const reports = swRunTail(folder).split("\n").flatMap((line) => swReportedLine(line) ?? []);
    const [announced, last] = [reports.at(-2), reports.at(-1)];
    return last && last.step === nextStep && announced?.step === nextStep ? last.reason : null;
  } catch {
    return null; // still running, or no log
  }
}

/** Why the newest run here left the change waiting; null when it did not, or the change has moved since. */
export function swEndedRun(runs: string, change: SwChangeDetail): SwEndedRun | null {
  if (!resumableByStatus(change)) return null;
  const run = swNewestRun(runs);
  if (!run) return null;
  const moved = [...(change.steps ?? []).map((s) => s.time), typeof change.last_activity === "string" ? change.last_activity : undefined];
  const failed = swLastRunFailure(runs, moved);
  if (failed) return { reason: failed, run };
  const ended = swNewestRunEndedAt(runs);
  if (ended === null || moved.some((time) => Date.parse(time ?? "") > ended + SLACK_MS)) return null;
  const reason = pendingReport(path.join(runs, run), change.next_step!);
  return reason ? { reason, run } : null;
}
