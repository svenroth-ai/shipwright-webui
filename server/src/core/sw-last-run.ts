/*
 * sw-last-run.ts — why the last run this server started for a change ended
 * early. `sw loop` only prints such a stop (no model set, the client did not
 * start), so it is read from the run folder of the WebUI (core/sw-runner.ts).
 * To be replaced by the `last_run` field of the status export once it exists.
 */
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";

import { ORDERLY_EXITS, SW_RUN_EXIT, SW_RUN_LOG } from "./sw-runner.js";

const TAIL_BYTES = 8 * 1024;
const MAX_REASON = 500;
/** A run younger than this without `exit.json` may only be starting. */
export const SW_RUN_GRACE_MS = 15_000;
/** Terminal escape sequences, then every other control or format character but the line break. */
const ESCAPES = /\u001b(?:\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\[[0-?]*[ -/]*[@-~]|.)/g;
const CONTROLS = /(?!\n)[\p{Cc}\p{Cf}]/gu;

export function swCleanText(text: string): string {
  return text.replace(ESCAPES, "").replace(CONTROLS, " ").trim().slice(0, MAX_REASON);
}

/** The `reason` of the last report `sw` printed as JSON; a line that is no report says nothing. */
export function swReportedReason(output: string): string | null {
  const last = output.trim().split("\n").pop()?.trim() ?? "";
  try {
    const reason = (JSON.parse(last) as { reason?: unknown }).reason;
    return typeof reason === "string" && swCleanText(reason) ? swCleanText(reason) : null;
  } catch {
    return null;
  }
}

/** The runs of one change, below the server's data folder; `changeId` is a checked identifier. */
export function swRunFolder(dataDir: string, projectId: string, changeId: string): string {
  return path.join(dataDir, "sw-runs", path.basename(projectId), changeId);
}

function tail(file: string): string {
  const fd = openSync(file, "r");
  try {
    const { size } = fstatSync(fd);
    const buffer = Buffer.alloc(Math.min(size, TAIL_BYTES));
    const read = readSync(fd, buffer, 0, buffer.length, size - buffer.length);
    return buffer.toString("utf-8", 0, read);
  } finally {
    closeSync(fd);
  }
}

/** Why the run in this folder failed; null while it works, after an orderly end or when nothing is known. */
export function swRunOutcome(folder: string): { error: string | null; endedAt: string | null } | null {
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
    reason ||= swReportedReason(tail(path.join(folder, SW_RUN_LOG))) ?? "";
  } catch {
    // no log: the exit code says it
  }
  return { error: reason || `The run ended with exit code ${String(ended.code)}.`, endedAt };
}

/** The start of a run from its folder name (core/sw-start.ts), else NaN. */
function startedAt(stamp: string): number {
  return Date.parse(stamp.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"));
}

/** A run whose runner was killed leaves no `exit.json`; its log was last written when it still worked. */
function withoutResult(folder: string, stamp: string, stepTimes: Array<string | undefined>, now: number): string | null {
  if (!(now - startedAt(stamp) > SW_RUN_GRACE_MS)) return null;
  let written: number;
  try {
    written = statSync(path.join(folder, SW_RUN_LOG)).mtimeMs;
  } catch {
    written = startedAt(stamp);
  }
  const movedOn = stepTimes.some((time) => Date.parse(time ?? "") > written + 60_000);
  return movedOn ? null : "The last run ended without a result.";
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
