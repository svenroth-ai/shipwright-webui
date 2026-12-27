/*
 * leadwright-cli-answer.ts — the browser's answer to ONE Leadwright CLI call
 * (assistant-sessions WU 14C: moved out of `routes/org-assistant.ts`, where
 * WU 14B put it, next to `leadwrightCliHttp`, the status mapping it builds on).
 *
 * A refusal reaches the browser as its status, error code and the CLI's
 * `error.reason` slug only: the CLI's free-text message can name host paths,
 * so it stays in the server log. A success is believed only when the reply
 * names the command run (B2's client checks that) and the assistant id asked
 * for, and `pick` finds the fields the route shows (502
 * `leadwright_reply_invalid` otherwise).
 *
 * A `conflict` carries Leadwright's `current` (the record as it is now, the
 * 412 body) only through `pickCurrent`: a route that shows it names the fields
 * it forwards, and a `current` that does not read as expected is left out.
 */
import type { Context } from "hono";

import { leadwrightCliHttp, type LeadwrightCliOutcome, type LeadwrightCliReply } from "./leadwright-cli-client.js";

const REASON_SLUG = /^[a-z0-9-]{1,64}$/;

export type CliRead<T> = { ok: true; value: T } | { ok: false; response: Response };

export interface AnswerCliOptions {
  /** Prefix of the server-log lines (default `leadwright-cli`). */
  tag?: string;
  /** Private authoring payloads report only a bounded refusal category. */
  privateInput?: boolean;
  /** Projects a conflict's `current` for the browser; null leaves it out. */
  pickCurrent?: (current: Record<string, unknown>) => unknown;
  /** A write: a reply that cannot be read may follow a change that already landed, so the 502 says the outcome is unknown. */
  write?: boolean;
  /** false for a reply that names no id (a list: `message list`); default true. */
  checkId?: boolean;
}

export function answerCliOutcome<T>(
  c: Context,
  outcome: LeadwrightCliOutcome,
  args: string[],
  pick: (reply: LeadwrightCliReply) => T | null,
  options: AnswerCliOptions = {},
): CliRead<T> {
  const tag = options.tag ?? "leadwright-cli";
  if (outcome.kind !== "ok") {
    const http = leadwrightCliHttp(outcome);
    const rawReason = outcome.kind === "refused" ? outcome.reply.error?.reason : undefined;
    // Leadwright's reasons are slugs; anything else (a path, a sentence) stays server-side.
    const reason = typeof rawReason === "string" && REASON_SLUG.test(rawReason) ? rawReason : undefined;
    if (outcome.kind === "refused") console.warn(`[${tag}] leadwright ${args.slice(0, 2).join(" ")} refused: ${options.privateInput ? reason ?? outcome.exit : String(outcome.reply.error?.message ?? "").slice(0, 300)}`);
    const rawCurrent = outcome.kind === "refused" && outcome.exit === "conflict" ? outcome.reply.error?.current : undefined;
    const current = options.pickCurrent !== undefined && typeof rawCurrent === "object" && rawCurrent !== null ? options.pickCurrent(rawCurrent) : null;
    // `applied` / `outcomeUnknown` are booleans only (never the message): a failed write must say whether it may have landed (WU 14C review).
    const hb = http.body as { applied?: unknown; outcomeUnknown?: unknown };
    const body = {
      error: http.body.error,
      ...(typeof reason === "string" ? { reason } : {}),
      ...(typeof hb.applied === "boolean" ? { applied: hb.applied } : {}),
      ...(typeof hb.outcomeUnknown === "boolean" ? { outcomeUnknown: hb.outcomeUnknown } : {}),
      ...(current !== null && current !== undefined ? { current } : {}),
    };
    return { ok: false, response: c.json(body, http.status) };
  }
  // B2's client already refuses a reply for another command (expectedCommand); the id is checked here.
  const value = options.checkId === false || outcome.reply.id === args[2] ? pick(outcome.reply) : null;
  if (value === null) {
    console.warn(`[${tag}] leadwright ${args.slice(0, 2).join(" ")} gave an unexpected reply`);
    return { ok: false, response: c.json({ error: "leadwright_reply_invalid", ...(options.write === true ? { outcomeUnknown: true } : {}) }, 502) };
  }
  return { ok: true, value };
}
