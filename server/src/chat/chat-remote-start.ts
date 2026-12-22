/*
 * chat-remote-start.ts — start a chat's Claude process WITHOUT a message, for Remote Control only (FR-01.86 unit 3a, R-1 to R-6).
 *
 * Only on an explicit act in that chat (the Remote Control route: the user switched it on, or chose "Connect now"), only for a chat with
 * an earlier conversation (so `--resume`, never a fresh session), never by ending another chat, and through the SAME spawn path a message
 * takes (`ensure`: the same gates, single flight, cap accounting). It writes nothing itself: the spawn writes `initialize` and the
 * Remote Control request (R-4). A refusal sends no error frame and no notice: the row keeps "Connects with your next message".
 */
import type { Entry } from "./chat-manager-entry.js";

/** How long a chat started this way waits for the `initialize` answer before it counts as resting anyway (R-2). */
export const SETTLE_FALLBACK_MS = 10_000;

export interface RemoteStartPorts {
  entry: Entry;
  /** The manager's spawn path with `{ evict: false, needsConversation: true }`; rejects with a refusal when it may not start. */
  ensure(): Promise<void>;
  /** Forget the entry when nothing uses it (no process, no listener). */
  tidy(): void;
}

/** True when a process runs for the task after the call (started now, or already running or starting); false on any refusal. */
export async function startForRemote(p: RemoteStartPorts): Promise<boolean> {
  const e = p.entry;
  const had = e.proc !== null && !e.proc.hasExited;
  try {
    await p.ensure();
  } catch {
    p.tidy();
    return false;
  }
  if (!had) settleWhenAnswered(e);
  return true;
}

/** After a start without a message `system/init` never comes: the chat is resting (idle) once `initialize` is answered, or after the fallback. */
function settleWhenAnswered(e: Entry): void {
  let done = false;
  const settle = (): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    e.session.cmds.onAnswered = undefined;
    if (e.proc !== null && !e.proc.hasExited && e.session.meta().status === "starting" && e.session.isEmpty) e.session.setStatus("idle");
  };
  const timer = setTimeout(settle, SETTLE_FALLBACK_MS);
  timer.unref?.();
  e.session.cmds.onAnswered = settle;
}
