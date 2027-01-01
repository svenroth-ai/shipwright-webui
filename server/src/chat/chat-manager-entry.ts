/*
 * chat-manager-entry.ts — the per-task record of the chat manager (FR-01.86) and how a new one is made.
 */
import { commandKey, type CommandMemory } from "./chat-command-memory.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatProcess } from "./chat-process.js";
import type { HistoryDeps, OwnFingerprint } from "./chat-history-load.js";
import { conversationIdOf, type ChatHistory } from "./chat-driver.js";
import { driverFor } from "./chat-drivers.js";
import { isCodextender } from "./codex-mode.js";
import { bindPictureSink } from "./chat-picture-live.js";
import { ChatSession } from "./chat-session.js";
import type { KeptMessages, TakeBackReply } from "./chat-take-back.js";
import { ChatRefusal, type ChatClientFrame, type ChatItem } from "./chat-types.js";

export interface Entry {
  taskId: string;
  session: ChatSession;
  proc: ChatProcess | null;
  starting: Promise<void> | null;
  managedSettling?: Promise<void>;
  /** The latest start spawned a child: only then do its turns say anything about the task. */
  reports?: boolean;
  /** An unattended Shipwright step runs in this session (chat-manager-step.ts). */
  step?: import("./turn-runner.js").TurnHandle;
  managedWarm?: {images?:boolean;planApproved?:boolean;native?:boolean;maxUsd?:number|null;available:boolean;model:string;mode?:string;send:(launch:import("../routes/org-assistant-chat-contract.js").TurnLaunch,text:string,turnId:string)=>void};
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
  history: ChatHistory;
  /** Set while the process was started WITHOUT a message for Remote Control: the user-message count when that start finished (null while it is under way). */
  remoteStart?: { baseline: number | null };
  /** Starts still checking before they register themselves: the entry is not dropped as idle meanwhile. */
  holds?: number;
  /** Sends that wait for the process (joined to a start, not yet in the session's items): the user is using the chat. */
  pendingSends?: number;
}

export const isLiveEntry = (e: Entry): boolean => e.starting !== null || (e.proc !== null && !e.proc.hasExited);

/** The driver a session of the task gets; a Codextender task never launches, so Claude's carries its refusal. */
const driverOf = (task: ReturnType<ChatDeps["getTask"]>, ports?: Parameters<typeof driverFor>[1]) =>
  driverFor(task && !isCodextender(task) ? task : undefined, ports);

/** An idle entry made for another client than the task has now (its runtime was edited): it must never start. */
export const staleClient = (e: Entry | undefined, task: ReturnType<ChatDeps["getTask"]>): e is Entry =>
  e !== undefined && task !== undefined && !isLiveEntry(e) && !e.holds && e.session.driver.client !== driverOf(task).client;

/**
 * A new entry. Its session is bound to the task's session id (unit 3b, E-7) and starts with the command list
 * the folder's last chat learned (E-6); a list Claude gives this session is remembered for the folder.
 */
export function newEntry(deps: Pick<ChatDeps, "getTask" | "now" | "spawn" | "env" | "turnState"> & HistoryDeps, memory: CommandMemory, taskId: string, endedHint: () => ChatItem | null = () => null, kept: KeptMessages = new Map(), lastOwn?: OwnFingerprint): Entry {
  const task = deps.getTask(taskId);
  // A Codextender task still gets a session, which carries the `codex_task` refusal to its sockets; it never launches (chat-checks.ts).
  const session = new ChatSession(taskId, deps.now, driverOf(task, deps));
  bindPictureSink(session, deps); // live results: copy the pictures and patch the item
  if (task) {
    session.boundSessionId = conversationIdOf(session.driver, task) ?? null;
    const key = commandKey(task);
    const known = session.driver.capabilities.slashCommands ? memory.recall(key) : undefined; // a folder's commands are Claude's
    if (known) session.cmds.set(known, false);
    session.cmds.onLearned = (set) => memory.remember(key, set);
    session.cmds.recall = () => memory.recall(key);
  }
  if (session.driver.client === "codex") session.onTurn = (running) => { if (entry.reports) deps.turnState?.(taskId, running); };
  session.msgs.takeBack.adopt(kept); // before the first seed: a kept message is shown with what can be handed back
  const tail = (): ChatItem[] => [...Array.from(kept.values(), (k) => structuredClone(k.item)), ...[endedHint() ?? []].flat()];
  // The file is read once per session when its entry is made (E-7); a loaded session is never read again (E-8), except a grown cut off one (chat-history-retry.ts).
  let entry: Entry;
  const history = session.driver.history({ deps, session, sessionId: task && conversationIdOf(session.driver, task), spawned: () => entry.proc !== null || entry.starting !== null, tail, lastOwn, ownPid: () => entry.proc?.pid, hasChild: () => entry.proc !== null });
  entry = { taskId, session, proc: null, starting: null, discardOnExit: false, lastActivity: deps.now(), cancelled: false, kills: 0, killNoticed: false, onDiscard: new Set(), freshSpawn: false, history };
  history.start();
  return entry;
}

/**
 * A frame for a chat that is gone. A take back still gets its one answer (T-10) and no error: null.
 */
export function staleRefusal(frame: ChatClientFrame | null, reply?: TakeBackReply): ChatRefusal | null {
  if (frame?.type !== "take_back" || !reply) return new ChatRefusal("session_ended", "this chat was closed; reconnect");
  reply({ type: "take_back", id: frame.id, result: "unavailable" });
  return null;
}

/** The one write path to a chat's child; a gone child ends the session as `process_ended` and the refusal goes on. */
export function writeLine(e: Entry, line: string): void {
  if (!e.proc) throw new ChatRefusal("process_ended");
  try {
    e.proc.write(line);
  } catch (err) {
    e.session.end("process_ended", `The ${e.session.driver.client === "codex" ? "Codex" : "Claude"} process is gone.`);
    throw err;
  }
}
