/*
 * chat-manager-remote.ts — the starts Remote Control makes without a message, and their end (FR-01.86). Split out of
 * chat-manager.ts.
 */
import { isConversationKey } from "./assistant-conversation.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatLifecycle, StartCause } from "./chat-lifecycle.js";
import type { Entry } from "./chat-manager-entry.js";
import { connectBlocker, type StartOpts } from "./chat-manager-start.js";
import type { OwnExitLedger } from "./chat-own-exit.js";
import { startForRemote, startedOnlyForRemote } from "./chat-remote-start.js";
import type { ChatRemote } from "./chat-remote.js";
import type { ChatEndReason } from "./chat-types.js";

/** What the manager lends these starts. */
export interface RemoteHost {
  deps: ChatDeps;
  remote: ChatRemote;
  lifecycle: ChatLifecycle;
  ownExit: OwnExitLedger;
  entries: ReadonlyMap<string, Entry>;
  entry(taskId: string): Entry;
  isLive(taskId: string): boolean;
  dropIfIdle(e: Entry): void;
  ensureProcess(e: Entry, opts: StartOpts): Promise<void>;
  endTask(taskId: string, reason: ChatEndReason): void;
}

/** Start without a message for Remote Control, on an explicit act or for the reconnect at start: never ends another chat, needs an earlier conversation (chat-remote-start.ts). */
export async function startWithoutMessage(host: RemoteHost, taskId: string, opts: { cause?: StartCause; refused?: (code: string) => void } = {}): Promise<boolean> {
  if (isConversationKey(taskId) || host.deps.isCreatorTask?.(taskId)) return false;
  const e = host.entry(taskId);
  if (!host.isLive(taskId)) { // checked before anything is registered (start() checks again)
    e.holds = (e.holds ?? 0) + 1; // a page that leaves meanwhile must not drop the entry the child will hang on
    const found = await host.lifecycle.continues.check(host.deps, taskId, opts.cause).then((held) => held ?? connectBlocker(host.deps, host.ownExit, taskId)).finally(() => { e.holds!--; });
    // After the await: the chat may have been ended (a stop, a closed task), and the wish must still stand: a switch-off during it spawns nothing.
    const ended = e.discardOnExit || host.entries.get(taskId) !== e || (opts.cause === "restart" && host.lifecycle.skipsReconnect(taskId));
    const blocker = ended ? "start_cancelled" : (found ?? (host.remote.view(taskId).on || host.lifecycle.continues.has(taskId) ? null : "remote_off"));
    if (blocker !== null) { host.lifecycle.continues.refused(taskId, blocker); opts.refused?.(blocker); host.dropIfIdle(e); return false; }
  }
  const started = await startForRemote({ entry: e, ensure: () => host.ensureProcess(e, { evict: false, needsConversation: true, cause: opts.cause ?? "remote", continuation: true }), tidy: () => host.dropIfIdle(e), refused: (code) => { host.lifecycle.continues.refused(taskId, code); opts.refused?.(code); } });
  if (started && opts.cause === "restart") e.lastActivity = host.deps.now(); // the idle clock starts when the chat came back (R-4)
  return started;
}

/** Switch-off: end a process only a start without a message made (no user message, no send waiting); a chat in use is left alone. */
export function endRemoteOnlyStart(host: RemoteHost, taskId: string): boolean {
  const e = host.entries.get(taskId);
  if (!e || host.lifecycle.continues.has(taskId) || !startedOnlyForRemote(e) || !(e.starting || (e.proc && !e.proc.hasExited))) return false;
  host.endTask(taskId, "stopped");
  return true;
}

/** The setting was saved: switched off, a chat that follows it (no own choice of on) loses a process only a start without a message made. */
export function settingSavedForRemote(host: RemoteHost, on: boolean): void {
  const keep = new Set(Array.from(host.entries.keys()).filter((id) => { const v = host.remote.view(id); return v.own && v.on; }));
  const creatorIds = new Set(Array.from(host.entries.keys()).filter(id => host.deps.isCreatorTask?.(id)));
  host.remote.settingSaved(on, creatorIds);
  if (!on) for (const id of Array.from(host.entries.keys())) if (!keep.has(id)) endRemoteOnlyStart(host, id);
}

/** Whether "Connect now" makes sense: no process, none starting, and an earlier conversation exists. Creates no entry. */
export async function canConnect(host: RemoteHost, taskId: string): Promise<boolean> {
  return !isConversationKey(taskId) && !host.deps.isCreatorTask?.(taskId) && !host.isLive(taskId) && (await connectBlocker(host.deps, host.ownExit, taskId)) === null;
}
