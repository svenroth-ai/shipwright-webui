/*
 * chat-remote-start.ts — start a chat's Claude process WITHOUT a message, for Remote Control only (FR-01.86 unit 3a, R-1 to R-6).
 *
 * Only on an explicit act in that chat (the Remote Control route: the user switched it on, or chose "Connect now"), only for a chat with
 * an earlier conversation (so `--resume`, never a fresh session), never by ending another chat, and through the SAME spawn path a message
 * takes (`ensure`: the same gates, single flight, cap accounting). It writes nothing itself: the spawn writes `initialize` and the
 * Remote Control request (R-4). A refusal sends no error frame and no notice: the row keeps "Connects with your next message".
 */
import type { Entry } from "./chat-manager-entry.js";
import { ChatRefusal } from "./chat-types.js";

/** How long a chat started this way waits for the `initialize` answer before it counts as resting anyway (R-2). */
export const SETTLE_FALLBACK_MS = 10_000;

export interface RemoteStartPorts {
  entry: Entry;
  /** The manager's spawn path with `{ evict: false, needsConversation: true }`; rejects with a refusal when it may not start. */
  ensure(): Promise<void>;
  /** Forget the entry when nothing uses it (no process, no listener). */
  tidy(): void;
  /** Told why the start was refused (the reconnect at start logs it). */
  refused?(code: string): void;
}

/** True when a process runs for the task after the call (started now, or already running or starting); false on any refusal. */
export async function startForRemote(p: RemoteStartPorts): Promise<boolean> {
  const e = p.entry;
  const had = (e.proc !== null && !e.proc.hasExited) || e.starting !== null; // a start already under way (a message's, say) is not ours to arm or to end
  // Armed BEFORE the spawn writes `initialize`: an answer that beats `ensure()` is not lost (it only counts while the chat is starting).
  const settling = had ? null : armSettle(e);
  if (!had) e.remoteStart = { baseline: null };
  try {
    await p.ensure();
  } catch (err) {
    p.refused?.(err instanceof ChatRefusal ? err.code : "error");
    settling?.cancel();
    e.remoteStart = undefined;
    p.tidy();
    return false;
  }
  if (e.remoteStart) settling?.bind(e.proc);
  else settling?.cancel(); // a message went out with this start (a continue): the start line settles the status
  if (e.remoteStart) e.remoteStart.baseline = userCount(e);
  return true;
}

/** Was the entry's process started only for Remote Control, with no user message since? (Switching Remote Control off then ends it.) */
export function startedOnlyForRemote(e: Entry): boolean {
  const r = e.remoteStart;
  return r !== undefined && (e.pendingSends ?? 0) === 0 && (r.baseline === null || r.baseline === userCount(e));
}

const userCount = (e: Entry): number => e.session.items.filter((i) => i.kind === "user").length;

/**
 * After a start without a message `system/init` never comes: the chat is resting (idle) once `initialize` is answered, or after the fallback.
 * Decided on "no user message was sent since this start": other items (a revived session's earlier ones, the unverified-CLI notice, the launch-mark
 * warning) do not keep it in `starting`. The baseline is taken when the start has finished (the history is seeded by then); an answer that came
 * earlier is applied at that moment.
 */
function armSettle(e: Entry): { bind(child: Entry["proc"]): void; cancel(): void } {
  let child: Entry["proc"] = null;
  let bound = false;
  let answered = false;
  let baseline = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    clearTimeout(timer);
    if (e.session.cmds.onAnswered === settle) e.session.cmds.onAnswered = undefined;
  };
  const settle = (): void => {
    if (!bound) { answered = true; return; }
    cancel();
    if (child !== null && e.proc !== child) return; // another child has taken over
    if (e.proc !== null && e.proc.hasExited) return;
    if (e.session.meta().status === "starting" && userCount(e) === baseline && (e.pendingSends ?? 0) === 0) e.session.setStatus("idle"); // a message waiting for this start means the chat is in use
  };
  e.session.cmds.onAnswered = settle;
  return {
    cancel,
    bind(c) {
      child = c;
      bound = true;
      baseline = userCount(e);
      if (answered) { settle(); return; }
      if (e.session.cmds.onAnswered !== settle) return;
      if (c === null || c.hasExited) { cancel(); return; }
      timer = setTimeout(settle, SETTLE_FALLBACK_MS);
      timer.unref?.();
    },
  };
}
