/*
 * chat-sw.ts — the chat of a Shipwright 2.0 change (FR-01.86). It is the chat engine's session of the change: the
 * transcript of the author's session and the live lines of the steps its loop runs (chat-manager-step.ts). The loop
 * is the only writer of that session, so no chat child is ever started here (chat-checks.ts), and what the operator
 * sends goes to `sw message`.
 *
 * A sent message shows as a waiting bubble until turn-output reports it as handed to an author turn. Both are held
 * in memory only: `sw` does not list waiting messages yet, so the mark can be lost on reload.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";

import { centralDataDir } from "../core/project-data-dir.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { isSwProject } from "../core/sw-board.js";
import type { SwChangeDetail, SwChangeReader } from "../core/sw-change-reader.js";
import { sendSwMessage, SwMessageUnknown } from "../core/sw-message.js";
import { SW_TURN_SETTING } from "../core/sw-turn-grants.js";
import { readSwTurnsNow, type SwTurnEntry } from "../core/sw-turns.js";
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

interface Waiting { id: string; text: string; /** Entries turn-output already held when this was sent. */ before: Set<string>; delivered: boolean }
interface Sent { run: Promise<void>; item?: UserItem }
/** Kept per change, outside the chat session, which may go and come back while `sw` works. */
interface Room { session?: ChatSession; waiting: Waiting[]; reported: Set<string>; sent: Map<string, Sent> }
type UserItem = Extract<ChatItem, { kind: "user" }>;

const SENT_KEPT = 200;
const rooms = new Map<string, Room>();

const roomOf = (taskId: string): Room => {
  let room = rooms.get(taskId);
  if (!room) rooms.set(taskId, (room = { waiting: [], reported: new Set(), sent: new Map() }));
  return room;
};

const keyOf = (e: SwTurnEntry): string => `${e.number}:${e.text ?? ""}`;
const operatorKeys = (entries: SwTurnEntry[]): string[] => entries.filter((e) => e.kind === "operator_message").map(keyOf);

/** The text `sw` is given: as the chat writes a message, the stored pictures' paths after it (chat-user-messages.ts). */
export const messageText = (text: string, images: string[]): string =>
  [text, images.map((p) => `[Attached image: ${p}]`).join("\n")].filter(Boolean).join("\n\n");

export interface SwSend {
  send(projectId: string, changeId: string, text: string): Promise<void>;
  /** The operator messages turn-output holds now; empty when it cannot be read. */
  reported(projectId: string, changeId: string): Promise<string[]>;
}

export function createSwSend(getProjectById: (id: string) => Project | undefined, send = sendSwMessage, turns = readSwTurnsNow): SwSend {
  const pathOf = (projectId: string): string => {
    const project = getProjectById(projectId);
    if (!project?.path || !isSwProject(project)) throw new Error("No Shipwright 2.0 project with this id.");
    return project.path;
  };
  return {
    send: async (projectId, changeId, text) => void (await send(pathOf(projectId), changeId, text)),
    reported: async (projectId, changeId) => turns(pathOf(projectId), changeId).then(operatorKeys, () => []),
  };
}

/** Under the server's data folder whatever the project's sharing says: the working copy must stay clean for `sw`. */
export function swPastesDir(taskId: string, getProjectById: (id: string) => Project | undefined): string | undefined {
  const match = ID.exec(taskId);
  const project = match ? getProjectById(match[1]!) : undefined;
  return project?.path ? path.join(centralDataDir(project as Project & { path: string }), "pastes") : undefined;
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
  room.session = session;
  const prior = frame.clientId ? room.sent.get(frame.clientId) : undefined;
  if (prior) {
    await prior.run;
    if (prior.item && !room.session.getItem(prior.item.id)) room.session.add(prior.item);
    return;
  }
  if (!images.every(deps.imageOk)) throw new ChatRefusal("image_not_allowed");
  const sent = { run: Promise.resolve() } as Sent;
  sent.run = deliver(taskId, room, sent, frame.clientId, typed, images, deps.send);
  if (frame.clientId) {
    room.sent.set(frame.clientId, sent);
    if (room.sent.size > SENT_KEPT) room.sent.delete(room.sent.keys().next().value!);
  }
  try {
    await sent.run;
  } catch (err) {
    if (frame.clientId) room.sent.delete(frame.clientId); // refused: nothing was recorded
    throw err;
  }
}

async function deliver(taskId: string, room: Room, sent: Sent, clientId: string | undefined, typed: string, images: string[], sw: SwSend): Promise<void> {
  const [, projectId, changeId] = ID.exec(taskId)!;
  const text = messageText(typed, images);
  const id = `${SW_MESSAGE_ID}${randomUUID()}`;
  // Read before the send: an entry that stands there now is not this message, however it reads.
  const before = await sw.reported(projectId!, changeId!);
  const waiting: Waiting = { id, text, before: new Set([...room.reported, ...before]), delivered: false };
  room.waiting.push(waiting);
  let unknown: string | null = null;
  try {
    await sw.send(projectId!, changeId!, text);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    // Cut off: it may be recorded, so it is shown as given and never handed over again.
    if (err instanceof SwMessageUnknown) unknown = reason;
    else {
      room.waiting = room.waiting.filter((w) => w !== waiting);
      throw new ChatRefusal("sw_refused", reason);
    }
  }
  const names = images.map((p) => p.split(/[\\/]/).at(-1)!);
  sent.item = { kind: "user", id, text: typed, ts: Date.now(), queued: !waiting.delivered, ...(names.length ? { images: names } : {}), ...(clientId ? { clientId } : {}) };
  if (clientId) room.session!.msgs.accepted.add(clientId);
  room.session!.add(sent.item);
  if (unknown) room.session!.addNotice(unknown, "warn");
}

/** What turn-output holds now: a waiting message it reports as handed to a turn is marked delivered. */
export function markSwDelivered(taskId: string, entries: SwTurnEntry[]): void {
  const room = roomOf(taskId);
  for (const entry of entries) {
    if (entry.kind !== "operator_message") continue;
    const key = keyOf(entry);
    if (room.reported.has(key)) continue;
    room.reported.add(key);
    const at = room.waiting.findIndex((w) => w.text === entry.text && !w.before.has(key));
    if (at < 0) continue;
    const [found] = room.waiting.splice(at, 1);
    found!.delivered = true;
    room.session?.patch(found!.id, { queued: false });
  }
}
