/*
 * chat-handshake.ts — a client whose `open()` needs an answer before it takes a message (chat-driver.ts, FR-01.86).
 *
 * While it is pending every other line to the child is held in order (chat-process.ts). It ends in one of two ways:
 * the held lines are written, or they are dropped and the child is ended.
 */
import type { ChatOpened } from "./chat-driver.js";
import type { ChatDeps } from "./chat-deps.js";
import type { Entry } from "./chat-manager-entry.js";
import type { ChatProcess } from "./chat-process.js";
import { ChatRefusal } from "./chat-types.js";

/** A handshake that has not answered by then is given up, whoever the client is. */
export const HANDSHAKE_LIMIT_MS = 30_000;

export interface HandshakePorts {
  deps: Pick<ChatDeps, "saveThreadId" | "handshakeTimeoutMs">;
  kill(e: Entry): void;
}

export async function settleHandshake(p: HandshakePorts, e: Entry, proc: ChatProcess, opened: Promise<ChatOpened | void>): Promise<void> {
  const gone = proc.exited.then(() => { throw new ChatRefusal("process_ended", "the program ended before it was ready"); });
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ChatRefusal("handshake_failed", "the program did not get ready in time")), p.deps.handshakeTimeoutMs ?? HANDSHAKE_LIMIT_MS);
    timer.unref?.();
  });
  try {
    const result = await Promise.race([opened, gone, late]).finally(() => clearTimeout(timer));
    if (e.session.isEnded) throw new ChatRefusal("start_cancelled", "the chat was ended while it was starting");
    if (result?.conversationId) {
      let standing = result.conversationId;
      try {
        standing = await p.deps.saveThreadId(e.taskId, result.conversationId);
      } catch (err) {
        e.session.addNotice(`The conversation id could not be saved (${String((err as Error).message ?? err).slice(0, 120)}); after a restart of the Command Center this chat cannot be continued.`, "warn");
      }
      // The task already names another conversation (a terminal's, say): it stays, and this chat does not split off from it.
      if (standing !== result.conversationId) throw new ChatRefusal("thread_mismatch", "this task already belongs to another conversation");
      e.session.boundSessionId = result.conversationId;
      if (e.session.isEnded) throw new ChatRefusal("start_cancelled", "the chat was ended while it was starting");
    }
    proc.release();
  } catch (err) {
    proc.discardHeld();
    const refusal = e.discardOnExit ? new ChatRefusal("start_cancelled", "the chat was ended while it was starting")
      : err instanceof ChatRefusal ? err : new ChatRefusal("handshake_failed", String((err as Error).message ?? err).slice(0, 200));
    e.session.end("spawn_failed", "The chat could not finish starting.");
    p.kill(e);
    throw refusal;
  }
}
