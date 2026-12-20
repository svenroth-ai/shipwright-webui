/*
 * handover.ts - the two ordered procedures that move ONE task between the chat and the terminal
 * (FR-01.86, unit 4, R-2 to R-6). Every dependency is injected so the bounded waits and every refusal
 * are testable without a process.
 *
 * The route never starts Claude and never types into a pty (CLAUDE.md rule 1, DO-NOT #5, #19): it
 * stores or clears the per-task `view`, ends what runs on the side being left, and answers.
 *
 *   to the terminal: checks -> confirmation -> (take the task) -> store `view: "terminal"` -> end the chat
 *                    -> wait until the chat child is gone. Storing first closes the window in which a
 *                    message could restart the chat: the chat start reads the field.
 *   to the chat:     checks -> confirmation -> (take the task) -> kill the pty -> wait until it is gone
 *                    -> clear the field.
 *
 * "Take the task" comes FIRST (before the chat facts or the pty are read): a decision is made on facts read
 * while nothing else can start. A turn that starts during the awaits is re-read synchronously right before
 * the chat is ended. The way to the chat has ONE deadline (kill, every probe and every wait together).
 *
 * "Take the task" = the in-memory handover set (chat/handover-set.ts): a second switch of the same task
 * answers `view_switching`, and while the task is in the set the pty create gate and the chat start
 * refuse the same code.
 */
import type { SdkSessionsStore, ExternalTask } from "../../core/sdk-sessions-store.js";
import { beginHandover, endHandover } from "../../chat/handover-set.js";
import { chatAnswerOpenNow, chatSessionRefusal, chatViewFacts, endChatForTask, type ChatViewFacts } from "../../chat/chat-registry.js";
import type { ChatEndReason } from "../../chat/chat-types.js";
import { taskCanRunAsChat } from "../../chat/task-view.js";
import { withLiveSession } from "../_shared/helpers.js";

export interface HandoverChat {
  isLive(taskId: string): boolean;
  endTask(taskId: string, reason: ChatEndReason): void;
  facts(task: ExternalTask): Promise<ChatViewFacts | null>;
  /** Synchronous "a turn runs or a request is open"; read right before the chat is ended. */
  answerOpenNow?(taskId: string): boolean;
}

/** The installed chat engine seen as a handover's chat (the production wiring; tests pass their own). */
export const registryHandoverChat: HandoverChat = {
  isLive: (taskId) => chatSessionRefusal(taskId) !== null,
  endTask: endChatForTask,
  facts: chatViewFacts,
  answerOpenNow: chatAnswerOpenNow,
};

export interface HandoverPty {
  get(taskId: string): unknown;
  kill?(taskId: string): void | Promise<void>;
  stoppingSince?(taskId: string): number | null;
  preflight?(taskId: string): Promise<void>;
}

export interface HandoverDeps {
  store: Pick<SdkSessionsStore, "get" | "patch" | "persist">;
  pty: HandoverPty;
  chat: HandoverChat;
  /** Closes the task's terminal sockets with the reason `view_switched`, so a tab left on the terminal stops reconnecting. */
  closeTerminalSockets?: (taskId: string) => void;
  /** The bound of each wait (default 10 s) and the poll step (default 50 ms). */
  waitMs?: number;
  pollMs?: number;
}

export interface HandoverResult {
  status: 200 | 404 | 409;
  body: Record<string, unknown>;
}

const WAIT_MS = 10_000;
const POLL_MS = 50;
const TIMEOUT = Symbol("deadline");

const refuse = (error: string, extra: Record<string, unknown> = {}): HandoverResult => ({ status: 409, body: { error, ...extra } });
const NOT_FOUND: HandoverResult = { status: 404, body: { error: "task_not_found" } };
/** The answer with the task as it is NOW; 404 when the task was deleted while we waited. */
const ok = (deps: HandoverDeps, taskId: string): HandoverResult => {
  const task = deps.store.get(taskId);
  return task ? { status: 200, body: { task: withLiveSession(task, deps.pty) } } : NOT_FOUND;
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The value of `p`, or TIMEOUT once `ms` have passed. A rejection of `p` rejects. */
async function within<T>(p: Promise<T> | T, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof TIMEOUT>((r) => { timer = setTimeout(() => r(TIMEOUT), Math.max(0, ms)); });
  try {
    return await Promise.race([Promise.resolve(p), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function waitUntil(cond: () => boolean, waitMs: number, pollMs: number): Promise<boolean> {
  const end = Date.now() + waitMs;
  for (;;) {
    if (cond()) return true;
    if (Date.now() >= end) return false;
    await sleep(pollMs);
  }
}

/** Patch the field, persist, and undo the patch when the write fails. False = nothing changed on disk. */
async function writeView(store: HandoverDeps["store"], taskId: string, view: "terminal" | undefined): Promise<boolean> {
  const before = store.get(taskId)?.view;
  if (before === view) return true;
  store.patch(taskId, { view });
  try {
    await store.persist();
    return true;
  } catch {
    store.patch(taskId, { view: before });
    return false;
  }
}

/** A pty that exists, is stopping, or may still run in the PTY host is "still there"; the probe itself is bounded by `ms`. */
async function ptyGone(pty: HandoverPty, taskId: string, ms: number): Promise<boolean> {
  if (pty.get(taskId) !== undefined || (pty.stoppingSince?.(taskId) ?? null) !== null) return false;
  if (ms <= 0) return false; // an expired deadline is no answer: never read as "gone" (a late preflight is TIMEOUT below)
  try {
    return (await within(pty.preflight?.(taskId), ms)) !== TIMEOUT;
  } catch {
    return false;
  }
}

export async function switchTaskView(deps: HandoverDeps, taskId: string, view: "chat" | "terminal", confirm: boolean): Promise<HandoverResult> {
  if (!deps.store.get(taskId)) return NOT_FOUND;
  if (!beginHandover(taskId)) return refuse("view_switching"); // first: everything below is read while nothing else can start
  try {
    const task = deps.store.get(taskId);
    if (!task) return NOT_FOUND;
    const facts = (await deps.chat.facts(task)) ?? { settingChat: false, ineligible: null, answerOpen: false };
    const now = deps.store.get(taskId);
    if (!now) return NOT_FOUND;
    if (view === "chat" && !facts.settingChat) return refuse("chat_disabled");
    if (now.state === "done") return refuse("task_done");
    // The task may have been claimed (or turned Codex) while the facts were read: the same eligibility rule on the fresh row (R-19a).
    if (facts.ineligible) return refuse(facts.ineligible);
    if (!taskCanRunAsChat(now)) return refuse(now.runtime === "codex" ? "codex_task" : "assistant_task");
    return view === "terminal" ? await toTerminal(deps, taskId, facts, confirm) : await toChat(deps, taskId, confirm);
  } finally {
    endHandover(taskId);
  }
}

async function toTerminal(deps: HandoverDeps, taskId: string, facts: ChatViewFacts, confirm: boolean): Promise<HandoverResult> {
  const askAnswer = () => refuse("view_switch_needs_confirm", { running: "answer" });
  if (!confirm && facts.answerOpen) return askAnswer();
  const before = deps.store.get(taskId)?.view;
  if (!(await writeView(deps.store, taskId, "terminal"))) return refuse("view_not_saved");
  // A turn may have started while the write was pending: re-read synchronously, and without a confirmation undo and ask.
  if (!confirm && deps.chat.answerOpenNow?.(taskId) === true) {
    return (await writeView(deps.store, taskId, before)) ? askAnswer() : withStoredTask(deps, taskId, "view_not_saved");
  }
  deps.chat.endTask(taskId, "view_switched"); // also on a repeated request: the field may say terminal while a chat still lives
  const gone = await waitUntil(() => !deps.chat.isLive(taskId), deps.waitMs ?? WAIT_MS, deps.pollMs ?? POLL_MS);
  if (gone) return ok(deps, taskId);
  // The chat did not end in time: put the field back so the pane is not swapped (a repeated request re-runs the end). Only when
  // putting it back fails does the answer carry the stored task, so the page follows what is really stored.
  if (!deps.store.get(taskId)) return NOT_FOUND;
  return (await writeView(deps.store, taskId, before)) ? refuse("chat_still_running") : withStoredTask(deps, taskId, "chat_still_running");
}

/** A 409 that carries the task as it is stored now (404 when it is gone). */
function withStoredTask(deps: HandoverDeps, taskId: string, error: string): HandoverResult {
  const res = ok(deps, taskId);
  return res.status === 200 ? { status: 409, body: { error, task: res.body.task } } : res;
}

async function toChat(deps: HandoverDeps, taskId: string, confirm: boolean): Promise<HandoverResult> {
  const { pty } = deps;
  const poll = deps.pollMs ?? POLL_MS;
  const deadline = Date.now() + (deps.waitMs ?? WAIT_MS); // ONE bound for the kill and every probe
  const left = () => deadline - Date.now();
  const hasPty = pty.get(taskId) !== undefined;
  if (!confirm && hasPty) return refuse("view_switch_needs_confirm", { running: "terminal" });
  if (hasPty) {
    try {
      if ((await within(pty.kill?.(taskId), left())) === TIMEOUT) return refuse("terminal_still_running");
    } catch {
      /* a failed kill shows up as a pty that is still there below */
    }
  }
  while (!(await ptyGone(pty, taskId, left()))) {
    if (left() <= 0) return refuse("terminal_still_running");
    await sleep(Math.min(poll, Math.max(left(), 0)));
  }
  if (!deps.store.get(taskId)) return NOT_FOUND;
  if (!(await writeView(deps.store, taskId, undefined))) return refuse("view_not_saved");
  deps.closeTerminalSockets?.(taskId); // after the field is cleared: a tab that refetches then sees the chat
  return ok(deps, taskId);
}
