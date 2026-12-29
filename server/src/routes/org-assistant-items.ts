/*
 * routes/org-assistant-items.ts — `GET /api/org/assistant-items`, the Inbox's list of what waits for the operator
 * (assistant-sessions WU 6; split out of `org-approvals.ts` by WU 7, which also gave a `message` item its text).
 *
 * The open items of leadwright.json through B1's reader, except `learning_fold` (WU 10's reminders list those).
 * 404 `leadwright_absent` without the state file (the presence signal); a damaged state file or items subtree is an
 * error, never "nothing waits".
 *
 * An open `message` item names the message by key (`ref`); the state reader never holds message bodies, so the text
 * and the recipient come from `leadwright message list --assistant <sender>` (`org-messages.ts`), one read per
 * sender (at most `MESSAGE_SENDERS_MAX`). Without them (Leadwright unreachable, the message gone) the item is still
 * listed, with `messageText: null`, and the client holds Approve rather than let the operator approve it blind.
 * Nothing is read through the CLI when no message item is open.
 *
 * An open `watcher_answer` item (WU 12) gets its `watcher` view (`org-watcher-items.ts`): the watcher's stage, the
 * proposed answer, and whether the question it answers is still the session's last turn (the watched session's
 * transcript tail, at most `WATCHED_SESSIONS_MAX` per request). Wake-session WU 5 (FR-01.79): the item's revision (`rev`, sent
 * back as `--if-match`), a watcher answer's length, sha256 and full text (Leadwright's kept copy, only when its hash
 * matches), Leadwright's structured `notice` flag, and, as read-only rows, the items the operator already decided in the
 * session (`decidedBy: operator-turn:<turn>`, state approved or executing) with the turn text he said Go in.
 */

import { dailyWakeBrake } from "./org-daily-wake-brake.js";
import { communicationContacts } from "./communication-contacts.js";
import type { Context, Hono } from "hono";

import type { runLeadwrightCli } from "../core/leadwright-cli-client.js";
import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { LEAD_ID_RE } from "../external/org/_helpers.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import type { AssistantItemView, AssistantItemsView } from "../types/org-items.js";
import { cliReadSiteGuard, createCliReadLimiter, type CliReadLimiter } from "./org-cli-read-gate.js";
import { workProposalTexts, type WorkProposal } from "./org-work-proposal.js";
import { readMessagesOf, type ReadMessage } from "./org-messages.js";
import { readKeptAnswer } from "./org-watcher-answer-file.js";
import { WATCHED_SESSIONS_MAX, checkQuestion, watcherAnswerView, type QuestionCheck, type WatchedSessions } from "./org-watcher-items.js";

/** At most this many senders' messages are read per request: past it the rest show no text (Approve stays held). */
const MESSAGE_SENDERS_MAX = 4;
/** Per-read deadline for the item list: four reads in a row stay under about 10 s even when Leadwright hangs. */
const MESSAGE_READ_TIMEOUT_MS = 2500;

export interface AssistantItemsDeps {
  leadsRoot: string;
  openSync?: LeadwrightStateReadDeps["openSync"];
  /** The configured Leadwright checkout; unset: message items show no text. */
  leadwrightCheckoutRoot?: string;
  /** Test seam: the CLI client call. */
  runCli?: typeof runLeadwrightCli;
  /** Shared with the other org reads that run Leadwright (`org.ts`); default: its own. */
  cliReads?: CliReadLimiter;
  /** WU 12: the watched sessions' tasks and transcripts, for "already answered in the terminal"; unset: the question reads as unknown. */
  watchedSessions?: WatchedSessions;
}

/** What the watcher view needs of a `watcher_answer` item beyond its row. */
interface WatcherItem {
  turnRef: string | null;
  reason: string | undefined;
  notice: boolean | undefined;
  answerLength: number | undefined;
  answerSha256: string | undefined;
  fullAnswer: string | null;
}

/** An item the operator said Go to in the session: decided (`operator-turn:<turn>`) but not executed yet (state approved or executing). */
function isDecidedInSession(item: { state: string; decidedBy?: string }): boolean {
  return (item.state === "approved" || item.state === "executing") && typeof item.decidedBy === "string" && item.decidedBy.startsWith("operator-turn:");
}

/** The items of a state file that wait for the operator (and those he decided in the session that are not executed yet), oldest first. */
export async function assistantItems(c: Context, deps: AssistantItemsDeps): Promise<Response> {
  const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
  if (!read.ok) {
    const failure = stateFailureResponse(read);
    return c.json(failure.body, failure.status);
  }
  if (read.state.itemsInvalid !== undefined) return c.json({ error: "leadwright_state_invalid", detail: read.state.itemsInvalid }, 502);
  const assistants = read.state.assistants ?? {};
  const outputs = read.state.outputsInvalid === undefined ? (read.state.outputs ?? {}) : {};
  const items: AssistantItemView[] = [];
  const now = Date.now();
  const messageRefs = new Map<string, string>(); // item id -> message key
  const watcherItems = new Map<string, WatcherItem>(); // WU 12
  const proposals = new Map<string, WorkProposal>(); // FR-01.82
  for (const [itemId, item] of Object.entries(read.state.items ?? {})) {
    if (item.kind === "learning_fold") continue;
    const inSession = isDecidedInSession(item);
    if (item.state !== "open" && !inSession) continue;
    const dailyBrake = dailyWakeBrake(item);
    if (dailyBrake && Date.parse(dailyBrake.resumesAt) <= now) continue;
    const output = (item.kind === "output_approval" || item.kind === "assistant_approval" || item.kind === "assistant_rejection") && item.ref !== undefined && Object.hasOwn(outputs, item.ref) ? outputs[item.ref] : undefined;
    if (item.kind === "message" && item.ref !== undefined) messageRefs.set(itemId, item.ref);
    if (item.kind === "task_proposal" && item.answerSha256 !== undefined) proposals.set(itemId, { requestId: item.ref, answerSha256: item.answerSha256, reason: item.reason });
    if (item.kind === "watcher_answer") {
      const kept = item.notice === true ? null : readKeptAnswer(deps.leadsRoot, item.assistant, itemId, { answerLength: item.answerLength, answerSha256: item.answerSha256 });
      watcherItems.set(itemId, { turnRef: item.ref ?? null, reason: item.reason, notice: item.notice, answerLength: item.answerLength, answerSha256: item.answerSha256, fullAnswer: kept });
    }
    items.push({
      itemId,
      kind: item.kind,
      rev: item.rev,
      assistantId: item.assistant,
      assistantName: Object.hasOwn(assistants, item.assistant) ? assistants[item.assistant].name : item.assistant,
      at: item.at,
      reason: item.reason ?? null,
      ...(dailyBrake ? { dailyWakeBrake: dailyBrake } : {}),
      outputName: output?.name ?? null,
      ...(output?.version ? { outputVersion: output.version } : {}),
      sessionTaskId: item.sessionTaskId ?? null,
      messageText: null,
      messageToName: null,
      watcher: null,
      work: null,
      decidedBy: inSession ? (item.decidedBy ?? null) : null,
      consentText: inSession ? (item.consentText ?? null) : null,
    });
  }
  items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.itemId.localeCompare(b.itemId));
  // FR-01.82: a work proposal shows the whole command it will run, or says that it cannot.
  if (proposals.size > 0) {
    const texts = workProposalTexts(deps.leadsRoot, proposals);
    for (const item of items) {
      const work = texts.get(item.itemId);
      if (work === undefined) continue;
      item.messageText = work.text;
      item.work = work.matches ? "startable" : "mismatch";
    }
  }
  if (messageRefs.size > 0) await attachMessages(c, deps, items, messageRefs, assistants);
  if (watcherItems.size > 0) await attachWatchers(deps.watchedSessions, items, watcherItems, assistants, read.state.watchedBy ?? {});
  const body: AssistantItemsView = { items };
  return c.json(body, 200);
}

/** Gives each open `watcher_answer` item its view (WU 12): the watcher's stage, the proposal, and whether its question is still open. */
async function attachWatchers(
  sessions: WatchedSessions | undefined,
  items: AssistantItemView[],
  watchers: Map<string, WatcherItem>,
  assistants: Record<string, { stage?: string; status?: string }>,
  watchedBy: Record<string, { assistant: string }>,
): Promise<void> {
  const unread: QuestionCheck = { question: "unknown", questionText: null, sessionTitle: null };
  let read = 0;
  // Newest first: answered items are never closed by Leadwright and are the oldest, so they must not use up the cap.
  for (const item of [...items].reverse()) {
    const w = watchers.get(item.itemId);
    if (w === undefined) continue;
    const raw = Object.hasOwn(assistants, item.assistantId) ? assistants[item.assistantId].stage : undefined;
    // The answer route sends only for the session's CURRENT, active watcher: any other assistant reads as having no stage (Approve cannot send).
    const current = item.sessionTaskId !== null && Object.hasOwn(watchedBy, item.sessionTaskId) && watchedBy[item.sessionTaskId].assistant === item.assistantId;
    const active = Object.hasOwn(assistants, item.assistantId) && assistants[item.assistantId].status === "active";
    const stage = current && active && (raw === "watches" || raw === "proposes" || raw === "acts") ? raw : null;
    // Reads are one after another and bounded; past the cap a session reads as unknown, which keeps its buttons.
    const check = read < WATCHED_SESSIONS_MAX ? await checkQuestion(sessions, item.sessionTaskId, w.turnRef) : unread;
    read += 1;
    item.watcher = watcherAnswerView({ reason: w.reason, notice: w.notice, answerLength: w.answerLength, answerSha256: w.answerSha256 }, stage, check, w.fullAnswer);
  }
}

/** Gives each open `message` item its text and its recipient's name, from the sender's `message list`. */
async function attachMessages(
  c: Context,
  deps: AssistantItemsDeps,
  items: AssistantItemView[],
  refs: Map<string, string>,
  assistants: Record<string, { name: string; status?: string }>,
): Promise<void> {
  const cliReads = deps.cliReads ?? createCliReadLimiter();
  const senders = [...new Set(items.filter((i) => refs.has(i.itemId)).map((i) => i.assistantId))].filter((id) => LEAD_ID_RE.test(id)).slice(0, MESSAGE_SENDERS_MAX);
  const contacts = new Map<string, Map<string, string>>();
  const bySender = new Map<string, Map<string, ReadMessage>>();
  // One after another: a poll holds one slot of the shared read limiter at a time, so it never starves the other CLI reads.
  for (const sender of senders) {
    const got = await readMessagesOf(c, { leadsRoot: deps.leadsRoot, leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot, runCli: deps.runCli, cliReads, timeoutMs: MESSAGE_READ_TIMEOUT_MS }, sender);
    if (got.ok) {
      bySender.set(sender, got.messages);
      contacts.set(sender, communicationContacts(assistants, sender));
    }
  }
  for (const item of items) {
    const key = refs.get(item.itemId);
    const message = key === undefined ? undefined : bySender.get(item.assistantId)?.get(key);
    // The item names its sender; a message that is not from it is not shown for it (an open item is the hold; Leadwright refuses a decision once the message is no longer open).
    if (message === undefined || message.from !== item.assistantId) continue;
    item.messageText = message.text;
    item.messageToName = contacts.get(item.assistantId)?.get(message.to) ?? null;
  }
}

/** `GET /api/org/assistant-items`; registered inside `createOrgApiRouter` (host allowlist + orgWriteGuard run first). */
export function registerAssistantItemsRoute(app: Hono, deps: AssistantItemsDeps): void {
  const full = { ...deps, cliReads: deps.cliReads ?? createCliReadLimiter() };
  // The list may start a Leadwright process (a held message's text), so it carries the same site guard as the CLI reads.
  app.get("/api/org/assistant-items", cliReadSiteGuard, (c) => assistantItems(c, full));
}
