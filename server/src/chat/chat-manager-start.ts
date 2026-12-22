/*
 * chat-manager-start.ts — the tail of a chat start, after the child exists (FR-01.86). Split out of chat-manager.ts.
 *
 * Anything that goes wrong now must not leave a live child behind a session that says "starting": a failed launch mark
 * is a warning, every other failure kills the child and ends the session.
 */
import { checkStart, type StartPlan } from "./chat-checks.js";
import { CHAT_VERIFIED_CLI } from "./chat-cli-version.js";
import type { ChatDeps } from "./chat-deps.js";
import type { Entry } from "./chat-manager-entry.js";
import type { OwnExitLedger } from "./chat-own-exit.js";
import { ChatRefusal } from "./chat-types.js";

/** Why a chat with no process cannot be started without a message (a refusal code), or null. Creates nothing. */
export async function connectBlocker(deps: ChatDeps, ownExit: OwnExitLedger, taskId: string): Promise<string | null> {
  try {
    return (await checkStart(deps, taskId, await ownExit.fingerprint(taskId))).sessionExists ? null : "no_conversation";
  } catch (err) {
    return err instanceof ChatRefusal ? err.code : "error";
  }
}

export interface FinishStartPorts {
  markLaunched(taskId: string): Promise<void>;
  /** Make sure the idle sweep runs. */
  ensureReaper(): void;
  kill(e: Entry): void;
}

export async function finishStart(e: Entry, plan: StartPlan, ports: FinishStartPorts): Promise<void> {
  try {
    try {
      await ports.markLaunched(e.taskId);
    } catch (err) {
      e.session.addNotice(`The task could not be marked as launched (${String((err as Error).message ?? err).slice(0, 120)}); the chat continues.`, "warn");
    }
    if (plan.unverifiedCli) e.session.addNotice(`Claude Code ${plan.unverifiedCli} has not been verified for chat; some things may not work.`, "warn");
    if (plan.newerCli) e.session.addNotice(`Claude Code ${plan.newerCli} is newer than the version this chat was tested with (${CHAT_VERIFIED_CLI}).`, "info");
    ports.ensureReaper();
  } catch (err) {
    e.session.end("spawn_failed", "The chat could not finish starting.");
    ports.kill(e);
    throw new ChatRefusal("spawn_failed", String((err as Error).message ?? err).slice(0, 200));
  }
}
