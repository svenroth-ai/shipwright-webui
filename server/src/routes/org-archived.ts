/*
 * routes/org-archived.ts — the Org page's archived assistants and their
 * restore (assistant-sessions WU 14A, AS-18, brief 2a.13). Registered by
 * `routes/org.ts`, so the host allowlist and `orgWriteGuard` (cross-site
 * refusal, JSON-only POST) in front of `/api/org/*` apply unchanged.
 *
 *   GET /api/org/archived
 *     Every archived assistant (id, name, stage, rev) from WU B1's reader,
 *     sorted by name. No CLI call. An archived assistant is off the chart;
 *     its history stays where it was.
 *   GET /api/org/archived/:id/restore-preview
 *     `leadwright state restore <id> --preview` -> the stage it comes back
 *     with and the assistants that wake on its output, by id and name. Runs
 *     a process, so it sits behind `org-cli-read-gate.ts` (cross-site and
 *     same-site refused, one run per id, a global cap).
 *   POST /api/org/archived/:id/restore   body { rev }
 *     `leadwright state restore <id> --if-match <rev>` with the operator
 *     secret on stdin (`runLeadwrightOperatorCli`), behind the operator-route
 *     guard (`lib/operator-route-guard.ts`: Sec-Fetch-Site same-origin and a
 *     trusted Origin). Without that guard wired the route answers 503 and
 *     runs nothing. Leadwright sets the assistant inactive with its old
 *     stage; a record that changed since the page read it answers 412.
 *
 * Every route first checks with the reader that the id is an archived
 * assistant (400 malformed, 404 unknown, 409 `not_archived`), so the CLI
 * never sees an id that could read as an option. Refusals reach the browser
 * as status, code and a slug reason only: the CLI's free text can name host
 * paths and stays in the server log.
 */

import type { Context, Hono, MiddlewareHandler } from "hono";

import { readLeadwrightState, type AssistantStage, type LeadwrightState, type LeadwrightStateReadDeps } from "../core/leadwright-state-reader.js";
import { leadwrightCliHttp, runLeadwrightCli, runLeadwrightOperatorCli, type LeadwrightCliReply } from "../core/leadwright-cli-client.js";
import { LEAD_ID_RE } from "../external/org/_helpers.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import { cliRead } from "./org-assistant.js";
import { cliReadSiteGuard, type CliReadLimiter } from "./org-cli-read-gate.js";
import type { ArchivedAssistantsResponse, RestorePreviewView, RestoreResultView } from "../types/org.js";

export interface ArchivedRouteDeps {
  leadsRoot: string;
  openSync?: LeadwrightStateReadDeps["openSync"];
  leadwrightCheckoutRoot?: string;
  /** Shared with the assistant page's CLI reads (`org.ts`). */
  cliReads: CliReadLimiter;
  /** `createOperatorRouteGuard` on the server's trusted-origin policy; unset: restore answers 503. */
  operatorRouteGuard?: MiddlewareHandler;
  /** Test seams. */
  runCli?: typeof runLeadwrightCli;
  runOperatorCli?: typeof runLeadwrightOperatorCli;
}

const STAGES: readonly AssistantStage[] = ["watches", "proposes", "acts"];
const REASON_SLUG = /^[a-z0-9-]{1,64}$/;

function isStage(value: unknown): value is AssistantStage {
  return typeof value === "string" && (STAGES as readonly string[]).includes(value);
}

type ArchivedGate = { ok: true; state: LeadwrightState } | { ok: false; response: Response };

/** The id must name an archived assistant in the state file as it is now. */
function requireArchived(c: Context, id: string, deps: ArchivedRouteDeps): ArchivedGate {
  if (!LEAD_ID_RE.test(id)) return { ok: false, response: c.json({ error: "invalid_lead_id" }, 400) };
  const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
  if (!read.ok) {
    const failure = stateFailureResponse(read);
    return { ok: false, response: c.json(failure.body, failure.status) };
  }
  const assistants = read.state.assistants ?? {};
  if (!Object.hasOwn(assistants, id)) return { ok: false, response: c.json({ error: "unknown_lead" }, 404) };
  if (assistants[id].status !== "archived") return { ok: false, response: c.json({ error: "not_archived" }, 409) };
  return { ok: true, state: read.state };
}

function nameOf(state: LeadwrightState, id: string): string {
  const assistants = state.assistants ?? {};
  return Object.hasOwn(assistants, id) ? assistants[id].name : id;
}

function pickPreview(reply: LeadwrightCliReply): { stage: AssistantStage; subscribers: string[] } | null {
  const { stage, subscribers, statusAfterRestore } = reply;
  if (!isStage(stage) || statusAfterRestore !== "inactive") return null;
  if (!Array.isArray(subscribers) || !subscribers.every((s) => typeof s === "string")) return null;
  return { stage, subscribers: subscribers as string[] };
}

export function registerArchivedRoutes(app: Hono, deps: ArchivedRouteDeps): void {
  app.get("/api/org/archived", (c) => {
    const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
    if (!read.ok) {
      const failure = stateFailureResponse(read);
      return c.json(failure.body, failure.status);
    }
    const archived = Object.entries(read.state.assistants ?? {})
      .filter(([, a]) => a.status === "archived")
      .map(([id, a]) => ({ id, name: a.name, stage: a.stage ?? "watches", rev: a.rev }))
      .sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
    const body: ArchivedAssistantsResponse = { archived };
    return c.json(body, 200);
  });

  app.get("/api/org/archived/:leadId/restore-preview", cliReadSiteGuard, async (c) => {
    const id = c.req.param("leadId");
    const gate = requireArchived(c, id, deps);
    if (!gate.ok) return gate.response;
    const read = await cliRead(c, deps, ["state", "restore", id, "--preview"], pickPreview);
    if (!read.ok) return read.response;
    const gated = (gate.state.assistants ?? {})[id];
    // A caller that joined a shared preview run may hold a newer rev than the run's stage (archived ->
    // restored -> stage changed -> archived again while one preview was in flight; WU 9B, from the 14A doubt
    // review). The rev below pairs with the stage only when both describe the same record: otherwise the
    // watches fast path could skip the proposes/acts confirmation. 409, the page asks again.
    if ((gated.stage ?? "watches") !== read.value.stage) return c.json({ error: "changed_meanwhile", retryable: true }, 409);
    const body: RestorePreviewView = {
      id,
      // From the reader's check just before the CLI ran (the preview reply carries no rev). A write in
      // between makes the restore answer 412, which the page shows as "changed, try again".
      rev: gated.rev,
      stage: read.value.stage,
      subscribers: read.value.subscribers.map((sid) => ({ id: sid, name: nameOf(gate.state, sid) })),
    };
    return c.json(body, 200);
  });

  const operatorGuard: MiddlewareHandler =
    deps.operatorRouteGuard ?? (async (c) => c.json({ error: "operator_route_unavailable" }, 503));

  app.post("/api/org/archived/:leadId/restore", operatorGuard, async (c) => {
    const id = c.req.param("leadId");
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_body" }, 400);
    }
    const rev = (body as { rev?: unknown } | null)?.rev;
    if (typeof rev !== "number" || !Number.isSafeInteger(rev) || rev < 1) return c.json({ error: "invalid_rev" }, 400);
    const gate = requireArchived(c, id, deps);
    if (!gate.ok) return gate.response;

    const run = deps.runOperatorCli ?? runLeadwrightOperatorCli;
    const outcome = await run(deps.leadwrightCheckoutRoot, ["state", "restore", id, "--if-match", String(rev)], { leadsRoot: deps.leadsRoot });
    if (outcome.kind !== "ok") {
      const http = leadwrightCliHttp(outcome);
      if (outcome.kind === "refused") console.warn(`[org-archived] leadwright state restore refused: ${String(outcome.reply.error?.message ?? "").slice(0, 300)}`);
      const rawReason = http.body.reason ?? (outcome.kind === "refused" ? outcome.reply.error?.reason : undefined);
      const reason = typeof rawReason === "string" && REASON_SLUG.test(rawReason) ? rawReason : undefined;
      // A failure Leadwright says was applied changed the file too: the page must re-read either way.
      const unknown = http.body.outcomeUnknown === true || http.body.applied === true ? { outcomeUnknown: true } : {};
      return c.json({ error: http.body.error, ...(reason !== undefined ? { reason } : {}), ...unknown }, http.status);
    }
    const assistant = outcome.reply.assistant as { status?: unknown; stage?: unknown } | undefined;
    if (outcome.reply.id !== id || assistant?.status !== "inactive" || !isStage(assistant.stage ?? "watches")) {
      console.warn("[org-archived] leadwright state restore gave an unexpected reply");
      // Exit 0 means the write most likely happened: the page must re-read rather than trust its old list.
      return c.json({ error: "leadwright_reply_invalid", outcomeUnknown: true }, 502);
    }
    const result: RestoreResultView = { id, status: "inactive", stage: (assistant.stage ?? "watches") as AssistantStage };
    return c.json(result, 200);
  });
}
