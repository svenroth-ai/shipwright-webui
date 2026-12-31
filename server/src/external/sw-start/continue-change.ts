/*
 * continue-change.ts — the one way a Shipwright 2.0 change goes on: read it now,
 * `sw resume` where it stands on a stop that only needs resuming, then a new run.
 * "Resume" on the task page and in the Inbox, and an answer given in the Inbox,
 * all come through here; `swBusy` keeps them out of each other's way.
 */
import { getConfig } from "../../config.js";
import { defaultCliChildSpawn } from "../../core/cli-child-spawn.js";
import { getSharedSwChangeReader, parseSwChange, type SwChangeDetail, type SwChangeReader } from "../../core/sw-change-reader.js";
import { continueSwChange, SwNotContinued, SwResumeUnknown, swWhyNotResumable, swWhyNothingStarts } from "../../core/sw-continue.js";
import { swStopResume } from "../../core/sw-inbox.js";
import { swRunFolder } from "../../core/sw-last-run.js";
import { swForgetFailure, swMarkResuming, swRememberFailure, swRememberResume } from "../../core/sw-late-failures.js";
import type { SwStartDeps } from "../../core/sw-start.js";
import { checkSwStatus } from "../../core/sw-status-parse.js";
import { getSharedSwStatusReader, runSw, SW_STATUS_SCHEMA_VERSION, SW_STATUS_TIMEOUT_MS, type SwChange, type SwStatusAdder, type SwStatusRefresher } from "../../core/sw-status-reader.js";
import { sharedSwStopRequests, type SwStopRequests } from "../../core/sw-stop.js";

export interface SwContinueDeps extends SwStartDeps {
  adder?: SwStatusAdder;
  refresher?: Pick<SwStatusRefresher, "refresh">;
  stops?: SwStopRequests;
  changes?: Pick<SwChangeReader, "expire" | "replace">;
  dataDir?: string;
  /**
   * The change as the operator was shown it, without reading: the Inbox shows the project's status, the task
   * page the change. Null or unwired: nothing is held, and the request is checked against a read it waits for.
   */
  known?: (projectPath: string, changeId: string, fromInbox: boolean) => SwChangeDetail | null;
}

/** The changes a write is running on, as `<project path>\0<change id>`. */
export const swBusy = new Set<string>();
export const swBusyKey = (projectPath: string, changeId: string): string => `${projectPath}\0${changeId}`;

export const SW_STOP_CHANGED = "This question has changed since it was shown. Read it again before answering.";

export interface SwContinueRequest {
  /** The stop the operator was shown: anything else standing now is left alone. */
  question?: string;
  /** After an answer: a stop that stands now is not resumed over. */
  onlyIfReady?: boolean;
}

export interface SwContinued {
  /** Why nothing, or not everything, happened. */
  error?: string;
  /** `sw resume` was cut off: it may or may not have cleared the stop. */
  outcomeUnknown?: boolean;
}

export const swReasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).slice(0, 2000);

export function createSwContinue(deps: SwContinueDeps) {
  const stops = deps.stops ?? sharedSwStopRequests;

  /** Reads one change now; the single change passes the list's field checks. */
  const readChange = async (projectPath: string, changeId: string): Promise<SwChangeDetail> => {
    const spawn = deps.spawn ?? defaultCliChildSpawn;
    const stdout = await runSw(projectPath, ["-m", "sw", "status", changeId, "--json"], "status command", spawn, SW_STATUS_TIMEOUT_MS);
    const change = parseSwChange(stdout, changeId);
    checkSwStatus({ schema_version: SW_STATUS_SCHEMA_VERSION, changes: [change] });
    return change;
  };
  /** Puts the change into the project's snapshot, which board and Inbox read. */
  const show = (projectPath: string, change: SwChangeDetail): void => {
    (deps.adder ?? getSharedSwStatusReader()).add(projectPath, change as unknown as SwChange);
  };
  /** Nothing was written: what was just read replaces what the task page and its chat frame hold. */
  const stands = (projectPath: string, change: SwChangeDetail): void => {
    (deps.changes ?? getSharedSwChangeReader()).replace(projectPath, change);
    show(projectPath, change);
  };
  /** After a write: the task page and the board get a fresh read, else they read again. */
  const readAgain = async (projectPath: string, changeId: string): Promise<void> => {
    const changes = deps.changes ?? getSharedSwChangeReader();
    try {
      const current = await readChange(projectPath, changeId);
      changes.replace(projectPath, current);
      show(projectPath, current);
    } catch {
      changes.expire(projectPath, changeId);
      void (deps.refresher ?? getSharedSwStatusReader()).refresh(projectPath).catch(() => undefined);
    }
  };

  const continueChange = async (project: { id: string; path: string }, changeId: string, request: SwContinueRequest = {}): Promise<SwContinued> => {
    let read: SwChangeDetail;
    try {
      read = await readChange(project.path, changeId);
    } catch (err) {
      return { error: swReasonOf(err) };
    }
    const stopped = read.next_step === "stop";
    const shown = request.question;
    const standing = stopped && read.question ? swStopResume(read.question as Record<string, unknown>)?.question : undefined;
    const notStarted =
      shown !== undefined && standing !== shown ? SW_STOP_CHANGED : request.onlyIfReady ? swWhyNothingStarts(read) : null;
    if (notStarted) {
      stands(project.path, read);
      return { error: notStarted };
    }
    const runs = swRunFolder(deps.dataDir ?? getConfig().registryDir, project.id, changeId);
    let failed: SwContinued = {};
    try {
      await continueSwChange(project.path, runs, read, deps);
    } catch (err) {
      failed = { error: swReasonOf(err), ...(err instanceof SwResumeUnknown ? { outcomeUnknown: true } : {}) };
      // Nothing was written: what was just read is what stands.
      if (err instanceof SwNotContinued) {
        stands(project.path, read);
        return failed;
      }
    }
    stops.forget(project.path, changeId);
    await readAgain(project.path, changeId);
    return failed;
  };

  /** Why "Resume" is refused at once, from what is held; undefined: nothing is held. */
  const refusedNow = (projectPath: string, changeId: string, question?: string): { refused: string | null } | undefined => {
    const held = deps.known?.(projectPath, changeId, question !== undefined);
    // A listing that does not say whether a run works (an older core) cannot be judged on: read first.
    if (!held || held.run_active === undefined) return undefined;
    const standing = held.next_step === "stop" && held.question ? (swStopResume(held.question as Record<string, unknown>)?.question ?? null) : null;
    return { refused: question !== undefined && standing !== question ? SW_STOP_CHANGED : swWhyNotResumable(held) };
  };

  const runsOf = (projectId: string, changeId: string) => swRunFolder(deps.dataDir ?? getConfig().registryDir, projectId, changeId);

  /**
   * `continueChange` after the request is answered. The intent is on disk before this returns its
   * promise, so before the answer; what fails is kept for the views.
   */
  const continueLater = async (project: { id: string; path: string }, changeId: string, question: string | undefined): Promise<void> => {
    const runs = runsOf(project.id, changeId);
    swRememberResume(runs);
    swMarkResuming(project.id, changeId, true);
    let error: string | undefined;
    try {
      ({ error } = await continueChange(project, changeId, { question }));
    } catch (err) {
      error = swReasonOf(err);
    }
    if (error) swRememberFailure(runs, error);
    else swForgetFailure(runs);
    swMarkResuming(project.id, changeId, false);
  };

  return { readChange, show, readAgain, continueChange, refusedNow, continueLater, forgetFailure: (projectId: string, changeId: string) => swForgetFailure(runsOf(projectId, changeId)) };
}
