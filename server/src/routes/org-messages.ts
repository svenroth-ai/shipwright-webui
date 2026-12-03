/*
 * routes/org-messages.ts — the messages between assistants, read through Leadwright's CLI (assistant-sessions WU 7,
 * AS-17). Registered by `routes/org.ts`, behind the host allowlist and the org write guard.
 *
 *   GET /api/org/leads/:leadId/messages
 *     `leadwright message list --assistant <id>` -> the messages this assistant sent or received, newest first (at
 *     most `MESSAGES_PAGE_MAX`, the total beside them). The assistant page lists them under "Doing now". A READ: outside
 *     an assistant's own task the CLI marks nothing read, and the WebUI never sends or types anything into a session.
 *
 * `readMessagesOf` is also what the Inbox's item list uses to give an open `message` item its text and recipient
 * (`org-assistant-items.ts`): the state reader never holds message bodies (`leadwright-state-reader.ts`), so Approve would be
 * blind without it.
 *
 * Contract consumed: Leadwright `lib/leadwright-cli-contract.ts` (origin/main 99da696, unit 7 #173), contractVersion 1:
 * `message list [--unread] [--assistant <id>]` -> `{ ok, command: "message list", messages: { <message id>: Message } }`
 * with `Message` = `{ rev, from, to, about?, replyTo?, text, at, round, state }`, `state` one of proposed (held for the
 * operator), sent (delivered, unread), read, answered, refused (`lib/leadwright-state-schema.ts` `MessageSchema`). An
 * open `message` item is `{ kind: "message", assistant: <sender>, ref: <message id> }`. A reply is believed only
 * when `messages` is an object; a message that does not read as one is left out (the page shows what it can read),
 * anything else is 502 `leadwright_reply_invalid`.
 */

import type { Context, Hono } from "hono";

import { runLeadwrightCli, type LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import { readLeadwrightState, type LeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import type { AssistantMessagesView, AssistantMessageView } from "../types/org-items.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { cliReadKey, cliReadSiteGuard, createCliReadLimiter, type CliReadLimiter } from "./org-cli-read-gate.js";
import { answerCliOutcome } from "../core/leadwright-cli-answer.js";

/** At most this many messages travel to the page (`total` says how many there are). */
export const MESSAGES_PAGE_MAX = 20;
const MESSAGE_STATES = new Set(["proposed", "sent", "read", "answered", "refused"]);
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export interface ReadMessage {
  from: string;
  to: string;
  about: string | null;
  text: string;
  at: string;
  round: number;
  state: AssistantMessageView["state"];
}

export interface MessageReadDeps {
  leadsRoot: string;
  leadwrightCheckoutRoot?: string;
  runCli?: typeof runLeadwrightCli;
  cliReads: CliReadLimiter;
  /** A shorter deadline than the process default (the Inbox list must not wait on a hung Leadwright). */
  timeoutMs?: number;
}

/** The messages of a `message list` reply; null when `messages` is not an object. Entries that do not read as messages are left out. */
export function pickMessages(reply: LeadwrightCliReply): Map<string, ReadMessage> | null {
  const raw = reply.messages;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const out = new Map<string, ReadMessage>();
  for (const [id, value] of Object.entries(raw)) {
    if (!ID_RE.test(id) || typeof value !== "object" || value === null) continue;
    const { from, to, text, at, round, state, about } = value as Record<string, unknown>;
    if (typeof from !== "string" || typeof to !== "string" || typeof text !== "string" || typeof at !== "string" || Number.isNaN(Date.parse(at))) continue;
    if (typeof round !== "number" || !Number.isInteger(round) || typeof state !== "string" || !MESSAGE_STATES.has(state)) continue;
    out.set(id, { from, to, about: typeof about === "string" ? about : null, text, at, round, state: state as ReadMessage["state"] });
  }
  return out;
}

export type MessagesRead = { ok: true; messages: Map<string, ReadMessage> } | { ok: false; response: Response };

/** One `message list --assistant <id>` through the read limiter; a failure is the browser's answer (429 when busy). */
export async function readMessagesOf(c: Context, deps: MessageReadDeps, assistantId: string): Promise<MessagesRead> {
  const args = ["message", "list", "--assistant", assistantId];
  const run = deps.runCli ?? runLeadwrightCli;
  const slot = await deps.cliReads.run(cliReadKey(args, deps.timeoutMs), () => run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot, ...(deps.timeoutMs === undefined ? {} : { timeoutMs: deps.timeoutMs }) }));
  if (!slot.ok) return { ok: false, response: c.json({ error: "leadwright_busy", retryable: true }, 429) };
  const read = answerCliOutcome(c, slot.value, args, pickMessages, { tag: "org-cli-read", checkId: false });
  return read.ok ? { ok: true, messages: read.value } : { ok: false, response: read.response };
}

const refName = (state: LeadwrightState, id: string): string => {
  const assistants = state.assistants ?? {};
  return Object.hasOwn(assistants, id) ? assistants[id].name : id;
};

/** The page view of one stored message: assistants and the output it is about by name, never by host path. */
export function toMessageView(state: LeadwrightState, id: string, m: ReadMessage): AssistantMessageView {
  const outputs = state.outputsInvalid === undefined ? (state.outputs ?? {}) : {};
  return {
    id,
    fromId: m.from,
    fromName: refName(state, m.from),
    toId: m.to,
    toName: refName(state, m.to),
    about: m.about !== null && Object.hasOwn(outputs, m.about) ? outputs[m.about].name : null,
    text: m.text,
    at: m.at,
    round: m.round,
    state: m.state,
  };
}

/** Newest first (ties: id), at most `MESSAGES_PAGE_MAX`, the total beside them. */
export function messagesView(state: LeadwrightState, messages: Map<string, ReadMessage>): AssistantMessagesView {
  const all = [...messages.entries()].sort(([ia, a], [ib, b]) => Date.parse(b.at) - Date.parse(a.at) || (ia < ib ? -1 : ia > ib ? 1 : 0));
  return { messages: all.slice(0, MESSAGES_PAGE_MAX).map(([id, m]) => toMessageView(state, id, m)), total: all.length };
}

export interface AssistantMessagesRouteDeps extends Omit<MessageReadDeps, "cliReads"> {
  openSync?: LeadwrightStateReadDeps["openSync"];
  cliReads?: CliReadLimiter;
}

export function registerAssistantMessagesRoute(app: Hono, deps: AssistantMessagesRouteDeps): void {
  const readDeps: MessageReadDeps = { ...deps, cliReads: deps.cliReads ?? createCliReadLimiter() };
  app.get("/api/org/leads/:leadId/messages", cliReadSiteGuard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    const state = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!state.ok) {
      const failure = stateFailureResponse(state);
      return c.json(failure.body, failure.status);
    }
    const read = await readMessagesOf(c, readDeps, id);
    if (!read.ok) return read.response;
    return c.json(messagesView(state.state, read.messages), 200);
  });
}
