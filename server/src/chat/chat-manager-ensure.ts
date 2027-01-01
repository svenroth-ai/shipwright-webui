/*
 * chat-manager-ensure.ts — the single-flight start of a chat's process (FR-01.86, AC-2, E-1, E-6). Split out of
 * chat-manager.ts.
 */
import { runStart, type StartHost, type StartOpts } from "./chat-manager-start.js";
import type { Entry } from "./chat-manager-entry.js";
import { makeRoom, requireRoom } from "./chat-room.js";
import { ChatRefusal, type ChatEndReason } from "./chat-types.js";

export interface EnsureHost extends StartHost {
  entries: Map<string, Entry>;
  endTask(taskId: string, reason: ChatEndReason): void;
  discard(e: Entry): void;
}

/** A second caller waits for the first start (AC-2). `evict: false` never ends another chat for the place. */
export async function ensureProcess(host: EnsureHost, e: Entry, opts: StartOpts = {}): Promise<void> {
  if (e.proc && !e.proc.hasExited && !e.proc.isHeld) return; // a child still in its handshake is not ready: wait for the start
  const joined = e.starting !== null;
  if (!e.starting) {
    // At the limit one resting chat ends or this start is refused; no await between that and the registration below (E-1).
    if (opts.evict === false) requireRoom(host.entries.values(), e.taskId, host.deps.maxProcesses);
    else makeRoom(host.entries.values(), e.taskId, host.deps.maxProcesses, (id) => host.endTask(id, "made_room"), (id) => host.remote.view(id).on);
    // Registered before `start` runs a single line, so isLive is already true (race window 1, E-6).
    e.cancelled = false;
    e.starting = Promise.resolve().then(() => runStart(host, e, opts)).finally(() => {
      e.starting = null;
      // The entry stayed registered while the start was awaiting; if the task was ended meanwhile it goes now.
      if (e.discardOnExit && !(e.proc && !e.proc.hasExited) && host.entries.get(e.taskId) === e) host.discard(e);
    });
  }
  try {
    await e.starting;
  } catch (err) {
    // A message that joined a start begun by Remote Control (needsConversation) is not refused for a missing conversation: it starts on its own terms, once.
    if (joined && !opts.needsConversation && err instanceof ChatRefusal && err.code === "no_conversation") return ensureProcess(host, e, opts);
    throw err;
  }
}
