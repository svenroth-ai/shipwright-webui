/*
 * chatReducer — folds the server's frames into what the chat screen shows (FR-01.86, AC-9, E-5).
 *
 * Pure. A snapshot ALWAYS replaces the state and resets the sequence baseline: sequence numbers
 * compare only within one socket (a reconnect starts a new socket, and a restarted session counts
 * from zero again). Item and status frames before the first snapshot of a socket are ignored, and
 * so are frames that are not newer than the baseline. `ready` is true only after the snapshot of
 * the CURRENT socket: the composer and the cards act only then.
 */
import type { ChatCommand, ChatErrorCode, ChatHandback, ChatTakeBackResult, ChatItem, ChatMeta, ChatServerFrame } from "../../types/chatWire";

/** `clientId` is set when the server refused a `send` (the id the page made for it). */
export interface ChatServerError { code: ChatErrorCode; message: string; nonce: number; clientId?: string }

/** The answer to a take back this page asked for, in the order it came. */
export interface ChatTakeBackReply { id: string; result: ChatTakeBackResult; handback?: ChatHandback; nonce: number }

const REPLIES_KEPT = 50;

export interface ChatState {
  /** The snapshot of the current socket was applied. */
  ready: boolean;
  meta: ChatMeta | null;
  items: ChatItem[];
  /** Where the conversation before the snapshot's items ends, and which file it is; null: nothing older. */
  olderBefore: number | null;
  olderToken: string | null;
  /** The slash commands on offer; every snapshot replaces them (an absent list is an empty one). */
  commands: ChatCommand[];
  /** Sequence baseline of the current socket (the last frame applied). */
  seq: number;
  /** Turns finished on this socket since its snapshot: lets the screen react to a `turn_end`. */
  turnsEnded: number;
  /** The server's clock minus this page's, taken when the meta last carried the server's clock (R-8); 0 until then. */
  clockSkew: number;
  lastError: ChatServerError | null;
  takeBacks: ChatTakeBackReply[];
}

export const INITIAL_CHAT_STATE: ChatState = { ready: false, meta: null, items: [], olderBefore: null, olderToken: null, commands: [], seq: 0, turnsEnded: 0, clockSkew: 0, lastError: null, takeBacks: [] };

/** A new socket was opened: what is shown stays until its snapshot arrives, but nothing may act on it. */
export function socketOpened(state: ChatState): ChatState {
  return { ...state, ready: false, seq: 0 };
}

/** The skew of a meta that carries the server's clock, else the last one known. */
function skewOf(meta: ChatMeta, prior: number): number {
  return typeof meta.serverNow === "number" ? meta.serverNow - Date.now() : prior;
}

function updateItem(items: ChatItem[], frame: Extract<ChatServerFrame, { type: "item_updated" }>): ChatItem[] {
  return items.map((i) => {
    if (i.id !== frame.id) return i;
    const next = { ...i, ...frame.patch } as ChatItem;
    if (frame.appendText !== undefined && (next.kind === "assistant_text" || next.kind === "thinking")) next.text += frame.appendText;
    if (next.kind === "user" && next.takenBack === "none") delete next.takenBack; // it did run after all (JSON drops an `undefined`)
    return next;
  });
}

export function applyFrame(state: ChatState, frame: ChatServerFrame): ChatState {
  switch (frame.type) {
    case "snapshot":
      return { ...state, ready: true, meta: frame.meta, clockSkew: skewOf(frame.meta, state.clockSkew), items: frame.items, olderBefore: frame.olderBefore ?? null, olderToken: frame.olderToken ?? null, commands: frame.commands ?? [], seq: frame.seq };
    case "error":
      return { ...state, lastError: { code: frame.code, message: frame.message, nonce: (state.lastError?.nonce ?? 0) + 1, ...(frame.clientId ? { clientId: frame.clientId } : {}) } };
    case "pong":
      return state;
    case "take_back": // no sequence number: it goes to this socket only
      return { ...state, takeBacks: [...state.takeBacks, { id: frame.id, result: frame.result, ...(frame.handback ? { handback: frame.handback } : {}), nonce: (state.takeBacks.at(-1)?.nonce ?? 0) + 1 }].slice(-REPLIES_KEPT) };
  }
  if (!state.ready || frame.seq <= state.seq) return state;
  const base = { ...state, seq: frame.seq };
  switch (frame.type) {
    case "item_added":
      return state.items.some((i) => i.id === frame.item.id) ? base : { ...base, items: [...state.items, frame.item] };
    case "item_updated":
      return { ...base, items: updateItem(state.items, frame) };
    case "status":
      return { ...base, meta: frame.meta, clockSkew: skewOf(frame.meta, state.clockSkew) };
    case "commands":
      return { ...base, commands: frame.commands };
    case "turn_end":
      return { ...base, turnsEnded: state.turnsEnded + 1 };
  }
}

export function applyFrames(state: ChatState, frames: ChatServerFrame[]): ChatState {
  return frames.reduce(applyFrame, state);
}
