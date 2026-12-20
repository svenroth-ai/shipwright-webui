/*
 * writer-handover.ts — move a task terminal's single writer slot to another
 * attached connection (FR-01.28, iterate-2026-12-20-terminal-take-over).
 *
 * Why a module of its own: `pty-manager.ts` is at its recorded size ceiling, and
 * the handover is a self-contained decision over two fields of the entry
 * (`writer`, `connSubs`). `PtyManager.takeWriter` is the only caller.
 *
 * The switch is ONE synchronous step: the slot is reassigned first, the two
 * notifications follow. Nothing awaits in between, so no input frame can observe a
 * state with two writers or none, and the detach path (which promotes the OLDEST
 * remaining connection when a writer closes) cannot interleave. Bytes the former
 * writer already handed to the pty write queue stay queued and are delivered in
 * order; only its LATER frames are refused, by the existing role gate.
 *
 * Deliberately not touched here: `hadDataWritten` (a handover is not input), the
 * pty itself (no write, no resize, no redraw — the new writer's client asks for
 * those), and the idle clock.
 */

import type { ConnectionSubscription } from "./pty-manager.js";

/** The slice of a pty entry the handover reads and writes. */
export interface WriterSlotEntry {
  writer: unknown | null;
  connSubs: Map<unknown, ConnectionSubscription>;
}

/**
 * - `taken`: the slot moved to the caller.
 * - `already-writer`: the caller already owns it; nothing was sent.
 * - `unbound`: the caller is not attached to this entry; nothing changed.
 */
export type HandoverOutcome = "taken" | "already-writer" | "unbound";

export function handOverWriter(entry: WriterSlotEntry, taker: unknown): HandoverOutcome {
  const takerSub = entry.connSubs.get(taker);
  if (!takerSub) return "unbound";
  if (entry.writer === taker) return "already-writer";
  const former = entry.writer;
  const formerSub = former === null ? undefined : entry.connSubs.get(former);
  entry.writer = taker;
  // Notifications are best-effort: a socket that died mid-send is cleaned up by its
  // own close handler, and must never undo or block the switch.
  try {
    formerSub?.onDemoteToReader?.();
  } catch {
    /* ignore */
  }
  try {
    takerSub.onPromoteToWriter?.();
  } catch {
    /* ignore */
  }
  return "taken";
}
