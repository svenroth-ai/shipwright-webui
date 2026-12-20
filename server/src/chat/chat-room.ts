/*
 * chat-room.ts - the limit on chats running at once (FR-01.86, unit 4c): which resting chat ends to make room
 * for a start, or that none can. Pure and synchronous, structural types only (like chat-reaper.ts), so the
 * manager's Entry satisfies them and the count, the pick and the registration of a start are ONE step (E-1).
 */
import type { ChatSession } from "./chat-session.js";
import { ChatRefusal } from "./chat-types.js";

export interface RoomEntry {
  taskId: string;
  session: Pick<ChatSession, "meta" | "hasPending" | "hasUnconfirmedSend" | "isEnded" | "listenerCount">;
  proc: { hasExited: boolean } | null;
  starting: unknown;
  discardOnExit: boolean;
  lastActivity: number;
}

export type RoomVerdict = { kind: "enough" } | { kind: "end"; taskId: string } | { kind: "full"; working: number };

/** A turn runs (or is starting), a request is open or a sent message is unconfirmed: the one definition of "answer open" (view switch and room). */
export function answerOpenIn(session: RoomEntry["session"]): boolean {
  const status = session.meta().status;
  return status === "running" || status === "starting" || session.hasPending() || session.hasUnconfirmedSend(); // a sent, not yet acknowledged message is a turn about to start (R-19b)
}

/** A chat that holds a place: starting or with a live process, and not being ended (E-2). */
const counts = (e: RoomEntry): boolean => (e.starting !== null || (e.proc !== null && !e.proc.hasExited)) && !e.discardOnExit && !e.session.isEnded;

/** A counted chat with a live process and nothing in flight: the only kind that may be ended to make room. */
export const isResting = (e: RoomEntry): boolean => e.starting === null && e.proc !== null && !e.proc.hasExited && !answerOpenIn(e.session);

/** The chat to end so that `self` may start: `enough` when a place is free, `end` with a resting chat, else `full` with the count of working chats. */
export function pickToMakeRoom(entries: Iterable<RoomEntry>, self: string, limit: number): RoomVerdict {
  const others = Array.from(entries).filter((e) => e.taskId !== self && counts(e)); // E-3: the starting task's own entry is never counted or picked
  if (others.length < limit) return { kind: "enough" };
  const rest = others.filter(isResting);
  if (rest.length === 0) return { kind: "full", working: others.length };
  const pool = rest.some((e) => e.session.listenerCount === 0) ? rest.filter((e) => e.session.listenerCount === 0) : rest;
  const oldest = pool.reduce((a, b) => (b.lastActivity < a.lastActivity ? b : a));
  return { kind: "end", taskId: oldest.taskId };
}

/** Ends one resting chat through `end` when the limit is reached; throws `too_many_chats` when every chat works. Never async: the caller registers its start right after. */
export function makeRoom(entries: Iterable<RoomEntry>, self: string, limit: number, end: (taskId: string) => void): void {
  const verdict = pickToMakeRoom(entries, self, limit);
  if (verdict.kind === "end") end(verdict.taskId);
  else if (verdict.kind === "full") {
    const n = verdict.working;
    throw new ChatRefusal("too_many_chats", `${n} ${n === 1 ? "chat is" : "chats are"} working and the limit is ${limit}. Wait for one to finish or stop one, then try again.`);
  }
}
