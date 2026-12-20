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
 * "Take the task" = the in-memory handover set (chat/handover-set.ts): a second switch of the same task
 * answers `view_switching`, and while the task is in the set the pty create gate and the chat start
 * refuse the same code.
 */
import type { SdkSessionsStore, ExternalTask } from "../../core/sdk-sessions-store.js";
import { beginHandover, endHandover } from "../../chat/handover-set.js";
import type { ChatViewFacts } from "../../chat/chat-registry.js";
import type { ChatEndReason } from "../../chat/chat-types.js";
import { withLiveSession } from "../_shared/helpers.js";

export interface HandoverChat {
  isLive(taskId: string): boolean;
  endTask(taskId: string, reason: ChatEndReason): void;
  facts(task: ExternalTask): Promise<ChatViewFacts | null>;
}

export interface HandoverPty {
  get(taskId: string): unknown;
  kill?(taskId: string): void | Promise<void>;
  stoppingSince?(taskId: string): number | null;
  preflight?(taskId: string): Promise<void>;
  lastInputAt?(taskId: string): number | null;
}

export interface HandoverDeps {
  store: Pick<SdkSessionsStore, "get" | "patch" | "persist">;
  pty: HandoverPty;
  chat: HandoverChat;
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

const refuse = (error: string, extra: Record<string, unknown> = {}): HandoverResult => ({ status: 409, body: { error, ...extra } });
const ok = (deps: HandoverDeps, taskId: string): HandoverResult => ({ status: 200, body: { task: withLiveSession(deps.store.get(taskId) as ExternalTask, deps.pty) } });

async function waitUntil(cond: () => boolean | Promise<boolean>, waitMs: number, pollMs: number): Promise<boolean> {
  const end = Date.now() + waitMs;
  for (;;) {
    if (await cond()) return true;
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, pollMs));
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

/** A pty that exists, is stopping, or may still run in the PTY host is "still there". */
async function ptyGone(pty: HandoverPty, taskId: string): Promise<boolean> {
  if (pty.get(taskId) !== undefined || (pty.stoppingSince?.(taskId) ?? null) !== null) return false;
  try {
    await pty.preflight?.(taskId);
    return true;
  } catch {
    return false;
  }
}

export async function switchTaskView(deps: HandoverDeps, taskId: string, view: "chat" | "terminal", confirm: boolean): Promise<HandoverResult> {
  const task = deps.store.get(taskId);
  if (!task) return { status: 404, body: { error: "task_not_found" } };
  const facts = (await deps.chat.facts(task)) ?? { settingChat: false, ineligible: null, answerOpen: false };
  if (view === "chat" && !facts.settingChat) return refuse("chat_disabled");
  if (task.state === "done") return refuse("task_done");
  if (facts.ineligible) return refuse(facts.ineligible);
  if (!beginHandover(taskId)) return refuse("view_switching");
  try {
    return view === "terminal" ? await toTerminal(deps, taskId, facts, confirm) : await toChat(deps, taskId, confirm);
  } finally {
    endHandover(taskId);
  }
}

async function toTerminal(deps: HandoverDeps, taskId: string, facts: ChatViewFacts, confirm: boolean): Promise<HandoverResult> {
  if (!confirm && facts.answerOpen) return refuse("view_switch_needs_confirm", { running: "answer" });
  if (!(await writeView(deps.store, taskId, "terminal"))) return refuse("view_not_saved");
  deps.chat.endTask(taskId, "view_switched"); // also on a repeated request: the field may say terminal while a chat still lives
  const gone = await waitUntil(() => !deps.chat.isLive(taskId), deps.waitMs ?? WAIT_MS, deps.pollMs ?? POLL_MS);
  if (!gone) return { status: 409, body: { error: "chat_still_running", task: ok(deps, taskId).body.task } };
  return ok(deps, taskId);
}

async function toChat(deps: HandoverDeps, taskId: string, confirm: boolean): Promise<HandoverResult> {
  const { pty } = deps;
  const hasPty = pty.get(taskId) !== undefined;
  if (!confirm && hasPty && (pty.lastInputAt?.(taskId) ?? null) !== null) return refuse("view_switch_needs_confirm", { running: "terminal" });
  if (hasPty) await pty.kill?.(taskId);
  const gone = await waitUntil(() => ptyGone(pty, taskId), deps.waitMs ?? WAIT_MS, deps.pollMs ?? POLL_MS);
  if (!gone) return refuse("terminal_still_running");
  if (!(await writeView(deps.store, taskId, undefined))) return refuse("view_not_saved");
  return ok(deps, taskId);
}
