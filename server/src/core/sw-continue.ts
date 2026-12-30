/*
 * sw-continue.ts — "Resume" on the task page of a Shipwright 2.0 change:
 * `sw resume` when the change stands on a stop that only needs resuming, then a
 * new `sw loop` through the runner. A stop that asks for a decision is answered
 * in the Inbox, never resumed over.
 */
import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { swChangeFolder, SW_WRITE_TIMEOUT_MS } from "./sw-decide.js";
import { runSw } from "./sw-status-reader.js";
import { runSwLoop, swRunAgain, SwRunFailed, type SwStartDeps } from "./sw-start.js";

/** The change was not continued, with the reason to show. */
export class SwNotContinued extends Error {}

/** Why a change cannot be continued here; null when it can. */
export function swWhyNotResumable(change: SwChangeDetail): string | null {
  if (change.run_active === true) return "A run is already working on this change.";
  if (change.delivery?.status === "delivered") return "This change is already delivered.";
  if (change.unavailable || !change.next_step) return "Shipwright 2.0 cannot read what this change needs next.";
  const stopped = change.next_step === "stop";
  const waits =
    change.next_step === "clarify" ||
    (change.confirmation?.question && !change.confirmation.answer) ||
    (stopped && ((change.open_decisions?.length ?? 0) > 0 || change.question?.answer_kind === "decision"));
  return waits ? "This change waits for your answer; give it in the Inbox." : null;
}

/** Resumes where a stop asks for it and starts one new loop; `runFolder` holds the runs of this change. */
export async function continueSwChange(
  projectPath: string,
  runFolder: string,
  change: SwChangeDetail,
  deps: SwStartDeps = {},
): Promise<void> {
  const why = swWhyNotResumable(change);
  if (why) throw new SwNotContinued(why);
  const spawn = deps.spawn ?? defaultCliChildSpawn;
  const worktree = await swChangeFolder(projectPath, change.id, spawn);
  if (worktree === projectPath) throw new SwNotContinued("The working copy of this change was not found.");
  const stopped = change.next_step === "stop";
  if (stopped) {
    let cutOff = false;
    const watched: CliChildSpawnFn = async (...args) => {
      const result = await spawn(...args);
      cutOff = result.spawnError === "timeout";
      return result;
    };
    try {
      await runSw(worktree, ["-m", "sw", "resume", change.id], "resume command", watched, SW_WRITE_TIMEOUT_MS);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new SwNotContinued(cutOff ? `${reason} It is not known whether it resumed; check the change.` : reason);
    }
  }
  const { error } = await runSwLoop(worktree, runFolder, change.id, deps);
  if (error) {
    const done = stopped ? "The change was resumed, but" : "The change was not continued:";
    throw new SwRunFailed(`${done} its run stopped at once: ${error}\n${swRunAgain(change.id)}`);
  }
}
