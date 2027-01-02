/*
 * sw-stop.ts — "Stop run" on the task page of a Shipwright 2.0 change: `sw stop`
 * in its worktree. While a loop runs, `sw` finishes the current step and holds;
 * the WebUI ends no process. The export does not report a requested stop yet, so
 * sw's answer is kept in memory until the change shows the stop or the run ends.
 */
import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { swChangeFolder, SW_WRITE_TIMEOUT_MS } from "./sw-decide.js";
import { swReportedReason } from "./sw-last-run.js";
import { runSw } from "./sw-status-reader.js";

export const SW_STOP_CAUSE = "Stopped by the operator in the WebUI";

/** Nothing was stopped, with the reason to show. */
export class SwNotStopped extends Error {}

/** `sw stop` was cut off: the stop may or may not be requested. */
export class SwStopUnknown extends Error {}

export interface SwStopAnswer {
  /** sw's own sentence; null when it printed none. */
  message: string | null;
  /** The stop waits for the current step to finish. */
  requested: boolean;
}

export async function stopSwRun(
  projectPath: string,
  change: SwChangeDetail,
  spawn: CliChildSpawnFn = defaultCliChildSpawn,
): Promise<SwStopAnswer> {
  if (change.run_active !== true) throw new SwNotStopped("No run is working on this change.");
  const worktree = await swChangeFolder(projectPath, change.id, spawn);
  if (worktree === projectPath) throw new SwNotStopped("The working copy of this change was not found.");
  let cutOff = false;
  const watched: CliChildSpawnFn = async (...args) => {
    const result = await spawn(...args);
    cutOff = result.spawnError === "timeout";
    return result;
  };
  let stdout: string;
  try {
    stdout = await runSw(worktree, ["-m", "sw", "stop", change.id, SW_STOP_CAUSE], "stop command", watched, SW_WRITE_TIMEOUT_MS);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (cutOff) throw new SwStopUnknown(`${reason} It is not known whether the stop was requested; check the change.`);
    throw new SwNotStopped(reason);
  }
  return { message: swReportedReason(stdout), requested: /"step":\s*"stop-requested"/.test(stdout) };
}

export interface SwStopRequests {
  /** `newestRun`: the newest run of this server at the time of the request (`swNewestRun`). */
  remember(projectPath: string, changeId: string, message: string, newestRun: string | null, endsStep?: boolean): void;
  /** Whether the remembered stop ends the running step at once, not after it. */
  endsStep(projectPath: string, changeId: string): boolean;
  forget(projectPath: string, changeId: string): void;
  /**
   * What to say while the requested stop is not yet in the change. Forgotten on
   * the first read that shows the stop, no active run, a stop recorded since the
   * request, or a newer run. A stop that ends the step at once is said until no
   * run is active.
   */
  read(projectPath: string, change: SwChangeDetail, newestRun: string | null): string | null;
}

/** In memory only: a restart of the server forgets it. */
export function createSwStopRequests(now: () => number = Date.now): SwStopRequests {
  const waiting = new Map<string, { message: string; at: number; newestRun: string | null; endsStep: boolean }>();
  const key = (projectPath: string, changeId: string): string => `${projectPath}\n${changeId}`;
  return {
    remember: (projectPath, changeId, message, newestRun, endsStep = false) =>
      void waiting.set(key(projectPath, changeId), { message, at: now(), newestRun, endsStep }),
    endsStep: (projectPath, changeId) => waiting.get(key(projectPath, changeId))?.endsStep === true,
    forget: (projectPath, changeId) => void waiting.delete(key(projectPath, changeId)),
    read(projectPath, change, newestRun) {
      const held = waiting.get(key(projectPath, change.id));
      if (!held) return null;
      // An ended step: its run is still ending after the stop is recorded, and Resume is not offered before.
      if (held.endsStep) {
        if (change.run_active === true && newestRun === held.newestRun) return held.message;
        waiting.delete(key(projectPath, change.id));
        return null;
      }
      // Step times carry whole seconds.
      const stoppedSince = (change.steps ?? []).some((s) => s.step === "stop" && Date.parse(s.time ?? "") >= held.at - 1000);
      if (change.next_step === "stop" || change.run_active === false || stoppedSince || newestRun !== held.newestRun) {
        waiting.delete(key(projectPath, change.id));
        return null;
      }
      return held.message;
    },
  };
}

export const sharedSwStopRequests = createSwStopRequests();
