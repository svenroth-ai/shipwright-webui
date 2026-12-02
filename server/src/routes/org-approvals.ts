/*
 * routes/org-approvals.ts — the operator's approvals through Leadwright's CLI
 * and the Inbox's list of what waits for the operator (assistant-sessions WU
 * 6; AS-15, AS-19, decision 8).
 *
 *   GET  /api/org/assistant-items
 *     The open items of leadwright.json through B1's reader (no CLI), except
 *     `learning_fold`: WU 10's `GET /api/org/learning-fold-reminders` already
 *     shows those, so a reminder is never listed or counted twice. 404
 *     `leadwright_absent` without the state file (the presence signal); a
 *     damaged state file or items subtree is an error, never "nothing waits".
 *     Registered by `routes/org.ts` (host allowlist + orgWriteGuard first).
 *   POST /api/org/items/:itemId/approve   body { reason? }
 *   POST /api/org/items/:itemId/decline   body { reason }   (a reason is required)
 *     `leadwright item approve|decline <id> [--reason=<text>]`, operator only.
 *   POST /api/org/outputs/:outputId/confirm   body { reason? }
 *     `leadwright output confirm <id> [--reason=<text>]`: the operator's confirm of an
 *     assistant's approval (`assistant_approval`).
 *   POST /api/org/leads/:leadId/trust   body { approver, trusted }
 *     `leadwright state trust set|clear <id> --approver <approver>`. With
 *     fewer than 10 approvals confirmed unchanged Leadwright switches trust
 *     on anyway and returns a warning; it is passed on, never a block.
 *     `trust set` needs `Sec-Fetch-Site: same-origin` (operator decision
 *     2026-12-02): without it 403 `operator_route_refused` /
 *     `sec_fetch_site_missing`, audited, before the CLI runs.
 *
 * The four POSTs run behind the host allowlist, the operator-route guard (a
 * trusted Origin, an exact own Origin when Sec-Fetch-Site is absent, audited
 * with the User-Agent), `orgWriteGuard` (JSON content type, no cross-site) and
 * an 8 KB body limit (413 `body_too_large` before the body is buffered),
 * mounted by `external-routes-wiring.ts` on the SAME
 * guard and audit sink as the start and fold routes. The operator secret goes
 * to the CLI on stdin only (`runLeadwrightOperatorCli`); the browser never
 * sees it, the CLI's stderr or a host path in a success reply: each reply is
 * projected to the fields in `types/org-items.ts`. A refusal reaches the
 * browser as its status, error code and Leadwright's own message (a reason
 * the operator needs: "an assistant's approval", "only the approver"), never
 * a conflict's `current` record or a validation's `problems` (WU 14D). A
 * reply that does not name the command asked, lacks a field or does not read
 * as asked (an approve whose item is not `approved`, a trust `set` that is
 * not trusted) is 502 `leadwright_reply_invalid` with `outcomeUnknown: true`:
 * the write may have run, so re-read before retrying.
 *
 * Contract consumed: Leadwright `schemas/leadwright-cli-contract.json` v1
 * (origin/main 99da696, unit 6 #172): `item approve|decline <item id>
 * [--reason <text>]` -> { id, kind, item, output?, result?, event, ... };
 * `output confirm <id> [--reason <text>]` -> { id, output, result, item, event, ... };
 * `state trust set|clear <id> --approver <approver>` -> { id, approver,
 * trusted, changed, assistant, confirmedUnchanged, warning? }. Item shape:
 * vendored `leadwright-state.schema.json` `Item`.
 */

import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import {
  leadwrightCliHttp,
  runLeadwrightOperatorCli,
  type LeadwrightCliOutcome,
  type LeadwrightCliReply,
} from "../core/leadwright-cli-client.js";
import { readLeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { hostAllowlist, LEAD_ID_RE } from "../external/org/_helpers.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import type { AssistantItemView, AssistantItemsView, ItemDecisionView, OutputConfirmView, TrustView } from "../types/org-items.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { refuseWithoutFetchMetadata } from "../lib/operator-route-guard.js";
import { orgWriteGuard } from "./org-write-guard.js";

/** An item or output key (Leadwright's record key pattern): starts alphanumeric, so it never reads as an option. */
export const RECORD_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const REASON_MAX = 2000;
/** Leadwright's reason rule: one of these characters anywhere makes the reason invalid (a code-point check, not a regex literal, so no control or separator character sits in this source). */
function hasForbiddenChar(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (
      (cp <= 0x08) ||
      cp === 0x0b ||
      cp === 0x0c ||
      (cp >= 0x0e && cp <= 0x1f) ||
      (cp >= 0x7f && cp <= 0x9f) ||
      cp === 0x2028 ||
      cp === 0x2029 ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2066 && cp <= 0x2069)
    ) {
      return true;
    }
  }
  return false;
}
const WARNING_MAX = 300;
/** A decision body is a reason of at most 2000 characters: anything past 8 KB is refused (413) before it is buffered. */
const MAX_BODY_BYTES = 8 * 1024;

export interface AssistantItemsDeps {
  leadsRoot: string;
  openSync?: LeadwrightStateReadDeps["openSync"];
}

/** The open items of a state file that wait for the operator, oldest first. */
export function assistantItems(c: Context, deps: AssistantItemsDeps): Response {
  const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
  if (!read.ok) {
    const failure = stateFailureResponse(read);
    return c.json(failure.body, failure.status);
  }
  if (read.state.itemsInvalid !== undefined) return c.json({ error: "leadwright_state_invalid", detail: read.state.itemsInvalid }, 502);
  const assistants = read.state.assistants ?? {};
  const outputs = read.state.outputsInvalid === undefined ? (read.state.outputs ?? {}) : {};
  const items: AssistantItemView[] = [];
  for (const [itemId, item] of Object.entries(read.state.items ?? {})) {
    if (item.state !== "open" || item.kind === "learning_fold") continue;
    const output = (item.kind === "output_approval" || item.kind === "assistant_approval") && item.ref !== undefined && Object.hasOwn(outputs, item.ref) ? outputs[item.ref] : undefined;
    items.push({
      itemId,
      kind: item.kind,
      assistantId: item.assistant,
      assistantName: Object.hasOwn(assistants, item.assistant) ? assistants[item.assistant].name : item.assistant,
      at: item.at,
      reason: item.reason ?? null,
      outputName: output?.name ?? null,
      sessionTaskId: item.sessionTaskId ?? null,
    });
  }
  items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.itemId.localeCompare(b.itemId));
  const body: AssistantItemsView = { items };
  return c.json(body, 200);
}

/** `GET /api/org/assistant-items`; registered inside `createOrgApiRouter` (host allowlist + orgWriteGuard run first). */
export function registerAssistantItemsRoute(app: Hono, deps: AssistantItemsDeps): void {
  app.get("/api/org/assistant-items", (c) => assistantItems(c, deps));
}

export interface ApprovalRouterDeps {
  leadsRoot: string;
  honoHost: string;
  leadwrightCheckoutRoot: string | undefined;
  /** The operator-route guard (`createOperatorRouteGuard`), built on the CORS policy and the shared audit sink. */
  operatorGuard: MiddlewareHandler;
  openSync?: LeadwrightStateReadDeps["openSync"];
  /** Test seam: the operator CLI call. */
  runOperatorCli?: typeof runLeadwrightOperatorCli;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

type Picked<T> = { ok: true; value: T } | { ok: false; response: Response };

/** The JSON object body of a request, `{}` for an empty one; a body that is not one object is 400. */
async function readBody(c: Context): Promise<Picked<Record<string, unknown>>> {
  const text = await c.req.text();
  if (text.trim() === "") return { ok: true, value: {} };
  try {
    const value: unknown = JSON.parse(text);
    if (isObject(value)) return { ok: true, value };
  } catch {
    // fall through
  }
  return { ok: false, response: c.json({ error: "invalid_body" }, 400) };
}

/** The optional reason of a body: absent/blank is `undefined`; a bad one is 400 `invalid_reason`. */
function readReason(c: Context, body: Record<string, unknown>, required: boolean): Picked<string | undefined> {
  const raw = body.reason;
  const text = typeof raw === "string" ? raw.trim() : raw === undefined || raw === null ? "" : null;
  if (text === null || text.length > REASON_MAX || hasForbiddenChar(text)) return { ok: false, response: c.json({ error: "invalid_reason" }, 400) };
  if (text === "") return required ? { ok: false, response: c.json({ error: "reason_required" }, 400) } : { ok: true, value: undefined };
  return { ok: true, value: text };
}

/** Leadwright must be set up (a state file exists): the Leadwright features are absent, not broken, without it. */
function requireLeadwright(c: Context, deps: ApprovalRouterDeps): Response | null {
  const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
  if (read.ok) return null;
  const failure = stateFailureResponse(read);
  return c.json(failure.body, failure.status);
}

/** One operator CLI call, answered as the browser sees it: a refusal as its status and Leadwright's message, a success projected by `pick`. */
async function operatorCall<T>(
  c: Context,
  deps: ApprovalRouterDeps,
  args: string[],
  pick: (reply: LeadwrightCliReply) => T | null,
): Promise<Response> {
  const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  const outcome: LeadwrightCliOutcome = await run(deps.leadwrightCheckoutRoot, args, { leadsRoot: deps.leadsRoot });
  if (outcome.kind !== "ok") {
    const http = leadwrightCliHttp(outcome);
    if (outcome.kind === "refused") console.warn(`[org-approvals] leadwright ${args.slice(0, 2).join(" ")} refused (${outcome.exit})`);
    // A conflict's `current` (the record as it is now) and a validation's `problems` are Leadwright's raw state and
    // may name host paths; the buttons need neither (they re-read the list), so they stay on the server (WU 14D).
    const { current: _current, problems: _problems, ...body } = http.body;
    return c.json(body, http.status);
  }
  const value = pick(outcome.reply);
  if (value === null) {
    console.warn(`[org-approvals] leadwright ${args.slice(0, 2).join(" ")} gave an unexpected reply`);
    return c.json({ error: "leadwright_reply_invalid", outcomeUnknown: true }, 502); // the write may have committed: re-read before retrying
  }
  return c.json(value, 200);
}

/** The item state each verb must leave: an approve that reads declined (or the reverse) is not trusted (502, re-read). */
const DECIDED_STATE = { approve: "approved", decline: "declined" } as const;

function pickDecision(id: string, verb: "approve" | "decline"): (reply: LeadwrightCliReply) => ItemDecisionView | null {
  return (reply) => {
    const item = reply.item;
    const kind = str(reply.kind);
    const state = DECIDED_STATE[verb];
    if (reply.id !== id || kind === null || !isObject(item) || item.state !== state) return null;
    return { id, kind, state, result: str(reply.result), outputStatus: isObject(reply.output) ? str(reply.output.status) : null };
  };
}

function pickConfirm(id: string): (reply: LeadwrightCliReply) => OutputConfirmView | null {
  return (reply) => {
    const result = str(reply.result);
    if (reply.id !== id || result === null) return null;
    return { id, result, outputStatus: isObject(reply.output) ? str(reply.output.status) : null };
  };
}

function pickTrust(id: string, approver: string, requested: boolean): (reply: LeadwrightCliReply) => TrustView | null {
  return (reply) => {
    const { trusted, changed, confirmedUnchanged, warning } = reply;
    // The switch must read as asked: a `set` answered trusted:false (or the reverse) is not trusted (502, re-read).
    if (reply.id !== id || reply.approver !== approver || trusted !== requested || typeof changed !== "boolean") return null;
    if (typeof confirmedUnchanged !== "number" || !Number.isInteger(confirmedUnchanged) || confirmedUnchanged < 0) return null;
    return { id, approver, trusted, changed, confirmedUnchanged, warning: typeof warning === "string" ? warning.slice(0, WARNING_MAX) : null };
  };
}

/**
 * The four operator POSTs. Their own guards (host allowlist, the operator-route guard (so every refusal is audited),
 * then orgWriteGuard, whose 415 rule stays) run on each route: they are mounted before
 * the `/api/org/*` middleware of `createOrgApiRouter`, which therefore does
 * not run first.
 */
export function registerApprovalRoutes(app: Hono, deps: ApprovalRouterDeps): void {
  const capBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: "body_too_large" }, 413) });
  const guards = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard, capBody);

  const decide = (verb: "approve" | "decline") =>
    app.post(`/api/org/items/:itemId/${verb}`, guards, async (c) => {
      const id = c.req.param("itemId");
      if (!RECORD_KEY_RE.test(id)) return c.json({ error: "invalid_item_id" }, 400);
      const body = await readBody(c);
      if (!body.ok) return body.response;
      const reason = readReason(c, body.value, verb === "decline");
      if (!reason.ok) return reason.response;
      const absent = requireLeadwright(c, deps);
      if (absent !== null) return absent;
      const args = ["item", verb, id, ...(reason.value === undefined ? [] : [`--reason=${reason.value}`])];
      return operatorCall(c, deps, args, pickDecision(id, verb));
    });
  decide("approve");
  decide("decline");

  app.post("/api/org/outputs/:outputId/confirm", guards, async (c) => {
    const id = c.req.param("outputId");
    if (!RECORD_KEY_RE.test(id)) return c.json({ error: "invalid_output_id" }, 400);
    const body = await readBody(c);
    if (!body.ok) return body.response;
    const reason = readReason(c, body.value, false);
    if (!reason.ok) return reason.response;
    const absent = requireLeadwright(c, deps);
    if (absent !== null) return absent;
    return operatorCall(c, deps, ["output", "confirm", id, ...(reason.value === undefined ? [] : [`--reason=${reason.value}`])], pickConfirm(id));
  });

  app.post("/api/org/leads/:leadId/trust", guards, async (c) => {
    const id = c.req.param("leadId");
    // Without leadwright.json the switch is absent (404 `leadwright_absent`), like approve/decline/confirm (WU 14D).
    const absent = requireLeadwright(c, deps);
    if (absent !== null) return absent;
    const gate = requireChartLead(c, id, { leadsRoot: deps.leadsRoot, openSync: deps.openSync });
    if (!gate.ok) return gate.response;
    const body = await readBody(c);
    if (!body.ok) return body.response;
    const { approver, trusted } = body.value;
    if (typeof approver !== "string" || !LEAD_ID_RE.test(approver) || approver === "you" || typeof trusted !== "boolean") {
      return c.json({ error: "invalid_trust_request" }, 400);
    }
    // Operator decision 2026-12-02: `trust set` permanently removes the human confirm, so it never rides on the
    // Origin alone (plain http); it needs the browser's own `Sec-Fetch-Site: same-origin`. `clear` is the safe way back.
    if (trusted) {
      const refused = refuseWithoutFetchMetadata(c);
      if (refused !== undefined) return refused;
    }
    return operatorCall(c, deps, ["state", "trust", trusted ? "set" : "clear", id, "--approver", approver], pickTrust(id, approver, trusted));
  });
}
