/*
 * sw-last-run.ts — why the last run this server started for a change ended
 * early. `sw loop` only prints such a stop (no model set, the client did not
 * start), so it is read from the run folder of the WebUI (core/sw-runner.ts).
 * To be replaced by the `last_run` field of the status export once it exists.
 */
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import path from "node:path";

import { lastReason, ORDERLY_EXITS, SW_RUN_EXIT, SW_RUN_LOG } from "./sw-runner.js";

const TAIL_BYTES = 8 * 1024;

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
  let reason = ended.error ?? "";
  try {
    reason ||= lastReason(tail(path.join(folder, SW_RUN_LOG)));
  } catch {
    // no log: the exit code says it
  }
  return { error: reason || `The run ended with exit code ${String(ended.code)}.`, endedAt };
}

/**
 * The reason the newest run of a change failed, unless the change has moved on
 * since (someone ran the loop by hand). Only asked while no run is active.
 */
export function swLastRunFailure(runs: string, stepTimes: Array<string | undefined>): string | null {
  let newest: string | undefined;
  try {
    newest = readdirSync(runs).sort().at(-1);
  } catch {
    return null; // no run was started here
  }
  const outcome = newest ? swRunOutcome(path.join(runs, newest)) : null;
  if (!outcome?.error) return null;
  const ended = Date.parse(outcome.endedAt ?? "");
  return stepTimes.some((time) => Date.parse(time ?? "") > ended) ? null : outcome.error;
}
