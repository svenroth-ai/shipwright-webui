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

import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { isSwProject } from "../core/sw-board.js";
import type { SwChangeDetail, SwChangeReader } from "../core/sw-change-reader.js";
import { sendSwMessage } from "../core/sw-message.js";
import { SW_TURN_SETTING } from "../core/sw-turn-grants.js";
import type { SwTurnEntry } from "../core/sw-turns.js";
import type { ChatSession } from "./chat-session.js";
import { SW_MESSAGE_ID } from "./chat-sw-id.js";
import { ChatRefusal, type ChatClientFrame } from "./chat-types.js";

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

interface Waiting { id: string; text: string; /** Entries turn-output already held when this was sent. */ before: Set<string> }
interface Room { session: ChatSession; waiting: Waiting[]; reported: Set<string> }

const rooms = new Map<string, Room>();

const roomOf = (taskId: string, session: ChatSession): Room => {
  let room = rooms.get(taskId);
  if (!room) rooms.set(taskId, (room = { session, waiting: [], reported: new Set() }));
  if (room.session !== session) Object.assign(room, { session, waiting: [] });
  return room;
};

const keyOf = (e: SwTurnEntry): string => `${e.number}:${e.text ?? ""}`;

/** The text `sw` is given: as the chat writes a message, the stored pictures' paths after it (chat-user-messages.ts). */
export const messageText = (text: string, images: string[]): string =>
  [text, images.map((p) => `[Attached image: ${p}]`).join("\n")].filter(Boolean).join("\n\n");

export type SwSend = (projectId: string, changeId: string, text: string) => Promise<void>;

export function createSwSend(getProjectById: (id: string) => Project | undefined, send = sendSwMessage): SwSend {
  return async (projectId, changeId, text) => {
    const project = getProjectById(projectId);
    if (!project?.path || !isSwProject(project)) throw new Error("No Shipwright 2.0 project with this id.");
    await send(project.path, changeId, text);
  };
}

/** `handleSwSend` as the manager answers a frame: the refusal, or null. */
export const swSendRefusal = (...args: Parameters<typeof handleSwSend>): Promise<ChatRefusal | null> =>
  handleSwSend(...args).then(() => null, (err: unknown) => {
    if (err instanceof ChatRefusal) return err;
    throw err;
  });

/** A `send` frame of a 2.0 chat: handed to `sw message`, then shown as waiting. `sw`'s refusal is the chat's. */
export async function handleSwSend(
  taskId: string,
  session: ChatSession,
  frame: Extract<ChatClientFrame, { type: "send" }>,
  deps: { send: SwSend; imageOk: (path: string) => boolean },
): Promise<void> {
  const images = frame.images ?? [];
  const typed = frame.text.trim();
  if (typed === "" && images.length === 0) throw new ChatRefusal("invalid_frame", "an empty message");
  if (!images.every(deps.imageOk)) throw new ChatRefusal("image_not_allowed");
  if (frame.clientId && session.hasAccepted(frame.clientId)) return;
  const room = roomOf(taskId, session);
  const text = messageText(typed, images);
  const before = new Set(room.reported);
  const [, projectId, changeId] = ID.exec(taskId)!;
  try {
    await deps.send(projectId!, changeId!, text);
  } catch (err) {
    throw new ChatRefusal("sw_refused", err instanceof Error ? err.message : String(err));
  }
  if (frame.clientId) session.msgs.accepted.add(frame.clientId);
  const id = `${SW_MESSAGE_ID}${randomUUID()}`;
  const names = images.map((p) => p.split(/[\\/]/).at(-1)!);
  session.add({ kind: "user", id, text: typed, ts: Date.now(), queued: true, ...(names.length ? { images: names } : {}), ...(frame.clientId ? { clientId: frame.clientId } : {}) });
  room.waiting.push({ id, text, before });
}

/** What turn-output holds now: a waiting message it reports as handed to a turn is marked delivered. */
export function markSwDelivered(taskId: string, entries: SwTurnEntry[]): void {
  const mine = entries.filter((e) => e.kind === "operator_message");
  const room = rooms.get(taskId);
  if (!room) return;
  for (const entry of mine) {
    const key = keyOf(entry);
    if (room.reported.has(key)) continue;
    const at = room.waiting.findIndex((w) => w.text === entry.text && !w.before.has(key));
    if (at >= 0) room.session.patch(room.waiting.splice(at, 1)[0]!.id, { queued: false });
  }
  for (const entry of mine) room.reported.add(keyOf(entry));
}

/** The page polls before anything is sent, so what was reported earlier is known then. */
export function noteSwReported(taskId: string, session: ChatSession | undefined, entries: SwTurnEntry[]): void {
  if (session) roomOf(taskId, session);
  markSwDelivered(taskId, entries);
}
