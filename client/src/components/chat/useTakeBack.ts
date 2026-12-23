/*
 * useTakeBack - the page's side of taking a waiting message back (FR-01.86, T-3, T-9, T-12, T-13): it asks, keeps the
 * quiet note under a bubble, and puts a handed-back message into the field - only while no send is in flight, waiting
 * or unconfirmed, so a hand-back never becomes part of another send - then tells the server it has it. A message's text
 * goes into the field once. A hand-back not yet put there is dropped with the connection: the server has released it
 * and the message stays "Not sent".
 */
import { createContext, useCallback, useEffect, useRef, useState } from "react";

import type { ChatHandback, ChatItem } from "../../types/chatWire";
import type { useChatDraft } from "./useChatDraft";
import type { ChatSocket } from "./useChatSocket";
import { useMediaQuery } from "./useMediaQuery";

type Note = "already_started" | "unavailable";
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
        else handbacks.current.set(reply.id, reply.handback);
        setArrived((n) => n + 1);
      } else if (reply.result === "already_started" || reply.result === "unavailable") {
        const item = state.items.find((i) => i.id === reply.id);
        const note: NoteState = { result: reply.result, waiting: item?.kind === "user" && item.queued === true, turns: state.turnsEnded };
        setNotes((all) => ({ ...all, [reply.id]: note }));
      }
    }
  }, [state.takeBacks, state.items, state.turnsEnded, coarse]);

  useEffect(() => {
    if (blocked || handbacks.current.size === 0) return;
    const all = Array.from(handbacks.current);
    handbacks.current.clear();
    const text = all.map(([, h]) => h.text).filter((t) => t !== "").join("\n\n"); // in the order they were handed back
    const left = draft.restore(text, all.flatMap(([, h]) => h.images)) + all.reduce((n, [, h]) => n + h.missingImages, 0);
    setImagesNote(left > 0 ? imagesText(left) : null);
    for (const [id] of all) { acks.current.add(id); applied.current.add(id); }
    if (!coarse) setFocusKey((k) => k + 1); // never raise a touch keyboard by itself
    setArrived((n) => n + 1);
  }, [arrived, blocked, draft, coarse]);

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
    if (!note || item.takenBack !== undefined) return null;
    const shown = note.waiting ? item.queued === true : note.turns === state.turnsEnded;
    return shown ? note.result : null;
  };

  const api: TakeBackApi = { ready, unavailable: state.meta?.takeBackUnavailable === true, noteFor, ask, asking: (id) => asked.has(id) };
  return { api, focusKey, imagesNote, dismissImagesNote: () => setImagesNote(null) };
}
