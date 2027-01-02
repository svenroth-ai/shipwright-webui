/*
 * sw-last-run.ts — why the last run this server started for a change ended
 * early. `sw loop` only prints such a stop (no model set, the client did not
 * start), so it is read from the run folder of the WebUI (core/sw-runner.ts).
 * To be replaced by the `last_run` field of the status export once it exists.
 */
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";

import type { SwChangeDetail } from "./sw-change-reader.js";
import { swCouldNotRun, swStepSaid } from "./sw-mission-steps.js";
import { ORDERLY_EXITS, SW_RUN_EXIT, SW_RUN_LOG } from "./sw-runner.js";

const TAIL_BYTES = 8 * 1024;
/** How far back a long report line is read; twice the size the log is emptied at. */
const LINE_MAX_BYTES = 512 * 1024;
const MAX_REASON = 500;
/** A run younger than this without `exit.json` may only be starting. */
export const SW_RUN_GRACE_MS = 15_000;
/** Terminal escape sequences, then every other control or format character but the line break. */
const ESCAPES = /\u001b(?:\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\[[0-?]*[ -/]*[@-~]|.)/g;
const CONTROLS = /(?!\n)[\p{Cc}\p{Cf}]/gu;

export function swCleanText(text: string): string {
  return text.replace(ESCAPES, "").replace(CONTROLS, " ").trim().slice(0, MAX_REASON);
}

/** The `reason` of the last report `sw` printed as JSON (`step` and `reason`); any other line says nothing. */
export function swReportedReason(output: string): string | null {
  return swReportedLine(output.trim().split("\n").pop() ?? "")?.reason ?? null;
}

/** One report line of `sw` (`step` and `reason`); null for any other line, as the client's errors share the log. */
export function swReportedLine(line: string): { step: string; reason: string } | null {
  try {
    const { step, reason } = JSON.parse(line.trim()) as { step?: unknown; reason?: unknown };
    if (typeof step !== "string" || typeof reason !== "string" || !swCleanText(reason)) return null;
    return { step: swCleanText(step), reason: swCleanText(reason) };
  } catch {
    return null;
  }
}

/**
 * The step a run could not run: a review announces its step and reports under it again only when it did not run
 * (`sw loop`, tools/sw_reviewer.py). Null for every other end.
 */
export function swUnrunStep(log: string): string | null {
  const [before, last] = log.split("\n").flatMap((line) => swReportedLine(line) ?? []).slice(-2);
  return last && before?.step === last.step && last.step.startsWith("review-") ? last.step : null;
}

/** What to say for the end of a log: the WebUI's sentence where the step tells it, else the reason `sw` reported. */
function reportedEnd(folder: string, log: string): string | null {
  const unrun = swUnrunStep(swRunTail(folder));
  if (unrun) return swCouldNotRun(unrun);
  const last = swReportedLine(log.trim().split("\n").pop() ?? "");
  return last && (swStepSaid(last.step) ?? last.reason);
}

/** The log of a run; the runner empties it at 256 KB, so it is read whole. */
export function swRunTail(folder: string): string {
  return tail(path.join(folder, SW_RUN_LOG), true);
}

/** The runs of one change, below the server's data folder; `changeId` is a checked identifier. */
export function swRunFolder(dataDir: string, projectId: string, changeId: string): string {
  return path.join(dataDir, "sw-runs", path.basename(projectId), changeId);
}

/** The end of the log, reaching back to the start of its last line. */
function tail(file: string, whole = false): string {
  const fd = openSync(file, "r");
  try {
    const { size } = fstatSync(fd);
    for (let length = whole ? LINE_MAX_BYTES : TAIL_BYTES; ; length *= 4) {
      const buffer = Buffer.alloc(Math.min(size, length));
      const read = readSync(fd, buffer, 0, buffer.length, size - buffer.length);
      const text = buffer.toString("utf-8", 0, read);
      if (buffer.length === size || length >= LINE_MAX_BYTES || text.trimEnd().includes("\n")) return text;
    }
  } finally {
    closeSync(fd);
  }
}

/**
 * Why the run in this folder failed; null while it works, after an orderly end or when nothing is known.
 * `fromLog`: what else the log says when there is no report line (`sw campaign` ends with a table).
 */
export function swRunOutcome(folder: string, fromLog?: (log: string) => string): { error: string | null; endedAt: string | null } | null {
  let ended: { code?: number | null; error?: string; endedAt?: string };
  try {
    ended = JSON.parse(readFileSync(path.join(folder, SW_RUN_EXIT), "utf-8")) as typeof ended;
  } catch {
    return null; // still running, or the file is just being written
  }
  const endedAt = ended.endedAt ?? null;
  if (typeof ended.code === "number" && ORDERLY_EXITS.includes(ended.code)) return { error: null, endedAt };
  let reason = swCleanText(ended.error ?? "");
  try {
    const log = tail(path.join(folder, SW_RUN_LOG));
    reason ||= reportedEnd(folder, log) ?? swCleanText(fromLog?.(log) ?? "");
  } catch {
    // no log: the exit code says it
  }
  return { error: reason || `The run ended with exit code ${String(ended.code)}.`, endedAt };
}

/** The start of a run from its folder name (core/sw-start.ts), else NaN. */
export function swRunStartedAt(stamp: string): number {
  return Date.parse(stamp.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"));
}

/** A run whose runner was killed leaves no `exit.json`; its log was last written when it still worked. */
function withoutResult(folder: string, stamp: string, stepTimes: Array<string | undefined>, now: number): string | null {
  if (!(now - swRunStartedAt(stamp) > SW_RUN_GRACE_MS)) return null;
  let written: number;
  try {
    written = statSync(path.join(folder, SW_RUN_LOG)).mtimeMs;
  } catch {
    written = swRunStartedAt(stamp);
  }
  const movedOn = stepTimes.some((time) => Date.parse(time ?? "") > written + 60_000);
  return movedOn ? null : "The last run ended without a result.";
}

/** The folder name of the newest run started here; null before the first. */
export function swNewestRun(runs: string): string | null {
  try {
    return readdirSync(runs).sort().at(-1) ?? null;
  } catch {
    return null;
  }
}

/**
 * What to say about the newest run of a change that failed or was killed, unless
 * the change has moved on since. Only asked while no run is active.
 */
export function swLastRunFailure(runs: string, stepTimes: Array<string | undefined>, now = Date.now()): string | null {
  let newest: string | undefined;
  try {
    newest = readdirSync(runs).sort().at(-1);
  } catch {
    return null; // no run was started here
  }
  if (!newest) return null;
  const folder = path.join(runs, newest);
  const outcome = swRunOutcome(folder);
  if (!outcome) return withoutResult(folder, newest, stepTimes, now);
  if (!outcome.error) return null;
  const ended = Date.parse(outcome.endedAt ?? "");
  return stepTimes.some((time) => Date.parse(time ?? "") > ended) ? null : `The last run stopped: ${outcome.error}`;
}

/**
 * The run failure that still stands: only where no run is active (a working one may be silent for long) and the
 * change is not delivered (the loop gives up waiting while the merge may still happen). The feed and the chat
 * frame of a change ask here, so both say it in the same cases.
 */
export function swStandingRunFailure(runs: string, change: SwChangeDetail): string | null {
  if (change.run_active !== false || change.delivery?.status === "delivered") return null;
  return swLastRunFailure(runs, (change.steps ?? []).map((step) => step.time ?? undefined));
}
