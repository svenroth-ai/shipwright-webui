/*
 * routes/org-learnings.ts — fold an assistant's learnings and remind the
 * operator to (assistant-sessions WU 10; AS-16, decision 10: "fold learnings
 * only on the operator's click, the inbox reminds from 5 lines").
 *
 *   POST /api/org/leads/:leadId/learnings/list
 *     `leadwright learning list <id>` -> LearningListView: every line with its
 *     folded flag, `unfolded`, `listHash` (the fold's If-Match) and `remind`.
 *     No operator secret. A POST, not a GET: the command also reconciles
 *     Leadwright's one `learning_fold` item (a write into leadwright.json),
 *     and no new GET spawns the CLI. Registered by `routes/org.ts`, so the
 *     host allowlist and `orgWriteGuard` (no cross-site / same-site, JSON
 *     content type) run first.
 *   POST /api/org/leads/:leadId/learnings/fold   body { listHash }
 *     `leadwright learning fold <id> --if-match <listHash>` with the operator
 *     secret on stdin (`runLeadwrightOperatorCli`), behind the host allowlist,
 *     the operator-route guard (a trusted Origin, audited) and `orgWriteGuard`
 *     (JSON content type, no cross-site). A list that changed since
 *     the operator saw it is 412 `conflict`: Leadwright never folds a line
 *     the operator did not see. Mounted by `external-routes-wiring.ts`.
 *   GET /api/org/learning-fold-reminders
 *     The open `learning_fold` items of leadwright.json through B1's reader
 *     (no CLI): Leadwright keeps exactly one open per assistant while it has
 *     five or more unfolded lines (`lib/learning-fold-reminder.ts`), so the
 *     threshold is Leadwright's, never re-counted here. 404
 *     `leadwright_absent` without the state file (the presence signal); a
 *     damaged state file or items subtree is an error, never "no reminders".
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json` v1
 * (origin/main 320be4b, unit 10, #161), commands `learning list <id>` and
 * `learning fold <id> --if-match <listHash>`, replies `{ contractVersion, ok,
 * command, id, lines[{line, text, hash, valid, reason?, folded}], unfolded,
 * listHash, remind, item, ... }`; the reply's `path` (a host path) is never
 * forwarded. Item shape: vendored `leadwright-state.schema.json` `Item`.
 */

import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import { answerCliOutcome } from "../core/leadwright-cli-answer.js";
import { runLeadwrightCli, runLeadwrightOperatorCli, type LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { hostAllowlist } from "../external/org/_helpers.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import type { LearningCurrentView, LearningFoldReminderView, LearningFoldRemindersView, LearningLineView, LearningListView } from "../types/org-learnings.js";
import { cliReadKey, type CliReadLimiter } from "./org-cli-read-gate.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { orgWriteGuard } from "./org-write-guard.js";

/** Leadwright's line and list hash: 16 lowercase hex characters (`lib/learnings-lines.ts` LINE_HASH_RE). */
export const LIST_HASH_RE = /^[0-9a-f]{16}$/;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

interface ContextApproval { decisionId: string; learningDigest: string; contextId: string; revision: number }
interface ContextReview extends ContextApproval { text: string }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function contextApproval(raw: unknown, review = false): ContextApproval | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const {decisionId, learningDigest, contextId, revision} = value;
  if (Object.keys(value).length !== (review ? 5 : 4) || typeof decisionId !== "string" || !decisionId || decisionId.length > 200 ||
      typeof learningDigest !== "string" || !/^[0-9a-f]{64}$/.test(learningDigest) || typeof contextId !== "string" || !uuid.test(contextId) ||
      !isCount(revision) || revision === 0) return null;
  return {decisionId, learningDigest, contextId, revision};
}
function contextReviews(raw: unknown): ContextReview[] | null {
  if (!Array.isArray(raw) || raw.length > 1000) return null;
  const reviews: ContextReview[] = [];
  for (const value of raw) {
    const approval = contextApproval(value, true);
    if (!approval || typeof value.text !== "string" || !value.text || value.text.length > 3000) return null;
    reviews.push({...approval, text: value.text});
  }
  return reviews;
}

function pickLine(raw: unknown): LearningLineView | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { line, text, folded, valid, hash, archivedBy } = raw as Record<string, unknown>;
  if (!isCount(line) || line < 1 || typeof text !== "string" || typeof folded !== "boolean" || typeof valid !== "boolean") return null;
  if (typeof hash !== "string" || !LIST_HASH_RE.test(hash)) return null;
  if (archivedBy !== undefined && (typeof archivedBy !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(archivedBy) || !folded || !valid)) return null;
  return { line, text, hash, folded, valid, ...(archivedBy === undefined ? {} : { archivedBy }) };
}

/**
 * The lines a conflict (412) carries as they are now (`listBody` of Leadwright's `daemon/leadwright-cli-learnings.ts`:
 * `lines`, `unfolded`, `listHash`; no `remind`). Null when any field is missing: the 412 then goes without it.
 */
export function pickCurrentLearnings(current: Record<string, unknown>): LearningCurrentView | null {
  const { lines, unfolded, listHash } = current;
  if (!Array.isArray(lines) || !isCount(unfolded) || typeof listHash !== "string" || !LIST_HASH_RE.test(listHash)) return null;
  const picked = lines.map(pickLine);
  if (picked.some((l) => l === null)) return null;
  return { lines: picked as LearningLineView[], unfolded, listHash };
}

/** What every learnings call passes `answerCliOutcome`: its log tag and the conflict's current lines. */
export const LEARNING_ANSWER = { tag: "org-learnings", pickCurrent: pickCurrentLearnings } as const;

/** The list view of a `learning list` or `learning fold` reply, or null when a field is missing. */
export function pickLearningList(reply: LeadwrightCliReply): LearningListView | null {
  const { lines, unfolded, listHash, remind } = reply;
  if (!Array.isArray(lines) || !isCount(unfolded) || typeof listHash !== "string" || !LIST_HASH_RE.test(listHash) || typeof remind !== "boolean") return null;
  const picked = lines.map(pickLine);
  if (picked.some((line) => line === null)) return null;
  // Leadwright listed the lines but could not reconcile its reminder item: the Inbox may lag. Server log only.
  if (typeof reply.reminderError === "string") console.warn(`[org-learnings] Leadwright could not update the fold reminder: ${reply.reminderError.slice(0, 200)}`);
  return { lines: picked as LearningLineView[], unfolded, listHash, remind };
}

export interface LearningRouteDeps {
  leadsRoot: string;
  openSync?: LeadwrightStateReadDeps["openSync"];
  /** The configured Leadwright checkout; unset: list and fold answer 503. */
  leadwrightCheckoutRoot?: string;
  /** Test seam: the CLI client call (list). */
  runCli?: typeof runLeadwrightCli;
  /** The limiter the other CLI reads share (`org.ts` builds one): the list is coalesced per assistant and capped. */
  cliReads?: CliReadLimiter;
}

/** The open fold reminders of a state file, oldest first; archived or unknown assistants are left out. */
export function foldReminders(c: Context, deps: Pick<LearningRouteDeps, "leadsRoot" | "openSync">): Response {
  const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
  if (!read.ok) {
    const failure = stateFailureResponse(read);
    return c.json(failure.body, failure.status);
  }
  if (read.state.itemsInvalid !== undefined) return c.json({ error: "leadwright_state_invalid", detail: read.state.itemsInvalid }, 502);
  const assistants = read.state.assistants ?? {};
  const reminders: LearningFoldReminderView[] = [];
  for (const [itemId, item] of Object.entries(read.state.items ?? {})) {
    if (item.kind !== "learning_fold" || item.state !== "open") continue;
    const assistant = Object.hasOwn(assistants, item.assistant) ? assistants[item.assistant] : undefined;
    if (assistant === undefined || assistant.status === "archived") continue;
    reminders.push({ itemId, assistantId: item.assistant, assistantName: assistant.name, at: item.at });
  }
  reminders.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.itemId.localeCompare(b.itemId));
  const body: LearningFoldRemindersView = { reminders };
  return c.json(body, 200);
}

/** The list route and the reminder read; registered inside `createOrgApiRouter` (host allowlist + orgWriteGuard). */
export function registerLearningRoutes(app: Hono, deps: LearningRouteDeps): void {
  app.post("/api/org/leads/:leadId/learnings/list", async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    const args = ["learning", "list", id];
    const run = deps.runCli ?? runLeadwrightCli;
    const call = () => run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot });
    // One run per assistant at a time and a global cap (WU 14C): the list spawns the CLI on every call.
    const slot = deps.cliReads === undefined ? { ok: true as const, value: await call() } : await deps.cliReads.run(cliReadKey(args), call);
    if (!slot.ok) return c.json({ error: "leadwright_busy", retryable: true }, 429);
    const read = answerCliOutcome(c, slot.value, args, pickLearningList, LEARNING_ANSWER);
    return read.ok ? c.json(read.value, 200) : read.response;
  });

  app.get("/api/org/learning-fold-reminders", (c) => foldReminders(c, deps));
}

export interface LearningFoldRouterDeps {
  leadsRoot: string;
  /** The injectable open the rest of the org router reads the state file with. */
  openSync?: LeadwrightStateReadDeps["openSync"];
  honoHost: string;
  leadwrightCheckoutRoot: string | undefined;
  /** The operator-route guard (`createOperatorRouteGuard`), built on the CORS policy and the shared audit sink. */
  operatorGuard: MiddlewareHandler;
  /** Test seam: the operator CLI call. */
  runOperatorCli?: typeof runLeadwrightOperatorCli;
}

/**
 * The fold route. Its own guards (host allowlist, the operator-route guard,
 * then orgWriteGuard, the same order as the approval routes so every refusal
 * a caller can provoke is audited) run on the route itself: it is mounted
 * before the `/api/org/*` middleware of `createOrgApiRouter`, which therefore
 * does not run first.
 */
export function registerLearningFoldRoute(app: Hono, deps: LearningFoldRouterDeps): void {
  const capBody = bodyLimit({ maxSize: 1024, onError: (c) => c.json({ error: "body_too_large" }, 413) });
  const guards = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard, capBody);
  app.post("/api/org/leads/:leadId/learnings/reconcile", guards, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    const body = await c.req.json().catch(() => null);
    const reconfirm = body && Object.hasOwn(body, "reconfirm") ? contextApproval(body.reconfirm) : undefined;
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== (reconfirm ? 1 : 0) || reconfirm === null) return c.json({ error: "invalid_body" }, 400);
    const args = ["learning", "reconcile", id, "--stdin"];
    const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
    const outcome = await run(deps.leadwrightCheckoutRoot, args,
      { leadsRoot: deps.leadsRoot, requiredCommandUsage: "learning reconcile <id> --stdin",
        ...(reconfirm ? { input: { reconfirm }, requiredAssistantChatVersion: 1 } : {}) });
    const read = answerCliOutcome(c, outcome, args, (reply) => {
      if (reply.id !== id || !isCount(reply.promoted) || !isCount(reply.pending) || !isCount(reply.tooLong) || reply.tooLong > reply.pending) return null;
      const reviews = reply.contextReviews === undefined ? undefined : contextReviews(reply.contextReviews);
      if (reviews === null) return null;
      return { promoted: reply.promoted, pending: reply.pending, tooLong: reply.tooLong, ...(reviews ? { contextReviews: reviews } : {}) };
    },
      { ...LEARNING_ANSWER, write: true });
    return read.ok ? c.json(read.value, 200) : read.response;
  });

  app.post("/api/org/leads/:leadId/learnings/fold", guards, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_body" }, 400);
    }
    const listHash = typeof body === "object" && body !== null ? (body as { listHash?: unknown }).listHash : undefined;
    if (typeof listHash !== "string" || !LIST_HASH_RE.test(listHash)) return c.json({ error: "invalid_list_hash" }, 400);
    const args = ["learning", "fold", id, "--if-match", listHash];
    const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
    const outcome = await run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot });
    const read = answerCliOutcome(c, outcome, args, pickLearningList, { ...LEARNING_ANSWER, write: true });
    return read.ok ? c.json(read.value, 200) : read.response;
  });
}
