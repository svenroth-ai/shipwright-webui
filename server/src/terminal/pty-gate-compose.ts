/*
 * pty-gate-compose.ts — the chat half of the one-writer rule on the PtyManager
 * (FR-01.86, E-5, E-6).
 *
 * A task's Claude session has exactly one writer: a chat child OR a terminal
 * (DO-NOT #5). The PtyManager's create gate is a single slot that the assistant
 * wiring fills (`setCreateGate`). This module installs the chat verdict at once and
 * wraps `setCreateGate`, so every gate installed AFTER this call is composed with
 * the chat verdict and never replaces it: a shell pty is refused when either says
 * no. A gate installed BEFORE this call would be overwritten (the PtyManager
 * exposes no getter), so this must run first; `chat-wiring.test.ts` pins that order.
 *
 * The create gate is skipped for the two Claude-spawn routes (start-in-terminal,
 * assistant-work), so `spawn` is also guarded: no pty of any kind is created for
 * a task whose chat is live. `kill` ends the chat too: the delete and the
 * project-delete cascade call it to tear a task's processes down (E-12).
 *
 * Wired once, BEFORE `wireAssistantStart` (external-routes-wiring.ts); a test
 * pins that order and the composition.
 */
import { PtyCreateRefusedError, type PtyCreateGate } from "./pty-create-gate.js";
export { isChatGateReason } from "./pty-create-gate.js";
import type { ChatEndReason } from "../chat/chat-types.js";
import { isHandingOver } from "../chat/handover-set.js";

/** The slice of PtyManager this module wraps. */
export interface GateablePty {
  setCreateGate(gate: PtyCreateGate | null): void;
  spawn(taskId: string, opts: never): unknown;
  kill(taskId: string): unknown;
  get(taskId: string): unknown;
}

export const CHAT_RUNNING = "chat_session_running";
export const VIEW_SWITCHING = "view_switching";
/** The task is shown as a chat (R-16): no shell is created behind it. */
export const CHAT_VIEW = "chat_view";

export function composeChatGate(
  pty: GateablePty,
  chat: { isLive(taskId: string): boolean; endTask(taskId: string, reason: ChatEndReason): void },
  shownAsChat: (taskId: string) => boolean = () => false,
): (taskId: string) => string | null {
  const setGate = pty.setCreateGate.bind(pty);
  const spawn = pty.spawn.bind(pty);
  const kill = pty.kill.bind(pty);
  // A handover of the task (chat <-> terminal) in progress refuses a new shell too (R-3).
  // A task shown as a chat gets no new shell either (R-16): the chat is its terminal. Attaching to an existing pty is never refused here.
  // Adopting a shell that outlived the server is an attach: the shown-as-chat verdict is skipped, chat-live and handover stay.
  const chatVerdict: PtyCreateGate = (taskId, adopting) => (chat.isLive(taskId) ? CHAT_RUNNING : isHandingOver(taskId) ? VIEW_SWITCHING : !adopting && shownAsChat(taskId) ? CHAT_VIEW : null);
  let other: PtyCreateGate | null = null;
  const composed: PtyCreateGate = (taskId, adopting) => chatVerdict(taskId, adopting) ?? other?.(taskId, adopting) ?? null;
  // Whoever installs a gate later (the assistant wiring) is composed with the chat verdict, never the other way round.
  pty.setCreateGate = (gate) => {
    other = gate;
    setGate(composed);
  };
  setGate(composed);
  pty.spawn = ((taskId: string, opts: never) => {
    if (pty.get(taskId) === undefined) {
      if (chat.isLive(taskId)) throw new PtyCreateRefusedError(taskId, CHAT_RUNNING);
      if (isHandingOver(taskId)) throw new PtyCreateRefusedError(taskId, VIEW_SWITCHING);
    }
    return spawn(taskId, opts);
  }) as GateablePty["spawn"];
  pty.kill = ((taskId: string) => {
    chat.endTask(taskId, "stopped"); // close/delete/backlog end the chat first with their own reason; this is any other kill
    return kill(taskId);
  }) as GateablePty["kill"];
  return chatVerdict;
}
