/*
 * useTakeBack - the page's side of taking a waiting message back (FR-01.86, T-3, T-9, T-12, T-13): it asks, keeps the
 * quiet note under a bubble, and puts a handed-back message into the field - only while no send is in flight, waiting
 * or unconfirmed, so a hand-back never becomes part of another send - then tells the server it has it. A message's text
 * goes into the field once. A hand-back not yet put there is dropped with the connection: the server has released it
 * and the message stays "Not sent". So is one whose message is removed while it waits for the field.
 */
import { createContext, useCallback, useEffect, useRef, useState } from "react";

import type { ChatHandback, ChatItem } from "../../types/chatWire";
import type { useChatDraft } from "./useChatDraft";
import type { ChatSocket } from "./useChatSocket";
import { useMediaQuery } from "./useMediaQuery";

/** `busy`: only for a "Not sent" message, whose hand-back is reserved. */
type Note = "already_started" | "unavailable" | "busy";
/** `waiting`: the bubble still waited when the note came (it goes when that ends); else it stays until that turn is over. */
interface NoteState { result: Note; waiting: boolean; turns: number }

export interface TakeBackApi {
  /** The socket is open and its snapshot is in. */
  ready: boolean;
  /** Claude Code cannot take messages back. */
  unavailable: boolean;
  noteFor: (item: Extract<ChatItem, { kind: "user" }>) => Note | null;
  /** Asked and not answered yet: the actions are off. */
  asking: (id: string) => boolean;
  /** `keyboard`: the action was chosen with the keyboard. */
  ask: (id: string, action: "edit" | "remove", keyboard: boolean) => void;
}

export const TakeBackContext = createContext<TakeBackApi | null>(null);

const imagesText = (n: number): string => (n === 1 ? "1 image was left out." : `${n} images were left out.`);

interface Args {
  taskId: string;
  sock: ChatSocket;
  draft: ReturnType<typeof useChatDraft>;
  /** A send is pending, unconfirmed or armed. */
  blocked: boolean;
}

export function useTakeBack({ taskId, sock, draft, blocked }: Args) {
  const { state } = sock;
  const ready = sock.connection === "open" && state.ready;
  const coarse = useMediaQuery("(pointer: coarse)");
  const [notes, setNotes] = useState<Record<string, NoteState>>({});
  const [imagesNote, setImagesNote] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [arrived, setArrived] = useState(0);
  const handled = useRef(0);
  const handbacks = useRef(new Map<string, ChatHandback>());
  const acks = useRef(new Set<string>());
  const applied = useRef(new Set<string>());
  /** Removes chosen with the keyboard: their success moves the focus to the field (the bubble it was in is gone). */
  const byKeyboard = useRef(new Set<string>());
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    handbacks.current.clear();
    acks.current.clear();
    applied.current.clear();
    byKeyboard.current.clear();
    setAsked(new Set());
    setNotes({});
    setImagesNote(null);
  }, [taskId]);

  useEffect(() => {
    if (ready) return;
    handbacks.current.clear();
    byKeyboard.current.clear();
    setAsked(new Set());
  }, [ready]);

  useEffect(() => {
    for (const reply of state.takeBacks) {
      if (reply.nonce <= handled.current) continue;
      handled.current = reply.nonce;
      setAsked((all) => (all.has(reply.id) ? new Set(Array.from(all).filter((id) => id !== reply.id)) : all));
      if (byKeyboard.current.delete(reply.id) && reply.result === "taken" && !coarse) setFocusKey((k) => k + 1);
      if (reply.handback) {
        if (applied.current.has(reply.id)) acks.current.add(reply.id); // already in the field: only say so again
        else if (ready) handbacks.current.set(reply.id, reply.handback); // not ready: the socket is gone, the server has released it
        setArrived((n) => n + 1);
        continue;
      }
      if (reply.result === "taken") { handbacks.current.delete(reply.id); continue; } // removed: a held hand-back is not wanted any more
      if (reply.result === "already_started") handbacks.current.delete(reply.id); // it ran: a held text must not come back
      const item = state.items.find((i) => i.id === reply.id);
      if (reply.result === "busy" && !(item?.kind === "user" && item.takenBack === "kept")) continue;
      const note: NoteState = { result: reply.result, waiting: item?.kind === "user" && item.queued === true, turns: state.turnsEnded };
      setNotes((all) => ({ ...all, [reply.id]: note }));
    }
  }, [state.takeBacks, state.items, state.turnsEnded, coarse, ready]);

  useEffect(() => {
    if (handbacks.current.size === 0) return;
    for (const i of state.items) if (i.kind === "user" && i.takenBack === "hidden") handbacks.current.delete(i.id); // removed on another page
    if (blocked || handbacks.current.size === 0) return;
    const all = Array.from(handbacks.current);
    handbacks.current.clear();
    const text = all.map(([, h]) => h.text).filter((t) => t !== "").join("\n\n"); // in the order they were handed back
    const left = draft.restore(text, all.flatMap(([, h]) => h.images)) + all.reduce((n, [, h]) => n + h.missingImages, 0);
    setImagesNote(left > 0 ? imagesText(left) : null);
    for (const [id] of all) { acks.current.add(id); applied.current.add(id); }
    if (!coarse) setFocusKey((k) => k + 1); // never raise a touch keyboard by itself
    setArrived((n) => n + 1);
  }, [arrived, blocked, draft, coarse, state.items]);

  // The server is told once the socket can carry it; until then the message stays "Not sent" there.
  useEffect(() => {
    if (!ready) return;
    for (const id of Array.from(acks.current)) if (sock.send({ type: "take_back_done", id })) acks.current.delete(id);
  }, [ready, arrived, sock]);

  const ask = useCallback((id: string, action: "edit" | "remove", keyboard: boolean): void => {
    if (!sock.send({ type: "take_back", id, action })) return;
    setAsked((all) => new Set(all).add(id));
    if (keyboard && action === "remove") byKeyboard.current.add(id);
    setNotes((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
  }, [sock]);

  const noteFor = (item: Extract<ChatItem, { kind: "user" }>): Note | null => {
    const note = notes[item.id];
    if (!note || item.takenBack === "hidden" || (item.takenBack === "kept") !== (note.result === "busy")) return null;
    const shown = note.waiting ? item.queued === true : note.turns === state.turnsEnded;
    return shown ? note.result : null;
  };

  const api: TakeBackApi = { ready, unavailable: state.meta?.takeBackUnavailable === true, noteFor, ask, asking: (id) => asked.has(id) };
  return { api, focusKey, imagesNote, dismissImagesNote: () => setImagesNote(null) };
}
