/*
 * chat-server-start.ts - the first message of a task that the launch route starts in the
 * chat, sent by the server instead of a browser socket (FR-01.86, unit 3, E-6, E-8, E-22).
 *
 * The start text goes only into a brand-new conversation: this start spawned the child,
 * no session file existed and no user message was accepted since. It travels under one id
 * per session (`start-<sessionUuid>`), so a second tab, a double click or a retry after a
 * lost answer writes it once. It reuses the engine's own start (same checks, same single
 * flight) and the session's own message path.
 */
import { planOf } from "./chat-driver.js";
import { assertNotClear } from "./chat-clear-check.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import type { StartPlan } from "./chat-checks.js";
import type { ChatSession } from "./chat-session.js";
import { ChatRefusal } from "./chat-types.js";

export interface ServerStartResult {
  /** True when this call spawned a fresh conversation and sent the start text into it. */
  started: boolean;
}

export interface ServerStartContext {
  sessionUuid(): string | undefined;
  /** The checks of a start without spawning anything; throws the first `ChatRefusal`. */
  plan(): Promise<StartPlan>;
  session: ChatSession;
  /** The chat of the task is being ended or was replaced: nothing may start on it. */
  ending(): boolean;
  hasProcess(): boolean;
  /** This manager owns a live child or a start in flight for the task. */
  busy(): boolean;
  ensureProcess(): Promise<void>;
  /** The last spawn began a new conversation (no session file existed). */
  freshSpawn(): boolean;
  write(line: string): void;
  /** Ends the chat (kills the child). */
  end(): void;
  /** Forgets an entry nobody needs after a refusal. */
  tidy(): void;
}

export const startMessageId = (sessionUuid: string): string => `start-${sessionUuid}`;

export async function runServerStart(ctx: ServerStartContext, text: string | undefined): Promise<ServerStartResult> {
  const clean = text?.trim() ?? "";
  try {
    assertNotClear(clean, ctx.session.cmds.clearNames); // the first thing: a refused start leaves task and session untouched (E-8)
    if (clean.length > CHAT_LIMITS.textChars) throw new ChatRefusal("frame_too_large", "the start text is too long for the chat");
    // Our own live chat (or a start in flight) is no "other writer": its session file changes all the time, so the busy-session check
    // must not run for it; the answer is simply "nothing started". With nothing running, every refusal is still reported.
    if (ctx.ending()) throw new ChatRefusal("session_ended", "this chat is being closed"); // a chat being torn down is still "busy": refuse first
    if (ctx.busy()) return { started: false };
    const plan = await ctx.plan(); // a refusal is reported even when there is nothing to send
    if (clean === "") return { started: false };
    if (ctx.ending()) throw new ChatRefusal("session_ended", "this chat is being closed");
    const uuid = ctx.sessionUuid();
    // Only a brand-new conversation gets the text: an existing session resumes, and a fork inherits its parent's history. Decided BEFORE the spawn.
    if (!uuid || planOf(plan.task, plan.sessionExists) !== "fresh") return { started: false };
    const id = startMessageId(uuid);
    const already = (): boolean => ctx.session.hasAccepted(id) || ctx.session.hasUserMessage;
    if (ctx.hasProcess() || already()) return { started: false };
    await ctx.ensureProcess();
    if (!ctx.freshSpawn() || already()) return { started: false }; // another start won the race and wrote it
    try {
      ctx.write(ctx.session.addUserMessage(clean, [], id));
    } catch (err) {
      // A child exists: never leave it running behind an error answer (E-8).
      ctx.end();
      throw new ChatRefusal("process_ended", `the start text could not be sent (${String((err as Error).message ?? err).slice(0, 120)})`);
    }
    return { started: true };
  } finally {
    ctx.tidy();
  }
}
