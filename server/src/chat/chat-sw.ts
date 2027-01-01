/*
 * chat-sw.ts — the chat of a Shipwright 2.0 change (FR-01.86). It is the chat engine's session of the change: the
 * transcript of the author's session and the live lines of the steps its loop runs (chat-manager-step.ts). The loop
 * is the only writer of that session, so no chat child is ever started here (chat-checks.ts), and what the operator
 * sends goes to `sw message`.
 *
 * What waits is the core's to say: `waiting_messages` of the status (core/sw-waiting.ts), which the chat frame
 * carries. The bubble added here bridges the moment until the frame lists it. A message given while no run works
 * starts the change's loop.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";

import { centralDataDir } from "../core/project-data-dir.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { isSwProject } from "../core/sw-board.js";
import type { SwChangeDetail, SwChangeReader } from "../core/sw-change-reader.js";
import { sendSwMessage, SwMessageUnknown } from "../core/sw-message.js";
import { SW_TURN_SETTING } from "../core/sw-turn-grants.js";
import type { SwTurnEntry } from "../core/sw-turns.js";
import { swWaitingMessages, type SwWaitingMessage } from "../core/sw-waiting.js";
import type { ChatSession } from "./chat-session.js";
import { SW_MESSAGE_ID } from "./chat-sw-id.js";
import { ChatRefusal, type ChatClientFrame, type ChatItem } from "./chat-types.js";

export const SW_LOOP_ONLY = "The loop of this Shipwright 2.0 change is the only writer of its session; the chat starts no client for it.";

const ID = /^sw:([^:]+):([A-Za-z0-9][A-Za-z0-9._-]*)$/;
export const isSwChatId = (taskId: string): boolean => ID.test(taskId);

type Project = Parameters<typeof isSwProject>[0] & { id: string; path?: string };

/** The live chat exists for a change `sw` names a Claude session and a working copy for, while the runner is on. */
export function swChatLive(change: SwChangeDetail | null, env: NodeJS.ProcessEnv = process.env): change is SwChangeDetail & { session_id: string; worktree: string } {
  return env[SW_TURN_SETTING] === "1" && change?.client === "claude" && Boolean(change.session_id) && Boolean(change.worktree);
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
interface Room {
  waiting: Map<string, { itemId: string; session: ChatSession }>;
  sent: Map<string, Sent>;
  /** Sends under way, and how many ever began: a cut-off one claims nothing where another ran beside it. */
  active: number;
  begun: number;
}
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
  const room = rooms.get(taskId) ?? { waiting: new Map(), sent: new Map(), active: 0, begun: 0 };
  rooms.delete(taskId); // the newest last
  rooms.set(taskId, room);
  trim(rooms, ROOMS_KEPT, (other) => other === room || other.active > 0 || [...other.sent.values()].some((s) => !s.done));
  return room;
};

/** How many changes and, of one, how many sends and waiting messages are held (the bounds' test). */
export const swRoomSizes = (taskId: string): { changes: number; sent: number; waiting: number } =>
  ({ changes: rooms.size, sent: rooms.get(taskId)?.sent.size ?? 0, waiting: rooms.get(taskId)?.waiting.size ?? 0 });

/** The text `sw` is given: as the chat writes a message, the stored pictures' paths after it (chat-user-messages.ts). */
export const messageText = (text: string, images: string[]): string =>
  [text, images.map((p) => `[Attached image: ${p}]`).join("\n")].filter(Boolean).join("\n\n");

export interface SwSend {
  /** Resolves with the message's identifier, null where `sw` names none. */
  send(projectId: string, changeId: string, text: string): Promise<string | null>;
  /** The core's waiting messages, read now. */
  waiting?(projectId: string, changeId: string): Promise<SwWaitingMessage[]>;
  /** Starts the change's loop where no run works on it. */
  wake?(projectId: string, changeId: string): Promise<void>;
}

/** The one way a change goes on (external/sw-start/continue-change.ts). */
export interface SwFollow {
  readChange(projectPath: string, changeId: string): Promise<SwChangeDetail>;
  wake(project: { id: string; path: string }, changeId: string): Promise<void>;
}

export function createSwSend(getProjectById: (id: string) => Project | undefined, send = sendSwMessage, follow?: SwFollow): SwSend {
  const found = (projectId: string): Project & { path: string } => {
    const project = getProjectById(projectId);
    if (!project?.path || !isSwProject(project)) throw new Error("No Shipwright 2.0 project with this id.");
    return project as Project & { path: string };
  };
  return {
    send: async (projectId, changeId, text) => send(found(projectId).path, changeId, text),
    ...(follow ? {
      waiting: async (projectId: string, changeId: string) =>
        swWaitingMessages((await follow.readChange(found(projectId).path, changeId)).waiting_messages) ?? [],
      wake: async (projectId: string, changeId: string) => follow.wake(found(projectId), changeId),
    } : {}),
  };
}

/** When a send began, and whether it was the only one of its change for all of its time. */
interface Begun { at: number; alone(): boolean }

/**
 * A send that was cut off: the one waiting message the core recorded since it began, under no identifier held here, is
 * it. Identifiers and times only, never the words. None, several, or another send beside it: not known. To be deleted
 * once `sw message` takes a key of the caller.
 */
async function recordedSince(taskId: string, send: Begun, sw: SwSend): Promise<string | null> {
  const [, projectId, changeId] = ID.exec(taskId)!;
  try {
    if (!send.alone()) return null;
    const held = roomOf(taskId).waiting;
    const listed = (await sw.waiting?.(projectId!, changeId!)) ?? [];
    const fresh = listed.filter((m) => m.time !== undefined && m.time >= send.at && !held.has(m.messageId));
    return send.alone() && fresh.length === 1 ? fresh[0]!.messageId : null;
  } catch {
    return null;
  }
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

export const SW_STOP_RUN = 'This step runs on its own. Use "Stop run" at the top of the page to stop it.';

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
  const alone = room.active === 0;
  room.active += 1;
  const mine = ++room.begun;
  const begun: Begun = { at: Date.now(), alone: () => alone && room.begun === mine };
  sent.run = deliver(taskId, session, sent, frame.clientId, typed, images, deps.send, begun);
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
    room.active -= 1;
  }
}

async function deliver(taskId: string, session: ChatSession, sent: Sent, clientId: string | undefined, typed: string, images: string[], sw: SwSend, begun: Begun): Promise<void> {
  const [, projectId, changeId] = ID.exec(taskId)!;
  let messageId: string | null = null;
  let unknown: string | null = null;
  try {
    messageId = await sw.send(projectId!, changeId!, messageText(typed, images));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    // Cut off: it may be recorded, so it is shown as given and never handed over again.
    if (!(err instanceof SwMessageUnknown)) throw new ChatRefusal("sw_refused", reason);
    messageId = await recordedSince(taskId, begun, sw);
    if (!messageId) unknown = reason;
  }
  const names = images.map((p) => p.split(/[\\/]/).at(-1)!);
  // Without an identifier nothing could say that it was delivered: it shows no waiting mark.
  const id = `${SW_MESSAGE_ID}${messageId ?? `unnamed-${randomUUID()}`}`;
  sent.item = { kind: "user", id, text: typed, ts: Date.now(), queued: messageId !== null, ...(names.length ? { images: names } : {}), ...(clientId ? { clientId } : {}) };
  if (clientId) session.msgs.accepted.add(clientId);
  if (messageId) {
    const { waiting } = roomOf(taskId);
    waiting.set(messageId, { itemId: id, session });
    trim(waiting, SENT_KEPT);
  }
  session.add(sent.item);
  if (unknown) session.addNotice(unknown, "warn");
  // Not awaited: the message is given whether or not a loop starts.
  else void sw.wake?.(projectId!, changeId!).catch((err: unknown) =>
    session.addNotice(`Your message is waiting: the run of this change could not be started. ${err instanceof Error ? err.message : String(err)}`, "warn"));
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
