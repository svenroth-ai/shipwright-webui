/*
 * sw-continue.ts — "Resume" on the task page of a Shipwright 2.0 change:
 * `sw resume` when the change stands on a stop that only needs resuming, then a
 * new `sw loop` through the runner. A stop that asks for a decision is answered
 * in the Inbox, never resumed over.
 */
import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { swApprovalWait } from "./sw-approval.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { swChangeFolder, SW_WRITE_TIMEOUT_MS } from "./sw-decide.js";
import { swStopResume } from "./sw-inbox.js";
import { runSw } from "./sw-status-reader.js";
import { runSwLoop, swRunAgain, SwRunFailed, type SwStartDeps } from "./sw-start.js";

/** The change was not continued and nothing was written, with the reason to show. */
export class SwNotContinued extends Error {}

/** `sw resume` was cut off: it may or may not have cleared the stop, so this is not a refusal. */
export class SwResumeUnknown extends Error {}

const IN_INBOX = "This change waits for your answer; give it in the Inbox.";

/**
 * Why a stop is not resumed here. `sw resume` refuses no question, it drops it:
 * only the kind that needs nothing but resuming is resumed (as the Inbox does).
 */
function whyStopStays(change: SwChangeDetail): string | null {
  const card = change.question;
  if (card && swStopResume(card as Record<string, unknown>)) return null;
  if (card?.unavailable) return card.unavailable;
  if (card?.answer_kind === "decision") return IN_INBOX;
  return "Shipwright 2.0 does not offer to resume this stop.";
}

/** Why a change cannot be continued here; null when it can. */
export function swWhyNotResumable(change: SwChangeDetail): string | null {
  if (change.run_active === true) return "A run is already working on this change.";
  if (change.delivery?.status === "delivered") return "This change is already delivered.";
  if (change.unavailable || !change.next_step) return "Shipwright 2.0 cannot read what this change needs next.";
  // Running it again stops at once: only the review moves it.
  const approval = swApprovalWait(change);
  if (approval) return approval;
  // null or absent: liveness is unknown, and it is not guessed.
  if (change.run_active !== false) {
    return `Shipwright 2.0 cannot tell here whether a run is working on this change. ${swRunAgain(change.id)}`;
  }
  if (change.confirmation?.question && !change.confirmation.answer) return IN_INBOX;
  // `clarify` is a step of the loop: until its turn ran nothing is asked, so it is run like any other.
  return change.next_step === "stop" ? whyStopStays(change) : null;
}

/** What "Resume" and "Stop run" are offered for, on the task page and on the board card alike. */
export function swOfferedActions(change: SwChangeDetail): { swResume: boolean; swStop: boolean } {
  return {
    swResume: change.run_active === false && swWhyNotResumable(change) === null,
    swStop: change.run_active === true && change.next_step !== "stop" && change.delivery?.status !== "delivered",
  };
}

/** After an answer: why a stop that stands now is not resumed over; null where no stop stands. */
export function swWhyNothingStarts(change: SwChangeDetail): string | null {
  if (change.next_step !== "stop") return null;
  return whyStopStays(change) ?? `Stopped: ${String(change.reason ?? "")}`;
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
      if (cutOff) throw new SwResumeUnknown(`${reason} It is not known whether it resumed; check the change.`);
      throw new SwNotContinued(reason);
    }
  }
  const { error } = await runSwLoop(worktree, runFolder, change.id, change.mode, deps);
  if (error) {
    const done = stopped ? "The change was resumed, but" : "The change was not continued:";
    throw new SwRunFailed(`${done} its run stopped at once: ${error}\n${swRunAgain(change.id)}`);
  }
}
