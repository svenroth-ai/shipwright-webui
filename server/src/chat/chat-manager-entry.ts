/*
 * chat-manager-entry.ts — the per-task record of the chat manager (FR-01.86) and how a new one is made.
 */
import { commandKey, type CommandMemory } from "./chat-command-memory.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatProcess } from "./chat-process.js";
import type { HistoryDeps } from "./chat-history-load.js";
import { HistorySeeder } from "./chat-history-retry.js";
import { ChatSession } from "./chat-session.js";
import { ChatRefusal, type ChatItem } from "./chat-types.js";

export interface Entry {
  taskId: string;
  session: ChatSession;
  proc: ChatProcess | null;
  starting: Promise<void> | null;
  /** Remove the entry when the child has exited (the task was closed or deleted). */
  discardOnExit: boolean;
  lastActivity: number;
  /** Set by `endTask` while a start is still awaiting: the start must not spawn (a closed task gets no child). */
  cancelled: boolean;
  /** Kills sent to the child of this entry (E-7: at most KILL_ATTEMPTS, then a notice). */
  kills: number;
  killNoticed: boolean;
  /** Called when the entry is dropped from the registry: the socket bound to it closes and reconnects. */
  onDiscard: Set<() => void>;
  /** The last spawn found no session file, i.e. it began a brand-new conversation (E-6). */
  freshSpawn: boolean;
  /** The earlier conversation of the session: its read, retries and seeding (chat-history-retry.ts). A page's first snapshot waits for it, a start for a read in flight. */
  history: HistorySeeder;
  /** Set while the process was started WITHOUT a message for Remote Control: the user-message count when that start finished (null while it is under way). */
  remoteStart?: { baseline: number | null };
  /** Starts still checking before they register themselves: the entry is not dropped as idle meanwhile. */
  holds?: number;
  /** Sends that wait for the process (joined to a start, not yet in the session's items): the user is using the chat. */
  pendingSends?: number;
}

export const isLiveEntry = (e: Entry): boolean => e.starting !== null || (e.proc !== null && !e.proc.hasExited);

/**
 * A new entry. Its session is bound to the task's session id (unit 3b, E-7) and starts with the command list
 * the folder's last chat learned (E-6); a list Claude gives this session is remembered for the folder.
 */
export function newEntry(deps: Pick<ChatDeps, "getTask" | "now"> & HistoryDeps, memory: CommandMemory, taskId: string, endedHint: () => ChatItem | null = () => null): Entry {
  const session = new ChatSession(taskId, deps.now);
  const task = deps.getTask(taskId);
  if (task) {
    session.boundSessionId = task.sessionUuid;
    const key = commandKey(task);
    const known = memory.recall(key);
    if (known) session.cmds.set(known, false);
    session.cmds.onLearned = (set) => memory.remember(key, set);
    session.cmds.recall = () => memory.recall(key);
  }
  // The file is read once per session when its entry is made (E-7); a loaded session is never read again (E-8).
  let entry: Entry;
  const history = new HistorySeeder(deps, session, task?.sessionUuid, () => entry.proc !== null || entry.starting !== null, endedHint);
  entry = { taskId, session, proc: null, starting: null, discardOnExit: false, lastActivity: deps.now(), cancelled: false, kills: 0, killNoticed: false, onDiscard: new Set(), freshSpawn: false, history };
  history.start();
  return entry;
}

/** The one write path to a chat's child; a gone child ends the session as `process_ended` and the refusal goes on. */
export function writeLine(e: Entry, line: string): void {
  if (!e.proc) throw new ChatRefusal("process_ended");
  try {
    e.proc.write(line);
  } catch (err) {
    e.session.end("process_ended", "The Claude process is gone.");
    throw err;
  }
}
