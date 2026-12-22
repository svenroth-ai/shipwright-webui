/*
 * chat-manager-start.ts — the tail of a chat start, after the child exists (FR-01.86). Split out of chat-manager.ts.
 *
 * Anything that goes wrong now must not leave a live child behind a session that says "starting": a failed launch mark
 * is a warning, every other failure kills the child and ends the session.
 */
import type { StartPlan } from "./chat-checks.js";
import { CHAT_VERIFIED_CLI } from "./chat-cli-version.js";
import type { Entry } from "./chat-manager-entry.js";
import { ChatRefusal } from "./chat-types.js";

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
    ports.kill(e);
    e.session.end("spawn_failed", "The chat could not finish starting.");
    throw new ChatRefusal("spawn_failed", String((err as Error).message ?? err).slice(0, 200));
  }
}
