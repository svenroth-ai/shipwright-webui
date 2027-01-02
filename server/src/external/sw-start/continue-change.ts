/*
 * continue-change.ts — the one way a Shipwright 2.0 change goes on: read it now,
 * `sw resume` where it stands on a stop that only needs resuming, then a new run.
 * "Resume" on the task page and in the Inbox, and an answer given in the Inbox,
 * all come through here, and a message to a change no run works on starts its loop here (`wake`);
 * `swBusy` keeps them out of each other's way.
 */
import path from "node:path";

import { getConfig } from "../../config.js";
import { defaultCliChildSpawn } from "../../core/cli-child-spawn.js";
import { swBusy, swBusyKey } from "../../core/sw-busy.js";
import { swChangeFolder } from "../../core/sw-decide.js";
import { getSharedSwChangeReader, parseSwChange, type SwChangeDetail, type SwChangeReader } from "../../core/sw-change-reader.js";
import { continueSwChange, SwNotContinued, SwResumeUnknown, SwStopRefused, swWhyNotResumable, swWhyNothingStarts, type SwResumeOptions } from "../../core/sw-continue.js";
import { swStopResume } from "../../core/sw-inbox.js";
import { SW_QUESTION_GONE } from "../../core/sw-stop-id.js";
import { swNewestRun, swRunFolder, swRunOutcome } from "../../core/sw-last-run.js";
import { swWaitingMessages } from "../../core/sw-waiting.js";
import { swForgetFailure, swMarkResuming, swRememberFailure, swRememberResume } from "../../core/sw-late-failures.js";
import { runSwLoop, type SwStartDeps } from "../../core/sw-start.js";
import { checkSwStatus } from "../../core/sw-status-parse.js";
import { getSharedSwStatusReader, runSw, SW_STATUS_SCHEMA_VERSION, SW_STATUS_TIMEOUT_MS, type SwChange, type SwStatusAdder, type SwStatusRefresher } from "../../core/sw-status-reader.js";
import { sharedSwStopRequests, stopSwRun, type SwStopRequests } from "../../core/sw-stop.js";

export interface SwContinueDeps extends SwStartDeps {
  adder?: SwStatusAdder;
  refresher?: Pick<SwStatusRefresher, "refresh">;
  stops?: SwStopRequests;
  changes?: Pick<SwChangeReader, "expire" | "replace" | "readNow" | "follow" | "readFresh">;
  dataDir?: string;
  /**
   * The change as the operator was shown it, without reading: the Inbox shows the project's status, the task
   * page the change. Null or unwired: nothing is held, and the request is checked against a read it waits for.
   */
  known?: (projectPath: string, changeId: string, fromInbox: boolean) => SwChangeDetail | null;
}

export { swBusy, swBusyKey };

export const SW_STOP_CHANGED = "This question has changed since it was shown. Read it again before answering.";

export interface SwContinueRequest extends SwResumeOptions {
  /** The stop the operator was shown: anything else standing now is left alone. */
  question?: string;
  /** After an answer: a stop that stands now is not resumed over. */
  onlyIfReady?: boolean;
  /** The operator was shown no stop: one that stands now is not cleared. */
  noStop?: boolean;
}

export interface SwContinued {
  /** Why nothing, or not everything, happened. */
  error?: string;
  /** `sw resume` was cut off: it may or may not have cleared the stop. */
  outcomeUnknown?: boolean;
  /** A Resume with an identifier was refused: said once, never kept as a late failure. */
  stale?: boolean;
}

export const swReasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).slice(0, 2000);

export interface SwStopRequested {
  error?: string;
  /** The stop waits in the loop; false where `sw` recorded it at once or nothing was requested. */
  requested: boolean;
  message: string | null;
}

export function createSwContinue(deps: SwContinueDeps) {
  const stops = deps.stops ?? sharedSwStopRequests;

  /** Reads one change now, through the pages' reader; the single change passes the list's field checks. */
  const readChange = async (projectPath: string, changeId: string): Promise<SwChangeDetail> => {
    const spawn = deps.spawn ?? defaultCliChildSpawn;
    const run = () => runSw(projectPath, ["-m", "sw", "status", changeId, "--json"], "status command", spawn, SW_STATUS_TIMEOUT_MS);
    const reader = deps.changes ?? getSharedSwChangeReader();
    const change = reader.readFresh ? await reader.readFresh(projectPath, changeId, run) : parseSwChange(await run(), changeId);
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
  /** Until the change shows it, the task page's reader reads at once and again (core/sw-change-reader.ts). */
  const follow = (projectPath: string, changeId: string, until: (change: SwChangeDetail) => boolean): void =>
    (deps.changes ?? getSharedSwChangeReader()).follow?.(projectPath, changeId, until);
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
    // The operator acted on a question that is gone: nothing is resumed and no run starts.
    if ((request.stopId && read.next_step && !stopped) || (request.noStop && stopped)) {
      stops.forget(project.path, changeId);
      stands(project.path, read);
      return { error: SW_QUESTION_GONE, stale: true };
    }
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
      await continueSwChange(project.path, runs, read, deps, request);
    } catch (err) {
      // What was read before may not be what stands: read once more.
      if (err instanceof SwStopRefused) {
        stops.forget(project.path, changeId);
        await readAgain(project.path, changeId);
        return { error: err.message, stale: true };
      }
      failed = { error: swReasonOf(err), ...(err instanceof SwResumeUnknown ? { outcomeUnknown: true } : {}) };
      // Nothing was written: what was just read is what stands.
      if (err instanceof SwNotContinued) {
        stands(project.path, read);
        return failed;
      }
    }
    stops.forget(project.path, changeId);
    await readAgain(project.path, changeId);
    // The loop was only just started: read on until the change shows its run, or that it stands again, or the run
    // is over without either.
    const started = swNewestRun(runs);
    const over = () => !!started && swRunOutcome(path.join(runs, started)) !== null;
    if (!failed.error) follow(project.path, changeId, (c) => c.run_active === true || c.next_step === "stop" || over());
    return failed;
  };

  /** Why "Resume" is refused at once, from what is held; undefined: nothing is held. */
  const refusedNow = (projectPath: string, changeId: string, question?: string, stopId?: string, noStop?: boolean): { refused: string | null } | undefined => {
    const held = deps.known?.(projectPath, changeId, question !== undefined);
    // A listing that does not say whether a run works (an older core) cannot be judged on: read first.
    if (!held || held.run_active === undefined) return undefined;
    // With an identifier and no stop held, what to say depends on the change now: read first.
    if (stopId && held.next_step !== "stop") return undefined;
    // Nor, where no stop was shown, with one held: the read says whether it stands.
    if (noStop && held.next_step === "stop") return undefined;
    const standing = held.next_step === "stop" && held.question ? (swStopResume(held.question as Record<string, unknown>)?.question ?? null) : null;
    return { refused: question !== undefined && standing !== question ? SW_STOP_CHANGED : swWhyNotResumable(held) };
  };

  const runsOf = (projectId: string, changeId: string) => swRunFolder(deps.dataDir ?? getConfig().registryDir, projectId, changeId);

  /**
   * `continueChange` after the request is answered. The intent is on disk before this returns its
   * promise, so before the answer; what fails is kept for the views.
   */
  const continueLater = async (project: { id: string; path: string }, changeId: string, request: SwContinueRequest = {}): Promise<SwContinued> => {
    const runs = runsOf(project.id, changeId);
    swRememberResume(runs);
    swMarkResuming(project.id, changeId, true);
    let done: SwContinued;
    try {
      done = await continueChange(project, changeId, request);
    } catch (err) {
      done = { error: swReasonOf(err) };
    }
    // A refused stale stop is said once, in the answer; kept, it would stand over the question that is open now.
    if (done.error && !done.stale) swRememberFailure(runs, done.error);
    else swForgetFailure(runs);
    swMarkResuming(project.id, changeId, false);
    return done;
  };

  /**
   * After a message: where `sw` says no run works on the change, one loop starts, whose next author step takes it.
   * Nothing is resumed, and at a stop the message did not release nothing starts. Rejects where the start failed and
   * no run says why. `messageIds`: the messages the loop is for; none of them listed as waiting, a turn took them and
   * nothing starts (a status that lists no waiting messages at all, an older `sw`, cannot be asked).
   */
  const wake = async (project: { id: string; path: string }, changeId: string, messageIds?: string[]): Promise<void> => {
    const key = swBusyKey(project.path, changeId);
    if (swBusy.has(key)) return; // a write or a start is at it already
    swBusy.add(key);
    try {
      const read = await readChange(project.path, changeId);
      if (read.run_active !== false || read.delivery?.status === "delivered" || read.next_step === "stop") return;
      const waiting = swWaitingMessages(read.waiting_messages);
      if (messageIds && waiting && !waiting.some((m) => messageIds.includes(m.messageId))) return;
      const worktree = await swChangeFolder(project.path, changeId, deps.spawn ?? defaultCliChildSpawn);
      if (worktree === project.path) throw new Error("The working copy of this change was not found.");
      const runs = runsOf(project.id, changeId);
      const before = swNewestRun(runs);
      const { error } = await runSwLoop(worktree, runs, changeId, read, deps);
      stops.forget(project.path, changeId);
      swForgetFailure(runs);
      await readAgain(project.path, changeId);
      const after = swNewestRun(runs);
      // A run that ended has its report in the chat; one that never got so far has nothing to say for itself.
      if (error && !(after && after !== before && swRunOutcome(path.join(runs, after)))) throw new Error(error);
    } finally {
      swBusy.delete(key);
    }
  };

  /**
   * `sw stop` at the change, the one way "Stop run" and the chat's Stop take. `waiting.says`: what the views say
   * while a requested stop is not yet in the change, instead of `sw`'s own sentence. `waiting.endStep`: ends the
   * running step, called as soon as the stop is accepted and before the change is read again; where it did end
   * it, its sentence is the one said. `error`: nothing was requested.
   */
  const requestStop = async (project: { id: string; path: string }, change: SwChangeDetail | string, waiting?: { says?: string; endStep?: { says: string; end(): boolean } }): Promise<SwStopRequested> => {
    const changeId = typeof change === "string" ? change : change.id;
    const newestRun = swNewestRun(runsOf(project.id, changeId));
    let answer;
    try {
      answer = await stopSwRun(project.path, typeof change === "string" ? await readChange(project.path, changeId) : change, deps.spawn);
    } catch (err) {
      // Also after a refusal: the card that offered the stop was older than this.
      await readAgain(project.path, changeId);
      return { error: swReasonOf(err), requested: false, message: null };
    }
    let ended = false;
    if (answer.requested) {
      answer.message ??= "The stop takes effect after the current step.";
      ended = waiting?.endStep?.end() === true;
      stops.remember(project.path, changeId, ended ? waiting!.endStep!.says : waiting?.says ?? answer.message, newestRun, ...(ended ? ([true] as const) : []));
    }
    await readAgain(project.path, changeId);
    // The step is over and its run is ending: the page follows the change until it has, which is when Resume can be
    // offered. After the read above, so that an older answer never replaces a newer one.
    if (ended) follow(project.path, changeId, (c) => c.run_active !== true);
    return { requested: answer.requested, message: answer.message };
  };

  return { wake, requestStop, readChange, show, readAgain, continueChange, refusedNow, continueLater, forgetFailure: (projectId: string, changeId: string) => swForgetFailure(runsOf(projectId, changeId)) };
}
