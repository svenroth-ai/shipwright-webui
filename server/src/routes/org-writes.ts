/*
 * routes/org-writes.ts — the plain surface's two `:leadId`-independent-vs-
 * dependent "action" writes (as opposed to the charter PUT's document
 * write, which stays in `org.ts`), split out once the countersign route
 * pushed `org.ts` over the 300-line convention. Both mirror a secret-gated
 * twin's contract exactly via a shared core — same validation, same status
 * mapping, same lock/mutate action — never a second implementation:
 *
 *   POST /api/org/leads/:leadId/beat-register/release — the SECOND browser
 *     write (iterate-2026-09-06-org-lead-staleness-register, FR-04.41), via
 *     `handleReleaseRequest` (`beat-register-release-request.ts`). Gated by
 *     `requireChartLead` BEFORE body parsing (finding #11) — an
 *     unregistered leadId never reaches the register at all.
 *   POST /api/org/decisions/countersign — the THIRD browser write
 *     (iterate-2026-09-06-decisions-proposed-countersign), via
 *     `handleCountersignRequest` (`countersign-request.ts`). Not
 *     lead-scoped (no `:leadId` path segment — the request body's own
 *     `{timestamp, leadId}` pair identifies the proposal), so it carries no
 *     `requireChartLead` gate. The shared decision core checks stored ownership
 *     against the registry under the decision lock and uses allowlist-resolved paths.
 */

import type { Hono, MiddlewareHandler } from "hono";
import { runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";

import type { OrgFileWriteDeps } from "../external/org/file-write.js";
import type { BeatRegisterLockOptions } from "../external/org/beat-register-release-core.js";
import { handleReleaseRequest } from "../external/org/beat-register-release-request.js";
import { handleCountersignRequest } from "../external/org/countersign-request.js";
import { handleRejectRequest } from "../external/org/reject-request.js";
import { rejectedKeys, type RejectedKey } from "../external/org/decisions-audit.js";
import { LEAD_ID_RE } from "../external/org/_helpers.js";
import { MAX_QUOTE_INPUT_CHARS, resolveRecordEvidence } from "../external/org/decision-record-evidence.js";
import { MAX_POINTER_CHARS } from "../external/org/proposed-evidence-pointer.js";
import { requireChartLead } from "./org-chart-lead-guard.js";

export interface OrgWriteActionsDeps {
  leadsRoot: string;
  leadwrightCheckoutRoot?: string;
  operatorGuard?: MiddlewareHandler;
  runOperatorCli?: typeof runLeadwrightOperatorCli;
  lstatSync?: OrgFileWriteDeps["lstatSync"];
  withDecisionsLock?: OrgFileWriteDeps["withDecisionsLock"];
  now?: () => Date;
  /** Beat-register release lock tuning — defaults to the same
   *  `DEFAULT_LOCK_OPTIONS` the secret-gated release route uses. */
  releaseLockOptions?: BeatRegisterLockOptions;
}

export function registerOrgWriteActions(app: Hono, deps: OrgWriteActionsDeps): void {
  const { leadsRoot } = deps;

  app.post("/api/org/leads/:leadId/beat-register/release", async (c) => {
    const leadId = c.req.param("leadId");
    const gate = requireChartLead(c, leadId, { leadsRoot });
    if (!gate.ok) return gate.response;

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }

    // `handleReleaseRequest` owns the `lstatSync`/`lockOptions`/`now`
    // defaulting itself (external-review fix, GLM: two independent
    // defaulting sites for the same deps is the drift risk finding #5
    // already extracted this function to prevent) — pass deps through
    // unresolved.
    const result = await handleReleaseRequest(
      { leadsRoot, lstatSync: deps.lstatSync, lockOptions: deps.releaseLockOptions, now: deps.now },
      leadId,
      body,
    );
    return c.json(result.body, result.status);
  });

  app.post("/api/org/decisions/countersign", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }

    // `handleCountersignRequest` owns the `lstatSync`/`withDecisionsLock`
    // defaulting itself, same rationale as `handleReleaseRequest` above.
    const result = await handleCountersignRequest(
      { leadsRoot, lstatSync: deps.lstatSync, withDecisionsLock: deps.withDecisionsLock, validateLearningContext: async (leadId,context) => {
        let permitted = false;
        if (!deps.operatorGuard || !deps.leadwrightCheckoutRoot) return false;
        await deps.operatorGuard(c,async()=>{
          const outcome = await (deps.runOperatorCli ?? runLeadwrightOperatorCli)(deps.leadwrightCheckoutRoot,["assistant","chat"],{
            leadsRoot,requiredCommandUsage:"assistant chat --stdin",requiredAssistantChatVersion:1,input:{chat:{action:"list",assistantId:leadId}},
          });
          if (outcome.kind !== "ok") return;
          const reply = outcome.reply.chat as {contexts?: {contextId?:unknown;revision?:unknown;assistantIds?:unknown}[]} | undefined;
          permitted = Array.isArray(reply?.contexts) && reply.contexts.some(item=>item.contextId===context.contextId && item.revision===context.revision && Array.isArray(item.assistantIds) && item.assistantIds.includes(leadId));
        });
        return permitted;
      } },
      body,
    );
    if (result.status === 200 && result.body.learning === true && deps.operatorGuard && deps.leadwrightCheckoutRoot) {
      const leadId = (body as { leadId: string }).leadId; // validated by the shared countersign handler
      let recovered = false;
      await deps.operatorGuard(c, async () => {
        try {
          const outcome = await (deps.runOperatorCli ?? runLeadwrightOperatorCli)(deps.leadwrightCheckoutRoot, ["learning", "reconcile", leadId, "--stdin"],
            { leadsRoot, requiredCommandUsage: "learning reconcile <id> --stdin" });
          recovered = outcome.kind === "ok" && outcome.reply.id === leadId && outcome.reply.pending === 0;
        } catch { /* the decision is already durable; recovery is retryable */ }
      });
      return c.json({ ...result.body, learningRecovery: recovered ? "complete" : "pending" }, result.status);
    }
    return c.json(result.body, result.status);
  });

  // W3: reject a proposed entry. Same lock + allowlist-resolved paths as countersign.
  app.post("/api/org/decisions/reject", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    const result = await handleRejectRequest(
      { leadsRoot, lstatSync: deps.lstatSync, withDecisionsLock: deps.withDecisionsLock, now: deps.now },
      body,
    );
    return c.json(result.body, result.status);
  });

  // W3: decision keys already rejected per lead - the client marks a new
  // proposal carrying one of them as a repeat. Read-only.
  app.get("/api/org/decisions/rejected-keys", (c) => {
    const ids = (c.req.query("leadIds") ?? "").split(",").filter((id) => id.length > 0).slice(0, 50);
    const byLead: Record<string, RejectedKey[]> = {};
    for (const id of ids) {
      if (!LEAD_ID_RE.test(id)) continue; // one bad id (lead-written file) must not drop the others' hints
      try {
        byLead[id] = rejectedKeys({ leadsRoot, lstatSync: deps.lstatSync }, id);
      } catch {
        byLead[id] = []; // an unreadable audit file must not hide the proposals list
      }
    }
    return c.json({ byLead });
  });

  // iterate-2026-11-28-decision-record-evidence: does the lead's quote occur in the operator's own reject reason or
  // countersign note? Read-only; a POST so the quote stays out of URLs and logs, and so the write guard (same-site,
  // JSON) applies. The words come back only when the quote is confirmed (`decision-record-evidence.ts`).
  app.post("/api/org/decisions/record-evidence", async (c) => {
    c.header("Cache-Control", "no-store");
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    const { pointer, quote } = (body ?? {}) as { pointer?: unknown; quote?: unknown };
    if (typeof pointer !== "string" || pointer.length === 0 || pointer.length > MAX_POINTER_CHARS) return c.json({ error: "pointer_invalid" }, 400);
    if (typeof quote !== "string" || quote.length > MAX_QUOTE_INPUT_CHARS) return c.json({ error: "quote_invalid" }, 400);
    const result = resolveRecordEvidence({ leadsRoot }, pointer, quote);
    if (result === null) return c.json({ error: "pointer_invalid" }, 400);
    return c.json(result, 200);
  });
}
