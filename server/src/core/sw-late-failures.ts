/*
 * sw-late-failures.ts — "Resume" and "Start campaign" answer before `sw` has run.
 * What fails afterwards is kept here, one record per change or campaign with its
 * time, beside the run folders and never in them: a refusal is not a run. It is
 * shown until a newer run or a newer step of the change exists. A Resume is
 * written down before it is answered, so a restart in between is said.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { swCleanText, swNewestRun, swRunFolder, swRunStartedAt } from "./sw-last-run.js";
import { SW_RUN_LOG } from "./sw-runner.js";

export const SW_RESUME_UNFINISHED =
  "The WebUI server restarted before this Resume had finished. It is not known whether the change was resumed; check the change.";
/** `sw resume` of a server that went away may still record its step. */
const UNFINISHED_SLACK_MS = 60_000;

/** `message` null: the Resume was answered and has not ended. */
interface Late {
  at: number;
  message: string | null;
}

/** The record of the runs folder `<data>/<tree>/<project>/<id>` is `<data>/<tree>-late/<project>/<id>.json`. */
export function swLateFile(runs: string): string {
  const project = path.dirname(runs);
  const tree = path.dirname(project);
  return path.join(path.dirname(tree), `${path.basename(tree)}-late`, path.basename(project), `${path.basename(runs)}.json`);
}

const resuming = new Set<string>();
const keyOf = (projectId: string, changeId: string) => `${projectId}\n${changeId}`;

/** While `sw` resumes behind the answer the stop is not listed: the snapshot still holds it. */
export function swMarkResuming(projectId: string, changeId: string, on: boolean): void {
  if (on) resuming.add(keyOf(projectId, changeId));
  else resuming.delete(keyOf(projectId, changeId));
}

export const swIsResuming = (projectId: string, changeId: string): boolean => resuming.has(keyOf(projectId, changeId));

function write(runs: string, late: Late): void {
  const file = swLateFile(runs);
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, JSON.stringify(late), { mode: 0o600 });
  } catch (err) {
    console.warn(`Shipwright 2.0 late failure not recorded: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export const swRememberResume = (runs: string, now = Date.now()): void => write(runs, { at: now, message: null });
export const swRememberFailure = (runs: string, error: string, now = Date.now()): void =>
  write(runs, { at: now, message: swCleanText(error) });
export const swForgetFailure = (runs: string): void => rmSync(swLateFile(runs), { force: true });

/** The ids of a project that have a record, so a board of many cards reads only those. */
export function swLateIds(dataDir: string, tree: "sw-runs" | "sw-campaign-runs", projectId: string): Set<string> {
  try {
    const names = readdirSync(path.join(dataDir, `${tree}-late`, path.basename(projectId)));
    return new Set(names.map((name) => name.replace(/\.json$/, "")));
  } catch {
    return new Set();
  }
}

/** Whether the change has moved since `at`: a newer run, a run that wrote after all, or a newer step. */
function superseded(runs: string, at: number, stepTimes: ReadonlyArray<unknown>, slack: number): boolean {
  if (stepTimes.some((time) => (typeof time === "number" ? time : Date.parse(String(time ?? ""))) > at + slack)) return true;
  const newest = swNewestRun(runs);
  if (!newest) return false;
  if (swRunStartedAt(newest) > at) return true;
  try {
    return statSync(path.join(runs, newest, SW_RUN_LOG)).mtimeMs > at + 1_000;
  } catch {
    return false;
  }
}

/** What to say about an early-answered write that did not work; null without one or once the change has moved. */
export function swLateNote(runs: string, stepTimes: ReadonlyArray<unknown> = [], delivered = false): string | null {
  let late: Late;
  try {
    late = JSON.parse(readFileSync(swLateFile(runs), "utf-8")) as Late;
  } catch {
    return null;
  }
  if (typeof late?.at !== "number") return null;
  if (late.message === null && swIsResuming(path.basename(path.dirname(runs)), path.basename(runs))) return null;
  if (delivered || superseded(runs, late.at, stepTimes, late.message === null ? UNFINISHED_SLACK_MS : 0)) {
    swForgetFailure(runs);
    return null;
  }
  return late.message ?? SW_RESUME_UNFINISHED;
}

/** `swLateNote` of a change as `sw` exports it (the status entry or the single change). */
export function swLateChangeNote(
  runs: string,
  change: { delivery?: { status?: string } | null; steps?: Array<{ time?: string | null }>; last_activity?: unknown },
): string | null {
  const times = [...(change.steps ?? []).map((step) => step.time), change.last_activity];
  return swLateNote(runs, times, change.delivery?.status === "delivered");
}

/** For the board: what failed after an early answer takes that card's note. */
export function swLateCardNotes(dataDir: string, projectId: string) {
  const late = swLateIds(dataDir, "sw-runs", projectId);
  return (change: Parameters<typeof swLateChangeNote>[1] & { id: string }): { readOnlyNote?: string } => {
    const note = late.has(change.id) ? swLateChangeNote(swRunFolder(dataDir, projectId, change.id), change) : null;
    return note ? { readOnlyNote: note } : {};
  };
}
