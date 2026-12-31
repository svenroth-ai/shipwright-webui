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
  /** An unattended Shipwright step (chat-manager-step.ts). */
  step?: unknown;
}

export type RoomVerdict = { kind: "enough" } | { kind: "end"; taskId: string } | { kind: "full"; working: number };

/** A turn runs (or is starting), a request is open or a sent message is unconfirmed: the one definition of "answer open" (view switch and room). */
export function answerOpenIn(session: RoomEntry["session"]): boolean {
  const status = session.meta().status;
  return status === "running" || status === "starting" || session.hasPending() || session.hasUnconfirmedSend(); // a sent, not yet acknowledged message is a turn about to start (R-19b)
}

/**
 * A chat that holds a place and is not being ended (E-2): a registered start counts whatever the session status is (an ended chat that
 * restarts is `ended` until its start has awaited), a live process counts while its session is not ended.
 */
// An unattended step is exempt on purpose: it never refuses or displaces a chat of the user; its number is bounded by the loops.
const counts = (e: RoomEntry): boolean => !e.step && !e.discardOnExit && (e.starting !== null || (e.proc !== null && !e.proc.hasExited && !e.session.isEnded));

/** THE predicate for "holds a place and rests": counted, a live process, nothing in flight. Used by the pick and by the sweep's check and re-check. */
export const isResting = (e: RoomEntry): boolean => counts(e) && e.starting === null && !answerOpenIn(e.session);

/** The chat to end so that `self` may start: `enough` when a place is free, `end` with a resting chat, else `full` with the count of working chats. */
export function pickToMakeRoom(entries: Iterable<RoomEntry>, self: string, limit: number, remoteOn: (taskId: string) => boolean = () => false): RoomVerdict {
  const others = Array.from(entries).filter((e) => e.taskId !== self && counts(e)); // E-3: the starting task's own entry is never counted or picked
  if (others.length < limit) return { kind: "enough" };
  const rest = others.filter(isResting);
  if (rest.length === 0) return { kind: "full", working: others.length };
  const local = rest.filter((e) => !remoteOn(e.taskId)); // a chat reachable from the phone is ended only when no other rests (E-1)
  const candidates = local.length > 0 ? local : rest;
  const closed = candidates.filter((e) => e.session.listenerCount === 0);
  const pool = closed.length > 0 ? closed : candidates;
  const oldest = pool.reduce((a, b) => (b.lastActivity < a.lastActivity ? b : a));
  return { kind: "end", taskId: oldest.taskId };
}

/** For a start that must never end another chat: throws `too_many_chats` unless a place is free. */
export function requireRoom(entries: Iterable<RoomEntry>, self: string, limit: number): void {
  const v = pickToMakeRoom(entries, self, limit);
  if (v.kind !== "enough") throw new ChatRefusal("too_many_chats", "no place is free for another chat");
}

/** Ends one resting chat through `end` when the limit is reached; throws `too_many_chats` when every chat works. Never async: the caller registers its start right after. */
export function makeRoom(entries: Iterable<RoomEntry>, self: string, limit: number, end: (taskId: string) => void, remoteOn?: (taskId: string) => boolean): void {
  const verdict = pickToMakeRoom(entries, self, limit, remoteOn);
  if (verdict.kind === "end") end(verdict.taskId);
  else if (verdict.kind === "full") {
    const n = verdict.working;
    throw new ChatRefusal("too_many_chats", `${n} ${n === 1 ? "chat is" : "chats are"} working and the limit is ${limit}. Wait for one to finish or stop one, then try again.`);
  }
}
