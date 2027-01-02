/*
 * chat-sw.ts — the chat of a Shipwright 2.0 change (FR-01.86). It is the chat engine's session of the change: the
 * transcript of the author's session and the live lines of the steps its loop runs (chat-manager-step.ts). The loop
 * is the only writer of that session, so no chat child is ever started here (chat-checks.ts), and what the operator
 * sends goes to `sw message`.
 *
 * What waits is the core's to say: `waiting_messages` of the status (core/sw-waiting.ts), which the chat frame
 * carries. The bubble added here bridges the moment until the frame lists it. A message given while no run works
 * starts the change's loop; one whose outcome stayed unknown does so once the status lists it (startSwLost).
 */
import { randomUUID } from "node:crypto";
import path from "node:path";

import { centralDataDir } from "../core/project-data-dir.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { isSwProject } from "../core/sw-board.js";
import type { SwChangeDetail, SwChangeReader } from "../core/sw-change-reader.js";
import { sendSwMessage, swMessageKey, SwMessageUnknown } from "../core/sw-message.js";
import { swTurnRunnerOn } from "../core/sw-turn-grants.js";
import type { SwTurnEntry } from "../core/sw-turns.js";
import { swWaitingMessages } from "../core/sw-waiting.js";
import type { ChatSession } from "./chat-session.js";
import { SW_MESSAGE_ID } from "./chat-sw-id.js";
import { ChatRefusal, type ChatClientFrame, type ChatItem } from "./chat-types.js";

export const SW_LOOP_ONLY = "The loop of this Shipwright 2.0 change is the only writer of its session; the chat starts no client for it.";

const ID = /^sw:([^:]+):([A-Za-z0-9][A-Za-z0-9._-]*)$/;
export const isSwChatId = (taskId: string): boolean => ID.test(taskId);

type Project = Parameters<typeof isSwProject>[0] & { id: string; path?: string };

/** The live chat exists for a change `sw` names a Claude session and a working copy for, while the runner is on. */
export function swChatLive(change: SwChangeDetail | null, env: NodeJS.ProcessEnv = process.env): change is SwChangeDetail & { session_id: string; worktree: string } {
  return swTurnRunnerOn(env) && change?.client === "claude" && Boolean(change.session_id) && Boolean(change.worktree);
}

/** An id of the change shape whose project is stored as 2.0, whether or not the change can be read just now. */
export function isSwChatOf2Project(taskId: string, getProjectById: (id: string) => Project | undefined): boolean {
  const match = ID.exec(taskId);
  const project = match ? getProjectById(match[1]!) : undefined;
  return Boolean(project && isSwProject(project));
}

/** What the chat engine knows a change as: its author's session in its working copy. Not a stored task. */
export function swChatTask(
  taskId: string,
  getProjectById: (id: string) => Project | undefined,
  changes: Pick<SwChangeReader, "read">,
  env: NodeJS.ProcessEnv = process.env,
): ExternalTask | undefined {
  const match = ID.exec(taskId);
  const project = match ? getProjectById(match[1]!) : undefined;
  if (!match || !project?.path || !isSwProject(project)) return undefined;
  const { change } = changes.read(project.path, match[2]!);
  if (!swChatLive(change, env)) return undefined;
  return {
    taskId, projectId: project.id, title: change.id, cwd: change.worktree, sessionUuid: change.session_id,
    pluginDirs: [], state: "idle", runtime: "claude",
  } as unknown as ExternalTask;
}

interface Sent { run: Promise<void>; done: boolean; item?: UserItem }
/** Per change, outside the chat session, which may go and come back while `sw` works. */
/** `start`: the loop still to be started, of a message whose outcome stayed unknown. */
interface Waiting { itemId: string; session: ChatSession; start?: (messageIds: string[]) => void }
interface Room { waiting: Map<string, Waiting>; sent: Map<string, Sent> }
type UserItem = Extract<ChatItem, { kind: "user" }>;

const SENT_KEPT = 200;
const ROOMS_KEPT = 50;
const rooms = new Map<string, Room>();

/** The oldest entries beyond the bound go; `keep` says which may not. */
function trim<V>(map: Map<string, V>, bound: number, keep: (value: V) => boolean = () => false): void {
  for (const [key, value] of map) {
    if (map.size <= bound) return;
    if (!keep(value)) map.delete(key);
  }
}

const roomOf = (taskId: string): Room => {
  const room = rooms.get(taskId) ?? { waiting: new Map(), sent: new Map() };
  rooms.delete(taskId); // the newest last
  rooms.set(taskId, room);
  trim(rooms, ROOMS_KEPT, (other) => other === room || [...other.sent.values()].some((s) => !s.done));
  return room;
};

/** How many changes and, of one, how many sends and waiting messages are held (the bounds' test). */
export const swRoomSizes = (taskId: string): { changes: number; sent: number; waiting: number } =>
  ({ changes: rooms.size, sent: rooms.get(taskId)?.sent.size ?? 0, waiting: rooms.get(taskId)?.waiting.size ?? 0 });

/** The text `sw` is given: as the chat writes a message, the stored pictures' paths after it (chat-user-messages.ts). */
export const messageText = (text: string, images: string[]): string =>
  [text, images.map((p) => `[Attached image: ${p}]`).join("\n")].filter(Boolean).join("\n\n");

export interface SwSend {
  /** Resolves with the message's identifier, null where `sw` names none. `key`: the identifier to give it under. */
  send(projectId: string, changeId: string, text: string, key?: string): Promise<string | null>;
  /** Starts the change's loop where no run works on it and, with `messageIds`, one of them still waits. */
  wake?(projectId: string, changeId: string, messageIds?: string[]): Promise<void>;
}

/** The one way a change goes on (external/sw-start/continue-change.ts). */
export interface SwFollow {
  wake(project: { id: string; path: string }, changeId: string, messageIds?: string[]): Promise<void>;
}

export function createSwSend(getProjectById: (id: string) => Project | undefined, send = sendSwMessage, follow?: SwFollow): SwSend {
  const found = (projectId: string): Project & { path: string } => {
    const project = getProjectById(projectId);
    if (!project?.path || !isSwProject(project)) throw new Error("No Shipwright 2.0 project with this id.");
    return project as Project & { path: string };
  };
  return {
    send: async (projectId, changeId, text, key) => {
      const { path: folder } = found(projectId);
      return key ? send(folder, changeId, text, undefined, key) : send(folder, changeId, text);
    },
    ...(follow ? {
      wake: async (projectId: string, changeId: string, messageIds?: string[]) => follow.wake(found(projectId), changeId, messageIds),
    } : {}),
  };
}

/** Under the server's data folder whatever the project's sharing says: the working copy must stay clean for `sw`. */
export function swPastesDir(taskId: string, getProjectById: (id: string) => Project | undefined): string | undefined {
  const root = swDataRoot(taskId, getProjectById);
  return root ? path.join(root, "pastes") : undefined;
}

/** The central data folder of a change's project, a shared project's too; undefined for any other chat. */
export function swDataRoot(taskId: string, getProjectById: (id: string) => Project | undefined): string | undefined {
  const match = ID.exec(taskId);
  const project = match ? getProjectById(match[1]!) : undefined;
  return project?.path ? centralDataDir(project as Project & { path: string }) : undefined;
}

/** Where the upload route stores a chat's pictures: central for a change, else as `others` says. */
export function pasteRootOf<T extends { taskId?: string }>(getProjectById: (id: string) => Project | undefined, others: (task: T) => string | null): (task: T) => string | null {
  return (task) => (task.taskId ? swDataRoot(task.taskId, getProjectById) : undefined) ?? others(task);
}

/** Status kinds a 2.0 step's chat does not mention, by name; any other unknown one is warned about as in 1.0. */
const SW_SILENT_SYSTEM_SUBTYPES = ["permission_denied"]; // the denial also arrives as the tool's failed result
export const isSwSilentStatus = (reason: string): boolean => SW_SILENT_SYSTEM_SUBTYPES.some((s) => reason === `unknown system subtype ${s}`);

export const SW_STOP_RUN = 'This step runs on its own. Use "Stop run after this step" at the top of the page to stop it.';

/** `handleSwSend` as the manager answers a frame: the refusal, or null. */
export const swSendRefusal = (...args: Parameters<typeof handleSwSend>): Promise<ChatRefusal | null> =>
  handleSwSend(...args).then(() => null, (err: unknown) => {
    if (err instanceof ChatRefusal) return err;
    throw err;
  });

/**
 * A `send` frame of a 2.0 chat: handed to `sw message`, then shown as waiting. `sw`'s refusal is the chat's.
 * One client id reaches `sw` once: a second frame with it (a dropped socket) joins the first call.
 */
export async function handleSwSend(
  taskId: string,
  session: ChatSession,
  frame: Extract<ChatClientFrame, { type: "send" }>,
  deps: { send: SwSend; imageOk: (path: string) => boolean },
): Promise<void> {
  const images = frame.images ?? [];
  const typed = frame.text.trim();
  if (typed === "" && images.length === 0) throw new ChatRefusal("invalid_frame", "an empty message");
  const room = roomOf(taskId);
  const prior = frame.clientId ? room.sent.get(frame.clientId) : undefined;
  if (prior) {
    await prior.run;
    if (prior.item && !session.getItem(prior.item.id)) session.add(prior.item);
    return;
  }
  if (!images.every(deps.imageOk)) throw new ChatRefusal("image_not_allowed");
  const sent: Sent = { run: Promise.resolve(), done: false };
  sent.run = deliver(taskId, session, sent, frame.clientId, typed, images, deps.send);
  if (frame.clientId) {
    room.sent.set(frame.clientId, sent);
    trim(room.sent, SENT_KEPT, (s) => !s.done);
  }
  try {
    await sent.run;
  } catch (err) {
    if (frame.clientId) room.sent.delete(frame.clientId); // refused: nothing was recorded
    throw err;
  } finally {
    sent.done = true;
  }
}

async function deliver(taskId: string, session: ChatSession, sent: Sent, clientId: string | undefined, typed: string, images: string[], sw: SwSend): Promise<void> {
  const [, projectId, changeId] = ID.exec(taskId)!;
  let messageId: string | null = null;
  let unknown: string | null = null;
  try {
    const text = messageText(typed, images);
    messageId = await (clientId ? sw.send(projectId!, changeId!, text, swMessageKey(taskId, clientId)) : sw.send(projectId!, changeId!, text));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    // Cut off, its repeats too: it may be recorded, so it is shown under its identifier and never handed over again.
    if (!(err instanceof SwMessageUnknown)) throw new ChatRefusal("sw_refused", reason);
    messageId = err.messageId ?? null;
    unknown = reason;
  }
  const names = images.map((p) => p.split(/[\\/]/).at(-1)!);
  // No waiting mark without an identifier, nor while not known: a status read that lists the identifier marks it.
  const id = `${SW_MESSAGE_ID}${messageId ?? `unnamed-${randomUUID()}`}`;
  sent.item = { kind: "user", id, text: typed, ts: Date.now(), queued: messageId !== null && unknown === null, ...(names.length ? { images: names } : {}), ...(clientId ? { clientId } : {}) };
  if (clientId) session.msgs.accepted.add(clientId);
  // Not awaited: the message is given whether or not a loop starts.
  const start = (messageIds?: string[]): void => void sw.wake?.(projectId!, changeId!, messageIds).catch((err: unknown) =>
    session.addNotice(`Your message is waiting: the run of this change could not be started. ${err instanceof Error ? err.message : String(err)}`, "warn"));
  if (messageId) {
    const { waiting } = roomOf(taskId);
    waiting.set(messageId, { itemId: id, session, ...(unknown ? { start } : {}) });
    trim(waiting, SENT_KEPT);
  }
  session.add(sent.item);
  if (unknown) session.addNotice(unknown, "warn");
  else start(messageId ? [messageId] : undefined);
}

/** A status read: where it lists a message of unknown outcome and no run works on the change, its loop starts, once. */
export function startSwLost(taskId: string, change: { run_active?: boolean | null; waiting_messages?: unknown }): void {
  const waiting = rooms.get(taskId)?.waiting;
  if (!waiting?.size || change.run_active !== false) return;
  let start: Waiting["start"];
  const listed: string[] = [];
  for (const { messageId } of swWaitingMessages(change.waiting_messages) ?? []) {
    const found = waiting.get(messageId);
    if (!found?.start) continue;
    start = found.start;
    delete found.start;
    listed.push(messageId);
  }
  start?.(listed); // one loop, however many it takes up
}

/** What turn-output holds now: a waiting message whose identifier it names is delivered. */
export function markSwDelivered(taskId: string, entries: SwTurnEntry[]): void {
  const waiting = rooms.get(taskId)?.waiting;
  if (!waiting?.size) return;
  for (const { messageId } of entries) {
    const found = messageId ? waiting.get(messageId) : undefined;
    if (!found) continue;
    waiting.delete(messageId!);
    found.session.patch(found.itemId, { queued: false });
  }
}
